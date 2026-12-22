use crate::index::{Res, git};
use rustc_hash::FxHashMap;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};

#[derive(Clone, Serialize, Default)]
pub struct Commit {
    pub hash: String,
    pub author: String,
    pub time: i64,
    pub summary: String,
    pub review: String,
}

#[derive(Serialize)]
pub struct Blame {
    pub commits: Vec<Commit>,
    pub lines: Vec<(u32, u32)>,
    pub whole: bool,
}

type Lines = Arc<Vec<(u32, String)>>;

struct History {
    repo: PathBuf,
    files: Mutex<FxHashMap<(String, u64), Lines>>,
    commits: Mutex<FxHashMap<String, Commit>>,
    whole: Mutex<()>,
    waiting: Mutex<rustc_hash::FxHashSet<(String, u64)>>,
}

static HISTORY: OnceLock<History> = OnceLock::new();

const MAX_FILES: usize = 300;
const MAX_RANGE: u32 = 400;

pub fn start(repo: PathBuf) {
    let _ = HISTORY.set(History { repo, files: Mutex::default(), commits: Mutex::default(), whole: Mutex::default(), waiting: Mutex::default() });
}

fn parse(out: &[u8], commits: &mut FxHashMap<String, Commit>) -> Vec<(u32, String)> {
    let text = String::from_utf8_lossy(out);
    let mut lines = vec![];
    let mut current: Option<(String, u32)> = None;
    for line in text.lines() {
        if line.starts_with('\t') {
            if let Some((hash, at)) = current.take() {
                lines.push((at, hash));
            }
            continue;
        }
        let mut words = line.split(' ');
        let first = words.next().unwrap_or("");
        if first.len() == 40 && first.bytes().all(|b| b.is_ascii_hexdigit()) {
            let at = words.nth(1).and_then(|w| w.parse().ok()).unwrap_or(0);
            current = Some((first.to_string(), at));
            commits.entry(first.to_string()).or_insert_with(|| Commit { hash: first.to_string(), ..Commit::default() });
            continue;
        }
        let Some((hash, _)) = &current else { continue };
        let Some(c) = commits.get_mut(hash) else { continue };
        let value = line.split_once(' ').map_or("", |(_, v)| v);
        match first {
            "author" => c.author = value.to_string(),
            "author-time" => c.time = value.parse().unwrap_or(0),
            "summary" => c.summary = value.to_string(),
            _ => {}
        }
    }
    lines
}

fn blame(h: &History, path: &str, range: Option<(u32, u32)>) -> Res<Vec<(u32, String)>> {
    let span = range.map(|(a, b)| format!("{a},{b}"));
    let mut args = vec!["blame", "--porcelain"];
    if let Some(span) = &span {
        args.extend(["-L", span]);
    }
    args.extend(["--", path]);
    let out = git(&h.repo, &args)?;
    Ok(parse(&out, &mut h.commits.lock().unwrap()))
}

fn reviews(h: &History, hashes: &[String]) {
    let missing: Vec<&str> = {
        let commits = h.commits.lock().unwrap();
        hashes.iter().filter(|x| !x.starts_with("0000") && commits.get(*x).is_some_and(|c| c.review.is_empty())).map(|x| x.as_str()).collect()
    };
    if missing.is_empty() {
        return;
    }
    let mut args = vec!["show", "-s", "--format=%H%x1f%B%x1e"];
    args.extend(missing.iter().copied());
    let Ok(out) = git(&h.repo, &args) else { return };
    let text = String::from_utf8_lossy(&out);
    let mut commits = h.commits.lock().unwrap();
    for entry in text.split('\x1e') {
        let Some((hash, body)) = entry.trim().split_once('\x1f') else { continue };
        let review = body.lines().find_map(|l| l.strip_prefix("Reviewed-on: ")).unwrap_or("-");
        if let Some(c) = commits.get_mut(hash.trim()) {
            c.review = review.trim().to_string();
        }
    }
}

fn read_whole(path: String, hash: u64) {
    std::thread::spawn(move || {
        let Some(h) = HISTORY.get() else { return };
        let _one = h.whole.lock().unwrap();
        let key = (path.clone(), hash);
        if h.files.lock().unwrap().contains_key(&key) {
            return;
        }
        if let Ok(lines) = blame(h, &path, None) {
            let mut files = h.files.lock().unwrap();
            if files.len() >= MAX_FILES {
                files.clear();
            }
            files.insert(key.clone(), Arc::new(lines));
        }
        h.waiting.lock().unwrap().remove(&key);
    });
}

pub fn lines(path: &str, hash: u64, from: u32, to: u32) -> Res<Blame> {
    let h = HISTORY.get().ok_or("histórico indisponível")?;
    let (from, to) = (from.max(1), to.max(from).min(from + MAX_RANGE));
    let key = (path.to_string(), hash);
    let cached = h.files.lock().unwrap().get(&key).cloned();
    let (picked, whole): (Vec<(u32, String)>, bool) = match cached {
        Some(all) => (all.iter().filter(|l| l.0 >= from && l.0 <= to).cloned().collect(), true),
        None => {
            if h.waiting.lock().unwrap().insert(key.clone()) {
                read_whole(path.to_string(), hash);
            }
            (blame(h, path, Some((from, to)))?, false)
        }
    };
    let mut order: Vec<String> = vec![];
    let mut index: FxHashMap<&str, u32> = FxHashMap::default();
    let lines = picked
        .iter()
        .map(|(at, hash)| {
            let i = *index.entry(hash.as_str()).or_insert_with(|| {
                order.push(hash.clone());
                order.len() as u32 - 1
            });
            (*at, i)
        })
        .collect();
    reviews(h, &order);
    let commits = h.commits.lock().unwrap();
    let commits = order
        .iter()
        .map(|x| commits.get(x).cloned().unwrap_or_default())
        .map(|mut c| {
            if c.review == "-" {
                c.review.clear();
            }
            c
        })
        .collect();
    Ok(Blame { commits, lines, whole })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn porcelain_lines_share_their_commit() {
        let a = "a".repeat(40);
        let out = format!("{a} 1 1 2\nauthor Ada\nauthor-time 1700000000\nsummary Fix it\nfilename x.cc\n\tint a;\n{a} 2 2\n\tint b;\n");
        let mut commits = FxHashMap::default();
        let lines = parse(out.as_bytes(), &mut commits);
        assert_eq!(lines, [(1, a.clone()), (2, a.clone())]);
        let c = &commits[&a];
        assert_eq!((c.author.as_str(), c.time, c.summary.as_str()), ("Ada", 1_700_000_000, "Fix it"));
    }
}

