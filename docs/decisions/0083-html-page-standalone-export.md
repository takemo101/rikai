# ADR-0083 HTML ページの書き出しに「ページそのもの」を足す：隔離を CSP の `<meta>` に置き換え、外観のスクリプトは `<head>` の先頭付近に置き、`<meta refresh>`・`<base>`・`<link>`・`<script src>` は書き出さない

- 日付：2026-12-02
- 種別：AI の設計の判断（0.2.1・PR #89：PR #88〔F72・0.2.0〕の上に積む）
- 関連の機能：[F72（完全に HTML のページ）](../features/html-page.md#s6-の続きページそのものの書き出し021入った)・[F71](../features/versions.md#f71-html-を保存)・[F28](../features/html-app.md#f28-資料に実行できる枠-html-app-を書ける)・SPEC N3
- 決定の元：[利用者の決定](user-decisions.md)（2026-12-02：「HTML でエクスポートした時は流石に iframe でなくてもいいんじゃないの？」→ 案 (1) 隔離したまま・(2) もう 1 つ足す・(3) 置き換え、を示し、利用者の選択は「2 で進めてみて」）。隔離の置き換え方・除くものは、AI が決めた。
- 一覧：[ADR の一覧](README.md)
- 関連の ADR：[ADR-0079](0079-html-page-isolated-frame.md)（HTML ページは隔離した枠。**その「書き出し（F71）も、隔離した `iframe` のまま」は、「隔離した枠で保存」だけの話になる**）・[ADR-0078](0078-html-export.md)（HTML を保存）

## 決めたこと

- **書き出しは 2 種類にする**（利用者の選択 (2)）：「隔離した枠で保存」（既定。従来どおり）と、「ページそのものを保存」（0.2.1。`iframe`・`srcdoc` で包まず、書き出した文書そのもの）。入口は、**HTML のページだけ、メニュー**（`layout/SaveHtml.tsx`）：上のバーはアイコンだけのボタンで埋まっていて、似た絵を 3 つ目に足すと区別できないため。メニューなら、項目に名前と説明を付けられ、バーの幅（26px）は変わらない。「HTML のソースを保存」（元の `vN.html`）は別のボタンのまま。Markdown ページの「HTML を保存」は、メニューにならず、押すとすぐ保存する（従来どおり）。
- **「ページそのもの」は、隔離を、CSP の `<meta>` に置き換える**：書き出しは、`APP_CSP` から `sandbox`・`frame-ancestors`・`report-uri` を除いたもの（`metaCsp(APP_CSP)`）を `<meta http-equiv="Content-Security-Policy">` で置く。**`sandbox` と `frame-ancestors` は、`<meta>` では効かない**ので、**隔離はない**：資料の JS は、書き出した文書そのもの（`file://`）で動く。止まるのは通信（`fetch`・XHR・画像・外部スクリプト・CSS など）だけ。サーバーの `APP_CSP` の値は、1 文字も変えない（`shared/htmlapp-csp.ts` へ移しただけ）。
- **CSP の `<meta>` は、`<head>` の最初の子**に置く（文字コードは 2 番目）：資料が `<head>` の先頭を消しても効力が残ることを、実測した（下の「確認」）。
- **外観のスクリプトを、文書の末尾でなく、`<head>` の先頭付近（3 番目）に置く**：資料の CSS（`:root[data-theme=dark]`）と、資料のスクリプトが読む `data-theme` が、最初の描画から正しくなるため。外観のボタンは `<body>` の最後。土台（`BASE_STYLE`）は、画面の枠と同じものを `shared/htmlapp-theme.ts` から共有する。
- **配色への対応を示さないページ（自分で全部書いたもの）には、土台・スクリプト・ボタンのどれも入れない**（画面の枠・隔離した枠の書き出しと同じく、いつもライト）。
- **書き出しから、`<meta http-equiv=refresh>`・`<base>`・`<link>`・`<script src>` を除く**（資料が書いていても）：
  - `<meta refresh>`：CSP で止まらない。画面では、`frame-src` が枠の移動を止めているので、書き出しも合わせた。
  - `<base>`：CSP の `base-uri 'none'` で無効になる。
  - `<link>`・`<script src>`：CSP は止めるが、**CSP を守らない環境**（メールの表示・簡易な閲覧ソフト）に渡ったとき、外へ読みに行かないようにするため。
  - 外の画像・`url()`・`@import`・`<iframe src>` は取り除かない（CSP が止める）。資料自身の CSP の `<meta>` は残す（ポリシーは交差するので、資料は緩められない）。
- **書き出した文字列を再解釈して検査する（`auditStandaloneExport`）。通らなければ書き出さない**：CSP の `<meta>`・文字コード・外観のスクリプト（定数との完全一致で 1 つだけ）・土台・ボタンの位置と中身・除いたものがないこと。シリアライズ→再解釈で DOM が変わる形は拒む。資料自身の `<script>`・属性・CSS は、検査しない。
- **ファイル名は `<topic>-<page>-v<版>-page.html`**：元のソース（`…-v1.html`）・隔離した枠（`…-export.html`）と重ならない。

## 理由

- **利用者の依頼**：隔離した枠の書き出しでは、`100vh` のスライドが、枠が 30080px まで伸びて中身が出ない（実測）。ページそのものなら、窓の高さどおりに出る（4 節で、文書の高さ＝4×窓の高さ。幅 375／760／1280 で一致）。
- **隔離の代わりになるのは、通信を止めること**：資料の JS が動く場所は変わるが、外へ出る道のほとんどは、CSP の `<meta>` で止まる（実測は下の「確認」）。
- **`<meta>` に置いた CSP は、資料に消されても効いた**ので、`<head>` の先頭に置けば、資料が先頭の子を消しても、効力が残る（実測）。
- **外観のスクリプトを先頭付近に置く**と、最初の描画の前に `data-theme` が決まるので、ダークで、ライトの一瞬のちらつきが出にくい [INFERENCE]。e2e では、資料の CSS と資料のスクリプトが読む `data-theme` が、最初の描画から正しいことを確認した。
- **既定は隔離した枠のまま**：メニューの 1 つ目（焦点が最初に行く）が「隔離した枠で保存（既定・安全）」で、「ページそのものを保存（共有向け）」は 2 つ目。

## 採らなかった案

- **(3) 隔離した枠を、ページそのものに置き換える**：利用者に示した案の 1 つ。利用者の選択は (2) だったので、採らなかった（利用者の決定）。**隔離はなくなる**ので、2 種類を残した。
- **(1) 隔離したまま**：利用者に示した案の 1 つ。`100vh` のスライドが出ない問題が残る。
- **資料の素の `vN.html` を、そのまま配る**：**AI の判断（試していない）**：資料が使う色の変数（`var(--color-*)`）は、画面の枠の側が土台（`BASE_STYLE`）と橋で与えるので、素の `vN.html` では、変数が定義されず、色が崩れる。CSP の `<meta>` もない（通信が止まらない）。
- **外観のスクリプトを、文書の末尾に置く**：当初の依頼は「文書の末尾」だった。資料の CSS と資料のスクリプトが読む `data-theme` を、最初の描画から正しくするため、`<head>` の先頭付近に変えた（担当の報告。上の「理由」）。

## 影響

- **N3 の「隔離」は、この書き出しには効かない**：隔離した枠の書き出し（既定）にだけ効く。SPEC N3 の「画面の中では、スクリプトを実行しない」は、書き出した文書には及ばない（書き出した文書は、画面の外）。
- **共有**：`BASE_STYLE`（`server/appframe-bridge.ts` → `shared/htmlapp-theme.ts`）と `APP_CSP`（`server/app.ts` → `shared/htmlapp-csp.ts`）が `shared/` に移った。`HOST_CSP`・`HOST_SCRIPT` は変えていない。
- **サーバー・API・`.rikai/` のデータの形は変えない**（書き出しは、ブラウザの中で作る）。
- **止められないもの**：`location`・リンク・`window.open` による移動とポップアップ・先読みの一部・`localStorage` の共有（`file://` では、別のファイルからも読めた：実測）・WebRTC。

## 確認

実装の状態と確認の範囲は、[docs/status.md](../status.md)・[docs/verification.md](../verification.md)（この ADR には、観測の詳細を複製しない）。担当の報告（実際の Chrome 150）：

- 資料の JS が `document.head.firstChild.remove()` で CSP の `<meta>` を消したあとも、`fetch`・画像・外部スクリプトは止まった。`head` を差し替えた場合・`document.open()`＋`write()` でも同様。緩める `<meta>` を足しても、止まったまま。
- 外の `fetch`・XHR・画像・音声・動画・`sendBeacon`・WebSocket・EventSource・外部スクリプト・`import()`・`rel=prefetch|preload|modulepreload`・CSS・`@import`・`url()`・`srcdoc` のフレーム・`object`/`embed`・`ping`・Worker・`<base>` は、要求 0・接続 0・違反報告ありだった。
- 壊して確認：CSP から `default-src`・`connect-src` を落とすと unit 2 件・e2e 2 件が落ちた（`connect-src` だけでは、`default-src 'none'` が補うので落ちない）。CSP を `<head>` の最初の子にしないと unit 31 件が落ちた。外観のスクリプトの完全一致の検査を外すと unit 3 件、refresh・base・link・`script src` を除かないと unit 4 件が落ちた。
- 担当の複製：Vitest 2067 件（182 ファイル）・e2e 全体 848 件が通った（約 6 分・1 回）。親の作業ツリー：Vitest 2067 件・lint 0・typecheck・build 成功・`rikai 0.2.1`。書き出し関係の e2e（`html-page-standalone`・`html-page-export`・`save-html*`・`export*`）85 件が全部通った（1 回・`workers: 4`・失敗 0）。**全体の e2e は、この追加のあと、親の作業ツリーでは流していない**。

## 既知の点（残る課題）

- **`<link rel=prerender>` は、`APP_CSP` で止まらない**（Chrome 150 の実測。**画面の枠・隔離した枠の書き出しにも既存**：F28 から。`prefetch-src 'none'` を足しても止まらない）。JS が作る外 URL の `iframe`・`form.submit()` は、要求は出ないが TCP 接続が 1 本開く。SPEC N3 に関わる。**この ADR では対処しない**：[SPEC §7 の未決事項](../../SPEC.md#7-未決事項)（利用者の判断待ち）。
- **資料自身の `<script>`・属性・CSS は、検査しない**（書き出した文書の中で、資料の JS が動く）。
- 配色に対応するページに入る土台は、`body{padding:12px}` を含むので、`100vh` の節が窓に正確に揃うのは、資料が `body{padding:0}` を自分で書いたとき（書かなければ 12px ずれる）。
- 外観のボタンは 32px で、既存の書き出しの `rk-theme`（36px）より小さい（ページを覆わない大きさを優先）。
- 未確認：Chrome 150 以外のブラウザ・Windows・`file://` の `localStorage` 共有と prerender の挙動（Chrome 150 だけの実測）・WebRTC の STUN 通信（実測していない）・実際のスクリーンリーダーの読み上げ。
