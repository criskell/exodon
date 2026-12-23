mod calls;
mod clang;
mod dead;
mod exact;
mod history;
mod index;
mod infer;
mod instances;
mod lexer;
mod linux;
mod macros;
mod project;
mod run;
mod search;
mod torque;
mod v8;
mod workspace;

use axum::extract::{Query, State};
use axum::http::{StatusCode, Uri, header};
use axum::response::{Html, IntoResponse, Redirect, Response};
use axum::routing::get;
use axum::serve::ListenerExt;
use axum::{Json, Router};
use index::{Index, Located, Sym};
use project::Trail;
use rayon::prelude::*;
use search::Hits;
use search::{Click, Place};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock};
use std::time::Duration;
use workspace::{Project, Workspace};

type Apps = Arc<Workspace>;

static PAGE: LazyLock<String> = LazyLock::new(|| {
    assemble([
        include_str!("../web/index.html").into(),
        include_str!("../web/style.css").into(),
        include_str!("../web/lib.js").into(),
        include_str!("../web/code.js").into(),
        include_str!("../web/app.js").into(),
    ])
});

fn assemble([html, css, lib, code, app]: [String; 5]) -> String {
    html.replace("/*style*/", &css).replace("/*script*/", &(lib + &code + &app))
}

async fn page(State(apps): State<Apps>, uri: Uri) -> Response {
    if let Some(url) = apps.canonical_url(uri.path()) {
        let query = uri.query().map_or(String::new(), |q| format!("?{q}"));
        return Redirect::permanent(&format!("{url}{query}")).into_response();
    }
    let html = match std::env::var("EXODON_WEB") {
        Ok(dir) => assemble(["index.html", "style.css", "lib.js", "code.js", "app.js"].map(|f| std::fs::read_to_string(Path::new(&dir).join(f)).unwrap_or_default())),
        Err(_) => PAGE.clone(),
    };
    Html(html).into_response()
}

#[derive(Serialize)]
struct SymOut<'a> {
    name: &'a str,
    kind: &'a str,
    scope: &'a str,
    sig: &'a str,
    path: Located<&'a str>,
    line: u32,
    end: u32,
    decl: bool,
    arch: &'a str,
    exact: bool,
    #[serde(skip_serializing_if = "str::is_empty")]
    why: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    tq: Option<(Located<&'a str>, u32)>,
}

fn sym_out<'a>(index: &'a Index, s: &'a Sym) -> SymOut<'a> {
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

#[derive(Serialize)]
struct BootProject<'a> {
    name: &'static str,
    head: &'a str,
    files: Vec<&'a str>,
    entries: &'a [(Box<str>, u32)],
}

async fn boot(State(apps): State<Apps>) -> Response {
    let indexes: Vec<_> = apps.projects().iter().map(|p| (p.name(), p.index.load_full())).collect();
    let projects: Vec<BootProject> =
        indexes.iter().map(|(name, index)| BootProject { name, head: &index.head, files: index.files.iter().map(|f| f.path.as_str()).collect(), entries: &index.entries }).collect();
    Json(projects).into_response()
}

async fn head(State(apps): State<Apps>) -> Response {
    let heads: BTreeMap<&str, String> = apps.projects().iter().map(|p| (p.name(), p.index.load().head.clone())).collect();
    Json(heads).into_response()
}

#[derive(Deserialize)]
struct FileQuery {
    path: String,
    #[serde(default)]
    rev: String,
}

