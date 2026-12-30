use crate::history::History;
use crate::index::{self, Index, Res};
use crate::project::Kind;
use crate::run;
use crate::search::Where;
use arc_swap::ArcSwap;
use rayon::{ThreadPool, ThreadPoolBuilder};
use std::path::{Path, PathBuf};
use std::sync::Arc;

pub struct Project {
    pub kind: Kind,
    pub repo: PathBuf,
    pub index: ArcSwap<Index>,
    pub history: Arc<History>,
}

impl Project {
    pub fn name(&self) -> &'static str {
        self.kind.name()
    }

    fn reindex_if_moved(&self) {
        let moved = index::head_of(&self.repo).is_ok_and(|head| head != self.index.load().head);
        if !moved {
            return;
        }
        match quiet_pool().and_then(|pool| pool.install(|| Index::build(&self.repo))) {
            Ok(fresh) => self.index.store(Arc::new(fresh)),
            Err(e) => eprintln!("could not reindex {}: {e}", self.name()),
        }
    }
}

pub struct Workspace {
    projects: Vec<Project>,
}

impl Workspace {
    pub fn open(repos: &[PathBuf]) -> Res<Workspace> {
        let mut projects: Vec<Project> = vec![];
        for (repo, index) in repos.iter().zip(build_all(repos)?) {
            if projects.iter().any(|p| p.kind == index.kind) {
                return Err(format!("{} was opened twice", index.kind.name()));
            }
            if index.kind == Kind::V8 {
                run::start(repo.clone());
            }
            let history = History::new(repo.clone(), index.kind.name());
            projects.push(Project { kind: index.kind, repo: repo.clone(), index: ArcSwap::from_pointee(index), history });
        }
        Ok(Workspace { projects })
    }

    pub fn projects(&self) -> &[Project] {
        &self.projects
    }

    pub fn find(&self, kind: Kind) -> Option<&Project> {
        self.projects.iter().find(|p| p.kind == kind)
    }

    pub fn locate<'a, 'b>(&'a self, path: &'b str) -> Option<(&'a Project, &'b str)> {
        let (name, rest) = path.split_once('/')?;
        self.projects.iter().find(|p| p.name() == name).map(|p| (p, rest))
    }

    pub fn locate_where(&self, place: &mut Where) -> Option<&Project> {
        let (project, rest) = self.locate(&place.path)?;
        place.path = rest.to_string();
        Some(project)
    }

    pub fn candidates<'a>(&'a self, home: Option<&'a Project>) -> Vec<&'a Project> {
        match home {
            Some(project) => vec![project],
            None => self.projects.iter().collect(),
        }
    }

    pub fn nearest_first(&self, home: Option<Kind>) -> Vec<&Project> {
        let mut order: Vec<&Project> = self.projects.iter().collect();
        order.sort_by_key(|p| Some(p.kind) != home);
        order
    }

    pub fn scope(&self, path: &str) -> Vec<(&Project, String)> {
        if let Some((project, rest)) = self.locate(path) {
            return vec![(project, rest.to_string())];
        }
        if let Some(project) = self.projects.iter().find(|p| p.name() == path) {
            return vec![(project, String::new())];
        }
        self.projects.iter().map(|p| (p, path.to_string())).collect()
    }

    pub fn canonical_url(&self, path: &str) -> Option<String> {
        let path = path.trim_start_matches('/');
        if let Some(url) = self.projects.iter().find_map(|p| github_url(p, path)) {
            return Some(url);
        }
        let first = path.split('/').next().unwrap_or("");
        if path.is_empty() || self.projects.iter().any(|p| p.name() == first) {
            return None;
        }
        let v8 = self.find(Kind::V8)?;
        v8.index.load().contains(path.trim_end_matches('/')).then(|| format!("/{}/{path}", v8.name()))
    }

    pub fn reindex_moved(&self) {
        self.projects.iter().for_each(Project::reindex_if_moved);
    }
}

fn github_url(project: &Project, path: &str) -> Option<String> {
    let rest = path.strip_prefix(project.kind.github())?.strip_prefix('/')?;
    let file = rest.strip_prefix("blob/").and_then(|r| r.split_once('/')).map_or(rest, |(_, file)| file);
    Some(format!("/{}/{file}", project.name()))
}

fn build_all(repos: &[PathBuf]) -> Res<Vec<Index>> {
    let pool = quiet_pool()?;
    repos.iter().map(|repo| pool.install(|| Index::build(repo))).collect()
}

unsafe extern "C" {
    fn nice(by: i32) -> i32;
}

const QUIET: i32 = 10;

fn quiet_pool() -> Res<ThreadPool> {
    ThreadPoolBuilder::new()
        .num_threads((rayon::current_num_threads() / 2).max(1))
        .start_handler(|_| {
            unsafe { nice(QUIET) };
        })
        .build()
        .map_err(|e| format!("could not start the indexing threads: {e}"))
}

pub fn canonical(repo: &str) -> Res<PathBuf> {
    Path::new(repo).canonicalize().map_err(|e| format!("{repo}: {e}"))
}
