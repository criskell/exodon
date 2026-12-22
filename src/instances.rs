use crate::exact::{Unit, cache_file, fnv, is_word, tidy, workers};
use crate::index::Res;
use rustc_hash::{FxHashMap, FxHashSet};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Instant;

const MAGIC: &[u8; 8] = b"exodonL1";
const SAVE_EVERY: usize = 40;
const KEPT: [&str; 3] = ["src/", "include/", "test/"];

type Loc = (u32, u32, u32);
type Spot = (u32, u32);

#[derive(Default)]
pub struct Links {
    files: Vec<(String, u64)>,
    units: Vec<(String, u64)>,
    links: Vec<(Spot, Spot, u32)>,
    by_path: FxHashMap<String, u32>,
    by_target: Vec<u32>,
}

pub fn links_file(repo: &Path) -> PathBuf {
    cache_file(repo).with_extension("links")
}

impl Links {
    pub fn load(repo: &Path, current: impl Fn(&str, u64) -> bool) -> Links {
        let Some(mut links) = fs::read(links_file(repo)).ok().and_then(|b| Links::decode(&b)) else { return Links::default() };
        let fresh: Vec<bool> = links.files.iter().map(|(p, h)| p.is_empty() || current(p, *h)).collect();
        links.links.retain(|(from, to, _)| fresh[from.0 as usize] && fresh[to.0 as usize]);
        links.links.sort_unstable_by_key(|l| (l.0, std::cmp::Reverse(l.2)));
        links.by_path = links.files.iter().enumerate().map(|(i, f)| (f.0.clone(), i as u32)).collect();
        links.by_target = (0..links.links.len() as u32).collect();
        links.by_target.sort_unstable_by_key(|&i| links.links[i as usize].1);
        links
    }

    pub fn at(&self, path: &str, offset: usize) -> Vec<(&str, usize, u32)> {
        let Some(&file) = self.by_path.get(path) else { return vec![] };
        let from = (file, offset as u32);
        let start = self.links.partition_point(|l| l.0 < from);
        self.links[start..].iter().take_while(|l| l.0 == from).map(|l| (&*self.files[l.1.0 as usize].0, l.1.1 as usize, l.2)).collect()
    }

    pub fn pointing_at(&self, path: &str, offset: usize) -> Vec<(&str, usize)> {
        let Some(&file) = self.by_path.get(path) else { return vec![] };
        let to = (file, offset as u32);
        let start = self.by_target.partition_point(|&i| self.links[i as usize].1 < to);
        self.by_target[start..].iter().map(|&i| &self.links[i as usize]).take_while(|l| l.1 == to).map(|l| (&*self.files[l.0.0 as usize].0, l.0.1 as usize)).collect()
    }

    pub fn between(&self, path: &str, from: usize, to: usize) -> Vec<(usize, &str, usize)> {
        let Some(&file) = self.by_path.get(path) else { return vec![] };
        let start = self.links.partition_point(|l| l.0 < (file, from as u32));
        self.links[start..].iter().take_while(|l| l.0 < (file, to as u32)).map(|l| (l.0.1 as usize, &*self.files[l.1.0 as usize].0, l.1.1 as usize)).collect()
    }

    fn encode(&self) -> Vec<u8> {
        let mut out = MAGIC.to_vec();
        let mut put = |n: u32| out.extend_from_slice(&n.to_le_bytes());
        put(self.files.len() as u32);
        put(self.units.len() as u32);
        put(self.links.len() as u32);
        for l in &self.links {
            [l.0.0, l.0.1, l.1.0, l.1.1, l.2].into_iter().for_each(&mut put);
        }
        for (path, hash) in self.files.iter().chain(&self.units) {
            out.extend_from_slice(&(path.len() as u32).to_le_bytes());
            out.extend_from_slice(&hash.to_le_bytes());
            out.extend_from_slice(path.as_bytes());
        }
        out
    }

