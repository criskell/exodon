use crate::index::{File, Index, Sym, last_scope};
use crate::lexer::{self, Lang, lex};
use memchr::memmem;
use regex::bytes::Regex;
use serde::Serialize;
use std::sync::LazyLock;

const INDEXED: &[&str] = &["src/", "include/", "test/cctest/", "test/unittests/", "test/common/", "samples/"];

pub const CTAGS_IGNORE: &str = "V8_EXPORT_PRIVATE,V8_EXPORT,V8_INLINE,V8_NOINLINE,V8_NODISCARD,V8_WARN_UNUSED_RESULT,\
V8_BASE_EXPORT,V8_PRESERVE_MOST,V8_OBJECT,V8_OBJECT_END,V8_TRIVIAL_ABI,V8_LIFETIME_BOUND";

pub const MAIN_ARCH: &str = "x64";
const ARCHES: &[&str] = &["x64", "arm64", "arm", "ia32", "riscv", "loong64", "mips64", "ppc", "s390"];

const LAYERS: &[(&str, &str)] = &[
    ("src/compiler/turboshaft/", "Turboshaft"),
    ("src/compiler/", "TurboFan"),
    ("src/maglev/", "Maglev"),
    ("src/baseline/", "Sparkplug"),
    ("src/interpreter/", "Ignition"),
    ("src/parsing/", "Parser"),
    ("src/ast/", "AST"),
    ("src/builtins/", "Builtins"),
    ("src/runtime/", "Runtime"),
    ("src/ic/", "Inline caches"),
    ("src/objects/", "Objetos"),
    ("src/heap/", "Heap"),
    ("src/wasm/", "WebAssembly"),
    ("src/regexp/", "RegExp"),
    ("src/codegen/", "Codegen"),
    ("src/deoptimizer/", "Deoptimizer"),
    ("src/execution/", "Execução"),
    ("src/debug/", "Debug"),
    ("src/torque/", "Compilador Torque"),
    ("src/flags/", "Flags"),
    ("src/snapshot/", "Snapshot"),
    ("src/api/", "API"),
    ("include/", "API"),
    ("test/", "Testes"),
];

pub const VENDORED: &[(&str, &str)] = &[
    ("third_party/libc++/src", "include/"),
    ("third_party/icu", "source/common/unicode/"),
    ("third_party/icu", "source/i18n/unicode/"),
    ("third_party/abseil-cpp", "absl/"),
    ("third_party/highway/src", "hwy/"),
    ("third_party/fp16/src", "include/"),
    ("third_party/simdutf", "."),
    ("third_party/googletest/src", "googletest/include/"),
    ("third_party/googletest/src", "googlemock/include/"),
    ("third_party/llvm-libc/src", "shared/"),
    ("third_party/rust", "chromium_crates_io/vendor/temporal_capi-v0_2/bindings/cpp/"),
    ("third_party/rust", "chromium_crates_io/vendor/icu_capi-v2/bindings/cpp/"),
];
pub const LIBCXX: &str = "third_party/libc++/src/include/";
const SYSTEM: &[&str] = &[LIBCXX, "third_party/libc++abi/src/include/", "build/linux/debian_bullseye_amd64-sysroot/usr/include/", "third_party/llvm-build/Release+Asserts/lib/clang/"];

pub fn is_system(p: &str) -> bool {
    SYSTEM.iter().any(|s| p.starts_with(s))
}

pub fn is_test(p: &str) -> bool {
    p.starts_with("test/") || p.starts_with("testing/")
}

pub fn is_source(p: &str) -> bool {
    p.starts_with("src/") || p.starts_with("include/")
}

pub fn is_indexed(p: &str) -> bool {
    INDEXED.iter().any(|r| p.starts_with(r))
}

