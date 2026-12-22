use crate::exact::{Answer, is_word, word_at};
use crate::index::{Index, last_scope};
use crate::macros::{self, Spot};
use crate::project;
use crate::search::Where;
use rustc_hash::FxHashMap;

const MAX_VOTES: usize = 4000;
const SAME_OWNER: u32 = 200;
const MAX_OTHERS: usize = 4;
const MAX_BODY: usize = 1500;
const NOT_TYPES: &[&[u8]] =
    &[b"return", b"else", b"case", b"goto", b"new", b"delete", b"throw", b"co_return", b"and", b"or", b"not", b"typename", b"template", b"in", b"public", b"private", b"protected"];

#[derive(PartialEq, Clone, Copy)]
enum Access {
    Bare,
    Member,
    Scoped,
}

fn access(src: &[u8], offset: usize) -> Access {
    let before = src[..offset].trim_ascii_end();
    match () {
        _ if before.ends_with(b"::") => Access::Scoped,
        _ if before.ends_with(b"->") || before.ends_with(b".") && !before.ends_with(b"..") => Access::Member,
        _ => Access::Bare,
    }
}

fn receiver(src: &[u8], offset: usize) -> &[u8] {
    let before = src[..offset].trim_ascii_end();
    let before = before.strip_suffix(b"->").or_else(|| before.strip_suffix(b".")).or_else(|| before.strip_suffix(b"::")).unwrap_or_default();
    let mut end = before.len();
    for (open, close) in [(b'(', b')'), (b'<', b'>')] {
        if !before.ends_with(&[close]) {
            continue;
        }
        let mut depth = 0;
        for (i, b) in before.iter().enumerate().rev().take(200) {
            depth += (*b == close) as i32 - (*b == open) as i32;
            if depth == 0 {
                end = i;
                break;
            }
        }
    }
    let n = before[..end].iter().rev().take_while(|&&b| is_word(b)).count();
    &before[end - n..end]
}

pub enum Guess {
    At(Spot, bool, Vec<Spot>),
    Outside,
}

pub fn infer(ix: &Index, w: &Where, file: u32, offset: usize) -> Option<Guess> {
    let line = ix.files[file as usize].line_at(offset);
    if let Some(own) = ix.file_syms(file).iter().find(|s| s.line == line && *s.name == *w.name) {
        return (!own.decl).then_some(Guess::At((file, offset), true, vec![]));
    }
    let src = ix.src(&ix.files[file as usize]);
    let after = &src[offset + w.name.len()..];
    if after.trim_ascii_start().starts_with(b"##") || src[..offset].trim_ascii_end().ends_with(b"##") {
        return Some(Guess::Outside);
    }
    let how = access(src, offset);
    let called = after.starts_with(b"(");
    if how == Access::Bare
        && let Some(spot) = pasted(ix, file, offset, &w.name)
    {
        return Some(Guess::At(spot, true, vec![]));
    }
    let near = match how {
        Access::Bare => local(ix, file, offset, &w.name).or_else(|| template_parameter(ix, file, offset, &w.name)),
        Access::Scoped => {
            let owner = receiver(src, offset);
            let dependent = std::str::from_utf8(owner).ok().filter(|o| !o.is_empty()).and_then(|o| template_parameter(ix, file, offset, o));
            dependent.or_else(|| listed(ix, w))
        }
        Access::Member => None,
    };
    near.map(|s| Guess::At(s, how == Access::Scoped, vec![])).or_else(|| vote(ix, w, file, how, called, receiver(src, offset)))
}

fn pasted(ix: &Index, file: u32, offset: usize, name: &str) -> Option<Spot> {
    let (made, qual) = macros::product(ix, file, offset, name)?;
    let w = Where { name: made, qual, ..Where::default() };
    let known = ix.defs_of(&w.name).find(|s| !w.qual.is_empty() && last_scope(&s.scope) == w.qual);
    let known = known.map(|s| (s.file, ix.files[s.file as usize].lines[s.line as usize - 1] as usize));
    known.or_else(|| listed(ix, &w)).or(Some((file, offset)))
}

