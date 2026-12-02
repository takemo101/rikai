# ADR-0082 枠の中の選択の信頼：橋は、利用者の操作（`isTrusted`）のあとの選択だけを送り、親は、枠にフォーカスがないときの `selection` を捨てる。資料の JS が、利用者の操作のあとに偽造した選択は、防げない

- 日付：2026-12-02
- 種別：AI の設計の判断（S3 で実装：ブランチ `feat/html-page`・マージ済み〔PR #88・#89〕）
- 関連の機能：[F72（完全に HTML のページ）](../features/html-page.md)・[F42](../features/html-app.md#f42-html-app-の枠から下書きのコメントを作れる)・SPEC N3
- 決定の元：[利用者の決定](user-decisions.md)（2026-12-02：コメントは文字列にも付く、の選択と、段階 S2〜S7 の実装の依頼）。[ADR-0079](0079-html-page-isolated-frame.md) の「既知の点」（枠のコードは、偽の `selection` で `ActionBar` を出せる）に対する、S3 での対応。
- 一覧：[ADR の一覧](README.md)
- 関連の ADR：[ADR-0079](0079-html-page-isolated-frame.md)・[ADR-0081](0081-html-page-comments-on-text-model.md)・[ADR-0025](0025-reveal-invisible-chars.md)

## 決めたこと

- **枠の橋は、利用者が選んだ選択だけを `selection` として送る**（`server/appframe-page-bridge.ts`）：信頼できる（`isTrusted`）pointerup・keyup の時点の選択（両端のノードと位置）を覚え、いまの選択が、それと同じときだけ送る。次は送らない：
  - 資料の JS が作った選択
  - 利用者の操作のあとに、資料の JS が変えた選択
  - ドラッグの途中（pointerup の前）の選択
  - 資料の JS が送った偽の pointerup・keyup のあとの選択（`isTrusted` は、スクリプトが作ったイベントでは偽になる）

  選びが外れた（`{ none: true }`）は、前に `selection` を送っていたときだけ送る。
- **親は、枠にフォーカスがないときの `selection` を捨てる**（`web/htmlpage/pageComments.ts` の `onSelection`）：`document.activeElement !== iframe` なら、バーを出さない。検査（`parsePageSel`：余分なキーの拒否・`rev`・引用が文字の索引と合うこと）を通ったあとの、追加の検査。頻度の上限も付ける（`PAGE_SELECTION_RATE`）。
- **見えない文字は、コメントの本文にしない**：枠から来た引用は、`reveal` で見える形にしてから使う（[ADR-0025](0025-reveal-invisible-chars.md)・`revealWithMap`）。
- **コメントになるのは、利用者が「コメント」を押して、文を書いて送ったときだけ**。入力欄には、引用が見える。

## 理由

- 枠の中の JS は非信頼（N3）。選択を送る橋の検査だけに頼ると、資料の JS が、橋を使わず、`selection` を偽造できる（`pageComments.ts` の先頭の記述）。親にも、検査（フォーカス）を置く。
- 利用者がまだ枠を操作していない間に、偽の選択でバーが出ると、利用者が選んだように見える。バーを出すのを、利用者の操作のあとに限る。

## 採らなかった案

報告に、検討したほかの案の記録は、ない（この ADR に、推測は書かない）。

## 確認

実際の Chrome の e2e（`e2e/page-comments.spec.ts` の「偽の選択」。S3 の担当の報告）：資料の JS が作った選択も、橋を使わずに送った偽の `selection`（検査に通る形・`rev` を順に試す）も、利用者の操作なしには、バーが出ない。**対照**：利用者が枠の中を押した（フォーカスが枠に移る）あとは、同じ偽造が通る（下の限界）。

Vitest（担当の報告）：橋の信頼ゲート（`isTrusted` つきのイベントの道具は `test/support/trusted-event.ts`）。壊して確かめた：フォーカスのゲートを外すと、対応するテストが落ちた。橋の既存のテスト 2 ファイル（`test/server/appframe-page-bridge.test.ts`・`test/shared/where-html-harness.ts`）の、選択の擬似を、利用者の操作つきに変えた。

## 既知の点（残る課題）

- **利用者が枠を操作した（フォーカスが枠に移った）あとに、資料の JS が偽造した選択は、通る**（S3 の e2e の対照ケースで示した）。バーが出うる。コメントになるのは、利用者が押して書いて送ったときだけで、入力欄には引用が見える。
- そのほかの枠 → 親のメッセージ（`located`・`probed`・`hit`・`page-doc`）は、フォーカスでは守っていない。形・`rev`・`id` の検査と頻度の上限で受ける（S3 の Vitest：偽の `rev`・偽の `tid`・巨大な入力・洪水・古い `located`・`__proto__` は捨てる）。
- 枠の中を選ぶ操作は、Playwright 上のマウス操作でのみ確認した（実際の人の操作は未確認）。ほかのブラウザ・OS は未確認。
