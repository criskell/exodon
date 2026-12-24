use crate::exact::{is_word, word_at};
use crate::index::{Index, Res, Sym, last_scope};
use rustc_hash::{FxHashMap, FxHashSet};
use serde_json::{Value, json};
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Command, Stdio};

pub const READER: &str = "2";
pub const SERVER: &str = "torque-language-server";
pub const GENERATED: &str = "/gen/torque-generated/";
const LINK: &[u8] = b"crsrc.org/c/v8/";
const POSITION: &[u8] = b"SetSourcePosition(\"";
const FIRST_QUESTION: u64 = 10;

pub struct Script {
    pub path: String,
    pub text: Vec<u8>,
    pub links: Vec<(u32, u32, u32)>,
}

struct Question {
    file: u32,
    line: usize,
    column: usize,
    offset: u32,
}

pub fn sources(repo: &Path) -> Vec<String> {
    let list = Command::new("git").arg("-C").arg(repo).args(["ls-files", "src/*.tq", "third_party/v8/*.tq"]).output();
    let list = list.map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
    list.lines().filter(|p| repo.join(p).is_file()).map(String::from).collect()
}

pub fn generated(repo: &Path, headers: &[String]) -> Vec<String> {
    let Some(root) = headers.iter().find_map(|h| h.find(GENERATED).map(|i| &h[..i + GENERATED.len()])) else { return vec![] };
    let (mut out, mut dirs) = (vec![], vec![repo.join(root)]);
    while let Some(dir) = dirs.pop() {
        for entry in fs::read_dir(&dir).into_iter().flatten().flatten() {
            match entry.file_type() {
                Ok(t) if t.is_dir() => dirs.push(entry.path()),
                Ok(t) if t.is_file() => out.extend(entry.path().strip_prefix(repo).ok().map(|p| p.to_string_lossy().into_owned())),
                _ => {}
            }
        }
    }
    out.sort_unstable();
    out
}

fn number(text: &[u8]) -> Option<u32> {
    let digits = text.iter().position(|b| !b.is_ascii_digit()).unwrap_or(text.len());
    std::str::from_utf8(&text[..digits]).ok()?.parse().ok()
}

fn script_path(text: &[u8]) -> Option<String> {
    let mut path = std::str::from_utf8(text).ok()?;
    while let Some(rest) = path.strip_prefix("../") {
        path = rest;
    }
    path.ends_with(".tq").then(|| path.to_string())
}

pub fn origins(src: &[u8]) -> Vec<(u32, String, u32)> {
    let mut out: Vec<(u32, String, u32)> = vec![];
    for (n, line) in src.split(|&b| b == b'\n').enumerate() {
        let n = n as u32 + 1;
        let found = if let Some(i) = memchr::memmem::find(line, LINK) {
            let rest = &line[i + LINK.len()..];
            memchr::memmem::find(rest, b"?l=").and_then(|q| Some((script_path(&rest[..q])?, number(&rest[q + 3..])?, if line.trim_ascii_start().starts_with(b"//") { n + 1 } else { n })))
        } else if let Some(i) = memchr::memmem::find(line, POSITION) {
            let rest = &line[i + POSITION.len()..];
            memchr::memchr(b'"', rest).and_then(|q| Some((script_path(&rest[..q])?, number(rest[q + 1..].trim_ascii_start().strip_prefix(b",")?.trim_ascii_start())?, n)))
        } else {
            None
        };
        let Some((path, to, at)) = found else { continue };
        if out.last().is_some_and(|o| o.1 == path && o.2 == to) {
            continue;
        }
        out.push((at, path, to));
    }
    out
}

pub fn file_origins(ix: &Index, path: &str) -> Vec<(u32, String, u32)> {
    let Some(&i) = ix.by_path.get(path).filter(|_| path.contains(GENERATED)) else { return vec![] };
    let src = ix.src(&ix.files[i as usize]);
    let mut out: Vec<(u32, String, u32)> = origins(src).into_iter().filter(|o| ix.by_path.contains_key(&o.1)).collect();
    for (n, line) in src.split(|&b| b == b'\n').enumerate() {
        let Some(name) = line.strip_prefix(b"TF_BUILTIN(").and_then(|l| std::str::from_utf8(&l[..l.iter().position(|&b| !is_word(b))?]).ok()) else { continue };
        if let Some((to, at)) = by_name(ix, name) {
            out.push((n as u32 + 1, to.to_string(), at));
        }
    }
    out.sort_unstable_by_key(|o| o.0);
    out
}

