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
mod server;
mod torque;
mod v8;
mod workspace;

use index::Res;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use workspace::Workspace;

const USAGE: &str = "uso: exodon <clone do v8> [clone do linux] [porta]\n     exodon index <clone do v8> [pasta]\n     exodon templates <clone do v8> [pasta]";

type IndexCommand = fn(&Path, &str) -> Res<()>;

fn index_command(name: &str) -> Option<IndexCommand> {
    match name {
        "index" => Some(exact::build),
        "templates" => Some(exact::templates),
        _ => None,
    }
}

fn run_index_command(command: IndexCommand, mut args: impl Iterator<Item = String>) -> Res<()> {
    let repo = workspace::canonical(&args.next().ok_or(USAGE)?)?;
    command(&repo, &args.next().unwrap_or("src/".into()))
}

async fn serve_repos(mut repos: Vec<String>) -> Res<()> {
    let port = take_port(&mut repos);
    let repos = repos.iter().map(|r| workspace::canonical(r)).collect::<Res<Vec<PathBuf>>>()?;
    server::serve(Arc::new(Workspace::open(&repos)?), port).await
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
    let Some(first) = args.next() else { fail(USAGE) };
    let result = match index_command(&first) {
        Some(command) => run_index_command(command, args),
        None => serve_repos([first].into_iter().chain(args).collect()).await,
    };
    result.unwrap_or_else(|e| fail(e));
}
