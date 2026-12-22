use crate::exact::{Answer, is_word, word_at};
use crate::index::{Index, Located, Sym, base_names, last_scope};
use crate::infer::{Guess, infer};
use crate::macros;
use crate::torque;
use rayon::prelude::*;
use regex::bytes::RegexBuilder;
use rustc_hash::FxHashSet;
use serde::{Deserialize, Serialize};
use std::cmp::Reverse;

#[derive(Deserialize, Default, Clone)]
#[serde(default)]
pub struct Where {
    pub name: String,
    pub qual: String,
    pub path: String,
    pub line: u32,
    pub col: Option<usize>,
}

pub struct Place<'a> {
    pub path: &'a str,
    pub line: u32,
    pub sure: bool,
}

pub enum Click<'a> {
    Known(Vec<Place<'a>>),
    Outside,
    Unknown,
}

pub fn spots(line: &[u8], w: &Where) -> Vec<usize> {
    let mut places: Vec<usize> = memchr::memmem::find_iter(line, &w.name).filter(|&i| word_at(line, i).len() == w.name.len() && (i == 0 || !is_word(line[i - 1]))).collect();
    if let Some(col) = w.col {
        places.sort_by_key(|i| i.abs_diff(col));
        places.truncate(1);
    }
    places
}

#[derive(Serialize)]
pub struct Use<'a> {
    path: Located<&'a str>,
    line: u32,
    col: usize,
    within: &'a str,
    text: String,
    how: &'static str,
}

pub fn access(src: &[u8], offset: usize) -> &'static str {
    let name = word_at(src, offset).len();
    let after = src.get(offset + name..).unwrap_or_default().trim_ascii_start();
    let before = src[..offset.min(src.len())].trim_ascii_end();
    if before.ends_with(b"++") || before.ends_with(b"--") || after.starts_with(b"++") || after.starts_with(b"--") {
        return "write";
    }
    let op: &[u8] = &after[..after.iter().position(|&b| b != b'=' && !b"+-*/%&|^<>!".contains(&b)).unwrap_or(after.len())];
    match op {
        b"=" | b"+=" | b"-=" | b"*=" | b"/=" | b"%=" | b"&=" | b"|=" | b"^=" | b"<<=" | b">>=" => "write",
        _ if after.starts_with(b"(") => "call",
        _ => "read",
    }
}

#[derive(Serialize)]
pub struct Refs<'a> {
    def: Option<Use<'a>>,
    total: usize,
    writes: usize,
    uses: Vec<Use<'a>>,
    overrides: Vec<Use<'a>>,
}

const MAX_USES: usize = 3000;
const MAX_TEXT: usize = 160;

pub fn exact_uses<'a>(ix: &'a Index, w: &Where) -> Option<Refs<'a>> {
    let f = &ix.files[*ix.by_path.get(&w.path)? as usize];
    if w.line == 0 || w.line as usize > f.lines.len() {
        return None;
    }
    let start = f.lines[w.line as usize - 1] as usize;
    let id = spots(ix.line(f, w.line), w).into_iter().find_map(|i| ix.exact.symbol_at(&w.path, start + i))?;
    let at = |(path, offset): (&'a str, usize)| {
        let file = ix.by_path[path];
        let f = &ix.files[file as usize];
        let line = f.line_at(offset);
        let within = ix.file_syms(file).iter().filter(|s| s.line <= line && line <= s.end && s.end > s.line && !s.sig.is_empty()).max_by_key(|s| s.line);
        let text = String::from_utf8_lossy(ix.line(f, line).trim_ascii()).chars().take(MAX_TEXT).collect();
        Use { path: ix.located(path), line, col: offset - f.lines[line as usize - 1] as usize, within: within.map_or("", |s| &*s.name), text, how: access(ix.src(f), offset) }
    };
    let all: Vec<(&str, usize)> = ix.exact.uses_of(id).filter(|u| ix.by_path.contains_key(u.0)).collect();
    let writes = all.iter().filter(|u| access(ix.src(&ix.files[ix.by_path[u.0] as usize]), u.1) == "write").count();
    Some(Refs {
        def: ix.exact.where_is(id).filter(|d| ix.by_path.contains_key(d.0)).map(at),
        total: all.len(),
        writes,
        uses: all.into_iter().take(MAX_USES).map(at).collect(),
        overrides: ix.exact.overrides_of(id).into_iter().filter(|o| ix.by_path.contains_key(o.0)).map(at).collect(),
    })
}

pub struct Family<'a> {
    pub class: &'a Sym,
    pub bases: Vec<&'a Sym>,
    pub derived: Vec<(usize, &'a Sym)>,
    pub more: usize,
}

const MAX_FAMILY: usize = 400;

fn class_named<'a>(ix: &'a Index, name: &str) -> Option<&'a Sym> {
    ix.defs_of(name).filter(|s| s.is_type() && !s.decl && s.end > s.line && !ix.files[s.file as usize].test).max_by_key(|s| weight(ix, s))
}

