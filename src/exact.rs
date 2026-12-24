use crate::clang::{Clang, Cursor, Place};
use crate::index::{Index, Res};
use crate::torque::{self, Script};
use rayon::prelude::*;
use rustc_hash::{FxHashMap, FxHashSet};
use std::ffi::{c_int, c_void};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Instant;

const HOLES: u32 = 1 << 31;
const NONE: u32 = u32::MAX;
const GUESS: u32 = 1 << 31;
const MAGIC: &[u8; 8] = b"exodon03";
const UNIT_MEMORY_MB: usize = 1300;
const CHECKPOINT: usize = 100;
const MAX_VOTES: usize = 8;

const METHOD: c_int = 21;
const PARAMETER: c_int = 10;
const VARIABLE: c_int = 9;
const OVERLOADED: c_int = 49;
const MACRO_DEFINITION: c_int = 501;
const MACRO_USE: c_int = 502;
const TYPE_REFERENCE: c_int = 43;

const SKIP: c_int = 1;
const RECURSE: c_int = 2;

type At = (u32, u32);

#[derive(Clone, Copy)]
struct Symbol {
    def: At,
    decl: At,
    twin: u32,
    key: u64,
}

impl Symbol {
    const EMPTY: Symbol = Symbol { def: (NONE, 0), decl: (NONE, 0), twin: NONE, key: 0 };
}

struct Source {
    path: String,
    hash: u64,
    unit: u32,
    state: u32,
    refs: Vec<(u32, u32)>,
}

#[derive(Default)]
pub struct Exact {
    files: Vec<Source>,
    symbols: Vec<Symbol>,
    overrides: Vec<(u32, u32)>,
    by_path: FxHashMap<String, u32>,
    uses: Vec<(u32, u32, u32)>,
    named: FxHashMap<Box<[u8]>, Vec<At>>,
}

pub struct Target<'a> {
    pub path: &'a str,
    pub offset: usize,
    pub sure: bool,
}

pub enum Answer<'a> {
    Found(Target<'a>),
    Outside,
}

pub fn fnv(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf29ce484222325, |h, &b| (h ^ b as u64).wrapping_mul(0x100000001b3))
}

pub fn cache_file(repo: &Path) -> PathBuf {
    let cache = std::env::var_os("XDG_CACHE_HOME").map(PathBuf::from).unwrap_or_else(|| {
        let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
        home.join(".cache")
    });
    cache.join("exodon").join(format!("{:016x}.index", fnv(repo.as_os_str().as_encoded_bytes())))
}