pub fn layer_of(p: &str) -> String {
    if let Some((_, name)) = LAYERS.iter().find(|(prefix, _)| p.starts_with(prefix)) {
        return name.to_string();
    }
    match p.strip_prefix("src/").unwrap_or(p).split_once('/') {
        Some((dir, _)) => dir.to_string(),
        None => "raiz".to_string(),
    }
}

pub fn arch_of(p: &str) -> &'static str {
    p.split(['/', '-', '_', '.'])
        .find_map(|part| {
            let part = if part == "riscv64" || part == "riscv32" { "riscv" } else { part };
            ARCHES.iter().find(|&&a| a == part).copied()
        })
        .unwrap_or("")
}

pub fn arch_siblings(ix: &Index, f: &File) -> Vec<(&'static str, String)> {
    if f.arch.is_empty() {
        return vec![];
    }
    let out: Vec<_> = ARCHES.iter().map(|&b| (b, f.path.replace(f.arch, b))).filter(|(_, q)| ix.by_path.contains_key(q)).collect();
    if out.len() < 2 { vec![] } else { out }
}

pub fn stem(p: &str) -> &str {
    let p = p.rsplit_once('.').map_or(p, |(s, _)| s);
    p.strip_suffix("-inl").unwrap_or(p)
}

pub fn companions(ix: &Index, p: &str) -> Vec<(&'static str, String)> {
    let out: Vec<_> = [".h", "-inl.h", ".cc", ".tq"].into_iter().map(|suffix| (suffix, format!("{}{suffix}", stem(p)))).filter(|(_, q)| ix.by_path.contains_key(q)).collect();
    if out.len() < 2 { vec![] } else { out }
}

const CSA: &str = "builtin CSA";
const TSA: &str = "builtin TSA";
const CPP: &str = "builtin C++";
const TQ: &str = "builtin Torque";
const RUNTIME: &str = "runtime";
const HANDLER: &str = "handler";
const FLAG: &str = "flag";
const BYTECODE: &str = "bytecode";

macro_rules! re {
    ($name:ident, $re:expr) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| Regex::new($re).unwrap());
    };
}
re!(MACRO_DEF, r"(?m)^(TF_BUILTIN|TS_BUILTIN|BUILTIN_NO_RCS|BUILTIN|RUNTIME_FUNCTION_RETURN_PAIR|RUNTIME_FUNCTION|IGNITION_HANDLER_TS|IGNITION_HANDLER)\(\s*(\w+)");
re!(
    FLAG_DEF,
    r"(?m)^\s*DEFINE_(?:BOOL|BOOL_READONLY|DEBUG_BOOL|MAYBE_BOOL|INT|UINT|UINT64|SIZE_T|FLOAT|STRING|DEVELOPER_FLAG|EXPERIMENTAL_FEATURE|UNSAFE_FLAG|VERIFICATION_FLAG|SLOW_TRACING_BOOL|PERF_PROF_BOOL)\(\s*(\w+)"
);
re!(BYTECODE_DEF, r"(?m)^\s+V(?:_TSA)?\((\w+),[\s\\]*ImplicitRegisterUse::");
re!(
    TORQUE_DEF,
    r"(?m)^[ \t]*((?:(?:extern|transitioning|javascript|export|@\w+(?:\([^)\n]*\))?)\s+)*)(builtin|macro|runtime|intrinsic|class|shape|struct|bitfield struct|type|enum|const|namespace)\s+(?:(\w+)::)?([%\w]+)"
);

fn text(b: &[u8]) -> Box<str> {
    String::from_utf8_lossy(b).into()
}

