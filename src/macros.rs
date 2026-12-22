use crate::exact::{is_word, word_at};
use crate::index::{File, Index};
use std::borrow::Cow;
use std::collections::HashMap;

const LOOK_BACK: u32 = 80;
const MAX_STEPS: usize = 4_000_000;
const MAX_DEPTH: usize = 40;

pub type Spot = (u32, usize);

#[derive(Clone)]
struct Token<'a> {
    text: Cow<'a, str>,
    from: Spot,
    argument: bool,
}

enum Work<'a> {
    Token(Token<'a>),
    Leave(&'a str),
}

struct Macro<'a> {
    name: &'a str,
    params: Option<Vec<&'a str>>,
    variadic: bool,
    body: Vec<Token<'a>>,
}

struct Expander<'a> {
    ix: &'a Index,
    at: Spot,
    wanted: &'a str,
    known: HashMap<String, Option<std::rc::Rc<Macro<'a>>>>,
    steps: usize,
}

fn tokens<'a>(ix: &'a Index, file: u32, start: usize, end: usize) -> Vec<Token<'a>> {
    let src = ix.src(&ix.files[file as usize]);
    let (mut out, mut i) = (vec![], start);
    while i < end {
        let rest = &src[i..end];
        let n = match rest[0] {
            b if b.is_ascii_whitespace() || b == b'\\' => {
                i += 1;
                continue;
            }
            _ if rest.starts_with(b"//") => rest.iter().position(|&b| b == b'\n').unwrap_or(rest.len()),
            _ if rest.starts_with(b"/*") => memchr::memmem::find(rest, b"*/").map_or(rest.len(), |n| n + 2),
            q @ (b'"' | b'\'') => {
                let mut n = 1;
                while n < rest.len() && rest[n] != q && rest[n] != b'\n' {
                    n += if rest[n] == b'\\' { 2 } else { 1 };
                }
                (n + 1).min(rest.len())
            }
            b if is_word(b) => word_at(rest, 0).len(),
            _ if rest.starts_with(b"##") => 2,
            _ if rest.starts_with(b"...") => 3,
            _ => 1,
        };
        if !rest.starts_with(b"//") && !rest.starts_with(b"/*") {
            out.push(Token { text: String::from_utf8_lossy(&rest[..n]), from: (file, i), argument: false });
        }
        i += n;
    }
    out
}

fn logical_end(src: &[u8], f: &File, mut line: u32) -> usize {
    loop {
        let start = f.lines[line as usize - 1] as usize;
        let end = crate::lexer::line_end(src, start);
        if !src[start..end].trim_ascii_end().ends_with(b"\\") || line as usize == f.lines.len() {
            return end;
        }
        line += 1;
    }
}

fn static_name<'a>(ix: &'a Index, t: &Token<'a>) -> &'a str {
    match t.text {
        Cow::Borrowed(s) => s,
        Cow::Owned(_) => std::str::from_utf8(word_at(ix.src(&ix.files[t.from.0 as usize]), t.from.1)).unwrap_or_default(),
    }
}

fn is_empty(ix: &Index, s: &crate::index::Sym) -> bool {
    let text = ix.line(&ix.files[s.file as usize], s.line).trim_ascii_end();
    let after = memchr::memmem::find(text, s.name.as_bytes()).map_or(&b""[..], |i| &text[i + s.name.len()..]);
    let body = if after.starts_with(b"(") { after.iter().position(|&b| b == b')').map_or(after, |i| &after[i + 1..]) } else { after };
    body.trim_ascii().is_empty()
}

pub fn definition(ix: &Index, name: &str, at: Spot) -> Option<Spot> {
    nearest(ix, name, at, false)
}

