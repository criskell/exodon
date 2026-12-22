use crate::exact::is_word;
use crate::index::{Index, Res, Sym, last_scope};
use rustc_hash::{FxHashMap, FxHashSet};
use serde_json::{Value, json};
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Command, Stdio};

pub const SERVER: &str = "torque-language-server";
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
        return Err(format!("o servidor do Torque parou depois de {answered} de {} nomes", questions.len()));
    }
    let targets: FxHashSet<(u32, u32)> = scripts.iter().flat_map(|s| s.links.iter().map(|l| (l.1, l.2))).collect();
    for (file, offset) in targets {
        let s = &mut scripts[file as usize];
        if s.text.get(offset as usize).is_some_and(|&b| is_word(b)) && !s.links.iter().any(|l| l.0 == offset) {
            s.links.push((offset, file, offset));
        }
    }
    Ok(scripts)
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