pub fn family<'a>(ix: &'a Index, w: &Where) -> Option<Family<'a>> {
    let clicked = match click(ix, w) {
        Click::Known(places) => places.first().and_then(|p| ix.file_syms(ix.by_path[p.path]).iter().find(|s| s.line == p.line && s.is_type() && *s.name == *w.name)),
        _ => None,
    };
    let class = clicked.or_else(|| class_named(ix, &w.name))?;
    let mut bases = vec![];
    let mut seen: FxHashSet<*const Sym> = FxHashSet::default();
    let mut up = vec![class];
    while let Some(s) = up.pop() {
        for base in base_names(&s.bases) {
            if let Some(b) = class_named(ix, base).filter(|b| seen.insert(*b as *const Sym)) {
                bases.push(b);
                up.push(b);
            }
        }
    }
    let mut derived = vec![];
    let mut more = 0;
    let mut down = vec![(1, class)];
    let mut visited: FxHashSet<*const Sym> = FxHashSet::from_iter([class as *const Sym]);
    while let Some((depth, s)) = down.pop() {
        let mut children: Vec<&Sym> = ix.derived.get(&s.name).into_iter().flatten().map(|&i| &ix.syms[i as usize]).filter(|c| c.is_type() && !c.decl && !ix.files[c.file as usize].test).collect();
        children.sort_by(|a, b| b.name.cmp(&a.name));
        for c in children {
            if !visited.insert(c as *const Sym) {
                continue;
            }
            if derived.len() >= MAX_FAMILY {
                more += 1;
                continue;
            }
            derived.push((depth, c));
            down.push((depth + 1, c));
        }
    }
    Some(Family { class, bases, derived, more })
}

const BUILTINS: &[&str] = &[
    "__attribute__",
    "__declspec",
    "__asm__",
    "__asm",
    "__typeof__",
    "__typeof",
    "__restrict",
    "__restrict__",
    "__thread",
    "__forceinline",
    "__inline",
    "__extension__",
    "__alignof__",
    "__int128",
    "__VA_ARGS__",
    "__VA_OPT__",
    "__FILE__",
    "__LINE__",
    "__func__",
    "__FUNCTION__",
    "__PRETTY_FUNCTION__",
    "__COUNTER__",
    "__DATE__",
    "__TIME__",
    "__cplusplus",
    "__clang__",
    "__clang_major__",
    "__GNUC__",
    "__GNUC_MINOR__",
    "_MSC_VER",
    "_Pragma",
    "__x86_64__",
    "__aarch64__",
    "__arm__",
    "__i386__",
    "__ELF__",
    "__APPLE__",
    "__linux__",
    "_WIN32",
    "_WIN64",
];

pub fn is_builtin(name: &str) -> bool {
    ["__builtin_", "__has_", "__sync_", "__atomic_"].iter().any(|p| name.starts_with(p)) || BUILTINS.contains(&name)
}

fn live(ix: &Index, f: &crate::index::File, line: u32) -> bool {
    ix.exact.compiles(&f.path) && !crate::dead::dead(ix.src(f), |a, b| ix.exact.touched(&f.path, a, b)).iter().any(|&(a, b)| (a..=b).contains(&line))
}

