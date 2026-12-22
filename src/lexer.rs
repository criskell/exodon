use memchr::{memchr, memmem};
use rustc_hash::FxHashSet;
use std::sync::LazyLock;

pub const IDENT: u32 = 0;
pub const KEYWORD: u32 = 1;
pub const STRING: u32 = 2;
pub const COMMENT: u32 = 3;
pub const NUMBER: u32 = 4;
pub const PREPROC: u32 = 5;
pub const TYPE: u32 = 6;
pub const FUNC: u32 = 7;
pub const MACRO: u32 = 8;
pub const CONST: u32 = 9;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Lang {
    Plain,
    Cpp,
    Torque,
    Js,
    Hash,
    Asm,
}

pub fn lang_of(path: &str) -> Lang {
    let base = path.rsplit('/').next().unwrap_or(path);
    match base.rsplit_once('.').map_or("", |(_, ext)| ext) {
        "cc" | "h" | "c" | "inc" | "cpp" | "hpp" | "mm" | "m" => Lang::Cpp,
        "tq" => Lang::Torque,
        "js" | "mjs" | "ts" | "tsx" | "json" => Lang::Js,
        "py" | "gn" | "gni" | "sh" | "yml" | "yaml" | "bzl" | "bazel" | "toml" | "pyl" => Lang::Hash,
        "S" | "s" | "asm" => Lang::Asm,
        _ if crate::project::is_system(path) => Lang::Cpp,
        _ if base == "DEPS" || base == "OWNERS" => Lang::Hash,
        _ if base.starts_with("Kconfig") || base.starts_with("Makefile") || base == "Kbuild" => Lang::Hash,
        _ => Lang::Plain,
    }
}

type Words = FxHashSet<&'static [u8]>;

fn words(s: &'static str) -> Words {
    s.split_whitespace().map(str::as_bytes).collect()
}

static CPP: LazyLock<Words> = LazyLock::new(|| {
    words(
        "alignas alignof asm auto bool break case catch char char8_t char16_t char32_t class co_await co_return
        co_yield concept const consteval constexpr constinit const_cast continue decltype default delete do double
        dynamic_cast else enum explicit export extern false final float for friend goto if inline int long mutable
        namespace new noexcept nullptr operator override private protected public register reinterpret_cast requires
        return short signed sizeof static static_assert static_cast struct switch template this thread_local throw
        true try typedef typeid typename union unsigned using virtual void volatile wchar_t while",
    )
});
static TORQUE: LazyLock<Words> = LazyLock::new(|| {
    words(
        "bit bitfield bits break builtin class const constexpr continue debug deferred else enum export extends extern
        false for generates goto if implicit import intrinsic javascript js label labels let macro namespace never new
        operator otherwise return runtime shape static struct tail this transient transitioning true try type
        typeswitch unreachable weak while case of",
    )
});
static JS: LazyLock<Words> = LazyLock::new(|| {
    words(
        "async await break case catch class const continue debugger default delete do else export extends false
        finally for from function get if import in instanceof let new null of return set static super switch this
        throw true try typeof undefined var void while with yield interface type enum implements",
    )
});
static HASH: LazyLock<Words> = LazyLock::new(|| {
    words(
        "and as assert async await break class continue def del elif else except False finally for from
        global if import in is lambda None nonlocal not or pass raise return True try while with yield true false
        template foreach",
    )
});
static NONE: LazyLock<Words> = LazyLock::new(Words::default);

const START: u8 = 1;
const DIGIT: u8 = 2;
static CLASS: [u8; 256] = {
    let mut t = [0u8; 256];
    let mut i = 0;
    while i < 256 {
        let c = i as u8;
        if c.is_ascii_alphabetic() || c == b'_' || c == b'$' {
            t[i] = START;
        } else if c.is_ascii_digit() {
            t[i] = DIGIT;
        }
        i += 1;
    }
    t
};

#[inline]
pub fn is_word(c: u8) -> bool {
    CLASS[c as usize] != 0
}

pub fn line_end(src: &[u8], i: usize) -> usize {
    if i >= src.len() {
        return src.len();
    }
    memchr(b'\n', &src[i..]).map_or(src.len(), |k| i + k)
}

