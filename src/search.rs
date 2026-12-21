use crate::index::{Index, Sym, last_scope};
use crate::v8;
use rayon::prelude::*;
use regex::bytes::RegexBuilder;
use serde::{Deserialize, Serialize};
use std::cmp::Reverse;

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct Where {
    pub name: String,
    pub qual: String,
    pub path: String,
    pub line: u32,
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
    let from_arch = v8::arch_of(&w.path);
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
                _ if v8::stem(&f.path) == v8::stem(&w.path) => 20,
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
        if f.test && !v8::is_test(&w.path) {
            n -= 80;
        }
        n
    };
    let mut found: Vec<(&Sym, i32)> = vec![];
    let bonus = if w.qual.is_empty() { -20 } else { 200 };
    for (name, kind) in v8::aliases(&w.name, &w.qual) {
        found.extend(ix.defs_of(&name).filter(|s| s.kind.contains(kind)).map(|s| (s, score(s) + bonus)));
    }
    for s in ix.defs_of(&w.name) {
        if !found.iter().any(|f| std::ptr::eq(f.0, s)) {
            found.push((s, score(s)));
        }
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

pub fn symbols<'a>(ix: &'a Index, q: &str, limit: usize) -> Vec<&'a Sym> {
    let q = q.trim().to_ascii_lowercase();
    let mut hits: Vec<(i32, &Sym)> = match q.rsplit_once("::") {
        Some((scope, name)) => ix
            .syms
            .par_iter()
            .filter(|s| {
                let (a, b) = (s.scope.as_bytes(), scope.as_bytes());
                a.len() >= b.len() && a[a.len() - b.len()..].eq_ignore_ascii_case(b)
            })
            .filter_map(|s| Some((fuzzy(name, &s.name, &s.name.to_ascii_lowercase())? + weight(ix, s), s)))
            .collect(),
        None if q.is_empty() => return vec![],
        None => {
            let mut names: Vec<(i32, usize)> = ix
                .sym_lower
                .par_iter()
                .enumerate()
                .with_min_len(4096)
                .filter_map(|(i, low)| Some((fuzzy(&q, &ix.sym_names[i], low)?, i)))
                .collect();
            let by = |a: &(i32, usize)| (Reverse(a.0), a.1);
            let keep = limit * 4;
            if names.len() > keep {
                names.select_nth_unstable_by_key(keep, by);
                names.truncate(keep);
            }
            names.sort_unstable_by_key(by);
            names
                .iter()
                .filter_map(|&(n, i)| {
                    let s = ix.defs_of(&ix.sym_names[i]).max_by_key(|s| weight(ix, s))?;
                    Some((n + weight(ix, s), s))
                })
                .collect()
        }
    };
    hits.sort_by_key(|h| Reverse(h.0));
    hits.truncate(limit);
    hits.into_iter().map(|h| h.1).collect()
}

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct Query {
    pub q: String,
    pub re: bool,
    pub case: bool,
    pub tests: bool,
    pub path: String,
}

#[derive(Serialize)]
pub struct FileHits<'a> {
    path: &'a str,
    layer: &'a str,
    arch: &'a str,
    test: bool,
    hits: Vec<(u32, usize, usize, String)>,
}

#[derive(Serialize)]
pub struct Hits<'a> {
    total: usize,
    shown: usize,
    files: Vec<FileHits<'a>>,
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
        files.push(FileHits { path: &f.path, layer: &f.layer, arch: f.arch, test: f.test, hits });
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

pub fn text<'a>(ix: &'a Index, q: &Query) -> Result<Hits<'a>, String> {
    if q.q.is_empty() {
        return Ok(Hits { total: 0, shown: 0, files: vec![] });
    }
    let pattern = if q.re { q.q.clone() } else { regex::escape(&q.q) };
    let re = RegexBuilder::new(&pattern)
        .case_insensitive(!q.case)
        .multi_line(true)
        .unicode(false)
        .build()
        .map_err(|e| e.to_string())?;
    let found = ix
        .files
        .par_iter()
        .enumerate()
        .filter(|(_, f)| (q.tests || v8::is_source(&f.path)) && f.path.contains(&q.path))
        .filter_map(|(i, f)| {
            let src = ix.src(f);
            let mut hits = vec![];
            let mut at = 0;
            while at < src.len() && hits.len() < MAX_HITS {
                let Some(m) = re.find_at(src, at) else { break };
                if m.is_empty() {
                    at = m.end() + 1;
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