pub fn symbols(f: &File, src: &[u8]) -> Vec<Sym> {
    if f.lang == Lang::Torque {
        return torque_symbols(f, src);
    }
    let list = |re: &Regex, kind| {
        re.captures_iter(src)
            .map(|c| {
                let m = c.get(1).unwrap();
                Sym { name: text(m.as_bytes()), kind, line: f.line_at(m.start()), ..Sym::default() }
            })
            .collect()
    };
    match f.path.as_str() {
        "src/flags/flag-definitions.h" => return list(&FLAG_DEF, FLAG),
        "src/interpreter/bytecodes.h" => return list(&BYTECODE_DEF, BYTECODE),
        p if p.starts_with("src/") && p.ends_with(".cc") => {}
        _ => return vec![],
    }
    MACRO_DEF
        .captures_iter(src)
        .map(|c| {
            let m = c.get(2).unwrap();
            Sym {
                name: text(m.as_bytes()),
                kind: match &c[1] {
                    b"TF_BUILTIN" => CSA,
                    b"TS_BUILTIN" => TSA,
                    b"BUILTIN" | b"BUILTIN_NO_RCS" => CPP,
                    b"RUNTIME_FUNCTION" | b"RUNTIME_FUNCTION_RETURN_PAIR" => RUNTIME,
                    _ => HANDLER,
                },
                line: f.line_at(c.get(1).unwrap().start()),
                end: memmem::find(&src[m.end()..], b"\n}").map_or(0, |k| f.line_at(m.end() + k + 1)),
                ..Sym::default()
            }
        })
        .collect()
}

fn torque_symbols(f: &File, original: &[u8]) -> Vec<Sym> {
    let mut src = original.to_vec();
    lex(original, Lang::Torque, |a, b, class| {
        if class == lexer::COMMENT || class == lexer::STRING {
            src[a..b].iter_mut().filter(|c| **c != b'\n').for_each(|c| *c = b' ');
        }
    });
    let mut out = vec![];
    let mut open: Vec<(Box<str>, u32)> = vec![];
    for c in TORQUE_DEF.captures_iter(&src) {
        let (word, name) = (c.get(2).unwrap(), c.get(4).unwrap());
        let line = f.line_at(word.start());
        while open.last().is_some_and(|o| o.1 < line) {
            open.pop();
        }
        let scope = match c.get(3) {
            Some(q) => text(q.as_bytes()),
            None => open.last().map_or("".into(), |o| o.0.clone()),
        };
        let (kind, may_extern) = match word.as_bytes() {
            b"builtin" => (TQ, true),
            b"macro" => ("torque macro", true),
            b"runtime" => ("torque runtime", true),
            b"intrinsic" => ("torque intrinsic", true),
            b"class" => ("torque class", false),
            b"shape" => ("torque shape", false),
            b"type" => ("torque type", false),
            b"enum" => ("torque enum", true),
            b"const" => ("torque const", true),
            b"namespace" => ("namespace", false),
            _ => ("torque struct", false),
        };
        let end = f.line_at(brace_end(&src, name.end()));
        let name = text(name.as_bytes());
        if kind == "namespace" {
            open.push((name.clone(), end));
        }
        out.push(Sym { name, kind, scope, line, end, decl: may_extern && memmem::find(&c[1], b"extern").is_some(), ..Sym::default() });
    }
    out
}

fn brace_end(src: &[u8], i: usize) -> usize {
    let mut depth = 0;
    for (j, c) in src.iter().enumerate().skip(i) {
        match c {
            b'{' => depth += 1,
            b'}' if depth <= 1 => return j,
            b'}' => depth -= 1,
            b';' if depth == 0 => return j,
            _ => {}
        }
    }
    src.len()
}