pub fn is_word(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

pub fn word_at(src: &[u8], at: usize) -> &[u8] {
    let rest = src.get(at..).unwrap_or_default();
    &rest[..rest.iter().position(|&b| !is_word(b)).unwrap_or(rest.len())]
}

fn macro_end(text: &[u8], start: usize) -> usize {
    let mut from = start.min(text.len());
    while let Some(n) = memchr::memchr(b'\n', &text[from..]) {
        if !text[..from + n].trim_ascii_end().ends_with(b"\\") {
            return from + n;
        }
        from += n + 1;
    }
    text.len()
}

pub fn tidy(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for part in path.components() {
        match part {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            p => out.push(p),
        }
    }
    out
}

impl Exact {
    pub fn is_current(ix: &Index, path: &str, hash: u64) -> bool {
        ix.by_path.get(path).is_some_and(|&n| fnv(ix.src(&ix.files[n as usize])) == hash)
    }

    pub fn read(repo: &Path) -> Exact {
        fs::read(cache_file(repo)).ok().and_then(|b| Exact::decode(&b)).unwrap_or_default()
    }

    pub fn headers(&self) -> Vec<String> {
        self.files.iter().filter(|f| f.unit == NONE && (crate::v8::is_system(&f.path) || f.path.starts_with("out/"))).map(|f| f.path.clone()).collect()
    }

    pub fn load(ix: &Index, mut exact: Exact) -> Exact {
        let started = Instant::now();
        let mut current = 0;
        for (i, f) in exact.files.iter_mut().enumerate() {
            let Some(&n) = ix.by_path.get(&f.path) else { continue };
            if fnv(ix.src(&ix.files[n as usize])) == f.hash || f.hash == 0 && (crate::v8::is_system(&f.path) || f.path.starts_with("out/")) {
                exact.by_path.insert(f.path.clone(), i as u32);
                current += !f.refs.is_empty() as usize;
            }
        }
        let mut uses: Vec<(u32, u32, u32)> = exact
            .by_path
            .values()
            .flat_map(|&file| exact.files[file as usize].refs.iter().filter(|r| r.1 & GUESS == 0).map(move |r| (r.1, file, r.0)))
            .map(|(id, file, at)| (exact.canonical(id), file, at))
            .collect();
        uses.par_sort_unstable();
        uses.dedup();
        exact.uses = uses;
        let mut named: FxHashMap<Box<[u8]>, Vec<At>> = FxHashMap::default();
        for s in exact.symbols.iter().filter(|s| s.twin == NONE) {
            let at = if s.def.0 != NONE { s.def } else { s.decl };
            if at.0 == NONE {
                continue;
            }
            let Some(&n) = exact.by_path.get(&exact.files[at.0 as usize].path).and_then(|_| ix.by_path.get(&exact.files[at.0 as usize].path)) else { continue };
            let word = word_at(ix.src(&ix.files[n as usize]), at.1 as usize);
            if word.is_empty() {
                continue;
            }
            let all = named.entry(word.into()).or_default();
            if !all.contains(&at) && all.len() < 2 {
                all.push(at);
            }
        }
        exact.named = named;
        eprintln!("exact index: {current} files in {:?}", started.elapsed());
        exact
    }

    pub fn resolve(&self, path: &str, offset: usize) -> Option<Answer<'_>> {
        let f = &self.files[*self.by_path.get(path)? as usize];
        let i = f.refs.binary_search_by_key(&(offset as u32), |r| r.0).ok()?;
        let (id, sure) = (f.refs[i].1 & !GUESS, f.refs[i].1 & GUESS == 0);
        let symbol = self.implemented(id);
        let known = |at: At| at.0 != NONE && self.by_path.contains_key(&self.files[at.0 as usize].path);
        let Some(at) = [symbol.def, symbol.decl].into_iter().find(|&at| known(at)) else {
            let at = [symbol.def, symbol.decl].into_iter().find(|at| at.0 != NONE)?;
            return (!self.files[at.0 as usize].path.starts_with("out/")).then_some(Answer::Outside);
        };
        Some(Answer::Found(Target { path: &self.files[at.0 as usize].path, offset: at.1 as usize, sure }))
    }

    fn canonical(&self, id: u32) -> u32 {
        match self.symbols[id as usize].twin {
            NONE => id,
            twin => twin,
        }
    }

    pub fn symbol_at(&self, path: &str, offset: usize) -> Option<u32> {
        let f = &self.files[*self.by_path.get(path)? as usize];
        let i = f.refs.binary_search_by_key(&(offset as u32), |r| r.0).ok()?;
        (f.refs[i].1 & GUESS == 0).then(|| self.canonical(f.refs[i].1))
    }

    pub fn uses_of(&self, id: u32) -> impl Iterator<Item = (&str, usize)> {
        let start = self.uses.partition_point(|u| u.0 < id);
        self.uses[start..].iter().take_while(move |u| u.0 == id).map(|u| (self.files[u.1 as usize].path.as_str(), u.2 as usize))
    }

    pub fn is_empty(&self) -> bool {
        self.files.is_empty()
    }

    pub fn compiles(&self, path: &str) -> bool {
        self.by_path.get(path).is_some_and(|&f| !self.files[f as usize].refs.is_empty())
    }

    pub fn touched(&self, path: &str, from: usize, to: usize) -> bool {
        let refs = self.by_path.get(path).map_or(&[][..], |&f| &self.files[f as usize].refs[..]);
        let start = refs.partition_point(|r| (r.0 as usize) < from);
        refs.get(start).is_some_and(|r| (r.0 as usize) < to)
    }

    pub fn refs_between(&self, path: &str, from: usize, to: usize) -> impl Iterator<Item = (usize, u32)> + '_ {
        let refs = self.by_path.get(path).map_or(&[][..], |&f| &self.files[f as usize].refs[..]);
        let start = refs.partition_point(|r| (r.0 as usize) < from);
        refs[start..].iter().take_while(move |r| (r.0 as usize) < to).filter(|r| r.1 & GUESS == 0).map(|r| (r.0 as usize, self.canonical(r.1)))
    }

    fn family_of(&self, id: u32) -> Vec<u32> {
        let id = self.canonical(id);
        std::iter::once(id).chain((0..self.symbols.len() as u32).filter(|&i| i != id && self.symbols[i as usize].twin == id)).collect()
    }

    pub fn defined_under<'a>(&'a self, prefix: &str, wanted: impl Fn(&str, usize) -> bool) -> Vec<(&'a str, usize)> {
        let files: FxHashSet<u32> = (0..self.files.len() as u32).filter(|&f| self.files[f as usize].path.starts_with(prefix)).collect();
        let mut found: Vec<(&str, usize)> = self
            .symbols
            .iter()
            .filter(|s| s.def.0 != NONE && files.contains(&s.def.0))
            .map(|s| (self.files[s.def.0 as usize].path.as_str(), s.def.1 as usize))
            .filter(|&(p, o)| wanted(p, o))
            .collect();
        found.sort_unstable();
        found.dedup();
        found
    }

    pub fn only(&self, name: &str) -> Option<(&str, usize)> {
        match self.named.get(name.as_bytes())?.as_slice() {
            [at] => Some((self.files[at.0 as usize].path.as_str(), at.1 as usize)),
            _ => None,
        }
    }

    pub fn places_of(&self, id: u32) -> Vec<(&str, usize)> {
        let at = |a: At| (a.0 != NONE).then(|| (self.files[a.0 as usize].path.as_str(), a.1 as usize));
        self.family_of(id).into_iter().flat_map(|i| [self.symbols[i as usize].def, self.symbols[i as usize].decl]).filter_map(at).collect()
    }

    pub fn overridden(&self, id: u32) -> Vec<u32> {
        let own = self.family_of(id);
        let mut bases: Vec<u32> = self.overrides.iter().filter(|o| own.contains(&o.1)).map(|o| self.canonical(o.0)).collect();
        bases.sort_unstable();
        bases.dedup();
        bases
    }

    pub fn where_is(&self, id: u32) -> Option<(&str, usize)> {
        let symbol = self.implemented(id);
        [symbol.def, symbol.decl].into_iter().find(|at| at.0 != NONE && self.by_path.contains_key(&self.files[at.0 as usize].path)).map(|at| (self.files[at.0 as usize].path.as_str(), at.1 as usize))
    }

    pub fn overrides_of(&self, id: u32) -> Vec<(&str, usize)> {
        let ids: Vec<u32> = (0..self.symbols.len() as u32).filter(|&i| i == id || self.symbols[i as usize].twin == id).collect();
        let mut found: Vec<(&str, usize)> = ids
            .iter()
            .flat_map(|&base| {
                let start = self.overrides.partition_point(|o| o.0 < base);
                self.overrides[start..].iter().take_while(move |o| o.0 == base)
            })
            .filter_map(|o| self.where_is(o.1))
            .collect();
        found.sort_unstable();
        found.dedup();
        found
    }

    fn implemented(&self, id: u32) -> Symbol {
        let symbol = self.symbols[id as usize];
        if symbol.def.0 != NONE {
            return symbol;
        }
        let from = self.overrides.partition_point(|o| o.0 < id);
        let mut all = self.overrides[from..].iter().take_while(|o| o.0 == id);
        match (all.next(), all.next()) {
            (Some(only), None) => self.symbols[only.1 as usize],
            (None, _) if symbol.twin != NONE => {
                let twin = self.implemented(symbol.twin);
                Symbol { decl: if twin.decl.0 == NONE { symbol.decl } else { twin.decl }, ..twin }
            }
            _ => symbol,
        }
    }

    fn encode(&self) -> Vec<u8> {
        let mut out = MAGIC.to_vec();
        let mut put = |n: u32| out.extend_from_slice(&n.to_le_bytes());
        put(self.files.len() as u32);
        put(self.symbols.len() as u32);
        put(self.overrides.len() as u32);
        for s in &self.symbols {
            [s.def.0, s.def.1, s.decl.0, s.decl.1, s.twin, s.key as u32, (s.key >> 32) as u32].into_iter().for_each(&mut put);
        }
        for o in &self.overrides {
            [o.0, o.1].into_iter().for_each(&mut put);
        }
        for f in &self.files {
            out.extend_from_slice(&(f.path.len() as u32).to_le_bytes());
            out.extend_from_slice(&(f.refs.len() as u32).to_le_bytes());
            out.extend_from_slice(&f.unit.to_le_bytes());
            out.extend_from_slice(&f.state.to_le_bytes());
            out.extend_from_slice(&f.hash.to_le_bytes());
            out.extend_from_slice(f.path.as_bytes());
            for r in &f.refs {
                out.extend_from_slice(&r.0.to_le_bytes());
                out.extend_from_slice(&r.1.to_le_bytes());
            }
        }
        out
    }

    fn decode(bytes: &[u8]) -> Option<Exact> {
        let mut rest = bytes.strip_prefix(MAGIC)?;
        let mut take = |n: usize| {
            let (a, b) = rest.split_at_checked(n)?;
            rest = b;
            Some(a)
        };
        let word = |b: &[u8]| u32::from_le_bytes(b.try_into().unwrap());
        let pairs = |b: &[u8]| b.as_chunks::<8>().0.iter().map(|p| (word(&p[..4]), word(&p[4..]))).collect::<Vec<_>>();
        let counts: Vec<usize> = take(12)?.as_chunks::<4>().0.iter().map(|b| word(b) as usize).collect();
        let symbols = take(counts[1] * 28)?
            .as_chunks::<28>()
            .0
            .iter()
            .map(|b| {
                let n = |i: usize| word(&b[i * 4..i * 4 + 4]);
                Symbol { def: (n(0), n(1)), decl: (n(2), n(3)), twin: n(4), key: n(5) as u64 | (n(6) as u64) << 32 }
            })
            .collect();
        let overrides = pairs(take(counts[2] * 8)?);
        let mut files = Vec::with_capacity(counts[0]);
        for _ in 0..counts[0] {
            let (path, refs, unit, state) = (word(take(4)?) as usize, word(take(4)?) as usize, word(take(4)?), word(take(4)?));
            let hash = u64::from_le_bytes(take(8)?.try_into().unwrap());
            let path = std::str::from_utf8(take(path)?).ok()?.to_string();
            files.push(Source { path, hash, unit, state, refs: pairs(take(refs * 8)?) });
        }
        Some(Exact { files, symbols, overrides, by_path: FxHashMap::default(), uses: vec![], named: FxHashMap::default() })
    }
}

