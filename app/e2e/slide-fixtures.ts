// 複数のスライドの spec（`slide-overview`・`slide-pptx`）が共有する、作り物の資料（F73・SL5）：縮小図・概観・PowerPoint で保存。**1920×1080 の px で書く**。
// 縮小図の画素を確かめられるよう、スライドごとに、**決まった背景色**（全面）を持つ：1＝黄 #ffcc00・2＝緑 #00aa66・3＝青 #3366ff・4＝要素が 1600 個（撮らない：カードのまま）・5＝要素が 1200 個（撮れる）・6＝配色に従う（ライト／ダークで色が変わる）。
// すべて、決まった文字（`data-title`）を持つ。どのスライドも、静止した 1 枚（最初から、全部の部品が見える）。
import { deckMaker } from './deck-sample';

const HEAD = {
  title: '縮小図の見本',
  css: `  h1 { font-size: 96px; line-height: 1.2; margin: 0; }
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
`,
};

const cells = (n: number): string => `<div class="grid">${'<i></i>'.repeat(n)}</div>`;

export const SLIDE_1 = `  <section class="slide" id="c1" data-slide-id="t1" data-title="黄色の 1 枚目"><h1>黄色の 1 枚目</h1><p>文字は、黒。</p><p>後ろの文（見えている）</p><p id="late" style="color:#d00000;font-weight:700">赤い文字（縮小図にも、見える）</p></section>\n`;
export const SLIDE_2 = `  <section class="slide" id="c2" data-slide-id="t2" data-title="緑の 2 枚目"><h2>緑の 2 枚目</h2><p>文字は、白。</p></section>\n`;
export const SLIDE_3 = `  <section class="slide" id="c3" data-slide-id="t3" data-title="青の 3 枚目"><h2>青の 3 枚目</h2><p id="st1">一つ目</p><p id="st2">二つ目</p><p id="st3">三つ目</p></section>\n`;
/** 要素が 1600 個：上限（1500）を超える：撮らない（カードのまま） */
export const SLIDE_HEAVY = `  <section class="slide" id="c4" data-slide-id="t4" data-title="要素が多い 4 枚目（撮らない）"><h2>要素が多い</h2>${cells(1600)}</section>\n`;
/** 要素が 1200 個：撮れる（時間は、実測） */
export const SLIDE_MID = `  <section class="slide" id="c5" data-slide-id="t5" data-title="要素がやや多い 5 枚目"><h2>要素がやや多い</h2>${cells(1200)}</section>\n`;
export const SLIDE_THEME = `  <section class="slide" id="c6" data-slide-id="t6" data-title="配色に従う 6 枚目"><h2>配色に従う</h2><p>ライトとダークで、色が変わる。</p></section>\n`;

export const deckOf = deckMaker(HEAD);
export const THUMB_DECK = deckOf(SLIDE_1, SLIDE_2, SLIDE_3, SLIDE_HEAVY, SLIDE_MID, SLIDE_THEME);

/** 撮るのに時間がかかる 8 枚（要素が 1400 個ずつ：1 枚 0.2 秒前後）。背景色が、スライドごとに決まっている：撮った画像の色で、どのスライドの絵かが分かる */
export const SLOW_COLORS = [
  '#ffcc00',
  '#00aa66',
  '#3366ff',
  '#aa33cc',
  '#cc3333',
  '#33aacc',
  '#888800',
  '#ff6600',
] as const;
export const SLOW_DECK = deckOf(
  ...SLOW_COLORS.map(
    (c, i) =>
      `  <section class="slide" id="w${i + 1}" data-slide-id="w${i + 1}" data-title="重い ${i + 1} 枚目" style="background:${c}"><h2>重い ${i + 1} 枚目</h2><div class="grid">${'<i></i>'.repeat(1400)}</div></section>\n`,
  ),
);
export const SLOW_N = SLOW_COLORS.length;
