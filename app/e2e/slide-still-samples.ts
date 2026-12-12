// 「静止した 1 枚」の e2e 用の、複雑な資料（`/tmp/RichDeck/page.html` の 18 枚から、5 枚を抜いたもの：1920×1080 の px で書いた実物の資料）。
// どのスライドにも、昔の「段階・動き」の属性（`data-step`・`data-anim`〔`draw`・`count-up`・`stagger`〕・`data-no-anim`・`data-delay`）が残っている：いまは**ただの属性**（無視される）。
// 1＝表紙／2＝図（`draw`）／3＝数字（`count-up`・スライド全体に `data-no-anim`）／4＝コード（`stagger`）／5＝まとめ（`data-step` 3 つ・`data-delay`）。資料自身は、transition・animation を書いていない。
export const STILL_DECK = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>注文管理システムの移行判断</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--color-bg); color: var(--color-ink); font: 48px/1.5 var(--font-sans); }
  .slide { width: 1920px; min-height: 1080px; height: 1080px; padding: 72px 120px 64px; display: flex; flex-direction: column; gap: 32px; background: var(--color-bg); border-bottom: 2px solid var(--color-line); }
  .slide.mid { justify-content: center; gap: 44px; }
  .slide h1 { font-size: 120px; line-height: 1.2; margin: 0; word-break: auto-phrase; text-wrap: balance; }
  .slide h2 { font-size: 96px; line-height: 1.2; margin: 0; word-break: auto-phrase; text-wrap: balance; }
  .slide p, .slide li { margin: 0; color: var(--color-ink-2); }
  .tag { align-self: flex-start; font-size: 44px; font-weight: 700; color: var(--color-accent-ink); }
  .lead { font-size: 52px; }
  figure { margin: 0; }
  figure svg { display: block; width: 100%; height: auto; }
  aside.notes { margin-top: auto; padding-top: 28px; border-top: 2px dashed var(--color-line); font-size: 36px; line-height: 1.6; color: var(--color-muted); }

  /* 表 */
  table.t { width: 100%; border-collapse: collapse; font-size: 40px; line-height: 1.35; }
  .t th { text-align: left; background: var(--color-surface); color: var(--color-ink-2); font-weight: 700; padding: 20px 28px; border-bottom: 4px solid var(--color-accent); }
  .t td { padding: 23px 28px; border-bottom: 2px solid var(--color-line); color: var(--color-ink); }
  .t th.r, .t td.r { text-align: right; font-variant-numeric: tabular-nums; }
  .t th.c, .t td.c { text-align: center; }
  .t td.k { font-weight: 700; }
  .t tr.em td { background: color-mix(in srgb, var(--color-accent) 12%, var(--color-bg)); font-weight: 700; }
  .t th.pick { background: var(--color-accent-fill); color: #fff; }
  .t td.pick { background: color-mix(in srgb, var(--color-accent) 10%, var(--color-bg)); }
  .pill { display: inline-block; min-width: 3.2em; text-align: center; padding: 0 16px; border-radius: 999px; border: 3px solid; font-weight: 700; color: var(--color-ink); }
  .pill.hi { border-color: var(--color-err); background: color-mix(in srgb, var(--color-err) 14%, var(--color-bg)); }
  .pill.md { border-color: var(--color-warn); background: color-mix(in srgb, var(--color-warn) 14%, var(--color-bg)); }
  .pill.lo { border-color: var(--color-muted); background: var(--color-surface); }
  .sym { font-weight: 700; font-size: 1.15em; margin-right: .3em; }
  .sym.g { color: var(--color-ok); }
  .sym.n { color: var(--color-ink-2); }
  .sym.w { color: var(--color-warn); }

  /* 議題 */
  .agenda { margin: 0; padding: 0; list-style: none; display: grid; gap: 28px; counter-reset: ag; }
  .agenda li { display: flex; align-items: center; gap: 36px; background: var(--color-surface); border: 2px solid var(--color-line); border-left: 12px solid var(--color-accent); border-radius: var(--radius); padding: 30px 44px; font-size: 52px; color: var(--color-ink); }
  .agenda .no { font-size: 72px; font-weight: 700; color: var(--color-accent-ink); min-width: 1.1em; }

  /* KPI */
  .kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 40px; margin: 0; padding: 0; list-style: none; }
  .kpis li { background: var(--color-surface); border: 2px solid var(--color-line); border-radius: var(--radius); padding: 44px 48px 48px; display: flex; flex-direction: column; gap: 12px; }
  .kpis h3 { margin: 0; font-size: 56px; color: var(--color-ink); }
  .kpis .b { font-size: 52px; color: var(--color-muted); }
  .kpis .b b { font-size: 88px; color: var(--color-ink-2); }
  .kpis .a { display: flex; align-items: baseline; gap: 20px; border-top: 4px solid var(--color-accent); padding-top: 16px; }
  .big { font-size: 260px; font-weight: 700; line-height: 1.1; color: var(--color-accent-ink); font-variant-numeric: tabular-nums; }
  .unit { font-size: 64px; font-weight: 700; color: var(--color-ink); }

  /* 引用 */
  blockquote { margin: 0; padding: 12px 0 12px 48px; border-left: 14px solid var(--color-accent); font-size: 64px; line-height: 1.5; color: var(--color-ink); }
  blockquote cite { display: block; margin-top: 24px; font-size: 36px; font-style: normal; color: var(--color-muted); }
  .take { background: var(--color-surface); border: 2px solid var(--color-line); border-radius: var(--radius); padding: 28px 40px; font-size: 48px; color: var(--color-ink); }

  /* コード */
  .two { display: grid; grid-template-columns: 1.3fr 1fr; gap: 56px; align-items: start; }
  .code { background: var(--color-surface); border: 2px solid var(--color-line); border-radius: var(--radius); overflow: hidden; }
  .code .file { padding: 14px 32px; font: 700 32px var(--font-mono); color: var(--color-ink-2); border-bottom: 2px solid var(--color-line); }
  .code pre { margin: 0; padding: 32px 36px; font: 44px/1.6 var(--font-mono); color: var(--color-ink); }
  .code mark { background: color-mix(in srgb, var(--color-warn) 22%, var(--color-bg)); color: var(--color-ink); padding: 0 6px; border-radius: 6px; }
  .how { margin: 0; padding-left: 1.4em; display: grid; gap: 28px; }
  .how li { color: var(--color-ink); }

  /* 確認問題 */
  .choices { margin: 0; padding-left: 1.4em; display: grid; gap: 28px; }
  .choices li { font-size: 56px; }
  .steps { margin: 0; padding-left: 1.4em; display: grid; gap: 40px; }
  .steps li { color: var(--color-ink); font-size: 60px; }
  .t.lg { font-size: 44px; }
  .t.lg td { padding: 32px 32px; }
  .t.lg th { padding: 24px 32px; }
  .t.tall td { padding: 32px 28px; }
  .chips { display: flex; gap: 24px; margin: 0; padding: 0; list-style: none; }
  .chips li { border: 3px solid var(--color-accent); border-radius: 999px; padding: 6px 36px; font-size: 40px; color: var(--color-ink); background: color-mix(in srgb, var(--color-accent) 10%, var(--color-bg)); }

  /* 図 */
  .box { fill: color-mix(in srgb, var(--color-accent) 13%, var(--color-bg)); stroke: var(--color-accent); stroke-width: 4; }
  .db { fill: color-mix(in srgb, var(--color-ok) 15%, var(--color-bg)); stroke: var(--color-ok); stroke-width: 4; }
  .q { fill: color-mix(in srgb, var(--color-warn) 16%, var(--color-bg)); stroke: var(--color-warn); stroke-width: 4; }
  .neutral { fill: var(--color-surface); stroke: var(--color-muted); stroke-width: 4; }
  .legacy { fill: var(--color-surface); stroke: var(--color-muted); stroke-width: 4; stroke-dasharray: 14 10; }
  .blast { fill: color-mix(in srgb, var(--color-err) 5%, var(--color-bg)); stroke: var(--color-err); stroke-width: 5; stroke-dasharray: 16 10; }
  .callout { fill: color-mix(in srgb, var(--color-err) 12%, var(--color-bg)); stroke: var(--color-err); stroke-width: 4; }
  .wire { stroke: var(--color-ink-2); stroke-width: 4; fill: none; }
  .async { stroke-dasharray: 12 10; }
  .mk { fill: var(--color-ink-2); }
  .grid { stroke: var(--color-line); stroke-width: 2; }
  .axis { stroke: var(--color-ink-2); stroke-width: 3; }
  svg text { fill: var(--color-ink); font: 600 32px var(--font-sans); }
  svg .sub { fill: var(--color-ink-2); font-weight: 400; font-size: 28px; }
  svg .ttl { font-size: 34px; font-weight: 700; }
  svg .qd { fill: var(--color-ink-2); font-size: 36px; font-weight: 700; }
  svg .val { font-size: 30px; font-weight: 700; }

  @media (max-width: 1919px) { .slide { zoom: calc(100vw / 1920px); } }
