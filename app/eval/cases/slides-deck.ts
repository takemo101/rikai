// スライドのケース（`slides-*`）が使う、作り物のスライドのページの組み立て。規約（`references/slides.md`）どおりの、小さなデッキ：
// 全部のスライドに `data-slide-id`・`data-title`・1920×1080 の px・見出し 96px・本文 44px 以上・`aside.notes`（文字だけ）。
export const STYLE = `  * { box-sizing: border-box; }
  body { margin: 0; background: var(--color-bg); color: var(--color-ink); font: 48px/1.6 var(--font-sans); }
  .slide { width: 1920px; min-height: 1080px; padding: 100px 140px; display: flex; flex-direction: column; justify-content: center; gap: 44px; border-bottom: 2px solid var(--color-line); }
  .slide h1 { font-size: 120px; line-height: 1.2; margin: 0; word-break: auto-phrase; text-wrap: balance; }
  .slide h2 { font-size: 96px; line-height: 1.2; margin: 0; word-break: auto-phrase; text-wrap: balance; }
  .slide p, .slide li { margin: 0; color: var(--color-ink-2); }
  .steps { margin: 0; padding-left: 1.4em; display: grid; gap: 24px; }
  .big { font-size: 240px; font-weight: 700; line-height: 1; color: var(--color-accent-ink); }
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; font-size: 48px; }
  th, td { text-align: left; padding: 16px 24px; border-bottom: 2px solid var(--color-line); }
  aside.notes { margin-top: auto; padding-top: 28px; border-top: 2px dashed var(--color-line); font-size: 36px; line-height: 1.6; color: var(--color-muted); }`;

/** 1 枚：`body` は、見出し・本文（HTML）。`notes` は、解説（文字だけ） */
export const slide = (id: string, title: string, body: string, notes?: string): string =>
  `  <section class="slide" data-slide-id="${id}" data-title="${title}">\n${body}${notes ? `\n    <aside class="notes">${notes}</aside>` : ''}\n  </section>`;

/** 完全な HTML のページ（スライド `slides` を並べる） */
export const deck = (title: string, slides: string[], extraStyle = ''): string => `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${title}</title>
<style>
${STYLE}${extraStyle}
</style>
</head>
<body>
<main>
${slides.join('\n\n')}
</main>
</body>
</html>
`;

/** 文字列の置き換え：置き換える先がないなら、ケースが壊れている（悪い見本が、狙った所を壊していない） */
export function swap(html: string, from: string | RegExp, to: string): string {
  const out = html.replace(from, to);
  if (out === html) throw new Error(`悪い見本の作り方が、元の HTML に当たらない: ${String(from)}`);
  return out;
}
