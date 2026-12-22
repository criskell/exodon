use crate::index::{File, Index, Sym};
use crate::lexer::{self, Lang, lex};
use crate::project::{Step, Trail};
use memchr::memmem;
use regex::bytes::Regex;
use std::sync::LazyLock;

const SKIPPED: &[&str] = &["Documentation/", "LICENSES/", "tools/", "scripts/", "usr/", "samples/"];

pub const CTAGS_IGNORE: &str = "__init,__exit,__initdata,__initconst,__exitdata,__ref,__refdata,__cold,__hot,__always_inline,noinline,\
__noinline,inline,__inline,__must_check,notrace,asmlinkage,__visible,__weak,__noreturn,__maybe_unused,__always_unused,__used,__sched,\
__latent_entropy,__randomize_layout,__packed,__aligned+,__attribute__+,__section+,__cacheline_aligned,__cacheline_aligned_in_smp,\
____cacheline_aligned,____cacheline_aligned_in_smp,__read_mostly,__ro_after_init,__percpu,__rcu,__iomem,__user,__kernel,__force,\
__nocast,__safe,__acquires+,__releases+,__must_hold+,__cond_acquires+,__printf+,__scanf+,__malloc,__pure,__attribute_const__,noinstr,\
__cpuidle,__flatten,__nocfi,__counted_by+,__noclone,__nostackprotector,__no_kcsan,__no_sanitize_address,__no_profile,__irq_entry,\
__kprobes,__softirq_entry,__lockfunc,__fastpath_inline,__bpf_kfunc,__diag_ignore_all+,EXPORT_SYMBOL+,EXPORT_SYMBOL_GPL+,\
EXPORT_SYMBOL_NS+,EXPORT_SYMBOL_NS_GPL+,EXPORT_PER_CPU_SYMBOL+,EXPORT_PER_CPU_SYMBOL_GPL+,module_init+,module_exit+,\
late_initcall+,core_initcall+,arch_initcall+,subsys_initcall+,fs_initcall+,device_initcall+,postcore_initcall+,early_initcall+,\
pure_initcall+,rootfs_initcall+,__setup+,early_param+,MODULE_LICENSE+,MODULE_AUTHOR+,MODULE_DESCRIPTION+,MODULE_ALIAS+,\
MODULE_DEVICE_TABLE+,MODULE_IMPORT_NS+,ALLOW_ERROR_INJECTION+,NOKPROBE_SYMBOL+,STACK_FRAME_NON_STANDARD+";

pub const MAIN_ARCH: &str = "x86";
const ARCHES: &[&str] =
    &["x86", "arm64", "arm", "riscv", "powerpc", "s390", "loongarch", "mips", "sparc", "alpha", "arc", "csky", "hexagon", "m68k", "microblaze", "nios2", "openrisc", "parisc", "sh", "um", "xtensa"];

const LAYERS: &[(&str, &str)] = &[
    ("kernel/sched/", "Escalonador"),
    ("kernel/bpf/", "BPF"),
    ("kernel/rcu/", "RCU"),
    ("kernel/locking/", "Travas"),
    ("kernel/irq/", "Interrupções"),
    ("kernel/time/", "Tempo"),
    ("kernel/trace/", "Tracing"),
    ("kernel/events/", "Perf"),
    ("kernel/cgroup/", "Cgroups"),
    ("kernel/printk/", "printk"),
    ("kernel/power/", "Energia"),
    ("kernel/", "Núcleo"),
    ("mm/", "Memória"),
    ("fs/", "Sistemas de arquivos"),
    ("io_uring/", "io_uring"),
    ("block/", "Bloco"),
    ("net/", "Rede"),
    ("drivers/", "Drivers"),
    ("sound/", "Som"),
    ("security/", "Segurança"),
    ("crypto/", "Criptografia"),
    ("ipc/", "IPC"),
    ("init/", "Boot"),
    ("lib/", "Biblioteca"),
    ("virt/", "KVM"),
    ("rust/", "Rust"),
    ("include/uapi/", "UAPI"),
    ("include/", "Cabeçalhos"),
    ("certs/", "Certificados"),
];

pub fn is_test(p: &str) -> bool {
    p.starts_with("tools/testing/")
        || p.contains("/kunit/")
        || p.contains("/selftests/")
        || p.rsplit('/').next().is_some_and(|b| b.starts_with("test_") || b.ends_with("_test.c") || b.ends_with("-test.c") || b.ends_with("_kunit.c"))
}

pub fn is_source(p: &str) -> bool {
    !SKIPPED.iter().any(|s| p.starts_with(s)) && !is_test(p)
}

