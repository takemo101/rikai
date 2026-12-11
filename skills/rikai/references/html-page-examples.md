# html-page の例：スライド・比較表・タブ

`references/html-page.md` の書き方に沿った、**実際に `rikai new … --html` で作り、Chrome で開いて確かめた** HTML（幅 375・768・1280 で横にはみ出さない・外への読み込みなし・文字が、すべて選べる文字。**スライドの例は、スライド表示（1920×1080 の舞台）で確かめた**）。内容は作り物。名前・値は、実際には、読んで確かめたものを使う。

## スライド（`section.slide`・`data-slide-id`・`data-step`・`aside.notes`・1920×1080 の px）

スライドの規約は `references/slides.md`（8 枚の、全体の例は `references/slides-examples.md`）。最小の 3 枚：全部に `data-slide-id`（版を直しても変えない）と `data-title`・見出しは主張の文（96px）・本文 44px 以上・**1 枚 1 つの要点**・段階表示は `data-step`（1 段階目は、すぐ出る：動きは 2 から）・解説は `aside.notes`（文字だけ）。大きさは、`vw`・`aspect-ratio` ではなく、**px**（`100vh` も使わない）。

````html
<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>キャッシュの無効化：3 枚で</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--color-bg); color: var(--color-ink); font: 48px/1.6 var(--font-sans); }
  .slide { width: 1920px; min-height: 1080px; padding: 100px 140px; display: flex; flex-direction: column; justify-content: center; gap: 44px; border-bottom: 2px solid var(--color-line); }
  .slide h1 { font-size: 120px; line-height: 1.2; margin: 0; word-break: auto-phrase; text-wrap: balance; }
  .slide h2 { font-size: 96px; line-height: 1.2; margin: 0; word-break: auto-phrase; text-wrap: balance; }
  .slide p, .slide li { margin: 0; color: var(--color-ink-2); }
  .tag { align-self: flex-start; font-size: 44px; font-weight: 700; color: var(--color-accent-ink); }
  .steps { margin: 0; padding-left: 1.4em; display: grid; gap: 24px; }
  .slide .big { align-self: flex-start; font-size: 200px; font-weight: 700; line-height: 1; color: var(--color-accent-ink); }
  aside.notes { margin-top: auto; padding-top: 28px; border-top: 2px dashed var(--color-line); font-size: 36px; line-height: 1.6; color: var(--color-muted); }
</style>
</head>
<body>
<main>
  <section class="slide" data-slide-id="s-title" data-title="表紙">
    <span class="tag">キャッシュ</span>
    <h1>キャッシュは、書き換えたときに、消す</h1>
    <p>3 枚で、無効化の考え方を見る。</p>
    <aside class="notes">「無効化」は、古くなったキャッシュを、使わないようにすること。前提知識は、キャッシュが「同じ問い合わせの答えを、覚えておく仕組み」であることだけ。</aside>
  </section>

  <section class="slide" data-slide-id="s-steps" data-title="消し忘れを防ぐ手順">
    <h2>消し忘れは、3 つの手順で防ぐ</h2>
    <ol class="steps">
      <li data-step="1">データを書き換える</li>
      <li data-step="2">同じキーのキャッシュを消す</li>
      <li data-step="3">次の読み取りで、新しい値を入れ直す</li>
    </ol>
    <aside class="notes">「キー」は、キャッシュの中で、値を探す名前のこと。2 番目を忘れると、書き換えたあとも、古い値が返り続ける。</aside>
  </section>

  <section class="slide" data-slide-id="s-ttl" data-title="消し忘れの保険">
    <h2>有効期限が、消し忘れの保険になる</h2>
    <p class="big" data-step="2" data-anim="zoom">最大 60 秒</p>
    <p>期限を付けておけば、消し忘れても、古い値は、その時間で消える。</p>
    <aside class="notes">60 秒は、この例の値。短いほど、古い値が残る時間は短いが、キャッシュが効く時間も短くなる。</aside>
  </section>