pub fn click<'a>(ix: &'a Index, w: &Where) -> Click<'a> {
    let Some(&file) = ix.by_path.get(&w.path) else { return Click::Unknown };
    let f = &ix.files[file as usize];
    if w.name.is_empty() || w.line == 0 || w.line as usize > f.lines.len() {
        return Click::Unknown;
    }
    let start = f.lines[w.line as usize - 1] as usize;
    let places = spots(ix.line(f, w.line), w);
    let place = |(file, offset): macros::Spot, sure| {
        let f = &ix.files[file as usize];
        Place { path: &f.path, line: f.line_at(offset), sure }
    };
    let one = |place| Click::Known(vec![place]);
    let mut linked: Vec<Place> = vec![];
    let links = places.iter().map(|i| ix.links.at(&w.path, start + i)).find(|l| !l.is_empty()).unwrap_or_default();
    let shown = |path: &str| ix.by_path.get(path).copied();
    let outside = !links.is_empty() && links.iter().all(|l| shown(l.0).is_none());
    for (path, at, _) in links {
        let Some(file) = shown(path) else { continue };
        let to = match ix.exact.resolve(path, at) {
            Some(Answer::Found(t)) if word_at(ix.src(&ix.files[ix.by_path[t.path] as usize]), t.offset) == w.name.as_bytes() => (ix.by_path[t.path], t.offset),
            _ => (file, at),
        };
        let written = word_at(ix.src(&ix.files[to.0 as usize]), to.1) == w.name.as_bytes();
        let to = if written { to } else { macros::origin(ix, to.0, to.1, &w.name).unwrap_or(to) };
        let p = place(to, true);
        if !linked.iter().any(|l| l.path == p.path && l.line == p.line) {
            linked.push(p);
        }
    }
    if !linked.is_empty() {
        linked.truncate(MAX_LINKED);
        return Click::Known(linked);
    }
    let Some(answer) = places.iter().find_map(|i| ix.exact.resolve(&w.path, start + i)) else {
        if is_builtin(&w.name) && ix.defs_of(&w.name).next().is_none() {
            return Click::Outside;
        }
        let spot = places.first().and_then(|i| {
            let at = start + i;
            macros::parameter(ix, file, at, &w.name)
                .or_else(|| macros::directive(ix, file, at, &w.name))
                .or_else(|| ix.defs_of(&w.name).all(|s| s.kind == "macro").then(|| macros::definition(ix, &w.name, (file, at)))?)
        });
        if let Some(spot) = spot {
            return one(place(spot, true));
        }
        if outside {
            return Click::Outside;
        }
        let guess = places.first().and_then(|i| infer(ix, w, file, start + i));
        if !matches!(guess, Some(Guess::At(_, true, _)) | Some(Guess::Outside))
            && let Some((path, offset)) = ix.exact.only(&w.name)
            && let Some(&to) = ix.by_path.get(path)
        {
            return one(place((to, offset), live(ix, f, w.line)));
        }
        return match guess {
            Some(Guess::At(spot, sure, others)) => Click::Known(std::iter::once(place(spot, sure)).chain(others.into_iter().map(|o| place(o, false))).collect()),
            Some(Guess::Outside) => Click::Outside,
            None => places.first().and_then(|i| macros::entry(ix, file, start + i, &w.name)).map_or(Click::Unknown, |spot| one(place(spot, true))),
        };
    };
    if let Some(s) = implementation(ix, w) {
        return one(Place { path: ix.path(s), line: s.line, sure: true });
    }
    match answer {
        Answer::Outside => Click::Outside,
        Answer::Found(t) => {
            if t.path.ends_with(".tq")
                && let Some(s) = torque::native(ix, t.path, t.offset, &w.name)
            {
                return one(Place { path: ix.path(s), line: s.line, sure: true });
            }
            let to = ix.by_path[t.path];
            let spot = if word_at(ix.src(&ix.files[to as usize]), t.offset) == w.name.as_bytes() { None } else { macros::origin(ix, to, t.offset, &w.name) };
            one(place(spot.unwrap_or((to, t.offset)), t.sure))
        }
    }
}

fn implementation<'a>(ix: &'a Index, w: &Where) -> Option<&'a Sym> {
    if w.qual.is_empty() {
        return None;
    }
    let names = ix.kind.aliases(&w.name, &w.qual);
    let known = |s: &&Sym| names.iter().any(|(name, kind)| *name == *s.name && s.kind.contains(kind));
    rank(ix, w).into_iter().find(known).filter(|s| !ix.files[s.file as usize].test)
}

pub fn std_places<'a>(ix: &'a Index, name: &str) -> Vec<Place<'a>> {
    let found = ix.exact.defined_under("third_party/libc++/", |path, offset| ix.by_path.get(path).is_some_and(|&f| word_at(ix.src(&ix.files[f as usize]), offset) == name.as_bytes()));
    found
        .into_iter()
        .filter_map(|(path, offset)| {
            let f = &ix.files[*ix.by_path.get(path)? as usize];
            Some(Place { path: &f.path, line: f.line_at(offset), sure: false })
        })
        .take(MAX_LINKED)
        .collect()
}

pub fn rank<'a>(ix: &'a Index, w: &Where) -> Vec<&'a Sym> {
    let mut enclosing = vec![];
    if let Some(&fi) = ix.by_path.get(&w.path) {
        for s in ix.file_syms(fi) {
            if s.line <= w.line && w.line <= s.end && s.end > s.line {
                enclosing.push(last_scope(&s.scope));
                enclosing.push(&s.name);
            }
        }
    }
    let torque = w.path.ends_with(".tq");
    let public = w.path.starts_with("include/") || w.path.starts_with("src/api/");
    let from_arch = ix.kind.arch_of(&w.path);
    let dir = w.path.rfind('/').map_or("", |d| &w.path[..d + 1]);
    let score = |s: &Sym| {
        let f = &ix.files[s.file as usize];
        let scope = last_scope(&s.scope);
        let mut n = 0;
        if !w.qual.is_empty() && scope == w.qual {
            n += 100;
        }
        if !s.decl {
            n += 40;
        }
        if !w.path.is_empty() {
            n += match () {
                _ if f.path == w.path => 30,
                _ if ix.kind.stem(&f.path) == ix.kind.stem(&w.path) => 20,
                _ => 0,
            };
            if f.path.starts_with(dir) {
                n += 10;
            }
        }
        if w.qual.is_empty() && !matches!(scope, "" | "internal") && enclosing.contains(&scope) {
            n += 50;
        }
        if torque == s.kind.contains("orque") {
            n += 25;
        }
        if s.is_type() {
            n += 15 + ((s.end - s.line) / 40).min(15) as i32;
        }
        if f.path.starts_with("include/") && !public {
            n -= 20;
        }
        if f.foreign() && f.arch != from_arch {
            n -= 60;
        }
        if f.test && !ix.kind.is_test(&w.path) {
            n -= 80;
        }
        n
    };
    let mut found: Vec<(&Sym, i32)> = vec![];
    let bonus = if w.qual.is_empty() { -20 } else { 200 };
    for (name, kind) in ix.kind.aliases(&w.name, &w.qual) {
        found.extend(ix.defs_of(&name).filter(|s| s.kind.contains(kind)).map(|s| (s, score(s) + bonus)));
    }
    for s in ix.defs_of(&w.name) {
        if !found.iter().any(|f| std::ptr::eq(f.0, s)) {
            found.push((s, score(s)));
        }
    }
    if w.qual == "std" {
        found.retain(|(s, _)| ix.files[s.file as usize].path.starts_with("third_party/libc++/"));
    }
    found.sort_by_key(|f| Reverse(f.1));
    found.into_iter().map(|f| f.0).collect()
}