fn local(ix: &Index, file: u32, offset: usize, name: &str) -> Option<Spot> {
    let f = &ix.files[file as usize];
    let src = ix.src(f);
    if declares(src, offset, name.len()) {
        return Some((file, offset));
    }
    let line = f.line_at(offset);
    let opens = |&n: &u32| ix.line(f, n).first().is_some_and(|b| !b.is_ascii_whitespace() && !b"#/{}:".contains(b));
    let continues = |n: u32| n > 0 && ix.line(f, n).trim_ascii_end().ends_with(b"\\");
    let first = if continues(line) || continues(line - 1) {
        (1..=line).rev().find(|&n| !continues(n - 1))?
    } else {
        ix.file_syms(file).iter().filter(|s| s.kind == "function" && s.line <= line && line <= s.end).map(|s| s.line).max().or_else(|| (1..=line).rev().take(MAX_BODY).find(opens))?
    };
    let start = f.lines[first as usize - 1] as usize;
    let found = memchr::memmem::rfind_iter(&src[start..offset], name).map(|i| start + i).find(|&i| declares(src, i, name.len()));
    found.map(|i| (file, i))
}

fn template_parameter(ix: &Index, file: u32, offset: usize, name: &str) -> Option<Spot> {
    let f = &ix.files[file as usize];
    let src = ix.src(f);
    let named = |&i: &usize| {
        let before = src[..i].trim_ascii_end();
        let before = before.strip_suffix(b"...").unwrap_or(before).trim_ascii_end();
        let keyword = [&b"typename"[..], b"class"].iter().any(|k| before.strip_suffix(*k).is_some_and(|b| matches!(b.trim_ascii_end().last(), Some(b'<' | b',' | b'>'))));
        keyword && word_at(src, i).len() == name.len() && matches!(src[i + name.len()..].trim_ascii_start().first(), Some(b',' | b'>' | b'='))
    };
    memchr::memmem::rfind_iter(&src[..offset + name.len()], name).find(named).map(|i| (file, i))
}

fn declares(src: &[u8], at: usize, len: usize) -> bool {
    if at == 0 || is_word(src[at - 1]) || word_at(src, at).len() != len {
        return false;
    }
    let after = src[at + len..].trim_ascii_start();
    let opens = matches!(after.first(), Some(b'=' | b';' | b',' | b')' | b'(' | b'{' | b':' | b'[')) && !after.starts_with(b"==") && !after.starts_with(b"::");
    if !opens || src[..at].rsplit(|&b| b == b'\n').next().is_some_and(|l| l.trim_ascii_start().starts_with(b"//")) {
        return false;
    }
    let spaced = src[..at].trim_ascii_end().len() < at || matches!(src[at - 1], b'*' | b'&' | b'[');
    let mut before = src[..at].trim_ascii_end();
    let pointer = before.len();
    let detached = pointer < at && before.iter().rev().find(|b| !matches!(b, b'*' | b'&')).is_some_and(u8::is_ascii_whitespace);
    while let Some(rest) = before.strip_suffix(b"*").or_else(|| before.strip_suffix(b"&")) {
        before = rest.trim_ascii_end();
    }
    let pointer = pointer != before.len();
    if before.ends_with(b"auto [") || before.ends_with(b"auto& [") {
        return true;
    }
    if before.ends_with(b">") {
        let closes = before.len() > 1 && !matches!(before[before.len() - 2], b' ' | b'-' | b'>') || before.ends_with(b">>") && !before.ends_with(b" >>");
        if !closes {
            return false;
        }
        return spaced;
    }
    let n = before.iter().rev().take_while(|&&b| is_word(b)).count();
    let word = &before[before.len() - n..];
    let called = after.starts_with(b"(") && !word.first().is_some_and(u8::is_ascii_uppercase);
    let expression = pointer && detached;
    spaced && !word.is_empty() && !word[0].is_ascii_digit() && !NOT_TYPES.contains(&word) && !called && !expression
}

