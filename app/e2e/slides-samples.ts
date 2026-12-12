// スライド表示（F73）の e2e 用の、作り物の資料：規約（`<section class="slide">`）の 10 枚。**1920×1080 の px で書く**（新しい指示と同じ作り方）。AI が書くのと同じ作り方（`var(--color-*)`）。内容は、作り物。
// 10 枚の仕掛け：1＝`data-title`・`id`・解説／2＝`data-title` なし（最初の見出しが題）／3＝見出しなし（題は「スライド 3」）／4＝`height: 100vh` の箱（枠の高さ 1080 に解決する）／
// 5＝入れ子の `section.slide`（外側だけ数える）／6＝`hidden` の語（索引に入る）／7＝解説に `<b>` を含む（文字として出る）／8・9＝`data-slide-id` が重なる（後ろに `-2`）／10＝解説なし。
// `template` の中の `section.slide` は、数えない。

export const DECK_TITLES = [
  '認証の全体像',
  '', // 2：最初の見出し
  '', // 3：見出しなし → 「スライド 3」
  '縦いっぱいの箱',
  '入れ子のスライド',
  '隠れた語を含む',
  '解説に記号がある',
  '同じ ID（その 1）',
  '同じ ID（その 2）',
  '最後のスライド',
];

export const DECK_NOTES: Record<number, string> = {
  1: 'トークンの検証は、ハンドラーの手前で行います。',
  7: '<b>強い</b>言葉は、文字のまま出ます。', // 資料には `&lt;b&gt;` と書く（要素ではなく、文字）
  8: '2 枚目の ID は、重なったので、後ろに -2 が付きます。',
};

export const DECK = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<title>注文 API の認証（スライド）</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--color-bg); color: var(--color-ink); font: 44px/1.6 var(--font-sans); }
  section.slide { width: 1920px; height: 1080px; padding: 96px 120px; display: flex; flex-direction: column; justify-content: center; gap: 28px; background: var(--color-bg); border-bottom: 4px solid var(--color-line); }
  section.slide:nth-of-type(even) { background: var(--color-surface); }
  h1 { font-size: 96px; line-height: 1.2; margin: 0; }
  h2 { font-size: 72px; line-height: 1.2; margin: 0; }
  p, li { margin: 0; color: var(--color-ink-2); }
  ul { margin: 0; padding-left: 1.2em; }
  .tall { flex: none; height: 100vh; border: 6px dashed var(--color-accent); display: flex; align-items: center; justify-content: center; }
  .inner { padding: 24px; border: 3px solid var(--color-line); border-radius: 12px; }
  aside.notes { font-size: 28px; }
</style>
</head>
<body>
<main>
  <section class="slide" id="s1" data-title="認証の全体像">
    <h1 id="h1">認証の全体像</h1>
    <p id="p1">不正なトークンは、ミドルウェアで止まる。</p>
    <aside class="notes">トークンの検証は、ハンドラーの手前で行います。</aside>
  </section>
  <section class="slide" id="s2">
    <h2 id="h2">トークンを検証する</h2>
    <ul><li id="li2a">署名を確かめる</li><li>有効期限を確かめる</li></ul>
  </section>
  <section class="slide" id="s3">
    <p id="p3">見出しのないスライドです。</p>
  </section>
  <section class="slide" id="s4" data-title="縦いっぱいの箱">
    <div class="tall" id="tall"><p id="p4">この箱は、height: 100vh です。</p></div>
  </section>
  <section class="slide" id="s5" data-title="入れ子のスライド">
    <h2 id="h5">外側のスライド</h2>
    <section class="slide inner" id="s5-in"><p id="p5">入れ子の内側（数えない）。</p></section>
  </section>
  <section class="slide" id="s6" data-title="隠れた語を含む">
    <h2 id="h6">ふつうに見える文</h2>
    <p id="p6" hidden>ひみつの語尾ホゲホゲ</p>
  </section>
  <section class="slide" id="s7" data-title="解説に記号がある">
    <h2 id="h7">解説は、文字だけ</h2>
    <aside class="notes">&lt;b&gt;強い&lt;/b&gt;言葉は、文字のまま出ます。</aside>
  </section>
  <section class="slide" data-slide-id="dup" data-title="同じ ID（その 1）">
    <h2 id="h8">ID が重なる 1</h2>
  </section>
  <section class="slide" data-slide-id="dup" data-title="同じ ID（その 2）">
    <h2 id="h9">ID が重なる 2</h2>
    <aside class="notes">2 枚目の ID は、重なったので、後ろに -2 が付きます。</aside>
  </section>
  <section class="slide" id="s10" data-title="最後のスライド">
    <h2 id="h10">おわり</h2>
    <p id="p10">質問は、コメントで。</p>
  </section>
  <template><section class="slide" id="tpl"><h2>テンプレートの中（数えない）</h2></section></template>
</main>
</body>
</html>
`;