    fn decode(bytes: &[u8]) -> Option<Links> {
        let mut rest = bytes.strip_prefix(MAGIC)?;
        let mut take = |n: usize| {
            let (a, b) = rest.split_at_checked(n)?;
            rest = b;
            Some(a)
        };
        let word = |b: &[u8]| u32::from_le_bytes(b.try_into().unwrap());
        let counts: Vec<usize> = take(12)?.as_chunks::<4>().0.iter().map(|b| word(b) as usize).collect();
        let links = take(counts[2] * 20)?.as_chunks::<20>().0.iter().map(|b| {
            let n = |i: usize| word(&b[i * 4..i * 4 + 4]);
            ((n(0), n(1)), (n(2), n(3)), n(4))
        });
        let links = links.collect();
        let mut named = |count: usize| -> Option<Vec<(String, u64)>> {
            (0..count)
                .map(|_| {
                    let size = word(take(4)?) as usize;
                    let hash = u64::from_le_bytes(take(8)?.try_into().unwrap());
                    Some((std::str::from_utf8(take(size)?).ok()?.to_string(), hash))
                })
                .collect()
        };
        let files = named(counts[0])?;
        let units = named(counts[1])?;
        Some(Links { files, units, links, by_path: FxHashMap::default(), by_target: vec![] })
    }
}

#[derive(Default)]
struct Reading {
    paths: Vec<String>,
    path_ids: FxHashMap<Vec<u8>, u32>,
    file: u32,
    line: u32,
    decls: FxHashMap<u64, Loc>,
    uses: FxHashMap<(Loc, u64), (u32, Box<str>, bool)>,
    open: Vec<usize>,
    root: Option<(PathBuf, PathBuf)>,
    keep: Vec<Option<String>>,
}

fn number(s: &[u8]) -> Option<(u32, &[u8])> {
    let n = s.iter().take_while(|b| b.is_ascii_digit()).count();
    Some((std::str::from_utf8(&s[..n]).ok()?.parse().ok()?, &s[n..]))
}

fn hex(s: &[u8]) -> Option<u64> {
    let s = s.strip_prefix(b"0x")?;
    let n = s.iter().take_while(|b| b.is_ascii_hexdigit()).count();
    u64::from_str_radix(std::str::from_utf8(&s[..n]).ok()?, 16).ok()
}

impl Reading {
    fn place(&mut self, s: &[u8]) -> Option<(Loc, usize)> {
        if let Some(rest) = s.strip_prefix(b"col:") {
            let (col, after) = number(rest)?;
            return Some(((self.file, self.line, col), s.len() - after.len()));
        }
        let (file, rest) = if let Some(rest) = s.strip_prefix(b"line:") {
            (self.file, rest)
        } else {
            let end = s.iter().position(|&b| b == b':')?;
            let name = &s[..end];
            if name.is_empty() || name.iter().any(|b| matches!(b, b' ' | b',' | b'\'' | b'(')) && !name.starts_with(b"<") {
                return None;
            }
            let next = self.paths.len() as u32;
            let id = *self.path_ids.entry(name.to_vec()).or_insert(next);
            if id == next {
                let name = String::from_utf8_lossy(name).into_owned();
                let keep = match &self.root {
                    Some((repo, out)) => tidy(&out.join(&name)).strip_prefix(repo).ok().map(|p| p.to_string_lossy().into_owned()),
                    None => Some(name.clone()),
                };
                self.paths.push(name);
                self.keep.push(keep);
            }
            (id, &s[end + 1..])
        };
        let (line, rest) = number(rest)?;
        let (col, after) = number(rest.strip_prefix(b":")?)?;
        (self.file, self.line) = (file, line);
        Some(((file, line, col), s.len() - after.len()))
    }

    fn places(&mut self, s: &[u8]) -> (Vec<Loc>, Option<Loc>) {
        let (mut range, mut name, mut depth, mut quoted, mut i) = (vec![], None, 0, false, 0);
        while i < s.len() {
            let b = s[i];
            if b == b'\'' {
                quoted = !quoted;
            }
            if quoted {
                i += 1;
                continue;
            }
            let starts = i == 0 || matches!(s[i - 1], b'<' | b' ' | b'=');
            if starts
                && (b == b'.' || b == b'/' || b == b'<' && s[i..].starts_with(b"<scratch") || s[i..].starts_with(b"line:") || s[i..].starts_with(b"col:"))
                && let Some((loc, used)) = self.place(&s[i..])
            {
                if depth > 0 {
                    range.push(loc);
                } else if name.is_none() {
                    name = Some(loc);
                }
                i += used;
                continue;
            }
            match b {
                b'<' => depth += 1,
                b'>' if depth > 0 => depth -= 1,
                _ => {}
            }
            i += 1;
        }
        (range, name)
    }

