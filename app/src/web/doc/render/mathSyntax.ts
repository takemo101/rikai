// 数式の、画面の側：`marked` の拡張（字句解析の `shared/mathLex.ts` に、描く関数〔`renderer`〕を足す）と、置き場の HTML（`encSrc` は、画面の道具）。`markdown.ts` が使う。
// 記法の規則（`$5` の通貨・`\$`・コードの中・空の式・閉じていない `$$`）は、`shared/mathLex.ts`。ここでは、規則を持たない。
import type { Token, TokenizerAndRendererExtension, Tokens } from 'marked';
import { createMathLexer, type InlineMath, type MathBlockToken, type MathInlineToken } from '../../../shared/mathLex';
import { encSrc } from '../../lib/dom';

const HTML_ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

/** 別行の数式の置き場（ソースは URI エンコードして、`data-math` に持つ：DOMPurify が、属性を落とさないように。図と同じ）。描くのは、`math.ts` の `fillMath` */
export const mathBlockHtml = (tex: string): string => `<div class="math-block" data-math="${encSrc(tex)}"></div>\n`;

/**
 * 文中の数式の置き場：**元の文字（`$…$`）を、本文の文字として持つ**（`.math-src`。描いたあとは、見えなくする。コメントの引用・ブロックの内容のハッシュ・差分・コピーが、元のソースで動く）。
 * 描いた結果は、`fillMath` が、`.math-out` に入れる
 */
export const mathInlineHtml = (m: InlineMath): string =>
  `<span class="math-inline" data-math="${encSrc(m.tex)}"><span class="math-src">${m.raw.replace(/[&<>"]/g, (c) => HTML_ESC[c] ?? c)}</span></span>`;

export interface MathExtensions {
  extensions: TokenizerAndRendererExtension[];
  /** `preprocess` に渡す（解析の前に、そのつど呼ぶ）。状態は、この組の中だけ */
  noteSource: (md: string) => string;
}

/** 解析器（`Marked`）ごとに 1 組作る。字句解析（`shared/mathLex.ts`）に、描く関数を足したもの */
export function createMathExtensions(): MathExtensions {
  const { block, inline, noteSource } = createMathLexer();
  return {
    noteSource,
    extensions: [
      {
        ...block,
        renderer(token: Tokens.Generic): string {
          return mathBlockHtml((token as MathBlockToken).text);
        },
      },
      {
        ...inline,
        renderer(token: Tokens.Generic): string {
          const t = token as MathInlineToken;
          return mathInlineHtml({ raw: t.raw, tex: t.text });
        },
      },
    ],
  };
}

/**
 * 段落の最後の行が `\` で終わり、すぐ後ろが別行の数式のとき、その `\` を除く（GitHub の例：`**題**\` の次の行に `$$ … $$`。
 * 段落を数式で切るので、行末の `\`（改行の指定）が、文字として残らないように）。入れ子（引用・リストの項目）も
 */
export function dropBackslashBeforeMath(tokens: Token[]): void {
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i] as Token;
    if (t.type === 'blockquote') dropBackslashBeforeMath((t as Tokens.Blockquote).tokens);
    else if (t.type === 'list') for (const item of (t as Tokens.List).items) dropBackslashBeforeMath(item.tokens);
    if (t.type !== 'paragraph' || tokens[i + 1]?.type !== 'mathBlock') continue;
    const p = t as Tokens.Paragraph;
    const last = p.tokens.at(-1) as (Tokens.Text & { text: string }) | undefined;
    if (last?.type === 'text' && (/\\+$/.exec(last.text)?.[0].length ?? 0) % 2 === 1) {
      last.text = last.text.slice(0, -1);
      last.raw = last.raw.slice(0, -1);
      p.text = p.text.slice(0, -1);
    }
  }
}