fn fuzzy(q: &str, name: &str, lower: &str) -> Option<i32> {
    let (q, nb, lb) = (q.as_bytes(), name.as_bytes(), lower.as_bytes());
    if q.len() > lb.len() {
        return None;
    }
    let word_start = |i: usize| i == 0 || nb[i].is_ascii_uppercase() || nb[i - 1] == b'_';
    if let Some(i) = memchr::memmem::find(lb, q) {
        let place = match () {
            _ if q.len() == lb.len() => 1000,
            _ if i == 0 => 500,
            _ if word_start(i) => 300,
            _ => 0,
        };
        return Some(1000 - nb.len() as i32 + place);
    }
    let (mut n, mut j, mut last) = (300 - nb.len() as i32, 0, usize::MAX - 1);
    for (i, c) in lb.iter().enumerate() {
        if j < q.len() && *c == q[j] {
            n += match () {
                _ if word_start(i) => 20,
                _ if last + 1 == i => 8,
                _ => -6,
            };
            last = i;
            j += 1;
        }
    }
    (j == q.len() && n >= 200).then_some(n)
}

fn weight(ix: &Index, s: &Sym) -> i32 {
    let f = &ix.files[s.file as usize];
    let mut n = match s.kind {
        _ if s.is_type() => 120,
        "runtime" | "bytecode" => 100,
        k if k.starts_with("builtin") => 100,
        "flag" => 90,
        "member" | "enumerator" | "variable" => -60,
        _ => 0,
    };
    if s.is_type() {
        n += (((s.end - s.line) / 20) as i32).min(60);
    }
    if s.decl {
        n -= 30;
    }
    if s.is_type() && s.end == s.line {
        n -= 60;
    }
    if f.foreign() {
        n -= 100;
    }
    if f.test {
        n -= 300;
    }
    n
}

fn starts_word(name: &[u8], i: usize) -> bool {
    let upper = |k: usize| name.get(k).is_some_and(u8::is_ascii_uppercase);
    i == 0 || !name[i - 1].is_ascii_alphanumeric() || upper(i) && (!upper(i - 1) || name.get(i + 1).is_some_and(u8::is_ascii_lowercase)) || name[i].is_ascii_digit() != name[i - 1].is_ascii_digit()
}

fn term_in(term: &[u8], name: &[u8], lower: &[u8]) -> Option<(i32, usize)> {
    let quality = |i: usize| {
        let end = i + term.len();
        match (starts_word(name, i), end == name.len() || starts_word(name, end)) {
            (true, true) => 260,
            (true, false) => 190,
            _ => 50,
        }
    };
    memchr::memmem::find_iter(lower, term).map(|i| (quality(i), i)).max_by_key(|&(n, i)| (n, Reverse(i)))
}

const MAX_LINKED: usize = 12;
const WEAK: i32 = 700;
const CONCEPT: i32 = 10_000;
const SAME_NAME: usize = 3;

fn is_initials(q: &str, name: &str) -> bool {
    let name = name.as_bytes();
    let mut initials = (0..name.len()).filter(|&i| name[i].is_ascii_alphabetic() && starts_word(name, i)).map(|i| name[i].to_ascii_lowercase());
    q.len() > 1 && q.bytes().all(|b| initials.next() == Some(b)) && initials.next().is_none()
}

fn popularity(ix: &Index, name: &str) -> i32 {
    (ix.refs(name).len() as u32 + 1).ilog2() as i32 * 7
}

fn around(ix: &Index, s: &Sym, term: &str) -> Option<i32> {
    let inside = |text: &str| term_in(term.as_bytes(), text.as_bytes(), text.to_ascii_lowercase().as_bytes()).map(|t| t.0);
    let scope = last_scope(&s.scope);
    let path = &ix.files[s.file as usize].path;
    let owner = inside(scope).map(|n| if scope.eq_ignore_ascii_case(term) { 280 } else { n * 2 / 3 });
    let space = s.scope.split("::").any(|part| part.eq_ignore_ascii_case(term)).then_some(150);
    let kind = s.kind.split(' ').any(|k| k.eq_ignore_ascii_case(term)).then_some(150);
    let place = inside(path).map(|n| n / 2);
    [owner, space, kind, place].into_iter().flatten().max()
}

