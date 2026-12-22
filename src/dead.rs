const KEYWORDS: &[&[u8]] = &[
    b"return",
    b"true",
    b"false",
    b"nullptr",
    b"break",
    b"continue",
    b"default",
    b"case",
    b"if",
    b"else",
    b"for",
    b"while",
    b"do",
    b"switch",
    b"void",
    b"int",
    b"bool",
    b"char",
    b"long",
    b"short",
    b"unsigned",
    b"signed",
    b"float",
    b"double",
    b"const",
    b"static",
    b"inline",
    b"constexpr",
    b"auto",
    b"this",
    b"sizeof",
    b"new",
    b"delete",
    b"public",
    b"private",
    b"protected",
    b"class",
    b"struct",
    b"enum",
    b"union",
    b"namespace",
    b"using",
    b"typedef",
    b"template",
    b"typename",
    b"virtual",
    b"override",
    b"final",
    b"explicit",
    b"extern",
    b"volatile",
    b"noexcept",
    b"define",
    b"undef",
    b"include",
    b"pragma",
    b"error",
    b"warning",
    b"once",
    b"defined",
    b"goto",
    b"friend",
    b"operator",
    b"mutable",
    b"register",
    b"try",
    b"catch",
    b"throw",
];

struct Branch {
    from: usize,
    first: u32,
    last: u32,
    to: usize,
    zero: bool,
}

struct Chain {
    branches: Vec<Branch>,
    seen: bool,
}

fn word(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

fn names_code(line: &[u8]) -> bool {
    let t = line.trim_ascii_start();
    if t.is_empty() || t.starts_with(b"//") || t.starts_with(b"/*") || t.starts_with(b"*") {
        return false;
    }
    let mut i = 0;
    while i < t.len() {
        if t[i] == b'"' || t[i] == b'\'' {
            let q = t[i];
            i += 1;
            while i < t.len() && t[i] != q {
                i += if t[i] == b'\\' { 2 } else { 1 };
            }
            i += 1;
            continue;
        }
        if t[i..].starts_with(b"//") {
            return false;
        }
        if word(t[i]) {
            let s = i;
            while i < t.len() && word(t[i]) {
                i += 1;
            }
            let w = &t[s..i];
            if !w[0].is_ascii_digit() && !KEYWORDS.contains(&w) && w != b"asm" && !std::str::from_utf8(w).is_ok_and(crate::search::is_builtin) {
                return true;
            }
            continue;
        }
        i += 1;
    }
    false
}

fn directive(line: &[u8]) -> Option<(&[u8], &[u8])> {
    let t = line.trim_ascii_start().strip_prefix(b"#")?.trim_ascii_start();
    let n = t.iter().take_while(|&&b| word(b)).count();
    Some((&t[..n], t[n..].trim_ascii()))
}

pub fn dead(src: &[u8], seen: impl Fn(usize, usize) -> bool) -> Vec<(u32, u32)> {
    let mut lines = vec![];
    let mut at = 0;
    for l in src.split(|&b| b == b'\n') {
        lines.push((at, l));
        at += l.len() + 1;
    }
    let mut chains: Vec<Chain> = vec![];
    let mut out = vec![];
    let mut i = 0;
    while i < lines.len() {
        let (start, text) = lines[i];
        let first = i;
        while lines[i].1.trim_ascii_end().ends_with(b"\\") && i + 1 < lines.len() {
            i += 1;
        }
        let end = lines[i].0 + lines[i].1.len();
        let next = (i + 2) as u32;
        let open = |chains: &mut Vec<Chain>, zero| chains.last_mut().unwrap().branches.push(Branch { from: end + 1, first: next, last: 0, to: 0, zero });
        let close = |chains: &mut Vec<Chain>| {
            let b = chains.last_mut().unwrap().branches.last_mut().unwrap();
            (b.last, b.to) = (first as u32, start);
        };
        match directive(text) {
            Some((b"if" | b"ifdef" | b"ifndef", cond)) => {
                chains.push(Chain { branches: vec![], seen: seen(start, end) });
                open(&mut chains, cond == b"0");
            }
            Some((b"elif" | b"elifdef" | b"elifndef", cond)) if !chains.is_empty() => {
                close(&mut chains);
                chains.last_mut().unwrap().seen |= seen(start, end);
                open(&mut chains, cond == b"0");
            }
            Some((b"else", _)) if !chains.is_empty() => {
                close(&mut chains);
                open(&mut chains, false);
            }
            Some((b"endif", _)) if !chains.is_empty() => {
                close(&mut chains);
                let chain = chains.pop().unwrap();
                let live: Vec<bool> = chain.branches.iter().map(|b| b.to > b.from && seen(b.from, b.to)).collect();
                let reached = chain.seen || live.iter().any(|&l| l);
                for (b, live) in chain.branches.iter().zip(live) {
                    let code = || (b.first..=b.last).any(|n| lines.get(n as usize - 1).is_some_and(|l| directive(l.1).is_none() && names_code(l.1)));
                    if b.last >= b.first && !live && (b.zero || reached) && code() {
                        out.push((b.first, b.last));
                    }
                }
            }
            _ => {}
        }
        i += 1;
    }
    out.sort_unstable();
    let mut merged: Vec<(u32, u32)> = vec![];
    for (a, b) in out {
        match merged.last_mut() {
            Some(m) if a <= m.1 + 1 => m.1 = m.1.max(b),
            _ => merged.push((a, b)),
        }
    }
    merged
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(src: &str, live: &[&str]) -> Vec<(u32, u32)> {
        let spots: Vec<usize> = live.iter().map(|w| src.find(w).unwrap()).collect();
        dead(src.as_bytes(), |a, b| spots.iter().any(|&s| s >= a && s < b))
    }

    #[test]
    fn a_branch_without_references_beside_a_live_one_is_dead() {
        let src = "#if V8_OS_WIN\nFoo();\n#else\nBar();\n#endif\n";
        assert_eq!(run(src, &["Bar"]), [(2, 2)]);
        assert_eq!(run(src, &["Foo"]), [(4, 4)]);
    }

    #[test]
    fn a_lone_branch_is_dead_when_its_condition_was_read() {
        assert_eq!(run("#if V8_OS_WIN\nFoo();\n#endif\n", &["V8_OS_WIN"]), [(2, 2)]);
        assert_eq!(run("#if 0\nFoo();\n#endif\n", &[]), [(2, 2)]);
        assert!(run("#if V8_OS_WIN\nFoo();\n#endif\n", &[]).is_empty());
    }

    #[test]
    fn keywords_comments_and_continued_conditions_are_not_dimmed() {
        let src = "#if defined(A) && \\\n    defined(B)\nFoo();\n#else\n  return true;  // fine\n#endif\n";
        assert!(run(src, &["B)", "Foo"]).is_empty());
        assert!(run("#if A\n// only a note\n#else\nFoo();\n#endif\n", &["Foo"]).is_empty());
    }

    #[test]
    fn inline_assembly_is_not_dimmed() {
        assert!(run("#ifdef X64\n  __asm__ volatile(\"ud2\");\n#else\nFoo();\n#endif\n", &["Foo"]).is_empty());
    }

    #[test]
    fn nested_branches_merge_into_one_range() {
        let src = "#if A\nFoo();\n#if B\nBaz();\n#endif\n#else\nBar();\n#endif\n";
        assert_eq!(run(src, &["Bar"]), [(2, 5)]);
    }
}
