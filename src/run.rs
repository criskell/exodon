use crate::index::{Index, Located, Res};
use rustc_hash::FxHashMap;
use serde::Serialize;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const D8: &str = "out/d8.release/d8";
const FLAGS: &[&str] =
    &["--print-bytecode", "--print-maglev-graph", "--print-maglev-code", "--print-opt-code", "--trace-opt", "--trace-deopt", "--no-concurrent-recompilation", "--max-old-space-size=256"];
const DEADLINE: Duration = Duration::from_secs(10);
const MAX_OUTPUT: usize = 4 << 20;
const MAX_CODE: usize = 200 << 10;
const REASONS: &[&str] = &["src/deoptimizer/deoptimize-reason.h", "src/execution/tiering-manager.cc"];
const NODES: &str = "src/maglev/maglev-ir.h";
const NOISE: &[&str] = &["V8 is running with developer-only features", "Concurrent maglev has been disabled"];

#[derive(Serialize, PartialEq, Clone, Copy, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Output,
    Bytecode,
    Maglev,
    Code,
    Turbofan,
    Tier,
    Deopt,
}

#[derive(Serialize, Debug)]
pub struct Section {
    pub kind: Kind,
    pub title: String,
    pub text: String,
}

#[derive(Serialize)]
pub struct Spot<'a> {
    path: Located<&'a str>,
    line: u32,
}

#[derive(Serialize)]
pub struct Role<'a> {
    role: &'static str,
    path: Located<&'a str>,
    line: u32,
}

const ROLES: &[(&str, &str, &str, &str)] = &[
    ("ignition", "src/interpreter/interpreter-generator.cc", "IGNITION_HANDLER(", ","),
    ("maglev", "src/maglev/maglev-graph-builder.cc", "MaglevGraphBuilder::Visit", "()"),
    ("turbofan", "src/compiler/bytecode-graph-builder.cc", "BytecodeGraphBuilder::Visit", "()"),
    ("codegen", "src/maglev/maglev-ir.cc", "::GenerateCode(", ""),
    ("codegen", "src/maglev/x64/maglev-ir-x64.cc", "::GenerateCode(", ""),
];

#[derive(Serialize)]
pub struct Run<'a> {
    sections: Vec<Section>,
    names: FxHashMap<String, Spot<'a>>,
    roles: FxHashMap<String, Vec<Role<'a>>>,
    reasons: FxHashMap<String, Spot<'a>>,
    ms: u128,
    truncated: bool,
    timeout: bool,
}

static REPO: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();

pub fn start(repo: PathBuf) {
    let _ = REPO.set(repo);
}

pub fn d8() -> Option<PathBuf> {
    let path = REPO.get()?.join(D8);
    path.is_file().then_some(path)
}

fn execute(d8: &Path, code: &str) -> Res<(Vec<u8>, bool, bool)> {
    let mut child = Command::new(d8)
        .args(FLAGS)
        .arg("-e")
        .arg(code)
        .current_dir(d8.parent().unwrap_or(Path::new("/")))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("d8: {e}"))?;
    let read = |mut from: Box<dyn Read + Send>| {
        std::thread::spawn(move || {
            let mut out = vec![];
            let _ = from.by_ref().take(MAX_OUTPUT as u64 + 1).read_to_end(&mut out);
            out
        })
    };
    let out = read(Box::new(child.stdout.take().unwrap()));
    let err = read(Box::new(child.stderr.take().unwrap()));
    let started = Instant::now();
    let mut timeout = false;
    while child.try_wait().map_err(|e| e.to_string())?.is_none() {
        if started.elapsed() > DEADLINE {
            let _ = child.kill();
            let _ = child.wait();
            timeout = true;
            break;
        }
        std::thread::sleep(Duration::from_millis(5));
    }
    let mut all = out.join().unwrap_or_default();
    all.extend(err.join().unwrap_or_default());
    let truncated = all.len() > MAX_OUTPUT;
    all.truncate(MAX_OUTPUT);
    Ok((all, truncated, timeout))
}

fn plain(text: &[u8]) -> String {
    let text = String::from_utf8_lossy(text);
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\x1b' && chars.peek() == Some(&'[') {
            for c in chars.by_ref() {
                if c.is_ascii_alphabetic() {
                    break;
                }
            }
            continue;
        }
        out.push(c);
    }
    out
}