fn by_words<'a>(ix: &'a Index, words: &[&str]) -> Vec<(i32, &'a Sym)> {
    let joined = words.concat();
    let by_name = |(i, low): (usize, &str)| {
        let name = &ix.sym_names[i];
        let found: Vec<_> = words.iter().map(|w| term_in(w.as_bytes(), name.as_bytes(), low.as_bytes())).collect();
        if found.iter().all(Option::is_none) {
            return None;
        }
        let covered: usize = words.iter().zip(&found).filter(|(_, f)| f.is_some()).map(|(w, _)| w.len()).sum();
        let mut n: i32 = found.iter().flatten().map(|f| f.0).sum::<i32>() + 300 * covered.min(name.len()) as i32 / name.len() as i32;
        if found.iter().all(Option::is_some) {
            n += 60 * words.len() as i32;
            if found.windows(2).all(|w| w[0].unwrap().1 < w[1].unwrap().1) {
                n += 60;
            }
            if low.len() >= joined.len() && low.bytes().filter(|&b| b != b'_').eq(joined.bytes()) {
                n += 400;
            }
        }
        Some((n + popularity(ix, name), i, found))
    };
    let names: Vec<_> = ix.sym_lower.par_iter().enumerate().with_min_len(4096).map(|(i, l)| (i, &**l)).filter_map(by_name).collect();
    names
        .par_iter()
        .flat_map_iter(|(n, i, found)| {
            ix.defs_of(&ix.sym_names[*i]).filter_map(move |s| {
                let missing = words.iter().zip(found).filter(|(_, f)| f.is_none());
                let rest: Option<i32> = missing.map(|(w, _)| around(ix, s, w)).sum();
                Some((n + rest? + weight(ix, s), s))
            })
        })
        .collect()
}

fn typo_distance(q: &[u8], name: &[u8]) -> usize {
    let mut before: Vec<usize> = vec![0; name.len() + 1];
    let mut older = before.clone();
    for (i, a) in q.iter().enumerate() {
        let mut row = vec![i + 1; name.len() + 1];
        for (j, b) in name.iter().enumerate() {
            row[j + 1] = (before[j] + (a != b) as usize).min(before[j + 1] + 1).min(row[j] + 1);
            if i > 0 && j > 0 && *a == name[j - 1] && q[i - 1] == *b {
                row[j + 1] = row[j + 1].min(older[j - 1] + 1);
            }
        }
        older = std::mem::replace(&mut before, row);
    }
    before.into_iter().min().unwrap_or(q.len())
}

fn by_typo<'a>(ix: &'a Index, q: &str) -> Vec<(i32, &'a Sym)> {
    let allowed = match q.len() {
        0..4 => return vec![],
        4..8 => 1,
        _ => 2,
    };
    let near = |(i, low): (usize, &str)| {
        let far = typo_distance(q.as_bytes(), low.as_bytes());
        (low.len() + allowed >= q.len() && far <= allowed).then(|| {
            let s = ix.defs_of(&ix.sym_names[i]).max_by_key(|s| weight(ix, s))?;
            Some((1000 - 200 * far as i32 - low.len().abs_diff(q.len()) as i32 * 8 + popularity(ix, &s.name) + weight(ix, s), s))
        })?
    };
    ix.sym_lower.par_iter().enumerate().with_min_len(4096).map(|(i, l)| (i, &**l)).filter_map(near).collect()
}

pub fn symbols<'a>(ix: &'a Index, q: &str, limit: usize) -> Vec<&'a Sym> {
    let lower = q.trim().to_ascii_lowercase();
    let words: Vec<&str> = lower.split(|c: char| c.is_whitespace() || "/.:->(),;*&".contains(c)).filter(|w| !w.is_empty()).collect();
    let mut hits = match words[..] {
        [] => return vec![],
        [word] => by_name(ix, word, limit),
        _ => by_words(ix, &words),
    };
    if hits.is_empty() && words.len() > 2 {
        let without = |skip: usize| words.iter().enumerate().filter(|w| w.0 != skip).map(|w| *w.1).collect::<Vec<_>>();
        hits = (0..words.len()).flat_map(|skip| by_words(ix, &without(skip))).collect();
    }
    let best = hits.iter().map(|h| h.0).max().unwrap_or(0);
    if best < WEAK {
        hits.extend(by_typo(ix, &words.concat()));
    }
    for (i, name) in ix.kind.concept(&words.join(" ")).iter().enumerate() {
        let known = ix.defs_of(name).filter(|s| s.is_type() && !ix.files[s.file as usize].test).max_by_key(|s| weight(ix, s));
        hits.extend(known.map(|s| (CONCEPT - i as i32, s)));
    }
    hits.par_sort_by_key(|h| (Reverse(h.0), h.1.decl, h.1.file, h.1.line));
    let mut defined: rustc_hash::FxHashSet<(&str, &str)> = rustc_hash::FxHashSet::default();
    let best = &hits[..hits.len().min(limit * 4)];
    defined.extend(best.iter().filter(|h| !h.1.decl).map(|h| (&*h.1.scope, &*h.1.name)));
    let mut shown: rustc_hash::FxHashSet<(u32, u32)> = rustc_hash::FxHashSet::default();
    let fresh = |s: &&Sym| (!s.decl || !defined.contains(&(&*s.scope, &*s.name))) && shown.insert((s.file, s.line));
    best.iter().map(|h| h.1).filter(fresh).take(limit).collect()
}

