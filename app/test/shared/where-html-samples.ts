// `where-html` の試験用の、作り物の HTML ページ 20 種類（実際の AI が書くような形：見出し・段落・表・SVG・インライン要素・実体参照・コメント・script・省略された終了タグ…）。
// 中身は、作り物の文章（実在の資料・コメントではない）。`where-html-accuracy.test.ts` が、本物の橋（text model）で選択を作り、行が合うかを確かめる。
export interface Sample {
  name: string;
  html: string;
}

export const SAMPLES: Sample[] = [
  {
    name: '01 インフォグラフィック（数値カード・SVG の棒グラフ・script と style に同じ文）',
    html: `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<title>売上の概況（作り物）</title>
<style>
/* 売上は前年より伸びた */
.card { padding: 12px; border: 1px solid #ccc; }
.num { font-size: 32px; }
</style>
</head>
<body>
<header>
  <h1>今期の売上の概況</h1>
  <p class="lead">売上は前年より <b>12%</b> 伸びました。主な要因は、新しい料金プランです。</p>
</header>
<section id="kpi">
  <div class="card"><div class="num">1,280</div><div class="label">月間の利用者数（千人）</div></div>
  <div class="card"><div class="num">92%</div><div class="label">継続率</div></div>
  <div class="card"><div class="num">4.6</div><div class="label">平均の評価</div></div>
</section>
<section id="chart">
  <h2>四半期ごとの推移</h2>
  <svg viewBox="0 0 200 100" role="img" aria-label="四半期の棒グラフ">
    <title>四半期の棒グラフ</title>
    <rect x="10" y="40" width="30" height="60" fill="#38bdf8"/>
    <text x="25" y="95">第1四半期</text>
    <rect x="60" y="30" width="30" height="70" fill="#38bdf8"/>
    <text x="75" y="95">第2四半期</text>
  </svg>
  <p>第2四半期が、もっとも高い値でした。</p>
</section>
<script>
  const msg = "売上は前年より 12% 伸びました";
  console.log(msg);
</script>
</body>
</html>
`,
  },
  {
    name: '02 スライド（section ごと・ul/li・blockquote・br）',
    html: `<!doctype html>
<html><head><meta charset="utf-8"><title>勉強会のスライド</title>
<style>.slide{aspect-ratio:16/9;padding:24px}</style></head>
<body>
<section class="slide" id="s1">
  <h1>認証の仕組みを理解する</h1>
  <p>今日のゴール<br>トークンの役割を説明できる</p>
</section>
<section class="slide" id="s2">
  <h2>三つの要点</h2>
  <ul>
    <li>期限を短くする</li>
    <li>更新用の鍵を分ける</li>
    <li>失効の手段を用意する</li>
  </ul>
</section>
<section class="slide" id="s3">
  <h2>よくある誤解</h2>
  <blockquote>
    暗号化されているから、中身は見られない
  </blockquote>
  <p>実際は、署名されているだけで、<em>中身は読める</em>ことが多い。</p>
</section>
<section class="slide" id="s4">
  <h2>まとめ</h2>
  <ul><li>期限を短くする</li><li>鍵を分ける</li></ul>
</section>
</body></html>
`,
  },
  {
    name: '03 表（caption・thead・tbody・th・td・colspan・整形なし）',
    html: `<!doctype html>
<html><head><meta charset="utf-8"><title>料金表</title></head>
<body>
<h1>料金プランの比較</h1>
<table class="plans">
<caption>プランごとの料金と機能</caption>
<thead><tr><th>プラン</th><th>月額</th><th colspan="2">機能</th></tr></thead>
<tbody>
<tr><td>無料</td><td>0円</td><td>基本の機能</td><td>広告あり</td></tr>
<tr><td>標準</td><td>980円</td><td>すべての機能</td><td>広告なし</td></tr>
<tr><td>法人</td><td>要相談</td><td colspan="2">管理画面と、専用の窓口</td></tr>
</tbody>
</table>
<p>料金は、税込みです。<a href="#top">先頭へ</a></p>
</body></html>
`,
  },
  {
    name: '04 実体参照（&amp; &lt; &nbsp; 数値参照・名前つき・知らない名前）',
    html: `<!doctype html>
<html><head><meta charset="utf-8"><title>記号の話</title></head>
<body>
<h1>Q&amp;A と 記号の扱い</h1>
<p>比較の式は a &lt; b &amp;&amp; b &gt; c のように書く。</p>
<p>こんにちは&nbsp;世界。&#x3042;&#12356;&#x3046; は、数値で書いた文字。</p>
<p>&copy; 2026 作り物の会社 &mdash; すべての権利を保有します&hellip;</p>
<p>矢印は &rarr; と &larr; を使う。星は &bigstar; で書く。</p>
<p>&quot;引用&quot;と&apos;単引用&apos;の例。</p>
<p>顔文字 &#x1F600; も数値参照で書ける。</p>
</body></html>
`,
  },
  {
    name: '05 インライン要素をまたぐ長い段落（b・i・code・a・span・改行）',
    html: `<!doctype html>
<html><head><meta charset="utf-8"><title>読み物</title></head>
<body>
<h1>非同期処理の考え方</h1>
<p>
  <strong>非同期処理</strong>とは、結果を待たずに、
  次の仕事を進める書き方のことです。たとえば
  <code>fetch()</code> を呼んだあとで、
  <a href="https://example.invalid/doc">ドキュメント</a>
  を読みながら、<span class="hl">返事が来たら</span>続きを
  <em>実行します</em>。
</p>
<p>待つ間に、<i>ほかの仕事</i>ができるのが利点です。<br>
ただし、順序が入れ替わる点に、<b>注意</b>が要ります。</p>
</body></html>
`,
  },
  {
    name: '06 同じ文が複数（見出しごと・script・属性・コメント・hidden）',
    html: `<!doctype html>
<html><head><meta charset="utf-8"><title>手順</title></head>
<body>
<h1>手順の確認</h1>
<h2>準備</h2>
<p>最初に、設定ファイルを開きます。</p>
<p>次に、値を確認します。</p>
<h2>実行</h2>
<p>最初に、設定ファイルを開きます。</p>
<p title="最初に、設定ファイルを開きます。">属性にも同じ文があります。</p>
<!-- 最初に、設定ファイルを開きます。 -->
<script>const t = "最初に、設定ファイルを開きます。";</script>
<h2>片付け</h2>
<p>最後に、設定ファイルを閉じます。</p>
<p>次に、値を確認します。</p>
</body></html>
`,
  },
  {
    name: '07 定義リスト・details/summary・hidden の文字',
    html: `<!doctype html>
<html><head><meta charset="utf-8"><title>用語集</title></head>
<body>
<h1>用語集</h1>
<dl>
  <dt>冪等</dt>
  <dd>同じ操作を何度行っても、結果が同じになる性質。</dd>
  <dt>競合</dt>
  <dd>二つの更新が、同時に起きて、食い違うこと。</dd>
</dl>
<details>
  <summary>もっと詳しく</summary>
  <p>冪等な操作は、失敗したときに、やり直しやすい。</p>
</details>
<p hidden>この段落は、初めは隠れています。</p>
<p style="display:none">この段落も、隠れています。</p>
<p>最後の段落です。</p>
</body></html>
`,
  },
  {
    name: '08 タブ（hidden のパネル・script の文字列）',
    html: `<!doctype html>
<html><head><meta charset="utf-8"><title>タブ</title>
<style>.panel[hidden]{display:none}</style></head>
<body>
<h1>設定の切り替え</h1>
<div class="tabs" role="tablist">
  <button role="tab" data-p="a">全般</button>
  <button role="tab" data-p="b">詳細</button>
</div>
<div class="panel" id="a"><p>全般の設定を、ここで行います。</p></div>
<div class="panel" id="b" hidden><p>詳細の設定を、ここで行います。</p><p>全般の設定を、ここで行います。</p></div>
<script>
document.querySelectorAll('button').forEach(b => b.onclick = () => {
  const text = '全般の設定を、ここで行います。';
});
</script>
</body></html>
`,
  },
  {
    name: '09 時系列（終了タグを省略した li と p）',
    html: `<!doctype html>
<title>経緯</title>
<h1>出来事の経緯</h1>
<ol>
<li>午前 9 時：障害の検知
<li>午前 10 時：原因の調査を開始
<li>午前 11 時：設定の誤りを特定
</ol>
<p>最初の報告は、ごく短いものだった。
<p>続報で、影響の範囲が分かった。
<p>再発の防止策は、次の章で述べる。
<h2>再発の防止</h2>
<p>設定の変更には、二人の確認を必須にする。
`,
  },
  {
    name: '10 コードの解説（pre・code・&lt; の入ったコード）',
    html: `<!doctype html>
<html><head><meta charset="utf-8"><title>コード</title></head>
<body>
<h1>関数の書き方</h1>
<p>次の関数は、配列の合計を返します。</p>
<pre><code>function sum(xs) {
  let total = 0;
  for (const x of xs) {
    if (x &lt; 0) continue;
    total += x;
  }
  return total;
}</code></pre>
<p>負の値は、無視される点に、注意してください。</p>
</body></html>
`,
  },
  {
    name: '11 カードの一覧（CSS 変数・@media・style に同じ語）',
    html: `<!doctype html>
<html><head><meta charset="utf-8"><title>カード</title>
<style>
:root { --accent: #0ea5e9; }
/* 保存する ボタン */
.grid { display: grid; grid-template-columns: repeat(3, 1fr); }
@media (max-width: 600px) { .grid { grid-template-columns: 1fr; } }
</style></head>
<body>
<h1>機能の一覧</h1>
<div class="grid">
  <article class="card"><h3>保存する</h3><p>入力した内容を、保存します。</p></article>
  <article class="card"><h3>共有する</h3><p>リンクで、ほかの人に見せます。</p></article>
  <article class="card"><h3>元に戻す</h3><p>直前の操作を、取り消します。</p></article>
</div>
</body></html>
`,
  },
  {
    name: '12 SVG の図解（text・tspan・g・desc・marker）',
    html: `<!doctype html>
<html><head><meta charset="utf-8"><title>流れ図</title></head>
<body>
<h1>処理の流れ</h1>
<figure>
<svg viewBox="0 0 300 120" xmlns="http://www.w3.org/2000/svg">
  <title>処理の流れ図</title>
  <desc>三つの箱が、矢印でつながっている。</desc>
  <defs><marker id="m" markerWidth="6" markerHeight="6"><path d="M0,0 L6,3 L0,6"/></marker></defs>
  <g class="box"><rect x="10" y="40" width="70" height="40"/><text x="45" y="65">受け取る</text></g>
  <g class="box"><rect x="110" y="40" width="70" height="40"/><text x="145" y="60"><tspan x="145">検査して</tspan><tspan x="145" dy="14">整える</tspan></text></g>
  <g class="box"><rect x="210" y="40" width="70" height="40"/><text x="245" y="65">保存する</text></g>
  <line x1="80" y1="60" x2="110" y2="60" marker-end="url(#m)"/>
</svg>
<figcaption>図 1：入力から保存までの流れ</figcaption>
</figure>
<p>検査して整える段階で、不正な値を取り除きます。</p>
</body></html>
`,
  },
  {
    name: '13 長い和文（折り返し・br・ruby）',
    html: `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><title>随筆</title></head>
<body>
<h1>朝の散歩</h1>
<p>
早朝の公園は、驚くほど静かである。木々の間から差し込む光が、
地面に細い影を落とし、遠くで鳥が鳴いている。
歩くうちに、昨日までの悩みが、少しずつ小さくなっていくのを感じた。
</p>
<p>
<ruby>漢字<rt>かんじ</rt></ruby>に振り仮名を付けると、読みやすくなる。<br>
改行のあとの文も、同じ段落に属している。
</p>
</body></html>
`,
  },
  {
    name: '14 フォーム（label・select・textarea・input・button）',
    html: `<!doctype html>
<html><head><meta charset="utf-8"><title>問い合わせ</title></head>
<body>
<h1>お問い合わせ</h1>
<form>
  <label for="n">お名前</label>
  <input id="n" type="text" value="山田">
  <label for="k">種別</label>
  <select id="k"><option>質問</option><option>要望</option></select>
  <label for="m">内容</label>
  <textarea id="m">ここに内容を書きます</textarea>
  <button type="submit">送信する</button>
</form>
<p>送信すると、確認の画面が開きます。</p>
</body></html>
`,
  },
  {
    name: '15 比較表（td の中の ul・入れ子）',
    html: `<!doctype html>
<html><head><meta charset="utf-8"><title>比較</title></head>
<body>
<h1>二つの方式の比較</h1>
<table>
<tr><th></th><th>方式 A</th><th>方式 B</th></tr>
<tr><th>長所</th>
<td><ul><li>速い</li><li>実装が簡単</li></ul></td>
<td><ul><li>安全</li><li>拡張しやすい</li></ul></td></tr>
<tr><th>短所</th>
<td><ul><li>壊れやすい</li></ul></td>
<td><ul><li>実装が複雑</li><li>速い場合もある</li></ul></td></tr>
</table>
<p>安全を重視するなら、方式 B を選びます。</p>
</body></html>
`,
  },
  {
    name: '16 FAQ（details を並べる・同じ語の見出し）',
    html: `<!doctype html>
<html><head><meta charset="utf-8"><title>FAQ</title></head>
<body>
<h1>よくある質問</h1>
<details open><summary>料金はいつ決まりますか</summary><p>契約の時点で、確定します。</p></details>
<details><summary>解約はできますか</summary><p>いつでも、解約できます。</p></details>
<details><summary>料金は変わりますか</summary><p>変更の三十日前までに、お知らせします。</p></details>
<h2>お問い合わせ</h2>
<p>ほかの質問は、窓口まで、ご連絡ください。</p>
</body></html>
`,
  },
  {
    name: '17 html・head・body のない断片（style と script が先頭）',
    html: `<style>
.note { color: #555; }
</style>
<script>var ready = "準備ができました";</script>
<h1 id="top">断片のページ</h1>
<p class="note">タグが省略された、短い HTML です。</p>
<div class=box data-x=1>引用符のない <b>属性</b> も、読めます。</div>
<p>最後の段落。</p>
`,
  },
  {
    name: '18 大文字のタグ・属性・自己終了・属性値の中の >',
    html: `<!DOCTYPE HTML>
<HTML><HEAD><META CHARSET="utf-8"><TITLE>古い書き方</TITLE></HEAD>
<BODY BGCOLOR="#ffffff">
<H1 CLASS="Main">古い書き方のページ</H1>
<P>大文字のタグでも、<A HREF="x.html" TITLE="a > b を比べる">リンク</A>は読める。<BR/>
改行のあとの文。</P>
<IMG SRC="data:," ALT="代替の文字">
<P>属性の値に &gt; を含む例：<span title='x > y'>比べる</span>。</P>
</BODY></HTML>
`,
  },
  {
    name: '19 role=heading・h3・入れ子の section・template・noscript・canvas の代替文',
    html: `<!doctype html>
<html><head><meta charset="utf-8"><title>構造</title></head>
<body>
<main>
<h1>全体の構造</h1>
<section>
  <h2>第一章</h2>
  <section>
    <h3>第一節</h3>
    <p>第一節の本文です。</p>
  </section>
  <div role="heading" aria-level="3">第二節（role で見出し）</div>
  <p>第二節の本文です。</p>
</section>
<template><p>鋳型の中の文です。</p></template>
<noscript><p>スクリプトが無効のときの文です。</p></noscript>
<canvas id="c" width="100" height="40">キャンバスの代替の文です。</canvas>
<video controls><source src="data:,"><p>動画の代替の文です。</p></video>
<p>鋳型の外の本文です。</p>
</main>
</body></html>
`,
  },
  {
    name: '20 複合（スライド＋表＋SVG・同じ語が別の要素に）',
    html: `<!doctype html>
<html><head><meta charset="utf-8"><title>報告書</title>
<style>.kpi .num{font-weight:700}</style></head>
<body>
<h1>四半期の報告</h1>
<div class="kpi">
  <div class="num">3.2</div><div class="label">平均の待ち時間（秒）</div>
</div>
<h2>待ち時間の内訳</h2>
<table>
  <tr><td>接続</td><td>0.4</td></tr>
  <tr><td>処理</td><td>2.1</td></tr>
  <tr><td>描画</td><td>0.7</td></tr>
</table>
<svg viewBox="0 0 120 60"><text x="5" y="20">処理</text><text x="5" y="40">接続</text></svg>
<h2>対策</h2>
<ol>
  <li>処理を軽くする</li>
  <li>接続を使い回す</li>
</ol>
<p>処理を軽くすることが、いちばん効果的でした。</p>
</body></html>
`,
  },
];
