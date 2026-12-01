// 数式の記法（GitHub と同じ 3 種類。GitHub のドキュメント「Writing mathematical expressions」に合わせる）。字句解析（数式の範囲を見つける規則）だけ：画面の描画（`web/doc/render/mathSyntax.ts`・`markdown.ts`）と、位置の手がかり（`where.ts`）の両方が使う（`where` が、画面と同じトークンの切り方をするため）。HTML は作らない・DOM に触れない純粋な関数だけ。
//   - 文中：`$x^2$`・`` $`x^2`$ ``（Markdown の記号と衝突するとき：バッククォートで囲む）。文中の `$$x$$` も、数式（文の一部）
//   - 別行：`$$` で始まる行から、`$$` で終わる行まで（`$$ x $$` を 1 行で書く形と、複数行の形）・```` ```math ````（`markdown.ts` の `code`）
// 判定は、GitHub の挙動（Pandoc の `tex_math_dollars` と同じ向き）に合わせる。**識別できないものは、数式にしない（ふつうの文字のまま）**：
//   - 開く `$` の直後は、空白でない／閉じる `$` の直前は、空白でなく、直後が、数字でない：「$5 と $10」「$5,$10」は、数式にならない（通貨）
//   - `\$` は、Markdown のエスケープ（数式の外では、ふつうの `$`。数式の中では、TeX の `\$`）
//   - コードスパン・コードブロックの中は、marked が先に取る（拡張は、そこに届かない）
//   - 最初に出会った閉じられない `$`（空白の直前・数字の直前）で、その位置からの数式は、あきらめる（`$20 と $30 と $x$` の、先頭から最後までを、1 つの数式にしない）
//   - 空の式・空白だけの式・空行をまたぐ式は、数式にしない。別行の `$$` は、閉じる行がなければ、数式にしない（段落のまま）
import type { TokenizerExtension, Tokens } from 'marked';

export interface InlineMath {
  /** Markdown の元の文字（`$` などの記号を含む。本文の文字として使う） */
  raw: string;
  /** TeX のソース（記号を除く） */
  tex: string;
}

const isSpace = (c: string | undefined): boolean => c !== undefined && /\s/.test(c);
const DIGIT = /^\d$/;
const hasBlankLine = (s: string): boolean => /\n[ \t]*\n/.test(s);

/** `i`（バッククォートの列の先頭）から始まるコードスパンの、終わりの次の位置。閉じる列（同じ長さのバッククォートの列）がなければ、列の次（バッククォートは、ふつうの文字） */
function codeSpanEnd(src: string, i: number): number {
  let n = 0;
  while (src[i + n] === '`') n++;
  for (let j = src.indexOf('`', i + n); j >= 0; ) {
    let m = 0;
    while (src[j + m] === '`') m++;
    if (m === n) return j + m;
    j = src.indexOf('`', j + m);
  }
  return i + n;
}

/**
 * `from` 以降で、最初の、エスケープされていない `needle` の位置。なければ -1。`\` の次の 1 文字は、読み飛ばす。
 * **コードスパン（`` `…` ``）の中は、読み飛ばす**：`$10 です。コード `$x$`` の、コードの中の `$` で、数式を閉じない（marked は、コードスパンを先に取る：GitHub・Pandoc と同じ）
 */
function findUnescaped(src: string, needle: string, from: number): number {
  for (let i = from; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') i++;
    else if (c === '`') i = codeSpanEnd(src, i) - 1;
    else if (c === needle[0] && src.startsWith(needle, i)) return i;
  }
  return -1;
}

/** `src` の先頭（`$`）から、文中の数式を読む。数式でなければ null */
export function matchInlineMath(src: string): InlineMath | null {
  if (src[0] !== '$') return null;
  // `$`…`$`：バッククォートで囲む（中の `$`・`\` は、そのまま TeX）
  if (src[1] === '`') {
    const end = src.indexOf('`$', 2);
    if (end < 0) return null;
    const tex = src.slice(2, end);
    if (!tex.trim() || hasBlankLine(tex)) return null;
    return { raw: src.slice(0, end + 2), tex };
  }
  // $$…$$（文の途中・行の途中）
  if (src[1] === '$') {
    const end = findUnescaped(src, '$$', 2);
    if (end < 0) return null;
    const tex = src.slice(2, end);
    if (!tex.trim() || hasBlankLine(tex)) return null;
    return { raw: src.slice(0, end + 2), tex };
  }
  // $…$
  if (src.length < 3 || isSpace(src[1])) return null;
  const end = findUnescaped(src, '$', 1);
  if (end < 0) return null;
  // 最初の `$` が、閉じる `$` として使えない（直前が空白・直後が数字）なら、この位置からの数式は、あきらめる
  if (isSpace(src[end - 1]) || DIGIT.test(src[end + 1] ?? '')) return null;
  const tex = src.slice(1, end);
  if (hasBlankLine(tex)) return null;
  return { raw: src.slice(0, end + 1), tex };
}