</main>
</body>
</html>
````

## 比較表（`table`・行ごとの `id`・ダーク対応）

橋の色変数を使う例（`<meta name="color-scheme">`・`var(--color-*)`）。表は `overflow-x: auto` の `div` で包み、幅 375px でも、ページが横に崩れない（表だけが横にスクロールする）。おすすめの行は、`class="pick"` と `id`。

````html
<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>3 つの保存方式の比較</title>
<style>
  body { max-width: 960px; margin: 0 auto; padding: 24px 16px 48px; background: var(--color-bg); color: var(--color-ink); font: 16px/1.7 var(--font-sans); }
  h1 { font-size: 1.8rem; margin: 0 0 8px; }
  h2 { font-size: 1.25rem; margin: 32px 0 8px; }
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; min-width: 520px; }
  caption { text-align: left; color: var(--color-muted); font-size: .9rem; padding-bottom: 6px; }
  th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--color-line); vertical-align: top; }
  thead th { background: var(--color-surface); }
  tbody th { font-weight: 600; white-space: nowrap; }
  tr.pick td, tr.pick th { background: color-mix(in srgb, var(--color-accent) 14%, transparent); }
  .ok { color: var(--color-ok); font-weight: 600; }
  .ng { color: var(--color-err); font-weight: 600; }
</style>
</head>
<body>
<main>
  <h1 id="top">3 つの保存方式の比較</h1>
  <p>書き込みの速さ・検索のしやすさ・運用の手間で、3 つを並べる。</p>

  <section id="table">
    <h2>比較表</h2>
    <div class="scroll">
      <table id="compare-table">
        <caption>○ は向いている、× は向いていない</caption>
        <thead>
          <tr><th scope="col">方式</th><th scope="col">書き込み</th><th scope="col">検索</th><th scope="col">運用の手間</th></tr>
        </thead>
        <tbody>
          <tr id="row-file"><th scope="row">ファイル</th><td class="ok">○ 速い</td><td class="ng">× 全部読む</td><td class="ok">○ 少ない</td></tr>
          <tr id="row-sqlite" class="pick"><th scope="row">SQLite</th><td class="ok">○ 速い</td><td class="ok">○ 索引で速い</td><td class="ok">○ 少ない</td></tr>
          <tr id="row-server"><th scope="row">データベースサーバー</th><td class="ok">○ 速い</td><td class="ok">○ 索引で速い</td><td class="ng">× 多い</td></tr>
        </tbody>
      </table>
    </div>
  </section>

  <section id="verdict">
    <h2>結論</h2>
    <p>1 台で動かす小さなアプリは、SQLite が、検索も運用も無理がない。</p>
  </section>
</main>
</body>
</html>
````

## タブ（`<script>` は、見た目の切り替えだけ）

切り替えるのは `hidden` だけ。**文字は、HTML に、全部書いてある**（隠れたパネルの文字も、ページの文字として数えられ、切り替えても、コメントの位置はずれない）。

````html
<div role="tablist">
  <button role="tab" id="tab-a" aria-controls="panel-a" aria-selected="true">方式 A</button>
  <button role="tab" id="tab-b" aria-controls="panel-b" aria-selected="false">方式 B</button>
</div>
<div role="tabpanel" id="panel-a" aria-labelledby="tab-a"><p>方式 A は、書き込みが速い。</p></div>
<div role="tabpanel" id="panel-b" aria-labelledby="tab-b" hidden><p>方式 B は、読み取りが速い。</p></div>
<script>
  document.querySelectorAll('[role="tab"]').forEach(function (tab) {
    tab.addEventListener('click', function () {
      document.querySelectorAll('[role="tab"]').forEach(function (t) {
        var on = t === tab;
        t.setAttribute('aria-selected', String(on));
        document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
      });
    });
  });
</script>
````