fn by_name<'a>(ix: &'a Index, q: &str, limit: usize) -> Vec<(i32, &'a Sym)> {
    let score = |(i, low): (usize, &str)| {
        let name = &ix.sym_names[i];
        let n = if is_initials(q, name) { Some(1450 - name.len() as i32) } else { fuzzy(q, name, low) };
        Some((n? + popularity(ix, name), i))
    };
    let mut names: Vec<(i32, usize)> = ix.sym_lower.par_iter().enumerate().with_min_len(4096).map(|(i, l)| (i, &**l)).filter_map(score).collect();
    let by = |a: &(i32, usize)| (Reverse(a.0), a.1);
    let keep = limit * 8;
    if names.len() > keep {
        names.select_nth_unstable_by_key(keep, by);
        names.truncate(keep);
    }
    let best = |&(n, i): &(i32, usize)| {
        let mut same: Vec<(i32, &Sym)> = ix.defs_of(&ix.sym_names[i]).map(|s| (n + weight(ix, s), s)).collect();
        same.sort_by_key(|s| Reverse(s.0));
        same.into_iter().take(SAME_NAME)
    };
    names.iter().flat_map(best).collect()
}

#[derive(Deserialize, Default, Clone)]
#[serde(default)]
pub struct Query {
    pub q: String,
    pub re: bool,
    pub case: bool,
    pub tests: bool,
    pub path: String,
    pub only: String,
    pub within: String,
}

struct Filter<'a> {
    ix: &'a Index,
    file: u32,
    src: &'a [u8],
    quiet: Vec<(usize, usize, bool)>,
    only: &'a str,
    within: String,
}

impl Filter<'_> {
    fn new<'a>(ix: &'a Index, file: u32, q: &'a Query) -> Filter<'a> {
        let f = &ix.files[file as usize];
        let src = ix.src(f);
        let mut quiet = vec![];
        if !q.only.is_empty() {
            crate::lexer::lex(src, f.lang, |start, end, class| {
                if class == crate::lexer::COMMENT || class == crate::lexer::STRING {
                    quiet.push((start, end, class == crate::lexer::COMMENT));
                }
            });
        }
        Filter { ix, file, src, quiet, only: &q.only, within: q.within.to_ascii_lowercase() }
    }

    fn quiet_at(&self, at: usize) -> Option<bool> {
        let i = self.quiet.partition_point(|q| q.1 <= at);
        self.quiet.get(i).filter(|q| q.0 <= at).map(|q| q.2)
    }

    fn names(&self, line: u32, word: &[u8], declared: bool) -> bool {
        self.ix.file_syms(self.file).iter().any(|s| s.line == line && (declared || !s.decl) && s.name.as_bytes() == word)
    }

    fn calls(&self, end: usize) -> bool {
        let mut at = end;
        let skip = |at: &mut usize| {
            while self.src.get(*at).is_some_and(|b| b.is_ascii_whitespace()) {
                *at += 1;
            }
        };
        skip(&mut at);
        if self.src.get(at) == Some(&b'<') {
            let mut depth = 0;
            while let Some(&b) = self.src.get(at) {
                at += 1;
                match b {
                    b'<' => depth += 1,
                    b'>' => {
                        depth -= 1;
                        if depth == 0 {
                            break;
                        }
                    }
                    b';' | b'{' | b'}' => return false,
                    _ => {}
                }
            }
            skip(&mut at);
        }
        self.src.get(at) == Some(&b'(')
    }

    fn keeps(&self, start: usize, len: usize) -> bool {
        let f = &self.ix.files[self.file as usize];
        let line = f.line_at(start);
        if !self.within.is_empty() {
            let inside = self.ix.file_syms(self.file).iter().filter(|s| s.line <= line && line <= s.end && s.end > s.line).max_by_key(|s| s.line);
            if !inside.is_some_and(|s| s.name.to_ascii_lowercase().contains(&self.within)) {
                return false;
            }
        }
        let quiet = self.quiet_at(start);
        let word_start = (0..=start).rev().take_while(|&i| i == start || is_word(self.src[i])).last().unwrap_or(start);
        let word = word_at(self.src, word_start);
        let end = (word_start + word.len()).max(start + len);
        match self.only {
            "code" => quiet.is_none(),
            "comments" => quiet == Some(true),
            "defs" => quiet.is_none() && self.names(line, word, false),
            "calls" => quiet.is_none() && self.calls(end) && !self.names(line, word, true),
            _ => true,
        }
    }
}

