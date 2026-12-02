# ADR-0080 `SCHEMA` 2：HTML ページのあるトピックだけを版 2 で保存する。HTML ページのないトピックは、版 1 のまま 1 バイトも変えない。古い rikai は、409 で断る

- 日付：2026-12-02
- 種別：AI の設計の判断（S1 で実装：ブランチ `feat/html-page`・マージ済み〔PR #88・#89〕）
- 関連の機能：[F72（完全に HTML のページ）](../features/html-page.md)・SPEC N7（データの形の版）・N4
- 決定の元：[利用者の決定](user-decisions.md)（2026-12-02：HTML ページの設計の 10 の質問への判断。6 番「`SCHEMA`」は、**HTML ページのあるトピックだけ 2**〔ないトピックは 1 のまま〕の推奨を採用した）。
- 一覧：[ADR の一覧](README.md)
- 関連の ADR：[ADR-0079](0079-html-page-isolated-frame.md)（HTML ページを、隔離した枠に入れる）

## 決めたこと

- **`SCHEMA` を 1 → 2 にする**（`app/src/server/store.ts`）。形の変わり目は、`pages[id].kind: 'html'` と、版のファイルが `pages/<id>/vN.html` になること。
- **`saveMeta` が書く版は `schemaFor(meta)`**：いまの版（読めた版。整数でなければ 1）と、内容が必要とする版（**`kind: 'html'` のページが 1 つでもあれば 2、なければ 1**）の**大きい方**。コードは、版を下げない。
- **Markdown のページだけのトピックは、版 1 のまま**：`meta.json` に `kind` も `schema: 2` も出ない。S1 の担当の報告：同じ操作（`new`・コメント・`submit`・`pull`・`apply`・`status`）を、基準の `rikai.js` と新しい `rikai.js` で流して（時刻とルートの文字列を正規化）、`meta.json`・`threads.json`・ページ・round・出力すべてが同じだった。Vitest でも、`schema` が 1 のままであることと、`kind` が出ないことを固定した。
- **古い rikai（版 1 まで）が、版 2 のトピックを開くと、既存の 409 になる**：「このトピックは、この rikai が読めない新しい形式（データの版 2）です。…新しい rikai に更新してください」（`loadMeta`。`isSupported` は `1 ≤ 版 ≤ SCHEMA`）。S1 の担当の報告：基準の `rikai.js`（古い rikai）で実測すると、版 2 のトピックは `status`・`apply`・`pull` のどれも、この 409 になった。
- **読み替える移行は、足していない**：版のない古い形は、版 1 として読む（既存）。新しい形は、省略できる `kind` を足しただけ（省略は `md`）。

## 理由

- **既存のトピックを、変えない**：全部のトピックを 2 に上げると、HTML ページを使わない利用者のトピックまで、古い rikai で読めなくなる。HTML ページのあるトピックだけを上げれば、影響は、HTML ページを使った利用者に限る。
- **古い rikai が、読めない形を、黙って壊さない（N4・「明示的な失敗」）**：`kind` を知らない古い rikai は、`vN.html` を知らず、`vN.md` を探す。版を上げずにおくと、古い rikai が html ページのあるトピックを開いたとき、ENOENT の分かりにくいエラーになる（設計書の記述）。版を上げておけば、既存の 409 で、「新しい rikai に更新してください」と案内される。

## 採らなかった案

- **全トピックを 2 にする**：上のとおり、HTML ページを使わないトピックまで、古い rikai で読めなくなる。「md のトピックの `meta.json` は 1 バイトも変えない」を守れない。
- **`SCHEMA` を 1 のままにする**：上のとおり、古い rikai の失敗が、更新の案内にならず、ENOENT になる（設計書の記述。実測はしていない）。

## 確認

- Vitest（`app/test/server/htmlpage.test.ts`・`store.test.ts`）：`schemaFor`（HTML のページがあれば 2・なければ 1・いまの版より下げない・不正な `schema` は 1・`pages` がなくても投げない）・`isSupported`（2 は可・3 は不可）・Markdown だけのトピックの `schema` が 1・HTML のページができたトピックが 2。
- S1 の担当の報告：壊して確認（`schemaFor` の `max` を外す、ほか 2 つを同時に入れて 14 件が落ち、元に戻して全件通った）。
- 実際の古い rikai の画面・ほかの経路（`rikai watch` など）での 409 は、未確認。

## 既知の点（残る課題）

- **一度 2 になったトピックは、コードでは 1 に戻らない**（`schemaFor` は下げない）。
- 古い rikai の 409 の文言の「版 ${SCHEMA} までです」は、その rikai の `SCHEMA` で変わる（今回の変更では、古い rikai の文言は変わらない）。
- [docs/development.md](../development.md) の「`SCHEMA`（いまは 1）」の記述は、版 2 への更新が要る（S1 の担当の指摘。その文書の持ち主が直す）。
