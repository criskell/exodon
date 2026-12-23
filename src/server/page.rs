use super::Apps;
use axum::extract::State;
use axum::http::{StatusCode, Uri, header};
use axum::response::{Html, IntoResponse, Redirect, Response};
use std::path::Path;
use std::sync::LazyLock;

static PAGE: LazyLock<String> = LazyLock::new(|| {
    assemble([
        include_str!("../../web/index.html").into(),
        include_str!("../../web/style.css").into(),
        include_str!("../../web/lib.js").into(),
        include_str!("../../web/code.js").into(),
        include_str!("../../web/app.js").into(),
    ])
});

fn assemble([html, css, lib, code, app]: [String; 5]) -> String {
    html.replace("/*style*/", &css).replace("/*script*/", &(lib + &code + &app))
}

pub(super) async fn page(State(apps): State<Apps>, uri: Uri) -> Response {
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

pub(super) async fn asset(uri: Uri) -> Response {
    let (kind, data): (&str, &'static [u8]) = match uri.path() {
        "/_/mono.woff2" => ("font/woff2", include_bytes!("../../web/fonts/GeistMono-Variable.woff2")),
        "/_/sans.woff2" => ("font/woff2", include_bytes!("../../web/fonts/Geist-Variable.woff2")),
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    ([(header::CONTENT_TYPE, kind), (header::CACHE_CONTROL, "public, max-age=604800")], data).into_response()
}