const CONCEPTS: &[(&str, &[&str])] = &[
    ("hidden class", &["Map"]),
    ("shape", &["Map"]),
    ("inline cache", &["IC", "AccessorAssembler", "InlineCacheState"]),
    ("ignition", &["Interpreter", "BytecodeGenerator"]),
    ("sparkplug", &["BaselineCompiler"]),
    ("turbofan", &["PipelineImpl", "PipelineCompilationJob"]),
    ("turbolev", &["GraphBuildingNodeProcessor"]),
    ("liftoff", &["LiftoffCompiler"]),
    ("irregexp", &["RegExpImpl", "IrregexpInterpreter"]),
    ("dictionary mode", &["NameDictionary"]),
    ("slow properties", &["NameDictionary"]),
    ("young generation", &["Scavenger"]),
    ("minor gc", &["Scavenger"]),
    ("major gc", &["MarkCompactCollector"]),
    ("garbage collector", &["Heap", "MarkCompactCollector", "Scavenger"]),
    ("oilpan", &["HeapBase"]),
    ("rope", &["ConsString"]),
    ("tier up", &["TieringManager"]),
    ("tiering", &["TieringManager"]),
    ("deopt", &["Deoptimizer", "DeoptimizeReason"]),
    ("deoptimization", &["Deoptimizer", "DeoptimizeReason"]),
    ("inlining", &["JSInliner", "JSInliningHeuristic"]),
    ("pointer tagging", &["Tagged", "Smi"]),
    ("small integer", &["Smi"]),
    ("event loop", &["MicrotaskQueue"]),
    ("microtask", &["MicrotaskQueue"]),
];

pub fn concept(words: &str) -> &'static [&'static str] {
    CONCEPTS.iter().find(|c| c.0 == words).map_or(&[], |c| c.1)
}

fn strip_k(name: &str) -> &str {
    match name.as_bytes() {
        [b'k', c, ..] if c.is_ascii_uppercase() => &name[1..],
        _ => name,
    }
}

pub fn aliases(name: &str, qual: &str) -> Vec<(String, &'static str)> {
    let base = strip_k(name);
    match qual {
        "Builtin" | "Builtins" => vec![(base.into(), "builtin"), (format!("Generate_{base}"), "")],
        "Bytecode" => vec![(base.into(), BYTECODE), (base.into(), HANDLER)],
        "Runtime" | "runtime" => vec![(format!("Runtime_{}", base.trim_start_matches("Inline")), RUNTIME)],
        "v8_flags" => vec![(name.into(), FLAG)],
        "Opcode" => vec![(base.into(), "class"), (format!("{base}Op"), "struct")],
        "" if base != name => vec![(base.into(), "builtin"), (format!("Runtime_{base}"), RUNTIME)],
        _ => vec![],
    }
}

#[derive(Serialize)]
pub struct Step {
    label: &'static str,
    note: String,
    path: String,
    line: u32,
}

#[derive(Serialize)]
pub struct Trail {
    title: String,
    steps: Vec<Step>,
}

pub fn trail(ix: &Index, name: &str) -> Option<Trail> {
    let base = strip_k(name);
    ["Visit", "Output", "k", ""]
        .iter()
        .find_map(|pre| bytecode_trail(ix, name.strip_prefix(pre)?))
        .or_else(|| maglev_trail(ix, base))
        .or_else(|| turboshaft_trail(ix, base.strip_suffix("Op").unwrap_or(base)))
        .or_else(|| builtin_trail(ix, base.trim_start_matches("Generate_")))
        .filter(|t| t.steps.len() > 1)
}

fn step(ix: &Index, label: &'static str, note: &str, s: &Sym) -> Step {
    Step { label, note: note.into(), path: ix.path(s).into(), line: s.line }
}

fn at(label: &'static str, note: &str, loc: (&str, u32)) -> Step {
    Step { label, note: note.into(), path: loc.0.into(), line: loc.1 }
}

fn methods<'a>(ix: &'a Index, name: &str, cls: &'a str) -> impl Iterator<Item = &'a Sym> + use<'a> {
    ix.defs_of(name).filter(move |s| !s.decl && last_scope(&s.scope) == cls)
}

fn file<'a>(ix: &'a Index, s: &Sym) -> &'a File {
    &ix.files[s.file as usize]
}