#[derive(Serialize)]
pub struct Change {
    #[serde(flatten)]
    pub commit: Commit,
    pub added: u32,
    pub removed: u32,
    pub path: String,
}

const MAX_LOG: usize = 100;
const MAX_DIFF: usize = 2 << 20;

pub fn log(path: &str, skip: usize) -> Res<Vec<Change>> {
    let h = HISTORY.get().ok_or("histórico indisponível")?;
    let skip = skip.to_string();
    let count = MAX_LOG.to_string();
    let out = git(&h.repo, &["log", "--follow", "--numstat", "-n", &count, "--skip", &skip, "--format=%x1e%H%x1f%an%x1f%ct%x1f%s%x1f%(trailers:key=Reviewed-on,valueonly,separator=)", "--", path])?;
    Ok(read_log(&String::from_utf8_lossy(&out), path))
}

fn read_log(text: &str, path: &str) -> Vec<Change> {
    text.split('\x1e')
        .filter_map(|entry| {
            let mut lines = entry.lines();
            let head: Vec<&str> = lines.next()?.split('\x1f').collect();
            let [hash, author, time, summary, review] = head[..] else { return None };
            let mut change = Change {
                commit: Commit { hash: hash.into(), author: author.into(), time: time.parse().unwrap_or(0), summary: summary.into(), review: review.trim().into() },
                added: 0,
                removed: 0,
                path: path.into(),
            };
            for stat in lines.filter(|l| !l.trim().is_empty()) {
                let mut parts = stat.splitn(3, '\t');
                change.added += parts.next().and_then(|n| n.parse().ok()).unwrap_or(0);
                change.removed += parts.next().and_then(|n| n.parse().ok()).unwrap_or(0);
                if let Some(p) = parts.next() {
                    change.path = renamed(p);
                }
            }
            Some(change)
        })
        .collect()
}

fn renamed(p: &str) -> String {
    match (p.find('{'), p.find('}')) {
        (Some(open), Some(close)) if open < close => {
            let inner = &p[open + 1..close];
            let new = inner.split_once(" => ").map_or(inner, |(_, n)| n);
            format!("{}{}{}", &p[..open], new, &p[close + 1..]).replace("//", "/")
        }
        _ => p.split_once(" => ").map_or(p, |(_, n)| n).to_string(),
    }
}

const MAX_OLD: usize = 16 << 20;

fn is_hash(hash: &str) -> bool {
    (7..=40).contains(&hash.len()) && hash.bytes().all(|b| b.is_ascii_hexdigit())
}

pub fn at(path: &str, rev: &str) -> Res<Vec<u8>> {
    let h = HISTORY.get().ok_or("histórico indisponível")?;
    if !is_hash(rev) || path.starts_with('-') || path.contains("..") {
        return Err("versão inválida".into());
    }
    let out = git(&h.repo, &["show", "--no-textconv", &format!("{rev}:{path}")])?;
    if out.len() > MAX_OLD {
        return Err("arquivo grande demais".into());
    }
    Ok(out)
}

pub fn diff(path: &str, hash: &str) -> Res<String> {
    let h = HISTORY.get().ok_or("histórico indisponível")?;
    if !is_hash(hash) {
        return Err("commit inválido".into());
    }
    let out = git(&h.repo, &["show", "--format=", "--no-color", "--no-ext-diff", "-U3", "-M", hash, "--", path])?;
    let mut text = String::from_utf8_lossy(&out).into_owned();
    if text.len() > MAX_DIFF {
        let cut = (0..=MAX_DIFF).rev().find(|&i| text.is_char_boundary(i)).unwrap_or(0);
        text.truncate(cut);
    }
    Ok(text)
}

#[cfg(test)]
mod log_tests {
    use super::*;

    #[test]
    fn a_log_entry_carries_its_stats_and_review() {
        let text = "\x1eabc123\x1fAda\x1f1700000000\x1f[maglev] Fix it\x1fhttps://chromium-review.googlesource.com/c/v8/v8/+/1\n\n10\t2\tsrc/maglev/a.cc\n\x1edef456\x1fBob\x1f1690000000\x1fMove\x1f\n\n1\t1\tsrc/{old => maglev}/a.cc\n";
        let log = read_log(text, "src/maglev/a.cc");
        assert_eq!(log.len(), 2);
        assert_eq!((log[0].added, log[0].removed), (10, 2));
        assert!(log[0].commit.review.ends_with("/+/1"));
        assert_eq!(log[1].path, "src/maglev/a.cc");
        assert_eq!(log[1].commit.review, "");
    }
}
