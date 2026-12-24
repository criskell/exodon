use super::payload::dead_lines;
use super::symbol_out::{SymOut, place_out, sym_out};
use super::{Apps, answer, blocking};
use crate::index::Index;
use crate::project::Trail;
use crate::search::{self, Click, Hits};
use crate::{calls, lexer, v8};
use axum::Json;
use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use rayon::prelude::*;
use serde::Serialize;
use serde_json::Value;

#[derive(Serialize)]
struct Found<'a> {
    name: &'a str,
    defs: Vec<SymOut<'a>>,
    trail: Option<Trail<'a>>,
    refs: Hits<'a>,
}

const MAX_DEFS: usize = 200;

pub(super) async fn symbol(State(apps): State<Apps>, Query(mut place): Query<search::Where>) -> Response {
    blocking(move || {
        let home = apps.locate_where(&mut place).map(|p| p.kind);
        let indexes: Vec<_> = apps.nearest_first(home).into_iter().map(|p| (Some(p.kind) == home, p.index.load_full())).collect();
        let parts: Vec<(Vec<SymOut>, Option<Trail>, Hits)> = indexes.par_iter().map(|(is_home, index)| found_in(index, &place, *is_home)).collect();
        let mut found = Found { name: &place.name, defs: vec![], trail: None, refs: Hits::default() };
        let mut refs = vec![];
        for (defs, trail, hits) in parts {
            found.defs.extend(defs);
            found.trail = found.trail.or(trail);
            refs.push(hits);
        }
        found.refs = Hits::merge(refs);
        Json(found).into_response()
    })
    .await
}

fn found_in<'a>(index: &'a Index, place: &search::Where, is_home: bool) -> (Vec<SymOut<'a>>, Option<Trail<'a>>, Hits<'a>) {
    let here = if is_home { place.clone() } else { search::Where { path: String::new(), ..place.clone() } };
    let defs = search::rank(index, &here).into_iter().take(MAX_DEFS).map(|s| sym_out(index, s)).collect();
    (defs, index.kind.trail(index, &place.name), search::references(index, &place.name))
}

pub(super) async fn def(State(apps): State<Apps>, Query(mut place): Query<search::Where>) -> Response {
    let Some(project) = apps.locate_where(&mut place) else { return Json(Vec::<SymOut>::new()).into_response() };
    let index = project.index.load();
    let mut defs: Vec<SymOut> = match search::click(&index, &place) {
        Click::Known(places) => places.iter().map(|p| place_out(&index, &place.name, p)).collect(),
        Click::Outside => vec![],
        Click::Unknown if place.qual == "std" => search::std_places(&index, &place.name).iter().map(|p| place_out(&index, &place.name, p)).collect(),
        Click::Unknown => search::rank(&index, &place).into_iter().take(2).map(|s| sym_out(&index, s)).collect(),
    };
    let why = uncompiled(&index, &place);
    for d in defs.iter_mut().filter(|d| !d.exact) {
        d.why = why;
    }
    Json(defs).into_response()
}

fn uncompiled(index: &Index, place: &search::Where) -> &'static str {
    let Some(&file) = index.by_path.get(&place.path) else { return "" };
    let f = &index.files[file as usize];
    if index.exact.is_empty() || f.lang != lexer::Lang::Cpp || f.path.starts_with("out/") || v8::is_system(&f.path) {
        return "";
    }
    if !index.exact.compiles(&f.path) {
        return "uncompiled";
    }
    if place.line == 0 || place.line as usize > f.lines.len() {
        return "";
    }
    if dead_lines(index, f).iter().any(|&(a, b)| (a..=b).contains(&place.line)) { "inactive" } else { "" }
}

pub(super) async fn family(State(apps): State<Apps>, Query(mut place): Query<search::Where>) -> Response {
    let home = apps.locate_where(&mut place);
    for project in apps.candidates(home) {
        let index = project.index.load();
        let Some(f) = search::family(&index, &place) else { continue };
        let derived: Vec<_> = f.derived.iter().map(|(depth, s)| serde_json::json!({ "depth": depth, "class": sym_out(&index, s) })).collect();
        let bases: Vec<_> = f.bases.iter().map(|s| sym_out(&index, s)).collect();
        return Json(serde_json::json!({ "class": sym_out(&index, f.class), "bases": bases, "derived": derived, "more": f.more })).into_response();
    }
    Json(Value::Null).into_response()
}

pub(super) async fn refs(State(apps): State<Apps>, Query(mut place): Query<search::Where>) -> Response {
    let Some(project) = apps.locate_where(&mut place) else { return Json(Value::Null).into_response() };
    let index = project.index.load();
    Json(search::exact_uses(&index, &place)).into_response()
}

pub(super) async fn calls_of(State(apps): State<Apps>, Query(mut place): Query<search::Where>) -> Response {
    blocking(move || {
        let home = apps.locate_where(&mut place);
        for project in apps.candidates(home) {
            let index = project.index.load();
            if let Some(calls) = calls::calls(&index, &place) {
                return Json(calls).into_response();
            }
        }
        StatusCode::NOT_FOUND.into_response()
    })
    .await
}

const MAX_SYMBOLS: usize = 40;

pub(super) async fn symbols(State(apps): State<Apps>, Query(q): Query<search::Query>) -> Response {
    blocking(move || {
        let indexes: Vec<_> = apps.projects().iter().map(|p| p.index.load_full()).collect();
        let ranked: Vec<Vec<SymOut>> = indexes.par_iter().map(|index| search::symbols(index, &q.q, MAX_SYMBOLS).into_iter().map(|s| sym_out(index, s)).collect()).collect();
        let mut merged = interleave(ranked);
        merged.sort_by_key(|s| !s.name.eq_ignore_ascii_case(q.q.trim()));
        merged.truncate(MAX_SYMBOLS);
        Json(merged).into_response()
    })
    .await
}

fn interleave<T>(lists: Vec<Vec<T>>) -> Vec<T> {
    let mut iters: Vec<_> = lists.into_iter().map(Vec::into_iter).collect();
    let mut out = vec![];
    loop {
        let before = out.len();
        out.extend(iters.iter_mut().filter_map(Iterator::next));
        if out.len() == before {
            return out;
        }
    }
}

pub(super) async fn text_search(State(apps): State<Apps>, Query(q): Query<search::Query>) -> Response {
    blocking(move || {
        let targets: Vec<_> = apps.scope(&q.path).into_iter().map(|(p, path)| (p.index.load_full(), search::Query { path, ..q.clone() })).collect();
        let parts: Result<Vec<Hits>, String> = targets.par_iter().map(|(index, q)| search::text(index, q)).collect();
        answer(parts.map(|parts| Json(Hits::merge(parts))))
    })
    .await
}
