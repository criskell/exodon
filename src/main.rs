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

use arc_swap::ArcSwap;
use axum::extract::{Query, State};
use axum::http::{StatusCode, Uri, header};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::get;
use axum::serve::ListenerExt;
use axum::{Json, Router};
use index::{Index, Sym};
use search::{Click, Place};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock};
use std::time::Duration;

type App = Arc<ArcSwap<Index>>;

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
    html.replacen("<html", &format!("<html data-project=\"{}\"", project::name()), 1).replace("/*style*/", &css).replace("/*script*/", &(lib + &code + &app))
}

async fn page() -> Html<String> {
    Html(match std::env::var("EXODON_WEB") {
        Ok(dir) => assemble(["index.html", "style.css", "lib.js", "code.js", "app.js"].map(|f| std::fs::read_to_string(Path::new(&dir).join(f)).unwrap_or_default())),
        Err(_) => PAGE.clone(),
    })
}

#[derive(Serialize)]
struct SymOut<'a> {
    name: &'a str,
    kind: &'a str,
    scope: &'a str,
    sig: &'a str,
    path: &'a str,
    line: u32,
    end: u32,
    decl: bool,
    arch: &'a str,
    exact: bool,
    #[serde(skip_serializing_if = "str::is_empty")]
    why: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    tq: Option<(&'a str, u32)>,
}

fn sym_out<'a>(ix: &'a Index, s: &'a Sym) -> SymOut<'a> {
    let f = &ix.files[s.file as usize];
    SymOut {
        name: &s.name,
        kind: s.kind,
        scope: &s.scope,
        sig: &s.sig,
        path: &f.path,
        line: s.line,
        end: s.end,
        decl: s.decl,
        arch: f.arch,
        exact: false,
        why: "",
        tq: torque::origin(ix, &f.path, s.line, &s.name),
    }
}

async fn boot(State(app): State<App>) -> Response {
    let ix = app.load();
    let files: Vec<&str> = ix.files.iter().map(|f| f.path.as_str()).collect();
    Json(serde_json::json!({ "head": ix.head, "files": files, "bytecodes": project::bytecodes(&ix) })).into_response()
}

async fn head(State(app): State<App>) -> String {
    app.load().head.clone()
}

#[derive(Deserialize)]
struct FileQuery {
    path: String,
    #[serde(default)]
    rev: String,
}

