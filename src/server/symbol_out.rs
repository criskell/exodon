use crate::index::{Index, Located, Sym};
use crate::search::Place;
use crate::torque;
use serde::Serialize;

#[derive(Serialize)]
pub(super) struct SymOut<'a> {
    pub(super) name: &'a str,
    kind: &'a str,
    scope: &'a str,
    sig: &'a str,
    path: Located<&'a str>,
    line: u32,
    end: u32,
    decl: bool,
    arch: &'a str,
    pub(super) exact: bool,
    #[serde(skip_serializing_if = "str::is_empty")]
    pub(super) why: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    tq: Option<(Located<&'a str>, u32)>,
}

pub(super) fn sym_out<'a>(index: &'a Index, s: &'a Sym) -> SymOut<'a> {
    let f = &index.files[s.file as usize];
    SymOut {
        name: &s.name,
        kind: s.kind,
        scope: &s.scope,
        sig: &s.sig,
        path: index.located(&f.path),
        line: s.line,
        end: s.end,
        decl: s.decl,
        arch: f.arch,
        exact: false,
        why: "",
        tq: torque_origin(index, &f.path, s.line, &s.name),
    }
}

fn torque_origin<'a>(index: &'a Index, path: &str, line: u32, name: &str) -> Option<(Located<&'a str>, u32)> {
    torque::origin(index, path, line, name).map(|(tq, line)| (index.located(tq), line))
}

pub(super) fn place_out<'a>(index: &'a Index, name: &'a str, p: &Place<'a>) -> SymOut<'a> {
    let known = index.file_syms(index.by_path[p.path]).iter().filter(|s| s.line == p.line).max_by_key(|s| (&*s.name == name, s.end));
    match known {
        Some(s) => SymOut { name, exact: p.sure, ..sym_out(index, s) },
        None => SymOut {
            name,
            kind: "",
            scope: "",
            sig: "",
            path: index.located(p.path),
            line: p.line,
            end: p.line,
            decl: false,
            arch: "",
            exact: p.sure,
            why: "",
            tq: torque_origin(index, p.path, p.line, name),
        },
    }
}