#[derive(serde::Deserialize)]
struct Compile {
    directory: PathBuf,
    command: String,
    file: String,
}

pub struct Unit {
    pub path: String,
    pub file: String,
    pub compiler: PathBuf,
    pub args: Vec<String>,
}

#[derive(Default)]
struct Merged {
    exact: Exact,
    file_ids: FxHashMap<String, u32>,
    symbol_ids: FxHashMap<u64, u32>,
    bodies: FxHashMap<At, Vec<(u32, u32)>>,
}

impl Merged {
    fn finished(&self) -> Exact {
        let mut files: Vec<Source> = self.exact.files.iter().map(|f| Source { path: f.path.clone(), refs: f.refs.clone(), ..*f }).collect();
        let mut extra: Vec<Vec<(u32, u32)>> = vec![vec![]; files.len()];
        let canonical = |id: u32| match self.exact.symbols[id as usize].twin {
            NONE => id,
            twin => twin,
        };
        for (at, votes) in &self.bodies {
            let mut merged: Vec<(u32, u32)> = vec![];
            for &(id, n) in votes {
                let id = canonical(id);
                match merged.iter_mut().find(|m| m.0 == id) {
                    Some(m) => m.1 += n,
                    None => merged.push((id, n)),
                }
            }
            let Some(best) = merged.iter().max_by_key(|v| (v.1, std::cmp::Reverse(v.0))) else { continue };
            extra[at.0 as usize].push((at.1, best.0 | if merged.len() == 1 { 0 } else { GUESS }));
        }
        for (f, extra) in files.iter_mut().zip(extra).filter(|(f, _)| f.unit != NONE) {
            let known: FxHashSet<u32> = f.refs.iter().map(|r| r.0).collect();
            f.refs.extend(extra.into_iter().filter(|r| !known.contains(&r.0)));
            f.refs.sort_unstable();
        }
        let mut overrides = self.exact.overrides.clone();
        overrides.sort_unstable();
        overrides.dedup();
        Exact { files, symbols: self.exact.symbols.clone(), overrides, by_path: FxHashMap::default(), uses: vec![], named: FxHashMap::default() }
    }

    fn file(&mut self, path: &str) -> u32 {
        if let Some(&id) = self.file_ids.get(path) {
            return id;
        }
        let id = self.exact.files.len() as u32;
        self.exact.files.push(Source { path: path.into(), hash: 0, unit: NONE, state: 0, refs: vec![] });
        self.file_ids.insert(path.into(), id);
        id
    }

    fn symbol(&mut self, key: u64) -> u32 {
        *self.symbol_ids.entry(key).or_insert_with(|| {
            self.exact.symbols.push(Symbol { key, ..Symbol::EMPTY });
            self.exact.symbols.len() as u32 - 1
        })
    }

    fn resume(exact: Exact, repo: &Path) -> Merged {
        let mut merged = Merged { exact, ..Merged::default() };
        let mut stale = vec![false; merged.exact.files.len()];
        for i in 0..merged.exact.files.len() {
            let f = &merged.exact.files[i];
            merged.file_ids.insert(f.path.clone(), i as u32);
            if f.unit == NONE {
                continue;
            }
            if f.hash != 0 && fs::read(repo.join(&f.path)).is_ok_and(|text| fnv(&text) == f.hash) {
                continue;
            }
            stale[i] = true;
            let f = &mut merged.exact.files[i];
            (f.hash, f.state) = (0, 0);
            f.refs.clear();
        }
        for (i, s) in merged.exact.symbols.iter_mut().enumerate() {
            merged.symbol_ids.insert(s.key, i as u32);
            for at in [&mut s.def, &mut s.decl] {
                if at.0 != NONE && stale[at.0 as usize] {
                    *at = (NONE, 0);
                }
            }
        }
        merged
    }

