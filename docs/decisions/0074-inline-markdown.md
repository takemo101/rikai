# ADR-0074 コメント本文の inline Markdown は、木にして `createElement` で描く（許可は 5 要素・5000 字まで）

- 日付：2026-11-29
- 種別：AI の設計の判断（0.1.11）
- 関連の機能：[F67](../features/comments.md#f67-コメント本文の-inline-markdown)・SPEC N3
- 決定の元：[利用者の決定](user-decisions.md)（2026-11-29：「入れると決まっていて、まだ未実装のものを進めてください」。コメント本文の inline Markdown は、2026-11-29 に「入れる」と決まっていた）。
- 一覧：[ADR の一覧](README.md)

## 決めたこと

- **文字列から HTML を作らない**：`web/lib/inlineMd.ts` が、文字を**木**（`Inline[]`）にして返し、`panel/InlineText.tsx` が、React の `createElement` で `strong`・`em`・`del`・`code`・`a` にする。`innerHTML`・`dangerouslySetInnerHTML` を使わない。**`PURIFY`・CSP は不変**。**N3 を言い換えた**：「HTML は解釈しない。inline の印だけを、決まった 5 つの要素にする」。
- **描くのは inline だけ**：`**太字**`・`*斜体*`・`` `code` ``・`~~取り消し~~`・`[文字](URL)`・裸の URL。**ブロック構文（見出し・箇条書き・コードブロック・引用・表）は、文字のまま**。
- **斜体は `*` だけ。`_` は斜体にしない**：`snake_case`・URL の `_` を壊さないため。
- **対象は、人のコメントの表示だけ**（`Message.tsx` の `.body.pre`）：**保存（`threads.json`）・`poll`／`pull` の本文・編集の入力欄は、元の文字のまま**。AI の返信・`Quote`・位置の表示・カードの 1 行要約（`lastSpeech`。`plainText` のまま）は不変。
- **リンクの許可は `http:`・`https:`・`mailto:` だけ**：先頭を正規表現で確かめたうえで `new URL` でも確かめる（二重）。空白・制御文字・`<>()`・バッククォートを含む URL は、リンクにしない。`rel="noopener noreferrer"`・`target="_blank"`。
- **裸の URL**：ASCII の URL の文字だけ・文末の句読点・対応のない `)`・全角文字で止める・単語の途中からは始めない・リンクの中の URL はリンクにしない。
- **悪い入力に強くする**：印の範囲は 1 行の中だけ・未閉じ・空白に挟まれた印は文字のまま・入れ子は深さ 3 まで・**5000 字超の本文は、全体が文字のまま**・閉じを探すとき失敗した位置を覚えて再走査を断つ（5000 字の悪い入力 12 種で合計約 3ms）。`` ` `` の中は、同じ長さのバッククォートで同じ行の中で閉じるものだけ。

## 確認

- 壊して確認：リンクのスキーム検査を外す（Vitest 2・e2e 2 が落ちた）・文字を HTML として入れる（Vitest 3・e2e 2）。e2e：`javascript:` の文字を実際に押しても動かない・外への通信 0（`__evil` への要求 0）・CSP 違反とページエラー 0・`threads.json`・`pull`・`poll` が元の文字・編集の入力欄が元の文字・本文のブロック ID・ハッシュが変わらない・ライト／ダークの AA・760px・560px で長い URL が折り返す。

## 既知の点（残る課題）

- `[a](https://x.com/a(b))` のような括弧を含む URL は、リンクにならない（前の部分だけが、裸の URL になる）。`file*.txt と dir*/x` のような `*` の組は、斜体になりうる（code で避けられる）。
- Safari・Firefox・IME の変換中の編集・人の目での見た目の評価は、未確認。
- 詳細：[docs/verification.md](../verification.md)
