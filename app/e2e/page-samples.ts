// 完全な HTML のページ（`rikai new --html`）の e2e 用の、作り物の資料 4 種類：説明ページ（見出し・段落・SVG の図・カード）・スライド（aspect-ratio の節）・タブ（隠れた文字）・比較表。
// AI が書くのと同じ作り方（`var(--color-*)`・安定した `id`・`100vh` を使わない）。内容は、作り物。

export const EXPLAINER = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>注文 API の認証</title>
<style>
  body { max-width: 960px; margin: 0 auto; padding: 24px 16px 48px; background: var(--color-bg); color: var(--color-ink); font: 16px/1.7 var(--font-sans); }
  h1 { font-size: 1.9rem; line-height: 1.3; margin: 0 0 8px; }
  h2 { font-size: 1.3rem; margin: 40px 0 8px; padding-top: 16px; border-top: 1px solid var(--color-line); }
  .lead { color: var(--color-ink-2); margin: 0; }
  figure { margin: 16px 0; }
  figure svg { display: block; width: 100%; height: auto; max-width: 720px; }
  figcaption { color: var(--color-muted); font-size: .9rem; margin-top: 4px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin: 16px 0; padding: 0; list-style: none; }
  .cards li { background: var(--color-surface); border: 1px solid var(--color-line); border-radius: var(--radius); padding: 12px 16px; }
  .cards h3 { font-size: 1rem; margin: 0 0 4px; }
  .cards p { margin: 0; color: var(--color-ink-2); }
  .num { font-size: 2rem; font-weight: 700; color: var(--color-accent-ink); }
  .box { fill: var(--color-surface); stroke: var(--color-accent); stroke-width: 2; }
  .stop { fill: var(--color-surface); stroke: var(--color-err); stroke-width: 2; }
  .line { stroke: var(--color-muted); stroke-width: 2; fill: none; }
  svg text { fill: var(--color-ink); font: 600 15px var(--font-sans); }
  svg .sub { fill: var(--color-muted); font-weight: 400; font-size: 13px; }
</style>
</head>
<body>
<main>
  <header>
    <h1 id="top">注文 API の認証</h1>
    <p class="lead">不正なトークンのリクエストは、ミドルウェアで止まり、ハンドラーまで届かない。</p>
  </header>

  <section id="flow">
    <h2>リクエストの流れ</h2>
    <p>認証ミドルウェアが、ヘッダーのトークンを検証してから、ハンドラーに渡す。</p>
    <figure id="flow-diagram">
      <svg viewBox="0 0 720 200" role="img" aria-labelledby="flow-title">
        <title id="flow-title">クライアントから認証ミドルウェア、ハンドラーへの流れ</title>
        <rect class="box" x="10" y="20" width="170" height="70" rx="8"/>
        <text x="95" y="52" text-anchor="middle">クライアント</text>
        <text class="sub" x="95" y="74" text-anchor="middle">リクエストを送る</text>
        <rect class="box" x="275" y="20" width="170" height="70" rx="8"/>
        <text x="360" y="52" text-anchor="middle">認証ミドルウェア</text>
        <text class="sub" x="360" y="74" text-anchor="middle">トークンを検証する</text>
        <rect class="box" x="540" y="20" width="170" height="70" rx="8"/>
        <text x="625" y="52" text-anchor="middle">ハンドラー</text>
        <text class="sub" x="625" y="74" text-anchor="middle">注文を読んで 200</text>
        <path class="line" d="M180 55H275M445 55H540"/>
        <rect class="stop" x="275" y="130" width="170" height="50" rx="8"/>
        <text x="360" y="160" text-anchor="middle">401 を返して終わり</text>
        <path class="line" d="M360 90V130"/>
      </svg>
      <figcaption>トークンが不正なときは、下の枝に進み、ハンドラーは呼ばれない。</figcaption>
    </figure>
  </section>

  <section id="failure">
    <h2>止まる 3 つの場合</h2>
    <ul class="cards">
      <li id="case-missing"><h3>ヘッダーがない</h3><p>Authorization が付いていない。</p></li>
      <li id="case-broken"><h3>形が不正</h3><p>署名が合わない、または壊れている。</p></li>
      <li id="case-expired"><h3>期限切れ</h3><p>有効期限の 15 分を過ぎている。</p></li>
    </ul>
  </section>

  <section id="expiry">
    <h2>有効期限</h2>
    <p><span class="num">15 分</span></p>
    <p>切れたトークンは、不正なトークンと同じ扱いで、401 になる。</p>
  </section>
</main>
</body>
</html>
`;

/** 規約の `section.slide` が 2 枚以上のページを、スライド表示にしない（`<body data-no-deck>`）：通常の表示（F72）の試験用 */
export const noDeck = (html: string): string => html.replace('<body', '<body data-no-deck');

export const SLIDES = `<!doctype html>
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
`;

export const TABS = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="color-scheme" content="light dark">
<title>タブの例</title>
<style>
  body { max-width: 720px; margin: 0 auto; padding: 24px 16px; background: var(--color-bg); color: var(--color-ink); font: 16px/1.7 var(--font-sans); }
  [role="tablist"] { display: flex; gap: 8px; margin-bottom: 8px; }
  [role="tab"][aria-selected="true"] { background: var(--color-accent-fill); color: #fff; }
  [role="tabpanel"][hidden] { display: none; }
  .spacer { height: 1200px; }
</style>
</head>
<body>
<main>
  <h1 id="top">タブの例</h1>
  <p><a href="#later">下の節へ</a></p>
  <section id="tabs">
    <h2>方式の違い</h2>
    <div role="tablist">
      <button role="tab" id="tab-a" aria-controls="panel-a" aria-selected="true">方式 A</button>
      <button role="tab" id="tab-b" aria-controls="panel-b" aria-selected="false">方式 B</button>
    </div>
    <div role="tabpanel" id="panel-a" aria-labelledby="tab-a"><p>方式 A は、書き込みが速い。</p></div>
    <div role="tabpanel" id="panel-b" aria-labelledby="tab-b" hidden><p>方式 B は、読み取りが速い。</p></div>
  </section>
  <div class="spacer"></div>
  <section id="later"><h2>下の節</h2><p>ここまで来た。</p></section>
</main>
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
</body>
</html>
`;

export const COMPARE = `<!doctype html>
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
`;
