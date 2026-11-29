# ADR-0072 AI の進捗メッセージは、保存せず、既存の SSE の `changed` と `aiNote` で届ける

- 日付：2026-11-29
- 種別：AI の設計の判断（0.1.11）
- 関連の機能：[F68](../features/ai-commands.md#f68-ai-の進捗メッセージrikai-progress)・[F56](../features/region-element.md#f56-コメントの印を隠せる)・[F7](../features/ai-commands.md#f7-ai-が届いたものを読める)
- 決定の元：[利用者の決定](user-decisions.md)（2026-11-29：「入れると決まっていて、まだ未実装のものを進めてください」。進捗メッセージ `rikai progress` は、2026-11-29 に「入れる」と決まっていた）。
- 一覧：[ADR の一覧](README.md)

## 決めたこと

- **保存しない**：進捗メッセージは、サーバーの**メモリ**（`server/progressBoard.ts`）だけ。`.rikai/` には書かない（N4 の対象外）。再起動で消える。理由：一時の「いま何をしているか」で、残す価値がなく、書き込みを増やさない（書く場所を `mutate` の中だけに保つ：[ADR-0077](0077-write-discipline-test.md)）。
- **入口は HTTP**：`POST /api/progress`・`POST /api/progress/clear`。既存の `/api/` の入口の検査（Host・Origin・合言葉）を、そのまま通る。**サーバーが動いていないときは、CLI は起動せず**、`{ok:true, shown:false, message}` を返す（見る人がいない）。
- **新しいイベントを作らない**：出入りのたびに、既存の SSE の `changed {topics:true}` を出す（`ChangeFeed.publish(e)` を足した）。画面は、`GET /api/topics` の項目に付く `aiNote` を読む。`SharedWorker` を変えない・SSE が使えないときの 1.5 秒ごとの取得でも動く。
- **書式の検査は、2 つの境界で 1 度ずつ**：CLI（サーバーが止まっていても断る）とサーバー（HTTP の境界）。`shared/progressMsg.ts` の `normProgress`（60 字以内・コードポイントで数える）。**超えたら、切り詰めず、断る**（AI が、書き直す）。制御文字・U+2028／2029・向きを偽装できる双方向制御・改行・空は断る。
- **消える条件は 5 つ**：次の `progress` で置き換わる・**`apply` が成功した**（CLI が `clear` を呼ぶ。検査で失敗した `apply` では消えない・`clear` が失敗しても `apply` は成功のまま、標準エラーに 1 行）・トピックの終了（`/api/end`。終了したトピックへの `progress` は 409）・**5 分**（`PROGRESS_TTL_MS`。`apply` が来ないまま、AI が止まっても、古い 1 行を出し続けない）・サーバーの再起動。
- **画面**：`layout/AiProgress.tsx`・`TopBar` の `#top-status` の先頭。React の文字（`innerHTML` なし）・長ければ省略（全文は `title`）・見ているトピックの文だけ。`role="status"`・`aria-live="polite"`：読み上げは、前から 6 秒以上あけ、最新の文だけ・同じ文は読み直さない・消えたらすぐ空。**印を隠す（F56）のときも出す**（本文の印ではなく、状態の表示）。
- **700px 以下では、見える進捗を出さない**（読み上げの領域は残す）。実測：561〜700px で題が 50px 以下に潰れ、420px 以下では状態の札が「AI に送る」に重なった。**保守的な選択**で、**利用者の確認事項**（[user-decisions](user-decisions.md)）。
- **AI への指示**：`SKILL.md` §4 に「長い修正のときだけ使う。短いときは使わない。秘密・個人情報・コメントの引用を書かない」。

## 確認

- 実測：760px で重ならず `scrollWidth` 760・1360px で最大 340px で省略・本文の位置・幅は、進捗の有無で変わらない・上のバーの 5 つの部品の位置・大きさは、出る前と一致。壊して確認 7 通り。

## 既知の点（残る課題）

- 実際の Claude Code が、`SKILL.md` の指示で `progress` を自発的に使うかは未確認（`eval` 未実行）。SSE が使えない環境の実機は未確認。
- `apply` の `clear` に、localhost の HTTP を 1 回足した（サーバーが止まっていれば、`pid` の確認だけで戻る）。
- 詳細：[docs/verification.md](../verification.md)
