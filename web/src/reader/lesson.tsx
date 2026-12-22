import { LESSONS, type Lesson, lessonFor } from '../data/cpp.ts';
import { TORQUE } from '../data/torque.ts';
import type { SourceFile } from '../types.ts';
import { firstToken, isWord, lineStart } from './code.ts';

export interface Taught {
  lesson: Lesson;
  col: number;
  len: number;
}

const KEYWORD = 1,
  STRING = 2,
  COMMENT = 3,
  PREPROC = 5;
const CPP_FILE = /\.(cc|cpp|cxx|c|h|hh|hpp|inc)$/;

const isTorque = (path: string) => path.endsWith('.tq');

export const teaches = (path: string) => isTorque(path) || CPP_FILE.test(path) || path.startsWith('v8/third_party/libc++/');

export const lessonOf = (path: string, word: string): Lesson | undefined => (isTorque(path) ? TORQUE[word] : LESSONS[word]);

function tokenAt(file: SourceFile, offset: number) {
  const t = firstToken(file, offset) * 2,
    start = file.tokens[t];
  if (t >= file.tokens.length || start > offset) return null;
  const end = start + (file.tokens[t + 1] >>> 4);
  return offset < end ? { start, end, cls: file.tokens[t + 1] & 15 } : null;
}

const taught = (key: string, col: number, len: number): Taught | null => (LESSONS[key] ? { lesson: LESSONS[key], col, len } : null);

function lambdaAt(s: string, i: number): Taught | null {
  const open = s.lastIndexOf('[', s[i] === '[' ? i : i - 1),
    close = s.indexOf(']', open);
  if (open < 0 || close < i) return null;
  if (!/^[\s\w&=,*.]*$/.test(s.slice(open + 1, close))) return null;
  if (/[\w)\]>]\s*$/.test(s.slice(0, open))) return null;
  if (!/^\s*(\(|\{|mutable\b|->|noexcept\b|constexpr\b)/.test(s.slice(close + 1))) return null;
  return taught('lambda', open, close - open + 1);
}

function torqueAt(file: SourceFile, line: number, s: string, i: number): Taught | null {
  const token = tokenAt(file, lineStart(file, line) + i);
  if (token?.cls === STRING || token?.cls === COMMENT || !isWord(s[i])) return null;
  let a = i,
    b = i;
  while (isWord(s[a - 1])) a--;
  while (isWord(s[b])) b++;
  const word = s.slice(a, b),
    at = (key: string, col: number, len: number) => (TORQUE[key] ? { lesson: TORQUE[key], col, len } : null);
  if (word === 'js' && s.startsWith('-implicit', b)) return at('js-implicit', a, b - a + 9);
  if (word === 'implicit' && s.slice(a - 3, a) === 'js-') return at('js-implicit', a - 3, b - a + 3);
  if (s[a - 1] === '@') return at(`@${word}`, a - 1, b - a + 1);
  if (word === 'javascript' && !/^\s+builtin\b/.test(s.slice(b))) return null;
  if (word === 'builtin' && /\bjavascript\s+$/.test(s.slice(0, a))) return at('javascript', a, b - a);
  const statement = word === 'dcheck' || word === 'check' || word === 'static_assert' || word === 'debug';
  if (statement && !/^\s*[(;]/.test(s.slice(b))) return null;
  return token?.cls === KEYWORD || statement || word === 'bit' || word === 'bits' ? at(word, a, b - a) : null;
}

export function lessonAt(file: SourceFile, line: number, s: string, i: number): Taught | null {
  if (!teaches(file.path) || i >= s.length) return null;
  if (isTorque(file.path)) return torqueAt(file, line, s, i);
  const base = lineStart(file, line),
    token = tokenAt(file, base + i);
  if (token?.cls === STRING || token?.cls === COMMENT) return null;
  if (token?.cls === PREPROC) {
    const text = file.text.slice(token.start, token.end).replace(/\s+/g, '');
    return taught(text, token.start - base, token.end - token.start);
  }
  if (isWord(s[i])) {
    let a = i,
      b = i;
    while (isWord(s[a - 1])) a--;
    while (isWord(s[b])) b++;
    const word = s.slice(a, b),
      compiler = lessonFor(word);
    if (compiler) return { lesson: compiler, col: a, len: b - a };
    if (token?.cls === KEYWORD) {
      if (word === 'enum' && /^\s+(class|struct)\b/.test(s.slice(b))) return taught('enum class', a, b - a);
      if ((word === 'class' || word === 'struct') && /\benum\s+$/.test(s.slice(0, a))) return taught('enum class', a, b - a);
      return taught(word, a, b - a);
    }
    if ((word === 'move' || word === 'forward') && /(^|[^\w:])std::$/.test(s.slice(0, a))) return taught(`std::${word}`, a - 5, b - a + 5);
    return null;
  }
  for (const op of ['::', '->', '&&']) {
    for (const at of [i, i - 1]) {
      if (at >= 0 && s.startsWith(op, at) && !(op === '&&' && (s[at - 1] === '&' || s[at + 2] === '&'))) return taught(op, at, 2);
    }
  }
  if (s[i] === '[' || s[i] === ']' || s[i] === '&' || s[i] === '=') return lambdaAt(s, i);
  return null;
}

const CODE = /(\[\[[^\]]*\]\]|#\w+|\[[&=\w, *]*\]|\b\w+(?:::~?\w+)+(?:\(\))?|\b__\w+(?:\(\([^)]*\)\)|\(\))?|\b_[A-Z]\w*|\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b|\b\w+\(\))/;

const prose = (text: string) => text.split(CODE).map((part, i) => (i % 2 ? <code>{part}</code> : part));

export const LessonCard = ({ lesson }: { lesson: Lesson }) => (
  <div class="lesson">
    <p class="lesson-head">
      <code>{lesson.title}</code>
    </p>
    <p class="lesson-text">{prose(lesson.text)}</p>
    <p>
      <a href={lesson.ref} target="_blank" rel="noreferrer">
        {lesson.ref.includes('cppreference') ? 'cppreference' : 'v8.dev'}
      </a>
    </p>
  </div>
);
