// **見えない・紛らわしい文字は、見える形にする**（`reveal`）：枠が、Unicode のタグ文字（U+E0000〜E007F。画面に何も描かれない）・異体字セレクタ（U+E0100〜E01EF など）・ゼロ幅・方向の制御（RLO）・
// 私用・未割り当て・対でないサロゲート・制御文字・「無視してよい」文字（Default_Ignorable）・空白に見える字（点字の空白・ハングルの空白）・結合記号の重ね書きで、
// 利用者に見えない文を、コメントの下書きに入れて、AI に読ませないように。取り除かず、`\uXXXX`（BMP の外は `\u{XXXXX}`）にして、利用者が気づけるようにする。
// 検査の段階（`parsePick`・`parseState`）で、**枠から来た文字列（selector・text・styles の値・state の文字列とキー）に、一度だけ**かける。保存・送信の形の検査（`parseFrameMeta`）も、同じ関数を通す
// （すでに見える形のものは、そのまま：何度かけても同じ。サーバーは、画面を信用せず、もう一度かける）。長さの上限は、置き換えの前の長さで測る（`shownLength`）。
// 検査（`htmlapp-bridge.ts`・`htmlpage-bridge.ts`）・コメントの位置の検査（`server/anchor.ts` の `normAnchor`）・比較画面・ページの要素の選択が、同じ関数を使う（DOM に触れない純粋な関数だけ）。
import { flat } from './frame-check';

/** `pick` の `selector`・`text` の長さの上限。橋のスクリプト（`server/appframe-bridge.ts`）が、送る前に、この値で切る（送り側と受け側が、同じ値を使う） */
export const SELECTOR_MAX = 200;

// 見えない・紛らわしい文字：制御（Cc）・書式（Cf：ゼロ幅・方向の制御・タグ文字・BOM）・私用（Co）・未割り当て（Cn）・対でないサロゲート（Cs）・行／段落の区切り（U+2028/2029）・
// Default_Ignorable_Code_Point（異体字セレクタ U+FE00〜FE0F・U+E0100〜E01EF・結合書記素結合子 U+034F・ハングルの空白に見える字・モンゴル文字の異体字セレクタ・クメール文字の固有の母音など）・
// 点字の空白（U+2800）。結合記号（\p{M}）の、3 個以上の連続も（重ね書きで、字を潰す）。日本語の濁点・タイ語・ヒンディー語などの、正当な 1〜2 個は、そのまま。
// 絵文字（\p{Extended_Pictographic}）のすぐ後ろの、1 個の U+FE0E・U+FE0F（表示形式の指定。❤️ など、ふつうの絵文字に付く）だけは、そのまま（その他の位置・2 個目以降は、見える形にする）。
// 通常の改行・タブ・復帰は、そのまま（text では、このあと、空白に整える）
const HIDDEN =
  /\p{M}{3,}|(?!(?<=\p{Extended_Pictographic})[\uFE0E\uFE0F])[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Cs}\p{Default_Ignorable_Code_Point}\u2800\u2028\u2029]/gu;
const ORDINARY_WS = new Set(['\t', '\n', '\r']);
/** `reveal` が作った見える形（`\uXXXX`・`\u{XXXXX}`）。`shownLength`（と、コードポイントで数える `flow.ts`）が、これを 1 字と数える */
export const SHOWN_ESCAPE = /\\u(?:\{[0-9A-F]{5,6}\}|[0-9A-F]{4})/g;
const escapeChar = (ch: string): string => {
  const cp = ch.codePointAt(0) as number;
  const hex = cp.toString(16).toUpperCase();
  return cp > 0xffff ? `\\u{${hex}}` : `\\u${hex.padStart(4, '0')}`;
};

// 正当な絵文字の、2 つの並びだけは、見える化しない（見える化すると、絵文字が割れる）：
//  ① キーキャップ（`1️⃣`）：[0-9#*]・U+FE0F（なくてもよい）・U+20E3。
//  ② ZWJ（U+200D）で連結した絵文字（`👨‍👩‍👧`・`🏳️‍🌈`）：絵文字（肌色修飾子・U+FE0F を挟んでよい）の**間の 1 個**の ZWJ だけ。連結は、絵文字 20 個まで（それより先の ZWJ は、見える形にする）。
// 連続する ZWJ・絵文字の間に、ほかの見えない文字が挟まる・文字の間の ZWJ・絵文字と文字の間の ZWJ は、この並びに合わず、見える形になる（見えない文字で、指示を隠す余地を、小さく）
const EMOJI_UNIT = '\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})?';
const SAFE_EMOJI = new RegExp(`[0-9#*]\\uFE0F?\\u20E3|${EMOJI_UNIT}(?:\\u200D${EMOJI_UNIT}){1,19}`, 'gu');

/** `reveal` が置き換える 1 か所：元の文字列の [start, end)（UTF-16 の位置）を、`shown`（見える形）にする */
export interface RevealEdit {
  start: number;
  end: number;
  shown: string;
}

/**
 * `reveal` が置き換える所の一覧（位置の小さい順・重ならない・置き換えのない所は含まない。ふつうの文書では空）。**`reveal` の規則は、ここだけ**（`reveal` は、この一覧を適用するだけ）：
 * 完全な HTML のページ（`shared/htmlpage-bridge.ts` の `revealWithMap`）は、この一覧から、元の位置 ⇄ 見える形の位置の対応表を作る。
 */
export function revealEdits(s: string): RevealEdit[] {
  const edits: RevealEdit[] = [];
  // 絵文字の並びの外（それぞれを独立に見る：先読み・後読みは、その範囲の中だけ）
  const plain = (a: number, b: number): void => {
    for (const m of s.slice(a, b).matchAll(HIDDEN)) {
      let shown = '';
      for (const ch of m[0]) shown += ORDINARY_WS.has(ch) ? ch : escapeChar(ch);
      if (shown !== m[0]) edits.push({ start: a + m.index, end: a + m.index + m[0].length, shown });
    }
  };
  let from = 0;
  for (const m of s.matchAll(SAFE_EMOJI)) {
    plain(from, m.index);
    from = m.index + m[0].length;
  }
  plain(from, s.length);
  return edits;
}

export const reveal = (s: string): string => {
  const edits = revealEdits(s);
  if (!edits.length) return s;
  let out = '';
  let from = 0;
  for (const e of edits) {
    out += s.slice(from, e.start) + e.shown;
    from = e.end;
  }
  return out + s.slice(from);
};

/**
 * 文字列の長さの数え方（保存した形）。`reveal` が作った `\uXXXX`・`\u{XXXXX}` を 1 文字と数える
 * （見える形にしたあとでも、元の上限〔selector 200・text 80・state の文字列 1000 など〕で測る。全体の 8KB・16KB の上限が、実際の大きさを抑える）
 */
export const shownLength = (s: string): number => s.replace(SHOWN_ESCAPE, '.').length;

/**
 * コメントの位置の `sel`（枠の中の要素の selector。`Anchor.sel`）の整形：文字列で、見える形（`reveal`）にして、空白を 1 つに整え、`SELECTOR_MAX` 字（`\uXXXX` は 1 字と数える）までのものだけを残す。
 * それ以外（文字列でない・空・長すぎる）は、空（持たない）。切らない：途中で切った selector は、別の要素を指す／何も指さない。画面とサーバー（`normAnchor`）が、同じ関数を使う（何度かけても同じ）
 */
export function normSel(v: unknown): string {
  if (typeof v !== 'string' || v.length > SELECTOR_MAX * 10) return '';
  const sel = flat(reveal(v));
  return shownLength(sel) <= SELECTOR_MAX ? sel : '';
}