fn nearest(ix: &Index, name: &str, at: Spot, filled: bool) -> Option<Spot> {
    let from = &ix.files[at.0 as usize];
    let line = from.line_at(at.1);
    let near = |s: &&crate::index::Sym| {
        let f = &ix.files[s.file as usize];
        match () {
            _ if s.file == at.0 && s.line <= line => (0, line - s.line),
            _ if s.file == at.0 => (1, s.line - line),
            _ if f.path.starts_with("test/") != from.path.starts_with("test/") => (5, 0),
            _ if f.foreign() && f.arch != from.arch => (4, 0),
            _ if f.path.starts_with("third_party/") => (3, 0),
            _ => (2, 0),
        }
    };
    let s = ix.defs_of(name).filter(|s| s.kind == "macro").min_by_key(|s| (filled && is_empty(ix, s), near(s)))?;
    let f = &ix.files[s.file as usize];
    let start = f.lines[s.line as usize - 1] as usize;
    let text = ix.line(f, s.line);
    let col = memchr::memmem::find_iter(text, name).find(|&i| word_at(text, i) == name.as_bytes())?;
    Some((s.file, start + col))
}

impl<'a> Expander<'a> {
    fn new(ix: &'a Index, at: Spot, wanted: &'a str) -> Self {
        Expander { ix, at, wanted, known: HashMap::new(), steps: 0 }
    }

    fn lookup(&mut self, name: &str) -> Option<std::rc::Rc<Macro<'a>>> {
        if let Some(m) = self.known.get(name) {
            return m.clone();
        }
        let m = self.read(name).map(std::rc::Rc::new);
        self.known.insert(name.into(), m.clone());
        m
    }

    fn read(&self, name: &str) -> Option<Macro<'a>> {
        let ix = self.ix;
        let (file, start) = nearest(ix, name, self.at, true)?;
        let f = &ix.files[file as usize];
        let src = ix.src(f);
        let line = f.line_at(start);
        if !ix.line(f, line).trim_ascii_start().starts_with(b"#") {
            return None;
        }
        let mut body = tokens(ix, file, start, logical_end(src, f, line));
        let title = body.remove(0);
        let mut m = Macro { name: static_name(ix, &title), params: None, variadic: false, body: vec![] };
        if src.get(start + name.len()) == Some(&b'(') {
            let close = body.iter().position(|t| t.text == ")")?;
            let mut params = vec![];
            for t in body[1..close].iter().filter(|t| t.text != ",") {
                if t.text == "..." {
                    m.variadic = true;
                    params.push("__VA_ARGS__");
                } else {
                    params.push(static_name(ix, t));
                }
            }
            m.params = Some(params);
            body.drain(..=close);
        }
        m.body = body;
        Some(m)
    }

    fn expand(&mut self, input: Vec<Token<'a>>, active: &[&'a str], stop: bool) -> Result<Vec<Token<'a>>, Spot> {
        let mut active = active.to_vec();
        let mut work: Vec<Work<'a>> = input.into_iter().rev().map(Work::Token).collect();
        let mut out = vec![];
        while let Some(next) = work.pop() {
            self.steps += 1;
            let t = match next {
                Work::Token(t) => t,
                Work::Leave(name) => {
                    if let Some(i) = active.iter().rposition(|a| *a == name) {
                        active.remove(i);
                    }
                    continue;
                }
            };
            let first = t.text.as_bytes()[0];
            let expandable = self.steps < MAX_STEPS && active.len() < MAX_DEPTH && is_word(first) && !first.is_ascii_digit() && !active.contains(&&*t.text);
            let m = if expandable { self.lookup(&t.text) } else { None };
            let Some(m) = m else {
                if stop && t.text == self.wanted {
                    return Err(t.from);
                }
                out.push(t);
                continue;
            };
            let args = match &m.params {
                None => vec![],
                Some(_) => match take_arguments(&mut work) {
                    Some(args) => args,
                    None => {
                        if stop && t.text == self.wanted {
                            return Err(t.from);
                        }
                        out.push(t);
                        continue;
                    }
                },
            };
            let body = self.substitute(&m, args, &active)?;
            active.push(m.name);
            work.push(Work::Leave(m.name));
            work.extend(body.into_iter().rev().map(Work::Token));
        }
        Ok(out)
    }

    fn substitute(&mut self, m: &Macro<'a>, mut args: Vec<Vec<Token<'a>>>, active: &[&'a str]) -> Result<Vec<Token<'a>>, Spot> {
        let params = m.params.as_deref().unwrap_or_default();
        if m.variadic && args.len() >= params.len() {
            let rest = args.split_off(params.len() - 1);
            let mut joined = vec![];
            for (i, a) in rest.into_iter().enumerate() {
                if i > 0 {
                    joined.push(Token { text: ",".into(), from: self.at, argument: true });
                }
                joined.extend(a);
            }
            args.push(joined);
        }
        for a in args.iter_mut().flatten() {
            a.argument = true;
        }
        let index = |t: &Token| params.iter().position(|p| *p == t.text);
        let body = without_optional(&m.body, args.last().is_some_and(|a| m.variadic && !a.is_empty()));
        let mut full: Vec<Option<Vec<Token<'a>>>> = vec![None; params.len()];
        let mut out: Vec<Token<'a>> = vec![];
        let mut i = 0;
        while i < body.len() {
            let t = &body[i];
            if t.text == "#" && body.get(i + 1).is_some_and(|n| index(n).is_some()) {
                out.push(Token { text: "\"\"".into(), ..t.clone() });
                i += 2;
                continue;
            }
            if t.text == "##" && i + 1 < body.len() {
                let right = match index(&body[i + 1]) {
                    Some(p) => args.get(p).cloned().unwrap_or_default(),
                    None => vec![body[i + 1].clone()],
                };
                let mut right = right.into_iter();
                if let Some(first) = right.next() {
                    match out.pop() {
                        Some(left) if left.text != "\u{0}" => out.push(paste(left, first)),
                        _ => out.push(first),
                    }
                }
                out.extend(right);
                i += 2;
                continue;
            }
            let pasted = body.get(i + 1).is_some_and(|n| n.text == "##");
            match index(t) {
                Some(p) if pasted => {
                    let raw = args.get(p).cloned().unwrap_or_default();
                    if raw.is_empty() {
                        out.push(Token { text: "\u{0}".into(), ..t.clone() });
                    }
                    out.extend(raw);
                }
                Some(p) => {
                    if full[p].is_none() {
                        full[p] = Some(self.expand(args.get(p).cloned().unwrap_or_default(), active, false)?);
                    }
                    out.extend(full[p].iter().flatten().cloned());
                }
                None => out.push(t.clone()),
            }
            i += 1;
        }
        out.retain(|t| t.text != "\u{0}");
        Ok(out)
    }
}

fn paste<'a>(a: Token<'a>, b: Token<'a>) -> Token<'a> {
    let best = if (b.argument, b.text.len()) > (a.argument, a.text.len()) { &b } else { &a };
    Token { from: best.from, argument: best.argument, text: format!("{}{}", a.text, b.text).into() }
}

fn without_optional<'a>(body: &[Token<'a>], keep: bool) -> Vec<Token<'a>> {
    let (mut out, mut i) = (vec![], 0);
    while i < body.len() {
        if body[i].text != "__VA_OPT__" {
            out.push(body[i].clone());
            i += 1;
            continue;
        }
        let (mut depth, start) = (0, i + 2);
        i += 1;
        while i < body.len() {
            depth += match &*body[i].text {
                "(" => 1,
                ")" => -1,
                _ => 0,
            };
            i += 1;
            if depth == 0 {
                break;
            }
        }
        if keep && start < i {
            out.extend_from_slice(&body[start..i - 1]);
        }
    }
    out
}