    fn wants(f: &Source, build: usize) -> bool {
        f.state == 0 || f.state & HOLES != 0 && f.state & 1 << build == 0
    }

    fn plan(&self, build: usize) -> (FxHashSet<String>, FxHashSet<String>) {
        let known = || self.exact.files.iter().filter(|f| f.unit != NONE);
        let done = known().filter(|f| !Self::wants(f, build)).map(|f| f.path.clone()).collect();
        let again = known().filter(|f| Self::wants(f, build)).map(|f| self.exact.files[f.unit as usize].path.clone()).collect();
        (done, again)
    }

    fn close(&mut self, build: usize) {
        for f in self.exact.files.iter_mut().filter(|f| f.state != 0) {
            f.state |= 1 << build;
        }
    }

    fn add(&mut self, walk: Walk, unit: &str) {
        let unit = self.file(unit);
        let ids: Vec<u32> = walk.files.iter().map(|f| self.file(&f.path)).collect();
        let at = |a: At| if a.0 == NONE { a } else { (ids[a.0 as usize], a.1) };
        let symbols: Vec<u32> = walk
            .symbols
            .iter()
            .map(|&(key, s)| {
                let id = self.symbol(if walk.salt == 0 { key } else { fnv(&[key.to_le_bytes(), walk.salt.to_le_bytes()].concat()) });
                if walk.salt != 0 && self.exact.symbols[id as usize].twin == NONE {
                    self.exact.symbols[id as usize].twin = self.symbol(key);
                }
                let known = &mut self.exact.symbols[id as usize];
                if known.def.0 == NONE {
                    known.def = at(s.def);
                }
                if known.decl.0 == NONE {
                    known.decl = at(s.decl);
                }
                id
            })
            .collect();
        for (at, symbol) in &walk.bodies {
            let votes = self.bodies.entry((ids[at.0 as usize], at.1)).or_default();
            let symbol = symbols[*symbol as usize];
            match votes.iter().position(|v| v.0 == symbol) {
                Some(i) => votes[i].1 += 1,
                None if votes.len() < MAX_VOTES => votes.push((symbol, 1)),
                None => {}
            }
        }
        for (f, id) in walk.files.into_iter().zip(ids).filter(|(f, _)| f.keep) {
            let known = &mut self.exact.files[id as usize];
            let filled: FxHashSet<u32> = known.refs.iter().map(|r| r.0).collect();
            if known.state == 0 {
                (known.hash, known.unit) = (fnv(&f.text), unit);
            }
            known.state |= 1 << walk.build | if f.holes { HOLES } else { 0 };
            known.refs.extend(f.refs.into_iter().filter(|r| !filled.contains(&r.0)).map(|(offset, r)| (offset, symbols[r.symbol as usize] | if r.sure { 0 } else { GUESS })));
            known.refs.sort_unstable();
        }
        self.exact.overrides.extend(walk.overrides.iter().map(|o| (symbols[o.0 as usize], symbols[o.1 as usize])));
    }
}

impl Merged {
    fn add_scripts(&mut self, scripts: Vec<Script>) {
        let ids: Vec<u32> = scripts.iter().map(|s| self.file(&s.path)).collect();
        for (s, &id) in scripts.iter().zip(&ids) {
            let mut refs = FxHashMap::default();
            for &(from, file, to) in &s.links {
                let at = (ids[file as usize], to);
                let symbol = self.symbol(fnv(format!("{}@{to}", scripts[file as usize].path).as_bytes()));
                self.exact.symbols[symbol as usize].def = at;
                self.exact.symbols[symbol as usize].decl = at;
                refs.insert(from, symbol);
            }
            let known = &mut self.exact.files[id as usize];
            (known.hash, known.unit, known.state) = (fnv(&s.text), id, 1);
            known.refs = refs.into_iter().collect();
            known.refs.sort_unstable();
        }
    }
}

struct Seen {
    path: String,
    keep: bool,
    holes: bool,
    text: Vec<u8>,
    refs: FxHashMap<u32, Found>,
}

struct Found {
    symbol: u32,
    sure: bool,
    weight: u8,
}

struct Walk<'a> {
    clang: &'a Clang,
    repo: &'a Path,
    out: &'a Path,
    salt: u64,
    build: usize,
    claimed: &'a Mutex<FxHashSet<String>>,
    files: Vec<Seen>,
    file_ids: FxHashMap<usize, u32>,
    symbols: Vec<(u64, Symbol)>,
    symbol_ids: FxHashMap<u64, u32>,
    by_cursor: FxHashMap<(usize, c_int), Option<u32>>,
    overrides: Vec<(u32, u32)>,
    expansions: FxHashMap<At, Vec<At>>,
    bodies: FxHashSet<(At, u32)>,
    macros: FxHashMap<Box<[u8]>, Vec<At>>,
    reached: FxHashMap<At, FxHashMap<Box<[u8]>, Vec<At>>>,
}

const MAX_REACHED: usize = 64;

fn params_of(text: &[u8], def: usize) -> Vec<&[u8]> {
    let name = word_at(text, def);
    let rest = &text[def + name.len()..];
    if rest.first() != Some(&b'(') {
        return vec![];
    }
    let close = memchr::memchr(b')', rest).unwrap_or(0);
    rest[1..close.max(1)].split(|&b| b == b',').map(|p| p.trim_ascii()).filter(|p| !p.is_empty()).collect()
}

