use crate::exact::Exact;
use crate::instances::Links;
use crate::lexer::{self, Lang, lang_of, lex};
use crate::project::{self, Kind};
use rayon::prelude::*;
use rustc_hash::{FxHashMap, FxHashSet};
use serde::{Serialize, Serializer};
use std::fs;
use std::io::{Read, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::Instant;

pub type Res<T> = Result<T, String>;

pub struct File {
    pub path: String,
    pub start: u32,
    pub len: u32,
    pub lines: Box<[u32]>,
    pub lang: Lang,
    pub indexed: bool,
    pub arch: &'static str,
    pub test: bool,
    pub layer: String,
    pub foreign: bool,
}

impl File {
    pub fn line_at(&self, off: usize) -> u32 {
        self.lines.partition_point(|&l| l as usize <= off) as u32
    }

    pub fn rank(&self) -> u8 {
        match () {
            _ if self.test => 2,
            _ if self.foreign() => 1,
            _ => 0,
        }
    }

    pub fn foreign(&self) -> bool {
        self.foreign
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Located<P> {
    pub project: &'static str,
    pub path: P,
}

impl<P: AsRef<str>> Located<P> {
    pub fn path(&self) -> &str {
        self.path.as_ref()
    }
}

impl<P: AsRef<str>> Serialize for Located<P> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self.path() {
            "" => serializer.serialize_str(""),
            path => serializer.collect_str(&format_args!("{}/{path}", self.project)),
        }
    }
}

#[derive(Default)]
pub struct Sym {
    pub name: Box<str>,
    pub kind: &'static str,
    pub scope: Box<str>,
    pub sig: Box<str>,
    pub file: u32,
    pub line: u32,
    pub end: u32,
    pub decl: bool,
    pub bases: Box<str>,
}

impl Sym {
    pub fn is_type(&self) -> bool {
        matches!(self.kind, "class" | "struct" | "union" | "enum" | "typedef" | "torque class" | "torque shape" | "torque struct" | "torque type" | "torque enum")
    }
}

pub struct Index {
    pub kind: Kind,
    pub head: String,
    blob: Vec<u8>,
    pub files: Vec<File>,
    pub by_path: FxHashMap<String, u32>,
    pub syms: Vec<Sym>,
    pub defs: FxHashMap<Box<str>, Vec<u32>>,
    pub types: FxHashSet<Box<str>>,
    pub derived: FxHashMap<Box<str>, Vec<u32>>,
    in_file: Vec<(u32, u32)>,
    pub sym_names: Vec<Box<str>>,
    pub sym_lower: Vec<Box<str>>,
    names: Vec<(u32, u32)>,
    post_off: Vec<u32>,
    posts: Vec<u32>,
    pub exact: Exact,
    pub links: Links,
    pub entries: Vec<(Box<str>, u32)>,
}

const MAX_FILE: u64 = 4 << 20;

pub fn git(repo: &Path, args: &[&str]) -> Res<Vec<u8>> {
    let out = Command::new("git").arg("-C").arg(repo).args(args).output().map_err(|e| format!("git: {e}"))?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    Ok(out.stdout)
}

pub fn head_of(repo: &Path) -> Res<String> {
    Ok(String::from_utf8_lossy(&git(repo, &["rev-parse", "HEAD"])?).trim().to_string())
}

impl Index {
    pub fn build(repo: &Path) -> Res<Index> {
        let t = Instant::now();
        let kind = project::detect(repo);
        let head = head_of(repo)?;
        let stored = Exact::read(repo);
        let mut headers = stored.headers();
        headers.extend(crate::torque::generated(repo, &headers));
        let (blob, files) = load(kind, repo, &headers)?;
        let mut ix = Index {
            kind,
            head,
            blob,
            by_path: files.iter().enumerate().map(|(i, f)| (f.path.clone(), i as u32)).collect(),
            files,
            syms: vec![],
            defs: FxHashMap::default(),
            types: FxHashSet::default(),
            derived: FxHashMap::default(),
            in_file: vec![],
            sym_names: vec![],
            sym_lower: vec![],
            names: vec![],
            post_off: vec![],
            posts: vec![],
            exact: Exact::default(),
            links: Links::default(),
            entries: vec![],
        };
        let ((names, post_off, posts), syms) = rayon::join(|| ix.postings(), || ix.symbols(repo));
        (ix.names, ix.post_off, ix.posts) = (names, post_off, posts);
        ix.set_symbols(syms?);
        ix.exact = Exact::load(&ix, stored);
        ix.links = Links::load(repo, |p, h| Exact::is_current(&ix, p, h));
        ix.entries = kind.entries(&ix);
        eprintln!("{} arquivos, {} símbolos, {} referências em {:?}", ix.files.len(), ix.syms.len(), ix.posts.len(), t.elapsed());
        Ok(ix)
    }

    pub fn src(&self, f: &File) -> &[u8] {
        &self.blob[f.start as usize..(f.start + f.len) as usize]
    }

    pub fn line<'a>(&'a self, f: &File, n: u32) -> &'a [u8] {
        let src = self.src(f);
        let a = f.lines[n as usize - 1] as usize;
        &src[a..lexer::line_end(src, a)]
    }

    pub fn contains(&self, path: &str) -> bool {
        if self.by_path.contains_key(path) {
            return true;
        }
        let dir = format!("{path}/");
        let first = self.files.partition_point(|f| f.path < dir);
        self.files.get(first).is_some_and(|f| f.path.starts_with(&dir))
    }

    pub fn located<P: AsRef<str>>(&self, path: P) -> Located<P> {
        Located { project: self.kind.name(), path }
    }

    pub fn path(&self, s: &Sym) -> &str {
        &self.files[s.file as usize].path
    }

    pub fn file_syms(&self, file: u32) -> &[Sym] {
        let (a, b) = self.in_file[file as usize];
        &self.syms[a as usize..b as usize]
    }

    pub fn defs_of<'a>(&'a self, name: &str) -> impl Iterator<Item = &'a Sym> + use<'a> {
        self.defs.get(name).into_iter().flatten().map(|&i| &self.syms[i as usize])
    }

    pub fn refs(&self, name: &str) -> &[u32] {
        let text = |&(a, n): &(u32, u32)| &self.blob[a as usize..(a + n) as usize];
        match self.names.binary_search_by(|p| text(p).cmp(name.as_bytes())) {
            Ok(i) => &self.posts[self.post_off[i] as usize..self.post_off[i + 1] as usize],
            Err(_) => &[],
        }
    }

    pub fn locate(&self, pos: u32) -> (usize, usize) {
        let i = self.files.partition_point(|f| f.start <= pos) - 1;
        (i, (pos - self.files[i].start) as usize)
    }

    pub fn first_ref(&self, name: &str, prefix: &str) -> Option<(&str, u32)> {
        self.refs(name).iter().find_map(|&p| {
            let (i, off) = self.locate(p);
            let f = &self.files[i];
            f.path.starts_with(prefix).then(|| (f.path.as_str(), f.line_at(off)))
        })
    }

    #[allow(clippy::type_complexity)]
    fn postings(&self) -> (Vec<(u32, u32)>, Vec<u32>, Vec<u32>) {
        struct Part<'a> {
            names: Vec<&'a [u8]>,
            occs: Vec<(u32, u32)>,
        }
        let code: Vec<&File> = self.files.iter().filter(|f| f.indexed && matches!(f.lang, Lang::Cpp | Lang::Torque)).collect();
        let parts: Vec<Part> = code
            .par_chunks(code.len() / (rayon::current_num_threads() * 4) + 1)
            .map(|chunk| {
                let mut ids: FxHashMap<&[u8], u32> = FxHashMap::default();
                let mut part = Part { names: vec![], occs: vec![] };
                for f in chunk {
                    let src = self.src(f);
                    lex(src, f.lang, |a, b, class| {
                        if class == lexer::IDENT {
                            let id = *ids.entry(&src[a..b]).or_insert_with(|| {
                                part.names.push(&src[a..b]);
                                part.names.len() as u32 - 1
                            });
                            part.occs.push((id, f.start + a as u32));
                        }
                    });
                }
                part
            })
            .collect();
        let mut names: Vec<&[u8]> = parts.iter().flat_map(|p| p.names.iter().copied()).collect();
        names.par_sort_unstable();
        names.dedup();
        let maps: Vec<Vec<u32>> = parts.par_iter().map(|p| p.names.iter().map(|n| names.binary_search(n).unwrap() as u32).collect()).collect();
        let mut off = vec![0u32; names.len() + 1];
        for (p, map) in parts.iter().zip(&maps) {
            for &(id, _) in &p.occs {
                off[map[id as usize] as usize + 1] += 1;
            }
        }
        for i in 1..off.len() {
            off[i] += off[i - 1];
        }
        let mut posts = vec![0u32; off[names.len()] as usize];
        let mut next = off.clone();
        for (p, map) in parts.iter().zip(&maps) {
            for &(id, pos) in &p.occs {
                let slot = &mut next[map[id as usize] as usize];
                posts[*slot as usize] = pos;
                *slot += 1;
            }
        }
        let base = self.blob.as_ptr() as usize;
        let spans = names.iter().map(|n| ((n.as_ptr() as usize - base) as u32, n.len() as u32)).collect();
        (spans, off, posts)
    }

    fn symbols(&self, repo: &Path) -> Res<Vec<Sym>> {
        let mut cpp: Vec<&File> = self.files.iter().filter(|f| f.indexed && f.lang == Lang::Cpp).collect();
        cpp.sort_by_key(|f| std::cmp::Reverse(f.len));
        let batches = rayon::current_num_threads() * 4;
        let (tags, special) = rayon::join(
            || (0..batches).into_par_iter().map(|b| self.ctags(repo, cpp.iter().skip(b).step_by(batches).map(|f| f.path.as_str()))).collect::<Res<Vec<_>>>(),
            || {
                self.files
                    .par_iter()
                    .enumerate()
                    .filter(|(_, f)| f.indexed)
                    .flat_map_iter(|(i, f)| {
                        self.kind.symbols(f, self.src(f)).into_iter().map(move |mut s| {
                            s.file = i as u32;
                            s.end = s.end.max(s.line);
                            s
                        })
                    })
                    .collect::<Vec<_>>()
            },
        );
        let mut syms: Vec<Sym> = tags?.into_iter().flatten().chain(special).collect();
        syms.par_sort_by_key(|s| (s.file, s.line, u32::MAX - s.end));
        Ok(syms)
    }

    fn set_symbols(&mut self, syms: Vec<Sym>) {
        self.in_file = vec![(0, 0); self.files.len()];
        for (i, s) in syms.iter().enumerate() {
            self.defs.entry(s.name.clone()).or_default().push(i as u32);
            for base in base_names(&s.bases) {
                self.derived.entry(base.into()).or_default().push(i as u32);
            }
            if s.is_type() && !self.types.contains(&s.name) {
                self.types.insert(s.name.clone());
            }
            let r = &mut self.in_file[s.file as usize];
            if r.1 == 0 {
                r.0 = i as u32;
            }
            r.1 = i as u32 + 1;
        }
        self.sym_names = self.defs.keys().cloned().collect();
        self.sym_names.par_sort_unstable_by(|a, b| a.len().cmp(&b.len()).then_with(|| a.cmp(b)));
        self.sym_lower = self.sym_names.iter().map(|s| s.to_ascii_lowercase().into()).collect();
        self.syms = syms;
    }

    fn ctags<'a>(&self, repo: &Path, paths: impl Iterator<Item = &'a str>) -> Res<Vec<Sym>> {
        let list = paths.fold(String::new(), |s, p| s + p + "\n");
        if list.is_empty() {
            return Ok(vec![]);
        }
        let mut child = Command::new("ctags")
            .args(["--options=NONE", &format!("--language-force={}", self.kind.ctags_language()), &format!("--kinds-{}=+p", self.kind.ctags_language()), "--fields=+neSi", "--sort=no"])
            .args(["-I", self.kind.ctags_ignore(), "-x", "--_xformat=%N\t%K\t%n\t%{end}\t%s\t%{signature}\t%{inherits}\t%F", "-L", "-"])
            .current_dir(repo)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("não consegui rodar o ctags (instale o Universal Ctags): {e}"))?;
        let mut stdin = child.stdin.take().unwrap();
        let writer = std::thread::spawn(move || stdin.write_all(list.as_bytes()));
        let out = child.wait_with_output().map_err(|e| format!("ctags: {e}"))?;
        let _ = writer.join();
        if !out.status.success() {
            return Err("o ctags falhou; é preciso o Universal Ctags".into());
        }
        let text = String::from_utf8_lossy(&out.stdout);
        Ok(text.lines().filter_map(|l| self.parse_tag(l)).collect())
    }

    fn parse_tag(&self, line: &str) -> Option<Sym> {
        let mut p = line.split('\t');
        let (name, kind, ln, end, scope, sig, bases) = (p.next()?, p.next()?, p.next()?, p.next()?, p.next()?, p.next()?, p.next()?);
        let file = *self.by_path.get(p.next_back()?)?;
        let (kind, callable) = match kind {
            "function" | "prototype" => ("function", true),
            "class" => ("class", false),
            "struct" => ("struct", false),
            "union" => ("union", false),
            "enum" => ("enum", false),
            "enumerator" => ("enumerator", false),
            "typedef" => ("typedef", false),
            "member" => ("member", false),
            "variable" => ("variable", false),
            "macro" => ("macro", false),
            "namespace" => ("namespace", false),
            _ => return None,
        };
        if name.starts_with("__anon") || callable && is_macro_name(name.as_bytes()) {
            return None;
        }
        let ln = ln.parse().ok()?;
        Some(Sym {
            name: name.into(),
            kind,
            scope: if scope == "-" { "".into() } else { scope.into() },
            sig: if callable { sig.into() } else { "".into() },
            file,
            line: ln,
            end: end.parse().unwrap_or(ln).max(ln),
            decl: line.contains("\tprototype\t"),
            bases: if bases == "-" { "".into() } else { bases.into() },
        })
    }
}