fn by_name<'a>(ix: &'a Index, name: &str) -> Option<(&'a str, u32)> {
    let mangled = name.rsplit_once('_').filter(|(_, n)| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit())).and_then(|(head, _)| head.split('_').next());
    let guesses = [name.strip_prefix("TorqueStruct"), name.strip_prefix("TorqueGenerated").map(|n| n.strip_suffix("Asserts").unwrap_or(n)), mangled, Some(name)];
    guesses
        .into_iter()
        .flatten()
        .filter(|g| !g.is_empty())
        .find_map(|g| ix.defs_of(g).filter(|s| ix.path(s).ends_with(".tq") && !s.decl).min_by_key(|s| (ix.path(s), s.line)).map(|s| (ix.path(s), s.line)))
}

pub fn origin<'a>(ix: &'a Index, path: &str, line: u32, name: &str) -> Option<(&'a str, u32)> {
    if !path.contains(GENERATED) {
        return None;
    }
    let f = &ix.files[*ix.by_path.get(path)? as usize];
    let marked = origins(ix.src(f)).into_iter().find(|o| o.0 == line).and_then(|o| Some((ix.by_path.get_key_value(&o.1)?.0.as_str(), o.2)));
    marked.or_else(|| by_name(ix, name))
}

fn lines(text: &[u8]) -> Vec<u32> {
    std::iter::once(0).chain(memchr::memchr_iter(b'\n', text).map(|i| i as u32 + 1)).collect()
}

fn names(text: &[u8]) -> Vec<usize> {
    let (mut out, mut i) = (vec![], 0);
    while i < text.len() {
        let rest = &text[i..];
        i += match rest[0] {
            _ if rest.starts_with(b"//") => memchr::memchr(b'\n', rest).unwrap_or(rest.len()),
            _ if rest.starts_with(b"/*") => memchr::memmem::find(rest, b"*/").map_or(rest.len(), |n| n + 2),
            q @ (b'"' | b'\'') => {
                let mut n = 1;
                while n < rest.len() && rest[n] != q && rest[n] != b'\n' {
                    n += if rest[n] == b'\\' { 2 } else { 1 };
                }
                n + 1
            }
            b if is_word(b) => {
                if !b.is_ascii_digit() {
                    out.push(i);
                }
                rest.iter().position(|&b| !is_word(b)).unwrap_or(rest.len())
            }
            _ => 1,
        };
    }
    out
}

fn send(to: &mut impl Write, message: &Value) -> std::io::Result<()> {
    let body = message.to_string();
    write!(to, "Content-Length: {}\r\n\r\n{body}", body.len())
}

fn receive(from: &mut impl BufRead) -> Option<Value> {
    let mut size = 0;
    loop {
        let mut header = String::new();
        if from.read_line(&mut header).ok()? == 0 {
            return None;
        }
        match header.trim().split_once(':') {
            Some((name, n)) if name.eq_ignore_ascii_case("content-length") => size = n.trim().parse().ok()?,
            _ if header.trim().is_empty() => break,
            _ => {}
        }
    }
    let mut body = vec![0; size];
    from.read_exact(&mut body).ok()?;
    serde_json::from_slice(&body).ok()
}