impl Walk<'_> {
    fn reached_from(&mut self, at: At) -> Option<&FxHashMap<Box<[u8]>, Vec<At>>> {
        if !self.reached.contains_key(&at) {
            let mut queue: Vec<At> = self.expansions.get(&at)?.clone();
            let mut words: FxHashMap<Box<[u8]>, Vec<At>> = FxHashMap::default();
            let mut i = 0;
            while i < queue.len() {
                let def = queue[i];
                i += 1;
                let text = &self.files[def.0 as usize].text;
                let start = (def.1 as usize).min(text.len());
                let end = macro_end(text, start);
                let own = word_at(text, start);
                let params = params_of(text, start);
                let mut j = start + own.len();
                while j < end {
                    if !is_word(text[j]) || j > 0 && is_word(text[j - 1]) {
                        j += 1;
                        continue;
                    }
                    let w = word_at(&text[..end], j);
                    if !w[0].is_ascii_digit() && !params.contains(&w) {
                        words.entry(w.into()).or_default().push((def.0, j as u32));
                        if w != own
                            && queue.len() < MAX_REACHED
                            && let Some(more) = self.macros.get(w)
                        {
                            for &m in more {
                                if !queue.contains(&m) && queue.len() < MAX_REACHED {
                                    queue.push(m);
                                }
                            }
                        }
                    }
                    j += w.len().max(1);
                }
            }
            self.reached.insert(at, words);
        }
        self.reached.get(&at)
    }

    fn file(&mut self, handle: usize) -> u32 {
        if let Some(&id) = self.file_ids.get(&handle) {
            return id;
        }
        let full = tidy(&self.out.join(self.clang.file_name(handle)));
        let inside = full.strip_prefix(self.repo).ok().map(|p| p.to_string_lossy().into_owned());
        let ours = inside.as_ref().is_some_and(|p| p.starts_with("src/") || p.starts_with("include/") || p.starts_with("test/"));
        let path = inside.unwrap_or_else(|| full.to_string_lossy().into_owned());
        let keep = ours && self.claimed.lock().unwrap().insert(path.clone());
        let text = if ours { fs::read(&full).unwrap_or_default() } else { vec![] };
        let id = self.files.len() as u32;
        self.files.push(Seen { path, keep, holes: false, text, refs: FxHashMap::default() });
        self.file_ids.insert(handle, id);
        id
    }

    fn at(&mut self, c: Cursor) -> Option<At> {
        let Place { file, offset } = self.clang.place(c)?;
        Some((self.file(file), offset))
    }

    fn is_local(&self, c: Cursor) -> bool {
        const FUNCTIONS: [c_int; 6] = [8, METHOD, 24, 25, 26, 30];
        match c.kind {
            PARAMETER | 27..=29 => true,
            VARIABLE => self.clang.linkage(c) == 1 || self.clang.parent(c).is_some_and(|p| FUNCTIONS.contains(&p.kind)),
            _ => false,
        }
    }

    fn symbol(&mut self, c: Cursor) -> Option<u32> {
        let c = self.clang.pattern(c);
        let seen = (c.data[0] as usize, c.kind);
        if let Some(&id) = self.by_cursor.get(&seen) {
            return id;
        }
        let id = self.new_symbol(c);
        self.by_cursor.insert(seen, id);
        id
    }

    fn new_symbol(&mut self, c: Cursor) -> Option<u32> {
        let decl = self.at(c)?;
        let def = self.clang.definition(c).map(|d| self.clang.pattern(d)).and_then(|d| self.at(d));
        let usr = if self.is_local(c) || c.kind == MACRO_DEFINITION { String::new() } else { self.clang.usr(c) };
        let home = def.unwrap_or(decl);
        let place = |w: &Self| format!("{}@{}", w.files[home.0 as usize].path, home.1);
        let key = match self.clang.linkage(c) {
            _ if usr.is_empty() => fnv(place(self).as_bytes()),
            1..=3 => fnv(format!("{usr}|{}", self.files[home.0 as usize].path).as_bytes()),
            _ => fnv(usr.as_bytes()),
        };
        let def = if c.kind == MACRO_DEFINITION { Some(decl) } else { def };
        let id = *self.symbol_ids.entry(key).or_insert_with(|| {
            self.symbols.push((key, Symbol { decl, ..Symbol::EMPTY }));
            self.symbols.len() as u32 - 1
        });
        if let Some(def) = def {
            self.symbols[id as usize].1.def = def;
        }
        Some(id)
    }

    fn record(&mut self, at: At, symbol: u32, sure: bool, weight: u8) {
        let refs = &mut self.files[at.0 as usize].refs;
        if refs.get(&at.1).is_none_or(|f| (f.sure, f.weight) < (sure, weight)) {
            refs.insert(at.1, Found { symbol, sure, weight });
        }
    }

    fn names(&self, at: At, c: Cursor) -> bool {
        let text = &self.files[at.0 as usize].text;
        let word = word_at(text, at.1 as usize);
        let name = self.clang.spelling(c);
        let name = name.split('<').next().unwrap_or_default();
        !word.is_empty() && name.as_bytes() == word
    }

    fn see(&mut self, c: Cursor) -> c_int {
        let Some(mut at) = self.at(c) else { return RECURSE };
        if c.kind == MACRO_DEFINITION && !self.files[at.0 as usize].text.is_empty() {
            let name = word_at(&self.files[at.0 as usize].text, at.1 as usize);
            if !name.is_empty() {
                let name: Box<[u8]> = name.into();
                let all = self.macros.entry(name).or_default();
                if !all.contains(&at) {
                    all.push(at);
                }
            }
        }
        if !self.files[at.0 as usize].keep {
            return SKIP;
        }
        match c.kind {
            1..=39 | MACRO_DEFINITION => {
                let name = self.clang.spelling(c);
                if name.starts_with('~') && self.files[at.0 as usize].text.get(at.1 as usize) == Some(&b'~') {
                    at.1 += 1;
                } else if !self.names(at, c) {
                    self.see_body(at, c);
                    return RECURSE;
                }
                if let Some(id) = self.symbol(c) {
                    self.record(at, id, true, 3);
                    if c.kind == METHOD {
                        for base in self.clang.overridden(c) {
                            if let Some(base) = self.symbol(base) {
                                self.overrides.push((base, id));
                            }
                        }
                    }
                }
            }
            43..=50 | 101..=103 | MACRO_USE => {
                let Some(r) = (if c.kind == OVERLOADED { Some(c) } else { self.clang.referenced(c) }) else { return RECURSE };
                if r.kind == OVERLOADED {
                    self.see_overloads(at, r);
                } else if self.names(at, r)
                    && let Some(id) = self.symbol(r)
                {
                    self.record(at, id, true, if c.kind == TYPE_REFERENCE { 1 } else { 2 });
                } else {
                    self.see_body(at, r);
                }
                if c.kind == MACRO_USE
                    && let Some(def) = self.at(r)
                {
                    let all = self.expansions.entry(at).or_default();
                    if !all.contains(&def) {
                        all.push(def);
                    }
                }
            }
            _ => {}
        }
        RECURSE
    }

    fn note_holes(&mut self, root: Cursor) {
        for (from, to) in self.clang.skipped(root) {
            let id = self.file(from.file);
            let f = &mut self.files[id as usize];
            let text = f.text.get(from.offset as usize..to as usize).unwrap_or_default();
            f.holes |= text.split(|&b| b == b'\n').skip(1).any(|l| l.trim_ascii_start().first().is_some_and(|&b| b != b'#' && b != b'/'));
        }
    }

    fn see_body(&mut self, at: At, target: Cursor) {
        let name = self.clang.spelling(target);
        let name = name.split('<').next().unwrap_or_default().trim_start_matches('~');
        if name.is_empty() || !name.bytes().all(is_word) {
            return;
        }
        let Some(found) = self.reached_from(at).and_then(|w| w.get(name.as_bytes())).cloned() else { return };
        let (len, kind) = (name.len(), target.kind);
        let fits = |text: &[u8], at: usize| {
            let after = text.get(at + len..).unwrap_or_default().trim_ascii_start();
            let scoped = after.starts_with(b"::");
            let called = after.first().is_some_and(|&b| b == b'(' || b == b'{');
            match kind {
                2..=5 | 20 | 22 | 27 | 31..=33 | 36 => true,
                24 => called,
                _ => !scoped,
            }
        };
        let found: Vec<At> = found.into_iter().filter(|&(f, o)| fits(&self.files[f as usize].text, o as usize)).collect();
        if let Some(id) = self.symbol(target) {
            self.bodies.extend(found.into_iter().map(|at| (at, id)));
        }
    }

    fn see_overloads(&mut self, at: At, c: Cursor) {
        let all: Vec<Cursor> = self.clang.overloads(c).into_iter().filter(|&o| self.names(at, o)).collect();
        let ids: Vec<u32> = all.into_iter().filter_map(|o| self.symbol(o)).collect();
        let Some(&first) = ids.first() else { return };
        let best = ids.iter().copied().find(|&id| self.symbols[id as usize].1.def.0 != NONE).unwrap_or(first);
        self.record(at, best, ids.iter().all(|&id| id == first), 1);
    }
}

