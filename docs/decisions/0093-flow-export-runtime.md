# ADR-0093 フローの HTML の書き出しは、固定の定数スクリプト 1 つ＋子ページを書き出し時に埋め込む（動く 1 枚の文書）：CSP の `script-src` はそのハッシュだけ

> **→ 「右（狭い窓は下）の面」で子ページを見せる記述は、[ADR-0094](0094-flow-detail-modal.md) と FlowExport3（2026-12-15）で変更した**：書き出しは、**モーダル**で子ページを見せ、**外観（自動｜ライト｜ダーク）を選べる**ようになった（下の「変更の記録」）。他の決定（定数スクリプト 1 つ・CSP のハッシュ・検査の完全一致）は、そのまま。

- 日付：2026-12-15
- 種別：AI の設計の判断（F77 の FlowExport2 で実装：ブランチ `feat/flow`・版 0.4.0）
- 関連の機能：[F77（フローモード）](../features/flow.md#8-書き出し)・[F71](../features/versions.md#f71-html-を保存)・[F73](../features/slides.md)（スライドの書き出し）
- 決定の元：[利用者の決定](user-decisions.md)（2026-12-15：「HTML でダウンロードしたときも、全画面で拡大縮小でき、カードを選ぶと Markdown ページが見える作りに」）
- 一覧：[ADR の一覧](README.md)
- 関連の ADR：[ADR-0090](0090-flow-page-kind.md)（FL4 の「スクリプトなし」を、この ADR で変更した）・[ADR-0083](0083-html-page-standalone-export.md)（ページそのものの書き出し：CSP の `<meta>`）・[ADR-0078](0078-html-export.md)（Markdown の書き出し）

## 決めたこと

- **フローの「HTML を保存」は、拡大縮小でき、カードを選ぶと子ページ（Markdown）が見える、動く 1 枚の文書にする**。書き出した文書に入るスクリプトは、**固定の定数 1 つだけ**（`exportFlowScript.ts` の `STANDALONE_FLOW_SCRIPT`）。**AI の文字（カードの題・あらすじ・子ページ）を、1 字も含まない**。通信しない・`eval` しない・外部の参照なし・`innerHTML` なし（DOM は、属性・class・`textContent`・`createElement` だけ）。役目は、全画面の図の拡大縮小・移動（画面の `FlowCanvas` と同じ操作・規則）と、カードの選択（画面と同じ印）・右（狭い窓は下）の面に、選んだカードの子ページを出すこと・`#card=<id>`・Esc。
- **子ページは、書き出し時に、各カードの `page` の最新の版を取り、標準の書き出し（Markdown）と同じ手順で描いて、DOM として埋め込む**（`exportFlowPages.ts`：`mdToFragment`〔`PURIFY`〕→ 図・数式を描く → 画像を `data:` に。`exportPage.ts` から取り出した `renderBody` を共有する）。**`<script>` のデータの島（`application/json`）は使わない**。`page:<id>` のリンクは、その `id` が、このフローのカードの `page` なら `#card=<カードの id>`、そうでなければ文字だけ（外へのリンクも文字だけ）。実行できる枠（html-app）・Markdown でないページは、含めない（代わりの文字・注記）。
- **CSP の `<meta>` は、そのスクリプトの SHA-256 だけに、スクリプトの実行を許す**：`default-src 'none'; script-src 'sha256-<定数スクリプトのハッシュ>'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'`。**あとから足されたスクリプト・イベント属性は、ブラウザが動かさない**（書き換えた文書で、実際に確かめた）。
- **検査 `auditFlowExport` は、スライドの書き出し（`auditStandaloneExport`）と同じ流儀で、作り直した**：**フローの領域**（操作帯・図・面の枠・線の一覧）は、書き出しと**同じ関数で要素を作り直して、`outerHTML` で完全一致**を求める（位置・大きさの数値だけ、文書から読む）。**子ページの領域**は、禁止の表（スクリプト・フレーム・フォーム・ボタン・`<link>`・`<base>`・`<object>`・`on*`・`javascript:`・外への `href`／`src`／`url()`・`@import` など）で調べ、**図・数式の外は `PURIFY` を、もう一度通して、何も取り除かれないこと**・数式の中は `sanitizeMath` を、もう一度通して、同じになることを求める。`<head>` の子は、決まった 8 つだけ（スクリプトは、属性なし・定数と完全一致・文書に 1 つだけ）。説明文に、文書の中身（題・文・子ページ）を入れない（N6）。
- **上限と失敗**：子ページは 50 ページ・本文の合計 5MB。**超えた分は含めず**（カードの順に詰める）、面に注記・トーストで知らせる。**子ページが 1 つでも取れなければ、保存しない**（`ExportError`：成功に見える代用品を作らない）。
- **スクリプトが動かないとき**：図は、スクロールで見られ、子ページは、図の下に全部並ぶ（`rk-js` が付かない：CSS だけ）。
- **見た目は、画面の `flow/flow.css` を `?raw` で、そのまま入れる**（`<style id="rk-flow-style">`。値を手で写さない）。トークン・本文・数式のフォントだけは、画面に読み込んだ CSS から、書き出し時に取る（`pruneCss`）。**倍率・密度の式は、画面の純粋関数（`focus/zoom.ts`・`flow/viewport.ts`）と同じ**で、**パリティ試験**（`export-flow-script.test.ts`）が、スクリプトの式を実行して、画面の関数と答えを突き合わせる。手で持つ追従の場所は、矢じりの大きさ `ARROW_SIZE` 12 の 1 か所だけ。

## 理由

- **利用者の依頼**：書き出した HTML でも、全画面で拡大縮小でき、カードを選ぶと Markdown のページが見えること。静的な文書（FL4）では、カードの子ページが見えず、図も縮小できなかった。
- **スライドの書き出しの先例**：`STANDALONE_DECK_SCRIPT`（固定の定数のスクリプト）と `auditStandaloneExport`（定数との完全一致）で、動く書き出しを、すでに安全に作っている。同じ流儀に乗せた。
- **AI の文字は、データとして入れる**：スクリプトは、AI の文字を含まない定数で、AI の文字（子ページ）は、DOM（検査済み・無害化済み）として入る。スクリプトが、文字を HTML として組み立てない（`textContent` だけ）。
- **CSP のハッシュ**：検査をすり抜けた足されたスクリプトも、ブラウザが動かさない（多重防御）。スライドの先例の `HOST_CSP` は `script-src` を書かない：ここでは、より厳しくした。
- **監査は、完全一致と、再 PURIFY**：書き出しの手順の外で足されたものを、見つけられる。

## 採らなかった案

- **スクリプトなしのまま**（FL4）：利用者の依頼に応えられない（拡大縮小・カードの選択・子ページが、見られない）。
- **子ページを、別ファイルに書き出し、リンクにする**：「1 つで完結する文書」でなくなる（ファイルを、まとめて持ち運ぶ・zip が要る）。書き出した文書から、別ファイルへ移る道を作る。
- **画面で見るだけ**（書き出しは、静的な図のまま）：依頼の「HTML でダウンロードしたとき」に応えない。
- **子ページを `<script type="application/json">` のデータの島で持つ**：スクリプトが、文字から DOM を作ることになり、`innerHTML` を避けにくい。DOM として入れ、検査は、書き出した文書そのものに対して行う。
- **見た目の CSS を、書き出し用に手で写す**：画面の見た目の変更に、追従できない。`?raw` で共有した。

## 影響

- **SPEC N3 の補足**：**書き出した文書に入るのは、固定のスクリプトと、データとして入れた子ページだけ**。AI の文字はスクリプトにならず、CSP が実行を縛る。**画面の中で動く AI のコードは、増えない**（N3 の例外も、増えない）。
- **共通ファイル**：`vitest.config.ts`・`vitest.web.config.ts` に `css: { include: [/flow\.css\?raw$/] }`（vitest は、既定で CSS を空にするため）・`exportPage.ts` から `renderBody` を取り出した（`exportHtml` の出力は変わらない：`export-golden`〔Markdown・HTML ページの SHA-256〕が通る）・`lib/messages.ts` に `flowHtmlSaved`。
- **画面の契約**：書き出しが依存する、画面のクラス・属性（`.flowvp[data-lod][data-sel]`・`.fc`〔`sel`・`rel`〕・`g.fe`〔`fe-rel`・`fe-back`〕・`--fr` ほか）を変えると、検査・パリティ試験が落ちる。`flow.css` に外部の `url()`・`@import` を入れない。
- **FlowUx への追従**：`edgePath(points, direction)` と `isBackEdge`・題 15px・あらすじ 12.5px の「題は 2 行まで」の上限（`e2e/flow-export.spec.ts`）。

## 確認

- **Vitest（担当の報告）**：関係する 86 ファイル・992 件が通った。`export-flow.test.ts` は 118 件（FL4 の壊した文書 44 種に、スクリプトの書き換え・足したスクリプト・CSP の書き換え・子ページの `<script>`／`onerror`／`javascript:`／`<a href=外>` などを足した）。**子ページ検査を外して実行し、関連する 25 件が落ちることを確かめた**。
- **e2e（担当の報告）**：`flow-export.spec.ts` 20 件・既存の保存系 5 ファイル（`save-html-md`・`-host`・`-toc`・`-zip`・`html-page-standalone`）68 件が通った。書き換えた文書で、CSP が足されたスクリプトを止めること・50 ページ超（53 ページ）で含めず注記が出ること・スクリプトなしの見え方・ライト・ダーク・狭い窓を、確かめた。
- **独立レビュー（安全性）を受けた**（2026-12-15。担当 FlowExportSec。**読解による判断で、実行はしていない**：使えたのは読み取りの道具だけで、node を動かせなかった）。**結論：マージ可。High・Medium はなし。Low 4 件・Info 5 件**。文書に入る AI の文字は、すべて `textContent`・`setAttribute` で入るか、`PURIFY` と監査を通った子ページの DOM としてだけ入り、スクリプトに AI のデータが流れる道は、見つからなかった。固定スクリプトに `eval`・`Function`・`innerHTML`・`document.write`・`postMessage`・`location` への代入はなく、`location.hash` は `ID` の形を検査してから使う。CSP は `default-src 'none'`・ハッシュ 1 つの `script-src`・`'unsafe-hashes'` なしで、外へ出る経路が実質ない。
- **Low 4 件は、すべて直した**（担当 FlowExport2。先に失敗するテスト〔壊す表に 18 件。直す前に落ちたのは 16 件〕を書いてから）：
  - **L1（子ページの `class` が無制限で、書き出した文書の中で、全画面の偽装ができる）**：子ページのクラスを**許可表**にした（`exportFlowParts.ts` の `isDocClass`・`isIslandClass`。`tidy()` が落とし、`auditDocBody` が同じ表で検査する）。定数 CSS は、`body>.rk-app`・`.rk-app>.rk-links`・`.rk-app>.rk-body` のように、**子の位置で縛った**。**`.rk-docs>.rk-doc{contain:layout paint}`** で、どんなクラス・位置指定でも、子ページの区画の外へ出ない。
  - **L2（図の CSS の検査が、エスケープと一部の関数で素通りする）**：`CSS_BAD` に `image-set(`・`-webkit-image-set(`・`src(`・`image(`・`cross-fade(`・`element(`・`paint(` を足した。**子ページの図の領域**（`<style>` と `style` 属性）では、`\` があれば拒否する（画面から取った規則の `<style>` には、掛けない：`app.css` が使うため）。
  - **L3（`img` の `data:image/svg+xml` を許し、`href` では禁止している食い違い）**：子ページの `img` で `data:image/svg…` を拒否する。`tidy()` が、SVG の画像・base64 でない `data:` の画像を、代わりの文字（`.img-blocked`）に置き換える（書き出せなかったものに数え、トーストに出る）。標準の書き出し（非 flow）は変えていない。
  - **L4（子ページ 1 つに許可外の要素があると、保存ボタン全体が失敗し、原因が分からない）**：検査の説明に**ページ ID** を付ける（「子ページ <ID> の本文が…通らなかった」：ID は `FLOW_PAGE_ID` の形に限り、本文は入れない）。`tidy()` が、動画・音声・`source`・`track`・`picture`・`canvas`・`map`・`area` を、**中の文字にしてから**検査に回す（検査は、緩めていない）。
  - **Info のうち I1 と I5 も直した**：I1（`.rk-doc` の取り違え）は、`.rk-docs > .rk-doc` に絞り、`byId`・`labels`・`docs` を `Object.create(null)` にした（スクリプトが変わったので `FLOW_SCRIPT_SHA256` を更新した：テストが一致を確かめる）。I5（試験の穴）は、壊す表に足した（`<area href=外>`・SVG `a` の `xlink:href`・`<video src=data:>` は、直す前から落ちていた回帰用）。
- **直さなかった Info**：**I2**（1 ページ分の Markdown が、5MB の判定より先に、最後まで描かれる：描画の待ちは 1 ページ 15 秒で、全体の上限はない。ローカルのアプリなので、実害は小さい）・**I3**（画像の `..`：`assetSrcOfRef` が `..` を残し、ブラウザが畳むので、同一オリジンの別の `/asset/…` を取りに行ける。標準の書き出しと同じで、今回の変更ではない。サーバー側の `/asset` の検査は、レビューで読んでいない）。I4（トーストにアセット名を出す）は、既存の `htmlSaved` と同じ流儀で、N6 の違反ではないと判断された。
- **レビューで未確認**：Firefox・Safari での `file://` の CSP とパーサーの差・実ブラウザでの実行・「画像を新しいタブで開く」の `data:` SVG の実挙動（L3）・`app.css` の全文（クラス名だけで `position:fixed` になる規則のすべて）・`/asset/` のサーバー側の検査・`drawioSvg.ts` の全文・Mermaid の出力の実測。**`FLOW_SCRIPT_SHA256` は、レビュー側では再計算していない**（`export-flow.test.ts` の試験が、定数との一致を確かめる）。
- **直したあとの観測**（担当の報告）：Vitest 全体 262 ファイル・3264 件が通った・`tsc` が通った・e2e は `flow-export` 20 件と `download`・`save-html` の 40 件、保存系 5 ファイルの 68 件が通った・ゴールデン（標準の書き出し）は変わっていない。**直した分の、独立した再レビューは、受けていない**。
- 全体の件数・全体の e2e は、[検証記録](../verification.md#flowux見やすさ選択の強調と-flowexport2html-の書き出しf770402026-12-15)。

## 既知の点（残る課題）

- 実機のタッチ（2 本指のピンチ）は、実機では試していない。
- 5MB の合計上限は、単体テストでの代用でだけ確かめた。描画の待ちは、1 ページごとに 15 秒で、全体の上限は設けていない。
- Mermaid は、jsdom では描けないため、Chrome の e2e だけで確かめた。
- **直した分（L1〜L4・I1・I5）の、独立した再レビューは、受けていない**。上の「残るもの」：図・数式の置き場を装った生 HTML（`<div class="math-block">` など）の中では、文書の部品の名前だけを拒む反転した表が適用され、`viewpop` のような画面専用のクラスは通る（`contain` で、子ページの区画の中に閉じ込められるので、影響は、区画内の見た目だけ）。Firefox・Safari での `contain: paint` の見え方・Mermaid が作る CSS に `\` が入る場合は、未確認。
- 選ぶと矢じりが大きくなる表現は、書き出しにない。

## 変更の記録（2026-12-15：FlowExport3 ― 外観の選び・モーダル）

利用者の依頼（2026-12-15）：「HTML の書き出しでライト/ダークを選べるように」「書き出しの Markdown の面は、小さい（右の面）ので、モーダルに」。

- **外観の選び**：操作帯に「**自動｜ライト｜ダーク**」の 3 つ並び（`#rk-appearance`・`aria-pressed`）。選びは `<html data-theme>`（自動は付けない）と、**`localStorage` のキー `rikai-html-theme`**（Markdown・スライドの書き出しと同じキー。自動に戻すと消す）。保存した選びは `<head>` の中で、描く前に付く。保存できない環境でも動く（`data-unsaved`・「この環境では、選びを保存できません」）。**印刷は、選びに関わらずライト**。
  - **3 つ並びにした理由**：標準の書き出し（Markdown）の外観ボタンは、ライト⇄ダークの 1 つの切り替え。フローは、**OS に従う「自動」も要る**ので、3 つにした。保存キー・文言・太陽／月の絵は、標準と同じ（絵は `exportCommon` の `SUN_SHAPES`・`MOON_SHAPES` に出した。`themeButton` の出力は、変えていない：標準の書き出しは、1 バイトも変わらない）。
  - **印刷でライトに戻すのに、`--lightningcss-light`／`--lightningcss-dark` を戻す理由**：画面の CSS は、ビルドで `light-dark()` を、`:root` の `--lightningcss-light`・`--lightningcss-dark` の切り替えに変える。`color-scheme` だけでは、印刷でライトに戻らない（実機で見つけた）ので、この 2 つの変数も戻す。**ビルド後の CSS の形に依存する**：lightningcss が変数名を変えると効かなくなり、e2e の「ダーク選択後の印刷」で落ちる。
- **右の面をやめ、モーダルにした**：`div.rk-modal`（幕）の中に `section.rk-pane`（詳細の枠。`aside` には `role=dialog` を付けられないので `section`）。**`role="dialog"`・`aria-modal`・`aria-labelledby` は、スクリプトが付ける**（静的には持たせない：**スクリプトが動かないとき、図の下に並ぶ子ページの区画が「モーダル」と宣言されるのを避けるため**）。幅 `min(960px, 92vw)`・高さ最大 88vh（中でスクロール）・520px では全面・本文 17px・`max-width: 72ch`。**操作**：カードを 1 回押すと、選ぶのとモーダルを開くのが同時（`#card=` で開いたときも）。開いている間は、背景（操作帯・図・線の一覧）を `inert`・Tab はモーダルの中・図の拡大縮小・移動を止める。**Esc は 2 段**（1 段目：モーダルだけ閉じる・2 段目：選びを外す）。幕を押す・「閉じる」で閉じる（選びは残る）。閉じたら、いま選んでいるカードへ焦点を戻す。**新しいグローバルなショートカットはない**。
- **`auditFlowExport`**：`paneEl` を `modalEl` に替え、幕と詳細の枠を、子ページの本文を空にして `outerHTML` で完全一致させる。外観の選びは操作帯の一部として、同じ完全一致の対象。許可表（`FLOW_CLASSES`）に `rk-modal`・`fb-theme`・`fb-th` を足した（子ページの図の中の偽装を拒む）。壊すテストを約 40 件足した（幕・詳細の静的な `role`／`aria-modal`／`tabindex`／`hidden`・2 重の幕・外観のボタンの偽装・子ページの `class="rk-modal"` など）。
- **SPEC N3 への影響**：**書き出しのスクリプトが使う保存は、`localStorage` のキー 1 つだけ**（読む・書く・消すだけ）。それ以外の保存・通信はない。固定スクリプトが変わったので、`FLOW_SCRIPT_SHA256` を更新した（テストが一致を確かめる）。
- **確認**（担当の報告）：Vitest 全体 262 ファイル・3317 件・`tsc` が通った。e2e は `flow-export` 23 件と、`save-html-md`・`-host`・`-toc`・`-zip`・`html-page-standalone`・`download`・`save-html`・`flow` を合わせて 131 件が通った。非 flow の書き出しは変わらない（`export-golden.test.ts` を含む `test/web/doc` の 41 ファイル・666 件が通った）。**壊して確認**：`auditFlowExport` のモーダル照合を外すと、壊す表の 20 件ほどが落ちた・`fb-theme` を許可表から外すと、図の中の偽装のテストが落ちた・スクリプトでは、`inert`・Tab の閉じ込め・拡大縮小の停止・Esc の 2 段・`focusin`・保存失敗の印・起動時の復元・幕を押して閉じる、を外して、対応するテストが落ちた。ライト・ダーク・520px のスクリーンショットを、担当が見た。
- **未確認**：Firefox・Safari での見え方と、`inert`・`contain: paint`・`@keyframes`（Chrome だけ）・Safari の `file://` などで `localStorage` が例外になる実機（例外を模した試験だけ）・モーダルを開いている間に OS の外観が変わる場合の操作・**直した分の、独立した再レビューは、受けていない**（ADR-0093 の安全性レビューは、FlowExport3 の前）。