#[derive(Serialize)]
pub struct FileHits<'a> {
    path: Located<&'a str>,
    layer: &'a str,
    arch: &'a str,
    test: bool,
    hits: Vec<(u32, usize, usize, String)>,
}

#[derive(Serialize, Default)]
pub struct Hits<'a> {
    total: usize,
    shown: usize,
    files: Vec<FileHits<'a>>,
}

impl<'a> Hits<'a> {
    pub fn merge(parts: impl IntoIterator<Item = Hits<'a>>) -> Hits<'a> {
        parts.into_iter().fold(Hits::default(), |mut all, part| {
            all.total += part.total;
            all.shown += part.shown;
            all.files.extend(part.files);
            all
        })
    }
}

const MAX_HITS: usize = 3000;

fn present<'a>(ix: &'a Index, mut found: Vec<(usize, Vec<(usize, usize)>)>) -> Hits<'a> {
    found.sort_by_key(|(i, _)| (ix.files[*i].rank(), *i));
    let total = found.iter().map(|f| f.1.len()).sum();
    let mut shown = 0;
    let mut files = vec![];
    for (i, spans) in found {
        if shown >= MAX_HITS {
            break;
        }
        let f = &ix.files[i];
        let hits: Vec<_> = spans
            .into_iter()
            .take(MAX_HITS - shown)
            .map(|(off, len)| {
                let ln = f.line_at(off);
                let line = ix.line(f, ln);
                let col = off - f.lines[ln as usize - 1] as usize;
                let end = (col + len).min(line.len());
                let from = if line.len() > 400 { col.saturating_sub(80) } else { 0 };
                let to = line.len().min(from + 400).max(end.min(from + 400));
                let s = |a: usize, b: usize| String::from_utf8_lossy(&line[a..b.max(a)]).into_owned();
                let (pre, mid) = (s(from, col), s(col, end.min(to)));
                let (a, b) = (pre.encode_utf16().count(), mid.encode_utf16().count());
                (ln, a, b, pre + &mid + &s(end.min(to), to))
            })
            .collect();
        shown += hits.len();
        files.push(FileHits { path: ix.located(&f.path), layer: &f.layer, arch: f.arch, test: f.test, hits });
    }
    Hits { total, shown, files }
}

pub fn references<'a>(ix: &'a Index, name: &str) -> Hits<'a> {
    let mut found: Vec<(usize, Vec<(usize, usize)>)> = vec![];
    for &p in ix.refs(name) {
        let (i, off) = match found.last() {
            Some((i, _)) if p < ix.files[*i].start + ix.files[*i].len => (*i, (p - ix.files[*i].start) as usize),
            _ => ix.locate(p),
        };
        match found.last_mut() {
            Some((j, v)) if *j == i => v.push((off, name.len())),
            _ => found.push((i, vec![(off, name.len())])),
        }
    }
    present(ix, found)
}

const LANGS: &[(&str, &[&str])] = &[
    ("cpp", &[".cc", ".h", ".cpp", ".hpp", ".inc", ".c"]),
    ("c++", &[".cc", ".h", ".cpp", ".hpp", ".inc", ".c"]),
    ("torque", &[".tq"]),
    ("tq", &[".tq"]),
    ("js", &[".js", ".mjs"]),
    ("javascript", &[".js", ".mjs"]),
    ("python", &[".py"]),
    ("py", &[".py"]),
    ("gn", &[".gn", ".gni"]),
];

#[derive(Default, Debug, PartialEq)]
pub struct Typed {
    pub words: String,
    pub files: Vec<String>,
    pub not_files: Vec<String>,
    pub exts: Vec<&'static str>,
    pub case: Option<bool>,
}

pub fn typed(q: &str) -> Result<Typed, String> {
    let mut t = Typed::default();
    let mut words = vec![];
    let mut rest = q.trim();
    while !rest.is_empty() {
        let (token, quoted, next) = if let Some(inner) = rest.strip_prefix('"') {
            let end = inner.find('"').unwrap_or(inner.len());
            (&inner[..end], true, inner.get(end + 1..).unwrap_or(""))
        } else {
            let end = rest.find(char::is_whitespace).unwrap_or(rest.len());
            (&rest[..end], false, &rest[end..])
        };
        rest = next.trim_start();
        let (key, value) = token.split_once(':').filter(|_| !quoted).unwrap_or(("", token));
        match key {
            "file" | "f" | "path" => t.files.push(value.to_string()),
            "-file" | "-f" | "-path" => t.not_files.push(value.to_string()),
            "lang" | "l" => t.exts.extend(LANGS.iter().find(|l| l.0.eq_ignore_ascii_case(value)).ok_or(format!("lang:{value} não existe; use cpp, torque, js, python ou gn"))?.1),
            "case" => t.case = Some(matches!(value, "yes" | "y" | "true" | "sim")),
            _ => words.push(token),
        }
    }
    t.words = words.join(" ");
    Ok(t)
}

