# ADR-0084 `<link rel=prerender>` の外への `GET` を、許容する（`APP_CSP` は変えない）

- 日付：2026-12-03
- 種別：AI の設計の判断の記録（判断の元は、利用者の決定）
- 関連の機能：[F28](../features/html-app.md#f28-資料に実行できる枠-html-app-を書ける)・[F72（完全に HTML のページ）](../features/html-page.md)・[F71](../features/versions.md#f71-html-を保存)・SPEC N3
- 決定の元：[利用者の決定](user-decisions.md)（2026-12-03：「許容でもいいんじゃない」。SPEC §7 の未決事項への回答）
- 一覧：[ADR の一覧](README.md)
- 関連の ADR：[ADR-0083](0083-html-page-standalone-export.md)（この漏れを実測して、未決事項にした）

## 決めたこと

- **`<link rel=prerender>` による、外のサーバーへの `GET` を、許容する**。`APP_CSP`・枠の配信・書き出しは、変えない（コードの変更なし）。
- **SPEC N3 の「外への通信を止める」は、この先読みを除く**（許容した例外。N3 に 1 文足した）。ほかの外への通信（`fetch`・XHR・画像・音声・動画・`sendBeacon`・WebSocket・EventSource・外部スクリプト・`import()`・`rel=prefetch|preload|modulepreload`・CSS・`@import`・`url()`・`srcdoc` のフレーム・`object`/`embed`・`ping`・Worker・`<base>`）は、これまでどおり止める（要求 0・接続 0・違反報告あり：[ADR-0083](0083-html-page-standalone-export.md) の実測）。

## 事実（実測と既存の記録）

- Chrome 150 の実測：`<link rel=prerender>`（静的でも JS が作っても）は、外のサーバーへ `GET` が届く。`prefetch-src 'none'` を足しても止まらない。
- **画面の枠にも既存**（F28 から）：画面の枠の中でも `GET /js-prerender` が出た。`APP_CSP` 自体の穴で、0.2.1 の変更とは無関係。
- 0.2.0 の隔離した枠の書き出し（0.2.1 で廃止）でも、同じ漏れを実測した。Markdown のページの書き出し（F71）の `html-app` の枠は、同じ `APP_CSP` から作った CSP の `<meta>` を使うが、**その枠では実測していない** [INFERENCE]。
- JS が作る外 URL の `iframe`・`form.submit()` は、要求は出ないが、TCP 接続が 1 本開く（同じ実測）。
- 未確認：Chrome 150 以外のブラウザ・Windows。

## 理由

- 資料の JavaScript は、資料の内容を URL に載せて、外へ送れる。ただし、**rikai の合言葉・コメント・`.rikai/` の、ほかのデータは、枠から読めない**（枠は `sandbox="allow-scripts"`・`allow-same-origin` なし）。
- 起きるのは、**AI が敵対的な資料を書く場合だけ**（利用者の資料を、AI が書く運用）。
- **JS が作る `<link>` は、止められない**ので、静的な `<link>` を除いても、完全には塞げない。

## 採らなかった案

- **配信時に、静的な `<link>` を除く**：JS が作る `<link>` は止められないので、完全ではない。変えると、資料の見た目・動作の既存の挙動に触れる（利用者の資料に、静的な `<link>` を使うものがあるかは、未確認）。
- **何もしない（どこにも書かない）**：N3 の「外への通信を止める」が、実際より強く読める。**例外として、SPEC N3 と、各機能の文書に明記する**ことにした。

## 影響

- SPEC N3 に、許容した例外を 1 文足した。SPEC §7 の `<link rel=prerender>` の行は、未決から外し、[利用者の決定](user-decisions.md)へ移した。
- [F28](../features/html-app.md#f28-資料に実行できる枠-html-app-を書ける)・[html-page.md](../features/html-page.md)・[ADR-0083](0083-html-page-standalone-export.md) の「止められないもの」「残る限界」は、「許容した」に直した。
- この許容は、AI が敵対的でない前提に依る。前提を変える（たとえば、他人が書いた資料を、そのまま開く運用）ときは、再検討する。