pub fn lex(src: &[u8], lang: Lang, mut emit: impl FnMut(usize, usize, u32)) {
    let kw: &Words = match lang {
        Lang::Plain => return,
        Lang::Cpp => &CPP,
        Lang::Torque => &TORQUE,
        Lang::Js => &JS,
        Lang::Hash => &HASH,
        Lang::Asm => &NONE,
    };
    let hash = lang == Lang::Hash;
    let n = src.len();
    let at = |i: usize| if i < n { src[i] } else { 0 };
    let mut line_start = true;
    let mut i = 0;
    while i < n {
        let c = src[i];
        match c {
            b'\n' => {
                line_start = true;
                i += 1;
                continue;
            }
            b' ' | b'\t' | b'\r' => {
                i += 1;
                continue;
            }
            b'/' if !hash && at(i + 1) == b'/' => {
                let mut j = line_end(src, i);
                while lang == Lang::Cpp && j < n && src[j - 1] == b'\\' {
                    j = line_end(src, j + 1);
                }
                emit(i, j, COMMENT);
                i = j;
                continue;
            }
            b'/' if !hash && at(i + 1) == b'*' => {
                let j = memmem::find(&src[i + 2..], b"*/").map_or(n, |k| i + k + 4);
                emit(i, j, COMMENT);
                i = j;
                continue;
            }
            b'#' if hash || lang == Lang::Asm && !line_start => {
                let j = line_end(src, i);
                emit(i, j, COMMENT);
                i = j;
            }
            b'#' if line_start && lang != Lang::Js => {
                let mut j = i + 1;
                while at(j) == b' ' || at(j) == b'\t' {
                    j += 1;
                }
                let w = j;
                while is_word(at(j)) {
                    j += 1;
                }
                emit(i, j, PREPROC);
                if &src[w..j] == b"include" {
                    while at(j) == b' ' {
                        j += 1;
                    }
                    if at(j) == b'<'
                        && let Some(k) = memchr(b'>', &src[j..line_end(src, j)])
                    {
                        emit(j, j + k + 1, STRING);
                        j += k + 1;
                    }
                }
                i = j;
            }
            b'"' | b'\'' | b'`' if c == b'"' || c == b'\'' && lang != Lang::Asm || c == b'`' && lang == Lang::Js => {
                let j = if hash && at(i + 1) == c && at(i + 2) == c { memmem::find(&src[i + 3..], &[c, c, c]).map_or(n, |k| i + k + 6) } else { string_end(src, i, c == b'`') };
                emit(i, j, STRING);
                i = j;
            }
            _ if CLASS[c as usize] == START => {
                let mut j = i + 1;
                while j < n && is_word(src[j]) {
                    j += 1;
                }
                if lang == Lang::Cpp && at(j) == b'"' && src[j - 1] == b'R' && j - i <= 3 {
                    j = raw_string_end(src, j);
                    emit(i, j, STRING);
                } else {
                    emit(i, j, if kw.contains(&src[i..j]) { KEYWORD } else { IDENT });
                }
                i = j;
            }
            _ if CLASS[c as usize] == DIGIT || c == b'.' && at(i + 1).is_ascii_digit() => {
                let hex = c == b'0' && at(i + 1) | 32 == b'x';
                let mut j = i + 1;
                loop {
                    let d = at(j);
                    let exp = src[j - 1] | 32;
                    let sign = (d == b'+' || d == b'-') && (exp == b'p' || exp == b'e' && !hex);
                    if is_word(d) || d == b'.' || d == b'\'' && is_word(at(j + 1)) || sign {
                        j += 1;
                    } else {
                        break;
                    }
                }
                emit(i, j, NUMBER);
                i = j;
            }
            _ => i += 1,
        }
        line_start = false;
    }
}

fn string_end(src: &[u8], i: usize, multiline: bool) -> usize {
    let mut j = i + 1;
    while j < src.len() {
        match src[j] {
            b'\\' => j += 1,
            b'\n' if !multiline => return j,
            c if c == src[i] => return j + 1,
            _ => {}
        }
        j += 1;
    }
    src.len()
}

fn raw_string_end(src: &[u8], q: usize) -> usize {
    match memchr(b'(', &src[q..src.len().min(q + 18)]) {
        None => string_end(src, q, false),
        Some(p) => {
            let mut close = vec![b')'];
            close.extend_from_slice(&src[q + 1..q + p]);
            close.push(b'"');
            memmem::find(&src[q + p..], &close).map_or(src.len(), |k| q + p + k + close.len())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn toks(s: &str, lang: Lang) -> Vec<(&str, u32)> {
        let mut out = vec![];
        lex(s.as_bytes(), lang, |a, b, c| out.push((&s[a..b], c)));
        out
    }

    #[test]
    fn cpp() {
        assert_eq!(
            toks("#include <a/b.h>\nint x = 0x1F'00 + 1e-5; // hi\n", Lang::Cpp),
            [("#include", PREPROC), ("<a/b.h>", STRING), ("int", KEYWORD), ("x", IDENT), ("0x1F'00", NUMBER), ("1e-5", NUMBER), ("// hi", COMMENT)]
        );
        assert_eq!(toks("R\"js(a \" )\" b)js\" z", Lang::Cpp), [("R\"js(a \" )\" b)js\"", STRING), ("z", IDENT)]);
        assert_eq!(toks("0xe+x", Lang::Cpp), [("0xe", NUMBER), ("x", IDENT)]);
        assert_eq!(toks("\"a\\\"b\" 'c' /* open", Lang::Cpp), [("\"a\\\"b\"", STRING), ("'c'", STRING), ("/* open", COMMENT)]);
    }

    #[test]
    fn truncated_input_never_panics() {
        let s = "#include <x\nR\"d(\" '\\ /* 0x1. #  \"";
        for lang in [Lang::Cpp, Lang::Torque, Lang::Js, Lang::Hash, Lang::Asm] {
            for i in 0..=s.len() {
                lex(&s.as_bytes()[..i], lang, |a, b, _| assert!(a < b && b <= i));
            }
        }
    }
}