async fn file(State(app): State<App>, Query(q): Query<FileQuery>) -> Response {
    let ix = app.load();
    if !q.rev.is_empty() {
        return tokio::task::spawn_blocking(move || match history::at(&q.path, &q.rev) {
            Ok(src) => {
                let meta = serde_json::json!({ "outline": [], "companions": [], "arches": [], "arch": "", "layer": "", "rev": q.rev });
                ([(header::CONTENT_TYPE, "application/octet-stream")], payload(&ix, &src, lexer::lang_of(&q.path), meta)).into_response()
            }
            Err(e) => (StatusCode::NOT_FOUND, e).into_response(),
        })
        .await
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    }
    match ix.by_path.get(&q.path) {
        Some(&i) => ([(header::CONTENT_TYPE, "application/octet-stream")], file_payload(&ix, i)).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

fn dead_lines(ix: &Index, f: &index::File) -> Vec<(u32, u32)> {
    if f.lang != lexer::Lang::Cpp || !ix.exact.compiles(&f.path) {
        return vec![];
    }
    dead::dead(ix.src(f), |a, b| ix.exact.touched(&f.path, a, b))
}

fn file_payload(ix: &Index, i: u32) -> Vec<u8> {
    let f = &ix.files[i as usize];
    let outline: Vec<_> = ix
        .file_syms(i)
        .iter()
        .filter(|s| !matches!(s.kind, "member" | "enumerator" | "variable" | "torque const" | "bytecode"))
        .map(|s| (&s.name, s.kind, &s.scope, s.line, s.end, s.decl as u8))
        .collect();
    let meta = serde_json::json!({
        "outline": outline,
        "companions": project::companions(ix, &f.path),
        "arches": project::arch_siblings(ix, f),
        "arch": f.arch,
        "layer": f.layer,
        "dead": dead_lines(ix, f),
        "torque": torque::file_origins(ix, &f.path),
    });
    payload(ix, ix.src(f), f.lang, meta)
}

fn payload(ix: &Index, raw: &[u8], lang: lexer::Lang, meta: serde_json::Value) -> Vec<u8> {
    let text = String::from_utf8_lossy(raw);
    let src = text.as_bytes();
    let mut meta = serde_json::to_vec(&meta).unwrap();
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
        let class = if class == lexer::IDENT { classify(ix, src, a, b) } else { class };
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

fn classify(ix: &Index, src: &[u8], a: usize, b: usize) -> u32 {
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
        Ok(w) if looks_like_type && ix.types.contains(w) => lexer::TYPE,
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

async fn symbol(State(app): State<App>, Query(w): Query<search::Where>) -> Response {
    let ix = app.load();
    let defs: Vec<_> = search::rank(&ix, &w).into_iter().take(200).map(|s| sym_out(&ix, s)).collect();
    Json(serde_json::json!({
        "name": w.name,
        "defs": defs,
        "trail": project::trail(&ix, &w.name),
        "refs": search::references(&ix, &w.name),
    }))
    .into_response()
}

async fn def(State(app): State<App>, Query(w): Query<search::Where>) -> Response {
    let ix = app.load();
    let mut defs: Vec<SymOut> = match search::click(&ix, &w) {
        Click::Known(places) => places.iter().map(|p| place_out(&ix, &w.name, p)).collect(),
        Click::Outside => vec![],
        Click::Unknown if w.qual == "std" => search::std_places(&ix, &w.name).iter().map(|p| place_out(&ix, &w.name, p)).collect(),
        Click::Unknown => search::rank(&ix, &w).into_iter().take(2).map(|s| sym_out(&ix, s)).collect(),
    };
    let why = uncompiled(&ix, &w);
    for d in defs.iter_mut().filter(|d| !d.exact) {
        d.why = why;
    }
    Json(defs).into_response()
}

fn uncompiled(ix: &Index, w: &search::Where) -> &'static str {
    let Some(&file) = ix.by_path.get(&w.path) else { return "" };
    let f = &ix.files[file as usize];
    if ix.exact.is_empty() || f.lang != lexer::Lang::Cpp || f.path.starts_with("out/") || project::is_system(&f.path) {
        return "";
    }
    if !ix.exact.compiles(&f.path) {
        return "uncompiled";
    }
    if w.line == 0 || w.line as usize > f.lines.len() {
        return "";
    }
    if dead_lines(ix, f).iter().any(|&(a, b)| (a..=b).contains(&w.line)) { "inactive" } else { "" }
}

fn place_out<'a>(ix: &'a Index, name: &'a str, p: &Place<'a>) -> SymOut<'a> {
    let known = ix.file_syms(ix.by_path[p.path]).iter().filter(|s| s.line == p.line).max_by_key(|s| (&*s.name == name, s.end));
    match known {
        Some(s) => SymOut { name, exact: p.sure, ..sym_out(ix, s) },
        None => SymOut { name, kind: "", scope: "", sig: "", path: p.path, line: p.line, end: p.line, decl: false, arch: "", exact: p.sure, why: "", tq: torque::origin(ix, p.path, p.line, name) },
    }
}

#[derive(serde::Deserialize)]
struct BlameQuery {
    path: String,
    from: u32,
    to: u32,
}

async fn blame(State(app): State<App>, Query(q): Query<BlameQuery>) -> Response {
    let ix = app.load();
    let Some(&file) = ix.by_path.get(&q.path) else { return StatusCode::NOT_FOUND.into_response() };
    let hash = exact::fnv(ix.src(&ix.files[file as usize]));
    match tokio::task::spawn_blocking(move || history::lines(&q.path, hash, q.from, q.to)).await {
        Ok(Ok(b)) => Json(b).into_response(),
        Ok(Err(e)) => (StatusCode::BAD_REQUEST, e).into_response(),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

#[derive(serde::Deserialize)]
struct LogQuery {
    path: String,
    #[serde(default)]
    skip: usize,
    #[serde(default)]
    hash: String,
}

async fn file_log(State(app): State<App>, Query(q): Query<LogQuery>) -> Response {
    if !app.load().by_path.contains_key(&q.path) {
        return StatusCode::NOT_FOUND.into_response();
    }
    match tokio::task::spawn_blocking(move || history::log(&q.path, q.skip)).await {
        Ok(Ok(log)) => Json(log).into_response(),
        Ok(Err(e)) => (StatusCode::BAD_REQUEST, e).into_response(),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

async fn file_diff(State(app): State<App>, Query(q): Query<LogQuery>) -> Response {
    if !app.load().by_path.contains_key(&q.path) {
        return StatusCode::NOT_FOUND.into_response();
    }
    match tokio::task::spawn_blocking(move || history::diff(&q.path, &q.hash)).await {
        Ok(Ok(text)) => text.into_response(),
        Ok(Err(e)) => (StatusCode::BAD_REQUEST, e).into_response(),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

#[derive(serde::Deserialize)]
struct RunQuery {
    code: String,
}

async fn run_js(State(app): State<App>, Json(q): Json<RunQuery>) -> Response {
    let ix = app.load();
    let Some(d8) = run::d8() else {
        return (StatusCode::NOT_FOUND, "compile o d8 em out/d8.release para ver o código gerado").into_response();
    };
    let answer = tokio::task::spawn_blocking(move || run::run(&ix, &d8, &q.code).map(|r| serde_json::to_value(r).unwrap_or_default())).await;
    match answer {
        Ok(Ok(r)) => Json(r).into_response(),
        Ok(Err(e)) => (StatusCode::BAD_REQUEST, e).into_response(),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

async fn family(State(app): State<App>, Query(w): Query<search::Where>) -> Response {
    let ix = app.load();
    let Some(f) = search::family(&ix, &w) else { return Json(serde_json::Value::Null).into_response() };
    let derived: Vec<_> = f.derived.iter().map(|(depth, s)| serde_json::json!({ "depth": depth, "class": sym_out(&ix, s) })).collect();
    let bases: Vec<_> = f.bases.iter().map(|s| sym_out(&ix, s)).collect();
    Json(serde_json::json!({ "class": sym_out(&ix, f.class), "bases": bases, "derived": derived, "more": f.more })).into_response()
}

async fn refs(State(app): State<App>, Query(w): Query<search::Where>) -> Response {
    let ix = app.load();
    Json(search::exact_uses(&ix, &w)).into_response()
}

async fn calls_of(State(app): State<App>, Query(w): Query<search::Where>) -> Response {
    tokio::task::spawn_blocking(move || {
        let ix = app.load();
        match calls::calls(&ix, &w) {
            Some(c) => Json(c).into_response(),
            None => StatusCode::NOT_FOUND.into_response(),
        }
    })
    .await
    .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn symbols(State(app): State<App>, Query(q): Query<search::Query>) -> Response {
    let ix = app.load();
    Json(search::symbols(&ix, &q.q, 40).into_iter().map(|s| sym_out(&ix, s)).collect::<Vec<_>>()).into_response()
}

async fn text_search(State(app): State<App>, Query(q): Query<search::Query>) -> Response {
    tokio::task::spawn_blocking(move || match search::text(&app.load(), &q) {
        Ok(hits) => Json(hits).into_response(),
        Err(e) => (StatusCode::BAD_REQUEST, e).into_response(),
    })
    .await
    .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn asset(uri: Uri) -> Response {
    let (kind, data): (&str, &'static [u8]) = match uri.path() {
        "/_/mono.woff2" => ("font/woff2", include_bytes!("../web/fonts/GeistMono-Variable.woff2")),
        "/_/sans.woff2" => ("font/woff2", include_bytes!("../web/fonts/Geist-Variable.woff2")),
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    ([(header::CONTENT_TYPE, kind), (header::CACHE_CONTROL, "public, max-age=604800")], data).into_response()
}

async fn follow_head(app: App, repo: PathBuf) {
    loop {
        tokio::time::sleep(Duration::from_secs(5)).await;
        let (app, repo) = (app.clone(), repo.clone());
        let _ = tokio::task::spawn_blocking(move || {
            if index::head_of(&repo).is_ok_and(|h| h != app.load().head) {
                match Index::build(&repo) {
                    Ok(ix) => app.store(Arc::new(ix)),
                    Err(e) => eprintln!("não consegui reindexar: {e}"),
                }
            }
        })
        .await;
    }
}

fn fail(msg: impl std::fmt::Display) -> ! {
    eprintln!("exodon: {msg}");
    std::process::exit(1)
}

#[tokio::main]
async fn main() {
    let mut args = std::env::args().skip(1);
    let usage = "uso: exodon <clone do v8> [porta]\n     exodon index <clone do v8> [pasta]\n     exodon templates <clone do v8> [pasta]";
    let Some(repo) = args.next() else { fail(usage) };
    if repo == "templates" {
        let Some(repo) = args.next() else { fail(usage) };
        let repo = Path::new(&repo).canonicalize().unwrap_or_else(|e| fail(format!("{repo}: {e}")));
        return exact::templates(&repo, &args.next().unwrap_or("src/".into())).unwrap_or_else(|e| fail(e));
    }
    if repo == "index" {
        let Some(repo) = args.next() else { fail(usage) };
        let repo = Path::new(&repo).canonicalize().unwrap_or_else(|e| fail(format!("{repo}: {e}")));
        return exact::build(&repo, &args.next().unwrap_or("src/".into())).unwrap_or_else(|e| fail(e));
    }
    let port: u16 = args.next().map_or(Ok(4700), |p| p.parse()).unwrap_or_else(|_| fail("porta inválida"));
    let repo = Path::new(&repo).canonicalize().unwrap_or_else(|e| fail(format!("{repo}: {e}")));
    project::detect(&repo);
    let app: App = Arc::new(ArcSwap::from_pointee(Index::build(&repo).unwrap_or_else(|e| fail(e))));
    history::start(repo.clone());
    run::start(repo.clone());
    tokio::spawn(follow_head(app.clone(), repo));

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
        .with_state(app);
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await.unwrap_or_else(|e| fail(format!("porta {port}: {e}")));
    eprintln!("http://localhost:{port}");
    let listener = listener.tap_io(|s| {
        let _ = s.set_nodelay(true);
    });
    axum::serve(listener, router).await.unwrap_or_else(|e| fail(e));
}