fn bytecode_trail(ix: &Index, x: &str) -> Option<Trail> {
    let decl = ix.defs_of(x).find(|s| s.kind == BYTECODE)?;
    let mut steps = vec![step(ix, "Declaração", "operandos e acumulador", decl)];
    steps.extend(ix.first_ref(&format!("Output{x}"), "src/interpreter/").map(|r| at("Emissão", "BytecodeArrayBuilder", r)));
    steps.extend(ix.defs_of(x).filter(|s| s.kind == HANDLER).map(|s| step(ix, "Ignition", "handler", s)));
    for (tier, cls) in [("Sparkplug", "BaselineCompiler"), ("Maglev", "MaglevGraphBuilder"), ("TurboFan", "BytecodeGraphBuilder")] {
        steps.extend(methods(ix, &format!("Visit{x}"), cls).map(|s| step(ix, tier, cls, s)));
    }
    Some(Trail { title: format!("Bytecode {x}"), steps })
}

fn maglev_trail(ix: &Index, x: &str) -> Option<Trail> {
    let node = ix.defs_of(x).find(|s| s.kind == "class" && ix.path(s) == "src/maglev/maglev-ir.h")?;
    let mut steps = vec![step(ix, "Nó", "classe na IR", node)];
    let mut foreign = vec![];
    for (method, label) in [("SetValueLocationConstraints", "Registradores"), ("GenerateCode", "Código")] {
        for s in methods(ix, method, x) {
            let f = file(ix, s);
            if !f.foreign() {
                steps.push(step(ix, label, f.arch, s));
            } else if method == "GenerateCode" {
                foreign.push(step(ix, label, f.arch, s));
            }
        }
    }
    steps.extend(foreign);
    Some(Trail { title: format!("Nó Maglev {x}"), steps })
}

fn turboshaft_trail(ix: &Index, x: &str) -> Option<Trail> {
    let op = ix.defs_of(&format!("{x}Op")).find(|s| s.kind == "struct" && ix.path(s).starts_with("src/compiler/turboshaft/"))?;
    let mut steps = vec![step(ix, "Operação", "struct na IR", op)];
    for (pre, label) in [("Reduce", "Reducer"), ("ReduceInputGraph", "Grafo de entrada")] {
        steps.extend(ix.defs_of(&format!("{pre}{x}")).filter(|s| !s.decl).map(|s| step(ix, label, last_scope(&s.scope), s)));
    }
    steps.extend(methods(ix, &format!("Visit{x}"), "InstructionSelector").filter(|s| !file(ix, s).foreign()).map(|s| step(ix, "Seleção", file(ix, s).arch, s)));
    Some(Trail { title: format!("Operação Turboshaft {x}"), steps })
}

fn builtin_trail(ix: &Index, x: &str) -> Option<Trail> {
    let generate = format!("Generate_{x}");
    let bodies: Vec<_> = ix.defs_of(x).filter(|s| s.kind.starts_with("builtin") && !s.decl).chain(ix.defs_of(&generate).filter(|s| !s.decl && !file(ix, s).foreign())).collect();
    if bodies.is_empty() {
        return None;
    }
    let mut steps = vec![];
    steps.extend(ix.first_ref(x, "src/builtins/builtins-definitions.h").map(|r| at("Registro", "lista de builtins", r)));
    steps.extend(bodies.into_iter().map(|s| step(ix, "Implementação", s.kind, s)));
    for (pre, cls, tier) in [("Reduce", "JSCallReducer", "TurboFan"), ("TryReduce", "MaglevGraphBuilder", "Maglev")] {
        steps.extend(methods(ix, &format!("{pre}{x}"), cls).map(|s| step(ix, tier, &format!("redução em {cls}"), s)));
    }
    steps.extend(ix.first_ref(&format!("k{x}"), "src/init/bootstrapper.cc").map(|r| at("Instalação", "bootstrapper", r)));
    Some(Trail { title: format!("Builtin {x}"), steps })
}

pub fn bytecodes(ix: &Index) -> Vec<(&str, u32)> {
    ix.syms.iter().filter(|s| s.kind == BYTECODE).map(|s| (&*s.name, s.line)).collect()
}