fn take_arguments<'a>(work: &mut Vec<Work<'a>>) -> Option<Vec<Vec<Token<'a>>>> {
    let next = work.iter().rev().find_map(|w| if let Work::Token(t) = w { Some(t) } else { None })?;
    if next.text != "(" {
        return None;
    }
    let (mut args, mut depth, mut left) = (vec![vec![]], 0, vec![]);
    let mut closed = false;
    while let Some(w) = work.pop() {
        let t = match w {
            Work::Token(t) => t,
            leave => {
                left.push(leave);
                continue;
            }
        };
        match &*t.text {
            "(" => {
                depth += 1;
                if depth == 1 {
                    continue;
                }
            }
            ")" => {
                depth -= 1;
                if depth == 0 {
                    closed = true;
                    break;
                }
            }
            "," if depth == 1 => {
                args.push(vec![]);
                continue;
            }
            _ => {}
        }
        args.last_mut().unwrap().push(t);
    }
    work.extend(left.into_iter().rev());
    closed.then_some(args)
}

fn invocations<'a>(ix: &'a Index, file: u32, offset: usize) -> Vec<Vec<Token<'a>>> {
    let f = &ix.files[file as usize];
    let src = ix.src(f);
    let line = f.line_at(offset);
    let mut first = line;
    while first > 1 && line - first < LOOK_BACK && !ix.line(f, first - 1).trim_ascii_start().starts_with(b"#") {
        first -= 1;
    }
    let start = f.lines[first as usize - 1] as usize;
    let last = (line + LOOK_BACK).min(f.lines.len() as u32);
    let text = tokens(ix, file, start, crate::lexer::line_end(src, f.lines[last as usize - 1] as usize));
    let mut e = Expander::new(ix, (file, offset), "");
    let mut out = vec![];
    for (i, t) in text.iter().enumerate().take_while(|(_, t)| t.from.1 <= offset) {
        if !is_word(t.text.as_bytes()[0]) {
            continue;
        }
        let Some(m) = e.lookup(&t.text) else { continue };
        let mut end = i + 1;
        if m.params.is_some() {
            let mut depth = 0;
            for (k, t) in text.iter().enumerate().skip(i + 1) {
                depth += match &*t.text {
                    "(" => 1,
                    ")" => -1,
                    _ => 0,
                };
                end = k + 1;
                if depth <= 0 {
                    break;
                }
            }
        }
        if text[end - 1].from.1 + text[end - 1].text.len() > offset {
            out.push(text[i..end].to_vec());
        }
    }
    out
}