</style>
</head>
<body>
<main>

<section class="slide mid" data-slide-id="s-cover" data-title="表紙">
  <span class="tag">デモ用の想定データ</span>
  <h1>注文管理は、段階的にマイクロサービスへ移す</h1>
  <p class="lead">経営・開発・運用への提案：2027 年度の移行計画</p>
  <ul class="chips"><li>経営：投資の判断</li><li>開発：設計の判断</li><li>運用：運用の判断</li></ul>
  <aside class="notes">この資料は、社内の注文管理システムをどう作り替えるかを、経営・開発・運用の三者で決めるためのもの。「マイクロサービス」は、機能ごとに小さく分けたアプリを、通信でつなぐ作り方のこと。ここに出てくる数値と社名は、デモ用の作り物で、実測ではない（未確認）。</aside>
</section>

<section class="slide" data-slide-id="s-evidence" data-title="障害とリードタイム">
  <h2>障害も遅れも、原因はリリース</h2>
  <div class="two" style="grid-template-columns: 1fr 1fr; gap: 40px;">
    <figure>
      <svg viewBox="0 0 820 600" role="img" aria-labelledby="bar-title">
        <title id="bar-title">障害の原因別の件数。リリース作業が 18 件で、全体の 47％</title>
        <text class="ttl" x="0" y="34">障害の原因別（件）</text>
        <rect class="q" x="0" y="62" width="26" height="26" rx="5" style="fill: color-mix(in srgb, var(--color-err) 16%, var(--color-bg)); stroke: var(--color-err);"/>
        <text class="sub" x="38" y="84">リリース起因</text>
        <rect class="neutral" x="270" y="62" width="26" height="26" rx="5"/>
        <text class="sub" x="308" y="84">その他</text>
        <path class="grid" d="M190 110V470M340 110V470M490 110V470M640 110V470M790 110V470"/>
        <path class="axis" d="M190 470H800"/>
        <rect x="190" y="116" width="540" height="54" rx="6" style="fill: color-mix(in srgb, var(--color-err) 16%, var(--color-bg)); stroke: var(--color-err); stroke-width: 4;"/>
        <rect class="neutral" x="190" y="188" width="240" height="54" rx="6"/>
        <rect class="neutral" x="190" y="260" width="180" height="54" rx="6"/>
        <rect class="neutral" x="190" y="332" width="120" height="54" rx="6"/>
        <rect class="neutral" x="190" y="404" width="60" height="54" rx="6"/>
        <text class="sub" x="176" y="154" text-anchor="end">リリース</text>
        <text class="sub" x="176" y="226" text-anchor="end">性能</text>
        <text class="sub" x="176" y="298" text-anchor="end">外部連携</text>
        <text class="sub" x="176" y="370" text-anchor="end">設定</text>
        <text class="sub" x="176" y="442" text-anchor="end">その他</text>
        <text class="val" x="210" y="154">全体の 47%</text>
        <text class="val" x="742" y="154">18</text>
        <text class="val" x="442" y="226">8</text>
        <text class="val" x="382" y="298">6</text>
        <text class="val" x="322" y="370">4</text>
        <text class="val" x="262" y="442">2</text>
        <text class="sub" x="190" y="512" text-anchor="middle">0</text>
        <text class="sub" x="340" y="512" text-anchor="middle">5</text>
        <text class="sub" x="490" y="512" text-anchor="middle">10</text>
        <text class="sub" x="640" y="512" text-anchor="middle">15</text>
        <text class="sub" x="790" y="512" text-anchor="middle">20</text>
        <text class="sub" x="500" y="568" text-anchor="middle">2026 年・合計 38 件</text>
      </svg>
    </figure>
    <figure>
      <svg viewBox="0 0 820 600" role="img" aria-labelledby="line-title">
        <title id="line-title">リードタイムの推移。2025 年第 1 四半期の 9 日から、2026 年第 4 四半期の 19 日へ延びた。目標は 5 日</title>
        <text class="ttl" x="0" y="34">リードタイム（日）</text>
        <path class="wire" d="M0 74H52" style="stroke: var(--color-accent); stroke-width: 6;"/>
        <text class="sub" x="66" y="84">実績</text>
        <path class="wire async" d="M190 74H242" style="stroke: var(--color-ok); stroke-width: 6;"/>
        <text class="sub" x="256" y="84">目標</text>
        <path class="grid" d="M90 130H810M90 217.5H810M90 305H810M90 392.5H810"/>
        <path class="axis" d="M90 480H810M90 118V480"/>
        <text class="sub" x="74" y="140" text-anchor="end">20</text>
        <text class="sub" x="74" y="227" text-anchor="end">15</text>
        <text class="sub" x="74" y="315" text-anchor="end">10</text>
        <text class="sub" x="74" y="402" text-anchor="end">5</text>
        <text class="sub" x="74" y="490" text-anchor="end">0</text>
        <path class="wire async" d="M90 392.5H810" style="stroke: var(--color-ok); stroke-width: 5;"/>
        <text class="val" x="806" y="378" text-anchor="end" style="fill: var(--color-ok);">目標 5 日</text>
        <text class="sub" x="135" y="520" text-anchor="middle" style="font-size: 26px;">25Q1</text>
        <text class="sub" x="225" y="520" text-anchor="middle" style="font-size: 26px;">25Q2</text>
        <text class="sub" x="315" y="520" text-anchor="middle" style="font-size: 26px;">25Q3</text>
        <text class="sub" x="405" y="520" text-anchor="middle" style="font-size: 26px;">25Q4</text>
        <text class="sub" x="495" y="520" text-anchor="middle" style="font-size: 26px;">26Q1</text>
        <text class="sub" x="585" y="520" text-anchor="middle" style="font-size: 26px;">26Q2</text>
        <text class="sub" x="675" y="520" text-anchor="middle" style="font-size: 26px;">26Q3</text>
        <text class="sub" x="765" y="520" text-anchor="middle" style="font-size: 26px;">26Q4</text>
        <path data-step="2" data-anim="draw" pathLength="1" d="M135 322.5L225 305L315 287.5L405 270L495 252.5L585 217.5L675 182.5L765 147.5" style="fill: none; stroke: var(--color-accent); stroke-width: 7; stroke-linejoin: round;"/>
        <g data-step="2" data-anim="fade-up">
          <circle cx="135" cy="322.5" r="9" style="fill: var(--color-accent);"/>
          <circle cx="405" cy="270" r="9" style="fill: var(--color-accent);"/>
          <circle cx="765" cy="147.5" r="9" style="fill: var(--color-accent);"/>
          <text class="val" x="135" y="304" text-anchor="middle">9</text>
          <text class="val" x="765" y="128" text-anchor="middle">19</text>
          <text class="sub" x="130" y="196">機能追加で、伸びが加速</text>
        </g>
      </svg>
    </figure>
  </div>
  <aside class="notes">左は、2026 年の障害 38 件を原因別に分けたもの。リリース作業（手順の漏れ・戻せない変更）が最多で、全体の約半分。右の「リードタイム」は、変更を依頼してから本番に届くまでの日数のこと。どちらも、全機能をまとめてリリースする作りが背景にある。数値は想定で、集計の元データは未確認。</aside>