pub fn read(repo: &Path, server: &Path) -> Res<Vec<Script>> {
    let uri = |path: &str| format!("file://{}/{path}", repo.display());
    let mut scripts = vec![];
    for path in sources(repo) {
        let text = fs::read(repo.join(&path)).map_err(|e| format!("{path}: {e}"))?;
        scripts.push(Script { path, text, links: vec![] });
    }
    let starts: Vec<Vec<u32>> = scripts.iter().map(|s| lines(&s.text)).collect();
    let mut questions = vec![];
    for (file, s) in scripts.iter().enumerate() {
        for offset in names(&s.text) {
            let line = starts[file].partition_point(|&l| l as usize <= offset) - 1;
            questions.push(Question { file: file as u32, line, column: offset - starts[file][line] as usize, offset: offset as u32 });
        }
    }
    let by_uri: FxHashMap<String, u32> = scripts.iter().enumerate().map(|(i, s)| (uri(&s.path), i as u32)).collect();

    let mut child = Command::new(server).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|e| format!("{}: {e}", server.display()))?;
    let mut input = child.stdin.take().unwrap();
    let mut output = BufReader::new(child.stdout.take().unwrap());
    let files: Vec<String> = scripts.iter().map(|s| uri(&s.path)).collect();
    let mut answered = 0;
    std::thread::scope(|scope| {
        let (questions, files) = (&questions, &files);
        scope.spawn(move || -> std::io::Result<()> {
            send(&mut input, &json!({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}}))?;
            send(&mut input, &json!({"jsonrpc": "2.0", "method": "torque/fileList", "params": {"files": files}}))?;
            for (i, q) in questions.iter().enumerate() {
                let at = json!({"textDocument": {"uri": files[q.file as usize]}, "position": {"line": q.line, "character": q.column}});
                send(&mut input, &json!({"jsonrpc": "2.0", "id": i as u64 + FIRST_QUESTION, "method": "textDocument/definition", "params": at}))?;
            }
            input.flush()
        });
        while answered < questions.len() {
            let Some(message) = receive(&mut output) else { break };
            let Some(q) = message["id"].as_u64().and_then(|id| questions.get(id.checked_sub(FIRST_QUESTION)? as usize)) else { continue };
            answered += 1;
            let result = &message["result"];
            let Some(&to) = result["uri"].as_str().and_then(|u| by_uri.get(u)) else { continue };
            let start = &result["range"]["start"];
            let (Some(line), Some(column)) = (start["line"].as_u64(), start["character"].as_u64()) else { continue };
            let Some(&line) = starts[to as usize].get(line as usize) else { continue };
            scripts[q.file as usize].links.push((q.offset, to, line + column as u32));
        }
        let _ = child.kill();
    });
    let _ = child.wait();
    if answered < questions.len() {
        return Err(format!("the Torque server stopped after {answered} of {} names", questions.len()));
    }
    mend(&mut scripts);
    let targets: FxHashSet<(u32, u32)> = scripts.iter().flat_map(|s| s.links.iter().map(|l| (l.1, l.2))).collect();
    for (file, offset) in targets {
        let s = &mut scripts[file as usize];
        if s.text.get(offset as usize).is_some_and(|&b| is_word(b)) && !s.links.iter().any(|l| l.0 == offset) {
            s.links.push((offset, file, offset));
        }
    }
    Ok(scripts)
}

const DECLARES: [&[u8]; 10] = [b"class", b"type", b"struct", b"enum", b"shape", b"macro", b"builtin", b"runtime", b"intrinsic", b"namespace"];

fn declared(scripts: &[Script]) -> FxHashMap<&[u8], Vec<(u32, u32)>> {
    let mut out: FxHashMap<&[u8], Vec<(u32, u32)>> = FxHashMap::default();
    for (file, s) in scripts.iter().enumerate() {
        let found = names(&s.text);
        for pair in found.windows(2) {
            let (keyword, name) = (word_at(&s.text, pair[0]), word_at(&s.text, pair[1]));
            if DECLARES.contains(&keyword) && s.text[pair[0] + keyword.len()..pair[1]].iter().all(u8::is_ascii_whitespace) {
                out.entry(name).or_default().push((file as u32, pair[1] as u32));
            }
        }
    }
    out
}

fn block(text: &[u8], at: usize) -> &[u8] {
    let rest = &text[at.min(text.len())..];
    let Some(open) = rest.iter().position(|&b| b == b';' || b == b'{') else { return rest };
    if rest[open] == b';' {
        return &rest[..open];
    }
    let mut depth = 0;
    for (i, &b) in rest.iter().enumerate().skip(open) {
        match b {
            b'{' => depth += 1,
            b'}' => {
                depth -= 1;
                if depth == 0 {
                    return &rest[..i];
                }
            }
            _ => {}
        }
    }
    rest
}

fn find_word(hay: &[u8], name: &[u8]) -> Option<usize> {
    memchr::memmem::find_iter(hay, name).find(|&i| !i.checked_sub(1).is_some_and(|j| is_word(hay[j])) && !hay.get(i + name.len()).is_some_and(|&b| is_word(b)))
}

fn mend(scripts: &mut [Script]) {
    let mut fixes = vec![];
    {
        let declared = declared(scripts);
        for (file, s) in scripts.iter().enumerate() {
            for (k, &(from, to, at)) in s.links.iter().enumerate() {
                let name = word_at(&s.text, from as usize);
                let target = &scripts[to as usize].text;
                if word_at(target, at as usize) == name {
                    continue;
                }
                let inside = find_word(block(target, at as usize), name).map(|i| (to, at + i as u32)).filter(|&found| found != (file as u32, from));
                let only = || declared.get(name).filter(|d| d.len() == 1).map(|d| d[0]);
                fixes.push((file, k, inside.or_else(only)));
            }
        }
    }
    for &(file, k, fix) in fixes.iter().rev() {
        match fix {
            Some((to, at)) => {
                let link = &mut scripts[file].links[k];
                (link.1, link.2) = (to, at);
            }
            None => {
                scripts[file].links.remove(k);
            }
        }
    }
}

