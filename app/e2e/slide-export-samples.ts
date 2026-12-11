// スライドのある書き出し（`slide-export.spec.ts`）の e2e 用の、作り物の資料：**複雑なデッキ**（18 枚）。実際の 18 枚のデッキ（解説が、次のスライドの見出しに重なった）と同じ作りで書く：
//   - `.slide` は **幅 1920・高さ 1080（`min-height` と `height` の両方）の固定**・縦の flex・**解説（`aside.notes`）は、スライドの中の、いちばん下（`margin-top: auto`）**。
//   - 中身が高い図（760px）のスライドは、解説を入れると、1080 に収まらない（はみ出す）。解説のないスライドが 2 枚ある。段階表示（`data-step`）のスライドが 2 枚ある。
//   - 資料自身が、窓が 1920 より狭いとき `.slide { zoom: calc(100vw / 1920px) }` を持つ（実際のデッキも持つ：書き出しの 1 枚表示が、二重に縮んでいないことを確かめる）。
// 解説は、HTML のまま（`<p>`・`<strong>`・`<code>`：Markdown は、書き出しの時点で、すでに HTML になっている）。長さは、スライドごとに違う。

export const RICH_N = 18;
/** 解説のないスライド（1 始まり） */
export const RICH_NO_NOTES = [5, 11] as const;
/** 図が高く、解説を入れると、1080 に収まらないスライド（1 始まり） */
export const RICH_TALL = [3, 4, 7, 10, 13, 14, 15] as const;

const noteText = (i: number): string =>
  `${i} 枚目の解説。この文は、スライドの絵を見ても分からない前提を補う（AI の補足）。` +
  '縦軸は「切り出すと、課題がどれだけ減るか」、横軸は「他の機能とのデータの絡みが、どれだけ強いか」。'.repeat(
    1 + (i % 3),
  );

export const richNote = (i: number): string =>
  `<p>${noteText(i)}</p><p>つまずきやすい所：<strong>順番</strong>と <code>API</code> の境。</p>`;

function slide(i: number): string {
  const tall = (RICH_TALL as readonly number[]).includes(i);
  const notes = (RICH_NO_NOTES as readonly number[]).includes(i)
    ? ''
    : `\n    <aside class="notes">${richNote(i)}</aside>`;
  const title = i === 1 ? ' data-title="ひとつめの題（data-title）"' : '';
  return `  <section class="slide${i % 4 === 1 ? ' mid' : ''}" id="r${i}" data-slide-id="r${i}"${title}>
    <span class="tag">第 ${i} 章</span>
    <h2 id="rh${i}">${i} 枚目の見出し：主張の文</h2>
    <p class="lead">${i} 枚目の本文。要点は、効果が大きい所を、戻せる形で、1 つずつ。</p>
    <figure class="fig" style="height:${tall ? 760 : 300}px">図 ${i}</figure>${notes}
  </section>`;
}

export const RICH_DECK = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<title>複雑なデッキ</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--color-bg); color: var(--color-ink); font: 48px/1.5 var(--font-sans); }
  .slide { width: 1920px; min-height: 1080px; height: 1080px; padding: 72px 120px 64px; display: flex; flex-direction: column; gap: 32px; background: var(--color-bg); border-bottom: 2px solid var(--color-line); }
  .slide.mid { justify-content: center; }
  .slide h2 { font-size: 96px; line-height: 1.2; margin: 0; }
  .slide p { margin: 0; color: var(--color-ink-2); }
  .tag { align-self: flex-start; font-size: 44px; font-weight: 700; color: var(--color-accent-ink); }
  .lead { font-size: 52px; }
  .fig { margin: 0; background: var(--color-surface); border: 2px solid var(--color-line); display: flex; align-items: center; justify-content: center; font-size: 64px; flex: none; }
  aside.notes { margin-top: auto; padding-top: 28px; border-top: 2px dashed var(--color-line); font-size: 36px; line-height: 1.6; color: var(--color-muted); }
  @media (max-width: 1919px) { .slide { zoom: calc(100vw / 1920px); } }
</style>
</head>
<body>
${Array.from({ length: RICH_N }, (_, k) => slide(k + 1)).join('\n')}
</body>
</html>
`;
