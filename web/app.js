"use strict";
(() => {
  // src/model/api.ts
  var query = (params) => new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== "" && v !== void 0 && v !== false).map(([k, v]) => [k, String(v)])
  );
  async function getJSON(route2, params, signal2) {
    const r = await fetch(`/api/${route2}?${query(params)}`, { signal: signal2 });
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  }

  // src/project.ts
  var PROJECTS = {
    v8: {
      name: "v8",
      title: "V8",
      about: "O motor de JavaScript e WebAssembly do Chrome e do Node.js: parser, interpretador, compiladores e heap.",
      github: "v8/v8",
      mainArch: "x64",
      indexPage: "bytecodes",
      indexTitle: "Bytecodes",
      core: ["src/", "include/"],
      tests: ["test/"]
    },
    linux: {
      name: "linux",
      title: "Linux",
      about: "O kernel: syscalls, escalonador, memória, sistemas de arquivos, rede e drivers.",
      github: "torvalds/linux",
      mainArch: "x86",
      indexPage: "syscalls",
      indexTitle: "Syscalls",
      core: ["kernel/", "mm/", "fs/", "include/linux/", "net/", "block/", "arch/x86/"],
      tests: ["tools/testing/"]
    }
  };
  var NAMES = ["v8", "linux"];
  var LAB_PAGES = ["run", "lab"];
  var PAGE_OWNERS = new Map([...NAMES.map((name) => [PROJECTS[name].indexPage, name]), ...LAB_PAGES.map((page2) => [page2, "v8"])]);
  var isIndexPage = (path) => NAMES.some((name) => PROJECTS[name].indexPage === path);
  var isLabPage = (path) => LAB_PAGES.includes(path);
  var isProjectName = (name) => NAMES.some((known3) => known3 === name);
  var firstPart = (path) => path.split("/", 1)[0];
  var projectOf = (path) => {
    const name = firstPart(path);
    return isProjectName(name) ? PROJECTS[name] : PROJECTS.v8;
  };
  var inner = (path) => isProjectName(firstPart(path)) ? path.slice(firstPart(path).length + 1) : path;
  var under = (name, path) => `${name}/${path}`;
  function underKeys(name, record) {
    return Object.fromEntries(Object.entries(record).map(([k, v]) => [under(name, k), v]));
  }
  var ownerOf = (path) => {
    const name = firstPart(path);
    return PAGE_OWNERS.get(path) ?? (isProjectName(name) ? name : void 0);
  };
  var current = () => PROJECTS[ownerOf(decodeURIComponent(location.pathname).slice(1)) ?? "v8"];
  function pathInLink(text) {
    const path = /(?:\/blob\/[^/]+\/|\+\/[^:]+:(?:v8\/)?)([\w./+-]+)/.exec(text)?.[1];
    return path && under(text.includes(PROJECTS.linux.github) ? "linux" : "v8", path);
  }
  var isPage = (path) => !path || path === "search" || isProjectName(path) || PAGE_OWNERS.has(path) || path.startsWith("symbol/") || path.endsWith("/");
  var within = (dirs2, path) => dirs2.some((dir) => inner(path).startsWith(dir));
  var isTestPath = (path) => within(projectOf(path).tests, path);
  var OTHER_ARCH = /(^|[/_.-])(arm|arm64|ia32|riscv|riscv32|riscv64|loong64|mips64|ppc|s390)([/_.-]|$)/;
  var priorOf = (low) => {
    const { core } = projectOf(low);
    return -low.length / 4 + (within(core, low) ? 60 : 0) - (isTestPath(low) ? 60 : 0) - (OTHER_ARCH.test(low) ? 30 : 0);
  };
  var headToken = (heads) => Object.entries(heads).map(([name, hash]) => `${name}@${hash}`).join(" ");
  var commitURL = (hash, path) => `https://github.com/${projectOf(path).github}/commit/${hash}`;

  // src/ui/signal.ts
  var current2 = null;
  var depth = 0;
  var pending = /* @__PURE__ */ new Set();
  var Signal = class {
    #value;
    #subscribers = /* @__PURE__ */ new Set();
    constructor(value) {
      this.#value = value;
    }
    get value() {
      if (current2) {
        this.#subscribers.add(current2);
        current2.deps.add(this.#subscribers);
      }
      return this.#value;
    }
    set value(next) {
      if (Object.is(next, this.#value)) return;
      this.#value = next;
      for (const e of Array.from(this.#subscribers)) {
        if (depth) pending.add(e);
        else e.run();
      }
    }
    peek() {
      return this.#value;
    }
    update(change) {
      this.value = change(this.#value);
    }
  };
  var signal = (value) => new Signal(value);
  var forget = (e) => {
    for (const d of e.deps) d.delete(e);
    e.deps.clear();
  };
  function effect(fn) {
    const e = {
      deps: /* @__PURE__ */ new Set(),
      run() {
        forget(e);
        const outer = current2;
        current2 = e;
        try {
          fn(stop);
        } finally {
          current2 = outer;
        }
      }
    };
    const stop = () => forget(e);
    e.run();
    return stop;
  }
  function untrack(fn) {
    const outer = current2;
    current2 = null;
    try {
      return fn();
    } finally {
      current2 = outer;
    }
  }
  function watch(source, react) {
    let first = true;
    return effect(() => {
      const value = source instanceof Signal ? source.value : source();
      if (first) first = false;
      else untrack(() => react(value));
    });
  }
  function batch(fn) {
    depth++;
    try {
      fn();
    } finally {
      if (!--depth) {
        const list = [...pending];
        pending.clear();
        for (const e of list) e.run();
      }
    }
  }

  // src/state.ts
  var view = { file: null, char: 7.8, gutter: 60, word: "", range: null, found: [], foundLines: null, foundNow: -1, link: null, selecting: false, origin: 0 };
  var repo = { files: [], lower: [], set: /* @__PURE__ */ new Set(), dirs: null, prior: new Float32Array(0), entries: { v8: [], linux: [] }, heads: {} };
  var headOf = (path) => repo.heads[projectOf(path).name] ?? "";
  var head = signal("");
  var here = signal(null);
  var order = signal(localStorage.order === "name" ? "name" : "weight");
  var theme = signal(document.documentElement.dataset.theme === "light" ? "light" : "dark");
  var sideOpen = signal(document.documentElement.classList.contains("side"));
  var at = signal("");
  var marked = signal({ name: "", steps: [] });
  var enclosing = signal(void 0);
  var progress = signal("");
  var visits = 0;
  var begin = () => ++visits;
  var visiting = () => visits;
  var stale = (visit2) => visit2 !== visits;
  var byName = () => order.value === "name";
  var reading = () => {
    if (!view.file) throw new Error("no file");
    return view.file;
  };
  var dirs = () => repo.dirs ?? /* @__PURE__ */ new Map();

  // src/ui/dom.ts
  function $(id) {
    return document.getElementById(id);
  }
  var closest = (e, selector) => {
    const node = e instanceof Event ? e.target : e;
    return node instanceof Element ? node.closest(selector) : null;
  };
  var escapeHTML = (s) => s.replace(/[&<>"]/g, (c) => c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;");
  var baseName = (p) => p.slice(p.lastIndexOf("/") + 1);
  var dirName = (p) => p.slice(0, p.lastIndexOf("/") + 1);
  var urlOf = (path, line) => `/${path.split("/").map(encodeURIComponent).join("/")}${line ? `#L${line}` : ""}`;

  // src/model/files.ts
  var LIFTED = "v8/src/compiler/turboshaft";
  var inside = (path, dir) => path === dir || path.startsWith(`${dir}/`);
  var within2 = (path, dir) => inside(path, dir) && (dir !== dirName(LIFTED).slice(0, -1) || !inside(path, LIFTED));
  var HOUSEKEEPING = /^(OWNERS|DEPS|DIR_METADATA|COMMON_OWNERS)$/;
  var FAMILY = /^(.+?)(-inl\.h|\.(?:cc|h|tq|c|cpp))$/;
  var RANK = [".cc", ".cpp", ".c", ".tq", ".h", "-inl.h"];
  function familiesOf(paths) {
    const groups = /* @__PURE__ */ new Map();
    for (const p of paths) {
      const [, stem, ext] = FAMILY.exec(baseName(p)) || ["", baseName(p), ""], key = dirName(p) + (ext ? "" : "/") + stem;
      const group = groups.get(key);
      if (group) group.push([ext, p]);
      else groups.set(key, [[ext, p]]);
    }
    return [...groups].map(([key, files]) => {
      files.sort((a, b) => RANK.indexOf(a[0]) - RANK.indexOf(b[0]));
      return { path: files[0][1], files, label: files.length > 1 ? baseName(key) : baseName(files[0][1]) };
    });
  }
  var stemOf = (path) => FAMILY.exec(baseName(path))?.[1] || baseName(path);
  function buildDirs() {
    const all = repo.dirs = /* @__PURE__ */ new Map([["", { dirs: [], files: [] }]]);
    const dirOf = (path) => {
      let d = all.get(path);
      if (!d) {
        all.set(path, d = { dirs: [], files: [] });
        dirOf(path.slice(0, Math.max(0, path.lastIndexOf("/")))).dirs.push(path);
      }
      return d;
    };
    for (const f of repo.files) dirOf(f.slice(0, Math.max(0, f.lastIndexOf("/")))).files.push(f);
  }
  var sizeOf = (path) => {
    const d = dirs().get(path);
    if (!d) return 0;
    return d.size ??= d.files.length + d.dirs.reduce((n, p) => n + sizeOf(p), 0);
  };

  // src/model/source.ts
  var cache = /* @__PURE__ */ new Map();
  function decode(path, buffer) {
    const head2 = new Uint32Array(buffer, 0, 2);
    const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, head2[0])));
    const tokens = new Uint32Array(buffer, 8 + head2[0], head2[1] * 2);
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(buffer, 8 + head2[0] + head2[1] * 8));
    const lines = [0];
    let widest = 0;
    for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) {
      widest = Math.max(widest, i - lines[lines.length - 1]);
      if (i + 1 < text.length) lines.push(i + 1);
    }
    widest = Math.max(widest, text.length - lines[lines.length - 1]);
    const outline2 = meta.outline.map(([name, kind, scope, line, end, decl]) => ({ name, kind, scope, line, end, decl: !!decl }));
    if (text.includes("	")) widest *= 2;
    const names = new Set(outline2.map((s) => text.indexOf(s.name, lines[s.line - 1])));
    return { ...meta, path, text, tokens, lines, widest, outline: outline2, names, dead: meta.dead ?? [], torque: meta.torque ?? [] };
  }
  function load(path, response, rev) {
    const key = rev ? `${path}@${rev}` : path;
    const hit = cache.get(key);
    if (hit) {
      cache.delete(key);
      cache.set(key, hit);
      return hit.file ?? hit.promise;
    }
    const promise = (response || fetch(`/api/file?path=${encodeURIComponent(path)}${rev ? `&rev=${encodeURIComponent(rev)}` : ""}`)).then(async (r) => {
      if (!r.ok) throw new Error("missing");
      return entry.file = decode(path, await r.arrayBuffer());
    }).catch((e) => {
      cache.delete(key);
      throw e;
    });
    const entry = { promise };
    cache.set(key, entry);
    if (cache.size > 48) cache.delete(cache.keys().next().value);
    promise.catch(() => {
    });
    return promise;
  }
  var loaded = (path) => Promise.resolve(load(path));

  // src/data/linux.ts
  var LINUX_STAGES = [
    ["Syscalls", "Da instrução syscall ao kernel", ["arch/x86/entry/entry_64.S", "arch/x86/entry/syscall_64.c", "kernel/entry/common.c", "include/linux/syscalls.h"]],
    ["Escalonador", "Quem roda em cada CPU, e por quanto tempo", ["kernel/sched/core.c", "kernel/sched/fair.c", "kernel/sched/sched.h", "include/linux/sched.h"]],
    ["Processos", "Criação, sinais e saída", ["kernel/fork.c", "kernel/exit.c", "kernel/signal.c", "fs/exec.c"]],
    ["Memória", "Páginas, VMAs e faltas de página", ["mm/memory.c", "mm/page_alloc.c", "mm/mmap.c", "mm/vma.c", "mm/slub.c", "include/linux/mm_types.h"]],
    ["VFS", "Arquivos, caminhos e o cache de páginas", ["fs/namei.c", "fs/open.c", "fs/read_write.c", "fs/dcache.c", "mm/filemap.c", "include/linux/fs.h"]],
    ["Bloco e io_uring", "Requisições de E/S até o disco", ["block/blk-mq.c", "block/bio.c", "io_uring/io_uring.c", "io_uring/rw.c"]],
    ["Rede", "Sockets, pacotes e TCP", ["net/socket.c", "net/core/dev.c", "net/core/skbuff.c", "net/ipv4/tcp.c", "net/ipv4/tcp_input.c", "net/ipv4/tcp_ipv4.c"]],
    ["BPF", "Programas verificados rodando no kernel", ["kernel/bpf/verifier.c", "kernel/bpf/syscall.c", "kernel/bpf/core.c", "kernel/bpf/helpers.c"]],
    ["Interrupções e tempo", "IRQs, softirqs, workqueues e timers", ["kernel/irq/handle.c", "kernel/softirq.c", "kernel/workqueue.c", "kernel/time/hrtimer.c"]],
    ["Sincronização", "Travas, RCU e futex", ["kernel/locking/mutex.c", "kernel/locking/spinlock.c", "kernel/rcu/tree.c", "kernel/futex/core.c"]],
    ["Boot e módulos", "Do primeiro código ao init", ["arch/x86/kernel/head_64.S", "init/main.c", "kernel/module/main.c", "drivers/base/core.c"]]
  ];
  var LINUX_FAMILIES = [
    [
      "Arquivos e diretórios",
      /^sys_(open|close|read|write|pread|pwrite|lseek|llseek|stat|fstat|lstat|newstat|newfstat|newlstat|statx|access|faccess|chmod|fchmod|chown|fchown|lchown|link|unlink|symlink|readlink|rename|mkdir|rmdir|mknod|truncate|ftruncate|creat|getdents|chdir|fchdir|chroot|dup|fcntl|ioctl|sendfile|splice|tee|vmsplice|copy_file_range|fsync|fdatasync|sync|fallocate|utime|futimes|readv|writev|preadv|pwritev|close_range|openat2|name_to_handle|open_by_handle|fadvise|flock|umask|getcwd)/
    ],
    [
      "Memória",
      /^sys_(mmap|munmap|mremap|mprotect|madvise|brk|mlock|munlock|mincore|msync|remap_file_pages|mbind|set_mempolicy|get_mempolicy|migrate_pages|move_pages|memfd|process_madvise|process_mrelease|pkey|map_shadow_stack|mseal|cachestat)/
    ],
    [
      "Processos e threads",
      /^sys_(clone|fork|vfork|execve|exit|wait|kill|tkill|tgkill|getpid|getppid|gettid|set_tid|setsid|getsid|setpgid|getpgid|getpgrp|prctl|arch_prctl|ptrace|personality|sched_|unshare|setns|pidfd|process_vm|kcmp|seccomp|capget|capset|getpriority|setpriority|nice|uname|newuname|sethostname|setdomainname|prlimit|getrlimit|setrlimit|getrusage|times|rseq|set_robust|get_robust)/
    ],
    ["Identidade", /^sys_(setuid|getuid|setgid|getgid|seteuid|geteuid|getegid|setre|setres|getres|setfs|getgroups|setgroups)/],
    ["Sinais", /^sys_(rt_sig|sig|pause|alarm|restart_syscall)/],
    ["Rede", /^sys_(socket|bind|listen|accept|connect|send|recv|shutdown|getsockname|getpeername|getsockopt|setsockopt)/],
    ["Espera e eventos", /^sys_(poll|ppoll|select|pselect|epoll|eventfd|signalfd|timerfd|inotify|fanotify|io_|futex)/],
    ["Tempo", /^sys_(time|clock_|nanosleep|gettimeofday|settimeofday|adjtimex|getitimer|setitimer|stime)/],
    [
      "Montagem e sistemas de arquivos",
      /^sys_(mount|umount|pivot_root|statfs|fstatfs|ustat|swapon|swapoff|quotactl|fsopen|fsconfig|fsmount|fspick|open_tree|move_mount|listmount|statmount|mount_setattr)/
    ],
    ["IPC", /^sys_(msg|sem|shm|mq_)/],
    ["Outros", /./]
  ];
  var LINUX_KNOWN_AS = {
    "kernel/sched": "escalonador",
    "kernel/bpf": "eBPF",
    "kernel/rcu": "read-copy-update",
    mm: "memória",
    fs: "sistemas de arquivos",
    net: "rede",
    block: "camada de bloco",
    "arch/x86": "x86-64",
    "arch/x86/entry": "entrada de syscalls",
    virt: "KVM",
    "include/uapi": "interface com o espaço de usuário"
  };
  var LINUX_JOURNEYS = [
    ["read(fd, buf, n)", "sys_read"],
    ["write(fd, buf, n)", "sys_write"],
    ["openat(dir, path, …)", "sys_openat"],
    ["mmap(addr, len, …)", "sys_mmap"],
    ["clone(flags, …)", "sys_clone"],
    ["execve(path, argv, envp)", "sys_execve"]
  ];
  var LINUX_TIERS = {
    Número: "O número que o programa põe num registrador antes de chamar o kernel.",
    Tabela: "A tabela que liga cada número à função de entrada no x86-64.",
    Declaração: "O protótipo da syscall dentro do kernel.",
    Entrada: "O corpo gerado por SYSCALL_DEFINE, já com os argumentos tipados.",
    Implementação: "A função que faz o trabalho de verdade.",
    "Camada abaixo": "O próximo nível: VFS, memória ou processos.",
    Kconfig: "A opção de configuração e do que ela depende.",
    Build: "Onde a opção decide o que é compilado.",
    Código: "Onde o código muda conforme a opção."
  };
  var LINUX_SECTIONS = [];
  var LINUX_RAIL = [
    ["play", "Entrada", "arch/x86/entry"],
    ["split", "Escalonador", "kernel/sched"],
    ["heap", "Memória", "mm"],
    ["files", "VFS", "fs"],
    ["rows", "Bloco", "block"],
    ["chain", "Rede", "net"],
    ["shield", "BPF", "kernel/bpf"],
    ["zone", "io_uring", "io_uring"],
    ["cube", "Drivers", "drivers"],
    ["gear", "x86", "arch/x86"]
  ];
  var LINUX_FOLDER_ICONS = {
    arch: "gear",
    "arch/x86": "gear",
    "arch/x86/entry": "play",
    "arch/x86/kvm": "photo",
    kernel: "flame",
    "kernel/sched": "split",
    "kernel/bpf": "shield",
    "kernel/rcu": "anchor",
    "kernel/locking": "chain",
    "kernel/irq": "pulse",
    "kernel/time": "date",
    "kernel/trace": "pulse",
    "kernel/events": "chart",
    "kernel/futex": "chain",
    mm: "heap",
    fs: "files",
    io_uring: "zone",
    block: "rows",
    net: "chain",
    drivers: "cube",
    sound: "pulse",
    security: "shield",
    crypto: "hash",
    ipc: "pair",
    init: "play",
    lib: "nut",
    virt: "photo",
    rust: "code",
    include: "door",
    "include/uapi": "door",
    Documentation: "md",
    tools: "gear",
    "tools/testing": "flask",
    scripts: "sh",
    samples: "text",
    certs: "shield",
    usr: "files"
  };
  var LINUX_ESSENTIALS = {
    "kernel/sched": [
      ["core.c", "schedule(), wakeups e a troca de contexto"],
      ["fair.c", "A classe justa: EEVDF e o balanceamento entre CPUs"],
      ["sched.h", "As runqueues e as classes de escalonamento"],
      ["rt.c", "Tarefas de tempo real"],
      ["deadline.c", "SCHED_DEADLINE"],
      ["idle.c", "O que a CPU faz quando não há nada para rodar"]
    ],
    kernel: [
      ["fork.c", "Cria processos e threads: kernel_clone e copy_process"],
      ["exit.c", "Termina processos e espera por filhos"],
      ["signal.c", "Entrega de sinais"],
      ["workqueue.c", "Trabalho adiado para threads do kernel"],
      ["softirq.c", "A metade de baixo das interrupções"],
      ["panic.c", "Quando nada mais dá certo"]
    ],
    mm: [
      ["memory.c", "Faltas de página e tabelas de páginas"],
      ["page_alloc.c", "O alocador buddy de páginas"],
      ["mmap.c", "Mapeia regiões no espaço de endereços"],
      ["vma.c", "Junta, divide e procura VMAs"],
      ["slub.c", "O alocador de objetos pequenos por trás do kmalloc"],
      ["filemap.c", "O cache de páginas dos arquivos"],
      ["vmscan.c", "Recupera memória sob pressão"],
      ["oom_kill.c", "Escolhe quem morre quando a memória acaba"],
      ["gup.c", "Prende páginas do usuário para o kernel"],
      ["rmap.c", "De uma página para quem a mapeia"]
    ],
    fs: [
      ["namei.c", "Resolve caminhos, componente a componente"],
      ["open.c", "open, close e truncate"],
      ["read_write.c", "read, write e lseek"],
      ["exec.c", "Carrega um programa novo: execve"],
      ["dcache.c", "O cache de nomes de arquivos"],
      ["inode.c", "O ciclo de vida dos inodes"],
      ["file.c", "A tabela de descritores de arquivo"],
      ["super.c", "Montagem e superblocos"]
    ],
    "arch/x86/entry": [
      ["entry_64.S", "O primeiro código do kernel depois da instrução syscall"],
      ["syscall_64.c", "Escolhe a função de cada número de syscall"],
      ["syscalls/syscall_64.tbl", "A tabela de syscalls do x86-64"],
      ["common.c", "Entrada e saída comuns"]
    ],
    "arch/x86/mm": [
      ["fault.c", "Falta de página no x86"],
      ["init_64.c", "Mapeia a memória física no boot"],
      ["tlb.c", "Invalidação de TLB entre CPUs"]
    ],
    "kernel/bpf": [
      ["verifier.c", "Prova que um programa BPF é seguro"],
      ["syscall.c", "A syscall bpf()"],
      ["core.c", "O interpretador e o JIT comum"],
      ["helpers.c", "Funções que os programas podem chamar"],
      ["btf.c", "Informação de tipos para BPF"]
    ],
    net: [
      ["socket.c", "As syscalls de sockets"],
      ["core/dev.c", "Envio e recepção de pacotes pelos dispositivos"],
      ["core/skbuff.c", "O sk_buff, o pacote dentro do kernel"],
      ["ipv4/tcp.c", "sendmsg e recvmsg do TCP"],
      ["ipv4/tcp_input.c", "Recepção, ACKs e controle de congestionamento"],
      ["ipv4/tcp_output.c", "Transmissão de segmentos TCP"]
    ],
    block: [
      ["blk-mq.c", "Filas de requisições por CPU"],
      ["blk-core.c", "submit_bio e o núcleo da camada de bloco"],
      ["bio.c", "O bio, uma E/S de bloco"]
    ],
    io_uring: [
      ["io_uring.c", "Anéis de submissão e conclusão"],
      ["rw.c", "Leitura e escrita assíncronas"],
      ["poll.c", "Espera por eventos"]
    ],
    init: [
      ["main.c", "start_kernel e o caminho até o init"],
      ["do_mounts.c", "Monta o sistema de arquivos raiz"]
    ],
    "include/linux": [
      ["sched.h", "task_struct, o processo visto pelo kernel"],
      ["mm_types.h", "mm_struct, VMAs, páginas e folios"],
      ["fs.h", "file, inode e as operações de arquivo"],
      ["skbuff.h", "O sk_buff"],
      ["list.h", "Listas duplamente encadeadas"],
      ["syscalls.h", "Os protótipos de todas as syscalls"]
    ]
  };

  // src/ui/jsx-runtime.ts
  var SVG = "http://www.w3.org/2000/svg";
  var DRAWN = /* @__PURE__ */ new Set(["svg", "path", "circle", "rect", "line", "polyline", "g", "defs", "marker", "pattern", "text"]);
  var live = (fn) => fn instanceof Signal || typeof fn === "function";
  var read = (v) => v instanceof Signal ? v.value : v();
  function bind(node, fn) {
    let seen = false;
    effect((stop) => {
      if (node.isConnected) seen = true;
      else if (seen) return stop();
      fn();
    });
  }
  function setAttribute(el, key, value) {
    if (key === "html") el.innerHTML = String(value ?? "");
    else if (key === "hidden" && el instanceof HTMLElement) el.hidden = !!value;
    else if (key.startsWith("aria-") && value !== null && value !== void 0) el.setAttribute(key, String(value));
    else if (value === null || value === void 0 || value === false) el.removeAttribute(key);
    else el.setAttribute(key, value === true ? "" : String(value));
  }
  function nodesOf(child, out = []) {
    if (child === null || child === void 0 || child === false || child === true) return out;
    if (Array.isArray(child)) for (const c of child) nodesOf(c, out);
    else if (live(child)) {
      const start2 = document.createComment(""), end = document.createComment("");
      let first = [], initial = true;
      bind(start2, () => {
        const nodes = nodesOf(read(child));
        if (initial) {
          initial = false;
          first = nodes;
          return;
        }
        const parent = end.parentNode;
        if (!parent) return;
        while (start2.nextSibling && start2.nextSibling !== end) start2.nextSibling.remove();
        for (const n of nodes) parent.insertBefore(n, end);
      });
      out.push(start2, ...first, end);
    } else out.push(child instanceof Node ? child : document.createTextNode(String(child)));
    return out;
  }
  function append(parent, child) {
    for (const n of nodesOf(child)) parent.appendChild(n);
  }
  function jsx(type, props) {
    if (typeof type === "function") return type(props);
    const el = DRAWN.has(type) ? document.createElementNS(SVG, type) : document.createElement(type);
    for (const key in props) {
      const value = props[key];
      if (key === "children") continue;
      if (key === "ref") value(el);
      else if (key[0] === "o" && key[1] === "n" && typeof value === "function") el.addEventListener(key.slice(2).toLowerCase(), value);
      else if (live(value)) bind(el, () => setAttribute(el, key, read(value)));
      else setAttribute(el, key, value);
    }
    if (props.html === void 0) append(el, props.children);
    return el;
  }
  var jsxs = jsx;
  function Fragment({ children }) {
    const fragment = document.createDocumentFragment();
    append(fragment, children);
    return fragment;
  }
  function raw(html) {
    const t = document.createElement("template");
    t.innerHTML = html;
    return t.content;
  }
  function mount(host, node) {
    host.replaceChildren(node);
  }

  // src/ui/icons.tsx
  var ICONS = {
    shaft: '<path d="M2.8 2.6 11 5v6l-8.2 2.4zM5.6 3.500v9M8.3 4.3v7.4M11 8h3.7M14.7 6.3v3.4"/>',
    anchor: '<circle cx="8" cy="3.4" r="1.8"/><path d="M8 5.2v9M5.4 7.8h5.2M2 9.6c.3 2.8 2.7 4.6 6 4.6s5.7-1.8 6-4.6"/>',
    scan: '<path d="M1.8 5V3.3A1.5 1.5 0 0 1 3.3 1.8H5M11 1.8h1.7a1.5 1.5 0 0 1 1.5 1.5V5M14.2 11v1.7a1.5 1.5 0 0 1-1.5 1.5H11M5 14.2H3.3a1.5 1.5 0 0 1-1.5-1.5V11"/><path d="M4.8 6.4h6.4M4.8 9.6h3.6"/>',
    folder: '<path d="M1.8 4.2a1.5 1.5 0 0 1 1.5-1.5h2.5a1.5 1.5 0 0 1 1.1.5l.9 1h4.9a1.5 1.5 0 0 1 1.5 1.5v6.1a1.5 1.5 0 0 1-1.5 1.5H3.3a1.5 1.5 0 0 1-1.5-1.5z"/>',
    unfolded: '<path d="M1.8 11.8V4.2a1.5 1.5 0 0 1 1.5-1.5h2.5a1.5 1.5 0 0 1 1.1.5l.9 1h3.9a1.5 1.5 0 0 1 1.5 1.5V7"/><path d="M4.6 7h9.2a1 1 0 0 1 1 1.3l-1.1 3.9a1.5 1.5 0 0 1-1.4 1.1H2.8a1 1 0 0 1-1-1.3l1.4-4A1.5 1.5 0 0 1 4.6 7z"/>',
    tree: '<path d="M8 5.2V8M3.8 10.6V8h8.4v2.6"/><circle cx="8" cy="3.4" r="1.9"/><circle cx="3.8" cy="12.5" r="1.9"/><circle cx="12.2" cy="12.5" r="1.9"/>',
    flame: '<path d="M8.3 1.5c.4 2.6 4.5 4.1 4.5 7.9a4.8 4.8 0 0 1-9.6 0c0-1.8.9-3.2 2-4.1.2 1 .7 1.7 1.4 2 0-2.3.4-4.3 1.7-5.8zM8 14.2a2.2 2.2 0 0 1-2.2-2.2c0-1.2 1.3-1.9 2-3 1.2.9 2.4 1.8 2.4 3A2.2 2.2 0 0 1 8 14.2z"/>',
    plug: '<path d="M8 1.3v2.5M6.1 3.8h3.8l.7 3.8H5.4zM4 7.6h8v2.7H4zM8 10.3v2.2M10.8 10.3v4.2H7.6"/>',
    train: '<path d="M4.9 1.7h6.2a1.6 1.6 0 0 1 1.6 1.3l1.2 5.7a2 2 0 0 1-2 2.4H4.1a2 2 0 0 1-2-2.4L3.3 3a1.6 1.6 0 0 1 1.6-1.3z"/><path d="M2.9 6.5h10.2M2.5 14.3h11"/><path class="dot" d="M5 8.8h.01M11 8.8h.01"/>',
    fan: '<circle cx="8" cy="8" r="6.5"/><g class="spin"><path transform="rotate(0 8 8)" d="M8 6.6C6.9 5.3 7.2 3.5 8.9 2.6"/><path transform="rotate(60 8 8)" d="M8 6.6C6.9 5.3 7.2 3.5 8.9 2.6"/><path transform="rotate(120 8 8)" d="M8 6.6C6.9 5.3 7.2 3.5 8.9 2.6"/><path transform="rotate(180 8 8)" d="M8 6.6C6.9 5.3 7.2 3.5 8.9 2.6"/><path transform="rotate(240 8 8)" d="M8 6.6C6.9 5.3 7.2 3.5 8.9 2.6"/><path transform="rotate(3 8 8)" d="M8 6.6C6.9 5.3 7.2 3.5 8.9 2.6"/></g><circle class="solid" cx="8" cy="8" r="1.3"/>',
    cube: '<path d="M8 1.5 13.8 4.7v6.6L8 14.5l-5.8-3.2V4.7z"/><path d="M2.4 4.8 8 8l5.6-3.2M8 8v6.3"/>',
    slots: '<rect class="solid" x="2" y="2" width="5" height="5" rx="1.3"/><rect x="9" y="2" width="5" height="5" rx="1.3"/><rect x="2" y="9" width="5" height="5" rx="1.3"/><rect x="9" y="9" width="5" height="5" rx="1.3"/>',
    nut: '<path d="M4.9 2.5h6.2L14.3 8l-3.2 5.5H4.9L1.7 8z"/><circle cx="8" cy="8" r="2.3"/>',
    heap: '<rect x="1.8" y="8.8" width="5.7" height="5.2" rx="1.2"/><rect x="8.5" y="8.8" width="5.7" height="5.2" rx="1.2"/><rect x="5.2" y="2.4" width="5.7" height="5.2" rx="1.2"/>',
    back: '<path d="M5.8 2.8 2.5 6.1l3.3 3.3M2.8 6.1h6.9a3.7 3.7 0 0 1 0 7.4H5.5"/>',
    flask: '<path d="M6.3 1.8v4.4l-3.7 6a1.4 1.4 0 0 0 1.2 2.1h8.4a1.4 1.4 0 0 0 1.2-2.1l-3.7-6V1.8"/><path d="M5 1.8h6M4.3 10h7.4"/>',
    star: '<path d="M10 2.5v6.5M7.2 4.1l5.6 3.3M12.8 4.1 7.2 7.4"/><circle cx="3.8" cy="12.3" r="1.3"/>',
    tq: '<path d="M8 1.3 13.8 4.6v6.8L8 14.7 2.2 11.4V4.6z"/><path d="M5.8 6h4.4M8 6v4.6"/>',
    md: '<path d="M1.8 11.5v-7L4.5 8l2.7-3.5v7M11.8 4.5v6.3M9.5 8.7l2.3 2.5 2.3-2.5"/>',
    json: '<path d="M6 2.5c-2 0-2 1.2-2 2.7S3.5 8 2 8c1.5 0 2 1.2 2 2.8s0 2.7 2 2.7M10 2.5c2 0 2 1.2 2 2.7S12.5 8 14 8c-1.5 0-2 1.2-2 2.8s0 2.7-2 2.7"/>',
    sh: '<path d="M2.5 4 6.5 8l-4 4M8.5 12.5h5"/>',
    wasm: '<path d="M2 2h3.9a2.1 2.1 0 0 0 4.2 0H14v12H2z"/><path d="M4.2 8l.9 3.6L6.2 8.5l1.1 3.1.9-3.6M9.8 11.6 11 8l1.2 3.6"/>',
    play: '<circle cx="8" cy="8" r="6.3"/><path class="solid" d="M6.7 5.3v5.4L11 8z"/>',
    gear: '<circle cx="8" cy="8" r="4.3"/><circle cx="8" cy="8" r="1.5"/><path d="M8 1.5v2.2M8 12.3v2.2M1.5 8h2.2M12.3 8h2.2M3.4 3.4 5 5M11 11l1.6 1.6M12.6 3.4 11 5M5 11l-1.6 1.6"/>',
    code: '<path d="M4.6 4.2 1.7 8l2.9 3.8M11.4 4.2 14.3 8l-2.9 3.8"/><path d="M9.2 3 6.8 13"/>',
    split: '<path d="M5 8h1.5l4-4M6.5 8l4 4"/><circle cx="3.2" cy="8" r="1.7"/><circle cx="12" cy="3.5" r="1.7"/><circle cx="12" cy="12.5" r="1.7"/>',
    chain: '<path d="M7 4.7l1.5-1.5a3 3 0 0 1 4.3 4.3L11.3 9"/><path d="M9 11.3l-1.5 1.5a3 3 0 0 1-4.3-4.3L4.7 7"/><path d="M6.3 9.7l3.4-3.4"/>',
    quote: '<path d="M6.3 3.7C3.8 4.7 2.3 6.5 2.3 9.3v2.9h4V8.6H2.4M13.7 3.7c-2.5 1-4 2.8-4 5.6v2.9h4V8.6H9.8"/>',
    hash: '<path d="M6.3 2 4.7 14M11.3 2 9.7 14"/><path d="M2.5 5.7h11.5M2 10.3h11.5"/>',
    date: '<rect x="1.9" y="3" width="12.2" height="11.2" rx="1.8"/><path d="M1.9 6.7h12.2M5 1.5v3M11 1.5v3"/>',
    photo: '<path d="M5.4 2.7h5.2l1 1.7h1.2a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H3.2a1.5 1.5 0 0 1-1.5-1.5v-6a1.5 1.5 0 0 1 1.5-1.5h1.2z"/><circle cx="8" cy="8.7" r="2.5"/>',
    shield: '<path d="M8 1.5 13.5 3.6v3.9c0 3.4-2.2 5.8-5.5 7-3.3-1.2-5.5-3.6-5.5-7V3.6z"/><path d="M5.6 7.9l1.7 1.7 3.1-3.3"/>',
    bug: '<path d="M5 6.3h6v4a3 3 0 0 1-6 0zM5.7 6.3V5.2a2.3 2.3 0 0 1 4.6 0v1.1M5 7.7 2.3 6.2M11 7.7l2.7-1.5M5 10H2M11 10h3M5.6 12.2l-2.3 1.7M10.4 12.2l2.3 1.7"/>',
    lens: '<circle cx="7" cy="7" r="4.7"/><path d="M10.5 10.5l3.7 3.7"/>',
    pulse: '<path d="M1.2 8.5h2.6L6 3l3.5 10 2-4.5h3.3"/>',
    chart: '<path d="M3 13.5V8.5M8 13.5v-11M13 13.5v-7"/>',
    flag: '<path d="M3.3 14.5v-12h9.4l-2 3.2 2 3.2H3.3"/>',
    zone: '<path d="M2.3 5V2.3H5M11 2.3h2.7V5M13.7 11v2.7H11M5 13.7H2.3V11M5.8 5.8h4.4v4.4H5.8z"/>',
    door: '<path d="M8 2h4.5a1.3 1.3 0 0 1 1.3 1.3v9.4a1.3 1.3 0 0 1-1.3 1.3H8M2 8h7.5M6.5 5l3 3-3 3"/>',
    bytes: '<path d="M2 3.5h3.5M9 3.5h5M2 8h7M12.5 8H14M2 12.5h2M7.5 12.5H14"/>',
    up: '<path d="M13 13H8.5a3 3 0 0 1-3-3V3.3M2.3 6.5l3.2-3.2 3.2 3.2"/>',
    pair: '<path d="M10.3 1.5H7a1.3 1.3 0 0 0-1.3 1.3v7a1.3 1.3 0 0 0 1.3 1.3h5.4a1.3 1.3 0 0 0 1.3-1.3V4.9zM10.3 1.5v3.4h3.4M5.7 4.8H3.9a1.3 1.3 0 0 0-1.3 1.3v7.1a1.3 1.3 0 0 0 1.3 1.3h5.4a1.3 1.3 0 0 0 1.3-1.3v-2.1"/>',
    cols: '<path d="M2 3.5h4.5M9.5 3.5H14M2 8h4.5M9.5 8H14M2 12.5h4.5M9.5 12.5H14"/>',
    files: '<path d="M2 3h5M9.5 8H14M9.5 13H14"/><path d="M4 5.5V13h3M4 8h3"/>',
    page: '<path d="M9.2 1.8H4.6a1.3 1.3 0 0 0-1.3 1.3v9.8a1.3 1.3 0 0 0 1.3 1.3h6.8a1.3 1.3 0 0 0 1.3-1.3V5.3zM9.2 1.8v3.5h3.5"/>',
    rows: '<path d="M2.5 4h11M2.5 8h11M2.5 12h11"/>',
    text: '<path d="M2.5 4h11M2.5 8h7M2.5 12h9"/>'
  };
  var V8_FOLDER_ICONS = {
    "src/parsing": "scan",
    "src/ast": "tree",
    "src/interpreter": "flame",
    "src/baseline": "plug",
    "src/maglev": "train",
    "src/compiler": "fan",
    "src/compiler/turboshaft": "shaft",
    "src/objects": "cube",
    "src/ic": "slots",
    "src/builtins": "nut",
    "src/heap": "heap",
    "src/deoptimizer": "back",
    "src/torque": "tq",
    "src/wasm": "wasm",
    "src/regexp": "star",
    test: "flask",
    testing: "flask",
    "src/execution": "play",
    "src/runtime": "gear",
    "src/codegen": "code",
    "src/compiler-dispatcher": "split",
    "src/tasks": "split",
    "src/handles": "chain",
    "src/strings": "quote",
    "src/numbers": "hash",
    "src/bigint": "hash",
    "src/date": "date",
    "src/json": "json",
    "src/snapshot": "photo",
    "src/sandbox": "shield",
    "src/trap-handler": "shield",
    "src/debug": "bug",
    "src/inspector": "lens",
    "src/tracing": "pulse",
    "src/diagnostics": "pulse",
    "src/profiler": "chart",
    "src/libsampler": "chart",
    "src/logging": "text",
    "src/flags": "flag",
    "src/zone": "zone",
    "src/api": "door",
    include: "door",
    "src/d8": "sh",
    "src/roots": "anchor",
    "src/init": "play",
    tools: "gear",
    docs: "md"
  };
  var FOLDER_ICONS = { ...underKeys("v8", V8_FOLDER_ICONS), ...underKeys("linux", LINUX_FOLDER_ICONS), v8: "flame", linux: "gear" };
  var FILE_ICONS = { md: "md", json: "json", yaml: "json", yml: "json", sh: "sh", gn: "gear", gni: "gear", bazel: "gear", wasm: "wasm" };
  var icon = (name) => `<svg class="icon i-${name}" viewBox="0 0 16 16">${ICONS[name]}</svg>`;
  var fileIcon = (path) => icon(FILE_ICONS[/\.(\w+)$/.exec(path)?.[1].toLowerCase() ?? ""] || "page");
  var Icon = ({ name }) => raw(icon(name));
  var FileIcon = ({ path }) => raw(fileIcon(path));
  var placeIcon = (path) => {
    for (let p = path; p; p = p.slice(0, Math.max(0, p.lastIndexOf("/")))) if (FOLDER_ICONS[p]) return icon(FOLDER_ICONS[p]);
    return icon("folder");
  };

  // src/ui/format.ts
  var FOREIGN = /^(arm|arm64|ia32|riscv|loong64|mips64|ppc|s390|powerpc|loongarch|mips|sparc|alpha|arc|csky|hexagon|m68k|microblaze|nios2|openrisc|parisc|sh|um|xtensa)$/;
  var symbolURL = (name, at2) => `/symbol/${encodeURIComponent(name)}${at2 ? `?${query(at2)}` : ""}`;
  var count = (n, one, many) => `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;
  var crumbs = (path) => {
    const parts = path.split("/").filter(Boolean);
    return parts.slice(0, -1).map((p, i) => `<a href="/${escapeHTML(parts.slice(0, i + 1).join("/"))}/">${escapeHTML(p)}</a>`).join("<s>/</s>");
  };

  // src/ui/lineage.tsx
  function treeOf(derived) {
    const roots2 = [], path = [];
    for (const { depth: depth2, class: def } of derived) {
      const node = { def, kids: [] };
      path.length = depth2 - 1;
      (path[depth2 - 2]?.kids ?? roots2).push(node);
      path[depth2 - 1] = node;
    }
    return sorted(roots2);
  }
  var size = (n) => n.kids.reduce((s, k) => s + 1 + size(k), 0);
  function sorted(nodes) {
    const sizes = new Map(nodes.map((n) => [n, size(n)]));
    for (const n of nodes) sorted(n.kids);
    return nodes.sort((a, b) => sizes.get(b) - sizes.get(a) || a.def.name.localeCompare(b.def.name));
  }
  var ClassLink = ({ def }) => /* @__PURE__ */ jsx("a", { href: urlOf(def.path, def.line), title: def.path, children: def.name });
  function Branch({ node }) {
    if (!node.kids.length)
      return /* @__PURE__ */ jsx("li", { class: "leaf", children: /* @__PURE__ */ jsx(ClassLink, { def: node.def }) });
    return /* @__PURE__ */ jsx("li", { children: /* @__PURE__ */ jsxs("details", { children: [
      /* @__PURE__ */ jsxs("summary", { children: [
        /* @__PURE__ */ jsx(ClassLink, { def: node.def }),
        /* @__PURE__ */ jsx("span", { children: size(node) })
      ] }),
      /* @__PURE__ */ jsx("ul", { children: node.kids.map((k) => /* @__PURE__ */ jsx(Branch, { node: k })) })
    ] }) });
  }
  function LineageView({ lineage }) {
    const roots2 = treeOf(lineage.derived), chain = [...lineage.bases].reverse();
    return /* @__PURE__ */ jsxs("div", { class: "lineage", children: [
      /* @__PURE__ */ jsx("h3", { children: "Herda de" }),
      chain.length ? /* @__PURE__ */ jsxs("p", { class: "lineage-chain", children: [
        chain.map((d) => /* @__PURE__ */ jsxs(Fragment, { children: [
          /* @__PURE__ */ jsx(ClassLink, { def: d }),
          /* @__PURE__ */ jsx("i", { children: "›" })
        ] })),
        /* @__PURE__ */ jsx("strong", { children: lineage.class.name })
      ] }) : /* @__PURE__ */ jsxs("p", { class: "lineage-none", children: [
        "Nenhuma classe acima de ",
        lineage.class.name,
        "."
      ] }),
      /* @__PURE__ */ jsxs("h3", { children: [
        "Herdada por",
        /* @__PURE__ */ jsx("span", { children: lineage.derived.length + lineage.more || "" })
      ] }),
      roots2.length ? /* @__PURE__ */ jsx("ul", { class: "lineage-tree", children: roots2.map((n) => /* @__PURE__ */ jsx(Branch, { node: n })) }) : /* @__PURE__ */ jsxs("p", { class: "lineage-none", children: [
        "Nenhuma classe herda de ",
        lineage.class.name,
        "."
      ] }),
      lineage.more > 0 && /* @__PURE__ */ jsxs("p", { class: "lineage-none", children: [
        "Mais ",
        count(lineage.more, "classe", "classes"),
        " não mostradas."
      ] })
    ] });
  }

  // src/data/cpp.ts
  var CPP = "https://en.cppreference.com/w/cpp/";
  var lesson = (title2, ref, text) => ({ title: title2, text, ref: CPP + ref });
  var CONDITIONAL = lesson(
    "#if, #ifdef, #ifndef, #else, #endif",
    "preprocessor/conditional",
    "Compila ou descarta um trecho conforme uma condição que o pré-processador avalia antes do compilador. #ifdef X e #ifndef X só testam se a macro X existe. O V8 usa isso para separar código por arquitetura, como em #if V8_TARGET_ARCH_X64, e nas guardas de header (#ifndef V8_OBJECTS_MAP_H_), que evitam incluir o mesmo arquivo duas vezes."
  );
  var ACCESS = lesson(
    "public, protected, private",
    "language/access",
    "Dizem quem pode usar os membros declarados abaixo: public, qualquer um; protected, a própria classe e as derivadas; private, só a própria classe (e quem ela declarar friend). Na herança, como em class A : public B, dizem como os membros de B aparecem em A."
  );
  var CLASS = lesson(
    "class e struct",
    "language/class",
    "As duas definem um tipo com dados e métodos. A única diferença é o acesso padrão: em struct tudo começa public, em class começa private, e o mesmo vale para a herança. Por convenção, struct costuma ser usado para agrupar dados simples."
  );
  var ENUM_CLASS = lesson(
    "enum class",
    "language/enum",
    "Enum com escopo: os valores ficam dentro do nome do tipo (Kind::kFoo) e não viram int sozinhos; para converter é preciso static_cast. Também dá para escolher o inteiro por baixo, como em enum class Foo : uint8_t, o que o V8 usa para economizar memória."
  );
  var CASTS = "Os casts com nome deixam claro o tipo de conversão e são fáceis de procurar no código, ao contrário do cast no estilo C, (T)x.";
  var LESSONS = {
    namespace: lesson(
      "namespace",
      "language/namespace",
      "Agrupa nomes para que não colidam com os de outras bibliotecas. Quase todo o V8 fica em v8::internal, por isso um Map daqui não briga com std::map. Um namespace sem nome (namespace {) deixa o que está dentro visível só neste arquivo .cc."
    ),
    template: lesson(
      "template",
      "language/templates",
      "Escreve o código uma vez para vários tipos; o compilador gera uma versão para cada tipo usado, o que se chama instanciação. É assim que Handle<Map> e Handle<String> saem de uma classe só. template<> antes de uma definição é uma especialização: a versão escrita à mão para um tipo específico."
    ),
    typename: lesson(
      "typename",
      "keyword/typename",
      "Dentro de um template, avisa que um nome que depende do parâmetro é um tipo, como em typename T::value_type; sem isso o compilador assume que é um valor. Em template<typename T> é só outra forma de escrever template<class T>."
    ),
    constexpr: lesson(
      "constexpr",
      "language/constexpr",
      "Diz que a variável ou a função pode ser calculada em tempo de compilação. Constantes do V8 como kSystemPointerSize são constexpr, então viram números fixos no binário e podem ser usadas em tamanhos de array e em static_assert. Uma função constexpr também pode rodar normalmente, em tempo de execução."
    ),
    consteval: lesson(
      "consteval",
      "language/consteval",
      "Como constexpr, mas obriga a função a ser avaliada em tempo de compilação. Chamá-la com um valor que só se conhece em execução é erro de compilação."
    ),
    constinit: lesson(
      "constinit",
      "language/constinit",
      "Garante que uma variável estática é inicializada em tempo de compilação, sem depender da ordem em que os arquivos são inicializados. Ao contrário de constexpr, a variável pode mudar depois."
    ),
    virtual: lesson(
      "virtual",
      "language/virtual",
      "Faz a chamada do método ser decidida em tempo de execução, pelo tipo real do objeto, através de uma tabela de funções (vtable). Com = 0 no fim, a função é pura e a classe vira abstrata, servindo só de base. Os objetos do heap do JavaScript no V8 não usam virtual: são layouts de memória, e o tipo deles vem do Map."
    ),
    override: lesson(
      "override",
      "language/override",
      "Marca um método que substitui um virtual da classe base. Se a assinatura não bater com nenhum virtual da base, o compilador dá erro, em vez de criar sem querer um método novo que nunca é chamado."
    ),
    final: lesson(
      "final",
      "language/final",
      "Numa classe, impede que alguém herde dela; num método virtual, impede que as classes derivadas o substituam. Também ajuda o compilador a trocar a chamada virtual por uma chamada direta."
    ),
    explicit: lesson(
      "explicit",
      "language/explicit",
      "Impede que um construtor ou operador de conversão seja usado em conversões implícitas. Se Foo(int) é explicit, Foo f = 3; não compila; é preciso escrever Foo f(3). Evita conversões que acontecem sem ninguém perceber."
    ),
    inline: lesson(
      "inline",
      "language/inline",
      "Hoje significa principalmente que a definição pode aparecer em vários arquivos .cc sem dar erro de definição duplicada; por isso funções definidas em headers são inline. Se a função é expandida no lugar da chamada é o compilador que decide. No V8, os arquivos -inl.h reúnem essas definições."
    ),
    static: lesson(
      "static",
      "keyword/static",
      "O sentido depende do lugar. Num membro de classe: pertence à classe, não a cada objeto. Numa variável dentro de função: é criada uma vez e dura o programa inteiro. Numa função ou variável fora de classe: só é visível neste arquivo."
    ),
    const: lesson(
      "const",
      "language/cv",
      "Promete não modificar. Numa variável, o valor não muda. Depois dos parâmetros de um método, como em int size() const, o método não altera o objeto. Num parâmetro const T&, o valor chega por referência, sem cópia e sem poder ser alterado."
    ),
    mutable: lesson(
      "mutable",
      "language/cv",
      "Deixa um campo ser alterado mesmo dentro de um método const. Serve para coisas que não mudam o valor lógico do objeto, como um cache ou um mutex. Numa lambda, [x]() mutable permite alterar a cópia capturada de x."
    ),
    auto: lesson(
      "auto",
      "language/auto",
      "O compilador deduz o tipo pela expressão à direita, como em auto it = map.find(key). O tipo continua fixo em tempo de compilação; só não precisa ser escrito. Como tipo de retorno, deixa a função deduzir o que devolve."
    ),
    decltype: lesson(
      "decltype",
      "language/decltype",
      "Dá o tipo de uma expressão sem avaliá-la. decltype(x) é o tipo com que x foi declarado; é útil em templates para repetir um tipo difícil de escrever."
    ),
    using: lesson(
      "using",
      "keyword/using",
      "Tem alguns usos. using Alias = Tipo; cria um apelido de tipo, como typedef, só que mais legível. using std::swap; traz um nome para o escopo atual, e using namespace X; traz todos os nomes de X. Dentro de uma classe, using Base::Base; herda os construtores da base."
    ),
    typedef: lesson("typedef", "language/typedef", "Cria um apelido para um tipo, como em typedef int Foo;. É a forma antiga de using Foo = int;."),
    friend: lesson("friend", "language/friend", "Dá a outra classe ou função acesso aos membros private e protected desta classe. A amizade não é herdada e não vale nos dois sentidos."),
    operator: lesson(
      "operator",
      "language/operators",
      "Define o que um operador faz com o seu tipo, como operator== ou operator[]. Também aparece em conversões: operator bool() deixa o objeto ser usado direto num if."
    ),
    nullptr: lesson(
      "nullptr",
      "language/nullptr",
      "O ponteiro nulo, com um tipo próprio (std::nullptr_t). Substitui NULL e 0, que são inteiros e podem fazer o compilador escolher a sobrecarga errada de uma função."
    ),
    noexcept: lesson(
      "noexcept",
      "language/noexcept_spec",
      "Promete que a função não lança exceção; se lançar, o programa termina. O V8 é compilado sem exceções de C++, então ali o noexcept serve mais para documentar e para que contêineres como std::vector movam os elementos em vez de copiá-los."
    ),
    enum: lesson(
      "enum",
      "language/enum",
      "Um tipo com uma lista de valores com nome. No enum simples, sem class, os valores ficam visíveis no escopo de fora e viram int sozinhos; enum class evita as duas coisas."
    ),
    "enum class": ENUM_CLASS,
    class: CLASS,
    struct: CLASS,
    public: ACCESS,
    protected: ACCESS,
    private: ACCESS,
    this: lesson("this", "language/this", "Ponteiro para o objeto em que o método foi chamado. this->x é o mesmo que x, a não ser que um parâmetro ou variável local tenha o mesmo nome."),
    new: lesson(
      "new",
      "language/new",
      "Aloca memória e chama o construtor; o que é criado com new precisa de um delete depois. Objetos do JavaScript não são criados assim no V8: eles vivem no heap do próprio V8 e são criados pela Factory, como em factory->NewJSObject(...)."
    ),
    delete: lesson(
      "delete",
      "language/delete",
      "Destrói um objeto criado com new e libera a memória. Depois de uma declaração, como em Foo(const Foo&) = delete;, proíbe aquela função; é o jeito comum de impedir cópias."
    ),
    default: lesson(
      "default",
      "keyword/default",
      "Num switch, é o caso que roda quando nenhum outro bate. Depois de uma declaração, como em Foo() = default;, pede a versão que o compilador gera sozinho."
    ),
    sizeof: lesson("sizeof", "language/sizeof", "Tamanho em bytes de um tipo ou de um objeto, calculado em tempo de compilação."),
    static_assert: lesson(
      "static_assert",
      "language/static_assert",
      "Checagem em tempo de compilação: se a condição for falsa, o build falha com a mensagem dada. O V8 usa para garantir tamanhos e alinhamentos dos seus layouts de memória."
    ),
    static_cast: lesson(
      "static_cast",
      "language/static_cast",
      `Conversão checada em tempo de compilação entre tipos relacionados: números, enum para inteiro, ponteiro da base para a derivada (este último sem verificação em execução). ${CASTS}`
    ),
    reinterpret_cast: lesson(
      "reinterpret_cast",
      "language/reinterpret_cast",
      `Trata os mesmos bits como outro tipo, por exemplo um endereço inteiro como ponteiro. Não converte nada: quem escreve garante que faz sentido. ${CASTS}`
    ),
    const_cast: lesson("const_cast", "language/const_cast", `Tira ou põe const num ponteiro ou referência. Modificar algo que foi criado como const continua sendo comportamento indefinido. ${CASTS}`),
    dynamic_cast: lesson(
      "dynamic_cast",
      "language/dynamic_cast",
      "Converte entre classes com métodos virtuais checando o tipo em execução; com ponteiro, devolve nullptr se o objeto não for daquele tipo. O V8 é compilado sem essa informação de tipo (RTTI), então usa as próprias checagens, como IsMap(x) e Cast<Map>(x)."
    ),
    union: lesson("union", "language/union", "Vários campos que dividem a mesma memória; só um deles vale por vez, e o tamanho é o do maior."),
    volatile: lesson(
      "volatile",
      "language/cv",
      "Diz que a variável pode mudar por fora do programa, como um registrador de hardware, então o compilador não pode eliminar leituras e escritas. Não serve para sincronizar threads; para isso existe std::atomic."
    ),
    thread_local: lesson("thread_local", "language/storage_duration", "Cada thread tem a sua própria cópia da variável."),
    extern: lesson(
      "extern",
      "language/storage_duration",
      'Declara algo que está definido em outro arquivo. extern "C" desliga a decoração de nomes do C++, para que a função possa ser chamada a partir de C ou de assembly.'
    ),
    concept: lesson(
      "concept",
      "language/constraints",
      "Dá nome a um requisito para parâmetros de template, como std::integral (C++20). Se o tipo não cumprir, o erro aparece no ponto da chamada, e não no meio do template."
    ),
    requires: lesson(
      "requires",
      "language/constraints",
      "Lista as condições que os parâmetros de um template precisam cumprir (C++20). Se não cumprirem, aquela versão nem é considerada, e o erro fica mais claro."
    ),
    alignas: lesson("alignas", "language/alignas", "Pede que uma variável ou tipo fique em um endereço múltiplo de um certo número de bytes."),
    alignof: lesson("alignof", "language/alignof", "Diz o alinhamento em bytes que um tipo exige."),
    throw: lesson(
      "throw",
      "language/throw",
      "Lança uma exceção de C++. O V8 é compilado sem exceções de C++, então quase não aparece; as exceções do JavaScript são outra coisa, tratadas pelo próprio V8, como em isolate->Throw(...)."
    ),
    try: lesson("try", "language/try", "Começa um bloco cujas exceções de C++ podem ser tratadas por um catch. O V8 é compilado sem exceções de C++; os erros do JavaScript passam por outro mecanismo."),
    catch: lesson("catch", "language/try", "Trata uma exceção de C++ lançada dentro do try. O V8 é compilado sem exceções de C++; os erros do JavaScript passam por outro mecanismo."),
    "#include": lesson(
      "#include",
      "preprocessor/include",
      'Cola aqui o conteúdo de outro arquivo antes de compilar. Com aspas, o compilador procura primeiro perto do arquivo atual e depois nos diretórios configurados; com <>, só nos diretórios do sistema e da biblioteca padrão. No V8 os caminhos partem da raiz do projeto, como "src/objects/map.h".'
    ),
    "#define": lesson(
      "#define",
      "preprocessor/replace",
      "Cria uma macro: o pré-processador troca o texto antes de o compilador ver o código, sem tipos e sem escopo. O V8 usa muito para gerar listas, as chamadas macros X, como BYTECODE_LIST, e para checagens como DCHECK."
    ),
    "#undef": lesson("#undef", "preprocessor/replace", "Remove uma macro criada antes com #define. É comum depois de uma macro X: define, usa a lista e desfaz."),
    "#pragma": lesson("#pragma", "preprocessor/impl", "Instrução específica do compilador; o que ele não reconhece é ignorado. #pragma once impede que o mesmo header seja incluído duas vezes."),
    "#if": CONDITIONAL,
    "#ifdef": CONDITIONAL,
    "#ifndef": CONDITIONAL,
    "#elif": CONDITIONAL,
    "#else": CONDITIONAL,
    "#endif": CONDITIONAL,
    "std::move": lesson(
      "std::move",
      "utility/move",
      "Não move nada sozinho: só converte o valor para uma referência rvalue (T&&), sinalizando que ele pode ser esvaziado. Quem move de fato é o construtor ou a atribuição de movimento do tipo. Depois de std::move(x), x continua válido, mas com um valor que não se deve usar."
    ),
    "std::forward": lesson(
      "std::forward",
      "utility/forward",
      "Repassa um argumento para outra função mantendo o que ele era: se chegou como temporário, continua temporário. Usado junto com T&& em templates."
    ),
    "&&": lesson(
      "&&",
      "language/reference",
      "Depende do lugar. Num tipo, como em Foo(Foo&& other), é uma referência rvalue: aceita temporários e permite mover. Num template com T deduzido, T&& aceita qualquer coisa e é chamado de referência de encaminhamento. Numa expressão, a && b é o E lógico, que só avalia b se a for verdadeiro."
    ),
    "::": lesson(
      "::",
      "language/qualified_lookup",
      "Operador de escopo: Classe::membro ou namespace::nome. Na definição Map::Foo() { ... }, diz que Foo pertence à classe Map. Começando com ::, como em ::foo, procura o nome no escopo global."
    ),
    "->": lesson(
      "->",
      "language/operator_member_access",
      "Acessa um membro através de um ponteiro: p->x é o mesmo que (*p).x. Tipos do V8 como Handle definem operator-> para se comportarem como ponteiros. Depois dos parâmetros, como em auto f() -> int, indica o tipo de retorno."
    ),
    lambda: lesson(
      "lambda",
      "language/lambda",
      "Uma função sem nome escrita no lugar. Os colchetes dizem o que ela pega de fora: [&] tudo por referência, [=] tudo por cópia, [this] o objeto atual, [x, &y] só x por cópia e y por referência. Cuidado ao guardar uma lambda com [&] para depois: as referências podem apontar para variáveis que já deixaram de existir."
    )
  };
  var outside = (title2, ref, text) => ({ title: title2, text, ref });
  var BUILTIN = outside(
    "__builtin_*",
    "https://gcc.gnu.org/onlinedocs/gcc/Other-Builtins.html",
    "Funções embutidas no GCC e no Clang: o compilador as conhece e gera o código direto, sem chamar nada. __builtin_expect avisa qual resultado de uma condição é o mais provável, e é isso que está por trás do V8_LIKELY e do V8_UNLIKELY do V8. Outras comuns: __builtin_popcount, __builtin_unreachable e __builtin_offsetof."
  );
  var HAS = outside(
    "__has_builtin, __has_attribute, __has_feature, __has_include",
    "https://clang.llvm.org/docs/LanguageExtensions.html#feature-checking-macros",
    'Perguntas que o código faz ao compilador dentro de um #if: este builtin, atributo, recurso ou header existe? Assim o mesmo código compila em compiladores diferentes. O v8config.h usa __has_attribute(always_inline) e __has_include("v8-gn.h"). __has_include é padrão desde o C++17; os outros são extensões do Clang que o GCC também aceita.'
  );
  var WHERE = lesson(
    "__FILE__, __LINE__, __func__",
    "preprocessor/replace",
    "__FILE__ e __LINE__ são macros que viram o nome do arquivo e o número da linha onde aparecem; __func__ é o nome da função atual. Servem para mensagens de erro que dizem onde algo aconteceu: o V8_LOG_ARGS do logging.h passa __FILE__ e __LINE__ para as mensagens de CHECK."
  );
  var WHICH = outside(
    "__clang__, __GNUC__, _MSC_VER",
    "https://gcc.gnu.org/onlinedocs/cpp/Common-Predefined-Macros.html",
    "Macros que cada compilador define sozinho para se identificar: __clang__ no Clang, __GNUC__ no GCC (e também no Clang, que imita o GCC) e _MSC_VER no compilador da Microsoft. O v8config.h testa defined(__clang__) para decidir quais recursos usar."
  );
  var COMPILER = {
    __attribute__: outside(
      "__attribute__",
      "https://gcc.gnu.org/onlinedocs/gcc/Attribute-Syntax.html",
      "Extensão do GCC e do Clang para dar instruções extras ao compilador sobre uma função, variável ou tipo, como unused (não avisar se não for usado), always_inline (sempre expandir no lugar da chamada) ou visibility (o que fica visível fora da biblioteca). O V8_ALLOW_UNUSED do V8 é __attribute__((unused)). No C++ padrão, a forma equivalente é [[...]]."
    ),
    __declspec: outside(
      "__declspec",
      "https://learn.microsoft.com/cpp/cpp/declspec",
      "A versão do compilador da Microsoft para atributos como os do __attribute__. No V8 aparece no V8_EXPORT: __declspec(dllexport) marca o que a DLL do V8 exporta quando é compilada no Windows."
    ),
    __VA_ARGS__: lesson(
      "__VA_ARGS__",
      "preprocessor/replace",
      "Dentro de uma macro declarada com ..., vira todos os argumentos que sobraram, separados por vírgula. É assim que macros como as de log do V8 repassam qualquer número de argumentos: #define V8_LOG_ARGS(...) __FILE__, __LINE__, __VA_ARGS__."
    ),
    __FILE__: WHERE,
    __LINE__: WHERE,
    __func__: WHERE,
    __clang__: WHICH,
    __GNUC__: WHICH,
    _MSC_VER: WHICH,
    _Pragma: lesson(
      "_Pragma",
      "preprocessor/impl",
      'A forma de #pragma que pode ser usada dentro de uma macro, já que uma macro não pode conter uma linha com #. O V8 usa, por exemplo, _Pragma("GCC diagnostic push") em macros do src/base/macros.h para desligar um aviso só num trecho.'
    )
  };
  function lessonFor(word) {
    if (word.startsWith("__builtin_")) return BUILTIN;
    if (word.startsWith("__has_")) return HAS;
    return COMPILER[word];
  }
  var isCompilerName = (word) => lessonFor(word) !== void 0;

  // src/data/torque.ts
  var DOCS = "https://v8.dev/docs/torque";
  var lesson2 = (title2, text, ref = DOCS) => ({ title: title2, text, ref });
  var LABELS = lesson2(
    "labels, goto, otherwise",
    "Saídas alternativas de uma macro. A macro declara labels NotSmi e, lá dentro, goto NotSmi sai por esse caminho. Quem chama diz para onde ir com otherwise, como em Cast<Smi>(x) otherwise Bailout. É assim que o Torque trata o caso que falhou, como um cast que não deu certo, sem exceções e sem custo no caminho rápido."
  );
  var TRY = lesson2(
    "try e label",
    "try { ... } label Falhou { ... } cria um label local: qualquer goto Falhou, ou otherwise Falhou, dentro do try pula para o bloco do label. Não tem nada a ver com exceções do JavaScript; é só um alvo de salto. O label pode receber valores, como label Falhou(motivo: Smi)."
  );
  var BITFIELD = lesson2(
    "bitfield struct",
    "Descreve campos empacotados nos bits de um inteiro: bitfield struct Flags extends uint32 { is_strict: bool: 1 bit; kind: FunctionKind: 5 bit; }. Cada campo vira uma classe BitField do C++ (src/base/bit-field.h) com encode, decode e update, e no Torque é lido como um campo comum."
  );
  var IMPLICIT = lesson2(
    "implicit",
    "Parâmetros implicit, num parêntese antes dos normais, são passados sozinhos: quem chama não os escreve, e o Torque pega do escopo de quem chama uma variável com o mesmo nome. Quase sempre é o context, que assim não precisa aparecer em cada chamada."
  );
  var IF = lesson2(
    "@if e @ifnot",
    "Liga ou desliga uma declaração, um campo ou um trecho conforme uma flag de build, como @if(V8_ENABLE_WEBASSEMBLY). É o #ifdef do Torque: o que está desligado não existe no código gerado daquele build."
  );
  var TORQUE = {
    macro: lesson2(
      "macro",
      "Um trecho de código que é copiado para dentro de quem o chama, como uma função inline do C++. No código gerado vira uma função C++ com sufixo de tipos, como UnsafeCast_Symbol_0, que constrói o grafo do CodeStubAssembler. Não existe sozinha no binário; por isso pode receber e devolver structs, constexpr e labels."
    ),
    builtin: lesson2(
      "builtin",
      "Uma função compilada uma vez para código de máquina, com entrada própria na tabela de builtins do isolate. Ao contrário de uma macro, não é copiada: quem chama faz uma chamada de verdade. Gera um TF_BUILTIN no C++. Os parâmetros e o retorno precisam caber em registradores, ou seja, valores tagged ou inteiros simples.",
      "https://v8.dev/docs/torque-builtins"
    ),
    javascript: lesson2(
      "javascript builtin",
      "Um builtin que segue a convenção de chamada do JavaScript, e por isso pode ser instalado como uma função JS, como Array.prototype.at. Recebe os argumentos JS e, pelo js-implicit, o context, o receiver (o this), o target e o newTarget.",
      "https://v8.dev/docs/torque-builtins"
    ),
    transitioning: lesson2(
      "transitioning",
      "Avisa que a macro ou o builtin pode rodar JavaScript qualquer (getters, proxies, valueOf) ou mudar o map de objetos. O Torque não deixa chamar algo transitioning de dentro de algo que não seja, então quem lê sabe exatamente onde as suposições sobre os objetos podem deixar de valer."
    ),
    implicit: IMPLICIT,
    "js-implicit": lesson2(
      "js-implicit",
      "Os parâmetros que a convenção do JavaScript passa por fora da lista de argumentos: context, receiver (o this), target (a própria função) e newTarget. Um javascript builtin declara só os que usa.",
      "https://v8.dev/docs/torque-builtins"
    ),
    extern: lesson2(
      "extern",
      "Declara algo que existe fora do Torque, em C++: uma macro do CodeStubAssembler, uma função do runtime, um builtin escrito em CSA, uma classe ou um enum. O Torque só confia na assinatura; o clique leva à implementação em C++."
    ),
    runtime: lesson2(
      "runtime",
      "Uma função do runtime em C++, escrita com RUNTIME_FUNCTION(Runtime_Nome) em src/runtime/. Chamar é caro: o código sai do builtin gerado e entra em C++. Por isso costuma aparecer no caminho lento."
    ),
    intrinsic: lesson2("intrinsic", "Uma operação que o próprio compilador do Torque implementa, escrita com %, como %RawDownCast ou %GetClassMapConstant. Não tem corpo em nenhum .tq."),
    labels: LABELS,
    goto: LABELS,
    otherwise: LABELS,
    label: TRY,
    try: TRY,
    typeswitch: lesson2(
      "typeswitch",
      "Um switch pelo tipo do valor em tempo de execução: typeswitch (x) { case (s: Smi): ... case (n: HeapNumber): ... case (Object): ... }. Cada case testa o tipo e já entrega a variável com o tipo mais estreito, sem precisar de cast."
    ),
    case: lesson2("case", "Um ramo do typeswitch: case (s: Smi) roda quando o valor é um Smi e liga s a ele com esse tipo."),
    constexpr: lesson2(
      "constexpr",
      "Um valor conhecido quando o código é gerado, no build do V8, e não quando ele roda. constexpr int31 é um inteiro do C++ que vira constante no código de máquina. if constexpr escolhe o ramo na geração: o outro nem chega ao binário."
    ),
    type: lesson2(
      "type",
      "Declara um tipo do Torque, como type Smi extends StrongTagged generates 'TNode<Smi>' constexpr 'Smi'. extends diz o supertipo, generates diz o tipo C++ usado no código gerado e constexpr o tipo C++ dos valores conhecidos na geração. Um tipo pode ser a união de outros, como Smi | HeapNumber."
    ),
    generates: lesson2("generates", "Liga um tipo do Torque ao tipo C++ que o representa no código gerado, como 'TNode<Smi>'."),
    extends: lesson2("extends", "O supertipo de um tipo ou de uma classe. Um valor do subtipo pode ser usado onde se espera o supertipo; o contrário precisa de Cast."),
    class: lesson2(
      "class",
      "Descreve o layout de um objeto do heap do V8: os campos, os tipos e a ordem. O Torque gera a classe C++ TorqueGeneratedNome, com offsets, getters, setters, verificação e impressão, e a classe C++ escrita à mão herda dela. extern class diz que também existe uma classe C++ com esse nome."
    ),
    shape: lesson2(
      "shape",
      "Um layout de JSObject com campos dentro do próprio objeto, sem ser uma classe nova: não tem instance type nem map próprio. Serve para objetos como o de argumentos, que são JSObjects com um formato conhecido."
    ),
    struct: lesson2(
      "struct",
      "Um grupo de valores que não vive no heap: existe só em variáveis e registradores do código gerado. Serve para devolver vários valores de uma macro, como IteratorRecord. No C++ gerado vira TorqueStructNome."
    ),
    weak: lesson2("weak", "Um campo ou tipo que pode guardar uma referência fraca: o coletor de lixo pode limpar o objeto apontado, e o campo vira cleared."),
    transient: lesson2(
      "transient",
      "Um tipo cuja garantia vale só até rodar algo transitioning. FastJSArray é transient: depois de chamar JavaScript qualquer, o array pode ter deixado de ser rápido, e o Torque não deixa mais usar a variável com esse tipo."
    ),
    deferred: lesson2("deferred", "Marca um bloco como caminho raro. O código gerado o coloca longe do caminho rápido, o que ajuda o cache de instruções."),
    tail: lesson2("tail", "Chamada de cauda: tail Foo(...) termina o builtin atual e passa a vez para Foo, que devolve direto para quem chamou. Não ocupa outro quadro na pilha."),
    let: lesson2("let", "Declara uma variável que pode ser reatribuída. Toda variável tem tipo, escrito ou deduzido do valor."),
    const: lesson2("const", "Numa variável, não pode ser reatribuída. Num campo de classe, o campo não muda depois que o objeto é criado, e o Torque não gera setter para ele."),
    namespace: lesson2("namespace", "Agrupa declarações, como no C++. No código gerado, os nomes ganham o namespace como prefixo."),
    enum: lesson2("enum", "extern enum liga a um enum do C++, como ElementsKind, e deixa usar os valores no Torque. Um enum declarado só no Torque também gera o enum em C++."),
    bitfield: BITFIELD,
    bit: BITFIELD,
    bits: BITFIELD,
    operator: lesson2("operator", "Diz qual macro roda quando se usa um operador: extern operator '+' macro SmiAdd(Smi, Smi): Smi. Também existe operator '.campo' para acesso customizado a um campo."),
    unreachable: lesson2("unreachable", "Diz que o ponto não pode ser alcançado. Se for, o processo cai com um erro fatal."),
    never: lesson2("never", "O tipo de quem nunca volta normalmente: uma macro que sempre sai por goto, lança erro ou cai."),
    dcheck: lesson2("dcheck", "Verifica a condição só em builds de debug; no release some. Para a verificação que vale sempre, use check."),
    check: lesson2("check", "Verifica a condição em todo build e derruba o processo se ela for falsa."),
    static_assert: lesson2("static_assert", "Verifica a condição na geração do código, com valores constexpr. Se falhar, o build do V8 para."),
    debug: lesson2("debug", "Em builds de debug, para o programa como um breakpoint quando chega aqui."),
    "@export": lesson2("@export", "Torna a macro chamável do C++: o código gerado ganha uma função em exported-macros-assembler.h, que o código CSA escrito à mão pode usar."),
    "@abstract": lesson2("@abstract", "Uma classe que nunca é criada diretamente, só as que herdam dela."),
    "@if": IF,
    "@ifnot": IF
  };

  // src/reader/lesson.tsx
  var KEYWORD = 1;
  var STRING = 2;
  var COMMENT = 3;
  var PREPROC = 5;
  var CPP_FILE = /\.(cc|cpp|cxx|c|h|hh|hpp|inc)$/;
  var isTorque = (path) => path.endsWith(".tq");
  var teaches = (path) => isTorque(path) || CPP_FILE.test(path) || path.startsWith("v8/third_party/libc++/");
  var lessonOf = (path, word) => isTorque(path) ? TORQUE[word] : LESSONS[word];
  function tokenAt(file, offset) {
    const t = firstToken(file, offset) * 2, start2 = file.tokens[t];
    if (t >= file.tokens.length || start2 > offset) return null;
    const end = start2 + (file.tokens[t + 1] >>> 4);
    return offset < end ? { start: start2, end, cls: file.tokens[t + 1] & 15 } : null;
  }
  var taught = (key, col, len) => LESSONS[key] ? { lesson: LESSONS[key], col, len } : null;
  function lambdaAt(s, i) {
    const open2 = s.lastIndexOf("[", s[i] === "[" ? i : i - 1), close = s.indexOf("]", open2);
    if (open2 < 0 || close < i) return null;
    if (!/^[\s\w&=,*.]*$/.test(s.slice(open2 + 1, close))) return null;
    if (/[\w)\]>]\s*$/.test(s.slice(0, open2))) return null;
    if (!/^\s*(\(|\{|mutable\b|->|noexcept\b|constexpr\b)/.test(s.slice(close + 1))) return null;
    return taught("lambda", open2, close - open2 + 1);
  }
  function torqueAt(file, line, s, i) {
    const token = tokenAt(file, lineStart(file, line) + i);
    if (token?.cls === STRING || token?.cls === COMMENT || !isWord(s[i])) return null;
    let a = i, b = i;
    while (isWord(s[a - 1])) a--;
    while (isWord(s[b])) b++;
    const word = s.slice(a, b), at2 = (key, col, len) => TORQUE[key] ? { lesson: TORQUE[key], col, len } : null;
    if (word === "js" && s.startsWith("-implicit", b)) return at2("js-implicit", a, b - a + 9);
    if (word === "implicit" && s.slice(a - 3, a) === "js-") return at2("js-implicit", a - 3, b - a + 3);
    if (s[a - 1] === "@") return at2(`@${word}`, a - 1, b - a + 1);
    if (word === "javascript" && !/^\s+builtin\b/.test(s.slice(b))) return null;
    if (word === "builtin" && /\bjavascript\s+$/.test(s.slice(0, a))) return at2("javascript", a, b - a);
    const statement = word === "dcheck" || word === "check" || word === "static_assert" || word === "debug";
    if (statement && !/^\s*[(;]/.test(s.slice(b))) return null;
    return token?.cls === KEYWORD || statement || word === "bit" || word === "bits" ? at2(word, a, b - a) : null;
  }
  function lessonAt(file, line, s, i) {
    if (!teaches(file.path) || i >= s.length) return null;
    if (isTorque(file.path)) return torqueAt(file, line, s, i);
    const base = lineStart(file, line), token = tokenAt(file, base + i);
    if (token?.cls === STRING || token?.cls === COMMENT) return null;
    if (token?.cls === PREPROC) {
      const text = file.text.slice(token.start, token.end).replace(/\s+/g, "");
      return taught(text, token.start - base, token.end - token.start);
    }
    if (isWord(s[i])) {
      let a = i, b = i;
      while (isWord(s[a - 1])) a--;
      while (isWord(s[b])) b++;
      const word = s.slice(a, b), compiler = lessonFor(word);
      if (compiler) return { lesson: compiler, col: a, len: b - a };
      if (token?.cls === KEYWORD) {
        if (word === "enum" && /^\s+(class|struct)\b/.test(s.slice(b))) return taught("enum class", a, b - a);
        if ((word === "class" || word === "struct") && /\benum\s+$/.test(s.slice(0, a))) return taught("enum class", a, b - a);
        return taught(word, a, b - a);
      }
      if ((word === "move" || word === "forward") && /(^|[^\w:])std::$/.test(s.slice(0, a))) return taught(`std::${word}`, a - 5, b - a + 5);
      return null;
    }
    for (const op of ["::", "->", "&&"]) {
      for (const at2 of [i, i - 1]) {
        if (at2 >= 0 && s.startsWith(op, at2) && !(op === "&&" && (s[at2 - 1] === "&" || s[at2 + 2] === "&"))) return taught(op, at2, 2);
      }
    }
    if (s[i] === "[" || s[i] === "]" || s[i] === "&" || s[i] === "=") return lambdaAt(s, i);
    return null;
  }
  var CODE = /(\[\[[^\]]*\]\]|#\w+|\[[&=\w, *]*\]|\b\w+(?:::~?\w+)+(?:\(\))?|\b__\w+(?:\(\([^)]*\)\)|\(\))?|\b_[A-Z]\w*|\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b|\b\w+\(\))/;
  var prose = (text) => text.split(CODE).map((part, i) => i % 2 ? /* @__PURE__ */ jsx("code", { children: part }) : part);
  var LessonCard = ({ lesson: lesson3 }) => /* @__PURE__ */ jsxs("div", { class: "lesson", children: [
    /* @__PURE__ */ jsx("p", { class: "lesson-head", children: /* @__PURE__ */ jsx("code", { children: lesson3.title }) }),
    /* @__PURE__ */ jsx("p", { class: "lesson-text", children: prose(lesson3.text) }),
    /* @__PURE__ */ jsx("p", { children: /* @__PURE__ */ jsx("a", { href: lesson3.ref, target: "_blank", rel: "noreferrer", children: lesson3.ref.includes("cppreference") ? "cppreference" : "v8.dev" }) })
  ] });

  // src/reader/parts.ts
  var DIRECTIVE = /^#\s*(?:(if)|(el)|(endif))/;
  var ENDS_ALONE = /^[)\]};,\s]*(\/\/.*|\/\*.*)?\\?$/;
  var NOT_A_HEADER = /^\s*(#|\/\/|$)|([;{}:,(]|\*\/|\\)\s*$/;
  var LEFT = 123;
  var RIGHT = 125;
  function partsOf(file) {
    const { text, tokens, lines } = file, parts = [], conditions = [];
    let line = 1, open2 = null, branch = 0, branches = 0, run = null;
    const lineTo = (offset) => {
      while (line < lines.length && lines[line] <= offset) line++;
      return line;
    };
    const add = (first, from, end, opener = 0) => {
      if (end >= from) parts.push({ line: first, from, end, opener });
    };
    const endRun = () => {
      if (run && run.last - run.first > 1) add(run.first, run.first + 1, run.last);
      run = null;
    };
    const close = (at3) => {
      const from = open2;
      if (!from) return;
      open2 = from.outer;
      const last2 = lineTo(at3);
      if (from.branch !== branch || last2 < from.line + 2) return;
      const rest = text.slice(at3 + 1, lines[last2] ?? text.length).trimEnd(), end = ENDS_ALONE.test(rest) ? last2 : last2 - 1, alone = lineText(file, from.line).trim() === "{" && from.line > 1 && !NOT_A_HEADER.test(lineText(file, from.line - 1));
      if (alone) add(from.line - 1, from.line, end, from.line);
      else add(from.line, from.line + 1, end, from.line);
    };
    const scan = (from, to) => {
      for (let i = from; i < to; i++) {
        const c = text.charCodeAt(i);
        if (c === LEFT) open2 = { line: lineTo(i), branch, outer: open2 };
        else if (c === RIGHT) close(i);
      }
    };
    const direct = (word, at3) => {
      if (word[1]) {
        conditions.push({ line: at3, before: open2, after: null, split: false, branch });
        branch = ++branches;
        return;
      }
      const condition = conditions.at(-1);
      if (!condition) return;
      add(condition.line, condition.line + 1, at3 - 1);
      if (word[2]) {
        if (!condition.split) condition.after = open2;
        condition.split = true;
        condition.line = at3;
        open2 = condition.before;
        branch = ++branches;
        return;
      }
      conditions.pop();
      if (condition.split) open2 = condition.after;
      branch = condition.branch;
    };
    const note = (from, to) => {
      const first = lineTo(from);
      if (text.slice(lines[first - 1], from).trim()) return endRun();
      const last2 = lineTo(to - 1), single = first === last2;
      if (run?.single && single && first === run.last + 1) run.last = last2;
      else {
        endRun();
        run = { first, last: last2, single };
      }
    };
    let at2 = 0;
    for (let i = 0; i < tokens.length; i += 2) {
      const from = tokens[i], to = from + (tokens[i + 1] >>> 4), kind = tokens[i + 1] & 15;
      scan(at2, from);
      if (kind === 3) note(from, to);
      else if (kind === 5) {
        const word = DIRECTIVE.exec(text.slice(from, Math.min(to, from + 24)));
        if (word) direct(word, lineTo(from));
      }
      at2 = to;
    }
    scan(at2, text.length);
    endRun();
    return parts;
  }

  // src/reader/fold.ts
  var GROUPS = /^((torque )?(class|struct|enum|union|shape|namespace)|macro)$/;
  var allFolded = signal(false);
  function braceLine(file, s) {
    const { text, tokens } = file, stop = lineStart(file, s.end + 1), initializers = !GROUPS.test(s.kind) && !file.path.endsWith(".tq");
    let token = firstToken(file, lineStart(file, s.line)) * 2, parens = 0, braces = 0, listed = false, closed = false, first = 0, before = "";
    for (let i = lineStart(file, s.line); i < stop; i++) {
      while (token < tokens.length && tokens[token] + (tokens[token + 1] >>> 4) <= i) token += 2;
      const kind = tokens[token + 1] & 15;
      if (token < tokens.length && tokens[token] <= i && (kind === 2 || kind === 3)) {
        i = tokens[token] + (tokens[token + 1] >>> 4) - 1;
        continue;
      }
      const c = text[i];
      if (/\s/.test(c)) continue;
      if (c === "(") parens++;
      else if (c === ")") {
        parens--;
        closed = true;
      } else if (c === "}" && braces) braces--;
      else if (c === ":" && !parens && !braces && closed && initializers) {
        if (text[i + 1] === ":") i++;
        else listed = true;
      } else if (c === "{") {
        if (braces) braces++;
        else if (!parens) {
          first ||= i + 1;
          if (!listed || !/[\w>]/.test(before)) return lineAt(file, i);
          braces = 1;
        }
      }
      before = c;
    }
    return first && lineAt(file, first - 1);
  }
  function foldsOf(file) {
    if (file.folds) return file.folds;
    const folds = /* @__PURE__ */ new Map(), openers = /* @__PURE__ */ new Set();
    for (const s of file.outline) {
      if (s.end <= s.line || (folds.get(s.line)?.end ?? 0) >= s.end) continue;
      const macro = s.kind === "macro", brace = macro ? s.line : braceLine(file, s);
      if (!brace) continue;
      if (!macro) openers.add(brace);
      const from = !macro && brace > s.line && lineText(file, brace).trim() === "{" ? brace : brace + 1;
      if (s.end > from || macro && s.end === from) folds.set(s.line, { line: s.line, from, end: s.end, kind: GROUPS.test(s.kind) ? "group" : "body" });
    }
    for (const { line, from, end, opener } of partsOf(file)) {
      const known3 = folds.get(line);
      if (!openers.has(opener) && (!known3 || known3.kind === "part" && known3.end < end)) folds.set(line, { line, from, end, kind: "part" });
    }
    file.folds = folds;
    file.folded = new Set(remembered(file).filter((n) => folds.has(n)));
    hide(file);
    return folds;
  }
  var keyOf = (file) => `fold:${file.path}${file.rev ? `@${file.rev}` : ""}`;
  var remembered = (file) => JSON.parse(sessionStorage.getItem(keyOf(file)) ?? "[]");
  function remember(file) {
    try {
      if (file.folded?.size) sessionStorage.setItem(keyOf(file), JSON.stringify([...file.folded]));
      else sessionStorage.removeItem(keyOf(file));
    } catch {
      sessionStorage.clear();
    }
  }
  var bodies = (file) => {
    const all = [...foldsOf(file).values()], only = (kind) => all.filter((f) => f.kind === kind);
    return [only("body"), only("group"), all].find((some) => some.length) ?? [];
  };
  function hide(file) {
    const gaps = [];
    let before = 0;
    for (const { from, end } of [...file.folded].map((n) => file.folds.get(n)).sort((a, b) => a.from - b.from || b.end - a.end)) {
      const last2 = gaps.at(-1);
      if (last2 && from <= last2.end) {
        before += Math.max(0, end - last2.end);
        last2.end = Math.max(last2.end, end);
        continue;
      }
      gaps.push({ from, end, before });
      before += end - from + 1;
    }
    file.gaps = gaps;
  }
  function markFolded(file) {
    const all = bodies(file);
    allFolded.value = all.length > 0 && all.every((f) => file.folded.has(f.line));
  }
  function gapsUntil(file, passed) {
    const gaps = file.gaps ?? [];
    let lo = 0, hi = gaps.length;
    while (lo < hi) {
      const mid = lo + hi >> 1;
      if (passed(gaps[mid])) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  var gapBefore = (file, passed) => file.gaps?.[gapsUntil(file, passed) - 1];
  var hiddenBy = (gap) => gap ? gap.before + gap.end - gap.from + 1 : 0;
  function rowOf(file, line) {
    const gap = gapBefore(file, (g) => g.from <= line);
    return gap && line <= gap.end ? gap.from - 2 - gap.before : line - 1 - hiddenBy(gap);
  }
  var lineAtRow = (file, row) => row + 1 + hiddenBy(gapBefore(file, (g) => g.from - 1 - g.before <= row));
  var rowCount = (file) => file.lines.length - hiddenBy(file.gaps?.at(-1));
  var isHidden = (file, line) => line <= (gapBefore(file, (g) => g.from <= line)?.end ?? 0);
  function runsOf(file, block) {
    const runs = [], stop = Math.min(rowCount(file), (block + 1) * BLOCK);
    for (let row = block * BLOCK; row < stop; ) {
      const first = lineAtRow(file, row), gap = file.gaps?.[gapsUntil(file, (g) => g.from <= first)], last2 = Math.min(first + stop - row - 1, gap ? gap.from - 1 : file.lines.length);
      runs.push([first, last2]);
      row += last2 - first + 1;
    }
    return runs;
  }
  function apply(file) {
    hide(file);
    remember(file);
    markFolded(file);
    refold();
  }
  function toggleFold(line) {
    const file = reading(), folded = file.folded;
    if (!foldsOf(file).has(line)) return;
    if (!folded.delete(line)) folded.add(line);
    apply(file);
  }
  function unfoldTo(line) {
    const file = reading();
    if (!isHidden(file, line)) return;
    for (const n of file.folded) {
      const fold = file.folds.get(n);
      if (line >= fold.from && line <= fold.end) file.folded.delete(n);
    }
    apply(file);
  }
  function toggleAll() {
    const file = reading(), all = bodies(file), top = topLine(), away = yOf(top) - (scrollY - view.origin);
    if (!all.length) return;
    if (allFolded.peek()) file.folded.clear();
    else for (const f of all) file.folded.add(f.line);
    apply(file);
    if (top > 1) scrollTo(0, view.origin + yOf(top) - away);
  }
  function toggleHere() {
    const file = reading(), marked2 = view.range?.[0], shown2 = marked2 && Math.abs(yOf(marked2) + view.origin - scrollY - innerHeight / 2) < innerHeight / 2, line = shown2 ? marked2 : enclosing.peek()?.line ?? topLine();
    const fold = [...foldsOf(file).values()].filter((f) => f.line <= line && f.end >= line).sort((a, b) => b.line - a.line)[0];
    if (!fold) return;
    toggleFold(fold.line);
    go(file.path, fold.line, { replace: true });
  }
  function listenToFolds() {
    code.addEventListener("click", (e) => {
      const at2 = closest(e, "[data-fold]");
      if (!at2) return;
      toggleFold(+at2.dataset.fold);
      code.focus({ preventScroll: true });
    });
  }

  // src/reader/blame.tsx
  var BLAME = 232;
  var CHUNK = 200;
  var YEARS = 8 * 365 * 86400;
  var known = /* @__PURE__ */ new Map();
  var blaming = signal(localStorage.blame === "1");
  view.blame = blaming.peek();
  var MONTH = new Intl.DateTimeFormat("pt-BR", { month: "short", year: "numeric" });
  var DAY = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", year: "numeric" });
  var monthOf = (c) => MONTH.format(c.time * 1e3).replace(" de ", " ").replace(".", "");
  var dayOf = (c) => DAY.format(c.time * 1e3);
  var knownOf = (path) => {
    let k = known.get(path);
    if (!k) known.set(path, k = { lines: /* @__PURE__ */ new Map(), asked: /* @__PURE__ */ new Set() });
    return k;
  };
  var commitAt = (path, line) => known.get(path)?.lines.get(line);
  function blameHTML(file, first, last2, above = first - 1) {
    const lines = known.get(file.path)?.lines, now = Date.now() / 1e3;
    let html = "";
    for (let n = first; n <= last2; n++) {
      const c = lines?.get(n);
      if (!c) {
        html += '<i class="wait"></i>';
        continue;
      }
      const age = Math.min(1, Math.max(0, (now - c.time) / YEARS)).toFixed(2);
      html += lines.get(n === first ? above : n - 1) === c ? `<i data-l="${n}" class="same" style="--age:${age}"></i>` : `<i data-l="${n}" style="--age:${age}"><b>${escapeHTML(c.author)}</b><time>${monthOf(c)}</time></i>`;
    }
    return html;
  }
  var blameOf = (file, block) => runsOf(file, block).map(([first, last2]) => blameHTML(file, first, last2, lineAtRow(file, rowOf(file, first) - 1))).join("");
  function repaint(path, from, to) {
    const file = view.file;
    if (!file || file.path !== path || !view.blame) return;
    for (const [b, el] of blocks) {
      if (!runsOf(file, b).some(([first, last2]) => last2 >= from && first <= to + 1)) continue;
      const column = el.querySelector(".blame");
      if (column) column.innerHTML = blameOf(file, b);
    }
  }
  async function ask(file, chunk) {
    const from = chunk * CHUNK + 1, to = Math.min(file.lines.length, from + CHUNK - 1), k = knownOf(file.path);
    k.asked.add(chunk);
    const got = await getJSON("blame", { path: file.path, from, to }).catch(() => null);
    if (!got) {
      k.asked.delete(chunk);
      return;
    }
    for (const [line, i] of got.lines) k.lines.set(line, got.commits[i]);
    repaint(file.path, from, to);
  }
  function wantBlame(file, fromBlock, toBlock) {
    const k = knownOf(file.path);
    for (let b = fromBlock; b <= toBlock; b++)
      for (const [from, to] of runsOf(file, b)) {
        const first = Math.max(0, Math.floor((from - 1) / CHUNK) - 1), last2 = Math.min(Math.floor((file.lines.length - 1) / CHUNK), Math.floor((to - 1) / CHUNK) + 1);
        for (let c = first; c <= last2; c++) if (!k.asked.has(c)) ask(file, c);
      }
  }
  function toggleBlame() {
    blaming.value = !blaming.peek();
    view.blame = blaming.peek();
    localStorage.blame = view.blame ? "1" : "0";
    regutter();
  }
  var CommitCard = ({ commit }) => /* @__PURE__ */ jsxs("div", { class: "commit", children: [
    /* @__PURE__ */ jsx("p", { class: "commit-sum", children: commit.summary }),
    /* @__PURE__ */ jsxs("p", { class: "commit-meta", children: [
      /* @__PURE__ */ jsx("span", { children: commit.author }),
      /* @__PURE__ */ jsx("time", { children: dayOf(commit) })
    ] }),
    /* @__PURE__ */ jsxs("p", { class: "commit-links", children: [
      /* @__PURE__ */ jsx("code", { children: commit.hash.slice(0, 11) }),
      commit.review && /* @__PURE__ */ jsx("a", { href: commit.review, target: "_blank", rel: "noreferrer", children: "Gerrit" }),
      /* @__PURE__ */ jsx("a", { href: commitURL(commit.hash, view.file?.path ?? ""), target: "_blank", rel: "noreferrer", children: "GitHub" })
    ] })
  ] });

  // src/reader/calls.tsx
  var HOW = { direct: "", template: "template", virtual: "virtual", value: "valor" };
  var SITES = 6;
  var state = null;
  var asked = 0;
  var known2 = /* @__PURE__ */ new Map();
  var callsOf = (where) => {
    const key = JSON.stringify(where);
    let got = known2.get(key);
    if (!got) {
      got = getJSON("calls", where).catch(() => null);
      known2.set(key, got);
      got.then((c) => {
        if (!c) known2.delete(key);
      });
    }
    return got;
  };
  var funWhere = (f) => ({ path: f.path, line: f.line, name: f.name });
  var shortScope = (scope) => scope.split("::").findLast((x) => x && x !== "v8" && x !== "internal" && x !== "compiler" && x !== "maglev" && x !== "turboshaft") ?? "";
  var rowsOf = (edges2, parent) => edges2.map((edge, i) => ({ key: `${parent?.key ?? "r"}.${i}`, edge, depth: (parent?.depth ?? -1) + 1, parent, open: false, kids: null, more: 0, loading: false, failed: false }));
  function ancestors(row) {
    const ids = /* @__PURE__ */ new Set([state.root.id]);
    for (let r = row.parent; r; r = r.parent) ids.add(r.edge.fun.id);
    return ids;
  }
  var recursive = (row) => ancestors(row).has(row.edge.fun.id);
  var expandable = (row) => !recursive(row) && (state.dir === "down" || row.edge.fun.callers > 0) && !(row.kids && !row.kids.length);
  function hidden(row) {
    const s = state;
    if (s.hideTests && inner(row.edge.fun.path).startsWith("test/")) return true;
    if (s.hideValue && row.edge.how === "value") return true;
    if (row.depth === 0 && s.filter) {
      const q = s.filter.toLowerCase(), f = row.edge.fun;
      return !(f.name.toLowerCase().includes(q) || f.scope.toLowerCase().includes(q));
    }
    return false;
  }
  function visible() {
    const out = [];
    const walk = (rows) => {
      for (const r of rows) {
        if (hidden(r)) continue;
        out.push(r);
        if (r.open && r.kids) walk(r.kids);
      }
    };
    walk(state.tops[state.dir]);
    return out;
  }
  var target = (row) => state.dir === "up" ? (row.parent?.edge.fun ?? state.root).name : row.edge.fun.name;
  function Lit({ text, name }) {
    const m = new RegExp(`\\b${name.replace(/\W/g, "\\$&")}\\b`).exec(text);
    if (!m) return /* @__PURE__ */ jsx("code", { children: text });
    return /* @__PURE__ */ jsxs("code", { children: [
      text.slice(0, m.index),
      /* @__PURE__ */ jsx("b", { children: name }),
      text.slice(m.index + name.length)
    ] });
  }
  function Sites({ row }) {
    const sites = row.edge.sites, name = target(row);
    return /* @__PURE__ */ jsxs("div", { class: "calls-sites", style: `--depth:${row.depth}`, children: [
      sites.slice(0, SITES).map((s) => /* @__PURE__ */ jsxs("a", { class: "calls-site", href: `/${s.path}#L${s.line}`, "data-path": s.path, "data-line": s.line, "data-col": s.col, title: `${s.path}:${s.line}`, children: [
        /* @__PURE__ */ jsx("span", { children: s.line }),
        /* @__PURE__ */ jsx(Lit, { text: s.text, name })
      ] })),
      sites.length > SITES && /* @__PURE__ */ jsxs("p", { class: "calls-note", children: [
        "+",
        sites.length - SITES,
        " ",
        sites.length - SITES === 1 ? "chamada" : "chamadas",
        " nesta função"
      ] })
    ] });
  }
  function RowView({ row }) {
    const f = row.edge.fun, scope = shortScope(f.scope), loop = recursive(row), can = expandable(row), chosen = state.chosen === row;
    return /* @__PURE__ */ jsxs(
      "div",
      {
        class: `calls-row${chosen ? " on" : ""}`,
        role: "treeitem",
        "data-key": row.key,
        "data-how": row.edge.how,
        "aria-level": row.depth + 1,
        "aria-selected": chosen ? "true" : "false",
        "aria-expanded": can ? String(row.open) : false,
        "aria-busy": row.loading ? "true" : false,
        style: `--depth:${row.depth}`,
        children: [
          /* @__PURE__ */ jsx("i", { class: `calls-chev${can ? "" : " none"}` }),
          /* @__PURE__ */ jsxs("span", { class: "calls-name", title: `${f.scope}::${f.name}
${f.path}:${f.line}`, children: [
            scope && /* @__PURE__ */ jsxs("span", { children: [
              scope,
              "::"
            ] }),
            /* @__PURE__ */ jsx("b", { children: f.name })
          ] }),
          HOW[row.edge.how] && /* @__PURE__ */ jsx("em", { class: "calls-how", children: HOW[row.edge.how] }),
          row.edge.count > 1 && /* @__PURE__ */ jsxs("span", { class: "calls-times", children: [
            "×",
            row.edge.count
          ] }),
          loop ? /* @__PURE__ */ jsx("span", { class: "calls-loop", children: "↻ recursivo" }) : /* @__PURE__ */ jsx("span", { class: "calls-count", title: `${f.callers.toLocaleString("pt-BR")} ${f.callers === 1 ? "chamada recebida" : "chamadas recebidas"}`, children: f.callers.toLocaleString("pt-BR") })
        ]
      }
    );
  }
  function List() {
    const s = state, rows = visible(), out = [];
    for (const r of rows) {
      out.push(/* @__PURE__ */ jsx(RowView, { row: r }));
      if (s.chosen === r && r.edge.sites.length) out.push(/* @__PURE__ */ jsx(Sites, { row: r }));
      if (r.open && r.loading)
        out.push(
          /* @__PURE__ */ jsx("p", { class: "calls-note calls-wait", style: `--depth:${r.depth + 1}`, children: "Carregando…" })
        );
      if (r.open && r.failed)
        out.push(
          /* @__PURE__ */ jsx("p", { class: "calls-note", style: `--depth:${r.depth + 1}`, children: "Não consegui abrir esta função." })
        );
      if (r.open && r.more > 0)
        out.push(
          /* @__PURE__ */ jsxs("p", { class: "calls-note", style: `--depth:${r.depth + 1}`, children: [
            "+",
            r.more.toLocaleString("pt-BR"),
            " funções"
          ] })
        );
    }
    if (!rows.length)
      out.push(/* @__PURE__ */ jsx("p", { class: "refs-none", children: s.tops[s.dir].length ? "Nada com esses filtros." : s.dir === "up" ? "Ninguém chama esta função no índice." : "Esta função não chama nada no índice." }));
    if (s.more[s.dir] > 0) out.push(/* @__PURE__ */ jsxs("p", { class: "calls-note", children: [
      "+",
      s.more[s.dir].toLocaleString("pt-BR"),
      " funções"
    ] }));
    return /* @__PURE__ */ jsx(Fragment, { children: out });
  }
  function Trail() {
    const s = state, chain = [];
    for (let r = s.chosen; r; r = r.parent) chain.push(r.edge.fun);
    const all = [s.root, ...chain.reverse()];
    return /* @__PURE__ */ jsx(Fragment, { children: all.map((f, i) => /* @__PURE__ */ jsxs(Fragment, { children: [
      i > 0 && /* @__PURE__ */ jsx("i", { children: s.dir === "up" ? "←" : "→" }),
      /* @__PURE__ */ jsx("button", { type: "button", "data-depth": i - 1, children: f.name })
    ] })) });
  }
  function draw(keepScroll = true) {
    const host = $("calls"), s = state;
    if (!s || host.hidden) return;
    const list = host.querySelector(".calls-list");
    if (!list) return;
    const top = list.scrollTop;
    list.replaceChildren(/* @__PURE__ */ jsx(List, {}));
    host.querySelector(".calls-trail").replaceChildren(/* @__PURE__ */ jsx(Trail, {}));
    for (const b of host.querySelectorAll(".calls-tabs button")) b.setAttribute("aria-selected", String(b.dataset.dir === s.dir));
    if (keepScroll) list.scrollTop = top;
    list.querySelector(".calls-row.on")?.scrollIntoView({ block: "nearest" });
  }
  async function expand(row) {
    if (!expandable(row)) return;
    row.open = true;
    if (row.kids) return draw();
    row.loading = true;
    draw();
    const dir = state.dir, got = await callsOf(funWhere(row.edge.fun));
    row.loading = false;
    if (!got) row.failed = true;
    else {
      row.kids = rowsOf(dir === "up" ? got.callers : got.callees, row);
      row.more = got.more;
    }
    draw();
  }
  function collapse(row) {
    row.open = false;
    draw();
  }
  function choose(row) {
    if (!state) return;
    state.chosen = row;
    draw();
  }
  function openSite(a) {
    const line = +a.dataset.line, name = a.querySelector("b")?.textContent ?? "";
    for (const x of $("calls").querySelectorAll(".calls-site.on")) x.classList.remove("on");
    a.classList.add("on");
    go(a.dataset.path, line, { col: +a.dataset.col }).then(() => {
      if (!view.file || !name) return;
      view.word = name;
      repaintMarks();
    });
  }
  function flip(dir) {
    if (!state) return;
    state.dir = dir ?? (state.dir === "up" ? "down" : "up");
    state.chosen = null;
    draw(false);
    const list = $("calls").querySelector(".calls-list");
    if (list) list.scrollTop = 0;
  }
  function onKey(e) {
    const s = state;
    if (!s || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof HTMLInputElement && e.key !== "ArrowDown" && e.key !== "Tab") return;
    const rows = visible(), i = s.chosen ? rows.indexOf(s.chosen) : -1, row = s.chosen;
    const act = (fn) => {
      e.preventDefault();
      e.stopPropagation();
      fn();
    };
    if (e.key === "Tab") return act(() => flip());
    if (e.key === "ArrowDown")
      return act(() => {
        $("calls").querySelector(".calls-list").focus();
        choose(rows[Math.min(rows.length - 1, i + 1)] ?? null);
      });
    if (e.key === "ArrowUp") return act(() => choose(rows[Math.max(0, i - 1)] ?? null));
    if (!row) return;
    if (e.key === "ArrowRight") return act(() => row.open && row.kids?.length ? choose(row.kids.find((k) => !hidden(k)) ?? row) : expand(row));
    if (e.key === "ArrowLeft") return act(() => row.open ? collapse(row) : row.parent && choose(row.parent));
    if (e.key === "Enter")
      return act(() => {
        const a = $("calls").querySelector(".calls-site");
        if (a) openSite(a);
      });
  }
  function onClick(e) {
    const t = e.target;
    if (t.closest(".refs-close")) return closeRefs();
    const tab = t.closest(".calls-tabs button");
    if (tab) return flip(tab.dataset.dir);
    const crumb = t.closest(".calls-trail button");
    if (crumb && state) {
      let r = state.chosen, depth2 = +crumb.dataset.depth;
      while (r && r.depth > depth2) r = r.parent;
      return choose(depth2 < 0 ? null : r);
    }
    const site = t.closest(".calls-site");
    if (site) {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
      e.preventDefault();
      return openSite(site);
    }
    const el = t.closest(".calls-row");
    if (!el || !state) return;
    const row = visible().find((r) => r.key === el.dataset.key);
    if (!row) return;
    $("calls").querySelector(".calls-list").focus({ preventScroll: true });
    if (t.closest(".calls-chev") || state.chosen === row) return row.open ? collapse(row) : expand(row);
    choose(row);
  }
  var Panel = ({ calls }) => {
    const f = calls.root, scope = shortScope(f.scope);
    return /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsx(Head, { label: "Chamadas", name: (scope ? `${scope}::` : "") + f.name }),
      /* @__PURE__ */ jsxs("div", { class: "calls-tabs", role: "tablist", children: [
        /* @__PURE__ */ jsxs("button", { type: "button", role: "tab", "data-dir": "up", children: [
          "Quem chama ",
          /* @__PURE__ */ jsx("i", { children: "↑" }),
          /* @__PURE__ */ jsx("small", { children: calls.callers.length + calls.more })
        ] }),
        /* @__PURE__ */ jsxs("button", { type: "button", role: "tab", "data-dir": "down", children: [
          "O que chama ",
          /* @__PURE__ */ jsx("i", { children: "↓" }),
          /* @__PURE__ */ jsx("small", { children: calls.callees.length })
        ] })
      ] }),
      /* @__PURE__ */ jsxs("div", { class: "calls-tools", children: [
        /* @__PURE__ */ jsx(
          "input",
          {
            class: "calls-filter",
            placeholder: "Filtrar funções",
            "aria-label": "Filtrar funções",
            autocomplete: "off",
            spellcheck: false,
            onInput: (e) => {
              state.filter = e.currentTarget.value.trim();
              draw(false);
            }
          }
        ),
        /* @__PURE__ */ jsxs("label", { children: [
          /* @__PURE__ */ jsx(
            "input",
            {
              type: "checkbox",
              class: "calls-tests",
              onChange: (e) => {
                state.hideTests = e.currentTarget.checked;
                draw();
              }
            }
          ),
          " ",
          "Sem test/"
        ] }),
        /* @__PURE__ */ jsxs("label", { children: [
          /* @__PURE__ */ jsx(
            "input",
            {
              type: "checkbox",
              class: "calls-values",
              onChange: (e) => {
                state.hideValue = e.currentTarget.checked;
                draw();
              }
            }
          ),
          " ",
          "Sem valor"
        ] })
      ] }),
      /* @__PURE__ */ jsx("p", { class: "calls-trail" }),
      /* @__PURE__ */ jsx("div", { class: "calls-list refs-list", role: "tree", tabindex: "0", "aria-label": "Árvore de chamadas" })
    ] });
  };
  async function openCalls(at2, from) {
    openSide("calls");
    const n = ++asked, host = $("calls");
    host.setAttribute("aria-busy", "true");
    const calls = await callsOf({ name: at2.name, qual: at2.qual, path: from, line: at2.line, ...columnOf(at2) });
    if (n !== asked || host.hidden) return;
    host.removeAttribute("aria-busy");
    if (!calls) {
      state = null;
      host.replaceChildren(
        /* @__PURE__ */ jsxs(Fragment, { children: [
          /* @__PURE__ */ jsx(Head, { label: "Chamadas", name: at2.name }),
          /* @__PURE__ */ jsx("div", { class: "refs-list", children: /* @__PURE__ */ jsx("p", { class: "refs-none", children: "Não achei uma função com esse nome no índice exato." }) })
        ] })
      );
      return;
    }
    state = {
      root: calls.root,
      dir: calls.callers.length || !calls.callees.length ? "up" : "down",
      tops: { up: [], down: [] },
      more: { up: calls.more, down: 0 },
      chosen: null,
      filter: "",
      hideTests: false,
      hideValue: false
    };
    state.tops.up = rowsOf(calls.callers, null);
    state.tops.down = rowsOf(calls.callees, null);
    host.replaceChildren(/* @__PURE__ */ jsx(Panel, { calls }));
    draw(false);
    host.querySelector(".calls-list").focus({ preventScroll: true });
  }
  function listenToCalls() {
    $("calls").addEventListener("click", onClick);
    $("calls").addEventListener("keydown", onKey);
  }

  // src/reader/card.tsx
  var WHY = {
    uncompiled: ["fora de todo build", "Nenhum dos builds compila este arquivo, então não há resposta do compilador aqui: o destino foi achado pelo nome."],
    inactive: ["#if desligado", "Esta linha está num #if desligado em todos os builds, então não há resposta do compilador aqui: o destino foi achado pelo nome."]
  };
  var hoverTimer = 0;
  var leaveTimer = 0;
  var hoverAt = "";
  var card = $("card");
  var pinned = false;
  function hideCard() {
    clearTimeout(hoverTimer);
    clearTimeout(leaveTimer);
    hoverAt = "";
    pinned = false;
    card.hidden = true;
    card.classList.remove("pinned");
  }
  function leaveCard() {
    if (pinned) return;
    clearTimeout(hoverTimer);
    clearTimeout(leaveTimer);
    leaveTimer = window.setTimeout(hideCard, 160);
  }
  function setLink(at2) {
    const next = (at2?.link || at2?.include) && at2.name !== void 0 ? { ...at2, name: at2.name } : null;
    if (view.link?.line === next?.line && view.link?.col === next?.col) return;
    view.link = next;
    code.classList.toggle("linking", !!next);
    repaintMarks();
  }
  function hover(key, show2) {
    if (pinned) return;
    if (key === hoverAt) return clearTimeout(leaveTimer);
    if (!key) {
      if (hoverAt) {
        hoverAt = "";
        leaveCard();
      }
      return;
    }
    clearTimeout(hoverTimer);
    clearTimeout(leaveTimer);
    hoverAt = key;
    if (show2) hoverTimer = window.setTimeout(show2, 260);
  }
  var inExcerpt = (el) => {
    const token = closest(el instanceof Element ? el : null, "#page figure i:is(.t6, .t7, .t8, .t9)"), figure = token?.closest("figure"), pre = token?.closest("pre");
    if (!token || !figure || !pre || !/^\w+$/.test(token.textContent ?? "")) return null;
    const path = figure.dataset.path, line = figure.dataset.line;
    const r = document.createRange();
    r.setStart(pre, 0);
    r.setEndBefore(token);
    const before = r.toString();
    const at2 = { name: token.textContent, line: +line + before.split("\n").length - 1, qual: /(\w+)(?:<[^<>]*>)?::$/.exec(before)?.[1] || "" };
    return { token, path, at: at2 };
  };
  async function showCard(at2, key, from, r) {
    const refs = refsOf(at2, from);
    const defs = await getJSON("def", { name: at2.name, qual: at2.qual, path: from, line: at2.line, ...columnOf(at2) }).catch(() => []);
    const d = defs.find((d2) => d2.path !== from || d2.line !== at2.line);
    if (!d || hoverAt !== key) return;
    const [file, uses] = await Promise.all([load(d.path), refs]);
    if (hoverAt !== key) return;
    const others = defs.filter((x) => x !== d && (x.path !== from || x.line !== at2.line));
    card.className = "";
    const guess = (x) => x.why ? `<span class="why why-${x.why}" title="${WHY[x.why][1]}">${WHY[x.why][0]}</span>` : "";
    card.innerHTML = `<pre>${snippet(file, d.line, extent(file, d.line, d.end)[1], 12)}</pre>${others.length ? `<p class="others">${others.every((x) => x.exact) ? "Também chamado neste build:" : "Também pode ser"} ${others.map((x) => `<a href="${urlOf(x.path, x.line)}">${escapeHTML(x.scope.split("::").pop() || baseName(x.path))}</a>${guess(x)}`).join("")}</p>` : ""}<p>${d.tq ? `<a href="${urlOf(...d.tq)}">${escapeHTML(d.tq[0])}:${d.tq[1]}</a>` : `<a href="${urlOf(d.path, d.line)}">${escapeHTML(d.path)}</a>`}${guess(d)}${d.tq ? `<a class="card-tq" href="${urlOf(d.path, d.line)}" title="${escapeHTML(d.path)}:${d.line}">ver C++ gerado</a>` : ""}${/^(class|struct)$/.test(d.kind) ? '<a href="#" class="card-lineage">Hierarquia</a>' : ""}${/function|method/.test(d.kind) ? '<a href="#" class="card-calls">Chamadas</a>' : ""}${uses ? `<a href="#" class="card-refs">${uses.total.toLocaleString("pt-BR")} ${uses.total === 1 ? "uso" : "usos"}</a>` : `<a href="${symbolURL(at2.name, { qual: at2.qual, path: from, line: at2.line })}">Ver usos</a>`}</p>`;
    card.querySelector(".card-calls")?.addEventListener("click", (e) => {
      e.preventDefault();
      hideCard();
      openCalls(at2, from);
    });
    card.querySelector(".card-lineage")?.addEventListener("click", (e) => {
      e.preventDefault();
      hideCard();
      openLineage(at2, from);
    });
    card.querySelector(".card-refs")?.addEventListener("click", (e) => {
      e.preventDefault();
      hideCard();
      openRefs(at2, from, uses);
    });
    placeCard(r);
  }
  function placeCard(r) {
    card.hidden = false;
    card.style.left = `${Math.max(12, Math.min(r.left - 16, innerWidth - card.offsetWidth - 12))}px`;
    card.style.top = `${r.bottom + 4 + card.offsetHeight < innerHeight ? r.bottom + 4 : Math.max(HEAD, r.top - card.offsetHeight - 4)}px`;
  }
  function showCommit(commit, key, r) {
    if (hoverAt !== key) return;
    card.className = "committed";
    card.replaceChildren(/* @__PURE__ */ jsx(CommitCard, { commit }));
    placeCard({ left: r.left + 16, top: r.top, bottom: r.bottom });
  }
  function showNode(node, key, r, cls) {
    if (hoverAt !== key) return;
    card.className = cls;
    card.replaceChildren(node);
    placeCard(r);
  }
  function pinLesson(lesson3, line, col) {
    hideCard();
    hoverAt = `pin:${line}:${col}`;
    showLesson(lesson3, hoverAt, columnRect(line, col));
    pinned = true;
    card.classList.add("pinned");
  }
  function showLesson(lesson3, key, r) {
    if (hoverAt !== key) return;
    card.className = "teaching";
    card.replaceChildren(/* @__PURE__ */ jsx(LessonCard, { lesson: lesson3 }));
    placeCard(r);
  }
  var columnRect = (line, col) => {
    const r = code.getBoundingClientRect(), y = r.top + yOf(line);
    return { left: r.left + view.gutter + columns(lineText(reading(), line), col) * view.char - code.scrollLeft, top: y, bottom: y + LINE };
  };
  var lessonInExcerpt = (el) => {
    const token = closest(el instanceof Element ? el : null, "#page figure i:is(.t1, .t5)"), path = token?.closest("figure")?.dataset.path;
    if (!token || !path || !teaches(path)) return null;
    const lesson3 = lessonOf(path, (token.textContent ?? "").replace(/\s+/g, ""));
    return lesson3 ? { token, path, lesson: lesson3 } : null;
  };
  function listenForCards() {
    document.addEventListener("pointerdown", (e) => {
      if (pinned && !card.contains(e.target)) hideCard();
    });
    card.addEventListener("pointerenter", () => clearTimeout(leaveTimer));
    card.addEventListener("pointerleave", leaveCard);
    code.addEventListener(
      "pointermove",
      (e) => {
        if (view.selecting) return;
        const at2 = locate(e);
        setLink(at2);
        const row = closest(e.target instanceof Element ? e.target : null, ".blame i[data-l]"), path = view.file?.path;
        const commit = row && path ? commitAt(path, +row.dataset.l) : void 0;
        if (row && commit) {
          const key = `blame:${commit.hash}:${row.dataset.l}`;
          return hover(key, () => showCommit(commit, key, row.getBoundingClientRect()));
        }
        const p = pointAt(e), taught2 = p && lessonAt(p.file, p.line, p.s, p.i);
        if (p && taught2) {
          const key = `lesson:${p.line}:${taught2.col}`;
          return hover(key, () => showLesson(taught2.lesson, key, columnRect(p.line, taught2.col)));
        }
        const named = at2?.link && at2.name !== void 0 ? { ...at2, name: at2.name } : void 0, from = view.file?.path;
        if (named && from) {
          const key = `${named.line}:${named.col}`;
          return hover(key, () => showCard(named, key, from, columnRect(named.line, named.col ?? 0)));
        }
        hover("");
      },
      { passive: true }
    );
    code.addEventListener("pointerleave", () => {
      setLink(null);
      hover("");
    });
    $("page").addEventListener("click", (e) => {
      const x = getSelection()?.isCollapsed !== false && inExcerpt(e.target);
      if (x) follow(x.at, x.path, e.ctrlKey || e.metaKey);
    });
    $("page").addEventListener("pointerover", (e) => {
      const x = inExcerpt(e.target);
      if (x) {
        const key2 = `${x.path}:${x.at.line}:${x.at.name}`;
        return hover(key2, () => showCard(x.at, key2, x.path, x.token.getBoundingClientRect()));
      }
      const y = lessonInExcerpt(e.target);
      if (!y) return hover("");
      const key = `lesson:${y.path}:${y.token.textContent}:${y.token.getBoundingClientRect().top}`;
      hover(key, () => showLesson(y.lesson, key, y.token.getBoundingClientRect()));
    });
  }

  // src/reader/follow.ts
  var LINUX_SEARCH = ["include/", "arch/x86/include/", "arch/x86/include/generated/", "include/uapi/", "arch/x86/include/uapi/", "arch/x86/include/generated/uapi/"];
  var SEARCH = [
    "",
    "include/",
    "GEN",
    "third_party/libc++/src/include/",
    "third_party/libc++abi/src/include/",
    "third_party/llvm-build/Release+Asserts/lib/clang/VERSION/include/",
    "build/linux/debian_bullseye_amd64-sysroot/usr/include/x86_64-linux-gnu/",
    "build/linux/debian_bullseye_amd64-sysroot/usr/include/",
    "third_party/icu/source/common/",
    "third_party/icu/source/i18n/",
    "third_party/abseil-cpp/",
    "third_party/highway/src/",
    "third_party/fp16/src/include/",
    "third_party/simdutf/",
    "third_party/googletest/src/googletest/include/",
    "third_party/googletest/src/googlemock/include/",
    "third_party/inspector_protocol/",
    "third_party/llvm-libc/src/",
    "third_party/rust/chromium_crates_io/vendor/temporal_capi-v0_2/bindings/cpp/",
    "third_party/rust/chromium_crates_io/vendor/icu_capi-v2/bindings/cpp/",
    "src/"
  ];
  var INCLUDE_ROOTS = { v8: SEARCH, linux: LINUX_SEARCH };
  var roots;
  function searchRoots() {
    if (roots) return roots;
    let gen = "", clang = "";
    for (const p of repo.set) {
      const g = /^v8\/out\/[^/]+\/gen\//.exec(p)?.[0];
      if (g && (!gen || g.length < gen.length || g.length === gen.length && g < gen)) gen = g;
      clang ||= /^v8\/third_party\/llvm-build\/Release\+Asserts\/lib\/clang\/([^/]+)\//.exec(p)?.[1] ?? "";
    }
    return roots = { gen, clang };
  }
  function includeTarget(name, from) {
    const { gen, clang } = searchRoots(), bare = name.replace(/^(\.\.\/)+/, "");
    const near = dirName(from) + name;
    if (repo.set.has(near)) return near;
    const pre = projectOf(from).name;
    for (const root of INCLUDE_ROOTS[pre]) {
      const dir = root === "GEN" ? gen : `${pre}/${root.replace("VERSION", clang)}`;
      if (root === "GEN" && !gen || root.includes("VERSION") && !clang) continue;
      if (repo.set.has(dir + bare)) return dir + bare;
    }
    let best;
    for (const p of repo.set) if (p.startsWith(`${pre}/`) && p.endsWith(`/${bare}`) && (!best || p.length < best.length)) best = p;
    return best;
  }
  var columnOf = (at2) => at2.col === void 0 ? {} : { col: at2.col };
  async function follow(at2, from, apart) {
    let target2;
    if (at2.include) {
      const path = includeTarget(at2.name, from);
      if (!path) return;
      target2 = urlOf(path);
    } else {
      const where = { qual: at2.qual, path: from, line: at2.line };
      const defs = await getJSON("def", { name: at2.name, ...where, ...columnOf(at2) }).catch(() => []);
      const here2 = defs.find((d) => d.path === from && d.line === at2.line);
      const there = defs.find((d) => d !== here2), compiler = lessonFor(at2.name);
      if (!defs.length && compiler && view.file?.path === from) return pinLesson(compiler, at2.line, at2.col ?? 0);
      target2 = there && (!here2 || here2.decl && !there.decl) ? there.tq ? urlOf(...there.tq) : urlOf(there.path, there.line) : symbolURL(at2.name, where);
    }
    if (apart) {
      open(target2, "_blank");
      return;
    }
    remember2();
    history.pushState(null, "", target2);
    await route();
    if (!view.file || at2.include) return;
    view.word = at2.name;
    repaintMarks();
  }
  var press = null;
  function listenForLinks() {
    code.addEventListener("pointerdown", (e) => {
      if (e.button || closest(e, ".blame")) return;
      view.all = false;
      press = { x: e.clientX, y: e.clientY };
      view.selecting = true;
      hideCard();
    });
    code.addEventListener("mousedown", (e) => {
      if (e.button === 1) e.preventDefault();
    });
    code.addEventListener("auxclick", (e) => {
      if (e.button !== 1) return;
      const at2 = locate(e);
      if (!at2?.link || at2.name === void 0) return;
      e.preventDefault();
      hideCard();
      openRefs({ ...at2, name: at2.name }, reading().path);
    });
    addEventListener("pointerup", (e) => {
      view.selecting = false;
      if (!press) return;
      const moved = Math.abs(e.clientX - press.x) + Math.abs(e.clientY - press.y) > 4;
      press = null;
      if (moved || !(e.target instanceof Node) || !code.contains(e.target) || closest(e, "a, [data-fold]") || getSelection()?.isCollapsed === false) return;
      const at2 = locate(e);
      if (!at2) return;
      if (at2.gutter) {
        const start2 = e.shiftKey && view.range ? view.range[0] : at2.line;
        return go(reading().path, Math.min(start2, at2.line), { end: Math.max(start2, at2.line), top: scrollY });
      }
      if (e.shiftKey && at2.link && at2.name !== void 0) return openRefs({ ...at2, name: at2.name }, reading().path);
      const p = !at2.include ? pointAt(e) : null, taught2 = p && lessonAt(p.file, p.line, p.s, p.i);
      if (p && taught2 && isCompilerName(p.s.slice(taught2.col, taught2.col + taught2.len))) return pinLesson(taught2.lesson, p.line, taught2.col);
      if ((at2.link || at2.include) && at2.name !== void 0) return follow({ ...at2, name: at2.name }, reading().path, e.ctrlKey || e.metaKey);
      view.word = at2.name || "";
      repaintMarks();
    });
  }

  // src/reader/refs.tsx
  var refsOf = (at2, from) => getJSON("refs", { name: at2.name, qual: at2.qual, path: from, line: at2.line, ...columnOf(at2) }).catch(() => null);
  var same = (a, b) => !!a && a.path === b.path && a.line === b.line;
  function Snippet({ use, name }) {
    const m = new RegExp(`\\b${name.replace(/\W/g, "\\$&")}\\b`).exec(use.text);
    if (!m) return /* @__PURE__ */ jsx("code", { children: use.text });
    return /* @__PURE__ */ jsxs("code", { children: [
      use.text.slice(0, m.index),
      /* @__PURE__ */ jsx("b", { children: name }),
      use.text.slice(m.index + name.length)
    ] });
  }
  function Group({ path, uses, name, def }) {
    return /* @__PURE__ */ jsxs("div", { class: "refs-file", children: [
      /* @__PURE__ */ jsxs("a", { class: "refs-path", href: `/${path}`, "data-path": path, "data-line": "0", title: path, children: [
        /* @__PURE__ */ jsx(FileIcon, { path }),
        /* @__PURE__ */ jsx("span", { children: dirName(path).slice(0, -1) }),
        /* @__PURE__ */ jsx("strong", { children: baseName(path) }),
        /* @__PURE__ */ jsx("em", { children: uses.length })
      ] }),
      uses.map((u) => /* @__PURE__ */ jsxs("a", { class: "refs-use", href: `/${path}#L${u.line}`, "data-path": path, "data-line": u.line, "data-col": u.col, "data-how": u.how, children: [
        /* @__PURE__ */ jsx("span", { class: "refs-line", children: u.line }),
        /* @__PURE__ */ jsxs("span", { class: "refs-body", children: [
          /* @__PURE__ */ jsx("span", { class: "refs-within", children: same(def, u) ? "definição" : u.within || "fora de função" }),
          /* @__PURE__ */ jsxs("span", { class: "refs-code", children: [
            u.how === "write" && /* @__PURE__ */ jsx("i", { class: "refs-write", title: "escreve", children: "←" }),
            /* @__PURE__ */ jsx(Snippet, { use: u, name })
          ] })
        ] })
      ] }))
    ] });
  }
  function Section({ title: title2, uses, name, def, cls = "" }) {
    const files = /* @__PURE__ */ new Map();
    for (const u of uses) {
      const list = files.get(u.path);
      if (list) list.push(u);
      else files.set(u.path, [u]);
    }
    return /* @__PURE__ */ jsxs("section", { class: `refs-part ${cls}`, children: [
      /* @__PURE__ */ jsxs("h3", { children: [
        title2,
        /* @__PURE__ */ jsx("span", { children: uses.length })
      ] }),
      [...files].map(([path, list]) => /* @__PURE__ */ jsx(Group, { path, uses: list, name, def }))
    ] });
  }
  var Head = ({ label: label2, name }) => /* @__PURE__ */ jsxs("header", { class: "refs-head", children: [
    /* @__PURE__ */ jsxs("div", { children: [
      /* @__PURE__ */ jsx("small", { children: label2 }),
      /* @__PURE__ */ jsx("code", { children: name })
    ] }),
    /* @__PURE__ */ jsx("button", { type: "button", class: "refs-close", title: "Fechar (Esc)", "aria-label": "Fechar referências", children: /* @__PURE__ */ jsx("svg", { "aria-hidden": "true", viewBox: "0 0 16 16", children: /* @__PURE__ */ jsx("path", { d: "M4 4l8 8M12 4l-8 8" }) }) })
  ] });
  var HOW2 = [
    ["", "Todos"],
    ["write", "Escritas"],
    ["read", "Leituras"],
    ["call", "Chamadas"]
  ];
  function Filters({ uses }) {
    if (!uses.some((u) => u.how)) return null;
    const count2 = (how) => how ? uses.filter((u) => u.how === how).length : uses.length;
    return /* @__PURE__ */ jsx("nav", { class: "refs-how", "aria-label": "Filtrar usos", children: HOW2.filter(([how]) => !how || how !== "call" || count2(how)).map(([how, label2]) => /* @__PURE__ */ jsxs("button", { type: "button", "data-how": how, "aria-pressed": how ? "false" : "true", disabled: !!how && !count2(how), children: [
      label2,
      /* @__PURE__ */ jsx("span", { children: count2(how) })
    ] })) });
  }
  function showOnly(host, how) {
    for (const b of host.querySelectorAll(".refs-how button")) b.setAttribute("aria-pressed", String(b.dataset.how === how));
    for (const part of host.querySelectorAll(".refs-part:not(.refs-overrides)")) {
      let shown2 = 0;
      for (const file of part.querySelectorAll(".refs-file")) {
        let here2 = 0;
        for (const use of file.querySelectorAll(".refs-use")) {
          use.hidden = !!how && use.dataset.how !== how;
          if (!use.hidden) here2++;
        }
        file.hidden = !here2;
        file.querySelector(".refs-path em").textContent = String(here2);
        shown2 += here2;
      }
      part.querySelector("h3 span").textContent = String(shown2);
    }
  }
  function Panel2({ name, refs }) {
    const calls = refs?.uses ?? [];
    return /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsx(Head, { label: "Referências", name }),
      /* @__PURE__ */ jsx("div", { class: "refs-list", children: !refs ? /* @__PURE__ */ jsx("p", { class: "refs-none", children: "O índice exato não conhece este nome." }) : /* @__PURE__ */ jsxs(Fragment, { children: [
        /* @__PURE__ */ jsx(Filters, { uses: calls }),
        refs.overrides.length ? /* @__PURE__ */ jsx(Section, { title: "Sobrescrito em", uses: refs.overrides, name, def: null, cls: "refs-overrides" }) : null,
        /* @__PURE__ */ jsx(Section, { title: calls.some((u) => u.how && u.how !== "call") ? "Usado em" : "Chamado em", uses: calls, name, def: refs.def }),
        refs.total > calls.length ? /* @__PURE__ */ jsxs("p", { class: "refs-more", children: [
          "Mostrando ",
          calls.length.toLocaleString("pt-BR"),
          " de ",
          refs.total.toLocaleString("pt-BR"),
          " usos."
        ] }) : null
      ] }) })
    ] });
  }
  var asked2 = 0;
  var SIDES = ["refs", "calls", "log"];
  var refsOpen = () => SIDES.some((id) => !$(id).hidden);
  function closeRefs() {
    asked2++;
    for (const id of SIDES) $(id).hidden = true;
    $("file").classList.remove("referring", "wide");
  }
  function openSide(which) {
    asked2++;
    for (const id of SIDES) $(id).hidden = id !== which;
    $("file").classList.add("referring");
    $("file").classList.remove("wide");
  }
  async function openPanel(asking3, draw3) {
    openSide("refs");
    const n = asked2, host = $("refs");
    host.setAttribute("aria-busy", "true");
    const data = await asking3;
    if (n !== asked2) return;
    host.removeAttribute("aria-busy");
    host.replaceChildren(draw3(data));
    host.querySelector(".refs-list").scrollTop = 0;
  }
  var openRefs = (at2, from, known3) => openPanel(known3 !== void 0 ? known3 : refsOf(at2, from), (refs) => /* @__PURE__ */ jsx(Panel2, { name: at2.name, refs }));
  var lineageOf = (at2, from) => getJSON("family", { name: at2.name, qual: at2.qual, path: from, line: at2.line, ...columnOf(at2) }).catch(() => null);
  var openLineage = (at2, from, known3) => openPanel(known3 !== void 0 ? known3 : lineageOf(at2, from), (lineage) => /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsx(Head, { label: "Hierarquia", name: lineage?.class.name ?? at2.name }),
    /* @__PURE__ */ jsx("div", { class: "refs-list", children: lineage ? /* @__PURE__ */ jsx(LineageView, { lineage }) : /* @__PURE__ */ jsxs("p", { class: "refs-none", children: [
      "Não achei a classe ",
      at2.name,
      "."
    ] }) })
  ] }));
  function listenToRefs() {
    $("refs").addEventListener("click", (e) => {
      const how = e.target.closest(".refs-how button");
      if (how) return showOnly($("refs"), how.dataset.how ?? "");
      const t = e.target;
      if (t.closest(".refs-close")) return closeRefs();
      const a = t.closest("a[data-path]");
      if (t.closest("summary") && !t.closest("a")) return;
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
      e.preventDefault();
      $("refs").querySelector(".on")?.classList.remove("on");
      a.classList.add("on");
      const line = +a.dataset.line;
      const name = $("refs").querySelector(".refs-head code")?.textContent ?? "";
      go(a.dataset.path, line, a.dataset.col ? { col: +a.dataset.col } : {}).then(() => {
        if (!line || !view.file) return;
        view.word = name;
        repaintMarks();
      });
    });
  }

  // src/reader/log.tsx
  var PAGE = 100;
  var RELATIVE = new Intl.RelativeTimeFormat("pt-BR", { numeric: "auto" });
  var DAY2 = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", year: "numeric" });
  var STEPS = [
    ["year", 31536e3],
    ["month", 2592e3],
    ["week", 604800],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60]
  ];
  function ago(time) {
    const s = time - Date.now() / 1e3;
    for (const [unit, size2] of STEPS) if (Math.abs(s) >= size2) return RELATIVE.format(Math.round(s / size2), unit);
    return "agora";
  }
  var state2 = null;
  var asked3 = 0;
  var KEYWORDS = new Set(
    "alignas alignof auto bool break case catch char class const constexpr consteval constinit continue decltype default delete do double else enum explicit extern false final float for friend goto if inline int long mutable namespace new noexcept nullptr operator override private protected public return short signed sizeof static static_assert static_cast struct switch template this throw true try typedef typename union unsigned using virtual void volatile while macro builtin transitioning extends implicit javascript label otherwise typeswitch let".split(
      " "
    )
  );
  function tint(line) {
    let out = "", i = 0;
    const push = (text, cls) => {
      out += cls ? `<i class="${cls}">${escapeHTML(text)}</i>` : escapeHTML(text);
    };
    while (i < line.length) {
      const rest = line.slice(i);
      let m;
      if (rest.startsWith("//")) {
        push(rest, "t3");
        break;
      }
      if (m = /^\/\*.*?(\*\/|$)/.exec(rest)) {
        push(m[0], "t3");
        i += m[0].length;
        continue;
      }
      if (m = /^"(?:[^"\\]|\\.)*"?|^'(?:[^'\\]|\\.)*'?/.exec(rest)) {
        push(m[0], "t2");
        i += m[0].length;
        continue;
      }
      if ((m = /^#\s*\w+/.exec(rest)) && !line.slice(0, i).trim()) {
        push(m[0], "t5");
        i += m[0].length;
        continue;
      }
      if (m = /^\d[\w.']*/.exec(rest)) {
        push(m[0], "t4");
        i += m[0].length;
        continue;
      }
      if (m = /^[A-Za-z_]\w*/.exec(rest)) {
        const w = m[0];
        push(w, KEYWORDS.has(w) ? "t1" : /^k[A-Z]/.test(w) ? "t9" : /^[A-Z][A-Z0-9_]{2,}$/.test(w) ? "t8" : /^\s*\(/.test(rest.slice(w.length)) ? "t7" : /^[A-Z]/.test(w) ? "t6" : void 0);
        i += w.length;
        continue;
      }
      push(line[i]);
      i++;
    }
    return out;
  }
  function diffHTML(text) {
    let html = "", a = 0, b = 0, started = false;
    for (const line of text.split("\n")) {
      const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(line);
      if (hunk) {
        a = +hunk[1];
        b = +hunk[2];
        started = true;
        html += `<div class="diff-hunk"><span></span><span></span><code>${escapeHTML(hunk[3].trim() || "…")}</code></div>`;
        continue;
      }
      if (!started || line.startsWith("\\")) continue;
      const sign = line[0], body = tint(line.slice(1));
      if (sign === "+") html += `<a class="diff-line add" data-line="${b}"><span></span><span>${b++}</span><code>${body}</code></a>`;
      else if (sign === "-") html += `<a class="diff-line del" data-line="${b}"><span>${a++}</span><span></span><code>${body}</code></a>`;
      else if (sign === " " || line === "") html += `<a class="diff-line" data-line="${b}"><span>${a++}</span><span>${b++}</span><code>${body}</code></a>`;
    }
    return html || '<p class="refs-none">Este commit não muda o conteúdo do arquivo.</p>';
  }
  function Row({ c, most }) {
    const scale = (n) => `${Math.max(n ? 2 : 0, Math.round(n / most * 48))}px`;
    return /* @__PURE__ */ jsxs("a", { class: `log-row${state2?.chosen === c.hash ? " on" : ""}`, href: c.review || commitURL(c.hash, c.path), "data-hash": c.hash, children: [
      /* @__PURE__ */ jsxs("span", { class: "log-top", children: [
        /* @__PURE__ */ jsx("time", { title: DAY2.format(c.time * 1e3), children: ago(c.time) }),
        /* @__PURE__ */ jsxs("span", { class: "log-size", children: [
          /* @__PURE__ */ jsxs("ins", { children: [
            "+",
            c.added
          ] }),
          /* @__PURE__ */ jsxs("del", { children: [
            "−",
            c.removed
          ] }),
          /* @__PURE__ */ jsx("i", { style: `width:${scale(c.added)}`, class: "add" }),
          /* @__PURE__ */ jsx("i", { style: `width:${scale(c.removed)}`, class: "del" })
        ] })
      ] }),
      /* @__PURE__ */ jsx("span", { class: "log-sum", children: c.summary }),
      /* @__PURE__ */ jsxs("span", { class: "log-by", children: [
        c.author,
        c.path !== state2?.path && /* @__PURE__ */ jsxs("em", { children: [
          " · como ",
          c.path.split("/").pop()
        ] })
      ] })
    ] });
  }
  function drawList() {
    const s = state2, list = $("log").querySelector(".log-list");
    if (!s || !list) return;
    const most = Math.max(1, ...s.changes.map((c) => Math.max(c.added, c.removed)));
    list.replaceChildren(
      /* @__PURE__ */ jsxs(Fragment, { children: [
        s.changes.map((c) => /* @__PURE__ */ jsx(Row, { c, most })),
        s.loading && /* @__PURE__ */ jsx("p", { class: "calls-note calls-wait", children: "Carregando…" }),
        s.done && !s.changes.length && /* @__PURE__ */ jsx("p", { class: "refs-none", children: "Nenhum commit encontrado para este arquivo." })
      ] })
    );
  }
  async function more() {
    const s = state2;
    if (!s || s.loading || s.done) return;
    s.loading = true;
    const n = asked3, scroll = $("log").querySelector(".log-list")?.scrollTop ?? 0;
    drawList();
    const page2 = await getJSON("log", { path: s.path, skip: s.changes.length }).catch(() => null);
    if (n !== asked3 || state2 !== s) return;
    s.loading = false;
    if (!page2) s.done = true;
    else {
      s.changes.push(...page2);
      s.done = page2.length < PAGE;
    }
    drawList();
    const list = $("log").querySelector(".log-list");
    if (list) list.scrollTop = scroll;
  }
  async function showDiff(c) {
    const s = state2, host = $("log");
    s.chosen = c.hash;
    $("file").classList.add("wide");
    host.querySelector(".log-diff")?.remove();
    const pane = /* @__PURE__ */ jsxs("section", { class: "log-diff", "aria-busy": "true", children: [
      /* @__PURE__ */ jsxs("header", { class: "log-diff-head", children: [
        /* @__PURE__ */ jsx("button", { type: "button", class: "log-back", "aria-label": "Voltar para a lista", children: "←" }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("strong", { children: c.summary }),
          /* @__PURE__ */ jsxs("span", { children: [
            c.author,
            " · ",
            DAY2.format(c.time * 1e3),
            " · ",
            /* @__PURE__ */ jsx("code", { children: c.hash.slice(0, 11) })
          ] })
        ] }),
        /* @__PURE__ */ jsx("a", { class: "log-open", href: `${urlOf(c.path)}?rev=${c.hash}`, title: "Abrir o arquivo como ficou neste commit", children: "Abrir nesta versão" }),
        c.review && /* @__PURE__ */ jsx("a", { href: c.review, target: "_blank", rel: "noreferrer", children: "Gerrit" })
      ] }),
      /* @__PURE__ */ jsx("div", { class: "log-diff-body refs-list", children: /* @__PURE__ */ jsx("p", { class: "calls-note calls-wait", children: "Carregando o diff…" }) })
    ] });
    host.append(pane);
    drawList();
    const n = asked3;
    const text = await fetch(`/api/diff?path=${encodeURIComponent(c.path)}&hash=${c.hash}`).then((r) => r.ok ? r.text() : null).catch(() => null);
    if (n !== asked3 || state2?.chosen !== c.hash || !pane.isConnected) return;
    pane.removeAttribute("aria-busy");
    pane.querySelector(".log-diff-body").innerHTML = text === null ? '<p class="refs-none">Não consegui abrir o diff.</p>' : diffHTML(text);
  }
  function back() {
    if (!state2) return;
    state2.chosen = "";
    $("log").querySelector(".log-diff")?.remove();
    $("file").classList.remove("wide");
    drawList();
  }
  function openLog() {
    const file = view.file;
    if (!file) return;
    openSide("log");
    asked3++;
    state2 = { path: file.path, changes: [], done: false, loading: false, chosen: "" };
    $("log").replaceChildren(
      /* @__PURE__ */ jsxs(Fragment, { children: [
        /* @__PURE__ */ jsx(Head, { label: "Commits deste arquivo", name: file.path.split("/").pop() }),
        /* @__PURE__ */ jsx("div", { class: "log-list refs-list" })
      ] })
    );
    more();
  }
  var toggleLog = () => !$("log").hidden ? closeRefs() : openLog();
  function listenToLog() {
    const host = $("log");
    host.addEventListener("click", (e) => {
      const t = e.target;
      if (t.closest(".refs-close")) return closeRefs();
      if (t.closest(".log-back")) return back();
      const row = t.closest(".log-row");
      if (row && state2 && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        const c = state2.changes.find((x) => x.hash === row.dataset.hash);
        return c && showDiff(c);
      }
      const line = t.closest(".diff-line");
      if (line && state2) {
        for (const x of host.querySelectorAll(".diff-line.on")) x.classList.remove("on");
        line.classList.add("on");
        go(state2.path, Math.max(1, +line.dataset.line));
      }
    });
    host.addEventListener(
      "scroll",
      (e) => {
        const list = e.target;
        if (list.classList?.contains("log-list") && list.scrollTop + list.clientHeight > list.scrollHeight - 400) more();
      },
      true
    );
    host.addEventListener("keydown", (e) => {
      if (e.key === "Backspace" && state2?.chosen && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        back();
      }
    });
  }

  // src/reader/rev.tsx
  var DAY3 = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", year: "numeric" });
  var PAGES = 5;
  var shown = "";
  async function find(path, rev) {
    for (let page2 = 0; page2 < PAGES; page2++) {
      const list = await getJSON("log", { path, skip: page2 * 100 }).catch(() => null);
      if (!list?.length) return null;
      const hit = list.find((c) => c.hash.startsWith(rev) || rev.startsWith(c.hash));
      if (hit) return hit;
      if (list.length < 100) return null;
    }
    return null;
  }
  var currentLine = () => view.range?.[0] ?? topLine();
  function drawRev(file) {
    const bar = $("rev-bar");
    if (!file.rev) {
      bar.hidden = true;
      shown = "";
      return;
    }
    const rev = file.rev, key = `${file.path}@${rev}`;
    if (shown === key && !bar.hidden) return;
    shown = key;
    bar.hidden = false;
    bar.replaceChildren(
      /* @__PURE__ */ jsxs(Fragment, { children: [
        /* @__PURE__ */ jsx("span", { class: "rev-tag", children: "Versão antiga" }),
        /* @__PURE__ */ jsx("code", { title: rev, children: rev.slice(0, 11) }),
        /* @__PURE__ */ jsx("span", { class: "rev-sum", children: "…" }),
        /* @__PURE__ */ jsx("span", { class: "rev-note", title: "O texto é desta versão, mas os nomes levam às definições do código atual.", children: "links seguem o código atual" }),
        /* @__PURE__ */ jsx(
          "a",
          {
            class: "rev-now",
            href: urlOf(file.path),
            onClick: (e) => {
              e.preventDefault();
              e.stopPropagation();
              go(file.path, currentLine(), { rev: "" });
            },
            children: "ver versão atual"
          }
        )
      ] })
    );
    find(file.path, rev).then((c) => {
      if (shown !== key) return;
      const sum = bar.querySelector(".rev-sum");
      if (!c) {
        sum.textContent = "";
        return;
      }
      sum.replaceChildren(
        /* @__PURE__ */ jsxs(Fragment, { children: [
          /* @__PURE__ */ jsx("b", { children: c.summary }),
          /* @__PURE__ */ jsxs("time", { title: DAY3.format(c.time * 1e3), children: [
            " · ",
            DAY3.format(c.time * 1e3),
            " (",
            ago(c.time),
            ")"
          ] })
        ] })
      );
    });
  }

  // src/data/copy.ts
  var COPY = {
    v8: {
      home: "Uma expressão de JavaScript passa pelo parser, pelo Ignition e pelos compiladores do V8. Escolha uma e leia o trecho real de cada etapa.",
      index: "As instruções que o Ignition executa. Cada uma leva à implementação dela em todos os compiladores.",
      subject: "O bytecode aqui é ",
      usual: (name) => !/^(Star\d|DebugBreak|Wide|ExtraWide|Illegal)/.test(name),
      artWords: "Ldar Star Add Return "
    },
    linux: {
      home: "Uma chamada de sistema sai do programa, passa pela tabela do x86 e atravessa as camadas do kernel. Escolha uma e leia o trecho real de cada etapa.",
      index: "As chamadas de sistema que o kernel oferece. Cada uma leva do número na tabela até a função que faz o trabalho.",
      subject: "A syscall aqui é ",
      usual: (name) => /^sys_[a-z]/.test(name) && !/^sys_(32|64)_/.test(name),
      artWords: "read write openat mmap clone "
    }
  };

  // src/data/stages.ts
  var V8_STAGES = [
    ["Parsing", "Do texto à AST e aos escopos", ["src/parsing/scanner.h", "src/parsing/preparser.h", "src/parsing/parser-base.h", "src/parsing/parser.cc", "src/ast/ast.h", "src/ast/scopes.cc"]],
    [
      "Ignition",
      "Gera e interpreta bytecode",
      ["src/interpreter/bytecodes.h", "src/interpreter/bytecode-generator.cc", "src/interpreter/bytecode-array-builder.cc", "src/interpreter/interpreter-generator.cc"]
    ],
    [
      "Sparkplug",
      "Código nativo direto do bytecode",
      ["src/baseline/baseline-compiler.cc", "src/baseline/baseline-batch-compiler.cc", "src/baseline/baseline.cc", "src/baseline/bytecode-offset-iterator.cc"]
    ],
    [
      "Maglev",
      "SSA rápido, guiado por feedback",
      [
        "src/maglev/maglev-graph-builder.cc",
        "src/maglev/maglev-ir.h",
        "src/maglev/maglev-ir.cc",
        "src/maglev/maglev-compiler.cc",
        "src/maglev/maglev-regalloc.cc",
        "src/maglev/maglev-code-generator.cc"
      ]
    ],
    [
      "TurboFan",
      "Otimização pesada, com Turboshaft",
      [
        "src/compiler/pipeline.cc",
        "src/compiler/js-call-reducer.cc",
        "src/compiler/js-native-context-specialization.cc",
        "src/compiler/turboshaft/operations.h",
        "src/compiler/turboshaft/assembler.h",
        "src/compiler/turboshaft/turbolev-graph-builder.cc"
      ]
    ],
    ["Objetos", "Maps, propriedades e elementos", ["src/objects/map.h", "src/objects/js-objects.h", "src/objects/js-function.h", "src/objects/shared-function-info.h", "src/objects/elements.cc"]],
    ["Feedback e ICs", "O que o código aprende rodando", ["src/objects/feedback-vector.h", "src/ic/ic.cc", "src/ic/accessor-assembler.cc", "src/execution/tiering-manager.cc"]],
    [
      "Builtins",
      "Torque, CSA e runtime em C++",
      ["src/builtins/base.tq", "src/builtins/builtins-definitions.h", "src/builtins/array-map.tq", "src/codegen/code-stub-assembler.cc", "src/runtime/runtime.h"]
    ],
    ["Heap", "Alocação e coleta de lixo", ["src/heap/heap.cc", "src/heap/scavenger.cc", "src/heap/mark-compact.cc", "src/heap/concurrent-marking.cc"]],
    ["Deoptimizer", "A volta para o bytecode", ["src/deoptimizer/deoptimizer.cc", "src/deoptimizer/translated-state.cc", "src/deoptimizer/deoptimize-reason.h"]]
  ];
  var V8_FAMILIES = [
    ["Saltos e controle", /^(Jump|Switch|Return|Throw|ReThrow|Suspend|Resume|Abort|ForIn|ForOf|SetPendingMessage|GetIterator)/],
    ["Chamadas", /^(Call|Construct|Invoke|TailCall|FindNonDefault|GetSuper)/],
    ["Criação", /^(Create|Clone|GetTemplate|PushContext|PopContext)/],
    ["Propriedades", /Property|Keyed|Named|Global|Lookup|InArrayLiteral|Element/],
    ["Carregar e guardar", /^(Lda|Sta|Ldar|Star|Mov|LdaModule|StaModule)/],
    ["Testes e conversões", /^(Test|To[A-Z]|TypeOf|LogicalNot)/],
    ["Aritmética e bits", /^(Add|Sub|Mul|Div|Mod|Exp|Bitwise|Shift|Inc|Dec|Negate)/],
    ["Outros", /./]
  ];
  var V8_KNOWN_AS = {
    "src/interpreter": "Ignition",
    "src/baseline": "Sparkplug",
    "src/compiler": "TurboFan",
    "src/ic": "inline caches",
    "src/heap": "coleta de lixo",
    out: "arquivos gerados no build"
  };
  var V8_JOURNEYS = [
    ["pessoa.nome", "GetNamedProperty"],
    ["lista[i]", "GetKeyedProperty"],
    ["a + b", "Add"],
    ["a === b", "TestEqualStrict"],
    ["fn(x)", "CallUndefinedReceiver1"],
    ["{ x: 1 }", "CreateObjectLiteral"]
  ];
  var V8_TIERS = {
    Declaração: "O bytecode e os operandos que ele recebe.",
    Emissão: "Onde a árvore de sintaxe vira este bytecode.",
    Ignition: "O interpretador, a primeira vez que o código roda.",
    Sparkplug: "Traduz o bytecode direto para código de máquina, sem otimizar.",
    Maglev: "Otimiza rápido, usando os tipos já observados.",
    TurboFan: "Otimiza a fundo o código mais quente."
  };
  var V8_SECTIONS = [
    ["Compilação", ["parsing", "ast", "interpreter", "baseline", "maglev", "compiler", "compiler/turboshaft", "codegen", "compiler-dispatcher", "deoptimizer"]],
    ["Execução e memória", ["execution", "objects", "ic", "builtins", "runtime", "heap", "handles", "roots", "snapshot"]],
    ["Recursos da linguagem", ["regexp", "strings", "numbers", "bigint", "date", "json", "wasm", "torque"]]
  ];
  var V8_RAIL = [
    ["scan", "Parsing", "src/parsing"],
    ["flame", "Ignition", "src/interpreter"],
    ["plug", "Sparkplug", "src/baseline"],
    ["train", "Maglev", "src/maglev"],
    ["fan", "TurboFan", "src/compiler"],
    ["shaft", "Turboshaft", "src/compiler/turboshaft"],
    ["back", "Deoptimizer", "src/deoptimizer"],
    ["cube", "Objetos", "src/objects"],
    ["slots", "Inline caches", "src/ic"],
    ["nut", "Builtins", "src/builtins"],
    ["heap", "Heap", "src/heap"]
  ];
  var stages = (name, list) => list.map(([a, b, files]) => [a, b, files.map((f) => under(name, f))]);
  var rail = (name, list) => list.map(([a, b, dir]) => [a, b, under(name, dir)]);
  var STAGES_OF = { v8: stages("v8", V8_STAGES), linux: stages("linux", LINUX_STAGES) };
  var STAGES = [...STAGES_OF.v8, ...STAGES_OF.linux];
  var FAMILIES_OF = { v8: V8_FAMILIES, linux: LINUX_FAMILIES };
  var KNOWN_AS = { ...underKeys("v8", V8_KNOWN_AS), ...underKeys("linux", LINUX_KNOWN_AS), v8: "o motor de JavaScript", linux: "o kernel" };
  var journeys = (project, list) => list.map(([code2, name]) => [code2, name, project]);
  var JOURNEYS = [...journeys("v8", V8_JOURNEYS), ...journeys("linux", LINUX_JOURNEYS)];
  var TIERS_OF = { v8: V8_TIERS, linux: LINUX_TIERS };
  var tiersFor = (path) => TIERS_OF[projectOf(path).name];
  var SECTIONS = [...V8_SECTIONS, ...LINUX_SECTIONS];
  var RAIL_OF = { v8: rail("v8", V8_RAIL), linux: rail("linux", LINUX_RAIL) };

  // src/data/essentials.ts
  var V8_ESSENTIALS = {
    "src/parsing": [
      ["parser.cc", "Monta a AST a partir dos tokens"],
      ["parser-base.h", "A gramática, comum ao parser e ao preparser"],
      ["scanner.cc", "Transforma o texto em tokens"],
      ["preparser.cc", "Passa rápido pelas funções que ainda não rodaram"],
      ["parsing.cc", "Ponto de entrada da análise"]
    ],
    "src/ast": [
      ["ast.h", "Todos os nós da árvore sintática"],
      ["scopes.cc", "Resolve variáveis e decide onde cada uma vive"],
      ["ast-value-factory.h", "Strings e constantes usadas pela AST"],
      ["variables.h", "O que o V8 sabe sobre cada variável"]
    ],
    "src/interpreter": [
      ["bytecode-generator.cc", "Percorre a AST e gera o bytecode"],
      ["bytecodes.h", "A lista de todos os bytecodes"],
      ["interpreter-generator.cc", "O que cada bytecode faz ao rodar"],
      ["bytecode-array-builder.cc", "Escreve as instruções uma a uma"],
      ["interpreter-assembler.cc", "As peças usadas pelos handlers"],
      ["interpreter.cc", "Liga a geração de bytecode ao resto do V8"]
    ],
    "src/baseline": [
      ["baseline-compiler.cc", "Traduz cada bytecode para código nativo"],
      ["baseline-batch-compiler.cc", "Junta funções para compilar em lote"],
      ["baseline.cc", "Ponto de entrada do Sparkplug"]
    ],
    "src/maglev": [
      ["maglev-graph-builder.cc", "Lê o bytecode e o feedback e monta o grafo"],
      ["maglev-ir.h", "Todos os nós do grafo"],
      ["maglev-ir.cc", "O código de máquina que cada nó gera"],
      ["maglev-compiler.cc", "Coordena as fases da compilação"],
      ["maglev-graph-optimizer.cc", "Simplifica o grafo já montado"],
      ["maglev-regalloc.cc", "Escolhe os registradores"],
      ["maglev-code-generator.cc", "Emite o código final"]
    ],
    "src/compiler": [
      ["pipeline.cc", "A sequência de fases do TurboFan"],
      ["js-native-context-specialization.cc", "Usa o feedback para especializar acessos a propriedades"],
      ["js-call-reducer.cc", "Substitui chamadas a builtins conhecidos"],
      ["js-inlining.cc", "Coloca o corpo de uma função dentro de outra"],
      ["bytecode-graph-builder.cc", "Monta o grafo a partir do bytecode"],
      ["js-heap-broker.cc", "Leitura segura do heap durante a compilação"],
      ["simplified-lowering.cc", "Escolhe a representação de cada valor"]
    ],
    "src/compiler/turboshaft": [
      ["operations.h", "Todas as operações do grafo"],
      ["assembler.h", "Como as fases escrevem novas operações"],
      ["turbolev-graph-builder.cc", "Converte o grafo do Maglev para o Turboshaft"],
      ["graph.h", "A estrutura do grafo"],
      ["copying-phase.h", "A base das fases que reescrevem o grafo"],
      ["machine-optimization-reducer.h", "Simplificações no nível da máquina"]
    ],
    "src/codegen": [
      ["code-stub-assembler.cc", "A biblioteca usada para escrever builtins"],
      ["compiler.cc", "Decide quando e como compilar uma função"],
      ["macro-assembler.h", "Instruções de máquina em alto nível"],
      ["interface-descriptors.h", "Como os argumentos chegam a cada builtin"],
      ["assembler.h", "A base dos emissores de instruções"]
    ],
    "src/deoptimizer": [
      ["deoptimizer.cc", "Volta do código otimizado para o bytecode"],
      ["translated-state.cc", "Reconstrói os valores que o otimizador eliminou"],
      ["deoptimize-reason.h", "Todos os motivos para desotimizar"],
      ["frame-translation-builder.cc", "Grava como refazer cada frame"]
    ],
    "src/execution": [
      ["isolate.cc", "O estado de uma instância do V8"],
      ["tiering-manager.cc", "Decide quando uma função sobe de compilador"],
      ["frames.cc", "Percorre a pilha de chamadas"],
      ["execution.cc", "Entra em código JavaScript a partir do C++"],
      ["messages.cc", "Mensagens e pilhas de erro"],
      ["stack-guard.cc", "Interrupções e limite da pilha"]
    ],
    "src/objects": [
      ["map.h", "A forma de cada objeto (hidden class)"],
      ["js-objects.cc", "Propriedades e protótipos dos objetos JavaScript"],
      ["objects.cc", "Operações comuns a todos os objetos"],
      ["elements.cc", "Como os elementos de arrays são guardados"],
      ["lookup.cc", "Procura uma propriedade pela cadeia de protótipos"],
      ["feedback-vector.h", "O que o código aprende enquanto roda"],
      ["shared-function-info.h", "O que é comum a todas as closures de uma função"],
      ["js-function.h", "As funções JavaScript"]
    ],
    "src/ic": [
      ["ic.cc", "Aprende com cada acesso e instala o atalho"],
      ["accessor-assembler.cc", "O caminho rápido de leitura e escrita"],
      ["handler-configuration.h", "Como um atalho descreve onde está o valor"],
      ["stub-cache.cc", "Cache global para acessos muito variados"]
    ],
    "src/builtins": [
      ["builtins-definitions.h", "A lista de todos os builtins"],
      ["base.tq", "Tipos e funções básicas do Torque"],
      ["builtins-array-gen.cc", "Métodos de Array em CSA"],
      ["builtins-call-gen.cc", "Como as chamadas são feitas"],
      ["promise-abstract-operations.tq", "A base das promises"],
      ["setup-builtins-internal.cc", "Gera todos os builtins"]
    ],
    "src/runtime": [
      ["runtime.h", "A lista de funções do runtime"],
      ["runtime-compiler.cc", "Pedidos de compilação e desotimização"],
      ["runtime-object.cc", "Caminho lento das propriedades"],
      ["runtime-test.cc", "As funções % usadas nos testes"]
    ],
    "src/heap": [
      ["heap.cc", "Coordena a memória e as coletas"],
      ["scavenger.cc", "Coleta rápida dos objetos novos"],
      ["mark-compact.cc", "Coleta completa, com compactação"],
      ["incremental-marking.cc", "Divide a marcação em passos curtos"],
      ["concurrent-marking.cc", "Marca objetos em outras threads"],
      ["factory.cc", "Cria os objetos do heap"],
      ["heap-write-barrier.cc", "Avisa o coletor quando um ponteiro muda"]
    ],
    "src/handles": [
      ["handles.h", "Ponteiros seguros enquanto o coletor move objetos"],
      ["global-handles.cc", "Referências que sobrevivem ao escopo"]
    ],
    "src/snapshot": [
      ["snapshot.cc", "Carrega o heap inicial já pronto"],
      ["serializer.cc", "Transforma objetos em bytes"],
      ["deserializer.cc", "Refaz os objetos a partir dos bytes"],
      ["code-serializer.cc", "O cache de código"]
    ],
    "src/regexp": [
      ["regexp.cc", "Escolhe como executar cada expressão"],
      ["regexp-parser.cc", "Lê o padrão"],
      ["regexp-compiler.cc", "Transforma o padrão em código"],
      ["regexp-interpreter.cc", "Executa sem gerar código nativo"]
    ],
    "src/json": [
      ["json-parser.cc", "JSON.parse"],
      ["json-stringifier.cc", "JSON.stringify"]
    ],
    "src/wasm": [
      ["function-body-decoder-impl.h", "Valida e decodifica as funções"],
      ["module-decoder.cc", "Lê o arquivo .wasm"],
      ["wasm-engine.cc", "O estado global do WebAssembly"],
      ["module-compiler.cc", "Organiza a compilação dos módulos"],
      ["turboshaft-graph-interface.cc", "Leva o WebAssembly ao Turboshaft"],
      ["module-instantiate.cc", "Cria a instância com seus imports"]
    ],
    "src/torque": [
      ["torque-parser.cc", "A gramática do Torque"],
      ["implementation-visitor.cc", "Gera o C++ a partir do Torque"],
      ["torque-compiler.cc", "Ponto de entrada do compilador"]
    ],
    "src/api": [
      ["api.cc", "A implementação da API pública"],
      ["api-natives.cc", "Cria objetos a partir de templates"]
    ],
    "src/d8": [["d8.cc", "O shell de linha de comando"]],
    "src/debug": [
      ["debug.cc", "Breakpoints e execução passo a passo"],
      ["debug-interface.cc", "A API usada pelo DevTools"]
    ],
    "src/flags": [["flag-definitions.h", "A lista de todas as flags"]],
    "src/sandbox": [
      ["sandbox.cc", "Reserva a região isolada de memória"],
      ["external-pointer-table.h", "Ponteiros para fora da sandbox"],
      ["js-dispatch-table.h", "O código atual de cada função JavaScript"]
    ],
    "src/profiler": [
      ["cpu-profiler.cc", "O perfil de CPU"],
      ["heap-snapshot-generator.cc", "A foto do heap que o DevTools mostra"]
    ],
    "src/init": [
      ["bootstrapper.cc", "Cria os objetos globais do JavaScript"],
      ["v8.cc", "Liga e desliga o V8"]
    ],
    "src/numbers": [
      ["conversions.cc", "Converte entre números e texto"],
      ["math-random.cc", "Math.random"]
    ],
    "src/strings": [
      ["string-builder.cc", "Monta strings longas"],
      ["unicode.cc", "Codificação de texto"]
    ],
    "src/inspector": [
      ["v8-debugger-agent-impl.cc", "O depurador do DevTools"],
      ["v8-runtime-agent-impl.cc", "Avalia expressões pelo DevTools"],
      ["v8-inspector-impl.cc", "Ponto de entrada do inspector"]
    ],
    include: [
      ["v8-isolate.h", "A instância do V8 vista por quem a usa"],
      ["v8-local-handle.h", "As referências Local"],
      ["v8-object.h", "Objetos JavaScript em C++"],
      ["v8-template.h", "Expõe funções C++ ao JavaScript"],
      ["v8-script.h", "Compila e roda scripts"]
    ]
  };
  var ESSENTIALS = { ...underKeys("v8", V8_ESSENTIALS), ...underKeys("linux", LINUX_ESSENTIALS) };

  // src/ui/list.ts
  var List2 = class {
    constructor(host, height, draw3, pick3) {
      this.host = host;
      this.height = height;
      this.draw = draw3;
      this.pick = pick3;
      host.classList.add("list");
      host.tabIndex = 0;
      this.inner = host.appendChild(document.createElement("div"));
      host.addEventListener("scroll", () => this.render(), { passive: true });
      new ResizeObserver(() => this.render(true)).observe(host);
      host.addEventListener("click", (e) => {
        const i = this.indexOf(e.target);
        if (i >= 0) this.pick(this.items[i], e, i);
      });
      host.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          this.move(e.key === "ArrowDown" ? 1 : -1);
        } else if (e.key === "Enter" && this.items[this.active]) {
          this.pick(this.items[this.active], e, this.active);
        }
      });
    }
    host;
    height;
    draw;
    pick;
    items = [];
    active = -1;
    from = 0;
    to = 0;
    inner;
    pad;
    indexOf(el) {
      const row = closest(el instanceof Element ? el : null, ".row");
      return row ? +row.dataset.i : -1;
    }
    set(items, active = -1, keepScroll = false) {
      this.items = items;
      this.active = active;
      this.inner.style.height = `${items.length * this.height}px`;
      if (!keepScroll) this.host.scrollTop = 0;
      this.render(true);
    }
    render(force = false) {
      const h = this.host.clientHeight;
      if (!h) return;
      const from = Math.max(0, Math.floor(this.host.scrollTop / this.height) - 8);
      const to = Math.min(this.items.length, Math.ceil((this.host.scrollTop + h) / this.height) + 8);
      if (!force && from === this.from && to === this.to) return;
      this.from = from;
      this.to = to;
      let html = "";
      for (let i = from; i < to; i++) {
        const [cls, body, title2] = this.draw(this.items[i], i);
        html += `<div class="row ${cls}${i === this.active ? " on" : ""}" data-i="${i}" title="${escapeHTML(title2 || "")}" style="top:${i * this.height}px;height:${this.height}px">${body}</div>`;
      }
      this.inner.innerHTML = html;
    }
    move(d) {
      const i = this.active + d;
      if (!this.items[i]) return;
      this.activate(i);
    }
    activate(i, center = false) {
      this.active = i;
      const top = i * this.height, h = this.host.clientHeight, at2 = this.host.scrollTop, pad = this.pad?.(i) || 0;
      if (top < at2 + pad || top + this.height > at2 + h) {
        this.host.scrollTop = center ? top - h / 2 : top < at2 + pad ? top - pad : top + this.height - h;
      }
      this.render(true);
    }
  };

  // src/ui/names.tsx
  var TINTS = { cc: "cc", cpp: "cc", c: "cc", h: "h", tq: "tq" };
  var tintOf = (name) => TINTS[name.slice(name.lastIndexOf(".") + 1)] || "other";
  var extLinks = (files, but = "") => files.filter((f) => f[1] !== but).map(([ext, p]) => `<a class="ext-${tintOf(p)}" href="${urlOf(p)}">${ext}</a>`).join("");
  var tinted = (name) => {
    const dot = name.lastIndexOf(".");
    return dot > 0 ? `${escapeHTML(name.slice(0, dot))}<i class="ext-${tintOf(name)}">${escapeHTML(name.slice(dot))}</i>` : escapeHTML(name);
  };
  var prefixed = (label2, path) => {
    const prefix = `${baseName(dirName(path).slice(0, -1))}-`;
    return label2.startsWith(prefix) ? `<em>${escapeHTML(prefix)}</em>${tinted(label2.slice(prefix.length))}` : tinted(label2);
  };
  var Tinted = ({ name }) => {
    const dot = name.lastIndexOf(".");
    return dot > 0 ? /* @__PURE__ */ jsxs(Fragment, { children: [
      name.slice(0, dot),
      /* @__PURE__ */ jsx("i", { class: `ext-${tintOf(name)}`, children: name.slice(dot) })
    ] }) : /* @__PURE__ */ jsx(Fragment, { children: name });
  };
  var ExtLinks = ({ files, but = "" }) => /* @__PURE__ */ jsx(Fragment, { children: files.filter((f) => f[1] !== but).map(([ext, p]) => /* @__PURE__ */ jsx("a", { class: `ext-${tintOf(p)}`, href: urlOf(p), children: ext })) });

  // src/sidebar/Rail.tsx
  var rail2 = { path: "", dir: "", on: null, box: null };
  var cutOf = ([top, bottom]) => `inset(${top}px 0 ${$("spot").offsetHeight - bottom}px 0 round 10px)`;
  function pickStage(dir) {
    rail2.dir = dir;
    drawSide();
  }
  var indexOfHere = () => PROJECTS[here.value ?? "v8"];
  function drawSide() {
    const address = decodeURIComponent(location.pathname).slice(1);
    here.value = address ? ownerOf(address) ?? here.peek() : null;
    const path = decodeURIComponent(location.pathname).slice(1).replace(/\/$/, "").replace(/^v8\/src\/ast\b/, "v8/src/parsing");
    if (rail2.path !== path) {
      rail2.path = path;
      rail2.dir = "";
    }
    const stages2 = [...$("stages").children], all = $("all-bytecodes");
    const on = stages2.find((b) => rail2.dir ? b.dataset.dir === rail2.dir : within2(path, b.dataset.dir ?? "")) || (isIndexPage(path) ? all : null);
    for (const b of [...stages2, all]) {
      b.classList.toggle("here", b === on);
      if (b === on) b.setAttribute("aria-current", "true");
      else b.removeAttribute("aria-current");
    }
    const spot2 = $("spot"), was = rail2.on, from = rail2.box, to = on && [on.offsetTop, on.offsetTop + on.offsetHeight];
    rail2.on = on;
    rail2.box = to;
    spot2.style.opacity = on ? "1" : "0";
    if (!on || !to) return;
    const moving2 = spot2.getAnimations().length ? getComputedStyle(spot2).clipPath : "";
    spot2.style.clipPath = cutOf(to);
    if (was === on || calm.matches || !document.documentElement.classList.contains("lively")) return;
    for (const a of spot2.getAnimations()) a.cancel();
    if (from) {
      const down = to[0] > from[0], far = Math.min(1, Math.abs(to[0] - from[0]) / 400), duration = 380 + 160 * far;
      const reach = down ? [from[0] + (to[0] - from[0]) * 0.18, to[1] + 5] : [to[0] - 5, from[1] + (to[1] - from[1]) * 0.18];
      const settle = down ? [to[0] + 4, to[1] - 1] : [to[0] + 1, to[1] - 4];
      spot2.animate(
        [
          { clipPath: moving2 || cutOf(from), easing: "cubic-bezier(.5, 0, .2, 1)" },
          { clipPath: cutOf(reach), offset: 0.42, easing: "cubic-bezier(.4, 0, .1, 1)" },
          { clipPath: cutOf(settle), offset: 0.78, easing: "ease-out" },
          { clipPath: cutOf(to) }
        ],
        { duration }
      );
      const a = was ? stages2.indexOf(was) : -1, b = stages2.indexOf(on), step2 = Math.sign(b - a);
      if (a >= 0 && b >= 0)
        for (let k = a + step2, n = 1; k !== b; k += step2, n++) {
          stages2[k].firstElementChild?.animate(
            { color: ["var(--soft)", "#fff", "var(--soft)"], transform: ["none", `translateY(${step2 * 3}px)`, "none"] },
            { duration: 260, delay: duration * 0.34 * n / Math.abs(b - a), easing: "ease-out" }
          );
        }
    } else spot2.animate({ clipPath: [cutOf([(to[0] + to[1]) / 2, (to[0] + to[1]) / 2]), cutOf(to)] }, { duration: 260, easing: EASE });
    drawIcon(on.firstElementChild, from ? 150 : 40);
  }
  function drawIcon(svg, delay) {
    svg.animate({ transform: ["scale(.8)", "scale(1.1)", "none"] }, { duration: 420, delay, easing: "ease-out", fill: "backwards" });
    [...svg.querySelectorAll("path, circle, rect")].filter((x) => !x.matches(".solid, .dot")).forEach((x, i) => {
      const size2 = Math.ceil(x.getTotalLength()) + 1;
      x.animate(
        { strokeDasharray: [`${size2} ${size2}`, `${size2} ${size2}`], strokeDashoffset: [size2, 0] },
        { duration: 460, delay: delay + i * 45, easing: "cubic-bezier(.5, 0, .2, 1)", fill: "backwards" }
      );
    });
  }
  function openStage(dir) {
    if (!repo.dirs) return;
    if (!sideOpen.value) toggleSide();
    for (let i2 = dir.indexOf("/"); i2 > 0; i2 = dir.indexOf("/", i2 + 1)) opened.add(dir.slice(0, i2));
    opened.add(dir);
    drawTree();
    const i = tree.items.findIndex((x) => x.path === dir);
    tree.host.scrollTop = (i - tree.items[i].depth) * ROW;
    tree.render(true);
    pickStage(dir);
    if (calm.matches) return;
    for (const row of tree.inner.children) {
      const n = +row.dataset.i - i;
      if (n >= 0 && n < 30) row.animate({ opacity: [0, 1], transform: ["translateX(-14px)", "none"] }, { duration: 260, delay: n * 14, easing: EASE, fill: "backwards" });
    }
  }
  async function flipTheme(button) {
    const root = document.documentElement, r = button.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    await swap(() => {
      theme.value = theme.peek() === "dark" ? "light" : "dark";
    }, "theme");
    if (root.dataset.motion === "theme" && moving)
      moving.ready.then(
        () => root.animate(
          { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${Math.hypot(innerWidth, innerHeight)}px at ${x}px ${y}px)`] },
          { duration: 520, easing: "cubic-bezier(.4, 0, .2, 1)", pseudoElement: "::view-transition-new(root)" }
        )
      ).catch(() => {
      });
  }
  var Rail = () => /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsx("i", { id: "spot" }),
    /* @__PURE__ */ jsx("a", { id: "home", href: "/", "data-name": "Início", children: /* @__PURE__ */ jsxs("svg", { role: "img", "aria-label": "Início", viewBox: "0 0 16 16", children: [
      /* @__PURE__ */ jsx("path", { d: "M0 1h4v5H0zM12 1h4v5h-4zM2 6h4v4H2zM10 6h4v4h-4z" }),
      /* @__PURE__ */ jsx("path", { class: "tip", d: "M5 10h6v5H5z" })
    ] }) }),
    /* @__PURE__ */ jsx("button", { type: "button", id: "toggle", "data-name": "Arquivos (Ctrl B)", "aria-label": "Árvore de arquivos", "aria-pressed": sideOpen, onClick: toggleSide, children: /* @__PURE__ */ jsx(Icon, { name: "files" }) }),
    /* @__PURE__ */ jsx("div", { id: "stages", children: () => (here.value ? RAIL_OF[here.value] : []).map(([name, label2, dir]) => /* @__PURE__ */ jsx("button", { type: "button", "data-dir": dir, "data-name": label2, "aria-label": label2, onClick: () => openStage(dir), children: /* @__PURE__ */ jsx(Icon, { name }) })) }),
    /* @__PURE__ */ jsx("a", { id: "all-bytecodes", hidden: () => !here.value, href: () => `/${indexOfHere().indexPage}`, "data-name": () => indexOfHere().indexTitle, "aria-label": () => indexOfHere().indexTitle, children: /* @__PURE__ */ jsx(Icon, { name: "bytes" }) }),
    /* @__PURE__ */ jsx("a", { id: "lab", hidden: () => here.value !== "v8", href: "/run", "data-name": "Laboratório", "aria-label": "Laboratório", children: /* @__PURE__ */ jsx(Icon, { name: "play" }) }),
    /* @__PURE__ */ jsx(
      "button",
      {
        type: "button",
        id: "theme",
        "aria-label": () => theme.value === "dark" ? "Tema claro" : "Tema escuro",
        title: () => theme.value === "dark" ? "Tema claro" : "Tema escuro",
        onClick: (e) => flipTheme(e.currentTarget),
        children: /* @__PURE__ */ jsxs("svg", { "aria-hidden": "true", viewBox: "0 0 16 16", children: [
          /* @__PURE__ */ jsx("path", { d: "M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12z" }),
          /* @__PURE__ */ jsx("path", { d: "M8 2a6 6 0 0 1 0 12z", fill: "currentColor" })
        ] })
      }
    )
  ] });
  function mountRail() {
    mount($("rail"), /* @__PURE__ */ jsx(Rail, {}));
    effect(() => {
      document.documentElement.dataset.theme = theme.value;
      localStorage.look = theme.value;
    });
    addEventListener("resize", drawSide);
  }

  // src/sidebar/toggle.ts
  var EASE = "cubic-bezier(.2, .8, .2, 1)";
  function toggleSide() {
    const from = $("main").getBoundingClientRect().left;
    sideOpen.value = !sideOpen.peek();
    const shown2 = sideOpen.peek();
    if (innerWidth > 900) localStorage.side = shown2 ? "1" : "0";
    if (shown2 && tree.active >= 0) tree.activate(tree.active, true);
    drawSide();
    if (calm.matches) return;
    const by = from - $("main").getBoundingClientRect().left;
    if (by) $("main").animate({ transform: [`translateX(${by}px)`, "none"] }, { duration: 280, easing: EASE });
    if (shown2) $("side").animate({ transform: ["translateX(-28px)", "none"], opacity: [0, 1] }, { duration: 280, easing: EASE });
  }
  function followSide() {
    watch(sideOpen, (shown2) => document.documentElement.classList.toggle("side", shown2));
    $("shade").onclick = toggleSide;
  }

  // src/sidebar/tree.ts
  var opened = new Set(JSON.parse(sessionStorage.opened || "[]"));
  var ROW = 30;
  var CHEVRON = '<svg class="chevron" viewBox="0 0 16 16"><path d="M6 3.5 10.5 8 6 12.5"/></svg>';
  function markOf(x) {
    const { name, steps } = marked.peek(), mine = steps.filter((m2) => x.dir ? within2(m2.path, x.path) : x.files.some((f) => f[1] === m2.path));
    const m = mine.find((m2) => m2.label !== "Declaração" && m2.label !== "Emissão") || mine[0];
    return m && (!x.dir || x.path !== "v8/src" && !opened.has(x.path)) ? `<a class="mark" href="${urlOf(m.path, m.line)}" title="${escapeHTML(name)}, ${escapeHTML(m.label)}">${m.line}</a>` : "";
  }
  var essentialOf = (x) => x.essential ? x.files.map((f) => essentials.get(f[1])).find(Boolean) : void 0;
  var tree;
  var drawRow = (x, i) => {
    if (x.section) return ["section", `<div>${x.label}</div>`, ""];
    const near = !!x.depth && tree.active >= 0 && x.parent === tree.items[tree.active].parent;
    const guides = x.depth ? `<s${near ? ' class="near"' : ""} style="width:${x.depth * 16}px"></s>` : "", mark = markOf(x), pad = `style="padding-left:${6 + x.depth * 16}px"`;
    if (x.dir) {
      const open2 = opened.has(x.path);
      return [
        open2 ? "dir open" : "dir",
        `<div ${pad}>${CHEVRON}${icon(FOLDER_ICONS[x.path] || (open2 ? "unfolded" : "folder"))}<span>${escapeHTML(x.label)}</span><small>${x.path === LIFTED ? "em compiler" : KNOWN_AS[x.path] || ""}</small>${mark}</div>${guides}`,
        x.path
      ];
    }
    const many = x.files.length > 1, on = i === tree.active;
    return [
      x.edge ? "edge" : "",
      `<div ${pad}>${many ? icon("pair") : fileIcon(x.path)}<a href="${urlOf(x.path)}" tabindex="-1">${prefixed(on ? baseName(x.path) : x.label, x.path)}</a>${many ? `<small>${extLinks(x.files, on ? x.path : "")}</small>` : ""}${mark}</div>${guides}`,
      x.path + (essentialOf(x) ? `
${essentialOf(x).what}` : "")
    ];
  };
  var pickRow = (x, e) => {
    if (x.section) return;
    if (!x.dir) {
      if (e.type === "keydown") visit(urlOf(x.path));
      return;
    }
    if (closest(e, "a")) return;
    const arrow = closest(e, ".row")?.querySelector(".chevron")?.getBoundingClientRect(), at2 = e instanceof MouseEvent ? e.clientX : -1;
    const url = `/${x.path}/`;
    if (arrow && at2 > arrow.left - 4 && at2 < arrow.right + 4 || !dirs().has(x.path) || decodeURIComponent(location.pathname) === url) return toggleFolder(x);
    if (!opened.has(x.path)) toggleFolder(x);
    visit(url);
  };
  var trunkIs = "";
  var rowsOf2 = () => [...tree.inner.children];
  var itemOf = (row) => tree.items[+row.dataset.i];
  function toggleFolder(x) {
    const before = new Map(rowsOf2().map((row) => [itemOf(row).path || itemOf(row).label, row.offsetTop]));
    if (!opened.delete(x.path)) opened.add(x.path);
    drawTree();
    if (calm.matches) return;
    for (const row of rowsOf2()) {
      const y = itemOf(row), was = before.get(y.path || y.label);
      if (was === row.offsetTop) continue;
      row.animate(was === void 0 ? { opacity: [0, 1], transform: ["translateY(-10px)", "none"] } : { transform: [`translateY(${was - row.offsetTop}px)`, "none"] }, { duration: 220, easing: EASE });
    }
  }
  function drawTree() {
    if (!repo.dirs) return;
    sessionStorage.opened = JSON.stringify([...opened]);
    const all = repo.dirs, items = [];
    const folder = (path, label2, depth2, inner2) => {
      items.push({ path, label: label2, depth: depth2, dir: true, files: [], parent: -1 });
      if (opened.has(path)) inner2();
    };
    const walk = (path, depth2) => {
      const d = all.get(path);
      if (!d) return;
      const first = (name) => (a, b) => +(b === name) - +(a === name);
      const dirs2 = path === "v8" ? [...d.dirs].sort((a, b) => first("v8/src")(a, b) || first("v8/include")(a, b)) : d.dirs;
      const sub = (x, deep) => folder(x, baseName(x), deep, () => walk(x, deep + 1));
      if (path === "v8/src") {
        const left = new Set(dirs2);
        for (const [label2, names] of [...SECTIONS, ["Infraestrutura", null]]) {
          items.push({ section: true, label: label2, depth: depth2, path: "", files: [], parent: -1 });
          for (const x of names ? names.map((n) => `v8/src/${n}`).filter((x2) => left.has(x2) || x2 === LIFTED && all.has(x2)) : [...left]) {
            left.delete(x);
            sub(x, depth2);
          }
        }
      } else for (const x of dirs2) if (x !== LIFTED && !late(x)) sub(x, depth2);
      const list = inOrder(familiesOf(d.files.filter((f) => f === at.peek() || !HOUSEKEEPING.test(baseName(f)))));
      if (!byName() && path && !weights.has(d.files[0]) && !weighing.has(path)) weigh(path);
      list.forEach((x, i) => {
        const path2 = x.files.some((f) => f[1] === at.peek()) ? at.peek() : x.path;
        items.push({ ...x, path: path2, depth: depth2, parent: -1, edge: x.essential && list[i + 1] && !list[i + 1].essential });
      });
      if (path !== "v8/src") {
        for (const x of dirs2) if (late(x)) sub(x, depth2);
      }
    };
    walk("", 0);
    const last2 = [];
    items.forEach((x, i) => {
      x.parent = x.depth ? last2[x.depth - 1] : -1;
      last2[x.depth] = i;
    });
    tree.set(items, at.peek() ? items.findIndex((x) => x.path === at.peek()) : -1, true);
  }
  function revealInTree(path) {
    at.value = path;
    if (!repo.dirs) return;
    const parts = path.split("/");
    for (let i = 1; i < parts.length + +repo.dirs.has(path); i++) {
      const dir = parts.slice(0, i).join("/");
      if (within2(path, dir)) opened.add(dir);
    }
    drawTree();
    if (tree.active >= 0) tree.activate(tree.active, true);
  }
  var trails = /* @__PURE__ */ new Map();
  var tierTimer = 0;
  var asking = "";
  function markTiers(name) {
    if (name === asking) return;
    asking = name;
    clearTimeout(tierTimer);
    tierTimer = window.setTimeout(
      async () => {
        const steps = !name ? [] : trails.get(name) || await getJSON("symbol", { name }).then((s) => s.trail?.steps || []).catch(() => []);
        if (name) trails.set(name, steps);
        if (asking !== name) return;
        marked.value = { name, steps };
      },
      name ? 120 : 0
    );
  }
  function createTree() {
    tree = new List2($("tree"), ROW, drawRow, pickRow);
    const paintRows = tree.render.bind(tree);
    watch(marked, () => tree.render(true));
    tree.move = (d) => {
      let i = tree.active + d;
      if (tree.items[i]?.section) i += d;
      if (tree.items[i]) tree.activate(i);
    };
    tree.pad = (i) => tree.items[i].depth * ROW;
    $("tree").insertAdjacentHTML("afterbegin", '<div id="trunk"></div><div id="pill"></div>');
    tree.render = (force = false) => {
      paintRows(force);
      $("pill").style.opacity = tree.active < 0 ? "0" : "1";
      if (tree.active >= 0) $("pill").style.transform = `translateY(${tree.active * ROW + 1}px)`;
      const top = tree.host.scrollTop, rows = [];
      for (let k = 0; ; k++) {
        let i = Math.floor(top / ROW) + k;
        while (tree.items[i] && tree.items[i].depth > k) i = tree.items[i].parent;
        const x = tree.items[i];
        if (!x?.dir || x.depth !== k || !opened.has(x.path) || i * ROW >= top + k * ROW) break;
        rows.push(i);
      }
      if (!force && trunkIs === rows.join()) return;
      trunkIs = rows.join();
      $("trunk").innerHTML = rows.map((i, k) => {
        const [cls, body, title2] = tree.draw(tree.items[i], i);
        return `<div class="row ${cls}${i === tree.active ? " on" : ""}" data-i="${i}" title="${escapeHTML(title2 ?? "")}" style="top:${k * ROW}px;height:${ROW}px">${body}</div>`;
      }).join("");
    };
    $("tree").addEventListener("keydown", (e) => {
      const x = tree.items[tree.active];
      if (!x || e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      e.preventDefault();
      const open2 = x.dir && opened.has(x.path), path = x.path;
      if (e.key === "ArrowRight" ? x.dir && !open2 : open2) {
        toggleFolder(x);
        tree.activate(tree.items.findIndex((y) => y.path === path));
      } else if (e.key === "ArrowLeft" && x.parent >= 0) tree.activate(x.parent);
    });
  }

  // src/model/relevance.ts
  var essentials = new Map(
    Object.entries(ESSENTIALS).flatMap(([dir, list]) => list.map(([name, what], i) => [`${dir}/${name}`, { dir, name, what, i }]))
  );
  var essentialsOf = (dir) => (ESSENTIALS[dir] ?? []).map(([name, what]) => ({ path: `${dir}/${name}`, name, what })).filter((x) => repo.set.has(x.path));
  var ARCH = /^(arm|arm64|ia32|x64|riscv|loong64|mips64|ppc|s390)$/;
  var late = (path) => !byName() && ARCH.test(baseName(path));
  var weights = /* @__PURE__ */ new Map();
  var weighing = /* @__PURE__ */ new Map();
  async function gather(names, ask3, keep) {
    const r = await ask3("");
    if (r.total <= r.shown) return keep(r);
    const split = async (prefix, list) => {
      let size2 = prefix.length;
      while (list[0].length > size2 && list.every((name) => name[size2] === list[0][size2])) size2++;
      const next = Map.groupBy(list, (name) => name.slice(0, size2 + 1));
      await Promise.all(
        [...next].map(async ([start2, group]) => {
          const r2 = await ask3(start2);
          return r2.total <= r2.shown || start2.length > 24 || group.every((name) => name === start2) ? keep(r2) : split(start2, group);
        })
      );
    };
    await split("", names);
  }
  function weigh(dir) {
    const known3 = weighing.get(dir);
    if (known3) return known3;
    const files = repo.dirs?.get(dir)?.files;
    if (!files || !/^v8\/(src|include)(\/|$)/.test(dir)) return Promise.resolve();
    const names = files.map(baseName), uses = /* @__PURE__ */ new Map(), bodies2 = /* @__PURE__ */ new Map();
    const add = (map, path, n) => map.set(stemOf(path), (map.get(stemOf(path)) || 0) + n);
    const plain = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const work = Promise.all([
      gather(
        names,
        (start2) => getJSON("search", { q: `#include "${plain(`${inner(dir)}/${start2}`)}[^/"]*"`, re: true, case: true, path: "v8" }),
        (r) => {
          for (const f of r.files) for (const h of f.hits) add(uses, `v8/${/"([^"]+)"/.exec(h[3])?.[1] || ""}`, 1);
        }
      ),
      gather(
        names,
        (start2) => getJSON("search", { q: "^\\}", re: true, path: `${dir}/${start2}` }),
        (r) => {
          for (const f of r.files) if (dirName(f.path) === `${dir}/`) add(bodies2, f.path, f.hits.length);
        }
      )
    ]).then(() => {
      for (const path of files) {
        const stem = stemOf(path);
        weights.set(path, HOUSEKEEPING.test(baseName(path)) ? -1 : Math.log2(1 + (uses.get(stem) || 0)) + Math.log2(1 + (bodies2.get(stem) || 0)));
      }
      if (byName()) return;
      if (opened.has(dir)) drawTree();
      if (listing.peek() === dir) drawListing();
    }).catch(() => {
      weighing.delete(dir);
    });
    weighing.set(dir, work);
    return work;
  }
  var soon = (work, ms2) => Promise.race([work.then(() => true), new Promise((done) => setTimeout(done, ms2, false))]);
  var weightOf = (path) => {
    const e = essentials.get(path);
    return e ? 100 - e.i : weights.get(path) ?? 0;
  };
  function inOrder(families) {
    if (byName())
      return families.map((x) => [stemOf(x.path).toLowerCase(), x]).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0).map((x) => x[1]);
    const top = new Map(families.map((x) => [x, Math.max(...x.files.map((f) => weightOf(f[1])))]));
    return families.map((x, i) => ({ ...x, essential: top.get(x) > 50, rank: top.get(x), i })).sort((a, b) => a.rank === void 0 || b.rank === void 0 ? 0 : b.rank - a.rank || a.i - b.i);
  }

  // src/reader/map.ts
  var grown = 0;
  var growMap = () => {
    grown = calm.matches ? 0 : performance.now();
  };
  var mapInk = null;
  var mapAsked = 0;
  var mapLine = (x) => Math.min(reading().lines.length, 1 + Math.floor(x / $("map").clientWidth * reading().lines.length));
  var functionAt = (line) => view.file?.entries?.findLast((s) => s.line <= line && s.end >= line && s.end > s.line);
  function drawMap() {
    if (!mapAsked) mapAsked = requestAnimationFrame(paintMap);
  }
  function paintMap() {
    mapAsked = 0;
    const { file } = view, canvas2 = $("map");
    canvas2.hidden = !file;
    if (!file || !canvas2.clientWidth) return;
    const w = canvas2.clientWidth, h = canvas2.clientHeight, q = Math.min(devicePixelRatio, 2), n = file.lines.length;
    if (canvas2.width !== Math.round(w * q)) {
      canvas2.width = w * q;
      canvas2.height = h * q;
    }
    const bars = Math.min(n, Math.floor(w / 3)), step2 = w / bars;
    if (file.shape?.length !== bars) {
      file.shape = new Float32Array(bars);
      for (let i = 0; i < bars; i++) {
        const from = Math.floor(i * n / bars), to = Math.max(from + 1, Math.floor((i + 1) * n / bars));
        let sum = 0;
        for (let l = from; l < to; l++) sum += Math.min(80, (file.lines[l + 1] ?? file.text.length) - file.lines[l] - 1);
        file.shape[i] = Math.max(0, sum) / (to - from) / 80;
      }
      const shape = file.shape, sorted2 = shape.slice().sort(), low = sorted2[bars * 0.03 | 0], span = sorted2[bars * 0.98 | 0] - low || 1;
      file.shape = shape.map((v) => 0.08 + 0.92 * Math.min(1, Math.max(0, (v - low) / span)));
    }
    if (!mapInk) {
      const css = getComputedStyle(document.documentElement);
      mapInk = ["--edge", "--blue", "--accent", "--head", "--row", "--string"].map((v) => css.getPropertyValue(v).trim());
    }
    const g = canvas2.getContext("2d"), [rest, own, seen, name, band, hit] = mapInk;
    const top = Math.max(0, scrolled() / LINE), first = lineAtRow(file, Math.floor(top)) - 1 + top % 1, last2 = lineAtRow(file, Math.floor(top + (innerHeight - HEAD) / LINE)) - 1, now = functionAt(enclosing.peek()?.line ?? 0);
    g.setTransform(q, 0, 0, q, 0, 0);
    g.clearRect(0, 0, w, h);
    const age = grown ? performance.now() - grown : 1e4;
    if (age > 700) grown = 0;
    g.fillStyle = band;
    g.fillRect(first / n * w, 0, Math.max(3, (Math.min(n, last2) - first) / n * w), h);
    for (let i = 0; i < bars; i++) {
      const line = i * n / bars, next = (i + 1) * n / bars, ease = Math.min(1, Math.max(0, (age - i / bars * 280) / 400)), tall = Math.max(1, file.shape[i] * (h - 2) * (1 - (1 - ease) ** 3));
      g.fillStyle = next > first && line < last2 ? seen : now && next >= now.line && line < now.end ? own : rest;
      g.globalAlpha = file.dead.length && isDead(file, Math.floor((line + next) / 2) + 1) ? 0.28 : 1;
      g.fillRect(i * step2, h - tall, Math.max(1, step2 - 1), tall);
    }
    g.globalAlpha = 1;
    g.fillStyle = name;
    if (now) g.fillRect((now.line - 1) / n * w, 0, 1.5, h);
    if (view.found.length) {
      g.fillStyle = hit;
      let last3 = -9;
      view.foundLines ||= view.found.map((f) => lineAt(file, f[0]));
      for (const line of view.foundLines) {
        const x = (line - 1) / n * w;
        if (x - last3 >= 2) g.fillRect(last3 = x, 0, 2, 9);
      }
    }
    if (grown) drawMap();
  }
  var scrub = (e) => {
    const line = mapLine(e.offsetX);
    scrollTo(0, Math.max(0, view.origin + yOf(line) - HEAD - (innerHeight - HEAD) * 0.3));
  };
  function listenToMap() {
    new MutationObserver(() => {
      mapInk = null;
      drawMap();
    }).observe(document.documentElement, { attributeFilter: ["data-theme"] });
    new ResizeObserver(() => drawMap()).observe($("map"));
    $("map").addEventListener("pointerdown", (e) => {
      if (e.button) return;
      $("map").setPointerCapture(e.pointerId);
      scrub(e);
    });
    $("map").addEventListener("pointermove", (e) => {
      if ($("map").hasPointerCapture(e.pointerId)) scrub(e);
      const line = mapLine(Math.max(0, e.offsetX)), at2 = functionAt(line), tip = $("tip");
      tip.hidden = false;
      tip.innerHTML = `<b>${escapeHTML(at2?.name || "")}</b>${line.toLocaleString("pt-BR")}`;
      tip.style.left = `${Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, e.clientX - tip.offsetWidth / 2))}px`;
    });
    $("map").addEventListener("pointerleave", () => {
      $("tip").hidden = true;
    });
  }

  // src/reader/find.ts
  function updateFind(step2 = 0) {
    const total = view.found.length;
    if (total) {
      const file = reading();
      if (step2) view.foundNow = (view.foundNow + step2 + total) % total;
      else {
        const from = lineStart(file, Math.min(file.lines.length, topLine()));
        view.foundNow = Math.max(
          0,
          view.found.findIndex((f) => f[0] >= from)
        );
      }
      const at2 = view.found[view.foundNow][0], n = lineAt(file, at2);
      reveal(n, at2 - lineStart(file, n));
    }
    drawMap();
    $("find-count").textContent = $("find-input").value ? total ? `${view.foundNow + 1} de ${total}` : "Nada" : "";
    repaintMarks();
  }
  var placeFind = () => {
    $("find").style.right = `${Math.max(12, innerWidth - $("column").getBoundingClientRect().right + 12)}px`;
  };
  function openFind() {
    const selected = getSelection()?.toString() ?? "";
    $("find").hidden = false;
    placeFind();
    if (selected && !selected.includes("\n")) $("find-input").value = selected;
    $("find-input").select();
    findAll($("find-input").value);
    updateFind();
  }
  function closeFind() {
    $("find").hidden = true;
    findAll("");
    drawMap();
    repaintMarks();
    code.focus({ preventScroll: true });
  }
  function listenToFind() {
    addEventListener("resize", () => {
      if (!$("find").hidden) placeFind();
    });
    $("find-input").addEventListener("input", () => {
      findAll($("find-input").value);
      updateFind();
    });
    $("find-input").addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        updateFind(e.shiftKey ? -1 : 1);
      }
    });
    $("find").addEventListener("submit", (e) => {
      e.preventDefault();
      updateFind(1);
    });
    $("find-prev").onclick = () => updateFind(-1);
    $("find-close").onclick = closeFind;
  }

  // src/reader/outline.ts
  var outline = new List2(
    $("outline"),
    28,
    (s) => [
      s.decl ? "decl" : /^(class|struct|torque (class|struct|shape))$/.test(s.kind) ? "type" : "",
      `<span style="padding-left:${s.depth * 12}px">${escapeHTML(s.name)}</span>${s.end > s.line ? `<em style="width:${Math.min(56, Math.round(Math.sqrt(s.end - s.line) * 4))}px"></em>` : ""}`,
      `${s.scope ? `${s.scope}::` : ""}${s.name}, linha ${s.line}${s.end > s.line ? `, ${s.end - s.line + 1} linhas` : ""}`
    ],
    (s) => goLine(s.line)
  );
  function entriesOf(file) {
    if (file.entries) return file.entries;
    const open2 = [];
    return file.entries = file.outline.filter((s) => s.kind !== "namespace").map((s) => {
      while (open2.length && open2[open2.length - 1].end < s.line) open2.pop();
      const last2 = s.scope.split("::").pop() ?? "";
      const entry = { ...s, depth: Math.min(open2.length, 4), owner: !open2.length && /^[A-Z]/.test(last2) ? last2 : "" };
      if (s.end > s.line) open2.push(s);
      return entry;
    });
  }
  function drawOutline() {
    const { file } = view;
    if (!file) return;
    const q = $("outline-filter").value.toLowerCase();
    const entries = entriesOf(file);
    outline.set(q ? entries.filter((s) => `${s.owner}::${s.name}`.toLowerCase().includes(q)).map((s) => ({ ...s, depth: 0 })) : entries);
    followOutline();
  }
  function followOutline() {
    if (!view.file || $("outline-filter").value) return;
    const top = lineAtRow(view.file, Math.floor((scrolled() + (innerHeight - HEAD) * 0.3) / LINE) + 1), items = outline.items;
    let lo = 0, hi = items.length;
    while (lo < hi) {
      const mid = lo + hi >> 1;
      if (items[mid].line <= top) lo = mid + 1;
      else hi = mid;
    }
    if (lo - 1 !== outline.active && lo) outline.activate(lo - 1, true);
    const s = items[lo - 1];
    enclosing.value = s;
    markTiers(s && /^Visit[A-Z]/.test(s.name) ? s.name.slice(5) : s?.kind === "handler" ? s.name : "");
  }
  function listenToOutline() {
    $("outline-filter").addEventListener("input", drawOutline);
  }

  // src/reader/jump.ts
  var start = null;
  function lineAsked(asked5, from, total) {
    const m = /^\s*([+-]?)(\d+)(?:\s*[-:]\s*(\d*))?\s*$/.exec(asked5);
    if (!m) return null;
    const within3 = (n) => Math.min(total, Math.max(1, n)), line = within3(m[1] ? from + +(m[1] + m[2]) : +m[2]);
    return [line, asked5.includes(":") || !m[3] ? line : Math.max(line, within3(+m[3]))];
  }
  var asked4 = () => start && lineAsked($("jump-input").value, start.line, reading().lines.length);
  function preview() {
    if (!start) return;
    const range = asked4(), total = reading().lines.length.toLocaleString("pt-BR");
    $("jump-at").textContent = range && functionAt(range[0])?.name || `de ${total}`;
    view.range = range ?? start.range;
    if (range) scrollToLine(yOf(range[0]) - (innerHeight - HEAD) * 0.3);
    else scrollTo(0, start.top);
    repaintMarks();
  }
  function openJump(text = "") {
    hideCard();
    if (!$("find").hidden) closeFind();
    entriesOf(reading());
    start ??= { top: scrollY, line: view.range?.[0] ?? topLine(), range: view.range };
    const input = $("jump-input");
    $("jump").hidden = false;
    $("jump").style.right = `${Math.max(12, innerWidth - $("column").getBoundingClientRect().right + 12)}px`;
    input.value = text;
    input.focus();
    preview();
  }
  function finish(back2) {
    const from = start;
    if (!from) return;
    start = null;
    $("jump").hidden = true;
    view.range = from.range;
    if (back2) scrollTo(0, from.top);
    repaintMarks();
  }
  function listenToJump() {
    $("jump-input").addEventListener("input", preview);
    $("jump-input").addEventListener("blur", () => finish(false));
    $("jump-input").addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      finish(true);
      code.focus({ preventScroll: true });
    });
    $("jump").addEventListener("submit", (e) => {
      e.preventDefault();
      const range = asked4();
      finish(true);
      if (range) go(reading().path, range[0], { end: range[1] });
      else code.focus({ preventScroll: true });
    });
  }

  // src/reader/Header.tsx
  var place = signal("");
  var title = signal("exodon");
  var trail = signal(null);
  var variants = signal(null);
  var tools = signal(null);
  var spot = signal(null);
  var copied = signal(false);
  function entitle(heading) {
    batch(() => {
      place.value = heading.icon;
      title.value = heading.name;
      trail.value = heading.trail;
      variants.value = heading.variants ?? null;
      tools.value = heading.tools ?? null;
    });
  }
  var rangeText = (range, first, last2) => range ? first + range[0] + (range[1] > range[0] ? last2 + range[1] : "") : "";
  var COPY2 = '<svg viewBox="0 0 16 16"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"/></svg>';
  var DONE = '<svg viewBox="0 0 16 16"><path d="m3 8.5 3.3 3.3L13 4.8"/></svg>';
  var copiedTimer = 0;
  async function copyPlace() {
    await navigator.clipboard.writeText(reading().path + rangeText(view.range, ":", "-"));
    copied.value = true;
    clearTimeout(copiedTimer);
    copiedTimer = window.setTimeout(() => {
      copied.value = false;
    }, 1400);
  }
  function markPlace() {
    const now = spot.peek(), path = view.file?.path ?? "", range = view.range;
    if (now && now.path === path && now.range?.[0] === range?.[0] && now.range?.[1] === range?.[1]) return;
    spot.value = path ? { path, range: range && [range[0], range[1]] } : null;
  }
  var Copy = () => /* @__PURE__ */ jsx(
    "button",
    {
      type: "button",
      id: "copy",
      title: "Copiar a referência (Y)",
      onClick: copyPlace,
      html: () => copied.value ? `${DONE}Copiado` : COPY2 + (spot.value?.range ? `Copiar ${rangeText(spot.value.range, ":", "-")}` : "Copiar caminho")
    }
  );
  var linkedTimer = 0;
  var linked = signal(false);
  async function copyPermalink() {
    const file = reading(), rev = file.rev || headOf(file.path);
    await navigator.clipboard.writeText(`${location.origin}${urlOf(file.path)}?rev=${rev}${rangeText(view.range, "#L", "-L")}`);
    linked.value = true;
    clearTimeout(linkedTimer);
    linkedTimer = window.setTimeout(() => {
      linked.value = false;
    }, 1400);
  }
  var LINK = '<svg viewBox="0 0 16 16"><path d="M6.5 9.5a3 3 0 0 0 4.2 0l2.1-2.1a3 3 0 0 0-4.2-4.2l-.9.9"/><path d="M9.5 6.5a3 3 0 0 0-4.2 0L3.2 8.6a3 3 0 0 0 4.2 4.2l.9-.9"/></svg>';
  var Permalink = () => /* @__PURE__ */ jsx("button", { type: "button", id: "permalink", title: "Copiar um link fixo para esta versão do arquivo", onClick: copyPermalink, html: () => linked.value ? `${DONE}Copiado` : `${LINK}Permalink` });
  var History = () => /* @__PURE__ */ jsx(
    "button",
    {
      type: "button",
      id: "history",
      title: "Histórico de cada linha (H)",
      "aria-pressed": () => String(blaming.value),
      onClick: toggleBlame,
      html: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2 1.3"/></svg>Histórico'
    }
  );
  var FOLD_ALL = '<svg viewBox="0 0 16 16"><path d="M2.5 8h11M5.5 2.5 8 5l2.5-2.5M5.5 13.5 8 11l2.5 2.5"/></svg>';
  var UNFOLD_ALL = '<svg viewBox="0 0 16 16"><path d="M2.5 8h11M5.5 5 8 2.5 10.5 5M5.5 11 8 13.5l2.5-2.5"/></svg>';
  var FoldAll = () => /* @__PURE__ */ jsx(
    "button",
    {
      type: "button",
      id: "fold-all",
      title: "Recolher ou expandir todas as funções (Shift F)",
      "aria-label": "Recolher todas as funções",
      "aria-pressed": () => String(allFolded.value),
      onClick: toggleAll,
      html: () => allFolded.value ? UNFOLD_ALL : FOLD_ALL
    }
  );
  var Log = () => /* @__PURE__ */ jsx(
    "button",
    {
      type: "button",
      id: "log-open",
      title: "Commits deste arquivo (L)",
      onClick: toggleLog,
      html: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.5v4.3M8 10.2v4.3"/></svg>Commits'
    }
  );
  function openTorque(file) {
    const line = view.range?.[0] ?? topLine(), origin = torqueAt2(file, line);
    if (origin) visit(urlOf(origin[1], origin[2]));
  }
  var TorqueOpen = ({ file }) => /* @__PURE__ */ jsx("button", { type: "button", id: "torque-open", title: "Este arquivo é gerado pelo Torque: abrir a origem da linha atual", onClick: () => openTorque(file), children: "Abrir no .tq" });
  var AHEAD = 3;
  function nextDead(file) {
    const top = topLine() + AHEAD, range = file.dead.find(([a]) => a > top) ?? file.dead[0];
    if (!range) return;
    unfoldTo(range[0]);
    scrollToLine(yOf(range[0]) - AHEAD * LINE);
  }
  var DeadLines = ({ file }) => {
    const n = file.dead.reduce((sum, [a, b]) => sum + b - a + 1, 0);
    return /* @__PURE__ */ jsxs("button", { type: "button", id: "dead-lines", title: `${DEAD}. Clique para ir ao próximo trecho.`, onClick: () => nextDead(file), children: [
      n.toLocaleString("pt-BR"),
      " ",
      n === 1 ? "linha" : "linhas",
      " fora de build"
    ] });
  };
  var GitHub = () => /* @__PURE__ */ jsxs(
    "a",
    {
      class: "out",
      target: "_blank",
      rel: "noreferrer",
      href: () => spot.value && `https://github.com/${projectOf(spot.value.path).github}/blob/${view.file?.rev || head.value && headOf(spot.value.path)}/${inner(spot.value.path)}${rangeText(spot.value.range, "#L", "-L")}`,
      children: [
        "GitHub",
        /* @__PURE__ */ jsx("svg", { "aria-hidden": "true", viewBox: "0 0 16 16", children: /* @__PURE__ */ jsx("path", { d: "M5 11 11.5 4.5M6 4h6v6" }) })
      ]
    }
  );
  var Within = ({ file }) => /* @__PURE__ */ jsx("a", { id: "within", href: () => enclosing.value && urlOf(file.path, enclosing.value.line), children: () => {
    const s = enclosing.value, owner = s?.scope.split("::").pop() ?? "";
    return s && /* @__PURE__ */ jsxs(Fragment, { children: [
      /^[A-Z]/.test(owner) && `${owner}::`,
      /* @__PURE__ */ jsx("b", { children: s.name })
    ] });
  } });
  var Variants = ({ file }) => /* @__PURE__ */ jsxs(Fragment, { children: [
    file.companions.length > 0 && /* @__PURE__ */ jsx("div", { class: "seg", children: file.companions.map(
      ([name, path]) => path === file.path ? /* @__PURE__ */ jsx("b", { children: name }) : /* @__PURE__ */ jsx("a", { href: urlOf(path), title: "Trocar (O)", children: name })
    ) }),
    file.arches.length > 0 && /* @__PURE__ */ jsx("select", { id: "arch", "aria-label": "Arquitetura", onChange: (e) => visit(urlOf(e.currentTarget.value)), children: file.arches.map(([name, path]) => /* @__PURE__ */ jsx("option", { value: path, selected: path === file.path, children: name })) })
  ] });
  function drawHeader(file) {
    const ext = file.companions.find((c) => c[1] === file.path)?.[0] || "";
    $("map").hidden = false;
    entitle({
      icon: placeIcon(file.path),
      name: baseName(file.path).slice(0, ext ? -ext.length : void 0),
      trail: /* @__PURE__ */ jsxs(Fragment, { children: [
        raw(crumbs(file.path)),
        /* @__PURE__ */ jsx(Within, { file })
      ] }),
      variants: /* @__PURE__ */ jsx(Variants, { file }),
      tools: /* @__PURE__ */ jsxs(Fragment, { children: [
        file.dead.length > 0 && /* @__PURE__ */ jsx(DeadLines, { file }),
        file.torque.length > 0 && /* @__PURE__ */ jsx(TorqueOpen, { file }),
        foldsOf(file).size > 0 && /* @__PURE__ */ jsx(FoldAll, {}),
        !file.rev && /* @__PURE__ */ jsx(History, {}),
        /* @__PURE__ */ jsx(Log, {}),
        /* @__PURE__ */ jsx(Copy, {}),
        /* @__PURE__ */ jsx(Permalink, {}),
        () => head.value && /* @__PURE__ */ jsx(GitHub, {})
      ] })
    });
    markPlace();
  }
  var Header = () => /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsx("span", { id: "place", children: () => raw(place.value) }),
    /* @__PURE__ */ jsxs("div", { id: "who", children: [
      /* @__PURE__ */ jsxs("div", { id: "title", children: [
        /* @__PURE__ */ jsx("strong", { id: "name", children: title }),
        /* @__PURE__ */ jsx("div", { id: "variants", children: variants })
      ] }),
      /* @__PURE__ */ jsx("nav", { id: "crumbs", "aria-label": "Caminho", children: trail })
    ] }),
    /* @__PURE__ */ jsx("button", { type: "button", id: "percent", title: "Ir para uma linha (digite o número)", onClick: () => openJump(), children: progress }),
    /* @__PURE__ */ jsx("div", { id: "tools", children: tools })
  ] });
  function mountHeader() {
    mount($("row"), /* @__PURE__ */ jsx(Header, {}));
  }

  // src/model/match.ts
  function scoreFile(q, i) {
    const low = repo.lower[i];
    if (q.length > low.length) return -1;
    const at2 = low.lastIndexOf(q), base = low.lastIndexOf("/") + 1;
    let n = repo.prior[i];
    if (at2 >= 0) return n + 400 + (at2 === base ? 200 : at2 > base ? 100 : 0);
    let j = q.length - 1, last2 = -2;
    for (let k = low.length - 1; k >= 0 && j >= 0; k--) {
      if (low[k] !== q[j]) continue;
      n += k === base || /[/_.-]/.test(low[k - 1]) ? 14 : last2 === k + 1 ? 8 : -4;
      last2 = k;
      j--;
    }
    return j >= 0 || n < 40 ? -1 : n + 100;
  }
  function rankFiles(q) {
    const hits = [], loose = [];
    q = q.toLowerCase().replace(/\s+/g, "");
    for (let i = 0; i < repo.files.length; i++) {
      const n = scoreFile(q, i);
      if (n >= 0) (repo.lower[i].includes(q) ? hits : loose).push([n, repo.files[i]]);
    }
    return [q, (hits.length ? hits : loose).sort((a, b) => b[0] - a[0])];
  }
  async function matchFiles(name) {
    const [q, hits] = rankFiles(name), asked5 = $("q").value.trim();
    const work = Promise.all([...new Set(hits.slice(0, 300).map(([, path]) => dirName(path).slice(0, -1)))].slice(0, 8).map(weigh));
    if (!await soon(work, 150))
      work.then(() => {
        if (location.pathname === "/search" && $("q").value.trim() === asked5) runSearch(results.chosen);
      });
    const full = ([n, path]) => n + (stemOf(path).toLowerCase() === q || baseName(path).toLowerCase() === q ? 400 : 0) + (essentials.has(path) ? 160 : Math.max(-2, weights.get(path) ?? 0) * 8);
    return hits.map((x) => [full(x), x[1]]).sort((a, b) => b[0] - a[0]).map(([, path]) => path);
  }
  var subsystem = (q) => {
    const low = q.toLowerCase().replace(/^(v8\/)?(src\/)?|\/$/g, "");
    if (low.length < 3) return "";
    const names = (dir) => [baseName(dir), KNOWN_AS[dir] || ""].map((x) => x.toLowerCase());
    return Object.keys(ESSENTIALS).find((dir) => names(dir).includes(low)) || Object.keys(ESSENTIALS).find((dir) => names(dir).some((x) => x.startsWith(low) && low.length > x.length * 0.6)) || "";
  };

  // src/ui/hits.tsx
  var Hit = ({ path, hit: [line, col, len, text] }) => {
    const cut = Math.max(Math.min(col, text.length - text.trimStart().length), col - 60), s = text.slice(cut).trimEnd(), at2 = col - cut;
    return /* @__PURE__ */ jsxs("a", { class: "hit", href: urlOf(path, line), children: [
      /* @__PURE__ */ jsx("span", { children: line }),
      /* @__PURE__ */ jsxs("code", { children: [
        s.slice(0, at2),
        /* @__PURE__ */ jsx("mark", { children: s.slice(at2, at2 + len) }),
        s.slice(at2 + len)
      ] })
    ] });
  };
  var HitGroup = ({ file }) => /* @__PURE__ */ jsxs("div", { class: "hits", children: [
    /* @__PURE__ */ jsxs("h4", { children: [
      /* @__PURE__ */ jsx("a", { href: urlOf(file.path), children: baseName(file.path) }),
      " ",
      /* @__PURE__ */ jsx("span", { children: dirName(file.path).slice(0, -1) }),
      /* @__PURE__ */ jsx("b", { children: file.hits.length })
    ] }),
    file.hits.map((hit) => /* @__PURE__ */ jsx(Hit, { path: file.path, hit }))
  ] });
  function Hits({ files, limit, layered }) {
    const out = [];
    let n = 0, i = 0, layer = "";
    for (; i < files.length && n < limit; i++) {
      if (layered && files[i].layer !== layer) out.push(/* @__PURE__ */ jsx("h3", { children: layer = files[i].layer }));
      out.push(/* @__PURE__ */ jsx(HitGroup, { file: files[i] }));
      n += files[i].hits.length;
    }
    const rest = files.slice(i);
    return /* @__PURE__ */ jsxs(Fragment, { children: [
      out,
      rest.length > 0 && /* @__PURE__ */ jsxs("button", { type: "button", id: "more", onClick: (e) => e.currentTarget.replaceWith(/* @__PURE__ */ jsx(Hits, { files: rest, limit: 1e3, layered })), children: [
        "Mostrar mais ",
        count(rest.length, "arquivo", "arquivos")
      ] })
    ] });
  }

  // src/search/choices.tsx
  var KINDS = {
    function: "função",
    class: "classe",
    enumerator: "valor de enum",
    member: "campo",
    variable: "variável",
    typedef: "tipo",
    using: "tipo",
    alias: "tipo",
    type: "tipo",
    builtin: "builtin",
    namespace: "namespace"
  };
  function Lit2({ name, q }) {
    const low = name.toLowerCase(), want = (q || "").toLowerCase().replace(/\s+/g, ""), at2 = want ? low.indexOf(want) : -1;
    if (!want) return /* @__PURE__ */ jsx(Fragment, { children: name });
    if (at2 >= 0)
      return /* @__PURE__ */ jsxs(Fragment, { children: [
        name.slice(0, at2),
        /* @__PURE__ */ jsx("u", { children: name.slice(at2, at2 + want.length) }),
        name.slice(at2 + want.length)
      ] });
    const parts = [];
    let k = 0;
    for (let i = 0; i < name.length; i++) {
      const hit = k < want.length && low[i] === want[k];
      if (hit) k++;
      parts.push(hit ? /* @__PURE__ */ jsx("u", { children: name[i] }) : name[i]);
    }
    return k === want.length ? /* @__PURE__ */ jsx(Fragment, { children: parts }) : /* @__PURE__ */ jsx(Fragment, { children: name });
  }
  var Choices = ({ items, q }) => /* @__PURE__ */ jsx("ul", { class: "results", children: items.map((x) => /* @__PURE__ */ jsxs("li", { class: x.tall ? "tall" : void 0, children: [
    /* @__PURE__ */ jsxs("a", { href: x.href, children: [
      raw(x.icon || fileIcon(x.name.replace(/:.*/, ""))),
      /* @__PURE__ */ jsx("b", { children: /* @__PURE__ */ jsx(Lit2, { name: x.name, q }) }),
      " ",
      /* @__PURE__ */ jsx("span", { children: x.note })
    ] }),
    x.others && /* @__PURE__ */ jsx("nav", { children: raw(x.others) })
  ] })) });
  var symbolIcon = (kind) => icon(/class|struct|shape/.test(kind) ? "cube" : /function|builtin|macro/.test(kind) ? "code" : kind === "bytecode" ? "bytes" : "hash");
  var fileChoice = (line) => ({ path }) => ({ href: urlOf(path, line), name: baseName(path), note: dirName(path).slice(0, -1) });

  // src/search/locator.ts
  var CITED = /([\w./+-]+\.(?:cc|cpp|c|h|tq|js|mjs|py|gn|gni|md))(?::|#L|\(|\s+(?:linha\s+|line\s+|L)?)(\d+)(?:-L?(\d+))?/;
  function locator(q) {
    const inner2 = /^([^\s@]*)@([\w~:$]*)$/.exec(q);
    if (inner2) return { name: inner2[1], inner: inner2[2] };
    let m = /^([^\s:#@()]*)(?::|#L?)(\d*)(?:-L?(\d*)|:\d*)?:?$/.exec(q);
    if (m && !m[2] && m[1] && !m[1].includes(".")) m = null;
    m ||= CITED.exec(q);
    return m && { name: m[1], line: +m[2] || 0, end: +m[3] || 0 };
  }
  var lastFile = () => recent().find((p) => repo.set.has(p));
  async function filesNamed(name) {
    if (!name) {
      const last2 = lastFile();
      return last2 ? [last2] : [];
    }
    const parts = name.split("/").filter((x) => x && x !== "." && x !== "..");
    if (parts.length > 1)
      for (let i = 0; i < parts.length; i++) {
        const path = parts.slice(i).join("/");
        if (repo.set.has(path)) return [path];
      }
    return (await matchFiles(parts.join("/"))).slice(0, 10);
  }
  function foldersNamed(name, limit) {
    const q = name.toLowerCase().replace(/^\/|\/$/g, "");
    return q.length < 2 ? [] : [...dirs().keys()].filter((d) => d && (q.includes("/") ? `/${d}`.includes(`/${q}`) : baseName(d).startsWith(q))).sort((a, b) => +b.startsWith("v8/src") - +a.startsWith("v8/src") || a.length - b.length).slice(0, limit).map((d) => ({ icon: icon(FOLDER_ICONS[d] || "folder"), href: `/${d}/`, name: `${baseName(d)}/`, note: dirName(d).slice(0, -1) }));
  }
  function innerChoices(file, q) {
    const low = q.toLowerCase(), full = (s) => `${s.scope}::${s.name}`.toLowerCase();
    const list = entriesOf(file).filter((s) => full(s).includes(low));
    if (low) list.sort((a, b) => +b.name.toLowerCase().startsWith(low) - +a.name.toLowerCase().startsWith(low));
    return list.slice(0, 200).map((s) => ({ icon: symbolIcon(s.kind), href: urlOf(file.path, s.line), name: s.name, note: `${s.owner ? `${s.owner}, ` : ""}linha ${s.line}` }));
  }

  // src/search/peek.ts
  var peeked = 0;
  async function peek(a) {
    const host = $("peek"), turn = ++peeked;
    if (!host) return;
    if (!a) return host.replaceChildren();
    const path = decodeURIComponent(a.pathname).slice(1), range = /^#L(\d+)(?:-L(\d+))?/.exec(a.hash);
    if (path.endsWith("/")) {
      const d = dirs().get(path.slice(0, -1));
      if (!d) return host.replaceChildren();
      host.innerHTML = `<p><b>${escapeHTML(path.slice(0, -1))}</b><span>${count(sizeOf(path.slice(0, -1)), "arquivo", "arquivos")}</span></p><ul>${d.dirs.map((x) => `<li><a href="/${escapeHTML(x)}/">${icon(FOLDER_ICONS[x] || "folder")}${escapeHTML(baseName(x))}</a></li>`).join("")}${familiesOf(
        d.files
      ).map((x) => `<li><a href="${urlOf(x.path)}">${x.files.length > 1 ? icon("pair") : fileIcon(x.path)}${escapeHTML(x.label)}</a></li>`).slice(0, 60).join("")}</ul>`;
      return;
    }
    const file = await loaded(path).catch(() => null);
    if (!file || turn !== peeked || !host.isConnected) return;
    const total = file.lines.length, line = Math.min(+(range?.[1] ?? 1) || 1, total), end = Math.min(+(range?.[2] ?? line) || line, total);
    const start2 = range ? line - 8 : (entriesOf(file).find((s) => s.kind !== "macro")?.line || 1) - 3;
    const from = Math.max(1, Math.min(start2, total - 26)), to = Math.min(total, from + 26);
    const at2 = range && entriesOf(file).findLast((s) => s.line <= line && s.end >= line && s.end > s.line);
    host.innerHTML = `<p><b>${escapeHTML(at2?.name || baseName(path))}</b><span>${!range ? count(total, "linha", "linhas") : `${+range[1] > total ? "o arquivo termina na linha" : "linha"} ${line.toLocaleString("pt-BR")} de ${total.toLocaleString("pt-BR")}`}</span></p><pre>${Array.from(
      { length: to - from + 1 },
      (_, i) => {
        const n = from + i, start3 = lineStart(file, n);
        return `<a href="${urlOf(path, n)}"${range && n >= line && n <= end ? ' class="aim"' : ""}><span>${n}</span>${paint(file, start3, start3 + lineText(file, n).length)}</a>`;
      }
    ).join("")}</pre>`;
  }

  // src/search/filters.ts
  var TYPED = /^(calls|defs|code|comments):(.*)$/;
  function markSyntax(q) {
    const used = /* @__PURE__ */ new Set();
    for (const w of q.split(/\s+/)) {
      const m = /^(-?file|lang|case|in|calls|defs|code|comments):/.exec(w);
      if (m) used.add(/^(calls|defs|code|comments)$/.test(m[1]) ? "only" : m[1]);
    }
    if (/"[^"]+"/.test(q)) used.add("quote");
    for (const el of $("s-syntax")?.children ?? []) el.classList.toggle("on", used.has(el.dataset.key));
  }
  function typedFilters(q) {
    let only = "", within3 = "";
    const words = q.split(/\s+/).filter(Boolean).flatMap((w) => {
      const inside2 = /^in:(.*)$/.exec(w);
      if (inside2) {
        within3 = inside2[1];
        return [];
      }
      const kind = TYPED.exec(w);
      if (kind) {
        only = kind[1];
        return kind[2] ? [kind[2]] : [];
      }
      return [w];
    });
    return { q: words.join(" "), only, within: within3, typed: !!(only || within3) };
  }
  var chosenOnly = () => $("s-only")?.querySelector("[aria-pressed=true]")?.getAttribute("data-only") ?? "";
  function showOnly2(value) {
    for (const b of $("s-only")?.querySelectorAll("button") ?? []) b.setAttribute("aria-pressed", String(b.dataset.only === value));
  }

  // src/search/SearchForm.tsx
  var ONLY = [
    ["", "Tudo"],
    ["calls", "Chamadas"],
    ["defs", "Definições"],
    ["code", "Código"],
    ["comments", "Comentários"]
  ];
  var SYNTAX = [
    ["file", "file:regex", "Só em arquivos cujo caminho bate com a regex"],
    ["-file", "-file:regex", "Fora dos arquivos cujo caminho bate com a regex"],
    ["lang", "lang:cpp", "Só numa linguagem: cpp, torque, js, python ou gn"],
    ["case", "case:yes", "Diferenciar maiúsculas"],
    ["quote", '"trecho exato"', "Procura o trecho entre aspas, com espaços"],
    ["only", "calls:Nome", "Só chamadas; também defs:, code: e comments:"],
    ["in", "in:Função", "Só dentro de funções ou classes com esse nome"]
  ];
  var searchParams = () => ({
    q: $("q").value,
    path: $("s-path")?.value,
    re: $("s-re")?.checked,
    case: $("s-case")?.checked,
    tests: $("s-tests")?.checked,
    only: chosenOnly(),
    within: $("s-within")?.value
  });
  var Option = ({ id, children }) => /* @__PURE__ */ jsxs("label", { class: "option", children: [
    /* @__PURE__ */ jsx("input", { type: "checkbox", id }),
    " ",
    children
  ] });
  var SearchPage = ({ onChange }) => /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsx("h1", { id: "asked" }),
    /* @__PURE__ */ jsx("div", { id: "found" }),
    /* @__PURE__ */ jsxs("form", { id: "options", onInput: onChange, onSubmit: (e) => e.preventDefault(), children: [
      /* @__PURE__ */ jsx("h2", { id: "status", role: "status" }),
      /* @__PURE__ */ jsx("div", { class: "order", id: "s-only", role: "group", "aria-label": "Mostrar só", children: ONLY.map(([value, label2]) => /* @__PURE__ */ jsx(
        "button",
        {
          type: "button",
          "data-only": value,
          "aria-pressed": !value,
          onClick: () => {
            showOnly2(value);
            onChange();
          },
          children: label2
        }
      )) }),
      /* @__PURE__ */ jsx(Option, { id: "s-re", children: "Regex" }),
      /* @__PURE__ */ jsx(Option, { id: "s-case", children: "Diferenciar maiúsculas" }),
      /* @__PURE__ */ jsx(Option, { id: "s-tests", children: "Incluir testes" }),
      /* @__PURE__ */ jsx("input", { id: "s-path", placeholder: "Só em caminhos com…", "aria-label": "Só em caminhos com", autocomplete: "off", spellcheck: "false" }),
      /* @__PURE__ */ jsx("input", { id: "s-within", placeholder: "Dentro de função…", "aria-label": "Só dentro de funções ou classes com", autocomplete: "off", spellcheck: "false" }),
      /* @__PURE__ */ jsx("p", { class: "s-syntax", id: "s-syntax", children: SYNTAX.map(([key, sample, what]) => /* @__PURE__ */ jsx("span", { "data-key": key, title: what, children: /* @__PURE__ */ jsx("code", { children: sample }) })) })
    ] }),
    /* @__PURE__ */ jsx("p", { id: "spread" }),
    /* @__PURE__ */ jsx("div", { id: "lines" })
  ] });

  // src/search/ask.ts
  function ask2(text) {
    hideCard();
    if (!sideOpen.value) toggleSide();
    $("q").value = text;
    $("q").focus();
    $("q").setSelectionRange(text.length, text.length);
    $("q").dispatchEvent(new Event("input"));
  }
  function stepFunction(by) {
    const file = reading(), list = entriesOf(file).filter((s) => s.end > s.line && !/class|struct|enum|shape/.test(s.kind));
    const now = view.range?.[0] || enclosing.peek()?.line || 0;
    const next = by > 0 ? list.find((s) => s.line > now) : list.findLast((s) => s.line < now);
    if (next) go(file.path, next.line, { replace: true });
  }

  // src/search/Start.tsx
  var TIPS = (sample) => [
    [`${sample}:120`, "abre o arquivo na linha"],
    [`${sample}:120-140`, "marca um trecho"],
    [`${sample}@`, "funções e classes do arquivo"],
    [":", "linha no último arquivo", ":"],
    ["@", "função no último arquivo", "@"],
    ["v8/src/heap/", "abre uma pasta"]
  ];
  var Start = ({ list, sample }) => /* @__PURE__ */ jsxs(Fragment, { children: [
    list.length > 0 && /* @__PURE__ */ jsxs("div", { children: [
      /* @__PURE__ */ jsx("h2", { children: "Abertos há pouco" }),
      /* @__PURE__ */ jsx(Choices, { items: list.map((path) => fileChoice(0)({ path })) })
    ] }),
    /* @__PURE__ */ jsxs("div", { children: [
      /* @__PURE__ */ jsx("h2", { children: "Vá direto" }),
      /* @__PURE__ */ jsx("ul", { class: "tips", children: TIPS(sample).map(([text, what, key]) => /* @__PURE__ */ jsx("li", { children: /* @__PURE__ */ jsxs("button", { type: "button", "data-try": text, onClick: () => ask2(text), children: [
        /* @__PURE__ */ jsx("b", { children: text }),
        /* @__PURE__ */ jsx("span", { children: what }),
        key && /* @__PURE__ */ jsx("kbd", { children: key })
      ] }) })) }),
      /* @__PURE__ */ jsxs("p", { children: [
        "Também dá para colar um link do GitHub ou uma linha de erro do compilador. Lendo um arquivo, ",
        /* @__PURE__ */ jsx("kbd", { children: "[" }),
        " e ",
        /* @__PURE__ */ jsx("kbd", { children: "]" }),
        " pulam entre funções."
      ] })
    ] })
  ] });

  // src/search/search.tsx
  var searchAbort;
  var results = { searching: false, chosen: 0, asked: "", most: 8, layers: /* @__PURE__ */ new Map() };
  function drawSearch(p) {
    begin();
    page(/* @__PURE__ */ jsx(SearchPage, { onChange: () => runSearch() }), "Procurar");
    $("s-path").value = p.path || "";
    $("s-within").value = p.within || "";
    showOnly2(p.only || "");
    for (const k of ["re", "case", "tests"]) $(`s-${k}`).checked = p[k] === "true";
  }
  async function openSearch(p, top) {
    $("q").value = p.q || "";
    motion.shown = true;
    drawSearch(p);
    $("q").focus();
    await runSearch();
    if (top) scrollTo(0, top);
  }
  var Groups = ({ groups, left }) => /* @__PURE__ */ jsx("div", { children: groups.map(([title2, items, q]) => /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsxs("div", { class: "group", children: [
      /* @__PURE__ */ jsx("h2", { children: title2 }),
      title2 === "Arquivos" && /* @__PURE__ */ jsx(OrderSwitch, {})
    ] }),
    /* @__PURE__ */ jsx(Choices, { items, q }),
    title2 === "Arquivos" && left > 0 && /* @__PURE__ */ jsxs(
      "button",
      {
        type: "button",
        id: "more-files",
        onClick: () => {
          results.most += 40;
          runSearch();
        },
        children: [
          "Mostrar mais ",
          Math.min(40, left),
          " de ",
          left.toLocaleString("pt-BR")
        ]
      }
    )
  ] })) });
  async function runSearch(keep) {
    searchAbort?.abort();
    const { signal: signal2 } = searchAbort = new AbortController();
    const found = () => $("found");
    const asked5 = searchParams(), typed = typedFilters(asked5.q.trim());
    const p = { ...asked5, q: typed.q, only: typed.only || asked5.only, within: typed.within || asked5.within }, q = p.q;
    if (typed.only) showOnly2(typed.only);
    markSyntax(asked5.q);
    $("s-within")?.setAttribute("placeholder", typed.within ? `in:${typed.within}` : "Dentro de função…");
    tools.value = null;
    const entitle2 = (text2) => {
      $("asked").textContent = title.value = text2;
    };
    entitle2(q || "Procurar");
    history.replaceState(history.state, "", `/search?${query(asked5)}`);
    const linked2 = pathInLink(q);
    const only = (body, look) => {
      found().classList.toggle("peeking", !!look);
      found().replaceChildren(...look ? [/* @__PURE__ */ jsx("div", { children: body }), /* @__PURE__ */ jsx("div", { id: "peek" })] : [body]);
      $("options").hidden = true;
      $("spread").replaceChildren();
      $("lines").replaceChildren();
      choose2(0);
    };
    if (linked2 && !typed.typed) return only(/* @__PURE__ */ jsx(Choices, { items: [fileChoice(+(/(?:#L?|;l=)(\d+)/.exec(q)?.[1] || 0))({ path: linked2 })] }));
    await booted;
    if (signal2.aborted) return;
    if (!q)
      return only(
        /* @__PURE__ */ jsx(
          Start,
          {
            list: recent().filter((x) => repo.set.has(x)).slice(0, 12),
            sample: baseName(lastFile() || "v8/src/heap/heap.cc")
          }
        )
      );
    const place3 = p.re || typed.typed ? null : locator(q), paths = place3 ? await filesNamed(place3.name) : [];
    if (signal2.aborted) return;
    if (place3 && paths.length && place3.inner !== void 0) {
      const file = await loaded(paths[0]).catch(() => null);
      if (signal2.aborted) return;
      if (!place3.inner) entitle2(`Dentro de ${baseName(paths[0])}`);
      const list = file ? innerChoices(file, place3.inner) : [];
      return only(list.length ? /* @__PURE__ */ jsx(Choices, { items: list, q: place3.inner.split(":").pop() }) : /* @__PURE__ */ jsxs("p", { class: "lead", children: [
        "Nada com esse nome em ",
        baseName(paths[0]),
        "."
      ] }), list.length);
    }
    if (place3 && paths.length) {
      if (!place3.line && !place3.name) entitle2(`Linha de ${baseName(paths[0])}`);
      const { line = 0, end = 0 } = place3;
      return only(
        /* @__PURE__ */ jsx(
          Choices,
          {
            items: paths.map((path) => ({
              href: urlOf(path, line) + (end > line ? `-L${end}` : ""),
              name: baseName(path) + (line ? `:${line}${end > line ? `-${end}` : ""}` : ""),
              note: dirName(path).slice(0, -1)
            }))
          }
        ),
        true
      );
    }
    const folders = p.re || typed.typed ? [] : foldersNamed(q, q.endsWith("/") ? 12 : 4);
    if (q.endsWith("/") && folders.length) return only(/* @__PURE__ */ jsx(Choices, { items: folders }), true);
    const name = q;
    const all = p.re ? [] : await matchFiles(name), part = p.re ? "" : subsystem(name), key = essentialsOf(part);
    if (signal2.aborted) return;
    if (results.asked !== q) {
      results.asked = q;
      results.most = 8;
    }
    const rest = familiesOf(all.filter((path) => !key.some((x) => x.path === path)));
    if (byName()) rest.sort((a, b) => a.label.localeCompare(b.label));
    const files = rest.slice(0, results.most);
    const [symbols, text] = await Promise.all([
      p.re || /[/.]|-/.test(name) ? [] : getJSON("symbols", { q: name }, signal2).catch(() => []),
      q.length < 2 ? null : getJSON("search", p, signal2).catch((e) => ({ failed: e.message }))
    ]);
    if (signal2.aborted || !$("found")) return;
    const failed = text && "failed" in text ? text.failed : "", hit = text && "total" in text ? text : null;
    const some = symbols.slice(0, 8).map((x) => ({ icon: symbolIcon(x.kind), href: urlOf(x.path, x.line), name: x.name, note: `${KINDS[x.kind] || x.kind} em ${baseName(x.path)}` }));
    const groups = [
      [`Essenciais de ${/^[A-Z]/.test(KNOWN_AS[part]) ? KNOWN_AS[part] : baseName(part)}`, key.map((x) => ({ href: urlOf(x.path), name: x.name, note: x.what, tall: true })), name],
      ["Símbolos", some, name],
      ["Arquivos", files.map((x) => ({ ...fileChoice(0)(x), others: x.files.length > 1 ? extLinks(x.files, x.path) : "" })), name],
      ["Pastas", folders, name]
    ].filter(([, items]) => items.length);
    if (/[/.]|-/.test(name)) groups.sort((a, b) => +(b[0] === "Arquivos") - +(a[0] === "Arquivos"));
    found().classList.toggle("peeking", !!groups.length);
    found().replaceChildren(...groups.length ? [/* @__PURE__ */ jsx(Groups, { groups, left: rest.length - files.length }), /* @__PURE__ */ jsx("div", { id: "peek" })] : []);
    $("options").hidden = !text;
    if (failed) $("status").textContent = p.re ? `Regex inválida: ${failed.split("\n").pop().replace("error: ", "")}` : "A busca falhou. O servidor ainda está rodando?";
    else if (hit)
      $("status").textContent = hit.total ? `${count(hit.total, "linha", "linhas")} de código${hit.shown < hit.total ? `, as primeiras ${hit.shown.toLocaleString("pt-BR")} abaixo` : ""}` : "Nenhuma linha de código";
    const hits = (files2) => files2.reduce((n, f) => n + f.hits.length, 0);
    results.layers = new Map([...Map.groupBy(hit?.files || [], (f) => f.layer)].sort((a, b) => hits(b[1]) - hits(a[1])));
    if (hit?.total && groups.length)
      tools.value = /* @__PURE__ */ jsxs("button", { type: "button", id: "to-lines", onClick: () => $("options")?.scrollIntoView({ behavior: calm.matches ? "auto" : "smooth" }), children: [
        count(hit.total, "linha", "linhas"),
        " de código",
        /* @__PURE__ */ jsx("svg", { "aria-hidden": "true", viewBox: "0 0 16 16", children: /* @__PURE__ */ jsx("path", { d: "M8 3v9.5M4 8.8l4 4 4-4" }) })
      ] });
    drawSpread("");
    choose2(keep ?? 0);
  }
  function drawSpread(only) {
    const layers = [...results.layers].map(([layer, files]) => [layer, files.reduce((n, f) => n + f.hits.length, 0)]);
    $("spread").replaceChildren(
      ...layers.length > 1 ? layers.map(([layer, n]) => /* @__PURE__ */ jsxs(
        "button",
        {
          type: "button",
          "data-layer": layer,
          "aria-pressed": layer === only,
          onClick: (e) => {
            drawSpread(e.currentTarget.getAttribute("aria-pressed") === "true" ? "" : layer);
            choose2(0);
          },
          children: [
            layer,
            " ",
            /* @__PURE__ */ jsx("small", { children: n })
          ]
        }
      )) : []
    );
    $("lines").replaceChildren(/* @__PURE__ */ jsx(Hits, { files: only ? results.layers.get(only) ?? [] : [...results.layers.values()].flat(), limit: 150, layered: true }));
  }
  function choose2(i) {
    const all = document.querySelectorAll(".results li > a, #lines .hit");
    document.querySelector(".chosen")?.classList.remove("chosen");
    results.chosen = Math.max(0, Math.min(i, all.length - 1));
    const a = all[results.chosen];
    a?.classList.add("chosen");
    if (i) a?.scrollIntoView({ block: "nearest" });
    if (!a || a.closest(".results")) peek(a);
  }
  function listenToSearch() {
    document.addEventListener("pointermove", (e) => {
      const a = closest(e, ".peeking .results li > a");
      if (a && !a.classList.contains("chosen") && (e.movementX || e.movementY)) choose2([...document.querySelectorAll(".results li > a")].indexOf(a));
    });
    $("q").addEventListener("input", () => {
      if (location.pathname !== "/search") {
        remember2();
        history.pushState(null, "", "/search");
        results.searching = true;
        drawSearch({});
      }
      runSearch();
    });
    $("q").addEventListener("keydown", async (e) => {
      if (e.key === "Escape") {
        $("q").blur();
        if (results.searching) history.back();
      } else if (location.pathname !== "/search") {
        if (e.key === "Enter" && !$("q").value) visit("/search");
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        choose2(results.chosen + (e.key === "ArrowDown" ? 1 : -1));
      } else if (e.key === "Enter") {
        document.querySelector(".chosen")?.click();
      }
    });
  }

  // src/ui/order.tsx
  var Choice = ({ value, label: label2, hint }) => /* @__PURE__ */ jsx(
    "button",
    {
      type: "button",
      "data-order": value,
      "aria-pressed": () => order.value === value,
      title: hint,
      onClick: () => {
        order.value = value;
      },
      children: label2
    }
  );
  var OrderSwitch = () => /* @__PURE__ */ jsxs("div", { class: "order", role: "group", "aria-label": "Ordem dos arquivos", children: [
    /* @__PURE__ */ jsx(Choice, { value: "weight", label: "Relevância", hint: "Essenciais primeiro, depois os mais usados e com mais código" }),
    /* @__PURE__ */ jsx(Choice, { value: "name", label: "A–Z" })
  ] });
  function followOrder() {
    watch(order, (value) => {
      localStorage.order = value;
      drawTree();
      if (location.pathname === "/search") runSearch();
      else if (listing.peek()) drawListing();
    });
  }

  // src/pages/folder.tsx
  var VIEWS = [
    ["cols", "Colunas"],
    ["rows", "Lista"]
  ];
  var Folder = ({ path }) => /* @__PURE__ */ jsx("li", { children: /* @__PURE__ */ jsxs("a", { class: "dir", href: `/${path}/`, children: [
    /* @__PURE__ */ jsx(Icon, { name: FOLDER_ICONS[path] || "folder" }),
    /* @__PURE__ */ jsx("span", { children: baseName(path) }),
    /* @__PURE__ */ jsx("small", { children: KNOWN_AS[path] || "" }),
    /* @__PURE__ */ jsx("em", { children: count(sizeOf(path), "arquivo", "arquivos") })
  ] }) });
  var Listing = ({ path }) => {
    const d = dirs().get(path), up = path.slice(0, Math.max(0, path.lastIndexOf("/")));
    return /* @__PURE__ */ jsxs(Fragment, { children: [
      path && /* @__PURE__ */ jsx("li", { children: /* @__PURE__ */ jsxs("a", { href: `/${up}${path.includes("/") ? "/" : ""}`, children: [
        /* @__PURE__ */ jsx(Icon, { name: "up" }),
        /* @__PURE__ */ jsx("span", { children: ".." })
      ] }) }),
      d.dirs.filter((p) => !late(p)).map((p) => /* @__PURE__ */ jsx(Folder, { path: p })),
      inOrder(familiesOf(d.files)).map((x) => /* @__PURE__ */ jsxs("li", { children: [
        /* @__PURE__ */ jsxs("a", { href: urlOf(x.path), children: [
          x.files.length > 1 ? /* @__PURE__ */ jsx(Icon, { name: "pair" }) : /* @__PURE__ */ jsx(FileIcon, { path: x.path }),
          /* @__PURE__ */ jsx("span", { children: /* @__PURE__ */ jsx(Tinted, { name: x.label }) })
        ] }),
        x.files.length > 1 && /* @__PURE__ */ jsx("nav", { children: /* @__PURE__ */ jsx(ExtLinks, { files: x.files }) })
      ] })),
      d.dirs.filter(late).map((p) => /* @__PURE__ */ jsx(Folder, { path: p }))
    ] });
  };
  function drawListing() {
    const path = listing.peek(), d = dirs().get(path), host = $("listing");
    if (!d || !host) return;
    if (!byName() && !weights.has(d.files[0])) weigh(path);
    host.replaceChildren(/* @__PURE__ */ jsx(Listing, { path }));
  }
  var listing = signal("");
  var layout = signal(localStorage.view === "rows" ? "rows" : "cols");
  var pickLayout = (view2) => {
    localStorage.view = view2;
    swap(() => {
      layout.value = view2;
    }, "journey");
  };
  var Views = () => /* @__PURE__ */ jsx("div", { class: "views", children: VIEWS.map(([view2, name]) => /* @__PURE__ */ jsx("button", { type: "button", "data-view": view2, title: name, "aria-label": name, "aria-pressed": () => layout.value === view2, onClick: () => pickLayout(view2), children: /* @__PURE__ */ jsx(Icon, { name: view2 }) })) });
  var Directory = ({ path, stage }) => {
    const key = essentialsOf(path), name = baseName(path);
    return /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsx("h1", { children: name }),
      stage && /* @__PURE__ */ jsxs("p", { class: "lead", children: [
        stage,
        "."
      ] }),
      key.length > 0 && /* @__PURE__ */ jsxs(Fragment, { children: [
        /* @__PURE__ */ jsx("h2", { class: "part", children: "Essenciais" }),
        /* @__PURE__ */ jsx("ul", { id: "essentials", children: key.map((x) => /* @__PURE__ */ jsx("li", { children: /* @__PURE__ */ jsxs("a", { href: urlOf(x.path), children: [
          /* @__PURE__ */ jsx(FileIcon, { path: x.path }),
          /* @__PURE__ */ jsx("b", { children: /* @__PURE__ */ jsx(Tinted, { name: x.name }) }),
          /* @__PURE__ */ jsx("span", { children: x.what })
        ] }) })) }),
        /* @__PURE__ */ jsxs("h2", { class: "part", children: [
          "Tudo em ",
          name
        ] })
      ] }),
      /* @__PURE__ */ jsx("ul", { id: "listing", class: () => layout.value === "cols" ? "names listing cols" : "names listing" })
    ] });
  };
  async function directory(path, top) {
    const visit2 = begin();
    await booted;
    if (stale(visit2)) return;
    if (!dirs().has(path))
      return page(
        /* @__PURE__ */ jsxs(Fragment, { children: [
          /* @__PURE__ */ jsx("h1", { children: "Pasta não encontrada" }),
          /* @__PURE__ */ jsxs("p", { children: [
            path,
            " não existe nesta revisão."
          ] })
        ] }),
        "Não encontrada"
      );
    if (!byName()) await soon(weigh(path), 150);
    if (stale(visit2)) return;
    const stage = STAGES.find(([, , files]) => dirName(files[0]) === `${path}/`);
    return swap(() => {
      if (stale(visit2)) return;
      page(/* @__PURE__ */ jsx(Directory, { path, stage: stage?.[1] }), path, top, crumbs(path));
      listing.value = path;
      drawListing();
      tools.value = /* @__PURE__ */ jsxs(Fragment, { children: [
        /* @__PURE__ */ jsx(OrderSwitch, {}),
        /* @__PURE__ */ jsx(Views, {})
      ] });
      if (top) scrollTo(0, top);
      revealInTree(path);
    });
  }

  // src/ui/page.ts
  var calm = matchMedia("(prefers-reduced-motion: reduce)");
  var moving;
  function swap(change, kind = motion.next || "go") {
    const root = document.documentElement;
    motion.next = "";
    if (!motion.shown || calm.matches || document.hidden || !document.startViewTransition) {
      motion.shown = true;
      return Promise.resolve(change());
    }
    root.dataset.motion = kind;
    const mine = moving = document.startViewTransition(async () => {
      await change();
    });
    mine.ready.catch(() => {
    });
    mine.finished.catch(() => {
    }).then(() => {
      if (moving === mine) delete root.dataset.motion;
    });
    return mine.updateCallbackDone;
  }
  var motion = { next: "", shown: false };
  function pageIcon(title2) {
    const path = location.pathname.slice(1);
    if (path === "search") return icon("lens");
    if (isIndexPage(path)) return icon("bytes");
    if (isLabPage(path)) return icon("play");
    if (path.startsWith("symbol/")) return icon("cube");
    return placeIcon(title2);
  }
  function page(body, name, top, trail2 = name ? '<a href="/">exodon</a>' : `${count(repo.files.length, "arquivo", "arquivos")} em ${Object.keys(repo.heads).join(" e ")}`) {
    $("file").hidden = $("find").hidden = true;
    view.file = null;
    listing.value = "";
    $("map").hidden = true;
    markTiers("");
    entitle({ icon: name ? pageIcon(name) : "", name: name ? baseName(name) : "exodon", trail: raw(trail2) });
    markPlace();
    drawSide();
    $("page").hidden = false;
    $("page").replaceChildren(body);
    document.title = name ? `${name} · exodon` : "exodon";
    scrollTo(0, top || 0);
    drawProgress();
  }
  function drawProgress() {
    const room = document.documentElement.scrollHeight - innerHeight, at2 = room > 0 ? Math.min(1, scrollY / room) : 0;
    $("read").style.transform = `scaleX(${at2})`;
    progress.value = room > 0 && view.file ? `${Math.round(at2 * 100)}% de ${count(view.file.lines.length, "linha", "linhas")}` : "";
    drawMap();
  }

  // src/pages/bytecodes.tsx
  var Family = ({ title: title2, names }) => /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsx("h2", { children: title2 }),
    /* @__PURE__ */ jsx("ul", { class: "names", children: names.map((n) => /* @__PURE__ */ jsx("li", { children: /* @__PURE__ */ jsx("a", { href: symbolURL(n), children: n }) })) })
  ] });
  var Bytecodes = ({ project: { name, indexTitle }, groups }) => {
    return /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsx("h1", { children: indexTitle }),
      /* @__PURE__ */ jsx("p", { class: "lead", children: COPY[name].index }),
      FAMILIES_OF[name].map(([title2]) => {
        const names = groups.get(title2);
        return names && /* @__PURE__ */ jsx(Family, { title: title2, names });
      })
    ] });
  };
  async function bytecodes(top) {
    const visit2 = begin();
    await booted;
    if (stale(visit2)) return;
    const project = current();
    const { name } = project;
    const usual = repo.entries[name].map(([n]) => n).filter(COPY[name].usual);
    const familyOf = (n) => FAMILIES_OF[name].find(([, re]) => re.test(n))?.[0] ?? "Outros";
    const groups = Map.groupBy(usual, familyOf);
    return swap(() => !stale(visit2) && page(/* @__PURE__ */ jsx(Bytecodes, { project, groups }), project.indexTitle, top));
  }

  // src/reader/Excerpt.tsx
  function Excerpt({ file, line, most, end, title: title2, note = "" }) {
    const [from, to] = extent(file, line, end);
    if (to - from + 1 <= most + 5) most += 5;
    const rest = to - from + 1 - most;
    return /* @__PURE__ */ jsxs("figure", { "data-path": file.path, "data-line": from, children: [
      /* @__PURE__ */ jsxs("figcaption", { children: [
        /* @__PURE__ */ jsx("b", { children: title2 }),
        /* @__PURE__ */ jsx("span", { children: note })
      ] }),
      /* @__PURE__ */ jsxs("div", { class: "panel", children: [
        /* @__PURE__ */ jsxs("a", { class: "source", href: urlOf(file.path, line), children: [
          file.path,
          " ",
          /* @__PURE__ */ jsx("span", { children: line })
        ] }),
        /* @__PURE__ */ jsx("pre", { html: snippet(file, from, to, most) }),
        rest > 0 && /* @__PURE__ */ jsxs("a", { class: "more", href: urlOf(file.path, from), children: [
          "continua por mais ",
          rest,
          " ",
          rest === 1 ? "linha" : "linhas"
        ] })
      ] })
    ] });
  }

  // src/pages/home.tsx
  var journeysOf = (project) => JOURNEYS.filter((j) => j[2] === project);
  var journeyKey = (project) => `journey.${project}`;
  async function journey([, name, project]) {
    const s = await getJSON("symbol", { name });
    const tiers = TIERS_OF[project];
    const steps = (s.trail?.steps || []).filter((x) => x.label in tiers).slice(project === "v8" ? 2 : 0);
    const files = await Promise.all(steps.map((x) => loaded(x.path)));
    return /* @__PURE__ */ jsxs(Fragment, { children: [
      steps.map((x, i) => /* @__PURE__ */ jsx(Excerpt, { file: files[i], line: x.line, most: 9, title: x.label, note: tiers[x.label] })),
      /* @__PURE__ */ jsxs("p", { class: "lead", children: [
        COPY[project].subject,
        /* @__PURE__ */ jsx("a", { href: symbolURL(name), children: name }),
        ". A página dele mostra o caminho completo e os usos."
      ] })
    ] });
  }
  async function pick(chosenJourney, button) {
    const [, name, project] = chosenJourney;
    sessionStorage.setItem(journeyKey(project), name);
    const visit2 = visiting(), body = await journey(chosenJourney);
    const chosen = () => !stale(visit2) && sessionStorage.getItem(journeyKey(project)) === name;
    if (!chosen()) return;
    swap(() => {
      if (!chosen()) return;
      $("journey")?.replaceChildren(body);
      markTiers(name);
      $("expression")?.replaceChildren(button.querySelector("strong")?.textContent ?? "");
      for (const x of document.querySelectorAll("[data-journey]")) x.setAttribute("aria-pressed", String(x === button));
    }, "journey");
  }
  var Stages = ({ project }) => /* @__PURE__ */ jsx("div", { class: "parts", children: STAGES_OF[project].map(([stage, what, files]) => /* @__PURE__ */ jsxs("section", { children: [
    /* @__PURE__ */ jsx("h2", { children: /* @__PURE__ */ jsx("a", { href: `/${dirName(files[0])}`, children: stage }) }),
    /* @__PURE__ */ jsx("p", { children: what }),
    /* @__PURE__ */ jsx("ul", { children: files.filter((p) => repo.set.has(p)).map((p) => /* @__PURE__ */ jsx("li", { children: /* @__PURE__ */ jsx("a", { href: urlOf(p), children: baseName(p) }) })) })
  ] })) });
  var ProjectHome = ({ project, code: code2, name, body }) => /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsxs("section", { id: "hero", children: [
      /* @__PURE__ */ jsx("v8-art", { "aria-hidden": "true", "data-shape": project, children: /* @__PURE__ */ jsx("canvas", {}) }),
      /* @__PURE__ */ jsxs("h1", { children: [
        "O que o ",
        PROJECTS[project].title,
        /* @__PURE__ */ jsx("br", {}),
        "faz com",
        /* @__PURE__ */ jsx("br", {}),
        /* @__PURE__ */ jsx("span", { id: "expression", children: code2 }),
        /* @__PURE__ */ jsx("i", { class: "caret" })
      ] }),
      /* @__PURE__ */ jsx("p", { class: "lead", children: COPY[project].home }),
      /* @__PURE__ */ jsx("ul", { id: "menu", children: journeysOf(project).map((item) => /* @__PURE__ */ jsx("li", { children: /* @__PURE__ */ jsxs("button", { type: "button", "data-journey": item[1], "aria-pressed": item[1] === name, onClick: (e) => pick(item, e.currentTarget), children: [
        /* @__PURE__ */ jsx("strong", { children: item[0] }),
        /* @__PURE__ */ jsx("span", { children: item[1] })
      ] }) })) })
    ] }),
    /* @__PURE__ */ jsx("div", { id: "journey", class: "steps", children: body }),
    /* @__PURE__ */ jsx(Stages, { project })
  ] });
  var Product = ({ project }) => {
    const files = repo.files.filter((f) => f.startsWith(`${project.name}/`)).length;
    return /* @__PURE__ */ jsxs("a", { class: "product", href: `/${project.name}`, children: [
      /* @__PURE__ */ jsx("v8-art", { "aria-hidden": "true", "data-shape": project.name, children: /* @__PURE__ */ jsx("canvas", {}) }),
      /* @__PURE__ */ jsx("h2", { children: project.title }),
      /* @__PURE__ */ jsx("p", { children: project.about }),
      /* @__PURE__ */ jsxs("dl", { children: [
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("dt", { children: "Arquivos" }),
          /* @__PURE__ */ jsx("dd", { children: files.toLocaleString("pt-BR") })
        ] }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("dt", { children: project.indexTitle }),
          /* @__PURE__ */ jsx("dd", { children: repo.entries[project.name].length.toLocaleString("pt-BR") })
        ] }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("dt", { children: "Commit" }),
          /* @__PURE__ */ jsx("dd", { children: (repo.heads[project.name] ?? "").slice(0, 9) })
        ] })
      ] })
    ] });
  };
  var Chooser = () => /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsx("h1", { children: "exodon" }),
    /* @__PURE__ */ jsx("p", { class: "lead", children: "Leia o código-fonte de dois sistemas grandes, com cada nome ligado à sua definição. Escolha por onde começar." }),
    /* @__PURE__ */ jsx("div", { class: "products", children: Object.values(PROJECTS).map((project) => /* @__PURE__ */ jsx(Product, { project })) })
  ] });
  function revealHome() {
    at.value = "";
    tree.active = -1;
    tree.render(true);
  }
  async function home(top) {
    const visit2 = begin();
    await booted;
    if (stale(visit2)) return;
    return swap(() => {
      if (stale(visit2)) return;
      revealHome();
      page(/* @__PURE__ */ jsx(Chooser, {}), "", top);
    });
  }
  async function projectHome(project, top) {
    const visit2 = begin();
    const list = journeysOf(project);
    const chosen = list.find((j) => j[1] === sessionStorage.getItem(journeyKey(project))) ?? list[0];
    const [code2, name] = chosen;
    const [body] = await Promise.all([journey(chosen), booted]);
    if (stale(visit2)) return;
    return swap(() => {
      if (stale(visit2)) return;
      revealHome();
      page(/* @__PURE__ */ jsx(ProjectHome, { project, code: code2, name, body }), PROJECTS[project].title, top);
      markTiers(name);
    });
  }

  // src/lab/examples.ts
  var EXAMPLES = [
    {
      id: "hot",
      label: "Função quente",
      code: `function add(a, b) { return a + b; }
for (let i = 0; i < 2000000; i++) add(i, 1);
print(add("a", 1));
`
    },
    {
      id: "type",
      label: "Desotimização por tipo",
      code: `function withTax(price) {
  return price * 1.1;
}
for (let i = 0; i < 300000; i++) withTax(i);
print(withTax(100));
print(withTax("100"));
`
    },
    {
      id: "shape",
      label: "Formato de objeto",
      code: `function area(p) {
  return p.x * p.y;
}
for (let i = 0; i < 100000; i++) area({ x: i, y: 2 });
print(area({ y: 2, x: 3 }));
`
    },
    {
      id: "osr",
      label: "Laço longo (OSR)",
      code: `function count(n) {
  let sum = 0;
  for (let i = 0; i < n; i++) sum += i % 7;
  return sum;
}
print(count(10000000));
`
    }
  ];

  // src/data/lab.ts
  var TIERS = {
    ignition: {
      name: "Ignition",
      what: "O interpretador. Toda função começa aqui: o V8 traduz o JavaScript para bytecode e executa uma instrução por vez. É lento, mas começa na hora e, enquanto roda, anota os tipos que viu em cada operação (o feedback)."
    },
    sparkplug: {
      name: "Sparkplug",
      what: "O compilador mais rápido e mais simples: troca cada instrução de bytecode por código de máquina, sem otimizar nada. Tira o custo de interpretar, mas faz o mesmo trabalho que o Ignition."
    },
    maglev: {
      name: "Maglev",
      what: 'O compilador otimizador intermediário. Usa o feedback do Ignition para apostar nos tipos (por exemplo, "a e b sempre foram inteiros pequenos") e gera código de máquina rápido para esse caso. Compila depressa, então entra cedo.'
    },
    turbofan: {
      name: "TurboFan",
      what: "O compilador otimizador mais forte. Faz as mesmas apostas que o Maglev e muito mais otimização (inlining, eliminar verificações, escape analysis). Demora mais para compilar, então só entra em funções que continuam quentes."
    }
  };
  var SECTIONS2 = {
    bytecode: "As instruções que o Ignition executa. Quase tudo passa pelo acumulador, um registrador implícito. Em a + b, Ldar a1 carrega b no acumulador, Add a0 calcula a0 + acumulador e deixa o resultado nele, e Return devolve o acumulador. a0, a1… são os argumentos; r0, r1… são variáveis locais. Passe o mouse numa instrução para ver o que ela faz.",
    maglev: "O grafo que o Maglev montou a partir do bytecode, já com as apostas de tipo: cada linha é um nó, como CheckedSmiUntag (verifica que é um inteiro pequeno e tira a marcação) ou Int32AddWithOverflow (soma de inteiros que desotimiza se estourar).",
    code: "O código de máquina x64 gerado. Vale olhar para ver o tamanho do código e onde ficam as verificações que podem desotimizar.",
    turbofan: "O código de máquina gerado pelo TurboFan, depois de todas as otimizações.",
    top: "O código que está fora de qualquer função, no nível do script. Ele roda uma vez, mas um laço longo nele também fica quente e é otimizado no meio do laço (OSR).",
    osr: "On-stack replacement: o laço ficou quente enquanto ainda estava rodando, então o V8 compilou uma versão otimizada e trocou para ela no meio do laço, sem esperar a função ser chamada de novo.",
    deopt: "Desotimização: uma aposta do código otimizado falhou (por exemplo, chegou uma string onde só tinham chegado números). O V8 joga fora esse código, volta ao bytecode do Ignition no ponto exato em que estava e continua dali. Se a função continuar quente, ela é otimizada de novo com o tipo novo incluído."
  };
  var DEOPTS = {
    "not a Smi": "O código otimizado esperava um Smi (inteiro pequeno, guardado direto no ponteiro) e chegou outra coisa, como uma string, um double ou um objeto.",
    Smi: "O código otimizado esperava um objeto do heap e chegou um Smi (inteiro pequeno).",
    "not a heap number": "Esperava um número com casas decimais guardado no heap (HeapNumber) e chegou outra coisa.",
    "not a Number": "Esperava um número e chegou outro tipo de valor.",
    "not a String": "Esperava uma string e chegou outro tipo de valor.",
    "not a Symbol": "Esperava um Symbol e chegou outro tipo de valor.",
    "not a BigInt": "Esperava um BigInt e chegou outro tipo de valor.",
    "not a JavaScript object": "Esperava um objeto e chegou um valor primitivo.",
    "not int32": "Esperava um inteiro de 32 bits e o valor não cabe nisso (tem casas decimais ou é grande demais).",
    "not unsigned int32": "Esperava um inteiro sem sinal de 32 bits e o valor não cabe nisso.",
    "not an array index": "Esperava um índice de array válido e chegou outra chave.",
    "wrong map": "O objeto não tem o formato (map) que o código otimizado esperava: ganhou ou perdeu propriedades, ou elas foram criadas em outra ordem.",
    "map changed during operation": "O formato (map) do objeto mudou no meio da operação.",
    "wrong instance type": "O objeto é de um tipo diferente do que o código esperava.",
    "wrong call target": "A função chamada aqui não é mais a mesma que o código otimizado embutiu.",
    "wrong call target constructor": "O construtor chamado aqui não é mais o mesmo que o código otimizado embutiu.",
    "wrong value": "O valor não é a constante que o código otimizado assumiu.",
    "wrong name": "O nome da propriedade acessada não é o que o código otimizado esperava.",
    "value mismatch": "O valor não é o que o código otimizado assumiu.",
    overflow: "Uma conta com inteiros estourou o limite de 32 bits; o resultado precisa de um double.",
    "lost precision": "Converter o valor perderia precisão, então o caminho rápido não serve.",
    "lost precision or NaN": "Converter o valor perderia precisão ou daria NaN.",
    "minus zero": "O resultado foi -0, que um inteiro não representa.",
    "division by zero": "Houve divisão inteira por zero; o resultado precisa ser Infinity ou NaN.",
    "out of bounds": "O acesso foi fora dos limites do array ou da string.",
    hole: "Leu uma posição vazia de um array com buracos.",
    "hole or undefined": "Leu uma posição vazia ou undefined.",
    "the array length changed": "O tamanho do array mudou enquanto o código contava com ele fixo.",
    "failed to grow elements store": "Não conseguiu aumentar o armazenamento dos elementos do array no caminho rápido.",
    "Storing to a constant field": "Escreveu num campo que o V8 tinha tratado como constante.",
    "dependent map was deprecated": "O formato de um objeto do qual o código dependia ficou obsoleto.",
    "dependent prototype chain changed": "A cadeia de protótipos da qual o código dependia mudou.",
    "dependent property cell changed": "Uma variável global da qual o código dependia mudou.",
    "dependent field type changed": "O tipo de um campo do qual o código dependia mudou.",
    "dependent field representation changed": "A forma de guardar um campo (Smi, double, objeto) mudou.",
    "prepare for on stack replacement (OSR)": "Saiu do código atual para entrar na versão otimizada no meio do laço (OSR).",
    "exit from OSR'd inner loop": "Saiu da versão otimizada de um laço interno (OSR) ao terminar o laço.",
    "loop speculation failed": "Uma suposição feita sobre o laço não valeu.",
    "unexpected context extension": "Um eval ou with criou variáveis que o código não esperava.",
    "%_DeoptimizeNow": "O próprio script pediu a desotimização com %DeoptimizeNow."
  };
  function deoptReason(reason) {
    if (DEOPTS[reason]) return DEOPTS[reason];
    if (reason.startsWith("Insufficient type feedback"))
      return "Esta parte nunca tinha rodado quando a função foi otimizada, então não havia tipos anotados para ela. O código otimizado põe uma saída aqui e, quando ela é usada pela primeira vez, volta ao Ignition para aprender os tipos.";
    return void 0;
  }
  var DEOPT_KINDS = {
    "deopt-eager": "imediata: a verificação falhou ali mesmo, antes de executar a operação",
    "deopt-lazy": "adiada: o código ficou inválido enquanto estava na pilha e só sai quando a execução voltar para ele",
    "deopt-soft": "por falta de feedback: o caminho nunca tinha rodado"
  };
  var BYTECODES = {
    Ldar: "Copia um registrador para o acumulador.",
    Star: "Copia o acumulador para um registrador.",
    Mov: "Copia um registrador para outro.",
    LdaZero: "Põe 0 no acumulador.",
    LdaSmi: "Põe um inteiro pequeno (Smi) no acumulador.",
    LdaUndefined: "Põe undefined no acumulador.",
    LdaNull: "Põe null no acumulador.",
    LdaTheHole: 'Põe o valor interno "hole" no acumulador, usado para variáveis ainda não inicializadas (TDZ).',
    LdaTrue: "Põe true no acumulador.",
    LdaFalse: "Põe false no acumulador.",
    LdaConstant: "Põe no acumulador uma constante da tabela de constantes da função (strings, números grandes, funções internas).",
    LdaGlobal: "Lê uma variável global para o acumulador.",
    StaGlobal: "Escreve o acumulador numa variável global.",
    LdaContextSlot: "Lê uma variável capturada por closure, guardada num contexto.",
    LdaCurrentContextSlot: "Lê uma variável capturada por closure, guardada no contexto atual.",
    StaContextSlot: "Escreve numa variável capturada por closure.",
    StaCurrentContextSlot: "Escreve numa variável capturada por closure, no contexto atual.",
    PushContext: "Entra num novo escopo de variáveis capturadas.",
    PopContext: "Sai de um escopo de variáveis capturadas.",
    GetNamedProperty: "Lê obj.nome para o acumulador, usando o inline cache para lembrar o formato do objeto.",
    GetKeyedProperty: "Lê obj[chave] para o acumulador.",
    SetNamedProperty: "Escreve obj.nome = acumulador.",
    SetKeyedProperty: "Escreve obj[chave] = acumulador.",
    DefineNamedOwnProperty: "Cria a propriedade no próprio objeto, como num literal { a: 1 }.",
    DefineKeyedOwnProperty: "Cria a propriedade com chave calculada no próprio objeto.",
    Add: "Calcula registrador + acumulador e guarda no acumulador, anotando os tipos vistos (feedback).",
    Sub: "Calcula registrador - acumulador.",
    Mul: "Calcula registrador * acumulador.",
    Div: "Calcula registrador / acumulador.",
    Mod: "Calcula registrador % acumulador.",
    Exp: "Calcula registrador ** acumulador.",
    AddSmi: "Soma uma constante inteira pequena ao acumulador.",
    SubSmi: "Subtrai uma constante inteira pequena do acumulador.",
    MulSmi: "Multiplica o acumulador por uma constante inteira pequena.",
    DivSmi: "Divide o acumulador por uma constante inteira pequena.",
    ModSmi: "Resto da divisão do acumulador por uma constante inteira pequena.",
    BitwiseOr: "Calcula registrador | acumulador.",
    BitwiseAnd: "Calcula registrador & acumulador.",
    BitwiseXor: "Calcula registrador ^ acumulador.",
    ShiftLeft: "Calcula registrador << acumulador.",
    ShiftRight: "Calcula registrador >> acumulador.",
    ShiftRightLogical: "Calcula registrador >>> acumulador.",
    Inc: "Soma 1 ao acumulador.",
    Dec: "Subtrai 1 do acumulador.",
    Negate: "Troca o sinal do acumulador.",
    BitwiseNot: "Faz ~ no acumulador.",
    LogicalNot: "Faz ! num acumulador que já é booleano.",
    ToBooleanLogicalNot: "Converte o acumulador para booleano e faz !.",
    TypeOf: "Põe typeof do acumulador no acumulador.",
    TestEqual: "Calcula registrador == acumulador e põe true ou false no acumulador.",
    TestEqualStrict: "Calcula registrador === acumulador.",
    TestLessThan: "Calcula registrador < acumulador.",
    TestGreaterThan: "Calcula registrador > acumulador.",
    TestLessThanOrEqual: "Calcula registrador <= acumulador.",
    TestGreaterThanOrEqual: "Calcula registrador >= acumulador.",
    TestInstanceOf: "Calcula registrador instanceof acumulador.",
    TestIn: "Calcula registrador in acumulador.",
    TestNull: "Testa se o acumulador é null.",
    TestUndefined: "Testa se o acumulador é undefined.",
    TestTypeOf: 'Testa typeof x === "algum tipo" de uma vez só.',
    ToNumber: "Converte o acumulador para número.",
    ToNumeric: "Converte o acumulador para número ou BigInt.",
    ToString: "Converte o acumulador para string.",
    ToObject: "Converte o acumulador para objeto.",
    ToName: "Converte o acumulador para uma chave de propriedade (string ou Symbol).",
    CallProperty: "Chama obj.metodo(...), com obj como this.",
    CallProperty0: "Chama obj.metodo() sem argumentos.",
    CallProperty1: "Chama obj.metodo(x) com um argumento.",
    CallProperty2: "Chama obj.metodo(x, y) com dois argumentos.",
    CallUndefinedReceiver: "Chama uma função solta, f(...), com this undefined.",
    CallUndefinedReceiver0: "Chama f() sem argumentos.",
    CallUndefinedReceiver1: "Chama f(x) com um argumento.",
    CallUndefinedReceiver2: "Chama f(x, y) com dois argumentos.",
    CallAnyReceiver: "Chama uma função com um this qualquer.",
    CallWithSpread: "Chama f(...args).",
    CallRuntime: "Chama uma função do runtime em C++ do V8.",
    CallJSRuntime: "Chama uma função interna do V8 escrita em JavaScript ou Torque.",
    InvokeIntrinsic: "Chama uma operação interna do V8 que tem caminho rápido no interpretador.",
    Construct: "Faz new F(...).",
    ConstructWithSpread: "Faz new F(...args).",
    CreateClosure: "Cria uma função nova (closure) a partir de uma função interna.",
    CreateObjectLiteral: "Cria um objeto a partir de um literal { ... }, copiando um modelo pronto.",
    CreateEmptyObjectLiteral: "Cria {}.",
    CreateArrayLiteral: "Cria um array a partir de um literal [ ... ].",
    CreateEmptyArrayLiteral: "Cria [].",
    CreateRegExpLiteral: "Cria uma expressão regular a partir de um literal /.../.",
    CreateFunctionContext: "Cria o contexto que guarda as variáveis desta função que são capturadas por closures.",
    CreateBlockContext: "Cria o contexto de um bloco com variáveis capturadas.",
    CreateMappedArguments: "Cria o objeto arguments ligado aos parâmetros.",
    CreateUnmappedArguments: "Cria o objeto arguments sem ligação com os parâmetros (modo estrito).",
    CreateRestParameter: "Cria o array do ...rest.",
    Jump: "Pula para outra instrução.",
    JumpLoop: "Volta ao começo do laço. É aqui que o V8 conta as voltas e pode decidir otimizar o laço (OSR).",
    JumpIfTrue: "Pula se o acumulador é true.",
    JumpIfFalse: "Pula se o acumulador é false.",
    JumpIfToBooleanTrue: "Converte o acumulador para booleano e pula se for true.",
    JumpIfToBooleanFalse: "Converte o acumulador para booleano e pula se for false.",
    JumpIfNull: "Pula se o acumulador é null.",
    JumpIfNotNull: "Pula se o acumulador não é null.",
    JumpIfUndefined: "Pula se o acumulador é undefined.",
    JumpIfNotUndefined: "Pula se o acumulador não é undefined.",
    JumpIfUndefinedOrNull: "Pula se o acumulador é undefined ou null.",
    JumpIfJSReceiver: "Pula se o acumulador é um objeto.",
    SwitchOnSmiNoFeedback: "Pula para um de vários destinos conforme um inteiro, como num switch.",
    ForInPrepare: "Prepara a lista de chaves de um for-in.",
    ForInNext: "Pega a próxima chave de um for-in.",
    ForInStep: "Avança o índice de um for-in.",
    GetIterator: "Chama obj[Symbol.iterator]() para começar um for-of ou spread.",
    Throw: "Lança o acumulador como exceção.",
    ReThrow: "Relança uma exceção.",
    Return: "Devolve o acumulador para quem chamou.",
    ThrowReferenceErrorIfHole: "Lança ReferenceError se a variável ainda não foi inicializada (TDZ de let e const).",
    SuspendGenerator: "Pausa um generator ou função async, guardando os registradores.",
    ResumeGenerator: "Retoma um generator ou função async, restaurando os registradores.",
    Wide: "Prefixo: a próxima instrução usa operandos de 16 bits.",
    ExtraWide: "Prefixo: a próxima instrução usa operandos de 32 bits.",
    Debugger: "A instrução debugger;."
  };
  function bytecodeHelp(mnemonic) {
    if (/^Star\d+$/.test(mnemonic)) return `Copia o acumulador para o registrador r${mnemonic.slice(4)} (forma curta de Star).`;
    return BYTECODES[mnemonic];
  }

  // src/lab/dumps.ts
  var nameLink = (name, at2, cls = "") => `<a data-name="${name}"${cls ? ` class="${cls}"` : ""} href="${at2.path === "v8/src/interpreter/bytecodes.h" ? symbolURL(name) : urlOf(at2.path, at2.line)}">${name}</a>`;
  var linkNames = (text, run) => escapeHTML(text).replace(/\b[A-Z][A-Za-z0-9_]*\b/g, (w) => run.names[w] ? nameLink(w, run.names[w]) : w);
  var OP = /^\s*(?:\d+ [SE]> )?\s*0x[0-9a-f]+ @\s*(\d+) : (?:[0-9a-f]{2} )*\s*([A-Z]\w*)((?:\.\w+)*)(.*)$/;
  function bytecodeHTML(text, run) {
    return text.split("\n").flatMap((line) => {
      const m = OP.exec(line);
      if (!m) return [];
      const [, offset, op, wide, rest] = m, at2 = run.names[op];
      const name = at2 ? nameLink(op, at2, "lab-op") : `<a data-name="${op}" class="lab-op" href="${symbolURL(op)}">${op}</a>`;
      return [`<span class="lab-row"><i>${offset.padStart(4)}</i>${name}${escapeHTML(wide)}${linkNames(rest.replace(/,?\s*(?:EmbeddedFeedback|FBV)\[[^\]]*\]/g, ""), run)}</span>`];
    }).join("");
  }
  var codeHTML = (text, run) => text.split("\n").map((line) => `<span class="lab-row">${linkNames(line, run)}</span>`).join("");

  // src/lab/Graph.tsx
  var CH = 8.1;
  var ROW2 = 22;
  var HEAD2 = 38;
  var PAD = 10;
  var GAP_X = 48;
  var GAP_Y = 64;
  var LANE = 18;
  var MIN_W = 190;
  var MAX_W = 460;
  var label = (n) => `n${n.id} ${n.op}${n.args ? `(${n.args})` : ""}${n.inputs.length ? ` ${n.inputs.map((i) => `n${i}`).join(", ")}` : ""}`;
  function place2(graph) {
    const index = new Map(graph.blocks.map((b, i) => [b.id, i]));
    const placed = graph.blocks.map((block, i) => {
      const widest = Math.max(block.id.length + block.note.length + 4, ...block.rows.map((r) => r.kind === "node" ? label(r.node).length + (r.node.deopt ? 10 : 4) : r.text.length + 7));
      return { block, index: i, layer: 0, col: -1, x: 0, y: 0, w: Math.min(MAX_W, Math.max(MIN_W, widest * CH + 2 * PAD)), h: HEAD2 + block.rows.length * ROW2 + PAD };
    });
    const taken = /* @__PURE__ */ new Set();
    const claim = (p, col) => {
      while (taken.has(`${p.layer}:${col}`)) col++;
      p.col = col;
      taken.add(`${p.layer}:${col}`);
    };
    for (const p of placed) {
      for (const id of p.block.next) {
        const t = placed[index.get(id) ?? -1];
        if (t && t.index > p.index) t.layer = Math.max(t.layer, p.layer + 1);
      }
    }
    const order2 = [...placed].sort((a, b) => a.layer - b.layer || a.index - b.index);
    const wanted = /* @__PURE__ */ new Map();
    for (const p of order2) {
      claim(p, wanted.get(p) ?? 0);
      p.block.next.forEach((id, k) => {
        const t = placed[index.get(id) ?? -1];
        if (!t || t.index <= p.index) return;
        const col = p.col + (p.block.next.length > 1 ? k : 0);
        wanted.set(t, Math.min(wanted.get(t) ?? Infinity, col));
      });
    }
    const colW = [], rowH = [];
    for (const p of placed) {
      colW[p.col] = Math.max(colW[p.col] ?? 0, p.w);
      rowH[p.layer] = Math.max(rowH[p.layer] ?? 0, p.h);
    }
    const colX = colW.map((_, i) => colW.slice(0, i).reduce((s, w) => s + (w ?? 0) + GAP_X, 0));
    const rowY = rowH.map((_, i) => rowH.slice(0, i).reduce((s, h) => s + (h ?? 0) + GAP_Y, 0));
    for (const p of placed) {
      p.x = colX[p.col] + ((colW[p.col] ?? p.w) - p.w) / 2;
      p.y = rowY[p.layer];
    }
    const width = colX.length ? colX[colX.length - 1] + (colW[colW.length - 1] ?? 0) : 0, height = rowY.length ? rowY[rowY.length - 1] + (rowH[rowH.length - 1] ?? 0) : 0;
    return { placed, index, width, height };
  }
  var BRANCH = ["sim", "não"];
  function stairs(points, u = 4) {
    const p = points.filter((q, i) => !i || Math.abs(q[0] - points[i - 1][0]) + Math.abs(q[1] - points[i - 1][1]) >= 1);
    const dir = (a, b) => [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])];
    const len = (a, b) => Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
    const out = [p[0]];
    for (let i = 1; i < p.length - 1; i++) {
      const a = dir(p[i - 1], p[i]), b = dir(p[i], p[i + 1]), [x, y] = p[i];
      if (a[0] === b[0] && a[1] === b[1] || Math.min(len(p[i - 1], p[i]), len(p[i], p[i + 1])) < 4 * u) {
        out.push([x, y]);
        continue;
      }
      const at2 = (m, n) => [x - a[0] * m * u + b[0] * n * u, y - a[1] * m * u + b[1] * n * u];
      out.push(at2(2, 0), at2(2, 1), at2(1, 1), at2(1, 2), at2(0, 2));
    }
    out.push(p[p.length - 1]);
    return `M${out.map((q) => q.join(",")).join("L")}`;
  }
  function edges(graph) {
    const { placed, index, width, height } = place2(graph);
    const forward = [], back2 = [], tags = [];
    let lanes = 0;
    for (const p of placed) {
      const n = p.block.next.length;
      p.block.next.forEach((id, k) => {
        const t = placed[index.get(id) ?? -1];
        if (!t) return;
        if (t.index > p.index) {
          const sx = Math.round(p.x + p.w * (k + 1) / (n + 1)), sy = p.y + p.h + 10, tx = Math.round(t.x + t.w / 2), ty = t.y, mid = Math.round(sy + (ty - sy) / 2);
          forward.push(
            stairs(
              Math.abs(sx - tx) < 2 ? [
                [tx, sy],
                [tx, ty - 2]
              ] : [
                [sx, sy],
                [sx, mid],
                [tx, mid],
                [tx, ty - 2]
              ]
            )
          );
          if (n > 1) tags.push({ x: sx + 8, y: sy + 12, text: BRANCH[k] ?? "" });
        } else {
          const lane = width + 24 + LANE * lanes++, sy = p.y + p.h - 16, ty = t.y + 16, sx = p.x + p.w, tx = t.x + t.w;
          back2.push(
            stairs([
              [sx, sy],
              [lane, sy],
              [lane, ty],
              [tx + 2, ty]
            ])
          );
          tags.push({ x: lane + 8, y: (sy + ty) / 2, text: "laço" });
        }
      });
    }
    return { placed, forward, back: back2, tags, width: width + (lanes ? 24 + LANE * lanes + 40 : 0), height };
  }
  var opLink = (op, run) => {
    const at2 = run.names[op];
    return at2 ? urlOf(at2.path, at2.line) : symbolURL(op);
  };
  function NodeRow({ node, run }) {
    const tip = node.deopt === "eager" ? `Verifica uma aposta de tipo; se falhar, desotimiza e volta ao bytecode @${node.at}` : node.deopt === "lazy" ? `Pode invalidar o código; a desotimização acontece ao voltar para cá (@${node.at})` : void 0;
    return /* @__PURE__ */ jsxs("li", { class: `gn${node.deopt ? " risky" : ""}`, "data-n": String(node.id), "data-in": node.inputs.join(" "), children: [
      /* @__PURE__ */ jsxs("i", { children: [
        "n",
        node.id
      ] }),
      /* @__PURE__ */ jsx("a", { class: "op", "data-name": node.op, href: opLink(node.op, run), children: node.op }),
      node.args && /* @__PURE__ */ jsxs("span", { class: "args", children: [
        "(",
        node.args,
        ")"
      ] }),
      node.inputs.length > 0 && /* @__PURE__ */ jsx("span", { class: "ins", children: node.inputs.map((i) => `n${i}`).join(" ") }),
      tip && /* @__PURE__ */ jsxs("b", { class: "dx", title: tip, children: [
        "@",
        node.at
      ] })
    ] });
  }
  function GraphView({ graph, run }) {
    const { placed, forward, back: back2, tags, width, height } = edges(graph);
    return /* @__PURE__ */ jsxs("div", { class: "lab-graph", children: [
      graph.constants.length > 0 && /* @__PURE__ */ jsx("ul", { class: "g-constants", "aria-label": "Constantes", children: graph.constants.map((c) => /* @__PURE__ */ jsxs("li", { class: "gn", "data-n": String(c.id), "data-in": "", children: [
        /* @__PURE__ */ jsxs("i", { children: [
          "n",
          c.id
        ] }),
        /* @__PURE__ */ jsx("span", { children: c.args || c.op })
      ] })) }),
      /* @__PURE__ */ jsxs("div", { class: "g-canvas", style: `width:${width}px;height:${height + 12}px`, children: [
        /* @__PURE__ */ jsxs("svg", { width, height: height + 12, "aria-hidden": "true", children: [
          /* @__PURE__ */ jsxs("defs", { children: [
            /* @__PURE__ */ jsx("marker", { id: "g-arrow", class: "px-arrow", viewBox: "0 0 12 20", refX: "12", refY: "10", markerWidth: "12", markerHeight: "20", markerUnits: "userSpaceOnUse", orient: "auto", children: /* @__PURE__ */ jsx("path", { d: "M0,0H4V4H8V8H12V12H8V16H4V20H0Z" }) }),
            /* @__PURE__ */ jsx("pattern", { id: "g-dust", class: "px-dust", width: "16", height: "12", patternUnits: "userSpaceOnUse", children: /* @__PURE__ */ jsx("path", { d: "M0,0h4v4h-4zM8,0h4v4h-4zM4,4h4v4h-4zM12,8h4v4h-4z" }) }),
            /* @__PURE__ */ jsx("marker", { id: "g-back", class: "px-arrow back", viewBox: "0 0 12 20", refX: "12", refY: "10", markerWidth: "12", markerHeight: "20", markerUnits: "userSpaceOnUse", orient: "auto", children: /* @__PURE__ */ jsx("path", { d: "M0,0H4V4H8V8H12V12H8V16H4V20H0Z" }) })
          ] }),
          placed.map((p) => /* @__PURE__ */ jsx("rect", { x: p.x + 4, y: p.y + p.h, width: p.w - 8, height: "10", fill: "url(#g-dust)" })),
          forward.map((d) => /* @__PURE__ */ jsx("path", { class: "px-wire", d, "marker-end": "url(#g-arrow)" })),
          back2.map((d) => /* @__PURE__ */ jsx("path", { class: "px-wire back", d, "marker-end": "url(#g-back)" }))
        ] }),
        tags.map((t) => /* @__PURE__ */ jsx("span", { class: `g-tag${t.text === "laço" ? " loop" : ""}`, style: `left:${t.x}px;top:${t.y - 11}px`, children: t.text })),
        placed.map((p) => /* @__PURE__ */ jsxs("section", { class: "g-block", "data-block": p.block.id, style: `left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px`, children: [
          /* @__PURE__ */ jsxs("div", { class: "g-head", children: [
            p.block.id,
            p.block.note && /* @__PURE__ */ jsx("span", { children: p.block.note })
          ] }),
          /* @__PURE__ */ jsx("ol", { children: p.block.rows.map(
            (r) => r.kind === "node" ? /* @__PURE__ */ jsx(NodeRow, { node: r.node, run }) : /* @__PURE__ */ jsxs("li", { class: "gb", title: "A instrução de bytecode que os nós abaixo implementam", children: [
              /* @__PURE__ */ jsxs("i", { children: [
                "@",
                r.offset
              ] }),
              /* @__PURE__ */ jsx("span", { children: r.text })
            ] })
          ) })
        ] }))
      ] })
    ] });
  }
  function lightGraph(row) {
    const graph = row?.closest(".lab-graph");
    for (const el of document.querySelectorAll(".lab-graph .lit, .lab-graph .feeds, .lab-graph .fed")) el.classList.remove("lit", "feeds", "fed");
    if (!row || !graph) return;
    const id = row.dataset.n, inputs = new Set((row.dataset.in ?? "").split(" ").filter(Boolean));
    row.classList.add("lit");
    for (const el of graph.querySelectorAll(".gn[data-n]")) {
      if (inputs.has(el.dataset.n)) el.classList.add("feeds");
      if ((el.dataset.in ?? "").split(" ").includes(id)) el.classList.add("fed");
    }
  }

  // src/lab/maglev.ts
  var DRAWING = /^[\s│╭╰─►◄▼↓┃]*/;
  var NODE = /^(\d+)\/(\d+): (.+)$/;
  var MOVE = /^\d+: (?:Constant)?GapMove\b/;
  var BLOCK2 = /^Block (b\d+)\s*(.*)$/;
  var BYTECODE = /^(\d+) : (?:[0-9a-f]{2} )+\s*(.+)$/;
  var DEOPT = /^[↱↳] (eager|lazy) @(-?\d+)/;
  function constant(raw2) {
    const object = /<([^>]+)>/.exec(raw2)?.[1];
    if (!object) return raw2;
    return object.replace(/\s*\(sfi = [^)]*\)/, "").replace(/^String\[\d+\]: /, "");
  }
  function parseNode(id, rest) {
    const body = rest.split(" → ")[0].split(", live range")[0];
    const op = /^[^\s([]+/.exec(body)?.[0] ?? body;
    let after = body.slice(op.length);
    let args = "";
    const call = /^\(((?:[^()]|\([^)]*\))*)\)/.exec(after);
    if (call) {
      args = call[1];
      after = after.slice(call[0].length);
    }
    const inputs = [...after.matchAll(/v-?\d+\/n(\d+)/g)].map((m) => +m[1]);
    if (op.startsWith("φ")) {
      const phi = /^\s*(\S+)\s*\(([^)]*)\)/.exec(after);
      if (phi) {
        args = phi[1];
        inputs.push(...[...phi[2].matchAll(/n(\d+)/g)].map((m) => +m[1]));
      }
    }
    if (op.endsWith("Constant")) args = constant(args);
    return { id, op, args, inputs, deopt: "", at: "" };
  }
  function parseGraph(text) {
    const start2 = text.indexOf("\nGraph\n");
    if (start2 < 0) return null;
    const graph = { constants: [], blocks: [] };
    let block = null, eager = null, last2 = null;
    for (const raw2 of text.slice(start2 + 7).split("\n")) {
      const line = raw2.replace(DRAWING, "").trim();
      if (!line || line.startsWith("0x") || line.startsWith("with ") || line.startsWith("- ")) continue;
      if (line.startsWith("-----")) break;
      const opened2 = BLOCK2.exec(line);
      if (opened2) {
        block = { id: opened2[1], note: opened2[2].replace(/\(effects:.*$/, "").trim(), rows: [], next: [] };
        graph.blocks.push(block);
        continue;
      }
      const deopt = DEOPT.exec(line);
      if (deopt) {
        if (deopt[1] === "eager") eager = deopt[2];
        else if (last2 && !last2.deopt) Object.assign(last2, { deopt: "lazy", at: deopt[2] });
        continue;
      }
      if (MOVE.test(line)) continue;
      const node = NODE.exec(line);
      if (node) {
        const parsed = parseNode(+node[2], node[3]);
        if (eager !== null) Object.assign(parsed, { deopt: "eager", at: eager });
        eager = null;
        last2 = parsed;
        if (!block) {
          graph.constants.push(parsed);
          continue;
        }
        block.rows.push({ kind: "node", node: parsed });
        const targets = [...node[3].split(" → ")[0].matchAll(/\s(b\d+)\b/g)].map((m) => m[1]);
        if (targets.length) block.next = targets;
        continue;
      }
      const code2 = BYTECODE.exec(line);
      if (code2 && block) {
        const op = code2[2].replace(/,?\s*(?:EmbeddedFeedback|FBV)\[[^\]]*\]/g, "").trim();
        block.rows.push({ kind: "bytecode", offset: +code2[1], text: op });
      }
    }
    return graph.blocks.length ? graph : null;
  }

  // src/lab/story.ts
  var tierOf = (s) => /TURBOFAN/.test(s) ? "turbofan" : /MAGLEV/.test(s) ? "maglev" : /SPARKPLUG/.test(s) ? "sparkplug" : null;
  var ms = (n) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} ms`;
  function story(sections) {
    const steps = [], marked2 = /* @__PURE__ */ new Map();
    for (const s of sections) {
      if (s.kind !== "tier" && s.kind !== "deopt") continue;
      for (const line of s.text.split("\n")) {
        const marking = /^\[marking .* for optimization to (\w+).*reason: ([^\]]+)\]/.exec(line);
        const done = /^\[completed compiling .*\(target (\w+)\)( OSR)? - took ([\d., ]+) ms\]/.exec(line);
        const bailout = /^\[bailout \(kind: ([^,]+), reason: ([^)]+)\).*?<Code (\w+)>.*?bytecode offset (\d+)/.exec(line);
        if (marking) {
          const tier = tierOf(marking[1]);
          if (tier) marked2.set(tier, marking[2].trim());
        } else if (done) {
          const tier = tierOf(done[1]);
          if (tier) steps.push({ kind: "up", tier, osr: !!done[2], ms: done[3].split(",").reduce((n, x) => n + +x, 0), reason: marked2.get(tier) ?? "" });
        } else if (bailout) steps.push({ kind: "down", how: bailout[1], reason: bailout[2], tier: tierOf(bailout[3]), offset: bailout[4] });
      }
    }
    return steps;
  }
  function stops(steps) {
    const out = [{ title: "Ignition", sub: "interpretada", kind: "" }];
    for (const s of steps) {
      if (s.kind === "up") out.push({ title: TIERS[s.tier].name, sub: `${s.osr ? "OSR · " : ""}${ms(s.ms)}`, kind: "" });
      else out.push({ title: "Desotimizou", sub: `${s.reason} · @${s.offset}`, kind: "bad" });
    }
    const top = out.findLastIndex((s) => s.kind !== "bad");
    if (top > 0) out[top].kind = "hot";
    return out;
  }
  function functionsOf(run) {
    const groups = Map.groupBy(
      run.sections.filter((s) => s.kind !== "output"),
      (s) => s.title
    );
    const level = (f) => f.steps.filter((s) => s.kind === "up").length;
    return [...groups].map(([title2, sections]) => ({ title: title2, sections, steps: story(sections) })).sort((a, b) => +!a.title - +!b.title || level(b) - level(a));
  }
  var anchor = (fn) => `fn-${fn.title || "script"}`;
  var summary = (fn) => {
    const all = stops(fn.steps), top = all.findLast((s) => s.kind !== "bad");
    return `${all.length > 1 ? `chegou ao ${top.title}` : "só interpretada"}${all.some((s) => s.kind === "bad") ? " · desotimizou" : ""}`;
  };

  // src/lab/Path.tsx
  function Reason({ reason, run }) {
    const at2 = run.reasons[reason];
    return at2 ? /* @__PURE__ */ jsx("a", { class: "lab-reason", href: urlOf(at2.path, at2.line), title: `${at2.path}:${at2.line}`, children: reason }) : /* @__PURE__ */ jsx("code", { class: "lab-reason", children: reason });
  }
  var W = 196;
  var H = 58;
  var GAP = 64;
  function Path({ steps }) {
    const all = stops(steps), width = all.length * W + (all.length - 1) * GAP, fell = all.findIndex((s) => s.kind === "bad");
    const fit = (text, size2) => text.slice(0, Math.floor((W - 28) / (size2 * 0.6)));
    return /* @__PURE__ */ jsx("div", { class: "lab-path", children: /* @__PURE__ */ jsxs("svg", { viewBox: `-4 0 ${width + 8} ${H + (fell > 0 ? 56 : 18)}`, style: `width:${width + 8}px;height:${H + (fell > 0 ? 56 : 18)}px`, role: "img", "aria-label": all.map((s) => s.title).join(" → "), children: [
      /* @__PURE__ */ jsxs("defs", { children: [
        /* @__PURE__ */ jsx("marker", { id: "px-arrow", class: "px-arrow", viewBox: "0 0 12 20", refX: "12", refY: "10", markerWidth: "12", markerHeight: "20", markerUnits: "userSpaceOnUse", orient: "auto", children: /* @__PURE__ */ jsx("path", { d: "M0,0H4V4H8V8H12V12H8V16H4V20H0Z" }) }),
        /* @__PURE__ */ jsx("marker", { id: "px-back", class: "px-arrow back", viewBox: "0 0 12 20", refX: "12", refY: "10", markerWidth: "12", markerHeight: "20", markerUnits: "userSpaceOnUse", orient: "auto", children: /* @__PURE__ */ jsx("path", { d: "M0,0H4V4H8V8H12V12H8V16H4V20H0Z" }) }),
        /* @__PURE__ */ jsx("pattern", { id: "px-dust", class: "px-dust", width: "16", height: "12", patternUnits: "userSpaceOnUse", children: /* @__PURE__ */ jsx("path", { d: "M0,0h4v4h-4zM8,0h4v4h-4zM4,4h4v4h-4zM12,8h4v4h-4z" }) })
      ] }),
      all.slice(1).map((s, i) => /* @__PURE__ */ jsx("path", { class: `px-wire${s.kind === "bad" ? " bad" : ""}`, d: `M${i * (W + GAP) + W},${H / 2}H${(i + 1) * (W + GAP) - 2}`, "marker-end": "url(#px-arrow)" })),
      fell > 0 && /* @__PURE__ */ jsx("path", { class: "px-wire back", d: `M${fell * (W + GAP) + W / 2},${H + 12}V${H + 40}H${W / 2}V${H + 16}`, "marker-end": "url(#px-back)" }),
      all.map((s, i) => {
        const x = i * (W + GAP);
        return /* @__PURE__ */ jsxs("g", { class: `px-node ${s.kind}`, children: [
          /* @__PURE__ */ jsx("rect", { class: "px-fall", x: x + 4, y: H, width: W - 8, height: "10", fill: "url(#px-dust)" }),
          /* @__PURE__ */ jsx("path", { class: "px-body", d: `M${x + 4},0H${x + W - 4}V4H${x + W}V${H - 4}H${x + W - 4}V${H}H${x + 4}V${H - 4}H${x}V4H${x + 4}Z` }),
          /* @__PURE__ */ jsx("text", { class: "px-title", x: x + 14, y: "27", children: fit(s.title, 20) }),
          /* @__PURE__ */ jsx("text", { class: "px-sub", x: x + 14, y: "45", children: fit(s.sub, 13) })
        ] });
      })
    ] }) });
  }
  function Falls({ steps, run }) {
    return /* @__PURE__ */ jsx(Fragment, { children: steps.flatMap(
      (f) => f.kind === "down" ? [
        /* @__PURE__ */ jsxs("p", { class: "lab-fall", title: `Desotimização ${DEOPT_KINDS[f.how] ?? f.how}.`, children: [
          /* @__PURE__ */ jsx("strong", { children: "Por que desotimizou?" }),
          " ",
          deoptReason(f.reason) ?? "",
          " Voltou ao Ignition no bytecode @",
          f.offset,
          ". ",
          /* @__PURE__ */ jsx(Reason, { reason: f.reason, run })
        ] })
      ] : []
    ) });
  }

  // src/lab/FnPart.tsx
  var VIEWS2 = [
    ["graph", "Grafo do Maglev"],
    ["bytecode", "Bytecode"],
    ["code", "Máquina (Maglev)"],
    ["turbofan", "Máquina (TurboFan)"]
  ];
  function View({ kind, sections, run }) {
    if (kind === "graph") {
      const graphs = sections.filter((s) => s.kind === "maglev").flatMap((s) => parseGraph(s.text) ?? []);
      return /* @__PURE__ */ jsxs(Fragment, { children: [
        /* @__PURE__ */ jsxs("p", { class: "lab-why", children: [
          "Passe o mouse num nó: as entradas dele acendem em azul e quem usa o resultado acende em branco. Os nós com ",
          /* @__PURE__ */ jsx("span", { class: "warn", children: "@N" }),
          " verificam uma aposta de tipo e, se ela falhar, voltam ao bytecode N."
        ] }),
        graphs.map((g, i) => /* @__PURE__ */ jsxs(Fragment, { children: [
          graphs.length > 1 && /* @__PURE__ */ jsxs("h4", { class: "lab-again", children: [
            i + 1,
            "ª compilação"
          ] }),
          /* @__PURE__ */ jsx(GraphView, { graph: g, run })
        ] }))
      ] });
    }
    const text = sections.filter((s) => s.kind === kind).map((s) => s.text).join("\n");
    return /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsx("p", { class: "lab-why", children: SECTIONS2[kind] }),
      /* @__PURE__ */ jsx("pre", { class: "lab-dump", html: kind === "bytecode" ? bytecodeHTML(text, run) : codeHTML(text, run) })
    ] });
  }
  function FnPart({ fn, run }) {
    const has = (kind) => fn.sections.some((s) => s.kind === (kind === "graph" ? "maglev" : kind) && (kind !== "graph" || parseGraph(s.text)));
    const views = VIEWS2.filter(([kind]) => has(kind)), open2 = views[0]?.[0] ?? "";
    const ups = fn.steps.filter((s) => s.kind === "up").length, downs = fn.steps.length - ups;
    return /* @__PURE__ */ jsxs("section", { class: "lab-fn", id: anchor(fn), "data-fn": fn.title, children: [
      /* @__PURE__ */ jsx("h2", { children: fn.title ? /* @__PURE__ */ jsx("code", { children: fn.title }) : "Script" }),
      /* @__PURE__ */ jsxs("p", { class: "lab-where", children: [
        !fn.title && `${SECTIONS2.top} `,
        ups ? `Otimizada ${ups === 1 ? "uma vez" : `${ups} vezes`}` : "Não ficou quente o bastante para ser otimizada",
        downs ? `, desotimizada ${downs === 1 ? "uma vez" : `${downs} vezes`}.` : "."
      ] }),
      /* @__PURE__ */ jsx(Path, { steps: fn.steps }),
      /* @__PURE__ */ jsx(Falls, { steps: fn.steps, run }),
      views.length > 0 && /* @__PURE__ */ jsxs("div", { class: "lab-box", children: [
        /* @__PURE__ */ jsx("div", { class: "lab-bar lab-views", role: "group", "aria-label": "Visões", children: views.map(([kind, label2]) => /* @__PURE__ */ jsx("button", { type: "button", "data-view": kind, "aria-pressed": String(kind === open2), children: label2 })) }),
        views.map(([kind]) => /* @__PURE__ */ jsx("div", { class: "lab-view", "data-view": kind, hidden: kind !== open2, children: /* @__PURE__ */ jsx(View, { kind, sections: fn.sections, run }) }))
      ] })
    ] });
  }

  // src/lab/js.ts
  var WORDS = new Set(
    "async await break case catch class const continue debugger default delete do else export extends false finally for function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while with yield".split(
      " "
    )
  );
  var TOKEN = /(\/\/.*)|(\/\*[\s\S]*?(?:\*\/|$))|("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|`(?:[^`\\]|\\.)*`?)|(\b\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?n?\b|\b0x[\da-f]+\b)|([A-Za-z_$][\w$]*)(?=\s*\()|([A-Za-z_$][\w$]*)/gi;
  function highlight(line) {
    let html = "", at2 = 0, after = "";
    for (const m of line.matchAll(TOKEN)) {
      html += escapeHTML(line.slice(at2, m.index));
      const [text, note, block, str, num, call, word] = m;
      const cls = note || block ? 3 : str ? 2 : num ? 4 : WORDS.has(text) ? 1 : call || after === "function" ? 7 : word && /^[A-Z]/.test(word) ? 6 : 0;
      html += cls ? `<i class="t${cls}">${escapeHTML(text)}</i>` : escapeHTML(text);
      if (word || call) after = text;
      at2 = m.index + text.length;
    }
    return html + escapeHTML(line.slice(at2));
  }

  // src/lab/NodeCard.tsx
  var ROLE = { ignition: "Ignition", maglev: "Maglev", turbofan: "TurboFan", codegen: "Codegen" };
  var NodeCard = ({ name, run, op }) => {
    const def = run.names[name], roles = run.roles?.[name] ?? [], help = op ? bytecodeHelp(name) : void 0;
    return /* @__PURE__ */ jsxs("div", { class: "roles", children: [
      /* @__PURE__ */ jsxs("p", { class: "roles-head", children: [
        /* @__PURE__ */ jsx("code", { children: name }),
        /* @__PURE__ */ jsx("span", { children: op ? "instrução de bytecode" : roles.length ? "nó do Maglev" : "" })
      ] }),
      help && /* @__PURE__ */ jsx("p", { class: "roles-help", children: help }),
      (def || roles.length > 0) && /* @__PURE__ */ jsxs("p", { class: "roles-links", children: [
        def && /* @__PURE__ */ jsx("a", { href: urlOf(def.path, def.line), title: `${def.path}:${def.line}`, children: "Definição" }),
        roles.map((r) => /* @__PURE__ */ jsx("a", { class: `role-${r.role}`, href: urlOf(r.path, r.line), title: `${r.path}:${r.line}`, children: ROLE[r.role] }))
      ] })
    ] });
  };

  // src/lab/Toc.tsx
  function jump(e) {
    document.getElementById(e.currentTarget.dataset.to)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function Toc({ fns }) {
    return /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsx("li", { children: /* @__PURE__ */ jsxs("button", { type: "button", "data-to": "lab-top", onClick: jump, children: [
        /* @__PURE__ */ jsx("strong", { children: "Código" }),
        /* @__PURE__ */ jsx("span", { children: "editor e saída" })
      ] }) }),
      fns.map((fn) => /* @__PURE__ */ jsx("li", { children: /* @__PURE__ */ jsxs("button", { type: "button", "data-to": anchor(fn), onClick: jump, children: [
        /* @__PURE__ */ jsx("strong", { children: fn.title || "Script" }),
        /* @__PURE__ */ jsx("span", { class: fn.steps.some((s) => s.kind === "down") ? "fell" : "", children: summary(fn) })
      ] }) }))
    ] });
  }
  var watching;
  function watch2() {
    watching?.disconnect();
    const seen = /* @__PURE__ */ new Map();
    watching = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target.id, e.isIntersecting);
        const on = [...document.querySelectorAll("#lab-top, .lab-fn")].find((el) => seen.get(el.id))?.id;
        for (const a of document.querySelectorAll("#lab-toc button")) a.classList.toggle("on", a.dataset.to === on);
      },
      { rootMargin: "-120px 0px -45% 0px" }
    );
    for (const el of document.querySelectorAll("#lab-top, .lab-fn")) watching.observe(el);
  }

  // src/pages/run.tsx
  var asking2;
  var last = null;
  function openView(tab) {
    const fn = tab.closest(".lab-fn");
    for (const t of fn.querySelectorAll(".lab-views [data-view]")) {
      const shown2 = t === tab;
      t.setAttribute("aria-pressed", String(shown2));
      fn.querySelector(`.lab-view[data-view="${t.dataset.view}"]`).hidden = !shown2;
    }
  }
  var NAMED = ".lab-dump a[data-name], .lab-graph a[data-name]";
  function listenToLab() {
    $("page").addEventListener("pointerover", (e) => {
      const target2 = e.target;
      lightGraph(target2.closest?.(".lab-graph .gn") ?? null);
      const a = target2.closest?.(NAMED);
      if (!a) return;
      const name = a.dataset.name, run = last, op = a.classList.contains("lab-op");
      if (!run || !op && !run.roles?.[name]?.length) return;
      const key = `role:${name}:${a.getBoundingClientRect().top}`;
      hover(key, () => showNode(/* @__PURE__ */ jsx(NodeCard, { name, run, op }), key, a.getBoundingClientRect(), "roled"));
    });
    $("page").addEventListener("pointerout", (e) => {
      if (e.target.closest?.(NAMED)) hover("");
    });
    $("page").addEventListener("click", (e) => {
      const tab = e.target.closest?.(".lab-views [data-view]");
      if (tab) openView(tab);
    });
  }
  function repaint2() {
    const area = $("lab-code");
    if (!area) return;
    const code2 = area.value, lines = code2.split("\n").length;
    $("lab-lines").textContent = Array.from({ length: lines }, (_, i) => i + 1).join("\n");
    $("lab-paint").innerHTML = `${code2.split("\n").map(highlight).join("\n")}
`;
  }
  async function execute() {
    const code2 = $("lab-code")?.value ?? "", out = $("lab-out");
    if (!out) return;
    localStorage.lab = code2;
    asking2?.abort();
    const { signal: signal2 } = asking2 = new AbortController();
    $("lab").setAttribute("aria-busy", "true");
    $("lab-run").textContent = "Executando…";
    const answer = await fetch("/api/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: code2 }), signal: signal2 }).then(
      async (r) => r.ok ? r.json() : r.status === 404 ? "Não há um d8 compilado neste V8. Compile com o gn e o ninja em out/ e tente de novo." : r.status === 400 ? "O código passa de 200 KB." : `O servidor respondeu ${r.status}.`
    ).catch((e) => e.name === "AbortError" ? null : "Não consegui falar com o servidor.");
    if (signal2.aborted || answer === null || !$("lab-out")) return;
    $("lab").removeAttribute("aria-busy");
    $("lab-run").textContent = "Executar";
    if (typeof answer === "string") {
      last = null;
      $("lab-print").replaceChildren(/* @__PURE__ */ jsx("span", { class: "fail", children: answer }));
      $("lab-time").textContent = "";
      $("lab-toc").replaceChildren();
      out.replaceChildren();
      return;
    }
    last = answer;
    const printed = answer.sections.filter((s) => s.kind === "output").map((s) => s.text).join("").trimEnd();
    $("lab-print").textContent = printed || "(nada impresso)";
    $("lab-time").textContent = answer.timeout ? "parou em 10 s" : `${answer.ms.toLocaleString("pt-BR")} ms${answer.truncated ? " · saída cortada" : ""}`;
    const fns = functionsOf(answer);
    $("lab-toc").replaceChildren(/* @__PURE__ */ jsx(Toc, { fns }));
    out.replaceChildren(
      /* @__PURE__ */ jsx(Fragment, { children: fns.map((fn) => /* @__PURE__ */ jsx(FnPart, { fn, run: answer })) })
    );
    watch2();
  }
  function onKey2(e) {
    const area = e.currentTarget;
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      execute();
    } else if (e.key === "Tab" && !e.shiftKey) {
      e.preventDefault();
      area.setRangeText("  ", area.selectionStart, area.selectionEnd, "end");
      repaint2();
    }
  }
  function pick2(id) {
    const example = EXAMPLES.find((x) => x.id === id);
    if (!example) return;
    $("lab-code").value = example.code;
    for (const b of document.querySelectorAll("#lab-example [data-example]")) b.setAttribute("aria-pressed", String(b.dataset.example === id));
    repaint2();
    execute();
  }
  var Lab = () => /* @__PURE__ */ jsxs("div", { class: "lab", id: "lab", children: [
    /* @__PURE__ */ jsxs("nav", { class: "lab-side", "aria-label": "Índice", children: [
      /* @__PURE__ */ jsx("p", { children: "Índice" }),
      /* @__PURE__ */ jsx("ol", { id: "lab-toc" })
    ] }),
    /* @__PURE__ */ jsxs("div", { class: "lab-main", children: [
      /* @__PURE__ */ jsxs("div", { class: "lab-hero", id: "lab-top", children: [
        /* @__PURE__ */ jsx("p", { class: "lab-kicker", children: "d8 · Ignition · Sparkplug · Maglev · TurboFan" }),
        /* @__PURE__ */ jsx("h1", { children: "Laboratório" }),
        /* @__PURE__ */ jsx("p", { children: "Escreva JavaScript, rode no d8 deste V8 e veja cada função subir de nível, ser otimizada e, às vezes, cair de volta." })
      ] }),
      /* @__PURE__ */ jsxs("section", { class: "lab-box lab-editor", children: [
        /* @__PURE__ */ jsxs("div", { class: "lab-bar", id: "lab-example", role: "group", "aria-label": "Exemplos", children: [
          EXAMPLES.map((x) => /* @__PURE__ */ jsx("button", { type: "button", "data-example": x.id, "aria-pressed": String(localStorage.lab === x.code || !localStorage.lab && x === EXAMPLES[0]), onClick: () => pick2(x.id), children: x.label })),
          /* @__PURE__ */ jsx("button", { type: "button", id: "lab-run", class: "primary", onClick: execute, children: "Executar" }),
          /* @__PURE__ */ jsx("kbd", { children: "Ctrl ↵" })
        ] }),
        /* @__PURE__ */ jsxs("div", { class: "lab-code", children: [
          /* @__PURE__ */ jsx("pre", { id: "lab-lines", "aria-hidden": "true" }),
          /* @__PURE__ */ jsxs("div", { class: "lab-text", children: [
            /* @__PURE__ */ jsx("pre", { id: "lab-paint", "aria-hidden": "true" }),
            /* @__PURE__ */ jsx("textarea", { id: "lab-code", spellcheck: false, "aria-label": "Código JavaScript", onKeyDown: onKey2, onInput: repaint2, children: localStorage.lab || EXAMPLES[0].code })
          ] })
        ] }),
        /* @__PURE__ */ jsxs("div", { class: "lab-output", children: [
          /* @__PURE__ */ jsx("span", { children: "Saída" }),
          /* @__PURE__ */ jsx("pre", { id: "lab-print" }),
          /* @__PURE__ */ jsx("span", { id: "lab-time" })
        ] })
      ] }),
      /* @__PURE__ */ jsx("div", { id: "lab-out" })
    ] })
  ] });
  function lab(top) {
    begin();
    page(/* @__PURE__ */ jsx(Lab, {}), "Laboratório", top, '<a href="/">v8</a><s>/</s>d8');
    repaint2();
    execute();
  }

  // src/pages/uses.tsx
  var LIMIT = 3e3;
  function Group2({ file, i }) {
    return /* @__PURE__ */ jsxs("details", { class: "hits use-group", open: true, id: `use-${i}`, "data-path": file.path, children: [
      /* @__PURE__ */ jsxs("summary", { children: [
        /* @__PURE__ */ jsx("a", { href: urlOf(file.path), children: baseName(file.path) }),
        " ",
        /* @__PURE__ */ jsx("span", { children: dirName(file.path).slice(0, -1) }),
        /* @__PURE__ */ jsx("b", { children: file.hits.length })
      ] }),
      file.hits.map((hit) => /* @__PURE__ */ jsx(Hit, { path: file.path, hit }))
    ] });
  }
  function Uses({ files }) {
    const shown2 = [];
    let n = 0;
    for (const f of files) {
      if (n >= LIMIT) break;
      shown2.push(f);
      n += f.hits.length;
    }
    let layer = "";
    const names = shown2.map((f) => baseName(f.path));
    const twins = new Set(names.filter((name, i) => names.indexOf(name) !== i));
    return /* @__PURE__ */ jsxs("div", { class: "uses", children: [
      /* @__PURE__ */ jsx("nav", { class: "uses-index", "aria-label": "Arquivos com usos", children: shown2.map((f, i) => /* @__PURE__ */ jsxs("button", { type: "button", "data-group": `use-${i}`, title: f.path, children: [
        /* @__PURE__ */ jsxs("span", { children: [
          baseName(f.path),
          twins.has(baseName(f.path)) && /* @__PURE__ */ jsx("small", { children: f.path.split("/").slice(-2, -1)[0] ?? "" })
        ] }),
        /* @__PURE__ */ jsx("b", { children: f.hits.length })
      ] })) }),
      /* @__PURE__ */ jsxs("div", { class: "uses-main", children: [
        /* @__PURE__ */ jsxs("div", { class: "uses-bar", children: [
          /* @__PURE__ */ jsx("input", { id: "uses-filter", placeholder: "Filtrar usos por texto ou caminho", "aria-label": "Filtrar usos", autocomplete: "off", spellcheck: false, onInput: filterUses }),
          /* @__PURE__ */ jsx("button", { type: "button", id: "uses-fold", onClick: foldAll, children: "Recolher tudo" }),
          /* @__PURE__ */ jsxs("span", { class: "uses-keys", children: [
            /* @__PURE__ */ jsx("kbd", { children: "J" }),
            /* @__PURE__ */ jsx("kbd", { children: "K" }),
            " próximo e anterior"
          ] })
        ] }),
        shown2.map((f, i) => /* @__PURE__ */ jsxs(Fragment, { children: [
          f.layer !== layer && /* @__PURE__ */ jsx("h3", { class: "use-layer", children: layer = f.layer }),
          /* @__PURE__ */ jsx(Group2, { file: f, i })
        ] })),
        files.length > shown2.length && /* @__PURE__ */ jsxs("p", { class: "uses-more", children: [
          "Mostrando ",
          shown2.length.toLocaleString("pt-BR"),
          " de ",
          files.length.toLocaleString("pt-BR"),
          " arquivos."
        ] })
      ] })
    ] });
  }
  function filterUses(e) {
    const q = e.currentTarget.value.trim().toLowerCase();
    for (const g of document.querySelectorAll(".use-group")) {
      const inPath = !!q && g.dataset.path.toLowerCase().includes(q);
      let seen = 0;
      for (const h of g.querySelectorAll(".hit")) {
        const show2 = !q || inPath || h.textContent.toLowerCase().includes(q);
        h.hidden = !show2;
        seen += +show2;
      }
      g.hidden = !seen;
      const link = document.querySelector(`.uses-index [data-group="${g.id}"]`);
      if (link) {
        link.hidden = !seen;
        link.querySelector("b").textContent = String(seen);
      }
      if (q && seen) g.open = true;
    }
  }
  function foldAll(e) {
    const groups = [...document.querySelectorAll(".use-group")], open2 = groups.some((g) => g.open);
    for (const g of groups) g.open = !open2;
    e.currentTarget.textContent = open2 ? "Expandir tudo" : "Recolher tudo";
  }
  var visible2 = () => [...document.querySelectorAll(".use-group[open]:not([hidden]) .hit:not([hidden])")];
  function step(by) {
    const all = visible2();
    if (!all.length) return;
    const now = document.querySelector(".hit.current"), i = now ? all.indexOf(now) : -1, next = all[Math.max(0, Math.min(all.length - 1, i < 0 ? by > 0 ? 0 : all.length - 1 : i + by))];
    now?.classList.remove("current");
    next.classList.add("current");
    next.scrollIntoView({ block: "center" });
    const group = next.closest(".use-group");
    for (const a of document.querySelectorAll(".uses-index .on")) a.classList.remove("on");
    document.querySelector(`.uses-index [data-group="${group?.id}"]`)?.classList.add("on");
  }
  function listenToUses() {
    addEventListener("keydown", (e) => {
      if (!location.pathname.startsWith("/symbol/") || e.ctrlKey || e.metaKey || e.altKey) return;
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if (e.key === "Escape" && typing && e.target === $("uses-filter")) return e.target.blur();
      if (typing) return;
      if (e.key === "j" || e.key === "k") {
        e.preventDefault();
        return step(e.key === "j" ? 1 : -1);
      }
      if (e.key === "Enter") {
        const now = document.querySelector(".hit.current");
        if (now) {
          e.preventDefault();
          now.click();
        }
        return;
      }
      if (e.key === "Escape") {
        const back2 = document.querySelector("#page .origin");
        if (back2) {
          e.preventDefault();
          visit(back2.getAttribute("href"));
        }
      }
    });
    document.addEventListener("click", (e) => {
      const b = e.target.closest?.(".uses-index [data-group]");
      if (!b) return;
      const g = document.getElementById(b.dataset.group);
      if (!g) return;
      g.open = true;
      g.scrollIntoView({ block: "start" });
    });
  }

  // src/pages/symbol.tsx
  var scopeOf = (d) => d.scope.split("::").filter((x) => x && !x.startsWith("__anon") && x !== "v8" && x !== "internal").join("::");
  var Lead = ({ name, found, files }) => {
    const builtin = !found.defs.length && lessonFor(name);
    if (builtin)
      return /* @__PURE__ */ jsx("div", { class: "lesson-lead", children: /* @__PURE__ */ jsx(LessonCard, { lesson: builtin }) });
    return /* @__PURE__ */ jsx("p", { class: "lead", children: found.trail ? `${found.trail.title}. Abaixo, o código de cada etapa por onde ele passa.` : found.defs.length ? `Definido em ${count(files, "arquivo", "arquivos")}.` : "Sem definição no índice, só usos." });
  };
  var Origin = ({ from }) => typeof from.path === "string" && from.path && from.line ? /* @__PURE__ */ jsxs("a", { class: "origin", href: urlOf(from.path, +from.line), title: "Voltar (Esc)", children: [
    "← ",
    baseName(from.path),
    ":",
    from.line
  ] }) : null;
  var SymbolPage = ({ name, found, all, steps, shown: shown2, others, layers, files, lineage, from }) => /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsx(Origin, { from }),
    /* @__PURE__ */ jsx("h1", { class: "quiet", children: name }),
    /* @__PURE__ */ jsx(Lead, { name, found, files }),
    steps.length > 0 && /* @__PURE__ */ jsx("div", { class: "steps", children: steps.map(([x, file]) => file && /* @__PURE__ */ jsx(Excerpt, { file, line: x.line, most: 28, title: x.label, note: tiersFor(x.path)[x.label] || x.note })) }),
    shown2.map(([d, file]) => file && /* @__PURE__ */ jsx(Excerpt, { file, line: d.line, most: 28, end: d.end, title: scopeOf(d) || d.kind })),
    others.length > 0 && /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsx("h2", { children: steps.length || shown2.length ? "Outras definições" : "Definições" }),
      /* @__PURE__ */ jsx("ul", { class: "others", children: others.map((d) => /* @__PURE__ */ jsxs("li", { children: [
        /* @__PURE__ */ jsx("a", { href: urlOf(d.path, d.line), children: scopeOf(d) || d.kind }),
        d.decl ? " declaração" : "",
        " ",
        /* @__PURE__ */ jsx("span", { children: d.path })
      ] })) })
    ] }),
    lineage && /* @__PURE__ */ jsxs("section", { class: "lineage-part", children: [
      /* @__PURE__ */ jsx("h2", { children: "Hierarquia" }),
      /* @__PURE__ */ jsx(LineageView, { lineage })
    ] }),
    /* @__PURE__ */ jsx("h2", { children: count(
      layers.reduce((n, f) => n + f.hits.length, 0),
      "uso",
      "usos"
    ) }),
    /* @__PURE__ */ jsxs("label", { class: "option", children: [
      /* @__PURE__ */ jsx(
        "input",
        {
          type: "checkbox",
          id: "everywhere",
          checked: all,
          onChange: (e) => {
            localStorage.everywhere = e.currentTarget.checked ? "1" : "0";
            route({ top: scrollY });
          }
        }
      ),
      " ",
      "Incluir testes e outras arquiteturas"
    ] }),
    /* @__PURE__ */ jsx(Uses, { files: layers })
  ] });
  async function symbol(name, at2, top) {
    const visit2 = begin();
    const family = getJSON("family", { name, ...at2 }).catch(() => null);
    const found = await getJSON("symbol", { name, ...at2 }).catch(() => null);
    if (stale(visit2)) return;
    if (!found || !found.defs.length && !found.refs.total)
      return page(
        /* @__PURE__ */ jsxs(Fragment, { children: [
          /* @__PURE__ */ jsx(Origin, { from: at2 }),
          /* @__PURE__ */ jsx("h1", { children: name }),
          /* @__PURE__ */ jsx("p", { children: "Este nome não aparece no código do V8 nem no do Linux." })
        ] }),
        name
      );
    const all = localStorage.everywhere === "1";
    const home2 = found.trail?.steps[0]?.path ?? found.defs[0]?.path;
    if (home2) here.value = projectOf(home2).name;
    const mine = (x) => all || (!x.arch || x.arch === projectOf(x.path).mainArch) && !x.test && !isTestPath(x.path);
    const steps = found.trail ? found.trail.steps.filter((x) => all || !FOREIGN.test(x.note)) : [];
    const defs = found.defs.filter(mine).filter((d) => !steps.some((x) => x.path === d.path && x.line === d.line));
    const real = defs.filter((d) => !d.decl), shown2 = steps.length ? [] : (real.length ? real : defs).slice(0, 3);
    const others = defs.filter((d) => !shown2.includes(d)).slice(0, 40);
    const get = (p) => loaded(p).catch(() => null);
    const [stepFiles, defFiles, lineage] = await Promise.all([
      Promise.all(steps.map((x) => get(x.path))),
      Promise.all(shown2.map((d) => get(d.path))),
      found.defs.some((d) => /^(class|struct)$/.test(d.kind)) ? family : null
    ]);
    if (stale(visit2)) return;
    const layers = [...Map.groupBy(found.refs.files.filter(mine), (f) => f.layer).values()].flat();
    return swap(() => {
      if (stale(visit2)) return;
      page(
        /* @__PURE__ */ jsx(
          SymbolPage,
          {
            name,
            found,
            all,
            steps: steps.map((x, i) => [x, stepFiles[i]]),
            shown: shown2.map((d, i) => [d, defFiles[i]]),
            others,
            layers,
            files: new Set(found.defs.filter(mine).map((d) => d.path)).size,
            lineage,
            from: at2
          }
        ),
        name,
        top
      );
      const code2 = name.replace(/^(Visit|k)(?=[A-Z])/, "");
      if (repo.entries.v8.some((b) => b[0] === code2)) markTiers(code2);
    });
  }

  // src/router.tsx
  function remember2() {
    history.replaceState({ ...history.state, top: scrollY }, "");
  }
  async function go(path, line = 0, { replace = false, top, end, response, col, rev } = {}) {
    hideCard();
    const visit2 = begin();
    if (!replace) remember2();
    let file;
    try {
      rev = rev ?? (view.file?.path === path ? view.file.rev : void 0) ?? "";
      file = await load(path, response, rev || void 0);
    } catch {
      await booted;
      if (stale(visit2)) return;
      if (dirs().has(path)) return directory(path, top);
      return page(
        /* @__PURE__ */ jsxs(Fragment, { children: [
          /* @__PURE__ */ jsx("h1", { children: "Arquivo não encontrado" }),
          /* @__PURE__ */ jsx("p", { children: rev ? `${path} não existe na revisão ${rev.slice(0, 11)}.` : `${path} não existe nesta revisão. Procure pelo nome no topo da página.` })
        ] }),
        "Não encontrado"
      );
    }
    if (stale(visit2)) return;
    if (line) line = Math.min(line, file.lines.length);
    if (end) end = Math.min(end, file.lines.length);
    const url = urlOf(path) + (rev ? `?rev=${rev}` : "") + (line ? `#L${line}` : "") + (end && end !== line ? `-L${end}` : "");
    if (replace) history.replaceState(history.state, "", url);
    else history.pushState(null, "", url);
    const change = () => {
      if (stale(visit2)) return;
      if (view.file !== file) {
        $("page").hidden = $("find").hidden = $("jump").hidden = true;
        $("file").hidden = false;
        view.word = "";
        drawHeader(file);
        drawRev(file);
        show(file, top);
        growMap();
        $("outline-filter").value = "";
        drawOutline();
        document.title = `${baseName(path)} · exodon`;
        localStorage.recent = JSON.stringify([path, ...recent().filter((p) => p !== path)].slice(0, 20));
        drawSide();
        revealInTree(path);
        drawProgress();
      } else if (top !== void 0) {
        scrollTo(0, top);
      }
      view.range = line ? [line, end || line] : null;
      if (line && top === void 0) reveal(line, col);
      repaintMarks();
      if (document.activeElement !== $("q") || !line) code.focus({ preventScroll: true });
    };
    return view.file === file ? change() : swap(change);
  }
  var recent = () => JSON.parse(localStorage.recent || "[]");
  var goLine = (line) => go(reading().path, line);
  function visit(url) {
    remember2();
    history.pushState(null, "", url);
    route();
  }
  function route(state3) {
    hideCard();
    if (innerWidth <= 900 && !document.activeElement?.matches("#q")) sideOpen.value = false;
    const path = decodeURIComponent(location.pathname).slice(1);
    const range = /^#L?(\d+)(?:-L?(\d+))?/.exec(location.hash);
    const top = state3?.top, params = Object.fromEntries(new URLSearchParams(location.search));
    if (path !== "search") {
      results.searching = false;
      $("q").value = "";
    }
    if (!path) return home(top);
    if (isProjectName(path)) return projectHome(path, top);
    if (path === "search") return openSearch(params, top);
    if (isIndexPage(path)) return bytecodes(top);
    if (isLabPage(path)) return lab(top);
    if (path.startsWith("symbol/")) return symbol(path.slice(7), params, top);
    if (path.endsWith("/")) return directory(path.slice(0, -1), top);
    const rev = params.rev && /^[0-9a-f]{7,40}$/i.test(params.rev) ? params.rev : "";
    const response = !rev && window.early?.path === path ? window.early.response : void 0;
    window.early = null;
    return go(path, range ? +range[1] : 0, { replace: true, top, end: range?.[2] ? +range[2] : 0, response, rev });
  }
  var saveTimer = 0;
  function listenToNavigation() {
    addEventListener("popstate", (e) => {
      motion.next = "back";
      route(e.state);
    });
    history.scrollRestoration = "manual";
    addEventListener(
      "scroll",
      () => {
        clearTimeout(saveTimer);
        saveTimer = window.setTimeout(remember2, 200);
        hideCard();
        followOutline();
        drawProgress();
      },
      { passive: true }
    );
    document.addEventListener("click", (e) => {
      const a = closest(e, "a");
      if (!a || a.target || e.ctrlKey || e.metaKey || e.shiftKey || a.origin !== location.origin) return;
      e.preventDefault();
      $("q").blur();
      visit(a.href);
    });
    document.addEventListener("pointerover", (e) => {
      const a = closest(e, 'a[href^="/"]');
      const path = a && !a.target && decodeURIComponent(a.pathname).slice(1);
      if (path && !isPage(path)) load(path);
    });
  }

  // src/reader/code.ts
  var LINE = 24;
  var BLOCK = 64;
  var PAD2 = 14;
  var HEAD = 96;
  var code = $("code");
  var canvas = $("canvas");
  var sticky = $("sticky");
  var blocks = /* @__PURE__ */ new Map();
  var scrolled = () => scrollY + HEAD - view.origin;
  var scrollToLine = (y) => scrollTo(0, Math.max(0, view.origin + y - HEAD));
  var yOf = (line) => rowOf(reading(), line) * LINE;
  var topLine = () => lineAtRow(reading(), Math.max(0, Math.floor(scrolled() / LINE)));
  function measure() {
    const probe = document.createElement("canvas").getContext("2d");
    probe.font = '14px "Geist Mono"';
    view.char = probe.measureText("0".repeat(100)).width / 100;
  }
  function lineAt(file, offset) {
    let lo = 0, hi = file.lines.length;
    while (lo + 1 < hi) {
      const mid = lo + hi >> 1;
      if (file.lines[mid] <= offset) lo = mid;
      else hi = mid;
    }
    return lo + 1;
  }
  var lineStart = (file, n) => n > file.lines.length ? file.text.length : file.lines[n - 1];
  var lineText = (file, n) => file.text.slice(lineStart(file, n), lineStart(file, n + 1)).replace(/\r?\n$/, "");
  function firstToken(file, offset) {
    const t = file.tokens;
    let lo = 0, hi = t.length >> 1;
    while (lo < hi) {
      const mid = lo + hi >> 1;
      if (t[mid * 2] + (t[mid * 2 + 1] >>> 4) <= offset) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  function comment(s) {
    if (!/https?:|crbug|b\/\d|bugs?\.|v8:\d/.test(s)) return escapeHTML(s);
    let out = "", last2 = 0;
    for (const m of s.matchAll(/https?:\/\/[^\s<>"'`]*[^\s<>"'`.,;:)\]]|\bcrbug\.com\/[\w/]+|\bv8:\d{3,}/g)) {
      const href = m[0].startsWith("v8:") ? `https://crbug.com/v8/${m[0].slice(3)}` : m[0].startsWith("http") ? m[0] : `https://${m[0]}`, inside2 = CRSRC.exec(href);
      out += `${escapeHTML(s.slice(last2, m.index))}${inside2 ? `<a href="${urlOf(`v8/${inside2[1]}`, +inside2[2])}" title="Abrir ${escapeHTML(inside2[1])}:${inside2[2]}">` : `<a href="${escapeHTML(href)}" target="_blank" rel="noreferrer">`}${escapeHTML(m[0])}</a>`;
      last2 = m.index + m[0].length;
    }
    return out + escapeHTML(s.slice(last2));
  }
  function paint(file, from, to) {
    const { tokens, text } = file;
    let html = "", at2 = from;
    for (let i = firstToken(file, from) * 2; i < tokens.length && tokens[i] < to; i += 2) {
      const a = Math.max(tokens[i], from), b = Math.min(tokens[i] + (tokens[i + 1] >>> 4), to), cls = tokens[i + 1] & 15;
      if (a > at2) html += escapeHTML(text.slice(at2, a));
      const piece = text.slice(a, b);
      html += `<i class="t${cls}${file.names.has(tokens[i]) ? " def" : ""}">${cls === 3 ? comment(piece) : escapeHTML(piece)}</i>`;
      at2 = b;
    }
    return html + escapeHTML(text.slice(at2, to));
  }
  function columns(s, upTo) {
    if (!s.includes("	")) return upTo;
    let n = 0;
    for (let i = 0; i < upTo; i++) n = s[i] === "	" ? (n & ~7) + 8 : n + 1;
    return n;
  }
  function charAtColumn(s, column) {
    if (!s.includes("	")) return column;
    let n = 0, i = 0;
    while (i < s.length) {
      n = s[i] === "	" ? (n & ~7) + 8 : n + 1;
      if (n > column) break;
      i++;
    }
    return i;
  }
  function box(block, line, col, len, cls) {
    const s = lineText(reading(), line);
    const a = columns(s, col), b = columns(s, Math.min(s.length, col + len));
    return `<u class="${cls}" style="top:${topIn(block, line)}px;left:${a * view.char}px;width:${(b - a) * view.char}px"></u>`;
  }
  var topIn = (b, line) => (rowOf(reading(), line) - b * BLOCK) * LINE;
  var isWord = (c) => c !== void 0 && /[\w$]/.test(c);
  function paintMarks(b, el) {
    const file = reading();
    let html = "";
    for (const [first, last2] of runsOf(file, b)) html += marksIn(b, first, last2);
    el.marks.innerHTML = html;
  }
  function marksIn(b, first, last2) {
    const file = reading(), { word, range, found, foundNow, link } = view, from = lineStart(file, first), to = lineStart(file, last2 + 1);
    let html = "";
    if (range) {
      for (let n = Math.max(first, range[0]); n <= Math.min(last2, range[1]); n++) html += `<u class="line" style="top:${topIn(b, n)}px"></u>`;
    }
    if (word) {
      for (let i = file.text.indexOf(word, from); i >= 0 && i < to; i = file.text.indexOf(word, i + word.length)) {
        if (isWord(file.text[i - 1]) || isWord(file.text[i + word.length])) continue;
        const n = lineAt(file, i);
        html += box(b, n, i - lineStart(file, n), word.length, "");
      }
    }
    if (found.length) {
      let lo = 0, hi = found.length;
      while (lo < hi) {
        const mid = lo + hi >> 1;
        if (found[mid][0] < from) lo = mid + 1;
        else hi = mid;
      }
      for (; lo < found.length && found[lo][0] < to; lo++) {
        const n = lineAt(file, found[lo][0]);
        html += box(b, n, found[lo][0] - lineStart(file, n), found[lo][1], lo === foundNow ? "now" : "found");
      }
    }
    if (link && link.line >= first && link.line <= last2) html += box(b, link.line, link.col ?? 0, link.name.length, "link");
    return html;
  }
  function repaintMarks() {
    markPlace();
    if (!view.file) return;
    blocks.forEach((el, b) => {
      paintMarks(b, el);
    });
  }
  var DEAD = "Nenhum build compila este trecho (#if desligado em todos)";
  function deadIn(file, first, last2) {
    const out = [];
    for (const [a, b] of file.dead) if (b >= first && a <= last2) out.push([Math.max(a, first), Math.min(b, last2)]);
    return out;
  }
  var isDead = (file, line) => file.dead.some(([a, b]) => line >= a && line <= b);
  var CRSRC = /^https:\/\/crsrc\.org\/c\/v8\/([^?#\s]+)\?l=(\d+)/;
  function torqueAt2(file, line) {
    let lo = 0, hi = file.torque.length - 1, found = -1;
    while (lo <= hi) {
      const mid = lo + hi >> 1;
      if (file.torque[mid][0] <= line) {
        found = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return file.torque[Math.max(0, found)] ?? null;
  }
  function torqueMarks(file, b, first, last2) {
    let html = "";
    for (const [line, path, tq] of file.torque) {
      if (line < first) continue;
      if (line > last2) break;
      html += `<a class="tq-mark" href="${urlOf(path, tq)}" title="de ${baseName(path)}:${tq}" style="top:${topIn(b, line)}px"></a>`;
    }
    return html;
  }
  function makeBlock(b) {
    const file = reading(), rows = Math.min(rowCount(file) - b * BLOCK, BLOCK), side = view.blame && !file.rev ? BLAME : 0;
    let numbers = "", text = "", gutter = "", over = "";
    for (const [first, last2] of runsOf(file, b)) {
      for (let n = first; n <= last2; n++) numbers += `${n}
`;
      text += paint(file, lineStart(file, first), lineStart(file, last2 + 1));
      if (file.torque.length) gutter += torqueMarks(file, b, first, last2);
      for (const [from, to] of deadIn(file, first, last2)) {
        const place3 = `style="top:${topIn(b, from)}px;height:${(to - from + 1) * LINE}px"`;
        gutter += `<b class="dead-bar" title="${DEAD}" ${place3}></b>`;
        over += `<s class="dead" ${place3}></s>`;
      }
      const { arrows, rests } = foldsIn(file, b, first, last2);
      gutter += arrows;
      over += rests;
    }
    const el = document.createElement("div");
    el.className = "block";
    el.style.cssText = `top:${b * BLOCK * LINE}px;width:100%;height:${rows * LINE}px`;
    el.innerHTML = `${side ? `<div class="blame" style="width:${side}px">${blameOf(file, b)}</div>` : ""}<pre class="gut" style="width:${view.gutter - side}px;left:${side}px">${gutter}${numbers}</pre><div class="body"><div></div><pre>
${text}</pre>${over}</div>`;
    el.marks = el.lastElementChild.firstElementChild;
    paintMarks(b, el);
    return el;
  }
  var FOLD = '<svg viewBox="0 0 16 16"><path d="m4 6 4 4 4-4"/></svg>';
  function foldsIn(file, b, first, last2) {
    let arrows = "", rests = "";
    const folds = foldsOf(file);
    for (let n = first; n <= last2; n++) {
      const fold = folds.get(n);
      if (!fold) continue;
      const folded = file.folded.has(n), size2 = fold.end - fold.from + 1, label2 = `${folded ? "Expandir" : "Recolher"} ${count(size2, "linha", "linhas")} (F)`;
      arrows += `<button type="button" class="fold" tabindex="-1" data-fold="${n}" aria-expanded="${!folded}" aria-label="${label2}" title="${label2}" style="top:${topIn(b, n)}px">${FOLD}</button>`;
    }
    for (const gap of file.gaps ?? []) {
      const line = gap.from - 1;
      if (line < first || line > last2) continue;
      const fold = [...file.folded].map((n) => folds.get(n)).find((f) => f.from === gap.from), s = lineText(file, line);
      rests += `<button type="button" class="rest" tabindex="-1" data-fold="${fold.line}" title="Expandir (F)" style="top:${topIn(b, line)}px;left:${(columns(s, s.length) + 1) * view.char}px">${count(gap.end - gap.from + 1, "linha", "linhas")}</button>`;
    }
    return { arrows, rests };
  }
  function draw2() {
    const { file } = view;
    if (!file || code.hidden) return;
    const at2 = scrolled(), total = Math.ceil(rowCount(file) / BLOCK), size2 = BLOCK * LINE;
    const from = Math.max(0, Math.floor(at2 / size2 - 0.6));
    const to = Math.min(total - 1, Math.floor((at2 + innerHeight) / size2 + 0.6));
    if (!view.selecting && getSelection()?.isCollapsed !== false) {
      for (const [b, el] of blocks)
        if (b < from - 1 || b > to + 1) {
          el.remove();
          blocks.delete(b);
        }
    }
    for (let b = from; b <= to; b++) {
      if (blocks.has(b)) continue;
      const el = makeBlock(b);
      let next = null, nearest = Infinity;
      for (const [k, other] of blocks)
        if (k > b && k < nearest) {
          nearest = k;
          next = other;
        }
      canvas.insertBefore(el, next);
      blocks.set(b, el);
    }
    if (view.blame && !file.rev) wantBlame(file, from, to);
    code.classList.toggle("shifted", code.scrollLeft > 0);
    drawSticky();
  }
  var isScope = (s) => s.end > s.line + 1 && s.kind !== "namespace" && s.kind !== "macro";
  var stickyKey = "";
  function drawSticky() {
    const file = reading(), rows = [];
    for (let depth2 = 0; depth2 < 3; depth2++) {
      const top = lineAtRow(file, Math.floor(scrolled() / LINE) + depth2);
      const next = (file.scopes ?? []).filter((s) => s.line < top && s.end > top + 1)[depth2];
      if (!next) break;
      rows.push(next);
    }
    const key = file.path + rows.map((s) => s.line);
    if (key !== stickyKey) {
      stickyKey = key;
      sticky.hidden = !rows.length;
      sticky.innerHTML = rows.map(
        (s) => `<pre data-line="${s.line}"><span style="width:${view.gutter}px">${s.line}</span>${paint(file, lineStart(file, s.line), lineStart(file, s.line) + lineText(file, s.line).length)}</pre>`
      ).join("");
    }
  }
  function layout2(file) {
    view.gutter = Math.ceil((String(file.lines.length).length + 1.5) * view.char) + PAD2 + (view.blame && !file.rev ? BLAME : 0);
    for (const el of blocks.values()) el.remove();
    blocks.clear();
    stickyKey = "";
    canvas.style.height = `calc(${rowCount(file) * LINE}px + 35vh)`;
    canvas.style.width = `max(100%, ${view.gutter + (file.widest + 4) * view.char}px)`;
  }
  function regutter() {
    if (!view.file) return;
    layout2(view.file);
    draw2();
  }
  function refold() {
    view.link = null;
    regutter();
    drawMap();
  }
  function show(file, top) {
    view.file = file;
    view.found = [];
    view.foundLines = null;
    view.foundNow = -1;
    view.link = null;
    view.range = null;
    file.scopes ||= file.outline.filter(isScope).filter((s, i, all) => !i || all[i - 1].line !== s.line);
    foldsOf(file);
    markFolded(file);
    getSelection()?.removeAllRanges();
    layout2(file);
    code.scrollLeft = 0;
    view.origin = code.getBoundingClientRect().top + scrollY;
    scrollTo(0, top || 0);
    draw2();
  }
  function reveal(line, col = 0) {
    unfoldTo(line);
    const y = yOf(line), at2 = scrolled(), h = innerHeight - HEAD;
    if (y < at2 + 90 || y > at2 + h - 90) scrollToLine(y - h * 0.3);
    const x = col * view.char + view.gutter;
    if (x > code.scrollLeft + code.clientWidth - 40 || x < code.scrollLeft + view.gutter) code.scrollLeft = x < code.clientWidth - 40 ? 0 : x - code.clientWidth / 2;
    draw2();
  }
  function pointAt(e) {
    const { file } = view, r = code.getBoundingClientRect();
    const x = e.clientX - r.left, line = file ? lineAtRow(file, Math.floor((e.clientY - r.top) / LINE)) : 0;
    if (!file || x < view.gutter || line < 1 || line > file.lines.length) return null;
    const s = lineText(file, line);
    return { file, line, s, i: charAtColumn(s, Math.floor((x + code.scrollLeft - view.gutter) / view.char)) };
  }
  function locate(e) {
    const { file } = view, r = code.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const line = file ? lineAtRow(file, Math.floor(y / LINE)) : 0;
    if (!file || line < 1 || line > file.lines.length) return null;
    if (x < view.gutter) return { line, gutter: true };
    const s = lineText(file, line), i = charAtColumn(s, Math.floor((x + code.scrollLeft - view.gutter) / view.char));
    const include = /^\s*#\s*include\s*["<]([^">]+)[">]/.exec(s);
    if (include) {
      const col = s.indexOf(include[1]);
      return i >= col && i < col + include[1].length ? { line, col, name: include[1], include: true } : { line };
    }
    if (!isWord(s[i])) return { line };
    let a = i, b = i;
    while (isWord(s[a - 1])) a--;
    while (isWord(s[b])) b++;
    const name = s.slice(a, b), t = firstToken(file, lineStart(file, line) + a) * 2;
    const inside2 = file.tokens[t] <= lineStart(file, line) + a ? file.tokens[t + 1] & 15 : 0;
    if (/^\d/.test(name) || inside2 === 1 || inside2 === 2 || inside2 === 4 || inside2 === 5 || inside2 === 3 && !/[A-Z_]/.test(name)) return { line };
    const before = s.slice(0, a);
    const qual = /(\w+)(?:<[^<>]*>)?::$/.exec(before)?.[1] || /\b(v8_flags)\.$/.exec(before)?.[1] || "";
    return { line, col: a, name, qual, link: inside2 !== 3 };
  }
  function findAll(q) {
    view.found = [];
    view.foundLines = null;
    view.foundNow = -1;
    if (q) {
      const flags = /[A-Z]/.test(q) ? "g" : "gi";
      const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), flags);
      for (const m of reading().text.matchAll(re)) view.found.push([m.index, m[0].length]);
    }
  }
  function offsetOf(node, offset) {
    const el = (node instanceof Element ? node : node.parentElement)?.closest(".block");
    if (!el) return -1;
    const pre = el.querySelector(".body pre"), r = document.createRange();
    if (!pre?.contains(node)) return -1;
    r.setStart(pre, 0);
    r.setEnd(node, offset);
    const file = reading();
    let left = r.toString().length, end = 0;
    for (const [first, last2] of runsOf(file, Math.round(parseFloat(el.style.top) / LINE / BLOCK))) {
      const from = lineStart(file, first);
      end = lineStart(file, last2 + 1);
      if (left < end - from) return from + left;
      left -= end - from;
    }
    return end;
  }
  function snippet(file, line, end, most) {
    let first = line, last2 = line;
    while (first > 1 && first > line - 6 && /^\s*(\/\/|\*|\/\*|template|@)/.test(lineText(file, first - 1))) first--;
    while (last2 < Math.min(end, file.lines.length) && last2 - first + 1 < most) last2++;
    const range = Array.from({ length: last2 - first + 1 }, (_, i) => first + i);
    const indent = Math.min(
      ...range.map((n) => lineText(file, n)).filter((s) => s.trim()).map((s) => s.length - s.trimStart().length)
    );
    return range.map((n) => {
      const a = lineStart(file, n), b = a + lineText(file, n).replace(/\s*\\?$/, "").length;
      return paint(file, Math.min(a + indent, b), b);
    }).join("\n");
  }
  function extent(file, line, end) {
    const own = file.outline.find((s) => s.line === line && s.end > line);
    if (end && end > line || own) return [line, Math.max(end || 0, own?.end || 0)];
    const around = file.outline.findLast((s) => s.line < line && s.end >= line && s.end - s.line < 24 && s.kind !== "macro");
    if (around) return [around.line, around.end];
    let depth2 = 0, n = line;
    for (; n < Math.min(line + 14, file.lines.length); n++) {
      for (const c of lineText(file, n)) depth2 += c === "(" || c === "{" ? 1 : c === ")" || c === "}" ? -1 : 0;
      if (depth2 <= 0) break;
    }
    return [line, n];
  }
  function listenToCode() {
    sticky.addEventListener("click", (e) => {
      const row = closest(e, "pre");
      if (row) goLine(+row.dataset.line);
    });
    document.addEventListener("copy", (e) => {
      const s = getSelection();
      if (!s || s.isCollapsed || !code.contains(s.anchorNode)) return;
      const r = s.getRangeAt(0);
      const a = offsetOf(r.startContainer, r.startOffset), b = offsetOf(r.endContainer, r.endOffset);
      if (!view.all && (a < 0 || b < 0)) return;
      const { text } = reading();
      e.clipboardData?.setData("text/plain", view.all ? text : text.slice(a, b));
      e.preventDefault();
    });
    code.addEventListener("scroll", draw2, { passive: true });
    addEventListener("scroll", draw2, { passive: true });
    new ResizeObserver(() => {
      if (!view.file) return;
      view.origin = code.getBoundingClientRect().top + scrollY;
      draw2();
    }).observe(code);
  }

  // src/boot.ts
  async function boot() {
    const projects = await getJSON("boot", {});
    const files = projects.flatMap((p) => p.files.map((f) => under(p.name, f)));
    repo.files = files;
    repo.set = new Set(files);
    repo.lower = files.map((f) => f.toLowerCase());
    repo.prior = Float32Array.from(repo.lower, priorOf);
    repo.heads = Object.fromEntries(projects.map((p) => [p.name, p.head]));
    for (const p of projects) repo.entries[p.name] = p.entries;
    head.value = headToken(repo.heads);
    buildDirs();
    if (view.file) {
      drawHeader(view.file);
      followOutline();
      revealInTree(view.file.path);
    } else if (at.peek()) revealInTree(at.peek());
    else drawTree();
    setTimeout(() => document.documentElement.classList.add("lively"), 300);
  }
  var booted;
  function launch() {
    addEventListener("focus", async () => {
      const now = await getJSON("head", {}).then(headToken).catch(() => head.peek());
      if (!head.peek() || now === head.peek()) return;
      cache.clear();
      await boot();
      view.file = null;
      route({ top: scrollY });
    });
    booted = boot();
    route(history.state);
    document.fonts.load('14px "Geist Mono"').then(() => {
      const old = view.char;
      measure();
      if (view.file && Math.abs(old - view.char) > 1e-3) {
        const { range } = view;
        show(view.file, scrollY);
        view.range = range;
        repaintMarks();
      }
    });
  }

  // src/debug.ts
  var app = {
    get set() {
      return repo.set;
    },
    get files() {
      return repo.files;
    },
    get marks() {
      return marked.peek().steps;
    }
  };
  var exposed = () => ({
    app,
    view,
    tree,
    opened,
    essentials,
    weights,
    STAGES,
    ESSENTIALS,
    JOURNEYS,
    ROW,
    LINE,
    blocks,
    code,
    draw: draw2,
    lineAt,
    lineStart,
    lineText,
    isDead,
    rowOf,
    go,
    visit,
    route,
    home,
    symbol,
    getJSON,
    $
  });
  function exposeForTests() {
    Object.assign(window, exposed());
  }

  // src/keys.tsx
  var KEYS = [
    [
      "Ir para",
      [
        ["/", "Buscar arquivo, símbolo ou texto"],
        ["1 … 9", "Linha deste arquivo: é só digitar o número"],
        [": Ctrl G", "Linha deste arquivo"],
        ["@", "Função deste arquivo"]
      ]
    ],
    [
      "Lendo um arquivo",
      [
        ["[ ]", "Função anterior e próxima"],
        ["O", "Trocar entre .cc e .h"],
        ["F", "Recolher ou expandir o bloco ou a função atual"],
        ["Shift F", "Recolher ou expandir todas as funções"],
        ["Ctrl F", "Buscar neste arquivo"],
        ["Y", "Copiar caminho e linha"],
        ["H", "Mostrar o histórico de cada linha"],
        ["L", "Commits deste arquivo"],
        ["R", "Referências do nome sob o mouse"],
        ["C", "Quem chama e o que chama a função sob o mouse"],
        ["Shift Clique", "Referências de um nome"],
        ["Esc", "Limpar as marcações"]
      ]
    ],
    [
      "Tela",
      [
        ["Ctrl B", "Mostrar ou esconder a árvore"],
        ["?", "Estes atalhos"]
      ]
    ]
  ];
  var Keys = () => /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsx("h2", { children: "Atalhos" }),
    KEYS.map(([title2, rows]) => /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsx("h3", { children: title2 }),
      /* @__PURE__ */ jsx("dl", { children: rows.map(([k, what]) => /* @__PURE__ */ jsxs("div", { children: [
        /* @__PURE__ */ jsx("dt", { children: what }),
        /* @__PURE__ */ jsx("dd", { children: k.split(" ").map((x) => /* @__PURE__ */ jsx("kbd", { children: x })) })
      ] })) })
    ] }))
  ] });
  function listenToKeys() {
    $("keys").replaceChildren(/* @__PURE__ */ jsx(Keys, {}));
    $("keys").addEventListener("click", (e) => {
      if (e.target === $("keys")) $("keys").close();
    });
    addEventListener("keydown", (e) => {
      const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase(), typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      const act = (fn) => {
        e.preventDefault();
        fn();
      };
      if (mod && (key === "p" || key === "k") || key === "/" && !mod && !typing)
        return act(() => {
          hideCard();
          sideOpen.value = true;
          $("q").select();
          $("q").focus();
        });
      if ($("keys").open) return;
      if (key === "?" && !mod && !typing) return act(() => $("keys").showModal());
      if (key === "y" && !mod && !e.altKey && !typing && view.file) return act(copyPlace);
      if (mod && key === "g") return act(() => view.file ? openJump() : ask2(":"));
      if (/^\d$/.test(key) && !mod && !e.altKey && !typing && view.file) return act(() => openJump(key));
      if (key === ":" && !mod && !typing && view.file) return act(() => openJump());
      if ((key === ":" || key === "@") && !mod && !typing) return act(() => ask2(key));
      if ((key === "[" || key === "]") && !mod && !typing && view.file) return act(() => stepFunction(key === "]" ? 1 : -1));
      if (mod && key === "b") return act(toggleSide);
      if (mod && key === "f" && view.file) return act(openFind);
      if (mod && key === "a" && view.file && !typing)
        return act(() => {
          view.all = true;
          getSelection()?.selectAllChildren(canvas);
        });
      if (key === "h" && !mod && !e.altKey && !typing && view.file) return act(toggleBlame);
      if (key === "f" && !mod && !e.altKey && !typing && view.file) return act(e.shiftKey ? toggleAll : toggleHere);
      if (key === "l" && !mod && !e.altKey && !typing && view.file) return act(toggleLog);
      if (key === "c" && !mod && !e.altKey && !typing && view.file && view.link) {
        const at2 = view.link;
        return act(() => {
          hideCard();
          openCalls(at2, reading().path);
        });
      }
      if (key === "r" && !mod && !e.altKey && !typing && view.file && view.link) {
        const at2 = view.link;
        return act(() => {
          hideCard();
          openRefs(at2, reading().path);
        });
      }
      if (e.key === "Escape") {
        hideCard();
        if (refsOpen() && $("find").hidden) return closeRefs();
        if (!$("find").hidden) return closeFind();
        if (view.file && !typing) {
          view.word = "";
          view.range = null;
          repaintMarks();
        }
      }
      if (key === "o" && !mod && !e.altKey && !typing && view.file?.companions.length && location.pathname === urlOf(view.file.path)) {
        const file = reading(), all = file.companions.map((c) => c[1]);
        act(() => go(all[(all.indexOf(file.path) + 1) % all.length], 0));
      }
    });
  }

  // src/pages/art.ts
  var SHADES = { dark: ["#16306f", "#1f4bb8", "#2f6bff", "#6fa6ff", "#b8d6ff", "#f2f8ff"], light: ["#d3e0fb", "#a9c3fa", "#7ba4f8", "#4a80f6", "#1c59f5", "#0b2f94"] };
  var build = (name) => {
    const TUBE = 0.2, SIDES2 = 40, out = [];
    const stroke = (curve, steps) => {
      for (let i = 0; i < steps; i++) {
        const t = i / steps, c = curve(t), d = curve(t + 5e-4);
        let x = d[0] - c[0], y = d[1] - c[1], z = d[2] - c[2], l = Math.hypot(x, y, z);
        x /= l;
        y /= l;
        z /= l;
        l = Math.hypot(x, y) || 1;
        const nx = y / l, ny = -x / l, bx = -z * ny, by = z * nx, bz = x * ny - y * nx;
        for (let j = 0; j < SIDES2; j++) {
          const a = j / SIDES2 * Math.PI * 2, u = Math.cos(a), v = Math.sin(a), n = [nx * u + bx * v, ny * u + by * v, bz * v];
          out.push(c[0] + n[0] * TUBE, c[1] + n[1] * TUBE, c[2] + n[2] * TUBE, ...n);
        }
      }
    };
    if (name === "linux")
      stroke((t) => {
        const a = t * Math.PI * 2;
        return [0.3 * (Math.sin(a) + 2 * Math.sin(2 * a)), 0.3 * (Math.cos(a) - 2 * Math.cos(2 * a)), -0.3 * Math.sin(3 * a)];
      }, 900);
    else {
      stroke((t) => [-1.62 + 0.64 * t, 0.92 - 1.84 * t, 0], 120);
      stroke((t) => [-0.34 - 0.64 * t, 0.92 - 1.84 * t, 0], 120);
      stroke((t) => {
        const a = t * Math.PI * 2;
        return [0.94 + 0.62 * Math.sin(2 * a) * (1 - 0.12 * Math.cos(a)), 0.92 * Math.cos(a), 0.14 * Math.sin(a)];
      }, 360);
    }
    return new Float32Array(out);
  };
  var SOLIDS = { v8: build("v8"), linux: build("linux") };
  function defineArt() {
    customElements.define(
      "v8-art",
      class extends HTMLElement {
        words = "";
        shape = "";
        stop = () => {
        };
        connectedCallback() {
          const canvas2 = this.firstElementChild, g = canvas2.getContext("2d"), still = matchMedia("(prefers-reduced-motion: reduce)").matches;
          let cols = 0, rows = 0, cw = 0, ch = 0, W2 = 0, H2 = 0, raf = 0, last2 = 0, seen = false, depth2 = new Float32Array(0), light = new Int8Array(0), tx = 0, ty = 0, gx = 0, gy = 0;
          const text = (name) => {
            const list = repo.entries[name];
            return list.length ? `${list.map((b) => b[0].replace(/^sys_/, "")).join(" ")} ` : COPY[name].artWords;
          };
          const draw3 = (ms2) => {
            raf = seen && !still ? requestAnimationFrame(draw3) : 0;
            if (ms2 - last2 < 32 && !still) return;
            last2 = ms2;
            const s = still ? 0 : ms2 / 1e3;
            gx += (tx - gx) * 0.06;
            gy += (ty - gy) * 0.06;
            const a = Math.sin(s * 0.5) * 0.55 + gx * 0.3, b = 0.14 + Math.sin(s * 0.37) * 0.14 + gy * 0.2;
            const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), k = Math.min(W2 / 4.2, H2 / 2.7) * 4;
            const shape = this.dataset.shape ?? "", name = isProjectName(shape) ? shape : "v8", solid = SOLIDS[name];
            if (this.shape !== this.dataset.shape) {
              this.shape = this.dataset.shape ?? "";
              this.words = "";
            }
            depth2.fill(-9);
            light.fill(-1);
            for (let i = 0; i < solid.length; i += 6) {
              const X = solid[i], Y = solid[i + 1], Z = solid[i + 2];
              const x = X * ca + Z * sa, w = -X * sa + Z * ca, y = Y * cb - w * sb, z = Y * sb + w * cb, p = k / (4 - z);
              const c = (W2 / 2 + x * p) / cw | 0, r = (H2 / 2 - y * p) / ch | 0;
              if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
              const q = r * cols + c;
              if (z <= depth2[q]) continue;
              depth2[q] = z;
              const nx = solid[i + 3] * ca + solid[i + 5] * sa, nw = -solid[i + 3] * sa + solid[i + 5] * ca;
              const ny = solid[i + 4] * cb - nw * sb, nz = solid[i + 4] * sb + nw * cb;
              light[q] = Math.min(5, Math.max(0, 0.08 + 0.92 * (-0.45 * nx + 0.6 * ny + 0.66 * nz)) * 6 | 0);
            }
            g.clearRect(0, 0, W2, H2);
            const shades = SHADES[document.documentElement.dataset.theme ?? "dark"], words = this.words ||= text(name), shift = still ? 0 : s * 2 | 0;
            for (let r = 0; r < rows; r++) {
              for (let c = 0; c < cols; ) {
                const shade = light[r * cols + c], from = c;
                let run = "";
                while (c < cols && light[r * cols + c] === shade) {
                  run += words[(r * cols + c + r * 7 + shift) % words.length];
                  c++;
                }
                if (shade < 0) continue;
                g.fillStyle = shades[shade];
                g.fillText(run, from * cw, r * ch);
              }
            }
          };
          const kick = () => {
            if (!raf && depth2.length) raf = requestAnimationFrame(draw3);
          };
          const size2 = () => {
            W2 = this.clientWidth;
            H2 = this.clientHeight;
            if (!W2) return;
            const q = Math.min(devicePixelRatio, 2), px = W2 < 420 ? 8 : 11;
            canvas2.width = W2 * q;
            canvas2.height = H2 * q;
            g.setTransform(q, 0, 0, q, 0, 0);
            g.font = `500 ${px}px "Geist Mono"`;
            g.textBaseline = "top";
            cw = g.measureText("0".repeat(50)).width / 50;
            ch = px * 1.2;
            cols = Math.ceil(W2 / cw);
            rows = Math.ceil(H2 / ch);
            depth2 = new Float32Array(cols * rows);
            light = new Int8Array(cols * rows);
            last2 = 0;
            kick();
          };
          const look = (e) => {
            tx = e.clientX / innerWidth * 2 - 1;
            ty = e.clientY / innerHeight * 2 - 1;
          };
          const resized = new ResizeObserver(size2), shown2 = new IntersectionObserver(([e]) => {
            seen = e.isIntersecting;
            if (seen) kick();
          });
          resized.observe(this);
          shown2.observe(this);
          if (!still) addEventListener("pointermove", look, { passive: true });
          this.stop = () => {
            resized.disconnect();
            shown2.disconnect();
            cancelAnimationFrame(raf);
            seen = false;
            removeEventListener("pointermove", look);
          };
        }
        disconnectedCallback() {
          this.stop();
        }
      }
    );
    measure();
  }

  // src/reader/index.ts
  function startReader() {
    mountHeader();
    listenToCode();
    listenToFolds();
    listenToMap();
    listenToOutline();
    listenForLinks();
    listenForCards();
    listenToRefs();
    listenToCalls();
    listenToLog();
    listenToFind();
    listenToJump();
  }

  // src/sidebar/Side.tsx
  var Tracked = () => /* @__PURE__ */ jsx("p", { id: "tracked", hidden: () => !marked.value.steps.length, children: () => /* @__PURE__ */ jsx("a", { href: symbolURL(marked.value.name), children: marked.value.name }) });
  var Side = () => /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsxs("form", { id: "top", role: "search", onSubmit: (e) => e.preventDefault(), children: [
      /* @__PURE__ */ jsxs("svg", { "aria-hidden": "true", viewBox: "0 0 16 16", children: [
        /* @__PURE__ */ jsx("circle", { cx: "7", cy: "7", r: "4.3" }),
        /* @__PURE__ */ jsx("path", { d: "m10.3 10.3 3.5 3.5" })
      ] }),
      /* @__PURE__ */ jsx("input", { id: "q", placeholder: "Arquivo:linha, símbolo ou texto", "aria-label": "Buscar arquivo, linha, símbolo ou texto", autocomplete: "off", spellcheck: "false" }),
      /* @__PURE__ */ jsx("kbd", { children: "/" })
    ] }),
    /* @__PURE__ */ jsx("div", { id: "tree", "aria-label": "Arquivos do V8 e do Linux" }),
    /* @__PURE__ */ jsxs("div", { id: "foot", children: [
      /* @__PURE__ */ jsx(Tracked, {}),
      /* @__PURE__ */ jsx("span", { id: "head", children: () => head.value && Object.entries(repo.heads).map(([name, h]) => `${name} @ ${h.slice(0, 7)}`).join(" · ") }),
      /* @__PURE__ */ jsx("div", { id: "tree-order", children: /* @__PURE__ */ jsx(OrderSwitch, {}) }),
      /* @__PURE__ */ jsx("button", { type: "button", id: "help", title: "Atalhos (?)", "aria-label": "Atalhos do teclado", onClick: () => $("keys").showModal(), children: /* @__PURE__ */ jsx("kbd", { children: "?" }) })
    ] })
  ] });
  function mountSide() {
    mount($("side"), /* @__PURE__ */ jsx(Side, {}));
  }

  // src/sidebar/index.ts
  function startSidebar() {
    mountRail();
    mountSide();
    createTree();
    followSide();
    followOrder();
  }

  // src/main.ts
  startSidebar();
  startReader();
  listenToSearch();
  listenToLab();
  listenToUses();
  listenToKeys();
  listenToNavigation();
  defineArt();
  exposeForTests();
  launch();
})();
