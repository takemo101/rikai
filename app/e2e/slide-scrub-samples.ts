// 進み具合の線（シークバー）の e2e 用の、作り物の資料（F73）：**1920×1080 の px で書く**。スライドごとに、決まった背景色（縮小図の画素を確かめられる）・題（`data-title`）。
// 3 枚目＝段階 3・7 枚目＝段階 2（先頭から入る：最初の段階が出た状態）。`SCRUB_COLORS[i]`＝`i + 1` 枚目の背景色（#rrggbb）。

export const SCRUB_COLORS = [
  '#e6194b',
  '#3cb44b',
  '#4363d8',
  '#f58231',
  '#911eb4',
  '#42d4f4',
  '#f032e6',
  '#bfef45',
  '#469990',
  '#9a6324',
  '#800000',
  '#000075',
];

const HEAD = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<title>シークバーの見本</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--color-bg); color: var(--color-ink); font: 44px/1.6 var(--font-sans); }
  section.slide { width: 1920px; height: 1080px; padding: 96px 120px; display: flex; flex-direction: column; justify-content: center; gap: 28px; color: #ffffff; }
  section.slide.light { color: #111111; }
  h1 { font-size: 96px; line-height: 1.2; margin: 0; }
  p { margin: 0; }
</style>
</head>
<body>
<main>
`;
const TAIL = `</main>
</body>
</html>
`;

/** 解説（`aside.notes`）：2 枚目＝短い・5 枚目＝長い（本文の領域の 40% を超える）。`scrubDeck(n, true)` のときだけ付く */
export const SHORT_NOTE = 'この枚の補足です。短い一文だけです。';
export const LONG_NOTE = Array.from(
  { length: 40 },
  (_, i) => `${i + 1} 番目の補足です。長い解説は、シートの中でスクロールして読みます。`,
).join('');

/** n 枚（最大 12）のスライド。3 枚目は段階 3・7 枚目は段階 2。`notes`：2 枚目に短い解説・5 枚目に長い解説 */
export function scrubDeck(n = 12, notes = false): string {
  let body = '';
  for (let i = 1; i <= n; i++) {
    const color = SCRUB_COLORS[i - 1] ?? '#444444';
    const steps =
      i === 3
        ? '<p data-step="1">段階 1</p><p data-step="2">段階 2</p><p data-step="3">段階 3</p>'
        : i === 7
          ? '<p data-step="1">段階 1</p><p data-step="2">段階 2</p>'
          : '<p>本文</p>';
    const note =
      notes && i === 2
        ? `<aside class="notes">${SHORT_NOTE}</aside>`
        : notes && i === 5
          ? `<aside class="notes">${LONG_NOTE}</aside>`
          : '';
    body += `  <section class="slide${i === 8 ? ' light' : ''}" id="c${i}" data-slide-id="k${i}" data-title="第 ${i} 枚：${SCRUB_TITLES[(i - 1) % SCRUB_TITLES.length]}" style="background:${color}"><h1>第 ${i} 枚</h1>${steps}${note}</section>\n`;
  }
  return HEAD + body + TAIL;
}

export const SCRUB_TITLES = [
  'はじめに',
  '背景',
  '段階のあるスライド',
  '課題',
  '方針',
  '比べる',
  '段階の少ないスライド',
  '決まりごと',
  '実装',
  '確かめる',
  'まとめ',
  'おわりに',
];