pub fn is_indexed(p: &str) -> bool {
    !SKIPPED.iter().any(|s| p.starts_with(s)) || p.starts_with("tools/testing/") || p.starts_with("samples/")
}

pub fn layer_of(p: &str) -> String {
    if let Some(arch) = p.strip_prefix("arch/") {
        let rest = arch.split_once('/').map_or("", |(_, r)| r);
        return if rest.starts_with("kvm/") { "KVM".into() } else { "Arquiteturas".into() };
    }
    if let Some((_, name)) = LAYERS.iter().find(|(prefix, _)| p.starts_with(prefix)) {
        return name.to_string();
    }
    match p.split_once('/') {
        Some((dir, _)) => dir.to_string(),
        None => "raiz".to_string(),
    }
}

pub fn arch_of(p: &str) -> &'static str {
    let Some(rest) = p.strip_prefix("arch/") else { return "" };
    let dir = rest.split('/').next().unwrap_or("");
    ARCHES.iter().find(|&&a| a == dir).copied().unwrap_or("")
}

pub fn arch_siblings(ix: &Index, f: &File) -> Vec<(&'static str, String)> {
    let Some(rest) = f.path.strip_prefix("arch/").and_then(|r| r.split_once('/')).map(|(_, r)| r) else { return vec![] };
    let out: Vec<_> = ARCHES.iter().map(|&a| (a, format!("arch/{a}/{rest}"))).filter(|(_, q)| ix.by_path.contains_key(q)).collect();
    if out.len() < 2 { vec![] } else { out }
}

pub fn stem(p: &str) -> &str {
    p.rsplit_once('.').map_or(p, |(s, _)| s)
}

pub fn companions(ix: &Index, p: &str) -> Vec<(&'static str, String)> {
    let base = stem(p).rsplit('/').next().unwrap_or("");
    let mut out: Vec<(&'static str, String)> = [".c", ".h"].into_iter().map(|suffix| (suffix, format!("{}{suffix}", stem(p)))).filter(|(_, q)| ix.by_path.contains_key(q)).collect();
    if !p.starts_with("include/") && !out.iter().any(|(s, _)| *s == ".h") {
        let header = format!("include/linux/{base}.h");
        if ix.by_path.contains_key(&header) {
            out.push(("linux/.h", header));
        }
    }
    if out.len() < 2 { vec![] } else { out }
}

const SYSCALL: &str = "syscall";
const KCONFIG: &str = "kconfig";
const GLOBAL: &str = "variable";
const TRACEPOINT: &str = "tracepoint";

macro_rules! re {
    ($name:ident, $re:expr) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| Regex::new($re).unwrap());
    };
}
re!(SYSCALL_DEF, r"(?m)^(?:COMPAT_)?SYSCALL_DEFINE\d\((\w+)");
re!(COMPAT_DEF, r"(?m)^COMPAT_SYSCALL_DEFINE");
re!(
    GLOBAL_DEF,
    r"(?m)^(?:\w+\s+)*?(?:DEFINE_(?:MUTEX|SPINLOCK|RAW_SPINLOCK|RWLOCK|SEMAPHORE|IDR|IDA|XARRAY|XARRAY_ALLOC|XARRAY_ALLOC1|STATIC_SRCU|SRCU|WAIT_QUEUE_HEAD|STATIC_KEY_TRUE|STATIC_KEY_FALSE|STATIC_KEY_FALSE_RO|STATIC_KEY_TRUE_RO|PER_CPU_READ_MOSTLY|PER_CPU_ALIGNED|PER_CPU_SHARED_ALIGNED|PER_CPU|PER_CPU_PAGE_ALIGNED|RATELIMIT_STATE|SEQLOCK|PERCPU_RWSEM|STATIC_PERCPU_RWSEM|LOCAL_IRQ_LOCK|HASHTABLE|READ_MOSTLY_HASHTABLE|DEBUGFS_ATTRIBUTE|SHOW_ATTRIBUTE|SIMPLE_ATTRIBUTE|SPINLOCK_IRQSAVE)|DECLARE_RWSEM|DECLARE_WAIT_QUEUE_HEAD|DECLARE_COMPLETION|DECLARE_WORK|DECLARE_DELAYED_WORK|DECLARE_BITMAP|LIST_HEAD|HLIST_HEAD|LLIST_HEAD)\((?:[^,()\n]*(?:\([^()\n]*\))?[^,()\n]*,\s*)*?(\w+)\s*(?:,[^)\n]*)?\)"
);
re!(TRACE_DEF, r"(?m)^(TRACE_EVENT\w*|DEFINE_EVENT\w*|DECLARE_TRACE\w*)\(\s*(\w+)\s*(?:,\s*(\w+))?");
re!(KCONFIG_DEF, r"(?m)^[ \t]*(?:menu)?config[ \t]+(\w+)");