fn listed(ix: &Index, w: &Where) -> Option<Spot> {
    if w.qual.is_empty() || ix.defs_of(&w.name).any(|s| last_scope(&s.scope) == w.qual) {
        return None;
    }
    let s = ix.defs_of(&w.qual).filter(|s| s.is_type() && s.end > s.line && s.end - s.line < 60).find(|s| !ix.files[s.file as usize].test)?;
    let f = &ix.files[s.file as usize];
    (s.line + 1..=s.end).find_map(|line| {
        let text = ix.line(f, line);
        let indent = text.len() - text.trim_ascii_start().len();
        let list = std::str::from_utf8(word_at(text, indent)).ok()?;
        let called = text.get(indent + list.len()) == Some(&b'(');
        (called && crate::index::is_macro_name(list.as_bytes())).then(|| macros::origin(ix, s.file, f.lines[line as usize - 1] as usize + indent, &w.name))?
    })
}

fn vote(ix: &Index, w: &Where, file: u32, how: Access, called: bool, owner: &[u8]) -> Option<Guess> {
    let from = &ix.files[file as usize];
    let folder = from.path.rfind('/').map_or("", |i| &from.path[..i]);
    let folder = if from.arch.is_empty() { folder } else { folder.strip_suffix(from.arch).map_or(folder, |d| d.trim_end_matches('/')) };
    let qualified = |src: &[u8], at: usize| w.qual.is_empty() || src[..at].strip_suffix(b"::").is_some_and(|b| b.ends_with(w.qual.as_bytes()));
    for near in [true, false] {
        let mut votes: FxHashMap<Spot, u32> = FxHashMap::default();
        let mut outside = 0;
        for &p in ix.refs(&w.name).iter().take(if near { usize::MAX } else { MAX_VOTES }) {
            if near && (p < from.start || p >= from.start + from.len) {
                continue;
            }
            let (i, at) = ix.locate(p);
            let f = &ix.files[i];
            if !near && !f.path.strip_prefix(folder).is_some_and(|rest| rest.starts_with('/')) {
                continue;
            }
            let src = ix.src(f);
            if access(src, at) != how || (src.get(at + w.name.len()) == Some(&b'(')) != called || how == Access::Scoped && !qualified(src, at) {
                continue;
            }
            let weight = if how == Access::Member && !owner.is_empty() && receiver(src, at) == owner { SAME_OWNER } else { 1 };
            match ix.exact.resolve(&f.path, at) {
                Some(Answer::Found(t)) => *votes.entry((ix.by_path[t.path], t.offset)).or_default() += weight * if t.path == from.path { 20 } else { 1 },
                Some(Answer::Outside) => outside += weight,
                None => {}
            }
        }
        let only = how != Access::Bare && outside == 0 && votes.len() == 1 && ix.defs_of(&w.name).filter(|s| !s.decl).take(2).count() < 2;
        let mut ranked: Vec<(Spot, u32)> = votes.into_iter().filter(|(to, _)| !is_local(ix, *to, &w.name)).collect();
        ranked.sort_by_key(|&(to, n)| (std::cmp::Reverse(n), to));
        let best = ranked.first().copied();
        if outside > best.map_or(0, |b| b.1) {
            return Some(Guess::Outside);
        }
        if let Some((to, _)) = best {
            let target = &ix.files[to.0 as usize];
            if from.foreign() && target.arch == project::main_arch() {
                return None;
            }
            let written = |to: Spot| word_at(ix.src(&ix.files[to.0 as usize]), to.1) == w.name.as_bytes();
            let source = |to: Spot| if written(to) { to } else { macros::origin(ix, to.0, to.1, &w.name).unwrap_or(to) };
            let others = ranked[1..].iter().take(MAX_OTHERS).map(|r| source(r.0)).collect();
            return Some(Guess::At(source(to), only, others));
        }
    }
    None
}

fn is_local(ix: &Index, at: Spot, name: &str) -> bool {
    let f = &ix.files[at.0 as usize];
    let line = f.line_at(at.1);
    word_at(ix.src(f), at.1) == name.as_bytes() && !ix.file_syms(at.0).iter().any(|s| s.line == line && *s.name == *name)
}