extern "C" fn visitor(c: Cursor, _: Cursor, state: *mut c_void) -> c_int {
    unsafe { &mut *(state as *mut Walk) }.see(c)
}

pub fn templates(repo: &Path, wanted: &str) -> Res<()> {
    instances_of(repo, &build_dirs(repo)?, wanted)
}

fn instances_of(repo: &Path, builds: &[PathBuf], wanted: &str) -> Res<()> {
    for build in builds {
        crate::instances::build(repo, build, units(repo, build, wanted)?)?;
    }
    Ok(())
}

fn build_dirs(repo: &Path) -> Res<Vec<PathBuf>> {
    let mut found: Vec<PathBuf> = fs::read_dir(repo.join("out")).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.join("build.ninja").is_file() && p.join("gen").is_dir()).collect();
    found.sort_by_key(|p| {
        let name = p.file_name().unwrap_or_default().to_string_lossy().into_owned();
        (!name.ends_with(".index"), !name.starts_with("x64"), !name.contains("debug"), name.len(), name)
    });
    let own = found.iter().filter(|p| p.extension().is_some_and(|e| e == "index")).count();
    found.truncate(own.max(1));
    if found.is_empty() { Err("no build in out/; build V8 once with gn and ninja".into()) } else { Ok(found) }
}

fn ninja(repo: &Path) -> PathBuf {
    let bundled = repo.join("third_party/ninja/ninja");
    if bundled.is_file() { bundled } else { "ninja".into() }
}

fn is_needed(target: &str) -> bool {
    const UNRELATED: [&str; 3] = ["/third_party/", "protobuf", "debug_helper"];
    target == torque::SERVER || target.starts_with("gen/") && (target.ends_with(".h") || target.ends_with(".inc")) && !UNRELATED.iter().any(|u| target.contains(u))
}

fn generate(repo: &Path, out: &Path) -> Res<()> {
    if out.extension().is_none_or(|e| e != "index") {
        return Ok(());
    }
    let started = Instant::now();
    let run = |args: &[&str]| Command::new(ninja(repo)).arg("-C").arg(out).args(args).output().map_err(|e| format!("ninja: {e}"));
    let list = run(&["-t", "targets", "all"])?;
    let list = String::from_utf8_lossy(&list.stdout).into_owned();
    let targets: Vec<&str> = list.lines().filter_map(|l| l.split_once(": ")).map(|t| t.0).filter(|t| is_needed(t)).collect();
    let jobs = workers().to_string();
    let done = run(&[&["-k", "0", "-j", &jobs], &targets[..]].concat())?;
    let text = String::from_utf8_lossy(&done.stdout);
    let last = text.lines().last().unwrap_or_default();
    eprintln!("{}: {} generated files checked in {:.1?}", out.display(), targets.len(), started.elapsed());
    if done.status.success() { Ok(()) } else { Err(format!("ninja in {}: {last}", out.display())) }
}

