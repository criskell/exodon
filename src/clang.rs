#![allow(non_snake_case)]

use std::ffi::{CStr, CString, c_char, c_int, c_uint, c_void};
use std::path::Path;

type Ptr = *mut c_void;

#[repr(C)]
#[derive(Clone, Copy)]
pub struct Cursor {
    pub kind: c_int,
    xdata: c_int,
    pub data: [*const c_void; 3],
}

#[repr(C)]
#[derive(Clone, Copy)]
struct Location {
    data: [*const c_void; 2],
    raw: c_uint,
}

#[repr(C)]
#[derive(Clone, Copy)]
struct Range {
    data: [*const c_void; 2],
    begin: c_uint,
    end: c_uint,
}

#[repr(C)]
struct Ranges {
    count: c_uint,
    list: *const Range,
}

#[repr(C)]
struct Text {
    data: *const c_void,
    flags: c_uint,
}

pub type Visitor = extern "C" fn(Cursor, Cursor, Ptr) -> c_int;

unsafe extern "C" {
    fn dlopen(path: *const c_char, flags: c_int) -> Ptr;
    fn dlsym(lib: Ptr, name: *const c_char) -> Ptr;
}

macro_rules! api {
    ($($name:ident: fn($($arg:ty),*) $(-> $ret:ty)?;)*) => {
        pub struct Clang {
            $($name: unsafe extern "C" fn($($arg),*) $(-> $ret)?,)*
        }

        impl Clang {
            pub fn load(path: &Path) -> Result<Clang, String> {
                let file = CString::new(path.to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
                let lib = unsafe { dlopen(file.as_ptr(), 2) };
                if lib.is_null() {
                    return Err(format!("não consegui abrir {}", path.display()));
                }
                Ok(Clang {
                    $($name: unsafe {
                        let name = CString::new(stringify!($name)).unwrap();
                        let f = dlsym(lib, name.as_ptr());
                        if f.is_null() {
                            return Err(format!("{} não tem {}", path.display(), stringify!($name)));
                        }
                        std::mem::transmute::<Ptr, unsafe extern "C" fn($($arg),*) $(-> $ret)?>(f)
                    },)*
                })
            }
        }
    };
}

api! {
    clang_createIndex: fn(c_int, c_int) -> Ptr;
    clang_disposeIndex: fn(Ptr);
    clang_parseTranslationUnit2: fn(Ptr, *const c_char, *const *const c_char, c_int, *const c_void, c_uint, c_uint, *mut Ptr) -> c_int;
    clang_disposeTranslationUnit: fn(Ptr);
    clang_getNumDiagnostics: fn(Ptr) -> c_uint;
    clang_getDiagnostic: fn(Ptr, c_uint) -> Ptr;
    clang_getDiagnosticSeverity: fn(Ptr) -> c_int;
    clang_disposeDiagnostic: fn(Ptr);
    clang_getTranslationUnitCursor: fn(Ptr) -> Cursor;
    clang_visitChildren: fn(Cursor, Visitor, Ptr) -> c_uint;
    clang_getCursorLocation: fn(Cursor) -> Location;
    clang_getFileLocation: fn(Location, *mut Ptr, *mut c_uint, *mut c_uint, *mut c_uint);
    clang_getFileName: fn(Ptr) -> Text;
    clang_Cursor_getTranslationUnit: fn(Cursor) -> Ptr;
    clang_getAllSkippedRanges: fn(Ptr) -> *mut Ranges;
    clang_disposeSourceRangeList: fn(*mut Ranges);
    clang_getRangeStart: fn(Range) -> Location;
    clang_getRangeEnd: fn(Range) -> Location;
    clang_getCursorReferenced: fn(Cursor) -> Cursor;
    clang_getCursorDefinition: fn(Cursor) -> Cursor;
    clang_getSpecializedCursorTemplate: fn(Cursor) -> Cursor;
    clang_getCursorSemanticParent: fn(Cursor) -> Cursor;
    clang_getCursorLinkage: fn(Cursor) -> c_int;
    clang_getCursorSpelling: fn(Cursor) -> Text;
    clang_getCursorUSR: fn(Cursor) -> Text;
    clang_getNumOverloadedDecls: fn(Cursor) -> c_uint;
    clang_getOverloadedDecl: fn(Cursor, c_uint) -> Cursor;
    clang_getOverriddenCursors: fn(Cursor, *mut *mut Cursor, *mut c_uint);
    clang_disposeOverriddenCursors: fn(*mut Cursor);
    clang_Cursor_isNull: fn(Cursor) -> c_int;
    clang_getCString: fn(Text) -> *const c_char;
    clang_disposeString: fn(Text);
}

pub struct Place {
    pub file: usize,
    pub offset: u32,
}

const KEEP_GOING: c_uint = 0x200;
const PREPROCESSING_RECORD: c_uint = 0x01;
const ERROR: c_int = 3;

impl Clang {
    pub fn parse<T>(&self, file: &str, args: &[String], work: impl FnOnce(Cursor, usize) -> T) -> Result<T, String> {
        let args: Vec<CString> = args.iter().map(|a| CString::new(a.as_str()).unwrap()).collect();
        let argv: Vec<*const c_char> = args.iter().map(|a| a.as_ptr()).collect();
        let name = CString::new(file).unwrap();
        unsafe {
            let index = (self.clang_createIndex)(0, 0);
            let mut unit = std::ptr::null_mut();
            let options = KEEP_GOING | PREPROCESSING_RECORD;
            let code = (self.clang_parseTranslationUnit2)(index, name.as_ptr(), argv.as_ptr(), argv.len() as c_int, std::ptr::null(), 0, options, &mut unit);
            let out = if unit.is_null() {
                Err(format!("{file}: o Clang falhou com o código {code}"))
            } else {
                Ok(work((self.clang_getTranslationUnitCursor)(unit), self.errors(unit)))
            };
            if !unit.is_null() {
                (self.clang_disposeTranslationUnit)(unit);
            }
            (self.clang_disposeIndex)(index);
            out
        }
    }

    unsafe fn errors(&self, unit: Ptr) -> usize {
        unsafe {
            (0..(self.clang_getNumDiagnostics)(unit))
                .filter(|&i| {
                    let d = (self.clang_getDiagnostic)(unit, i);
                    let severity = (self.clang_getDiagnosticSeverity)(d);
                    (self.clang_disposeDiagnostic)(d);
                    severity >= ERROR
                })
                .count()
        }
    }

    pub fn visit<T>(&self, c: Cursor, visitor: Visitor, state: &mut T) {
        unsafe { (self.clang_visitChildren)(c, visitor, state as *mut T as Ptr) };
    }

    unsafe fn text(&self, t: Text) -> String {
        unsafe {
            let raw = (self.clang_getCString)(Text { data: t.data, flags: t.flags });
            let s = if raw.is_null() { String::new() } else { CStr::from_ptr(raw).to_string_lossy().into_owned() };
            (self.clang_disposeString)(t);
            s
        }
    }

    pub fn place(&self, c: Cursor) -> Option<Place> {
        self.located(unsafe { (self.clang_getCursorLocation)(c) })
    }

    pub fn skipped(&self, root: Cursor) -> Vec<(Place, u32)> {
        unsafe {
            let all = (self.clang_getAllSkippedRanges)((self.clang_Cursor_getTranslationUnit)(root));
            if all.is_null() {
                return vec![];
            }
            let list = if (*all).count == 0 { &[][..] } else { std::slice::from_raw_parts((*all).list, (*all).count as usize) };
            let end = |r: &Range| self.located((self.clang_getRangeEnd)(*r)).map(|p| p.offset);
            let out = list.iter().filter_map(|r| Some((self.located((self.clang_getRangeStart)(*r))?, end(r)?))).collect();
            (self.clang_disposeSourceRangeList)(all);
            out
        }
    }

    fn located(&self, at: Location) -> Option<Place> {
        let (mut file, mut line, mut col, mut offset) = (std::ptr::null_mut(), 0, 0, 0);
        unsafe { (self.clang_getFileLocation)(at, &mut file, &mut line, &mut col, &mut offset) };
        (!file.is_null()).then_some(Place { file: file as usize, offset })
    }

    pub fn file_name(&self, file: usize) -> String {
        unsafe { self.text((self.clang_getFileName)(file as Ptr)) }
    }

    pub fn spelling(&self, c: Cursor) -> String {
        unsafe { self.text((self.clang_getCursorSpelling)(c)) }
    }

    pub fn usr(&self, c: Cursor) -> String {
        unsafe { self.text((self.clang_getCursorUSR)(c)) }
    }

    pub fn linkage(&self, c: Cursor) -> c_int {
        unsafe { (self.clang_getCursorLinkage)(c) }
    }

    fn some(&self, c: Cursor) -> Option<Cursor> {
        (unsafe { (self.clang_Cursor_isNull)(c) } == 0).then_some(c)
    }

    pub fn referenced(&self, c: Cursor) -> Option<Cursor> {
        self.some(unsafe { (self.clang_getCursorReferenced)(c) })
    }

    pub fn definition(&self, c: Cursor) -> Option<Cursor> {
        self.some(unsafe { (self.clang_getCursorDefinition)(c) })
    }

    pub fn parent(&self, c: Cursor) -> Option<Cursor> {
        self.some(unsafe { (self.clang_getCursorSemanticParent)(c) })
    }

    pub fn pattern(&self, mut c: Cursor) -> Cursor {
        for _ in 0..8 {
            match self.some(unsafe { (self.clang_getSpecializedCursorTemplate)(c) }) {
                Some(t) => c = t,
                None => break,
            }
        }
        c
    }

    pub fn overloads(&self, c: Cursor) -> Vec<Cursor> {
        unsafe { (0..(self.clang_getNumOverloadedDecls)(c)).map(|i| (self.clang_getOverloadedDecl)(c, i)).collect() }
    }

    pub fn overridden(&self, c: Cursor) -> Vec<Cursor> {
        let (mut list, mut n) = (std::ptr::null_mut(), 0);
        unsafe {
            (self.clang_getOverriddenCursors)(c, &mut list, &mut n);
            if list.is_null() {
                return vec![];
            }
            let all = std::slice::from_raw_parts(list, n as usize).to_vec();
            (self.clang_disposeOverriddenCursors)(list);
            all
        }
    }
}
