// スライド表示の動き（F73・SL4）の e2e 用の、作り物の資料：段階・入場・流れ・`data-no-anim` のある 4 枚。**1920×1080 の px で書く**（新しい指示と同じ作り方）。内容は、作り物。
// 1＝段階（1 段目・2 段目〔`zoom`・`count-up`〕・3 段目〔`blur-in`・`stagger`・`draw`〕）と `flow`／2＝段階なし／3＝スライド全体が `data-no-anim`／4＝`fade-right`・`fade-left`。

export const FX_DECK = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<title>動きの試験</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--color-bg); color: var(--color-ink); font: 44px/1.6 var(--font-sans); }
  section.slide { width: 1920px; height: 1080px; padding: 72px 120px; display: flex; flex-direction: column; gap: 14px; background: var(--color-bg); }
  h1 { font-size: 96px; line-height: 1.2; margin: 0; }
  p { margin: 0; color: var(--color-ink-2); }
  ul { margin: 0; padding-left: 1.2em; }
  #flow { width: 110px; text-align: center; color: var(--color-accent); }
  #num { display: inline-block; min-width: 3ch; text-align: right; }
  aside.notes { font-size: 28px; }
</style>
</head>
<body>
<main>
  <section class="slide" id="s1" data-title="段階と入場">
    <h1 id="h1">段階と入場</h1>
    <p id="a1" data-step="1">一つ目の文です。</p>
    <p id="a2" data-step="2" data-anim="zoom">二つ目の文です。</p>
    <p>件数：<b id="num" data-step="2" data-anim="count-up" data-to="128">128</b> 件</p>
    <p id="a3" data-step="3" data-anim="blur-in">三つ目の文です。</p>
    <ul id="stag" data-step="3" data-anim="stagger"><li>あ</li><li>い</li><li>う</li></ul>
    <svg id="svg" width="300" height="40" viewBox="0 0 300 40"><path id="draw" d="M0 20 L300 20" pathLength="1" stroke="currentColor" stroke-width="4" fill="none" data-step="3" data-anim="draw"/></svg>
    <div id="flow" data-anim="flow">→</div>
    <aside class="notes">段階を順に出します。</aside>
  </section>
  <section class="slide" id="s2" data-title="二枚目">
    <h1>二枚目</h1>
    <p id="b1">段階のない文です。</p>
  </section>
  <section class="slide" id="s3" data-title="自前の動き" data-no-anim>
    <h1>自前の動き</h1>
    <p id="c1" data-step="1">自前 1</p>
    <p id="c2" data-step="2">自前 2</p>
  </section>
  <section class="slide" id="s4" data-title="左右から">
    <h1>左右から</h1>
    <p id="d1" data-step="1" data-anim="fade-right">右へ</p>
    <p id="d2" data-step="2" data-anim="fade-left">左へ</p>
  </section>
</main>
</body>
</html>
`;