fn text(b: &[u8]) -> Box<str> {
    String::from_utf8_lossy(b).into()
}

fn is_kconfig(p: &str) -> bool {
    p.rsplit('/').next().is_some_and(|b| b.starts_with("Kconfig"))
}

pub fn symbols(f: &File, src: &[u8]) -> Vec<Sym> {
    if is_kconfig(&f.path) {
        return KCONFIG_DEF
            .captures_iter(src)
            .map(|c| {
                let m = c.get(1).unwrap();
                Sym { name: format!("CONFIG_{}", String::from_utf8_lossy(m.as_bytes())).into(), kind: KCONFIG, line: f.line_at(m.start()), ..Sym::default() }
            })
            .collect();
    }
    if f.lang != Lang::Cpp {
        return vec![];
    }
    let mut out = vec![];
    if f.path.ends_with(".c") {
        for c in SYSCALL_DEF.captures_iter(src) {
            let m = c.get(1).unwrap();
            let start = c.get(0).unwrap().start();
            let compat = COMPAT_DEF.find_at(src, start).is_some_and(|x| x.start() == start);
            let name = format!("{}sys_{}", if compat { "compat_" } else { "" }, String::from_utf8_lossy(m.as_bytes()));
            out.push(Sym { name: name.into(), kind: SYSCALL, line: f.line_at(start), end: memmem::find(&src[m.end()..], b"\n}").map_or(0, |k| f.line_at(m.end() + k + 1)), ..Sym::default() });
        }
        out.extend(GLOBAL_DEF.captures_iter(src).map(|c| {
            let m = c.get(1).unwrap();
            Sym { name: text(m.as_bytes()), kind: GLOBAL, line: f.line_at(c.get(0).unwrap().start()), ..Sym::default() }
        }));
    }
    if f.path.contains("/trace/events/") || f.path.ends_with("trace.h") {
        for c in TRACE_DEF.captures_iter(src) {
            let m = if c[1].starts_with(b"DEFINE_EVENT") { c.get(3) } else { c.get(2) };
            let Some(m) = m else { continue };
            let start = c.get(0).unwrap().start();
            out.push(Sym {
                name: format!("trace_{}", String::from_utf8_lossy(m.as_bytes())).into(),
                kind: TRACEPOINT,
                line: f.line_at(start),
                end: f.line_at(brace_end(src, start)),
                ..Sym::default()
            });
        }
    }
    out
}

fn brace_end(src: &[u8], i: usize) -> usize {
    let mut depth = 0;
    for (j, c) in src.iter().enumerate().skip(i) {
        match c {
            b'(' => depth += 1,
            b')' if depth <= 1 => return j,
            b')' => depth -= 1,
            _ => {}
        }
    }
    src.len()
}

const CONCEPTS: &[(&str, &[&str])] = &[
    ("scheduler", &["__schedule", "pick_next_task"]),
    ("escalonador", &["__schedule", "pick_next_task"]),
    ("cfs", &["pick_eevdf", "update_curr"]),
    ("eevdf", &["pick_eevdf"]),
    ("context switch", &["context_switch", "__switch_to"]),
    ("troca de contexto", &["context_switch", "__switch_to"]),
    ("page fault", &["handle_mm_fault", "do_user_addr_fault"]),
    ("falta de página", &["handle_mm_fault", "do_user_addr_fault"]),
    ("system call", &["do_syscall_64", "x64_sys_call"]),
    ("syscall", &["do_syscall_64", "x64_sys_call"]),
    ("rcu", &["call_rcu", "synchronize_rcu"]),
    ("slab", &["kmem_cache_alloc_noprof", "kmem_cache_create"]),
    ("kmalloc", &["__kmalloc_noprof", "kmalloc"]),
    ("page allocator", &["get_page_from_freelist", "__alloc_pages_noprof"]),
    ("buddy", &["get_page_from_freelist", "__free_one_page"]),
    ("page cache", &["filemap_read", "filemap_get_folio"]),
    ("fork", &["kernel_clone", "copy_process"]),
    ("exec", &["do_execveat_common", "bprm_execve"]),
    ("oom", &["out_of_memory", "oom_kill_process"]),
    ("vfs", &["vfs_read", "vfs_write", "path_openat"]),
    ("interrupt", &["handle_irq_event", "common_interrupt"]),
    ("softirq", &["handle_softirqs", "raise_softirq"]),
    ("workqueue", &["queue_work_on", "worker_thread"]),
    ("tcp", &["tcp_v4_rcv", "tcp_sendmsg"]),
    ("boot", &["start_kernel", "kernel_init"]),
    ("mmap", &["do_mmap", "mmap_region"]),
    ("bpf verifier", &["bpf_check", "do_check"]),
    ("verifier", &["bpf_check", "do_check"]),
    ("io_uring", &["io_submit_sqes", "io_issue_sqe"]),
    ("signal", &["send_signal_locked", "get_signal"]),
    ("futex", &["futex_wait", "futex_wake"]),
    ("timer", &["hrtimer_start_range_ns", "run_timer_softirq"]),
    ("module", &["load_module", "do_init_module"]),
    ("namespace", &["create_new_namespaces", "copy_namespaces"]),
];

