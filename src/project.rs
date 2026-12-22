use crate::index::{File, Index, Located, Sym};
use crate::{linux, v8};
use serde::Serialize;
use std::path::Path;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    V8,
    Linux,
}

pub fn detect(repo: &Path) -> Kind {
    let linux = ["Kbuild", "MAINTAINERS", "kernel/sched", "include/uapi"].iter().all(|p| repo.join(p).exists());
    if linux { Kind::Linux } else { Kind::V8 }
}

macro_rules! pick {
    ($k:expr, $f:ident($($a:expr),*)) => {
        match $k {
            Kind::Linux => linux::$f($($a),*),
            Kind::V8 => v8::$f($($a),*),
        }
    };
}

impl Kind {
    pub fn name(self) -> &'static str {
        match self {
            Kind::Linux => "linux",
            Kind::V8 => "v8",
        }
    }

    pub fn main_arch(self) -> &'static str {
        match self {
            Kind::Linux => linux::MAIN_ARCH,
            Kind::V8 => v8::MAIN_ARCH,
        }
    }

    pub fn ctags_language(self) -> &'static str {
        match self {
            Kind::Linux => "C",
            Kind::V8 => "C++",
        }
    }

    pub fn ctags_ignore(self) -> &'static str {
        match self {
            Kind::Linux => linux::CTAGS_IGNORE,
            Kind::V8 => v8::CTAGS_IGNORE,
        }
    }

    pub fn vendored(self) -> &'static [(&'static str, &'static str)] {
        match self {
            Kind::Linux => &[],
            Kind::V8 => v8::VENDORED,
        }
    }

    pub fn is_test(self, p: &str) -> bool {
        pick!(self, is_test(p))
    }

    pub fn is_source(self, p: &str) -> bool {
        pick!(self, is_source(p))
    }

    pub fn is_indexed(self, p: &str) -> bool {
        pick!(self, is_indexed(p))
    }

    pub fn layer_of(self, p: &str) -> String {
        pick!(self, layer_of(p))
    }

    pub fn arch_of(self, p: &str) -> &'static str {
        pick!(self, arch_of(p))
    }

    pub fn arch_siblings(self, ix: &Index, f: &File) -> Vec<(&'static str, String)> {
        pick!(self, arch_siblings(ix, f))
    }

    pub fn stem(self, p: &str) -> &str {
        pick!(self, stem(p))
    }

    pub fn companions(self, ix: &Index, p: &str) -> Vec<(&'static str, String)> {
        pick!(self, companions(ix, p))
    }

    pub fn symbols(self, f: &File, src: &[u8]) -> Vec<Sym> {
        pick!(self, symbols(f, src))
    }

    pub fn concept(self, words: &str) -> &'static [&'static str] {
        pick!(self, concept(words))
    }

    pub fn aliases(self, name: &str, qual: &str) -> Vec<(String, &'static str)> {
        pick!(self, aliases(name, qual))
    }

    pub fn trail<'a>(self, ix: &'a Index, name: &str) -> Option<Trail<'a>> {
        pick!(self, trail(ix, name))
    }

    pub fn entries(self, ix: &Index) -> Vec<(Box<str>, u32)> {
        let listed = match self {
            Kind::Linux => linux::syscall_list(ix),
            Kind::V8 => v8::bytecodes(ix),
        };
        listed.into_iter().map(|(name, line)| (name.into(), line)).collect()
    }

    pub fn github(self) -> &'static str {
        match self {
            Kind::Linux => "torvalds/linux",
            Kind::V8 => "v8/v8",
        }
    }
}

#[derive(Serialize)]
pub struct Step<'a> {
    pub label: &'static str,
    pub note: String,
    pub path: Located<&'a str>,
    pub line: u32,
}

impl<'a> Step<'a> {
    pub fn at_symbol(ix: &'a Index, label: &'static str, note: &str, s: &Sym) -> Step<'a> {
        Step { label, note: note.into(), path: ix.located(ix.path(s)), line: s.line }
    }

    pub fn at_line(ix: &Index, label: &'static str, note: &str, (path, line): (&'a str, u32)) -> Step<'a> {
        Step { label, note: note.into(), path: ix.located(path), line }
    }
}

#[derive(Serialize)]
pub struct Trail<'a> {
    pub title: String,
    pub steps: Vec<Step<'a>>,
}

pub fn text(bytes: &[u8]) -> Box<str> {
    String::from_utf8_lossy(bytes).into()
}

pub fn lookup(table: &[(&str, &'static [&'static str])], words: &str) -> &'static [&'static str] {
    table.iter().find(|(key, _)| *key == words).map_or(&[], |(_, names)| names)
}
