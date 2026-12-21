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
    let commits = order.iter().map(|x| commits.get(x).cloned().unwrap_or_default()).map(|mut c| {
        if c.review == "-" {
            c.review.clear();
        }
        c
    }).collect();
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