fn between<'a>(line: &'a str, start: &str, end: &str) -> &'a str {
    line.split_once(start).map_or("", |(_, rest)| rest.split(end).next().unwrap_or(rest)).trim()
}

pub fn sections(text: &str) -> Vec<Section> {
    let mut out: Vec<Section> = vec![];
    let mut current = Kind::Output;
    let mut table = false;
    let mut address = false;
    let mut lines = vec![];
    for line in text.lines() {
        if NOISE.iter().any(|n| line.starts_with(n)) {
            continue;
        }
        let ended = current == Kind::Bytecode && address;
        address = table;
        table = line.starts_with("Source Position Table");
        let single = if line.starts_with("[marking") || line.starts_with("[compiling method") || line.starts_with("[completed compiling") {
            Some(Kind::Tier)
        } else if line.starts_with("[bailout") {
            Some(Kind::Deopt)
        } else {
            None
        };
        let starts = if let Some(kind) = single {
            Some((kind, between(line, "<JSFunction", "(sfi").to_string()))
        } else if line.starts_with("[generated bytecode for function:") {
            Some((Kind::Bytecode, between(line, "function:", "(").to_string()))
        } else if line.starts_with("Begin compiling method") && line.ends_with("using Maglev") {
            Some((Kind::Maglev, between(line, "method", "using Maglev").to_string()))
        } else if line == "--- Raw source ---" {
            Some((Kind::Turbofan, String::new()))
        } else if line == "--- End code ---" {
            Some((Kind::Output, String::new()))
        } else if line.starts_with("Finished compiling method") {
            Some((Kind::Code, between(line, "method", "using").to_string()))
        } else if single.is_none() && (ended || matches!(current, Kind::Tier | Kind::Deopt)) {
            Some((Kind::Output, String::new()))
        } else {
            None
        };
        if let Some((kind, title)) = starts {
            lines.push((kind, title, vec![]));
            current = kind;
            if line.starts_with("Finished compiling method") || line.starts_with("Begin compiling method") || line == "--- End code ---" {
                continue;
            }
        } else if lines.is_empty() {
            lines.push((Kind::Output, String::new(), vec![]));
        }
        if line.starts_with("---------------------------------------------------") {
            continue;
        }
        let last = lines.last_mut().unwrap();
        if last.0 == Kind::Turbofan
            && last.1.is_empty()
            && let Some(name) = line.strip_prefix("name = ")
        {
            last.1 = name.trim().to_string();
        }
        last.2.push(line);
    }
    for (kind, title, body) in lines {
        let body = body.join("\n");
        let merge = out.last().is_some_and(|last| last.kind == kind && last.title == title && matches!(kind, Kind::Output | Kind::Tier | Kind::Deopt));
        if body.trim().is_empty() {
            continue;
        }
        match out.last_mut() {
            Some(last) if merge => {
                last.text.push('\n');
                last.text.push_str(&body);
            }
            _ => out.push(Section { kind, title, text: body }),
        }
    }
    out
}

fn names<'a>(ix: &'a Index, sections: &[Section]) -> FxHashMap<String, Spot<'a>> {
    let mut found = FxHashMap::default();
    for s in sections.iter().filter(|s| matches!(s.kind, Kind::Bytecode | Kind::Maglev)) {
        for word in s.text.split(|c: char| !c.is_ascii_alphanumeric() && c != '_') {
            if word.len() < 3 || !word.starts_with(|c: char| c.is_ascii_uppercase()) || found.contains_key(word) {
                continue;
            }
            let bytecode = ix.defs_of(word).find(|d| d.kind == "bytecode");
            let node = || ix.defs_of(word).find(|d| d.is_type() && !d.decl && ix.path(d) == NODES);
            if let Some(d) = bytecode.or_else(node) {
                found.insert(word.to_string(), Spot { path: ix.located(ix.path(d)), line: d.line });
            } else if let Some(spot) = listed(ix, word) {
                found.insert(word.to_string(), spot);
            }
        }
    }
    found
}

fn listed<'a>(ix: &'a Index, word: &str) -> Option<Spot<'a>> {
    let &file = ix.by_path.get(NODES)?;
    let f = &ix.files[file as usize];
    let src = ix.src(f);
    let at = [format!("V({word})"), format!("V({word},"), format!(", {word},"), format!(", {word})")].iter().find_map(|p| memchr::memmem::find(src, p.as_bytes()))?;
    Some(Spot { path: ix.located(&f.path), line: f.line_at(at) })
}

