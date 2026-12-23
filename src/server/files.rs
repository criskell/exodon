use super::payload::{file_payload, old_payload};
use super::{Apps, answer, blocking};
use crate::workspace::{Project, Workspace};
use crate::{exact, history, lexer, project, run};
use axum::Json;
use axum::extract::{Query, State};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Serialize)]
struct BootProject<'a> {
    name: &'static str,
    head: &'a str,
    files: Vec<&'a str>,
    entries: &'a [(Box<str>, u32)],
}

pub(super) async fn boot(State(apps): State<Apps>) -> Response {
    let indexes: Vec<_> = apps.projects().iter().map(|p| (p.name(), p.index.load_full())).collect();
    let projects: Vec<BootProject> =
        indexes.iter().map(|(name, index)| BootProject { name, head: &index.head, files: index.files.iter().map(|f| f.path.as_str()).collect(), entries: &index.entries }).collect();
    Json(projects).into_response()
}

pub(super) async fn head(State(apps): State<Apps>) -> Response {
    let heads: BTreeMap<&str, String> = apps.projects().iter().map(|p| (p.name(), p.index.load().head.clone())).collect();
    Json(heads).into_response()
}

#[derive(Deserialize)]
pub(super) struct FileQuery {
    path: String,
    #[serde(default)]
    rev: String,
}

pub(super) async fn file(State(apps): State<Apps>, Query(q): Query<FileQuery>) -> Response {
    let Some((project, relative)) = apps.locate(&q.path) else { return StatusCode::NOT_FOUND.into_response() };
    let index = project.index.load_full();
    if !q.rev.is_empty() {
        let (history, relative) = (project.history.clone(), relative.to_string());
        return blocking(move || match history::at(&history, &relative, &q.rev) {
            Ok(src) => binary(old_payload(&index, &src, lexer::lang_of(&relative), &q.rev)),
            Err(e) => (StatusCode::NOT_FOUND, e).into_response(),
        })
        .await;
    }
    match index.by_path.get(relative) {
        Some(&i) => binary(file_payload(&index, i)),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

fn binary(bytes: Vec<u8>) -> Response {
    ([(header::CONTENT_TYPE, "application/octet-stream")], bytes).into_response()
}

#[derive(Deserialize)]
pub(super) struct BlameQuery {
    path: String,
    from: u32,
    to: u32,
}

pub(super) async fn blame(State(apps): State<Apps>, Query(q): Query<BlameQuery>) -> Response {
    let Some((project, relative)) = apps.locate(&q.path) else { return StatusCode::NOT_FOUND.into_response() };
    let index = project.index.load();
    let Some(&file) = index.by_path.get(relative) else { return StatusCode::NOT_FOUND.into_response() };
    let hash = exact::fnv(index.src(&index.files[file as usize]));
    let (history, relative) = (project.history.clone(), relative.to_string());
    blocking(move || answer(history::lines(&history, &relative, hash, q.from, q.to).map(Json))).await
}

#[derive(Deserialize)]
pub(super) struct LogQuery {
    path: String,
    #[serde(default)]
    skip: usize,
    #[serde(default)]
    hash: String,
}

fn known_file<'a>(apps: &'a Workspace, path: &'a str) -> Option<(&'a Project, &'a str)> {
    apps.locate(path).filter(|(project, relative)| project.index.load().by_path.contains_key(*relative))
}

pub(super) async fn file_log(State(apps): State<Apps>, Query(q): Query<LogQuery>) -> Response {
    let Some((project, relative)) = known_file(&apps, &q.path) else { return StatusCode::NOT_FOUND.into_response() };
    let (history, relative) = (project.history.clone(), relative.to_string());
    blocking(move || answer(history::log(&history, &relative, q.skip).map(Json))).await
}

pub(super) async fn file_diff(State(apps): State<Apps>, Query(q): Query<LogQuery>) -> Response {
    let Some((project, relative)) = known_file(&apps, &q.path) else { return StatusCode::NOT_FOUND.into_response() };
    let (history, relative) = (project.history.clone(), relative.to_string());
    blocking(move || answer(history::diff(&history, &relative, &q.hash))).await
}

#[derive(Deserialize)]
pub(super) struct RunQuery {
    code: String,
}

pub(super) async fn run_js(State(apps): State<Apps>, Json(q): Json<RunQuery>) -> Response {
    let Some(v8) = apps.find(project::Kind::V8) else { return (StatusCode::NOT_FOUND, "não há um V8 aberto").into_response() };
    let Some(d8) = run::d8() else {
        return (StatusCode::NOT_FOUND, "compile o d8 em out/d8.release para ver o código gerado").into_response();
    };
    let index = v8.index.load_full();
    blocking(move || answer(run::run(&index, &d8, &q.code).map(Json))).await
}
