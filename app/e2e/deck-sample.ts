// スライドの見本（規約の `<section class="slide">`・1920×1080 の px）の、共通の枠。スライドの spec の見本は、この枠に、差分の CSS・スライドだけを足す。
// 枠の寸法（1920×1080・余白・縦の flex）は、スライドの規約そのもの：変えるときは、ここの 1 か所だけを直す。
// 複雑な実物に近い資料（`slide-export-samples.ts` の `RICH_DECK`・`slide-still-samples.ts` の `STILL_DECK`）は、別物なので、この枠を使わない。

const BASE_CSS = `  * { box-sizing: border-box; }
  body { margin: 0; background: var(--color-bg); color: var(--color-ink); font: 44px/1.6 var(--font-sans); }
`;
const SLIDE_BOX =
  'width: 1920px; height: 1080px; padding: 96px 120px; display: flex; flex-direction: column; justify-content: center; gap: 28px;';

export interface DeckHead {
  title: string;
  /** `section.slide` の規則に足す宣言（例：`background: …;`）。1 行 */
  slideCss?: string;
  /** そのほかの規則。各行は 2 字下げで、行末は改行 */
  css?: string;
}

/** 文書全体。`slides`：`<section class="slide">…` を並べた文字列（各スライドの行末は改行）。`after`：`</main>` の後ろ（資料自身のスクリプトなど） */
export function deckDoc({
  title,
  slideCss = '',
  css = '',
  slides,
  after,
}: DeckHead & { slides: string; after?: string }): string {
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<title>${title}</title>
<style>
${BASE_CSS}  section.slide { ${SLIDE_BOX}${slideCss ? ` ${slideCss}` : ''} }
${css}</style>
</head>
<body>
<main>
${slides}</main>
${after === undefined ? '' : `${after}\n`}</body>
</html>
`;
}

/** 同じ見出し（`head`）で、スライドの並びを自由に作る道具（版 2 の作り方など）：`deckMaker(head)(slideA, slideB, …)` */
export const deckMaker =
  (head: DeckHead) =>
  (...slides: string[]): string =>
    deckDoc({ ...head, slides: slides.join('') });
