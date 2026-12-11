# slides の例：8 枚のスライド（説明・図解・比較・表・数値・確認問題・まとめ）

`references/slides.md` の規約に沿った、**実際に `rikai new … --html` で作り、Chrome で開いて確かめた** HTML（スライド表示：8 枚を ◀ ▶ で・段階表示と動き・ダーク）。内容は作り物。名前・値は、実際には、読んで確かめたものを使う。

- 全部のスライドに `data-slide-id`・`data-title`。1 枚 1 つの要点・見出しは主張の文（96px）・本文 44px 以上。
- 段階表示：`data-step`（説明は 1 つずつ・図は、矢印 → 枝の順・数値は `count-up`・並列は `stagger`）。**1 段階目は、スライドに入ったとき、すぐ出ている**ので、動きで出したい部品は、`data-step="2"` 以降。動きは、どれも、説明の順を作るためだけ。
- 図（`s-flow`）：矢印は、1 本の `<path>` ごとに `marker-end`・実線は `draw`（`data-step` の `path` に直接）・点線は `g` に `fade-up`・見出しは 1 行。表（`s-options`）：40px・3 行。
- `aside.notes`：前提・例・つまずく所（確認問題は、ヒントだけ）。`.slide` は `min-height: 1080px`・解説は `margin-top: auto`（書き出しの「全部を縦に並べる」で、スライドの下に寄る）。
- 確認問題（`s-check`）の答えは、`apply` の `threads[]` で受ける（`slides.md`）。

````html
<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>API トークンの検証：8 枚で</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--color-bg); color: var(--color-ink); font: 48px/1.6 var(--font-sans); }
  .slide { width: 1920px; min-height: 1080px; padding: 100px 140px; display: flex; flex-direction: column; justify-content: center; gap: 44px; background: var(--color-bg); border-bottom: 2px solid var(--color-line); }
  .slide h1 { font-size: 120px; line-height: 1.2; margin: 0; word-break: auto-phrase; text-wrap: balance; }
  .slide h2 { font-size: 96px; line-height: 1.2; margin: 0; word-break: auto-phrase; text-wrap: balance; }
  .slide p, .slide li { margin: 0; color: var(--color-ink-2); }
  .tag { align-self: flex-start; font-size: 44px; font-weight: 700; color: var(--color-accent-ink); }
  .steps { margin: 0; padding-left: 1.4em; display: grid; gap: 24px; }
  .cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 32px; margin: 0; padding: 0; list-style: none; }
  .cards li { background: var(--color-surface); border: 2px solid var(--color-line); border-radius: var(--radius); padding: 36px; }
  .cards h3 { margin: 0 0 12px; font-size: 56px; color: var(--color-ink); }
  .big { font-size: 280px; font-weight: 700; line-height: 1; color: var(--color-accent-ink); }
  .num { display: flex; align-items: baseline; gap: 24px; }
  .unit { font-size: 96px; font-weight: 700; }
  .choices { margin: 0; padding-left: 1.4em; display: grid; gap: 20px; }
  figure { margin: 0; }
  figure svg { display: block; width: 100%; height: auto; max-height: 560px; }
  .t { width: 100%; border-collapse: collapse; font-size: 40px; line-height: 1.35; }
  .t th { text-align: left; background: var(--color-surface); color: var(--color-ink-2); padding: 20px 28px; border-bottom: 4px solid var(--color-accent); }
  .t td { padding: 24px 28px; border-bottom: 2px solid var(--color-line); color: var(--color-ink); }
  .t td.k { font-weight: 700; }
  .t .pick { background: color-mix(in srgb, var(--color-accent) 12%, var(--color-bg)); font-weight: 700; }
  .box { fill: var(--color-surface); stroke: var(--color-accent); stroke-width: 4; }
  .stop { fill: var(--color-surface); stroke: var(--color-err); stroke-width: 4; }
  .line { stroke: var(--color-muted); stroke-width: 5; fill: none; }
  .dash { stroke-dasharray: 14 10; }
  .mk { fill: var(--color-muted); }
  svg text { fill: var(--color-ink); font: 700 40px var(--font-sans); }
  svg .sub { fill: var(--color-muted); font-weight: 400; font-size: 32px; }
  aside.notes { margin-top: auto; padding-top: 28px; border-top: 2px dashed var(--color-line); font-size: 36px; line-height: 1.6; color: var(--color-muted); }
</style>
</head>
<body>
<main>

<section class="slide" data-slide-id="s-cover" data-title="表紙">
  <span class="tag">認証の基本</span>
  <h1>不正なトークンは、ハンドラーの前で止める</h1>
  <p>API トークンの検証を、8 枚で見る。</p>
  <aside class="notes">この資料は、「認証ミドルウェアが何をしているか」を知りたい人向け。トークンは、リクエストの Authorization ヘッダーに載せる文字列のこと。前提知識は、HTTP のステータスコード（200・401）だけ。</aside>
</section>

<section class="slide" data-slide-id="s-why" data-title="認証で止まる">
  <h2>リクエストは、まず認証で止まる</h2>
  <ol class="steps">
    <li data-step="1">ヘッダーのトークンを読む</li>
    <li data-step="2">署名と有効期限を確かめる</li>
    <li data-step="3">通ったときだけ、ハンドラーに渡す</li>
  </ol>
  <aside class="notes">「ミドルウェア」は、リクエストがハンドラー（注文を読む処理など）に届く前に、必ず通る処理のこと。ここで止めれば、ハンドラーは、認証済みのリクエストだけを相手にできる。つまずきやすいのは、「署名」と「期限」が別の確認であること：署名は、改ざんされていないか、期限は、古すぎないかを見る。</aside>
</section>