pub fn concept(words: &str) -> &'static [&'static str] {
    CONCEPTS.iter().find(|c| c.0 == words).map_or(&[], |c| c.1)
}

const STUBS: &[&str] = &["__x64_sys_", "__ia32_sys_", "__arm64_sys_", "__riscv_sys_", "__s390x_sys_", "__s390_sys_", "__do_sys_", "__se_sys_", "__x64_compat_sys_", "__ia32_compat_sys_"];

pub fn aliases(name: &str, _qual: &str) -> Vec<(String, &'static str)> {
    if let Some(rest) = STUBS.iter().find_map(|p| name.strip_prefix(p)) {
        let compat = name.contains("compat_sys_");
        return vec![(format!("{}sys_{rest}", if compat { "compat_" } else { "" }), SYSCALL)];
    }
    if let Some(rest) = name.strip_prefix("__NR_").or_else(|| name.strip_prefix("__NR3264_")) {
        return vec![(format!("sys_{rest}"), SYSCALL)];
    }
    if let Some(base) = name.strip_prefix("CONFIG_").and_then(|n| n.strip_suffix("_MODULE")) {
        return vec![(format!("CONFIG_{base}"), KCONFIG)];
    }
    vec![]
}

fn step(ix: &Index, label: &'static str, note: &str, s: &Sym) -> Step {
    Step { label, note: note.into(), path: ix.path(s).into(), line: s.line }
}

fn at(label: &'static str, note: &str, loc: (&str, u32)) -> Step {
    Step { label, note: note.into(), path: loc.0.into(), line: loc.1 }
}

fn find_line(ix: &Index, path: &str, needle: &Regex) -> Option<(String, u32)> {
    let f = &ix.files[*ix.by_path.get(path)? as usize];
    let m = needle.find(ix.src(f))?;
    Some((f.path.clone(), f.line_at(m.start())))
}

pub fn trail(ix: &Index, name: &str) -> Option<Trail> {
    let name = aliases(name, "").into_iter().next().map_or(name.to_string(), |a| a.0);
    syscall_trail(ix, &name).or_else(|| kconfig_trail(ix, &name)).filter(|t| t.steps.len() > 1)
}

const HELPERS: &[&str] = &[
    "fdget",
    "fdput",
    "fdget_pos",
    "fdput_pos",
    "copy_from_user",
    "copy_to_user",
    "get_user",
    "put_user",
    "force_o_largefile",
    "getname",
    "putname",
    "build_open_how",
    "unlikely",
    "likely",
    "IS_ERR",
    "PTR_ERR",
    "ERR_PTR",
    "PTR_ERR_OR_ZERO",
    "fd_empty",
    "fd_file",
    "CLASS",
    "scoped_guard",
    "guard",
    "min",
    "max",
    "untagged_addr",
    "u64_to_user_ptr",
    "WARN_ON",
    "BUG_ON",
    "WARN_ON_ONCE",
    "in_compat_syscall",
    "access_ok",
    "capable",
    "current_user_ns",
    "sizeof",
];