fn roles<'a>(ix: &'a Index, names: &FxHashMap<String, Spot<'a>>) -> FxHashMap<String, Vec<Role<'a>>> {
    let mut found: FxHashMap<String, Vec<Role<'a>>> = FxHashMap::default();
    for (name, spot) in names {
        let bytecode = spot.path.path() == "src/interpreter/bytecodes.h";
        for &(role, path, before, after) in ROLES {
            if bytecode == (role == "codegen") {
                continue;
            }
            let Some(&file) = ix.by_path.get(path) else { continue };
            let f = &ix.files[file as usize];
            let needle = if role == "codegen" { format!("void {name}{before}") } else { format!("{before}{name}{after}") };
            if let Some(at) = memchr::memmem::find(ix.src(f), needle.as_bytes()) {
                found.entry(name.clone()).or_default().push(Role { role, path: ix.located(&f.path), line: f.line_at(at) });
            }
        }
    }
    found
}

fn reasons<'a>(ix: &'a Index, sections: &[Section]) -> FxHashMap<String, Spot<'a>> {
    let mut found = FxHashMap::default();
    for s in sections.iter().filter(|s| matches!(s.kind, Kind::Tier | Kind::Deopt)) {
        for line in s.text.lines() {
            let reason = between(line, "reason: ", if s.kind == Kind::Deopt { ")" } else { "]" });
            if reason.is_empty() || found.contains_key(reason) {
                continue;
            }
            let quoted = format!("\"{reason}\"");
            let spot = REASONS.iter().find_map(|path| {
                let &file = ix.by_path.get(*path)?;
                let f = &ix.files[file as usize];
                let at = memchr::memmem::find(ix.src(f), quoted.as_bytes())?;
                Some(Spot { path: ix.located(&f.path), line: f.line_at(at) })
            });
            if let Some(spot) = spot {
                found.insert(reason.to_string(), spot);
            }
        }
    }
    found
}

pub fn run<'a>(ix: &'a Index, d8: &Path, code: &str) -> Res<Run<'a>> {
    if code.len() > MAX_CODE {
        return Err("código grande demais".into());
    }
    let started = Instant::now();
    let (out, truncated, timeout) = execute(d8, code)?;
    let sections = sections(&plain(&out));
    let names = names(ix, &sections);
    Ok(Run { roles: roles(ix, &names), names, reasons: reasons(ix, &sections), sections, ms: started.elapsed().as_millis(), truncated, timeout })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn output_splits_into_tiers() {
        let text = "V8 is running with developer-only features enabled.\n\
            [generated bytecode for function: add (0x1 <SharedFunctionInfo add>)]\n\
            Bytecode length: 6\n   21 S> 0x1 @    0 : 0b 04             Ldar a1\n\
            Source Position Table (size = 8)\n0x5 <Other heap object>\nfirst\n\
            --- Raw source ---\n(a, b) {}\n--- Optimized code ---\nkind = TURBOFAN_JS\nname = add\n--- End code ---\n\
            [marking 0x2 <JSFunction add (sfi = 0x1)> for optimization to MAGLEV, reason: hot and stable]\n\
            ---------------------------------------------------\n\
            Begin compiling method add using Maglev\n  12/13: Int32AddWithOverflow\n\
            ---------------------------------------------------\n\
            Finished compiling method add using Maglev\n0x3: [Code]\n\
            [bailout (kind: deopt-eager, reason: not a Smi): begin. deoptimizing 0x2 <JSFunction add (sfi = 0x1)>]\n\
            3\n";
        let got: Vec<(Kind, String)> = sections(text).into_iter().map(|s| (s.kind, s.title)).collect();
        let want = [Kind::Bytecode, Kind::Output, Kind::Turbofan, Kind::Tier, Kind::Maglev, Kind::Code, Kind::Deopt, Kind::Output].map(|k| (k, if k == Kind::Output { "" } else { "add" }.to_string()));
        assert_eq!(got, want);
    }

    #[test]
    fn colours_are_removed() {
        assert_eq!(plain(b"\x1b[0m  \x1b[1;34m12/13: Add\x1b[m"), "  12/13: Add");
    }
}