pub fn origin<'a>(ix: &'a Index, file: u32, offset: usize, name: &'a str) -> Option<Spot> {
    invocations(ix, file, offset).into_iter().find_map(|call| Expander::new(ix, (file, offset), name).expand(call, &[], true).err())
}

pub fn product(ix: &Index, file: u32, offset: usize, name: &str) -> Option<(String, String)> {
    let line = ix.line(&ix.files[file as usize], ix.files[file as usize].line_at(offset));
    if line.trim_ascii_start().starts_with(b"#") || line.trim_ascii_end().ends_with(b"\\") {
        return None;
    }
    invocations(ix, file, offset).into_iter().find_map(|call| {
        let out = Expander::new(ix, (file, offset), "").expand(call, &[], false).ok()?;
        let mine = || out.iter().enumerate().filter(|(_, t)| t.from == (file, offset));
        if mine().any(|(_, t)| t.text == name) {
            return None;
        }
        let (i, made) = mine().find(|(_, t)| t.text.len() > name.len() && t.text.contains(name))?;
        let scoped = i >= 3 && out[i - 1].text == ":" && out[i - 2].text == ":";
        Some((made.text.to_string(), if scoped { out[i - 3].text.to_string() } else { String::new() }))
    })
}

pub fn parameter(ix: &Index, file: u32, offset: usize, name: &str) -> Option<Spot> {
    let f = &ix.files[file as usize];
    let mut line = f.line_at(offset);
    while line > 1 && ix.line(f, line - 1).trim_ascii_end().ends_with(b"\\") {
        line -= 1;
    }
    let text = ix.line(f, line).trim_ascii_start().strip_prefix(b"#")?.trim_ascii_start();
    if !text.starts_with(b"define") {
        return None;
    }
    let start = f.lines[line as usize - 1] as usize;
    let all = tokens(ix, file, start, logical_end(ix.src(f), f, line));
    let title = all.get(2)?;
    let open = all.get(3).filter(|t| t.text == "(" && t.from.1 == title.from.1 + title.text.len())?;
    let wanted = if name == "__VA_ARGS__" { "..." } else { name };
    all.iter().skip_while(|t| t.from != open.from).take_while(|t| t.text != ")").find(|t| t.text == wanted).map(|t| t.from)
}

pub fn directive(ix: &Index, file: u32, offset: usize, name: &str) -> Option<Spot> {
    let f = &ix.files[file as usize];
    let text = ix.line(f, f.line_at(offset)).trim_ascii_start().strip_prefix(b"#")?.trim_ascii_start();
    let word = word_at(text, 0);
    matches!(word, b"undef" | b"ifdef" | b"ifndef" | b"if" | b"elif").then(|| definition(ix, name, (file, offset)).or_else(|| flag(ix, name)))?
}

const BUILD_FILES: &[&str] = &["BUILD.gn", "gni/v8.gni"];