</section>

<section class="slide mid" data-slide-id="s-kpi" data-no-anim data-title="効果の目標値">
  <h2>デプロイは、週 1 回から毎日へ</h2>
  <ul class="kpis">
    <li>
      <h3>デプロイ頻度</h3>
      <p class="b">いま <b>1</b> 回／週</p>
      <p class="a"><span class="big" data-step="2" data-anim="count-up" data-to="5">5</span><span class="unit" data-step="2">回／週</span></p>
    </li>
    <li>
      <h3>障害の復旧時間</h3>
      <p class="b">いま <b>240</b> 分</p>
      <p class="a"><span class="big" data-step="2" data-delay="300" data-anim="count-up" data-to="30">30</span><span class="unit" data-step="2">分</span></p>
    </li>
    <li>
      <h3>リードタイム</h3>
      <p class="b">いま <b>19</b> 日</p>
      <p class="a"><span class="big" data-step="2" data-anim="count-up" data-to="5">5</span><span class="unit" data-step="2">日</span></p>
    </li>
  </ul>
  <p>目標値。移行開始から 12 か月後。</p>
  <aside class="notes">3 つとも、開発の速さと安定を測る定番の指標（DORA の 4 つの指標の一部）。デプロイ頻度は、本番に出す回数、復旧時間は、障害から元に戻すまでの時間、リードタイムは、変更の依頼から本番に届くまでの日数のこと。右の大きい数字は、目標であって、実績ではない（根拠の試算は未確認）。</aside>
