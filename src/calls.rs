use crate::exact::{is_word, word_at};
use crate::index::{Index, Located, Sym};
use crate::search::{Where, spots};
use rustc_hash::{FxHashMap, FxHashSet};
use serde::Serialize;

const MAX_EDGES: usize = 300;
const MAX_SITES: usize = 40;
const MAX_COUNT: usize = 2000;
const MAX_TEXT: usize = 160;

#[derive(Serialize)]
pub struct Fun<'a> {
    id: Option<u32>,
    name: &'a str,
    scope: String,
    path: Located<&'a str>,
    line: u32,
    callers: usize,
}

#[derive(Serialize)]
pub struct Site<'a> {
    path: Located<&'a str>,
    line: u32,
    col: usize,
    text: String,
}

#[derive(Serialize)]
pub struct Edge<'a> {
    fun: Fun<'a>,
    how: &'static str,
    count: usize,
    sites: Vec<Site<'a>>,
}

#[derive(Serialize)]
pub struct Calls<'a> {
    root: Fun<'a>,
    callers: Vec<Edge<'a>>,
    callees: Vec<Edge<'a>>,
    more: usize,
}

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum How {
    Direct,
    Template,
    Virtual,
    Value,
}

impl How {
    fn name(self) -> &'static str {
        match self {
            How::Direct => "direct",
            How::Template => "template",
            How::Virtual => "virtual",
            How::Value => "value",
        }
    }
}

fn file_of(ix: &Index, path: &str) -> Option<u32> {
    ix.by_path.get(path).copied()
}

fn body<'a>(ix: &'a Index, path: &str, offset: usize) -> Option<(&'a Sym, usize, usize)> {
    let file = file_of(ix, path)?;
    let f = &ix.files[file as usize];
    let line = f.line_at(offset);
    let s = ix.file_syms(file).iter().filter(|s| s.line <= line && line <= s.end && s.end > s.line && !s.sig.is_empty() && !s.decl && !s.is_type()).max_by_key(|s| s.line)?;
    let from = f.lines[s.line as usize - 1] as usize;
    let to = f.lines.get(s.end as usize).map_or(ix.src(f).len(), |&o| o as usize);
    Some((s, from, to))
}

fn named(ix: &Index, s: &Sym) -> Option<usize> {
    let f = &ix.files[s.file as usize];
    let text = ix.line(f, s.line);
    let col = memchr::memmem::find_iter(text, s.name.as_bytes()).find(|&i| word_at(text, i) == s.name.as_bytes() && (i == 0 || !is_word(text[i - 1])))?;
    Some(f.lines[s.line as usize - 1] as usize + col)
}

fn is_call(src: &[u8], at: usize, len: usize) -> bool {
    let mut rest = src[at + len..].trim_ascii_start();
    if rest.first() == Some(&b'<') {
        let mut depth = 0;
        let end = rest.iter().take(300).position(|&b| {
            depth += (b == b'<') as i32 - (b == b'>') as i32;
            depth == 0
        });
        rest = end.map_or(rest, |e| rest[e + 1..].trim_ascii_start());
    }
    rest.first() == Some(&b'(') || rest.first() == Some(&b'{') && !src[..at].trim_ascii_end().ends_with(b"::")
}

fn callers_of(ix: &Index, id: u32) -> usize {
    let own: FxHashSet<(&str, usize)> = ix.exact.places_of(id).into_iter().collect();
    let instances: FxHashSet<(&str, usize)> = own.iter().flat_map(|&(p, a)| ix.links.pointing_at(p, a)).collect();
    instances.len()
        + ix.exact
            .uses_of(id)
            .take(MAX_COUNT)
            .filter(|u| !own.contains(u))
            .filter(|&(path, at)| file_of(ix, path).is_some_and(|f| is_call(ix.src(&ix.files[f as usize]), at, word_at(ix.src(&ix.files[f as usize]), at).len())))
            .count()
}

fn fun<'a>(ix: &'a Index, s: &'a Sym, id: Option<u32>) -> Fun<'a> {
    Fun { id, name: &s.name, scope: tidy(&s.scope), path: ix.located(ix.path(s)), line: s.line, callers: id.map_or(0, |id| callers_of(ix, id)) }
}

fn tidy(scope: &str) -> String {
    scope.split("::").map(|part| if part.starts_with("__anon") { "(anonymous)" } else { part }).collect::<Vec<_>>().join("::")
}

fn defined(ix: &Index, id: u32) -> Option<&Sym> {
    let places = ix.exact.places_of(id);
    let sym_at = |&(path, at): &(&str, usize)| {
        let file = file_of(ix, path)?;
        let f = &ix.files[file as usize];
        let line = f.line_at(at);
        let name = word_at(ix.src(f), at);
        ix.file_syms(file).iter().filter(|s| s.line == line && s.name.as_bytes() == name).max_by_key(|s| (!s.decl, s.end > s.line))
    };
    places.iter().filter_map(sym_at).max_by_key(|s| (!s.decl, s.end > s.line))
}

fn site<'a>(ix: &'a Index, path: &'a str, at: usize) -> Site<'a> {
    let f = &ix.files[ix.by_path[path] as usize];
    let line = f.line_at(at);
    let text = String::from_utf8_lossy(ix.line(f, line).trim_ascii()).chars().take(MAX_TEXT).collect();
    Site { path: ix.located(path), line, col: at - f.lines[line as usize - 1] as usize, text }
}

struct Group<'a> {
    key: (u32, u32),
    sym: &'a Sym,
    id: Option<u32>,
    how: How,
    sites: Vec<(&'a str, usize)>,
}