    fn line(&mut self, text: &[u8]) {
        let at = text.iter().position(|b| !matches!(b, b'|' | b' ' | b'`' | b'-')).unwrap_or(text.len());
        let body = &text[at..];
        while self.open.last().is_some_and(|&d| d >= at) {
            self.open.pop();
        }
        let kind_end = body.iter().position(|&b| b == b' ').unwrap_or(body.len());
        let kind = &body[..kind_end];
        let rest = body.get(kind_end + 1..).unwrap_or_default();
        let pointer = hex(rest).unwrap_or(0);
        let rest = if pointer == 0 { rest } else { &rest[rest.iter().position(|&b| b == b' ').unwrap_or(rest.len())..] };
        let (range, name) = self.places(rest);
        if kind.ends_with(b"Decl") {
            if let Some(loc) = name.or(range.first().copied()) {
                self.decls.insert(pointer, loc);
            }
            if memchr::memmem::find(rest, b" implicit_instantiation").is_some() {
                self.open.push(at);
            }
            return;
        }
        let Some(&end) = range.last() else { return };
        if self.keep[end.0 as usize].as_ref().is_none_or(|p| !KEPT.iter().any(|k| p.starts_with(k))) {
            return;
        }
        let target = match kind {
            b"MemberExpr" => member(rest),
            b"DeclRefExpr" => declared(rest),
            _ => None,
        };
        if let Some((name, to)) = target {
            let seen = self.uses.entry((end, to)).or_insert((0, name.into(), false));
            seen.0 += 1;
            seen.2 |= !self.open.is_empty();
        }
    }
}

fn member(s: &[u8]) -> Option<(&str, u64)> {
    let at = memchr::memmem::rfind(s, b" 0x")?;
    let pointer = hex(&s[at + 1..])?;
    let before = &s[..at];
    let start = before.iter().rposition(|&b| b == b' ')? + 1;
    let name = before[start..].strip_prefix(b"->").or_else(|| before[start..].strip_prefix(b"."))?;
    Some((std::str::from_utf8(name).ok()?, pointer))
}

fn declared(s: &[u8]) -> Option<(&str, u64)> {
    for kind in [&b" Function 0x"[..], b" CXXMethod 0x", b" Var 0x", b" EnumConstant 0x", b" Field 0x", b" CXXConstructor 0x"] {
        if let Some(at) = memchr::memmem::find(s, kind) {
            let after = &s[at + kind.len() - 2..];
            let pointer = hex(after)?;
            let quote = memchr::memchr(b'\'', after)? + 1;
            let end = memchr::memchr(b'\'', &after[quote..])?;
            return Some((std::str::from_utf8(&after[quote..quote + end]).ok()?, pointer));
        }
    }
    None
}

fn in_macro_call(before: &[u8]) -> bool {
    let mut open: Vec<bool> = vec![];
    for (i, &b) in before.iter().enumerate() {
        match b {
            b'(' => {
                let name = before[..i].trim_ascii_end();
                let word = &name[name.iter().rposition(|&c| !is_word(c)).map_or(0, |p| p + 1)..];
                open.push(crate::index::is_macro_name(word));
            }
            b')' => {
                open.pop();
            }
            _ => {}
        }
    }
    open.contains(&true)
}

fn in_define(text: &[u8], mut start: usize) -> bool {
    loop {
        let line = &text[start..];
        let line = &line[..memchr::memchr(b'\n', line).unwrap_or(line.len())];
        let code = line.trim_ascii_start().strip_prefix(b"#").map(|l| l.trim_ascii_start());
        if code.is_some_and(|c| c.starts_with(b"define")) {
            return true;
        }
        if start == 0 {
            return false;
        }
        let before = text[..start - 1].trim_ascii_end();
        if !before.ends_with(b"\\") {
            return false;
        }
        start = text[..start - 1].iter().rposition(|&b| b == b'\n').map_or(0, |i| i + 1);
    }
}

type Text = (Vec<u8>, Vec<u32>);
type Found = (String, u32, String, u32, u32);
type State = (Links, FxHashMap<String, u32>, FxHashMap<(Spot, Spot), u32>, usize);

struct Texts {
    repo: PathBuf,
    starts: FxHashMap<String, Option<Text>>,
}

impl Texts {
    fn get(&mut self, path: &str) -> Option<&(Vec<u8>, Vec<u32>)> {
        self.starts
            .entry(path.into())
            .or_insert_with(|| {
                let text = fs::read(self.repo.join(path)).ok()?;
                let lines = std::iter::once(0).chain(memchr::memchr_iter(b'\n', &text).map(|i| i as u32 + 1)).collect();
                Some((text, lines))
            })
            .as_ref()
    }
}