fn load(kind: Kind, repo: &Path, headers: &[String]) -> Res<(Vec<u8>, Vec<File>)> {
    let mut list = String::from_utf8_lossy(&git(repo, &["ls-files", "-z"])?).into_owned();
    for (dir, inside) in kind.vendored() {
        let Ok(more) = git(&repo.join(dir), &["ls-files", "-z", inside]) else { continue };
        for p in String::from_utf8_lossy(&more).split('\0').filter(|p| !p.is_empty()) {
            list.push('\0');
            list.push_str(dir);
            list.push('/');
            list.push_str(p);
        }
    }
    for p in headers {
        list.push('\0');
        list.push_str(p);
    }
    let mut paths: Vec<(&str, usize)> = list
        .par_split('\0')
        .filter(|p| !p.is_empty())
        .filter_map(|p| {
            let m = fs::symlink_metadata(repo.join(p)).ok()?;
            (m.is_file() && m.len() <= MAX_FILE).then_some((p, m.len() as usize))
        })
        .collect();
    paths.par_sort_unstable();
    paths.dedup();
    let total: usize = paths.iter().map(|p| p.1).sum();
    if total > u32::MAX as usize {
        return Err("o repositório passa de 4 GB de código".into());
    }
    let mut blob = vec![0u8; total];
    let mut slots = Vec::with_capacity(paths.len());
    let (mut rest, mut start) = (&mut blob[..], 0u32);
    for (p, len) in paths {
        let (slot, tail) = rest.split_at_mut(len);
        slots.push((p, start, slot));
        start += len as u32;
        rest = tail;
    }
    let files = slots
        .into_par_iter()
        .filter_map(|(p, start, slot)| {
            fs::File::open(repo.join(p)).ok()?.read_exact(slot).ok()?;
            if slot.is_empty() || slot[..slot.len().min(8000)].contains(&0) {
                return None;
            }
            let end = slot.len() - 1;
            let lines = std::iter::once(0).chain(memchr::memchr_iter(b'\n', &slot[..end]).map(|i| i as u32 + 1)).collect();
            let arch = kind.arch_of(p);
            Some(File {
                path: p.to_string(),
                start,
                len: slot.len() as u32,
                lines,
                lang: lang_of(p),
                indexed: kind.is_indexed(p),
                arch,
                test: kind.is_test(p),
                layer: kind.layer_of(p),
                foreign: !arch.is_empty() && arch != kind.main_arch(),
            })
        })
        .collect();
    Ok((blob, files))
}

