use crate::index::{self, Index, Located};
use crate::{dead, lexer, torque};
use serde::Serialize;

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

pub(super) fn dead_lines(index: &Index, f: &index::File) -> Vec<(u32, u32)> {
    if f.lang != lexer::Lang::Cpp || !index.exact.compiles(&f.path) {
        return vec![];
    }
    dead::dead(index.src(f), |a, b| index.exact.touched(&f.path, a, b))
}

pub(super) fn file_payload(index: &Index, i: u32) -> Vec<u8> {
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

pub(super) fn old_payload(index: &Index, raw: &[u8], lang: lexer::Lang, rev: &str) -> Vec<u8> {
    payload(index, raw, lang, &FileMeta { rev, ..FileMeta::default() })
}