interface BlockMath {
  /** 消費する文字（`$$` の行から、閉じる行の改行まで） */
  raw: string;
  tex: string;
}

/** 行の、後ろの空白（改行を除く）を除く */
const trimEnd = (s: string): string => s.replace(/[ \t\r]+$/, '');

/**
 * `src`（ブロックの先頭）から、別行の数式を読む：
 *   - 1 行：`$$ 式 $$`（式の中に `$$` を含まない。行の後ろは、空白だけ）
 *   - 複数行：`$$`（に、式が続いてもよい）の行から、`$$` で終わる行まで。**空行をまたがない**（TeX では、空行は、エラー）。閉じる行がなければ、数式にしない
 */
export function matchBlockMath(src: string): BlockMath | null {
  const open = /^ {0,3}\$\$/.exec(src);
  if (!open) return null;
  const nl = src.indexOf('\n');
  const firstEnd = nl < 0 ? src.length : nl;
  const first = trimEnd(src.slice(open[0].length, firstEnd));
  // 1 行：`$$ … $$`
  if (first.endsWith('$$') && first.length >= 2) {
    const tex = first.slice(0, -2);
    if (tex.trim() && findUnescaped(tex, '$$', 0) < 0) {
      return { raw: src.slice(0, nl < 0 ? src.length : nl + 1), tex };
    }
    return null;
  }
  // 複数行
  const parts: string[] = [first];
  let pos = nl < 0 ? src.length : nl + 1;
  while (pos < src.length) {
    const e = src.indexOf('\n', pos);
    const lineEnd = e < 0 ? src.length : e;
    const line = trimEnd(src.slice(pos, lineEnd));
    const next = e < 0 ? src.length : e + 1;
    if (!line.trim()) return null; // 空行をまたがない
    if (line.endsWith('$$')) {
      parts.push(line.slice(0, -2));
      const tex = parts.join('\n');
      if (!tex.trim()) return null;
      return { raw: src.slice(0, next), tex };
    }
    parts.push(line);
    pos = next;
  }
  return null;
}

/** `matchBlockMath` のトークン（`type: 'mathBlock'`。`text` は TeX のソース） */
export interface MathBlockToken extends Tokens.Generic {
  type: 'mathBlock';
  text: string;
}
/** `matchInlineMath` のトークン（`type: 'mathInline'`。`text` は TeX のソース） */
export interface MathInlineToken extends Tokens.Generic {
  type: 'mathInline';
  text: string;
}

export interface MathLexer {
  /** 別行の数式（`level: 'block'`）の、字句解析（tokenizer と start）。描く側が `renderer` を足す */
  block: TokenizerExtension;
  /** 文中の数式（`level: 'inline'`）の、字句解析 */
  inline: TokenizerExtension;
  /** 解析の前に、そのつど呼ぶ（`preprocess`）。この文書に `$$` があるかを覚える。文字列は、そのまま返す */
  noteSource: (md: string) => string;
}

/**
 * 数式の字句解析の拡張を、**解析器（`Marked`）ごとに 1 組**作る。`$$` があるかの状態は、この組の中（クロージャ）だけに持つ：
 * この文書に、`$$` がなければ、段落の割り込みの探索（`start`）は、何もしない（長い文書で、段落ごとに、残り全部を調べない）。
 * 解析器が違えば、状態も別（別の資料の解析が、引きずらない）
 */
export function createMathLexer(): MathLexer {
  let docHasDisplay = false;
  return {
    noteSource(md) {
      docHasDisplay = md.includes('$$');
      return md;
    },
    block: {
      name: 'mathBlock',
      level: 'block',
      // 段落の途中の行が `$$` で始まるとき、段落を、そこで切る（GitHub の例：`**題**\` の直後の行の `$$ … $$`）。数式として読めるときだけ
      start(src: string) {
        if (!docHasDisplay) return undefined;
        for (let i = src.indexOf('\n'); i >= 0; i = src.indexOf('\n', i + 1)) {
          if (/^ {0,3}\$\$/.test(src.slice(i + 1, i + 6)) && matchBlockMath(src.slice(i + 1))) return i;
        }
        return undefined;
      },
      tokenizer(src: string): MathBlockToken | undefined {
        const m = matchBlockMath(src);
        return m ? { type: 'mathBlock', raw: m.raw, text: m.tex } : undefined;
      },
    },
    inline: {
      name: 'mathInline',
      level: 'inline',
      start(src: string) {
        const i = src.indexOf('$');
        return i < 0 ? undefined : i;
      },
      tokenizer(src: string): MathInlineToken | undefined {
        const m = matchInlineMath(src);
        return m ? { type: 'mathInline', raw: m.raw, text: m.tex } : undefined;
      },
    },
  };
}
