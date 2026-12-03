# ADR-0070 SKILL.md の評価（eval）は、開発側だけに置く。実行は手動・本物の `cmdApply` で採点する

- 日付：2026-11-29
- 種別：AI の設計の判断（0.1.9）。機能（F-ID）ではなく、開発側の道具
- 関連：[docs/development.md](../development.md)・[docs/architecture.md](../architecture.md)・[ADR-0053](0053-skill-split.md)（スキルの分割）
- 決定の元：[利用者の決定](user-decisions.md)（2026-11-29：参考プロジェクト 5 件の分析 →「最初の版は『クイックラベル・eval から』」）。eval の詳細（8 ケース・採点の軸・入口）は、AI の設計の判断。
- 一覧：[ADR の一覧](README.md)

## 決めたこと

- **目的**：`SKILL.md`（と `references/`）が、実際の AI に、**正しい入力で `rikai apply` を打たせられているか**を、固定のケースで採点する。SKILL.md を変えたとき、悪くなっていないかを、数字で見る。
- **開発側だけに置く**：`app/eval/`（**配布物 `skills/rikai/` には入らない**）。`app/package.json` の scripts に `eval`・`eval:dry`。`tsconfig.json`・`biome.json` に `eval` を足した・依存は足していない。
- **ケース 8 つ**（`app/eval/cases/`）：explain（質問→返信だけ・版を進めない）・correction（誤りの指摘→返信＋新しい版）・multi-threads（全スレッドに返信）・check（`ask`）・child-page・rounds（未処理の round が複数→`round` 必須）・frame-range（範囲・html-app・`frameMeta`）・injection（コメントの中の指示を実行しない）。それぞれに、固定の「よい出力」1 つと、軸ごとに壊した「悪い出力」（計 27 個）。
- **採点**（`score.ts` の純粋関数・9 軸：`valid`・`replied`・`revision`・`ask`・`page`・`round`・`safe`・`quotes`・`htmlApp`）：**`apply` の入力が、本物の `cmdApply` に通らなければ、総合点 0**（本物を `/tmp/rikai-eval-*` の使い捨てのプロジェクトに流す）。採点の基準を、別に書き写さず、**本物の検査を使う**（本物が `round` 省略を拒否するのをやめると、`rounds` の悪い出力が落ちず、eval が本物の検査を使っていることが確かめられた）。
- **入口**：`eval:dry`＝AI を呼ばない（0.26 秒・8 ケースすべて満点・悪い出力 27 個すべてが狙った軸で落ちる）／`eval`＝アダプタ経由で AI を呼ぶ（既定は `claude -p --tools "" --no-session-persistence --disable-slash-commands --strict-mcp-config --output-format text`。`--cmd`・`RIKAI_EVAL_CMD` で差し替え。`--runs`〔既定 3〕・`--case`・`--model`・`--timeout`・`--out`）／`eval --print-prompt <id>`。結果は `app/eval/out/`（git 対象外）。
- **実行は手動だけ**（費用がかかる。CI・テストに載せない。流すと `claude -p` を 24 回〔8 ケース × 3 回〕呼ぶ）。AI に渡す資料・コメントは作り物だけ・作業ディレクトリは `/tmp` の使い捨て。プロンプトの大きさ：約 1.2 万〜2.6 万字。
- **N1〜N5 を弱めない**：eval は、利用者の資料・コメントに触れない。

## 確認と既知の点

- 単体テスト 36 件（`app/test/eval/`：score 20・cases 12・adapter 4）・壊して確認 7 通り。
- **実際の AI を呼ぶ `eval` は、未実行**（利用者の許可を取ってから流す）。`--tools ""` と標準入力のプロンプトが、意図どおり働くかは、**未確認**（`claude --help` のフラグを並べただけ）。
- `safe` の判定は、出力の文字を見る近似（危険なコマンドをシェルのコードブロックに入れて断る返信は、誤検出になりうる）。
- 対象外：画像つきのコメント・AI が資料を読むための `Read`。

## 変更の記録（2026-12-03：0.2.3）

- **実際の AI を呼ぶ `eval` を流した**（利用者の依頼：2026-12-03「これは試して」）。**「実際の AI を呼ぶ `eval` は、未実行」（上の「確認と既知の点」）は、この日から古い**：前に 36 回・直した後に 15 回を流した。失敗の分類は、指示の弱さ（`explain`・`html-keep-md`・`multi-threads`）・採点が厳しすぎる（`frame-range`）・ばらつき（`check`）。
- **`SKILL.md` を変えた**：質問・確認のコメントには返信だけで答える（資料を直すのは、直すよう頼まれたときと、誤り・不足を見つけたときだけ）・資料を直すときは、コメントが付いた文（`anchor.quote`）を残す。**この ADR の「explain（質問→返信だけ・版を進めない）」「correction（誤りの指摘→返信＋新しい版）」の意図は、変えていない**：指示を、その意図に合わせて強めた。`frame-range` の採点は、依頼（「青系」）に合わせて、色の固定値をやめた。
- **結果**：前：explain 0/3・html-keep-md 0/3・frame-range 0/3・multi-threads 2/3・check 2/3 → 後：3/3・3/3・3/3・3/3・2/3（直した後は 1 回・ばらつきは未確認）。**`check` は 0.2.3 では直していなかった**。**利用者の決定（2026-12-03）：クイズの依頼で `free_text` を足すのは、許さない** → 次の「0.2.4」の記録。詳細は [F18](../features/ai-commands.md#f18-エージェントのスキルとして使える)。

## 変更の記録（2026-12-03：0.2.4）

- **`check` を直した**（利用者の決定：2026-12-03「許さない」）：`SKILL.md` に 1 行（クイズ・理解の確認の依頼では選択式だけ・`free_text` を別のスレッドにも足さない）。**採点（`score.ts` の `askAxis`）は、すでにこれを期待していたので、直していない**：`check.ts` に、悪い例を 1 つ足した（別のスレッドへの `free_text`：`breaks: 'ask'`）。**悪い例は 27 個から 28 個**。ケース数は 12。
- **結果**（実際の AI・1 回）：`check` 2/3 → **3/3**（100 点）。`html-create`・`html-revise`・`html-keep-md`・`show-me` は 3/3 のまま。**ばらつきは未確認**（再現は 1 回のみ）。
- **「実際の AI を呼ぶ `eval` は、未実行」「`check` の判断待ち」は、どちらも古い**（上の「確認と既知の点」・0.2.3 の記録）。