</section>

<section class="slide mid" data-slide-id="s-code" data-title="ルーティングの設定">
  <h2>切り替えは、重みを変えるだけ</h2>
  <div class="two">
    <div class="code">
      <div class="file">gateway.yaml</div>
<pre><code>routes:
  - path: /inventory/**
    to: inventory-svc
    <mark>weight: 20</mark>
  - path: /**
    to: legacy-app
    weight: 80</code></pre>
    </div>
    <ol class="how" data-step="2" data-anim="stagger">
      <li>20 で、様子を見る</li>
      <li>エラー率と遅延を比べる</li>
      <li>問題なければ 100、異常なら 0 へ</li>
    </ol>
  </div>
  <aside class="notes">ゲートウェイの設定の抜粋（形式は説明用の例で、実際の製品の書き方は未確認）。同じパスに対して、新旧 2 つの行き先と、振り分ける割合（weight）を書く。コードを変えず、割合を変えて再読み込みするだけなので、戻すのも簡単。つまずきやすいのは、2 つの weight の合計が 100 になっていること。</aside>
</section>

<section class="slide mid" data-slide-id="s-summary" data-title="まとめ">
  <h2>まとめ：小さく始め、戻れる形で進める</h2>
  <ul class="steps">
    <li data-step="1">在庫と請求から、12 か月で切り出す</li>
    <li data-step="2" data-delay="500">入口のルーターで、いつでも旧に戻せる</li>
    <li data-step="3">3 年目に黒字化。最大のリスクはデータの不整合</li>
  </ul>
  <aside class="notes">持ち帰ってほしいのは、「全部を分ける」ではなく、「効果が大きい所を、戻せる形で、1 つずつ」という考え方。今日の判断は、C（段階的な分割）を進めてよいか、の 1 点。黒字化の数字は想定で、四半期ごとに見直す前提。</aside>
</section>

</main>
</body>
</html>
`;

export const STILL_N = 5;