fn read_unit(unit: &Unit, repo: &Path, out: &Path) -> Res<Vec<Found>> {
    let mut child = Command::new(&unit.compiler)
        .args(&unit.args)
        .args(["-fsyntax-only", "-fno-color-diagnostics", "-Xclang", "-ast-dump"])
        .arg(&unit.file)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .current_dir(out)
        .spawn()
        .map_err(|e| format!("{}: {e}", unit.compiler.display()))?;
    let mut reader = BufReader::with_capacity(1 << 20, child.stdout.take().unwrap());
    let mut reading = Reading { root: Some((repo.to_path_buf(), out.to_path_buf())), ..Reading::default() };
    let mut text = Vec::new();
    while reader.read_until(b'\n', &mut text).map_err(|e| e.to_string())? > 0 {
        reading.line(text.trim_ascii_end());
        text.clear();
    }
    let _ = child.wait();
    let paths = reading.keep;
    let mut texts = Texts { repo: repo.to_path_buf(), starts: FxHashMap::default() };
    let offset = |texts: &mut Texts, loc: Loc| -> Option<(String, u32)> {
        let path = paths.get(loc.0 as usize)?.clone()?;
        let (_, lines) = texts.get(&path)?;
        Some((path, lines.get(loc.1 as usize - 1)? + loc.2 - 1))
    };
    let mut found = vec![];
    for ((end, to), (count, name, instance)) in &reading.uses {
        let Some(&target) = reading.decls.get(to) else { continue };
        let Some((from, at)) = offset(&mut texts, *end) else { continue };
        let Some((text, _)) = texts.get(&from) else { continue };
        if at as usize > text.len() {
            continue;
        }
        let line_start = text[..at as usize].iter().rposition(|&b| b == b'\n').map_or(0, |i| i + 1);
        let window = &text[line_start..(at as usize + name.len()).min(text.len())];
        let Some(column) = memchr::memmem::rfind_iter(window, name.as_bytes()).find(|&i| (i == 0 || !is_word(window[i - 1])) && window.get(i + name.len()).is_none_or(|&b| !is_word(b))) else {
            continue;
        };
        if !instance && !in_define(text, line_start) && !in_macro_call(&text[line_start..line_start + column]) {
            continue;
        }
        if reading.paths[target.0 as usize].starts_with('<') {
            continue;
        }
        let (to_path, to_at) = offset(&mut texts, target).unwrap_or_default();
        found.push((from, (line_start + column) as u32, to_path, to_at, *count));
    }
    Ok(found)
}