pub fn flag(ix: &Index, name: &str) -> Option<Spot> {
    BUILD_FILES.iter().find_map(|path| {
        let &file = ix.by_path.get(*path)?;
        let src = ix.src(&ix.files[file as usize]);
        let at = [format!("\"{name}\""), format!("\"{name}=")].iter().find_map(|p| memchr::memmem::find(src, p.as_bytes()))?;
        Some((file, at + 1))
    })
}

pub fn entry(ix: &Index, file: u32, offset: usize, name: &str) -> Option<Spot> {
    let f = &ix.files[file as usize];
    let line = f.line_at(offset);
    let inside = (line.saturating_sub(1)..=line).any(|n| n > 0 && ix.line(f, n).trim_ascii_end().ends_with(b"\\"));
    let before = ix.src(f)[..offset].trim_ascii_end().strip_suffix(b"(")?;
    let list = before.iter().rev().take_while(|&&b| is_word(b)).count();
    let list = &before[before.len() - list..];
    let short = !list.is_empty() && list.len() <= 4 && list.iter().all(|b| b.is_ascii_uppercase());
    (inside && short && ix.defs_of(name).next().is_none()).then_some((file, offset))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    const SOURCE: &str = r#"#define INPUTS_1(V, A) V(A, 0)
#define INPUTS_2(V, A, B) V(A, 0) V(B, 1)
#define PICK(_1, _2, NAME, ...) NAME
#define DECLARE(name, i) int name##Input() { return i; }
#define DECLARE_INPUTS(...) PICK(__VA_ARGS__, INPUTS_2, INPUTS_1)(DECLARE, __VA_ARGS__)
#define KIND_LIST(V) \
  V(Smi)             \
  V(String)
#define DEFINE_KIND(Name) k##Name,
#ifdef EXTRA
#define EXTRA_LIST(V) V(Symbol)
#else
#define EXTRA_LIST(V)
#endif

struct Load {
  DECLARE_INPUTS(Object, Index)
};
enum class Kind { KIND_LIST(DEFINE_KIND) EXTRA_LIST(DEFINE_KIND) };
#undef KIND_LIST
"#;

    fn index(name: &str) -> (Index, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!("exodon-{name}-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("src")).unwrap();
        std::fs::write(dir.join("src/a.h"), SOURCE).unwrap();
        let git = |args: &[&str]| assert!(Command::new("git").arg("-C").arg(&dir).args(args).output().unwrap().status.success());
        git(&["init", "-q"]);
        git(&["add", "."]);
        git(&["-c", "user.name=t", "-c", "user.email=t@localhost", "-c", "commit.gpgsign=false", "commit", "-qm", "t"]);
        (Index::build(&dir).unwrap(), dir)
    }

    #[test]
    fn names_lead_to_the_text_that_made_them() {
        let (ix, dir) = index("macros");
        std::fs::remove_dir_all(dir).unwrap();
        let file = ix.by_path["src/a.h"];
        let at = |text: &str| SOURCE.find(text).unwrap();
        let from = |call: &str, name| origin(&ix, file, at(call), name).map(|s| s.1);
        let inputs = at("DECLARE_INPUTS(Object");
        assert_eq!(from("DECLARE_INPUTS(Object", "ObjectInput"), Some(inputs + 15));
        assert_eq!(from("DECLARE_INPUTS(Object", "IndexInput"), Some(inputs + 23));
        assert_eq!(from("DECLARE_INPUTS(Object", "ValueInput"), None);
        assert_eq!(from("KIND_LIST(DEFINE_KIND)", "kString"), Some(at("V(String)") + 2));
        assert_eq!(from("EXTRA_LIST(DEFINE_KIND)", "kSymbol"), Some(at("V(Symbol)") + 2));

        assert_eq!(product(&ix, file, inputs + 23, "Index").map(|p| p.0), Some("IndexInput".into()));
        assert_eq!(parameter(&ix, file, at("name##Input"), "name").map(|s| s.1), Some(at("name, i)")));
        assert_eq!(directive(&ix, file, at("#undef KIND_LIST") + 7, "KIND_LIST").map(|s| s.1), Some(at("KIND_LIST(V)")));
    }
}