pub fn base_names(bases: &str) -> Vec<&str> {
    let mut parts = vec![];
    let (mut depth, mut start) = (0, 0);
    for (i, c) in bases.char_indices() {
        match c {
            '<' | '(' => depth += 1,
            '>' | ')' => depth -= 1,
            ',' if depth == 0 => {
                parts.push(&bases[start..i]);
                start = i + 1;
            }
            _ => {}
        }
    }
    parts.push(&bases[start..]);
    parts
        .into_iter()
        .filter_map(|part| {
            let part = part.trim().trim_start_matches("virtual ").trim_start_matches("public ").trim_start_matches("protected ").trim_start_matches("private ").trim();
            let (head, args) = part.split_once('<').unwrap_or((part, ""));
            let head = head.trim();
            let name = if head.rsplit("::").next().is_some_and(|h| h.starts_with("TorqueGenerated")) { base_names(args.strip_suffix('>').unwrap_or(args)).pop()? } else { head.rsplit("::").next()? };
            (!name.is_empty() && name.chars().all(|c| c.is_alphanumeric() || c == '_')).then_some(name)
        })
        .collect()
}

pub fn is_macro_name(s: &[u8]) -> bool {
    s.len() > 2 && s.iter().any(u8::is_ascii_uppercase) && !s.iter().any(u8::is_ascii_lowercase)
}

pub fn last_scope(s: &str) -> &str {
    s.rsplit("::").find(|p| !p.starts_with("__anon")).unwrap_or("")
}