pub fn build(repo: &Path, out: &Path, units: Vec<Unit>) -> Res<()> {
    let started = Instant::now();
    let target = links_file(repo);
    let hash = |p: &str| fs::read(repo.join(p)).map(|t| fnv(&t)).unwrap_or(0);
    let mut known = fs::read(&target).ok().and_then(|b| Links::decode(&b)).unwrap_or_default();
    let done: FxHashSet<(String, u64)> = known.units.iter().cloned().collect();
    let units: Vec<Unit> = units.into_iter().filter(|u| !done.contains(&(u.path.clone(), hash(&u.path)))).collect();
    eprintln!("instâncias de template: {} arquivos para ler", units.len());
    if units.is_empty() {
        return Ok(());
    }
    let redo: FxHashSet<&str> = units.iter().map(|u| u.path.as_str()).collect();
    known.units.retain(|u| !redo.contains(u.0.as_str()));
    let mut file_ids: FxHashMap<String, u32> = known.files.iter().enumerate().map(|(i, f)| (f.0.clone(), i as u32)).collect();
    let merged: FxHashMap<(Spot, Spot), u32> = known.links.iter().map(|l| ((l.0, l.1), l.2)).collect();
    file_ids.shrink_to_fit();
    let state = Mutex::new((known, file_ids, merged, 0usize));
    let save = |state: &mut State| -> Res<()> {
        let (known, _, merged, _) = state;
        known.links = merged.iter().map(|(k, n)| (k.0, k.1, *n)).collect();
        known.links.sort_unstable();
        let partial = target.with_extension("links-partial");
        fs::write(&partial, known.encode()).and_then(|_| fs::rename(&partial, &target)).map_err(|e| format!("{}: {e}", target.display()))
    };
    let (next, failed) = (AtomicUsize::new(0), AtomicUsize::new(0));
    std::thread::scope(|s| {
        for _ in 0..workers().min(units.len()) {
            s.spawn(|| {
                while let Some((i, unit)) = Some(next.fetch_add(1, Ordering::Relaxed)).and_then(|i| Some((i, units.get(i)?))) {
                    let started = Instant::now();
                    let found = match read_unit(unit, repo, out) {
                        Ok(found) => found,
                        Err(e) => {
                            failed.fetch_add(1, Ordering::Relaxed);
                            eprintln!("{}: {e}", unit.path);
                            continue;
                        }
                    };
                    eprintln!("{}/{} {} {} ligações {:.1?}", i + 1, units.len(), unit.path, found.len(), started.elapsed());
                    let mut state = state.lock().unwrap();
                    let (known, file_ids, merged, done) = &mut *state;
                    for (from, at, to, to_at, count) in found {
                        let mut id = |p: String| {
                            *file_ids.entry(p.clone()).or_insert_with(|| {
                                known.files.push((p.clone(), hash(&p)));
                                known.files.len() as u32 - 1
                            })
                        };
                        let key = ((id(from), at), (id(to), to_at));
                        *merged.entry(key).or_default() += count;
                    }
                    known.units.push((unit.path.clone(), hash(&unit.path)));
                    *done += 1;
                    if *done % SAVE_EVERY == 0
                        && let Err(e) = save(&mut state)
                    {
                        eprintln!("{e}");
                    }
                }
            });
        }
    });
    let mut state = state.into_inner().unwrap();
    save(&mut state)?;
    let known = state.0;
    eprintln!("{} ligações de templates, {} arquivos com falha, em {:.0?}", known.links.len(), failed.into_inner(), started.elapsed());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_dump_links_instantiated_uses_to_declarations() {
        let dump = [
            "|-ClassTemplateSpecializationDecl 0x10 <../../src/a.h:1:1, line:9:1> line:1:8 struct P definition implicit_instantiation",
            "| |-CXXMethodDecl 0x20 <line:3:3, col:20> col:8 used Run 'void ()' implicit_instantiation",
            "| | `-MemberExpr 0x30 <line:4:5, col:16> '<bound member function type>' ->Visit 0x40",
            "| `-DeclRefExpr 0x31 <col:20> 'int' lvalue Var 0x50 'kSize' 'int'",
            "|-CXXMethodDecl 0x40 <../../src/b.h:7:3, col:30> col:8 used Visit 'void ()'",
            "`-MemberExpr 0x60 <../../src/a.h:12:1, col:9> 'int' .Outside 0x40",
        ];
        let mut reading = Reading { root: Some(("/r".into(), "/r/out/x".into())), ..Reading::default() };
        for line in dump {
            reading.line(line.as_bytes());
        }
        let decl = |p: u64| reading.decls.get(&p).map(|l| (reading.paths[l.0 as usize].as_str(), l.1, l.2));
        assert_eq!(decl(0x40), Some(("../../src/b.h", 7, 8)));
        let mut uses: Vec<_> = reading.uses.iter().map(|((l, to), (n, name, instance))| (l.1, l.2, *to, *n, name.to_string(), *instance)).collect();
        uses.sort();
        assert_eq!(uses, [(4, 16, 0x40, 1, "Visit".into(), true), (4, 20, 0x50, 1, "kSize".into(), true), (12, 9, 0x40, 1, "Outside".into(), false)]);
    }

    #[test]
    fn a_define_body_spans_its_continued_lines() {
        let text = b"int a;\n#define TWICE(x) \\\n  x.Run(); \\\n  x.Run()\nint b;\n";
        let start = |line: usize| text.split(|&b| b == b'\n').take(line).map(|l| l.len() + 1).sum::<usize>();
        assert_eq!((0..5).map(|l| in_define(text, start(l))).collect::<Vec<_>>(), [false, true, true, true, false]);
    }

    #[test]
    fn a_macro_argument_is_seen_from_its_line() {
        assert!(in_macro_call(b"  CHECK_EQ(size % 2, "));
        assert!(in_macro_call(b"  DCHECK(Get(x) && "));
        assert!(!in_macro_call(b"  CHECK(a); Run("));
        assert!(!in_macro_call(b"  Call(x, "));
    }

    #[test]
    fn links_survive_the_disk() {
        let links = Links {
            files: vec![("src/a.h".into(), 1), ("src/b.h".into(), 2)],
            units: vec![("src/a.cc".into(), 3)],
            links: vec![((0, 5), (1, 9), 4)],
            by_path: FxHashMap::default(),
            by_target: vec![],
        };
        let back = Links::decode(&links.encode()).unwrap();
        assert_eq!((back.files, back.units, back.links), (links.files, links.units, links.links));
    }
}