fn finish<'a>(ix: &'a Index, groups: Vec<Group<'a>>) -> (Vec<Edge<'a>>, usize) {
    let more = groups.len().saturating_sub(MAX_EDGES);
    let edges = groups
        .into_iter()
        .take(MAX_EDGES)
        .map(|g| Edge { fun: fun(ix, g.sym, g.id), how: g.how.name(), count: g.sites.len(), sites: g.sites.into_iter().take(MAX_SITES).map(|(p, a)| site(ix, p, a)).collect() })
        .collect();
    (edges, more)
}

fn add<'a>(groups: &mut Vec<Group<'a>>, index: &mut FxHashMap<(u32, u32), usize>, sym: &'a Sym, id: Option<u32>, how: How, at: (&'a str, usize)) {
    let key = (sym.file, sym.line);
    match index.get(&key) {
        Some(&i) => {
            let g = &mut groups[i];
            g.how = g.how.min(how);
            if !g.sites.contains(&at) {
                g.sites.push(at);
            }
        }
        None => {
            index.insert(key, groups.len());
            groups.push(Group { key, sym, id, how, sites: vec![at] });
        }
    }
}

fn callers<'a>(ix: &'a Index, id: u32) -> (Vec<Edge<'a>>, usize) {
    let mut groups = vec![];
    let mut index = FxHashMap::default();
    let own: FxHashSet<(&str, usize)> = ix.exact.places_of(id).into_iter().collect();
    let mut seen = FxHashSet::default();
    let targets = std::iter::once((id, How::Direct)).chain(ix.exact.overridden(id).into_iter().map(|b| (b, How::Virtual)));
    let mut uses: Vec<((&str, usize), How)> = vec![];
    for (target, how) in targets {
        let skip: FxHashSet<(&str, usize)> = ix.exact.places_of(target).into_iter().collect();
        uses.extend(ix.exact.uses_of(target).filter(|u| !skip.contains(u)).map(|u| (u, how)));
    }
    for &(path, at) in &own {
        uses.extend(ix.links.pointing_at(path, at).into_iter().map(|u| (u, How::Template)));
    }
    for ((path, at), how) in uses {
        let Some(file) = file_of(ix, path) else { continue };
        let path = ix.files[file as usize].path.as_str();
        if !seen.insert((path, at)) {
            continue;
        }
        let Some((sym, _, _)) = body(ix, path, at) else { continue };
        let src = ix.src(&ix.files[file as usize]);
        let how = if how == How::Direct && !is_call(src, at, word_at(src, at).len()) { How::Value } else { how };
        let caller = named(ix, sym).and_then(|o| ix.exact.symbol_at(path, o));
        add(&mut groups, &mut index, sym, caller, how, (path, at));
    }
    groups.sort_by(|a, b| (a.how, std::cmp::Reverse(a.sites.len()), ix.path(a.sym), a.key).cmp(&(b.how, std::cmp::Reverse(b.sites.len()), ix.path(b.sym), b.key)));
    finish(ix, groups)
}

fn callees<'a>(ix: &'a Index, root: &'a Sym, id: u32) -> (Vec<Edge<'a>>, usize) {
    let mut groups = vec![];
    let mut index = FxHashMap::default();
    let path = ix.path(root);
    let Some(at) = named(ix, root) else { return (vec![], 0) };
    let Some((_, from, to)) = body(ix, path, at) else { return (vec![], 0) };
    let src = ix.src(&ix.files[root.file as usize]);
    let mut found: Vec<(usize, u32, How)> =
        ix.exact.refs_between(path, from, to).filter(|&(o, t)| o != at && t != id && is_call(src, o, word_at(src, o).len())).map(|(o, t)| (o, t, How::Direct)).collect();
    for (o, to_path, to_at) in ix.links.between(path, from, to) {
        if let Some(t) = ix.exact.symbol_at(to_path, to_at) {
            found.push((o, t, How::Template));
        }
    }
    found.sort_by_key(|f| (f.0, f.2));
    for (o, t, how) in found {
        let Some(sym) = defined(ix, t) else { continue };
        if sym.is_type() {
            continue;
        }
        add(&mut groups, &mut index, sym, Some(t), how, (path, o));
    }
    finish(ix, groups)
}

pub fn calls<'a>(ix: &'a Index, w: &Where) -> Option<Calls<'a>> {
    let f = &ix.files[file_of(ix, &w.path)? as usize];
    if w.line == 0 || w.line as usize > f.lines.len() {
        return None;
    }
    let start = f.lines[w.line as usize - 1] as usize;
    let id = spots(ix.line(f, w.line), w).into_iter().find_map(|i| ix.exact.symbol_at(&w.path, start + i))?;
    let root = defined(ix, id)?;
    let (callers, more) = callers(ix, id);
    let (callees, _) = callees(ix, root, id);
    let mut root = fun(ix, root, Some(id));
    root.callers = callers.iter().filter(|e| e.how != "value").map(|e| e.count).sum();
    Some(Calls { root, callers, callees, more })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_call_is_told_from_a_mention() {
        let src = b"a = Foo(1); b = Bar<int>(2); c = &Baz; d = Qux; e = T{1};";
        let at = |w: &str| src.windows(w.len()).position(|x| x == w.as_bytes()).unwrap();
        assert!(is_call(src, at("Foo"), 3));
        assert!(is_call(src, at("Bar"), 3));
        assert!(!is_call(src, at("Baz"), 3));
        assert!(!is_call(src, at("Qux"), 3));
        assert!(is_call(src, at("T{"), 1));
    }

    #[test]
    fn anonymous_namespaces_are_named() {
        assert_eq!(tidy("v8::internal::__anon8a101c690211"), "v8::internal::(anonymous)");
    }
}