fn units(repo: &Path, out: &Path, wanted: &str) -> Res<Vec<Unit>> {
    let dump = Command::new(ninja(repo)).arg("-C").arg(out).args(["-t", "compdb", "cxx"]).output().map_err(|e| format!("ninja: {e}"))?;
    if !dump.status.success() || dump.stdout.is_empty() {
        return Err(format!("ninja -t compdb in {}: {}", out.display(), String::from_utf8_lossy(&dump.stderr).trim()));
    }
    let list: Vec<Compile> = serde_json::from_slice(&dump.stdout).map_err(|e| format!("ninja -t compdb: {e}"))?;
    let resources = fs::read_dir(repo.join("third_party/llvm-build/Release+Asserts/lib/clang")).ok().and_then(|mut d| d.next()?.ok()).ok_or("V8's Clang is not in third_party/llvm-build")?.path();
    let mut seen = FxHashSet::default();
    let mut units = vec![];
    for c in list {
        let file = tidy(&c.directory.join(&c.file));
        let Ok(path) = file.strip_prefix(repo) else { continue };
        if !path.to_string_lossy().starts_with(wanted) || !seen.insert(file.clone()) {
            continue;
        }
        let mut args = vec![];
        let words = split_command(&c.command);
        let compiler = tidy(&c.directory.join(words.first().map_or("clang++", |w| w.as_str())));
        let mut words = words.into_iter().skip(1).peekable();
        while let Some(w) = words.next() {
            match w.as_str() {
                "-MF" | "-o" => {
                    words.next();
                }
                "-MMD" | "-MD" | "-c" => {}
                "-Xclang" => match words.next() {
                    Some(add) if add == "-add-plugin" => {
                        words.nth(1);
                    }
                    Some(arg) if arg.starts_with("-plugin") => {
                        words.nth(1);
                    }
                    Some(other) => args.extend([w, other]),
                    None => {}
                },
                _ if w == c.file => {}
                _ => args.push(w),
            }
        }
        args.push(format!("-working-directory={}", c.directory.display()));
        args.push(format!("-resource-dir={}", resources.display()));
        args.extend(["-w", "-ferror-limit=0"].map(String::from));
        let path = path.to_string_lossy().into_owned();
        units.push(Unit { path, compiler, file: file.to_string_lossy().into_owned(), args });
    }
    units.sort_by_key(|u| std::cmp::Reverse(fs::metadata(&u.file).map_or(0, |m| m.len())));
    Ok(units)
}

fn split_command(s: &str) -> Vec<String> {
    let (mut words, mut word, mut open, mut quote) = (vec![], String::new(), false, None);
    let mut chars = s.chars();
    while let Some(c) = chars.next() {
        match (c, quote) {
            ('\\', None | Some('"')) => word.extend(chars.next()),
            (c, Some(q)) if c == q => quote = None,
            ('"' | '\'', None) => (quote, open) = (Some(c), true),
            (' ', None) => {
                if open || !word.is_empty() {
                    words.push(std::mem::take(&mut word));
                }
                open = false;
            }
            _ => word.push(c),
        }
    }
    if open || !word.is_empty() {
        words.push(word);
    }
    words
}

pub fn workers() -> usize {
    let info = fs::read_to_string("/proc/meminfo").unwrap_or_default();
    let free = info.lines().find_map(|l| l.strip_prefix("MemAvailable:")?.split_whitespace().next()?.parse::<usize>().ok());
    let fit = free.map_or(2, |kb| (kb / 1024).saturating_sub(1500) / UNIT_MEMORY_MB);
    let cores = std::thread::available_parallelism().map_or(2, |n| n.get());
    fit.clamp(1, cores.div_ceil(2))
}

pub fn build(repo: &Path, wanted: &str) -> Res<()> {
    let started = Instant::now();
    let clang = Clang::load(&repo.join("third_party/llvm-libclang/lib/libclang.so"))?;
    let target = cache_file(repo);
    let partial = target.with_extension("partial");
    fs::create_dir_all(target.parent().unwrap()).map_err(|e| e.to_string())?;
    let known = [&partial, &target].into_iter().find_map(|p| Exact::decode(&fs::read(p).ok()?)).unwrap_or_default();
    let merged = Mutex::new(Merged::resume(known, repo));
    let (mut covered, mut failed) = (FxHashSet::default(), 0);
    let builds = build_dirs(repo)?;
    for out in &builds {
        generate(repo, out)?;
    }
    let scripts: Vec<String> = torque::sources(repo).into_iter().filter(|p| p.starts_with(wanted) || p.starts_with("third_party/")).collect();
    let fresh = merged.lock().unwrap().plan(0).0;
    let reader = target.with_extension("torque");
    let outdated = fs::read_to_string(&reader).ok().as_deref() != Some(torque::READER);
    let torque_changed = outdated || scripts.iter().any(|p| !fresh.contains(p));
    let mut torque_read = false;
    std::thread::scope(|s| -> Res<()> {
        let torque = torque_changed.then(|| s.spawn(|| torque::read(repo, &builds[0].join(torque::SERVER))));
        for (n, out) in builds.iter().enumerate() {
            let mut units = units(repo, out, wanted)?;
            let all = units.len();
            let (done, again) = merged.lock().unwrap().plan(n);
            units.retain(|u| again.contains(&u.path) || covered.insert(u.path.clone()) && !done.contains(&u.path));
            let salt = if n == 0 { 0 } else { fnv(out.file_name().unwrap_or_default().as_encoded_bytes()) };
            eprintln!("{}: {} of {all} files to read", out.display(), units.len());
            failed += read_units(&clang, repo, out, salt, n, &units, &Mutex::new(done), &merged, &partial);
            if wanted == "src/" {
                merged.lock().unwrap().close(n);
            }
        }
        match torque.map(|t| t.join().unwrap()) {
            Some(Ok(read)) => {
                eprintln!("Torque: {} files, {} names", read.len(), read.iter().map(|s| s.links.len()).sum::<usize>());
                merged.lock().unwrap().add_scripts(read);
                torque_read = true;
            }
            Some(Err(e)) => eprintln!("Torque: {e}"),
            None => {}
        }
        Ok(())
    })?;
    if covered.is_empty() && scripts.is_empty() {
        return Err(format!("no compiled file starts with {wanted}"));
    }
    let exact = merged.into_inner().unwrap().finished();
    let written = fs::write(&partial, exact.encode()).and_then(|_| fs::rename(&partial, &target));
    written.map_err(|e| format!("{}: {e}", target.display()))?;
    if torque_read {
        fs::write(&reader, torque::READER).map_err(|e| format!("{}: {e}", reader.display()))?;
    }

    let refs: usize = exact.files.iter().map(|f| f.refs.len()).sum();
    eprintln!("{refs} names, {} symbols, {failed} files failed, in {:.0?}: {}", exact.symbols.len(), started.elapsed(), target.display());
    instances_of(repo, &builds, wanted)
}

