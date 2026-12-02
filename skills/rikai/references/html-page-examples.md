# html-page の例：スライド・比較表・タブ

`references/html-page.md` の書き方に沿った、**実際に `rikai new … --html` で作り、Chrome で開いて確かめた** HTML（幅 375・768・1280 で横にはみ出さない・外への読み込みなし・文字が、すべて選べる文字）。内容は作り物。名前・値は、実際には、読んで確かめたものを使う。

## スライド（`section` ごとに 1 枚・`aspect-ratio`）

自分で配色を決める例：背景色と文字色を、自分で指定している（橋の色変数は使わない：ダークでも同じ見た目）。`100vh` は使わず、`aspect-ratio: 16 / 9` と `clamp()`・`vw` で大きさを決める。

````html
<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>キャッシュの無効化：3 枚で</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 16px; background: #0f172a; font-family: -apple-system, BlinkMacSystemFont, "Hiragino Sans", "Noto Sans JP", sans-serif; }
  main { max-width: 1100px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
  .slide { aspect-ratio: 16 / 9; display: flex; flex-direction: column; justify-content: center; gap: 2%; padding: 6%; border-radius: 12px; background: #1e293b; color: #f1f5f9; }
  .slide h1 { font-size: clamp(22px, 4vw, 44px); line-height: 1.25; margin: 0; }
  .slide h2 { font-size: clamp(18px, 3.2vw, 36px); line-height: 1.25; margin: 0; }
  .slide p, .slide li { font-size: clamp(13px, 1.9vw, 22px); line-height: 1.5; margin: 0; color: #cbd5e1; }
  .slide ol { display: grid; gap: 2%; margin: 0; padding-left: 1.4em; }
  .tag { align-self: flex-start; font-size: clamp(11px, 1.6vw, 18px); color: #7dd3fc; letter-spacing: .08em; }
  .big { font-size: clamp(28px, 6vw, 64px); font-weight: 700; color: #38bdf8; line-height: 1; }
</style>
</head>
<body>
<main>
  <section class="slide" id="slide-title">
    <span class="tag">キャッシュ</span>
    <h1>キャッシュは、書き換えたときに、消す</h1>
    <p>3 枚で、無効化の考え方を見る。</p>
  </section>

  <section class="slide" id="slide-steps">
    <h2>消し忘れを防ぐ 3 つの手順</h2>
    <ol>
      <li id="step-write">データを書き換える</li>
      <li id="step-delete">同じキーのキャッシュを消す</li>
      <li id="step-read">次の読み取りで、新しい値を入れ直す</li>
    </ol>
  </section>

  <section class="slide" id="slide-ttl">
    <h2>消し忘れの保険：有効期限</h2>
    <span class="big">60 秒</span>
    <p>期限を付けておけば、消し忘れても、最大 60 秒で、古い値は消える。</p>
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