async fn file(State(apps): State<Apps>, Query(q): Query<FileQuery>) -> Response {
    let Some((project, relative)) = apps.locate(&q.path) else { return StatusCode::NOT_FOUND.into_response() };
    let index = project.index.load_full();
    if !q.rev.is_empty() {
        let (history, relative) = (project.history.clone(), relative.to_string());
        return blocking(move || match history::at(&history, &relative, &q.rev) {
            Ok(src) => binary(payload(&index, &src, lexer::lang_of(&relative), &FileMeta { rev: &q.rev, ..FileMeta::default() })),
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

type Outlined<'a> = (&'a str, &'a str, &'a str, u32, u32, u8);

#[derive(Default, Serialize)]
struct FileMeta<'a> {
    outline: Vec<Outlined<'a>>,
    companions: Vec<(&'static str, Located<String>)>,
    arches: Vec<(&'static str, Located<String>)>,
    arch: &'a str,
    layer: &'a str,
    dead: Vec<(u32, u32)>,
    torque: Vec<(u32, Located<String>, u32)>,
    #[serde(skip_serializing_if = "str::is_empty")]
    rev: &'a str,
}

fn dead_lines(index: &Index, f: &index::File) -> Vec<(u32, u32)> {
    if f.lang != lexer::Lang::Cpp || !index.exact.compiles(&f.path) {
        return vec![];
    }
    dead::dead(index.src(f), |a, b| index.exact.touched(&f.path, a, b))
}

fn file_payload(index: &Index, i: u32) -> Vec<u8> {
    let f = &index.files[i as usize];
    let outline = index
        .file_syms(i)
        .iter()
        .filter(|s| !matches!(s.kind, "member" | "enumerator" | "variable" | "torque const" | "bytecode"))
        .map(|s| (&*s.name, s.kind, &*s.scope, s.line, s.end, s.decl as u8))
        .collect();
    let siblings = |list: Vec<(&'static str, String)>| list.into_iter().map(|(label, path)| (label, index.located(path))).collect();
    let meta = FileMeta {
        outline,
        companions: siblings(index.kind.companions(index, &f.path)),
        arches: siblings(index.kind.arch_siblings(index, f)),
        arch: f.arch,
        layer: &f.layer,
        dead: dead_lines(index, f),
        torque: torque::file_origins(index, &f.path).into_iter().map(|(line, path, tq)| (line, index.located(path), tq)).collect(),
        rev: "",
    };
    payload(index, index.src(f), f.lang, &meta)
}

fn payload(index: &Index, raw: &[u8], lang: lexer::Lang, meta: &impl Serialize) -> Vec<u8> {
    let text = String::from_utf8_lossy(raw);
    let src = text.as_bytes();
    let mut meta = serde_json::to_vec(meta).unwrap_or_default();
    meta.resize(meta.len().next_multiple_of(4), b' ');

    let mut tokens: Vec<u8> = Vec::with_capacity(src.len());
    let ascii = src.is_ascii();
    let (mut byte, mut unit) = (0, 0);
    let mut to_unit = |b: usize| {
        if ascii {
            return b as u32;
        }
        unit += text[byte..b].encode_utf16().count() as u32;
        byte = b;
        unit
    };
    let mut count = 0u32;
    lexer::lex(src, lang, |a, b, class| {
        let class = if class == lexer::IDENT { classify(index, src, a, b) } else { class };
        if class != lexer::IDENT {
            let (a, b) = (to_unit(a), to_unit(b));
            tokens.extend_from_slice(&a.to_le_bytes());
            tokens.extend_from_slice(&((b - a) << 4 | class).to_le_bytes());
            count += 1;
        }
    });
    let mut out = Vec::with_capacity(8 + meta.len() + tokens.len() + src.len());
    out.extend_from_slice(&(meta.len() as u32).to_le_bytes());
    out.extend_from_slice(&count.to_le_bytes());
    out.extend_from_slice(&meta);
    out.extend_from_slice(&tokens);
    out.extend_from_slice(src);
    out
}

fn classify(index: &Index, src: &[u8], a: usize, b: usize) -> u32 {
    let word = &src[a..b];
    if index::is_macro_name(word) {
        return lexer::MACRO;
    }
    if word.len() > 1 && word[0] == b'k' && word[1].is_ascii_uppercase() {
        return lexer::CONST;
    }
    if src.get(b) == Some(&b'(') {
        return lexer::FUNC;
    }
    let looks_like_type = word[0].is_ascii_uppercase() || word.ends_with(b"_t");
    match std::str::from_utf8(word) {
        Ok(w) if looks_like_type && index.types.contains(w) => lexer::TYPE,
        _ if is_template_call(&src[b..]) => lexer::FUNC,
        _ => lexer::IDENT,
    }
}

fn is_template_call(rest: &[u8]) -> bool {
    if rest.first() != Some(&b'<') {
        return false;
    }
    let mut depth = 0;
    for (i, c) in rest.iter().take(120).enumerate() {
        match c {
            b'<' => depth += 1,
            b'>' if depth == 1 => return rest.get(i + 1) == Some(&b'('),
            b'>' => depth -= 1,
            b';' | b'{' | b'}' | b'\n' | b'&' | b'|' => return false,
            _ => {}
        }
    }
    false
}

#[derive(Serialize)]
struct Found<'a> {
    name: &'a str,
    defs: Vec<SymOut<'a>>,
    trail: Option<Trail<'a>>,
    refs: Hits<'a>,
}

const MAX_DEFS: usize = 200;

async fn symbol(State(apps): State<Apps>, Query(mut place): Query<search::Where>) -> Response {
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

async fn def(State(apps): State<Apps>, Query(mut place): Query<search::Where>) -> Response {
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

fn place_out<'a>(index: &'a Index, name: &'a str, p: &Place<'a>) -> SymOut<'a> {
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

#[derive(serde::Deserialize)]
struct BlameQuery {
    path: String,
    from: u32,
    to: u32,
}

async fn blame(State(apps): State<Apps>, Query(q): Query<BlameQuery>) -> Response {
    let Some((project, relative)) = apps.locate(&q.path) else { return StatusCode::NOT_FOUND.into_response() };
    let index = project.index.load();
    let Some(&file) = index.by_path.get(relative) else { return StatusCode::NOT_FOUND.into_response() };
    let hash = exact::fnv(index.src(&index.files[file as usize]));
    let (history, relative) = (project.history.clone(), relative.to_string());
    blocking(move || answer(history::lines(&history, &relative, hash, q.from, q.to).map(Json))).await
}

#[derive(serde::Deserialize)]
struct LogQuery {
    path: String,
    #[serde(default)]
    skip: usize,
    #[serde(default)]
    hash: String,
}

fn known_file<'a>(apps: &'a Workspace, path: &'a str) -> Option<(&'a Project, &'a str)> {
    apps.locate(path).filter(|(project, relative)| project.index.load().by_path.contains_key(*relative))
}

async fn file_log(State(apps): State<Apps>, Query(q): Query<LogQuery>) -> Response {
    let Some((project, relative)) = known_file(&apps, &q.path) else { return StatusCode::NOT_FOUND.into_response() };
    let (history, relative) = (project.history.clone(), relative.to_string());
    blocking(move || answer(history::log(&history, &relative, q.skip).map(Json))).await
}

async fn file_diff(State(apps): State<Apps>, Query(q): Query<LogQuery>) -> Response {
    let Some((project, relative)) = known_file(&apps, &q.path) else { return StatusCode::NOT_FOUND.into_response() };
    let (history, relative) = (project.history.clone(), relative.to_string());
    blocking(move || answer(history::diff(&history, &relative, &q.hash))).await
}

#[derive(serde::Deserialize)]
struct RunQuery {
    code: String,
}

async fn run_js(State(apps): State<Apps>, Json(q): Json<RunQuery>) -> Response {
    let Some(v8) = apps.find(project::Kind::V8) else { return (StatusCode::NOT_FOUND, "não há um V8 aberto").into_response() };
    let Some(d8) = run::d8() else {
        return (StatusCode::NOT_FOUND, "compile o d8 em out/d8.release para ver o código gerado").into_response();
    };
    let index = v8.index.load_full();
    blocking(move || answer(run::run(&index, &d8, &q.code).map(Json))).await
}

async fn family(State(apps): State<Apps>, Query(mut place): Query<search::Where>) -> Response {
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

async fn refs(State(apps): State<Apps>, Query(mut place): Query<search::Where>) -> Response {
    let Some(project) = apps.locate_where(&mut place) else { return Json(Value::Null).into_response() };
    let index = project.index.load();
    Json(search::exact_uses(&index, &place)).into_response()
}

async fn calls_of(State(apps): State<Apps>, Query(mut place): Query<search::Where>) -> Response {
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

async fn symbols(State(apps): State<Apps>, Query(q): Query<search::Query>) -> Response {
    blocking(move || {
        let indexes: Vec<_> = apps.projects().iter().map(|p| p.index.load_full()).collect();
        let ranked: Vec<Vec<SymOut>> = indexes.par_iter().map(|index| search::symbols(index, &q.q, MAX_SYMBOLS).into_iter().map(|s| sym_out(index, s)).collect()).collect();
        let mut merged = interleave(ranked);
        merged.sort_by_key(|s| s.name != q.q.trim());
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

async fn text_search(State(apps): State<Apps>, Query(q): Query<search::Query>) -> Response {
    blocking(move || {
        let targets: Vec<_> = apps.scope(&q.path).into_iter().map(|(p, path)| (p.index.load_full(), search::Query { path, ..q.clone() })).collect();
        let parts: Result<Vec<Hits>, String> = targets.par_iter().map(|(index, q)| search::text(index, q)).collect();
        answer(parts.map(|parts| Json(Hits::merge(parts))))
    })
    .await
}

fn answer(result: Result<impl IntoResponse, String>) -> Response {
    match result {
        Ok(ok) => ok.into_response(),
        Err(e) => (StatusCode::BAD_REQUEST, e).into_response(),
    }
}

async fn blocking(work: impl FnOnce() -> Response + Send + 'static) -> Response {
    tokio::task::spawn_blocking(work).await.unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn asset(uri: Uri) -> Response {
    let (kind, data): (&str, &'static [u8]) = match uri.path() {
        "/_/mono.woff2" => ("font/woff2", include_bytes!("../web/fonts/GeistMono-Variable.woff2")),
        "/_/sans.woff2" => ("font/woff2", include_bytes!("../web/fonts/Geist-Variable.woff2")),
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    ([(header::CONTENT_TYPE, kind), (header::CACHE_CONTROL, "public, max-age=604800")], data).into_response()
}

async fn follow_heads(apps: Apps) {
    loop {
        tokio::time::sleep(Duration::from_secs(5)).await;
        let apps = apps.clone();
        let _ = tokio::task::spawn_blocking(move || apps.reindex_moved()).await;
    }
}

fn take_port(args: &mut Vec<String>) -> u16 {
    match args.last().map(|a| a.parse::<u16>()) {
        Some(Ok(port)) if args.len() > 1 => {
            args.pop();
            port
        }
        _ => 4700,
    }
}

fn fail(msg: impl std::fmt::Display) -> ! {
    eprintln!("exodon: {msg}");
    std::process::exit(1)
}

#[tokio::main]
async fn main() {
    let mut args = std::env::args().skip(1);
    let usage = "uso: exodon <clone do v8> [clone do linux] [porta]\n     exodon index <clone do v8> [pasta]\n     exodon templates <clone do v8> [pasta]";
    let Some(repo) = args.next() else { fail(usage) };
    if repo == "templates" {
        let Some(repo) = args.next() else { fail(usage) };
        let repo = workspace::canonical(&repo).unwrap_or_else(|e| fail(e));
        return exact::templates(&repo, &args.next().unwrap_or("src/".into())).unwrap_or_else(|e| fail(e));
    }
    if repo == "index" {
        let Some(repo) = args.next() else { fail(usage) };
        let repo = workspace::canonical(&repo).unwrap_or_else(|e| fail(e));
        return exact::build(&repo, &args.next().unwrap_or("src/".into())).unwrap_or_else(|e| fail(e));
    }
    let mut repos = vec![repo];
    repos.extend(args);
    let port = take_port(&mut repos);
    let repos: Vec<PathBuf> = repos.iter().map(|r| workspace::canonical(r).unwrap_or_else(|e| fail(e))).collect();
    let apps: Apps = Arc::new(Workspace::open(&repos).unwrap_or_else(|e| fail(e)));
    tokio::spawn(follow_heads(apps.clone()));

    let router = Router::new()
        .route("/api/boot", get(boot))
        .route("/api/head", get(head))
        .route("/api/file", get(file))
        .route("/api/symbol", get(symbol))
        .route("/api/def", get(def))
        .route("/api/refs", get(refs))
        .route("/api/calls", get(calls_of))
        .route("/api/family", get(family))
        .route("/api/blame", get(blame))
        .route("/api/log", get(file_log))
        .route("/api/diff", get(file_diff))
        .route("/api/run", axum::routing::post(run_js))
        .route("/api/symbols", get(symbols))
        .route("/api/search", get(text_search))
        .route("/_/{asset}", get(asset))
        .fallback(page)
        .with_state(apps);
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await.unwrap_or_else(|e| fail(format!("porta {port}: {e}")));
    eprintln!("http://localhost:{port}");
    let listener = listener.tap_io(|s| {
        let _ = s.set_nodelay(true);
    });
    axum::serve(listener, router).await.unwrap_or_else(|e| fail(e));
}