#[allow(clippy::too_many_arguments)]
fn read_units(clang: &Clang, repo: &Path, out: &Path, salt: u64, build: usize, units: &[Unit], claimed: &Mutex<FxHashSet<String>>, merged: &Mutex<Merged>, partial: &Path) -> usize {
    let (next, failed) = (AtomicUsize::new(0), AtomicUsize::new(0));
    let worker = || {
        while let Some((i, unit)) = Some(next.fetch_add(1, Ordering::Relaxed)).and_then(|i| Some((i, units.get(i)?))) {
            let started = Instant::now();
            let mut walk = Walk {
                clang,
                repo,
                out,
                salt,
                build,
                claimed,
                files: vec![],
                file_ids: FxHashMap::default(),
                symbols: vec![],
                symbol_ids: FxHashMap::default(),
                by_cursor: FxHashMap::default(),
                overrides: vec![],
                expansions: FxHashMap::default(),
                bodies: FxHashSet::default(),
                macros: FxHashMap::default(),
                reached: FxHashMap::default(),
            };
            let errors = clang.parse(&unit.file, &unit.args, |root, errors| {
                clang.visit(root, visitor, &mut walk);
                walk.note_holes(root);
                errors
            });
            match errors {
                Ok(errors) => {
                    let mut merged = merged.lock().unwrap();
                    merged.add(walk, &unit.path);
                    if (i + 1) % CHECKPOINT == 0 {
                        let _ = fs::write(partial, merged.finished().encode());
                    }
                    drop(merged);
                    let note = if errors > 0 { format!(", {errors} errors") } else { String::new() };
                    eprintln!("{}/{} {} {:.1?}{note}", i + 1, units.len(), unit.path, started.elapsed());
                }
                Err(e) => {
                    failed.fetch_add(1, Ordering::Relaxed);
                    eprintln!("{e}");
                }
            }
        }
    };
    std::thread::scope(|s| {
        for _ in 0..workers().min(units.len()) {
            std::thread::Builder::new().stack_size(64 << 20).spawn_scoped(s, worker).expect("thread");
        }
    });
    failed.into_inner()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn commands_keep_quoted_words_together() {
        assert_eq!(split_command(r#"clang++ -DREV=\"a-1\" '-DNAME=a b'  "" x\ y"#), ["clang++", "-DREV=\"a-1\"", "-DNAME=a b", "", "x y"]);
    }

    #[test]
    fn paths_are_tidied() {
        assert_eq!(tidy(Path::new("/v8/out/x64/../../src/./a.cc")), Path::new("/v8/src/a.cc"));
    }

    #[test]
    fn macro_parameters_are_read_from_the_definition() {
        let text = b"#define LIST(V, Extra) V(A) Extra";
        assert_eq!(params_of(text, 8), [&b"V"[..], b"Extra"]);
        assert!(params_of(b"#define FLAG 1", 8).is_empty());
    }

    #[test]
    fn index_survives_the_disk_and_prefers_definitions() {
        let source = |path: &str, refs| Source { path: path.into(), hash: 7, unit: 0, state: 1, refs };
        let exact = Exact {
            files: vec![source("src/a.cc", vec![(4, 0), (9, 1 | GUESS), (20, 2), (30, 3), (40, 4)]), source("src/a.h", vec![]), source("/usr/include/x.h", vec![])],
            symbols: vec![
                Symbol { def: (0, 100), decl: (1, 5), ..Symbol::EMPTY },
                Symbol { def: (NONE, 0), decl: (1, 8), ..Symbol::EMPTY },
                Symbol { def: (2, 1), decl: (2, 1), ..Symbol::EMPTY },
                Symbol { decl: (1, 40), ..Symbol::EMPTY },
                Symbol { decl: (1, 60), twin: 0, key: u64::MAX - 1, ..Symbol::EMPTY },
            ],
            overrides: vec![(3, 0)],
            by_path: FxHashMap::default(),
            uses: vec![],
            named: FxHashMap::default(),
        };
        let mut back = Exact::decode(&exact.encode()).unwrap();
        back.by_path = [("src/a.cc".to_string(), 0), ("src/a.h".to_string(), 1)].into_iter().collect();
        let at = |offset| match back.resolve("src/a.cc", offset) {
            Some(Answer::Found(t)) => (t.path.to_string(), t.offset, t.sure),
            Some(Answer::Outside) => ("outside".into(), 0, true),
            None => ("unknown".into(), 0, true),
        };
        assert_eq!(at(4), ("src/a.cc".into(), 100, true));
        assert_eq!(at(9), ("src/a.h".into(), 8, false));
        assert_eq!(at(20), ("outside".into(), 0, true));
        assert_eq!(at(30), ("src/a.cc".into(), 100, true));
        assert_eq!(at(40), ("src/a.cc".into(), 100, true));
        assert_eq!(back.symbols[4].key, u64::MAX - 1);
        assert_eq!(at(5), ("unknown".into(), 0, true));
        assert!(Exact::decode(&exact.encode()[..60]).is_none());
    }

    #[test]
    fn only_changed_files_are_read_again() {
        let dir = std::env::temp_dir().join(format!("exodon-resume-{}", std::process::id()));
        fs::create_dir_all(dir.join("src")).unwrap();
        fs::write(dir.join("src/a.cc"), "same").unwrap();
        fs::write(dir.join("src/b.h"), "new text").unwrap();
        let source = |path: &str, text: &str, unit| Source { path: path.into(), hash: fnv(text.as_bytes()), unit, state: 1, refs: vec![(1, 0)] };
        let exact = Exact {
            files: vec![source("src/a.cc", "same", 0), source("src/b.h", "old text", 0), source("src/gone.h", "x", 0)],
            symbols: vec![Symbol { def: (0, 1), decl: (1, 2), key: 9, ..Symbol::EMPTY }],
            ..Exact::default()
        };
        let mut merged = Merged::resume(exact, &dir);
        let (current, again) = merged.plan(0);
        fs::remove_dir_all(dir).unwrap();
        assert!(current.contains("src/a.cc") && current.len() == 1);
        assert!(again.contains("src/a.cc") && again.len() == 1);
        assert!(merged.exact.files[1].refs.is_empty() && !merged.exact.files[0].refs.is_empty());
        assert_eq!((merged.exact.symbols[0].def, merged.exact.symbols[0].decl.0), ((0, 1), NONE));
        assert_eq!(merged.symbol_ids[&9], 0);

        merged.exact.files[0].state |= HOLES;
        assert!(merged.plan(0).0.contains("src/a.cc") && !merged.plan(1).0.contains("src/a.cc"));
        merged.close(1);
        assert!(merged.plan(1).0.contains("src/a.cc"));
    }
}
