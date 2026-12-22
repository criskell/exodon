use crate::index::{File, Index, Sym};
use crate::{linux, v8};
use serde::Serialize;
use std::path::Path;
use std::sync::OnceLock;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    V8,
    Linux,
}

static KIND: OnceLock<Kind> = OnceLock::new();

pub fn detect(repo: &Path) -> Kind {
    let linux = ["Kbuild", "MAINTAINERS", "kernel/sched", "include/uapi"].iter().all(|p| repo.join(p).exists());
    let kind = if linux { Kind::Linux } else { Kind::V8 };
    *KIND.get_or_init(|| kind)
}

pub fn kind() -> Kind {
    *KIND.get().unwrap_or(&Kind::V8)
}

pub fn is_linux() -> bool {
    kind() == Kind::Linux
}

pub fn name() -> &'static str {
    if is_linux() { "linux" } else { "v8" }
}

macro_rules! pick {
    ($f:ident($($a:expr),*)) => {
        if is_linux() { linux::$f($($a),*) } else { v8::$f($($a),*) }
    };
}

pub fn main_arch() -> &'static str {
    if is_linux() { linux::MAIN_ARCH } else { v8::MAIN_ARCH }
}

pub fn ctags_language() -> &'static str {
    if is_linux() { "C" } else { "C++" }
}

pub fn ctags_ignore() -> &'static str {
    if is_linux() { linux::CTAGS_IGNORE } else { v8::CTAGS_IGNORE }
}

pub fn vendored() -> &'static [(&'static str, &'static str)] {
    if is_linux() { &[] } else { v8::VENDORED }
}

pub fn is_system(p: &str) -> bool {
    !is_linux() && v8::is_system(p)
}

pub fn is_test(p: &str) -> bool {
    pick!(is_test(p))
}

pub fn is_source(p: &str) -> bool {
    pick!(is_source(p))
}

pub fn is_indexed(p: &str) -> bool {
    pick!(is_indexed(p))
}

pub fn layer_of(p: &str) -> String {
    pick!(layer_of(p))
}

pub fn arch_of(p: &str) -> &'static str {
    pick!(arch_of(p))
}

pub fn arch_siblings(ix: &Index, f: &File) -> Vec<(&'static str, String)> {
    pick!(arch_siblings(ix, f))
}

pub fn stem(p: &str) -> &str {
    pick!(stem(p))
}

pub fn companions(ix: &Index, p: &str) -> Vec<(&'static str, String)> {
    pick!(companions(ix, p))
}

pub fn symbols(f: &File, src: &[u8]) -> Vec<Sym> {
    pick!(symbols(f, src))
}

pub fn concept(words: &str) -> &'static [&'static str] {
    pick!(concept(words))
}

pub fn aliases(name: &str, qual: &str) -> Vec<(String, &'static str)> {
    pick!(aliases(name, qual))
}

#[derive(Serialize)]
pub struct Step {
    pub label: &'static str,
    pub note: String,
    pub path: String,
    pub line: u32,
}

#[derive(Serialize)]
pub struct Trail {
    pub title: String,
    pub steps: Vec<Step>,
}

pub fn trail(ix: &Index, name: &str) -> Option<Trail> {
    pick!(trail(ix, name))
}

pub fn bytecodes(ix: &Index) -> Vec<(&str, u32)> {
    pick!(bytecodes(ix))
}