pub fn native<'a>(ix: &'a Index, path: &str, offset: usize, name: &str) -> Option<&'a Sym> {
    let src = ix.src(&ix.files[*ix.by_path.get(path)? as usize]);
    let start = src[..offset].iter().rposition(|b| matches!(b, b';' | b'}' | b'{')).map_or(0, |i| i + 1);
    let head = std::str::from_utf8(&src[start..offset]).ok()?;
    let head: String = head.lines().filter(|l| !l.trim_start().starts_with("//")).collect::<Vec<_>>().join(" ");
    let words: Vec<&str> = head.split_whitespace().collect();
    if !words.contains(&"extern") {
        return None;
    }
    let owner = head.trim_end().strip_suffix("::").and_then(|h| h.rsplit(|c: char| !c.is_alphanumeric() && c != '_').next()).unwrap_or("CodeStubAssembler");
    let find = |name: &str, fits: &dyn Fn(&Sym) -> bool| {
        ix.defs_of(name).filter(|s| fits(s) && !ix.files[s.file as usize].test && !ix.path(s).ends_with(".tq")).min_by_key(|s| (s.decl, ix.files[s.file as usize].foreign()))
    };
    match () {
        _ if words.contains(&"runtime") => find(&format!("Runtime_{name}"), &|_| true),
        _ if words.contains(&"builtin") => find(name, &|s| s.kind == "builtin").or_else(|| find(&format!("Generate_{name}"), &|_| true)),
        _ if words.contains(&"macro") => [owner, "CodeStubAssembler", "CodeAssembler"].iter().find_map(|o| find(name, &|s| s.kind == "function" && last_scope(&s.scope) == *o)),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_skip_comments_strings_and_numbers() {
        let text = b"const a: Smi = 1x; // no\nfoo('no', \"no\"); /* no */ b2";
        let found: Vec<&[u8]> = names(text).into_iter().map(|i| crate::exact::word_at(text, i)).collect();
        assert_eq!(found, [&b"const"[..], b"a", b"Smi", b"foo", b"b2"]);
    }

    #[test]
    fn generated_lines_point_back_to_their_script() {
        let text = b"// https://crsrc.org/c/v8/src/builtins/symbol.tq?l=9&c=1\nTNode<Symbol> ThisSymbolValue_0() {\n  ca_.SetSourcePosition(\"../../src/builtins/symbol.tq\", 13);\n  ca_.SetSourcePosition(\"../../src/builtins/symbol.tq\", 13);\n  V(SYMBOL_TYPE, 128) /* https://crsrc.org/c/v8/src/objects/name.tq?l=42&c=1 */\n  ca_.SetSourcePosition(\"../../src/foo.cc\", 3);";
        let found = origins(text);
        let found: Vec<(u32, &str, u32)> = found.iter().map(|o| (o.0, o.1.as_str(), o.2)).collect();
        assert_eq!(found, [(2, "src/builtins/symbol.tq", 9), (3, "src/builtins/symbol.tq", 13), (5, "src/objects/name.tq", 42)]);
    }

    #[test]
    fn answers_that_name_another_word_are_mended_by_declaration() {
        let base = Script { path: "base.tq".into(), text: b"type StrongTagged extends Tagged;\n".to_vec(), links: vec![] };
        let map = Script { path: "map.tq".into(), text: b"extern class Map extends HeapObject {}\n".to_vec(), links: vec![] };
        let heap =
            Script { path: "heap.tq".into(), text: b"class HeapObject extends StrongTagged {\n  const map: Map;\n}\nconst x: Ghost;\n".to_vec(), links: vec![(25, 0, 5), (53, 0, 5), (69, 0, 5)] };
        let later = Script { path: "later.tq".into(), text: b"transitioning macro Go() {}\nextern enum Flag {\n  kA,\n  kB\n}\n".to_vec(), links: vec![] };
        let call = Script { path: "call.tq".into(), text: b"Go(Flag::kB);\n".to_vec(), links: vec![(0, 3, 0), (9, 3, 28)] };
        let mut scripts = vec![base, map, heap, later, call];
        mend(&mut scripts);
        assert_eq!(scripts[2].links, [(25, 0, 5), (53, 1, 13)]);
        assert_eq!(scripts[4].links, [(0, 3, 20), (9, 3, 55)]);
    }

    #[test]
    fn messages_survive_the_round_trip() {
        let mut wire = vec![];
        send(&mut wire, &json!({"id": 1})).unwrap();
        send(&mut wire, &json!({"id": 2, "text": "é"})).unwrap();
        let mut wire = &wire[..];
        assert_eq!(receive(&mut wire).unwrap()["id"], 1);
        assert_eq!(receive(&mut wire).unwrap()["text"], "é");
        assert!(receive(&mut wire).is_none());
    }
}