pub fn text<'a>(ix: &'a Index, q: &Query) -> Result<Hits<'a>, String> {
    let t = typed(&q.q)?;
    if t.words.is_empty() {
        return Ok(Hits { total: 0, shown: 0, files: vec![] });
    }
    let path_re = |p: &String| RegexBuilder::new(p).case_insensitive(true).unicode(false).build().map_err(|e| format!("file:{p}: {e}"));
    let files = t.files.iter().map(path_re).collect::<Result<Vec<_>, _>>()?;
    let not_files = t.not_files.iter().map(path_re).collect::<Result<Vec<_>, _>>()?;
    let anywhere = !files.is_empty() || !t.exts.is_empty();
    let wanted = |path: &str, test: bool| {
        (if anywhere { q.tests || !test } else { q.tests || ix.kind.is_source(path) })
            && path.contains(&q.path)
            && files.iter().all(|r| r.is_match(path.as_bytes()))
            && !not_files.iter().any(|r| r.is_match(path.as_bytes()))
            && (t.exts.is_empty() || t.exts.iter().any(|e| path.ends_with(e)))
    };
    let pattern = if q.re { t.words.clone() } else { regex::escape(&t.words) };
    let re = RegexBuilder::new(&pattern).case_insensitive(!t.case.unwrap_or(q.case)).multi_line(true).unicode(false).build().map_err(|e| e.to_string())?;
    let found = ix
        .files
        .par_iter()
        .enumerate()
        .filter(|(_, f)| wanted(&f.path, f.test))
        .filter_map(|(i, f)| {
            let src = ix.src(f);
            let mut filter: Option<Filter> = None;
            let mut hits = vec![];
            let mut at = 0;
            while at < src.len() && hits.len() < MAX_HITS {
                let Some(m) = re.find_at(src, at) else { break };
                if m.is_empty() {
                    at = m.end() + 1;
                    continue;
                }
                let filter = filter.get_or_insert_with(|| Filter::new(ix, i as u32, q));
                if (!q.only.is_empty() || !q.within.is_empty()) && !filter.keeps(m.start(), m.len()) {
                    at = m.end().max(m.start() + 1);
                    continue;
                }
                hits.push((m.start(), m.len()));
                at = crate::lexer::line_end(src, m.start()).max(m.start() + 1);
            }
            (!hits.is_empty()).then_some((i, hits))
        })
        .collect();
    Ok(present(ix, found))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_calls_and_reads_are_told_apart() {
        let at = |src: &str| access(src.as_bytes(), src.find("x_").unwrap());
        assert_eq!(at("x_ = 1;"), "write");
        assert_eq!(at("x_ += n;"), "write");
        assert_eq!(at("++x_;"), "write");
        assert_eq!(at("x_--;"), "write");
        assert_eq!(at("if (x_ == 1)"), "read");
        assert_eq!(at("a <= x_ >= b"), "read");
        assert_eq!(at("x_(3);"), "call");
        assert_eq!(at("return x_;"), "read");
    }

    #[test]
    fn compiler_builtins_are_known() {
        for name in ["__attribute__", "__builtin_expect", "__has_feature", "__FILE__", "_MSC_VER"] {
            assert!(is_builtin(name), "{name}");
        }
        for name in ["V8_ALLOW_UNUSED", "attribute", "__foo", "V8_HAS_ATTRIBUTE_UNUSED"] {
            assert!(!is_builtin(name), "{name}");
        }
    }

    #[test]
    fn code_search_filters_are_read_from_the_query() {
        let t = typed(r#"file:maglev -file:arm64 lang:cpp case:yes "Build Check" Smi"#).unwrap();
        assert_eq!(t.files, ["maglev"]);
        assert_eq!(t.not_files, ["arm64"]);
        assert!(t.exts.contains(&".cc"));
        assert_eq!(t.case, Some(true));
        assert_eq!(t.words, "Build Check Smi");
        assert_eq!(typed("a::b").unwrap().words, "a::b");
        assert!(typed("lang:cobol x").is_err());
    }

    #[test]
    fn words_start_at_capitals_underscores_and_digits() {
        let starts = |name: &str| (0..name.len()).filter(|&i| starts_word(name.as_bytes(), i)).collect::<Vec<_>>();
        assert_eq!(starts("JSArrayBuffer"), [0, 2, 7]);
        assert_eq!(starts("Runtime_LoadIC_Miss"), [0, 8, 12, 15]);
        assert_eq!(starts("Float64Add"), [0, 5, 7]);
    }

    #[test]
    fn initials_name_a_class() {
        assert!(is_initials("mgb", "MaglevGraphBuilder"));
        assert!(!is_initials("mg", "MaglevGraphBuilder"));
        assert!(!is_initials("mgbx", "MaglevGraphBuilder"));
    }

    #[test]
    fn typos_are_counted_once() {
        assert_eq!(typo_distance(b"chekcmaps", b"checkmaps"), 1);
        assert_eq!(typo_distance(b"scavnger", b"scavengerjob"), 1);
        assert_eq!(typo_distance(b"heap", b"heap"), 0);
    }
}
