// スライドの縮小図・概観・比較・書き出し（F73・SL5）の e2e 用の、作り物の資料。**1920×1080 の px で書く**。
// 縮小図の画素を確かめられるよう、スライドごとに、**決まった背景色**（全面）を持つ：1＝黄 #ffcc00・2＝緑 #00aa66・3＝青 #3366ff・4＝要素が 1600 個（撮らない：カードのまま）・5＝要素が 1200 個（撮れる）・6＝配色に従う（ライト／ダークで色が変わる）。
// すべて、決まった文字（`data-title`）を持つ。**段階表示**（`data-step`）は 3 枚目に持つ。

const HEAD = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<title>縮小図の見本</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--color-bg); color: var(--color-ink); font: 44px/1.6 var(--font-sans); }
  section.slide { width: 1920px; height: 1080px; padding: 96px 120px; display: flex; flex-direction: column; justify-content: center; gap: 28px; }
  h1 { font-size: 96px; line-height: 1.2; margin: 0; }
  h2 { font-size: 72px; line-height: 1.2; margin: 0; }
  p { margin: 0; }
  #c1 { background: #ffcc00; color: #111111; }
  #c2 { background: #00aa66; color: #ffffff; }
  #c3 { background: #3366ff; color: #ffffff; }
  #c4 { background: #aa33cc; color: #ffffff; }
  #c5 { background: #222222; color: #ffffff; }
  #c6 { background: var(--color-bg); color: var(--color-ink); }
  .grid { display: flex; flex-wrap: wrap; gap: 4px; }
  .grid i { display: block; width: 40px; height: 20px; background: #ffffff55; }
  aside.notes { font-size: 28px; }
</style>
</head>
<body>
<main>
`;
const TAIL = `</main>
</body>
</html>
`;

const cells = (n: number): string => `<div class="grid">${'<i></i>'.repeat(n)}</div>`;

export const SLIDE_1 = `  <section class="slide" id="c1" data-slide-id="t1" data-title="黄色の 1 枚目"><h1>黄色の 1 枚目</h1><p>文字は、黒。</p><p data-step="1">段階 1（出ている）</p><p data-step="2" id="late" style="color:#d00000;font-weight:700">段階 2（まだ出ていない：縮小図には、見える）</p></section>\n`;
export const SLIDE_2 = `  <section class="slide" id="c2" data-slide-id="t2" data-title="緑の 2 枚目"><h2>緑の 2 枚目</h2><p>文字は、白。</p></section>\n`;
export const SLIDE_3 = `  <section class="slide" id="c3" data-slide-id="t3" data-title="青の 3 枚目（段階）"><h2>青の 3 枚目</h2><p data-step="1" id="st1">段階 1</p><p data-step="2" id="st2">段階 2</p><p data-step="3" id="st3">段階 3</p></section>\n`;
/** 要素が 1600 個：上限（1500）を超える：撮らない（カードのまま） */
export const SLIDE_HEAVY = `  <section class="slide" id="c4" data-slide-id="t4" data-title="要素が多い 4 枚目（撮らない）"><h2>要素が多い</h2>${cells(1600)}</section>\n`;
/** 要素が 1200 個：撮れる（時間は、実測） */
export const SLIDE_MID = `  <section class="slide" id="c5" data-slide-id="t5" data-title="要素がやや多い 5 枚目"><h2>要素がやや多い</h2>${cells(1200)}</section>\n`;
export const SLIDE_THEME = `  <section class="slide" id="c6" data-slide-id="t6" data-title="配色に従う 6 枚目"><h2>配色に従う</h2><p>ライトとダークで、色が変わる。</p></section>\n`;

export const THUMB_DECK = HEAD + SLIDE_1 + SLIDE_2 + SLIDE_3 + SLIDE_HEAVY + SLIDE_MID + SLIDE_THEME + TAIL;
export const deckOf = (...slides: string[]): string => HEAD + slides.join('') + TAIL;
