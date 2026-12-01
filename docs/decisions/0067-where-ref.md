# ADR-0067 位置の手がかり（`where`）は、出力にだけ足し、保存しない。`marked` の `Lexer` を画面と同じ設定で使う

- 日付：2026-11-29
- 種別：AI の設計の判断（0.1.9）
- 関連の機能：[F63](../features/ai-commands.md#f63-コメントの位置の手がかりwhere)・[F12](../features/versions.md)
- 決定の元：[利用者の決定](user-decisions.md)（2026-11-29：参考プロジェクト 5 件の分析 →「キーボード操作以外は全て取り入れよう」「自動の付け替えも全然入れていいよ」〔[SPEC §7 の「コメントの追従の強化：やらない」を取り消す決定。実装は次の版〕〕）。
- 一覧：[ADR の一覧](README.md)

## 決めたこと

### 出力にだけ足す

- `poll`／`pull` の `items[].anchor.where` を足す。値：`{headings: [...], block, lines: [開始, 終了], version, approx?}`。`headings`＝見出しの階層（上位から）・`block`＝その見出しの下の最上位ブロックの番号（リストは 1 ブロック。**見出しそのものへのコメントは 0**）・`lines`＝**コメントを付けた版（`createdOnVersion`）の `vN.md` の行**（1 始まり）・`version`・`approx: true`＝描画後の文字と元の Markdown の文字が違って（`**強調**`・リンク）引用が見つからないときの、ブロック全体の行。
- **保存データ・`blockHash`・`blockId` は変えない**。既存のコメントも、旧い版のコメントも、そのまま動く。
- **`where` を出さない場合**：`anchor` が null・同じ文が複数あって決められずブロックも分からない・版のファイルがない・資料が 1MB 超・解析が例外。
- 理由：AI が、資料のどこを指しているかを、`vN.md` の行で引けるようにする。保存すると、データの形・既存コメントとの互換を背負う。出力だけなら、いつでも変えられる。

### 求める場所

- `shared/where.ts`（`parseDoc`・`whereOf`）。`server/agent.ts` の `peek`（`poll`／`pull` の共通の入口）で、ページ・版ごとに 1 回だけ読む。`blockId` は、描いた DOM の順の番号なので、**使えるときだけ使う**（最初の HTML ブロックより前・`blockTag` が合う・`blockText` との Dice 係数 0.5 以上・引用がブロックに含まれる）。性能：150KB の資料を 24ms・アンカー 200 件を 26ms。`rikai.js` は +15KB。

### `marked` の `Lexer` を、画面と同じ設定で使う

- サーバーに既にある `marked` の `Lexer` を、画面と同じ設定で使う（同じ分割にする）。`$$` の中の `#` を見出しにしないため、**画面の `mathSyntax` を import する**。前付け（先頭の `---`…`---`）は、見出しにもブロックの数にも入れない。
- **依存の向きの例外**：`shared/where.ts` から `web/doc/render/mathSyntax` への import は、`shared` → `web` の向きで、通常は禁じる向き。記法の判定を 2 か所に書くと食い違うので、例外として認め、[architecture](../architecture.md) に記録した。
- **（0.1.13 の追記）依存の向きの例外は、解消した**：数式の字句解析を `shared/mathLex.ts` に移し（`matchInlineMath`・`matchBlockMath`・`createMathLexer()`。HTML も DOM も要らない。`docHasDisplay` は、モジュール変数をやめて、`createMathLexer()` のクロージャに閉じ込めた）、`web/doc/render/mathSyntax.ts` は、それを使う側になった。`shared` から `web` への import は、コメント以外、なくなった（上の項は、0.1.9 の時点の決定の記録として残す）。

## 確認

- **スナップショット比較**：0.1.8 の `rikai.js` と新しいものを、同じ操作（`new`・コメント 5 件〔同じ文 2 件・範囲・`frameMeta`・全体〕・`pull`・`status`・`apply`・`status`・`poll`）で流し、`where` を除いて、**出力が完全に一致**。実画面（Playwright）で 7 件のコメントを付け、`pull` の `where.lines` を `v1.md` の実際の行と突き合わせて、全一致。作中に、テスト（`where-blocks.test.ts`）が、アラートの印の行の扱いのずれを見つけた。

## 既知の点（残る課題）

- 最上位の HTML ブロックより後のコメントは、`blockId` が使えない（引用が 1 つだけなら、引用で出る）。AI 起点スレッドの `anchor.quote` が曖昧だと、出ない。
- **実際の Claude Code が `where` を使って動くことは、未確認**。
- 詳細：[docs/verification.md](../verification.md)
