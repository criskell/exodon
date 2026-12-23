mod files;
mod lookup;
mod page;
mod payload;
mod symbol_out;

use crate::index::Res;
use crate::workspace::Workspace;
use axum::Router;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::serve::ListenerExt;
use std::sync::Arc;
use std::time::Duration;

pub(crate) type Apps = Arc<Workspace>;

pub(super) fn answer(result: Result<impl IntoResponse, String>) -> Response {
    match result {
        Ok(ok) => ok.into_response(),
        Err(e) => (StatusCode::BAD_REQUEST, e).into_response(),
    }
}

pub(super) async fn blocking(work: impl FnOnce() -> Response + Send + 'static) -> Response {
    tokio::task::spawn_blocking(work).await.unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn follow_heads(apps: Apps) {
    loop {
        tokio::time::sleep(Duration::from_secs(5)).await;
        let apps = apps.clone();
        let _ = tokio::task::spawn_blocking(move || apps.reindex_moved()).await;
    }
}

pub async fn serve(apps: Apps, port: u16) -> Res<()> {
    tokio::spawn(follow_heads(apps.clone()));
    let router = Router::new()
        .route("/api/boot", get(files::boot))
        .route("/api/head", get(files::head))
        .route("/api/file", get(files::file))
        .route("/api/symbol", get(lookup::symbol))
        .route("/api/def", get(lookup::def))
        .route("/api/refs", get(lookup::refs))
        .route("/api/calls", get(lookup::calls_of))
        .route("/api/family", get(lookup::family))
        .route("/api/blame", get(files::blame))
        .route("/api/log", get(files::file_log))
        .route("/api/diff", get(files::file_diff))
        .route("/api/run", post(files::run_js))
        .route("/api/symbols", get(lookup::symbols))
        .route("/api/search", get(lookup::text_search))
        .route("/_/{asset}", get(page::asset))
        .fallback(page::page)
        .with_state(apps);
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await.map_err(|e| format!("porta {port}: {e}"))?;
    eprintln!("http://localhost:{port}");
    let listener = listener.tap_io(|s| {
        let _ = s.set_nodelay(true);
    });
    axum::serve(listener, router).await.map_err(|e| e.to_string())
}