fn first_callee<'a>(ix: &'a Index, s: &Sym, want: &str) -> Option<&'a Sym> {
    let f = &ix.files[s.file as usize];
    let src = ix.src(f);
    let (a, b) = (f.lines[s.line as usize - 1] as usize, f.lines.get(s.end as usize).map_or(src.len(), |&x| x as usize));
    let body = &src[a..b];
    let open = memchr::memchr(b'{', body).unwrap_or(0);
    let mut found: Vec<(usize, &Sym)> = vec![];
    lex(body, Lang::Cpp, |x, y, class| {
        if class != lexer::IDENT || x < open || body.get(y) != Some(&b'(') {
            return;
        }
        let Ok(word) = std::str::from_utf8(&body[x..y]) else { return };
        if HELPERS.contains(&word) || word == &*s.name || word.chars().all(|c| !c.is_ascii_lowercase()) {
            return;
        }
        let def = ix.defs_of(word).filter(|d| d.kind == "function" && !d.decl).min_by_key(|d| ix.files[d.file as usize].rank());
        if let Some(d) = def {
            let score = if word.contains(want) {
                0
            } else if ["ksys_", "do_", "__do_", "vfs_", "__sys_", "kernel_", "__x64_", "path_"].iter().any(|p| word.starts_with(p)) {
                1
            } else {
                2
            };
            found.push((score * 100_000 + x, d));
        }
    });
    found.into_iter().min_by_key(|f| f.0).map(|f| f.1)
}

fn syscall_trail(ix: &Index, name: &str) -> Option<Trail> {
    let short = name.strip_prefix("sys_")?;
    let def = ix.defs_of(name).filter(|s| s.kind == SYSCALL).min_by_key(|s| ix.files[s.file as usize].rank())?;
    let mut steps = vec![];
    let word = regex::escape(short);
    if let Some(r) = ix.first_ref(&format!("__NR_{short}"), "include/uapi/asm-generic/unistd.h") {
        steps.push(at("Número", "número genérico, em asm-generic", r));
    }
    let table = Regex::new(&format!(r"(?m)^\d+\s+\w+\s+{word}\s")).ok()?;
    if let Some((p, l)) = find_line(ix, "arch/x86/entry/syscalls/syscall_64.tbl", &table) {
        steps.push(at("Tabela", "tabela de syscalls do x86-64", (&p, l)));
    }
    if let Some(r) = ix.first_ref(name, "include/linux/syscalls.h") {
        steps.push(at("Declaração", "protótipo em syscalls.h", r));
    }
    steps.push(step(ix, "Entrada", "SYSCALL_DEFINE", def));
    let mut from = def;
    for label in ["Implementação", "Camada abaixo"] {
        let Some(next) = first_callee(ix, from, short) else { break };
        if steps.iter().any(|s| s.path == ix.path(next) && s.line == next.line) {
            break;
        }
        steps.push(step(ix, label, &next.name, next));
        from = next;
    }
    Some(Trail { title: format!("Syscall {short}"), steps })
}

fn kconfig_trail(ix: &Index, name: &str) -> Option<Trail> {
    let short = name.strip_prefix("CONFIG_")?;
    let defs: Vec<_> = ix.defs_of(name).filter(|s| s.kind == KCONFIG).collect();
    let first = *defs.first()?;
    let mut steps: Vec<Step> = defs.iter().map(|s| step(ix, "Kconfig", "a opção e as dependências", s)).collect();
    let dir = ix.path(first).rsplit_once('/').map_or("", |(d, _)| d);
    let make = Regex::new(&format!(r"\$\(CONFIG_{}\)", regex::escape(short))).ok()?;
    for mk in ["Makefile", "Kbuild"] {
        let p = if dir.is_empty() { mk.to_string() } else { format!("{dir}/{mk}") };
        if let Some((p, l)) = find_line(ix, &p, &make) {
            steps.push(at("Build", "o que entra no build", (&p, l)));
            break;
        }
    }
    let top = dir.split('/').next().unwrap_or("");
    let uses: Vec<(&str, u32, bool)> = ix
        .refs(name)
        .iter()
        .map(|&p| {
            let (i, off) = ix.locate(p);
            let f = &ix.files[i];
            (f.path.as_str(), f.line_at(off), f.path.starts_with(top) && !f.foreign())
        })
        .filter(|u| !u.0.starts_with("include/generated/"))
        .collect();
    if let Some(&(p, l, _)) = uses.iter().find(|u| u.2).or(uses.first()) {
        steps.push(at("Código", "primeiro uso no código", (p, l)));
    }
    Some(Trail { title: format!("Opção {short}"), steps })
}

pub fn bytecodes(ix: &Index) -> Vec<(&str, u32)> {
    let mut out: Vec<(&str, u32)> = ix.syms.iter().filter(|s| s.kind == SYSCALL && s.name.starts_with("sys_")).map(|s| (&*s.name, s.line)).collect();
    out.sort_unstable();
    out.dedup_by(|a, b| a.0 == b.0);
    out
}