<section class="slide" data-slide-id="s-flow" data-title="失敗すると 401">
  <h2>失敗は、401 で終わる</h2>
  <figure>
    <svg viewBox="-4 0 1608 480" role="img" aria-labelledby="flow-title">
      <title id="flow-title">クライアントから認証ミドルウェア、ハンドラーへの流れ。失敗すると 401 を返して終わる</title>
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path class="mk" d="M0 0L10 5L0 10z"/></marker>
      </defs>
      <rect class="box" x="0" y="40" width="400" height="140" rx="16"/>
      <text x="200" y="100" text-anchor="middle">クライアント</text>
      <text class="sub" x="200" y="150" text-anchor="middle">リクエストを送る</text>
      <rect class="box" x="600" y="40" width="400" height="140" rx="16"/>
      <text x="800" y="100" text-anchor="middle">認証ミドルウェア</text>
      <text class="sub" x="800" y="150" text-anchor="middle">トークンを検証する</text>
      <rect class="box" x="1200" y="40" width="400" height="140" rx="16"/>
      <text x="1400" y="100" text-anchor="middle">ハンドラー</text>
      <text class="sub" x="1400" y="150" text-anchor="middle">注文を読んで 200</text>
      <path class="line" data-step="2" data-anim="draw" pathLength="1" marker-end="url(#arrow)" d="M400 110H596"/>
      <path class="line" data-step="2" data-anim="draw" pathLength="1" marker-end="url(#arrow)" d="M1000 110H1196"/>
      <g data-step="3" data-anim="fade-up">
        <path class="line dash" marker-end="url(#arrow)" d="M800 180V296"/>
        <rect class="stop" x="600" y="300" width="400" height="120" rx="16"/>
        <text x="800" y="375" text-anchor="middle">401 を返して終わり</text>
      </g>
    </svg>
  </figure>
  <aside class="notes">「401」は、「認証されていない」という意味のステータスコード。失敗したときは、ハンドラーを呼ばないので、不正なリクエストが、注文のデータに触れることはない。点線の枝は、「検証に通らなかったとき」だけ進む。</aside>
</section>

<section class="slide" data-slide-id="s-cases" data-title="止まる 3 つの場合">
  <h2>止まる場合は、3 つある</h2>
  <ul class="cards" data-step="2" data-anim="stagger">
    <li><h3>ヘッダーがない</h3><p>Authorization が付いていない。</p></li>
    <li><h3>形が不正</h3><p>署名が合わない、または壊れている。</p></li>
    <li><h3>期限切れ</h3><p>有効期限の 15 分を過ぎている。</p></li>
  </ul>
  <aside class="notes">どの場合も、返すのは同じ 401。理由を細かく返さないのは、攻撃する側に、手がかりを与えないため。利用者（開発者）が原因を調べるときは、サーバーのログを見る。</aside>
</section>

<section class="slide" data-slide-id="s-options" data-title="検証の置き場所">
  <h2>検証は、入口に置くのがよい</h2>
  <table class="t">
    <thead><tr><th>置き場所</th><th>手間</th><th>守れる範囲</th></tr></thead>
    <tbody>
      <tr><td class="k">ハンドラーごと</td><td>書く所が多い</td><td>△ 書き忘れると、漏れる</td></tr>
      <tr><td class="k pick">入口のミドルウェア</td><td class="pick">1 か所</td><td class="pick">◎ すべてのハンドラー</td></tr>
      <tr><td class="k">ゲートウェイ</td><td>別の仕組みが要る</td><td>○ 外からの通信だけ</td></tr>
    </tbody>
  </table>
  <aside class="notes">「ゲートウェイ」は、外からの通信を、まとめて受ける入口の仕組み。内部のサービス同士の通信には、効かないことがある（この例の想定：未確認）。</aside>
</section>

<section class="slide" data-slide-id="s-expiry" data-title="有効期限 15 分">
  <h2>トークンの有効期限は、15 分</h2>
  <div class="num"><span class="big" data-step="2" data-anim="count-up" data-to="15">15</span><span class="unit" data-step="2">分</span></div>
  <p data-step="3">切れたトークンは、不正なトークンと同じ扱いで、401 になる。</p>
  <aside class="notes">15 分は、この資料の例の値（実際のシステムでは、設定で決まる：未確認）。短いほど、盗まれたときの被害は小さいが、更新の手間が増える。期限が切れたら、リフレッシュ用の別のトークンで、新しいトークンをもらう仕組みが、よく使われる。</aside>
</section>

<section class="slide" data-slide-id="s-check" data-title="確認：期限切れ">
  <span class="tag">確認問題</span>
  <h2>期限が切れたトークンは、どうなる？</h2>
  <ol class="choices" type="A">
    <li>ハンドラーまで届き、200 を返す</li>
    <li>認証ミドルウェアで止まり、401 を返す</li>
    <li>一度だけ、見逃される</li>
  </ol>
  <p>答えは、右のコメント欄で選ぶ。</p>
  <aside class="notes">ヒント：トークンの署名が正しいことと、期限が切れていないことは、別の確認。どちらかが欠けると、認証は通らない。</aside>
</section>

<section class="slide" data-slide-id="s-summary" data-title="まとめ">
  <h2>まとめ：検証は、入口で 1 回だけ</h2>
  <ul class="steps">
    <li data-step="1">トークンの検証は、ハンドラーの前に置く</li>
    <li data-step="2">失敗は、すべて 401 で、ハンドラーは呼ばない</li>
    <li data-step="3">有効期限は 15 分。切れたら、不正と同じ</li>
  </ul>
  <aside class="notes">ここまでで、認証ミドルウェアの役目は、「入口で、通してよいリクエストだけを選ぶ」こと。次に読むなら、トークンを更新する仕組み（リフレッシュ）。</aside>
</section>

</main>
</body>
</html>
````
