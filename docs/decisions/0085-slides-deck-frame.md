# ADR-0085 スライドは、同じ枠を `?deck=1` で作り直して見せる：1 本の橋・枠は 1920×1080 固定で縮める・`pageFit` は使わない・サムネイルは枠に撮らせる

- 日付：2026-12-12
- 種別：AI の設計の判断（F73 の SL0〜SL5 で実装：ブランチ `feat/slides`・版 0.3.0）
- 関連の機能：[F73（スライドモード）](../features/slides.md)・[F72（完全に HTML のページ）](../features/html-page.md)・[F71](../features/versions.md#f71-html-を保存)・SPEC N3
- 決定の元：[利用者の決定](user-decisions.md)（2026-12-12：「スライドで理解するのもありだと思う」→ モックアップを見て「すごくいい」「アニメーションもあるといい」「この感じで設計書に反映しつつ実装を進めて」。設計書 §9.2 の Q1〜Q9 は、すべて推奨を採用）
- 一覧：[ADR の一覧](README.md)
- 関連の ADR：[ADR-0079](0079-html-page-isolated-frame.md)（隔離した枠）・[ADR-0081](0081-html-page-comments-on-text-model.md)（文字の索引の上のコメント）・[ADR-0082](0082-page-selection-trust.md)（枠の中の信頼）・[ADR-0086](0086-slide-anchor-labels.md)（スライドへのコメント）・[ADR-0087](0087-max-view.md)（最大表示）

## 決めたこと

- **新しいページの種類は作らない**（`PageInfo.kind` は `md|html` のまま）。HTML ページの規約 `<section class="slide">`（入れ子は外側だけ・200 枚まで・`template` の中は数えない：`shared/slides.ts` の `SLIDE_RULE`）を、橋が検出し、規約のあるページだけに「通常｜スライド」を出す。規約のない HTML ページ・Markdown のページ・html-app の枠は、**1 バイトも変わらない**。
- **スライド表示は、同じ隔離した枠を、`?deck=1` つきで読み込み直して作る**：`GET /appframe/<topic>/<page>/<版>/page?mode=…&deck=1`。`parseDeck` は、値が**ちょうど `['1']`** のときだけ真（`parseMode` と同じ厳しさ）。`deck=1` のとき、`frameDocument` が `<html data-rk-deck>`・`SLIDE_BASE_CSS`・`SLIDE_FX_CSS`（`shared/slide-fx.ts`。外部の読み込みなし）・deck 版の橋を入れる。AI の中身は最後のまま。
- **橋は 1 本**：`pageBridgeSource(deck)`（`appframe-page-bridge.ts`）。`deck` が偽の出力は、これまでの `PAGE_BRIDGE_SOURCE` と**バイト一致**（`PAGE_BRIDGE_SOURCE = pageBridgeSource(false)`）。`deck` が真のときだけ、`server/appframe-deck-bridge.ts` の断片を、同じ閉じ込めの中の決まった所（実装は 15 か所：設計書は 6 か所の想定だった）に差し込む。**DOM に足すのは属性だけ**（`data-rk-cur` など。要素を足さない・文字に触れない）。防御は F72 と同じ（組み込みの退避・`event.source === parent`・値の検査）。
- **`deck:false` の凍結**：`test/server/page-bridge-freeze.test.ts` が、橋と `frameDocument` の出力の SHA-256 を固定する（入力は定数 2 つ：配色対応〔`<style>body{color:var(--color-ink)}</style><h1>見出し</h1><p>本文</p>`〕・対応しない〔`<h1>見出し</h1><p>本文</p>`〕）。値（SL0 の基準のビルドから計算。実装後も一致）：

  | 対象 | SHA-256 |
  |---|---|
  | `PAGE_BRIDGE_SOURCE`（30127 字） | `44bd2984af98289a605148492b7d39217096f8ac4888427f7aedf7a72144ca42` |
  | page・配色対応・light | `29440f811f7e522c1704416c9f8f15715416f461c2acae9472c859c66a2e46a4` |
  | page・配色対応・dark | `cf60f9dec1366831ebe3dbab2afcad5df6497f3a23f3d853f1022a15102009c9` |
  | page・配色対応・mode なし | `da033883cb9578afcc71b4f23057ee4d558dfe7a0e1d63340142ccdeb72edd39` |
  | page・配色対応しない | `60d933724440b7fdbbd116985e6323b7ce5819e2092d79dee9b4a6c927635c1f` |
  | app（page なし）・配色対応・light | `42f6f923805d55d0cc7fe9112ced67f00ecd44742db8eb96df34adae296e32d5` |
  | app・配色対応しない | `9397dc6126031ae8745ef869b2b33a7b3715ef22d9fdac2e72cb1b39e545bf6a` |

  橋を意図して変えるとき（`deck:false` の出力が変わるとき）は、この値を、理由つきで更新する。deck の断片だけの変更では、値は変わらない。
- **舞台は、枠を 1920×1080 に固定し、窓に合わせて縮める**：縮小率は `min(置き場の幅 ÷ 1920, 置き場の高さ ÷ 1080)`（下限 0.05）。枠の中は、いつも 1920×1080 のレイアウトで、再配置しない。`makeFrameRef` の `toScreen`／`toFrame` は、均一な縮小なので、そのまま使える。
- **`pageFit.ts`（`100vh` の固定）は、スライド表示では使わない**：枠の高さが定数 1080 で、`100vh` が 1080 に解決する（枠の高さが中身から決まらない：循環しない）。枠は `auto=false` で登録し、`resize`・`pin` を親が無視する。
- **サムネイルは、枠自身に撮らせる**（親は、`sandbox`・オリジンなしの枠の DOM を読めない）：親が `thumb-req {id, slide}` を送ると、橋が、**同期の 1 タスクの中で**、`data-rk-cur` を付け替え → 対象のスライドだけを、計算済みスタイルごと複製 → 戻す。複製を SVG の `foreignObject` から通常の canvas（`toDataURL`）で PNG（480×270）にして返す。親（`web/htmlpage/slideThumbs.ts`）：同時に 1 つ・2 秒で時間切れ・キャッシュ（鍵は版・外観・`id`・`hash`、240 枚まで）。受けた画像は、`parseSlideThumb` →「要求した `slide` との一致」→ 画像として読めること（`decodesThumb`）の順に検査する。**1 枚で 1500 要素を超えるスライドは撮らず、題と番号のカードのまま**にする。撮れなかったときも、カードに戻し、同じ鍵を撮り直し続けない。

## 理由

- **文字の索引・`locate`・`hl` の内部（`cur`・`blockEl`・`later`）を使う**ので、別のスクリプトにできない。別にすると、退避した組み込みを二重に持つか、内部を公開することになる（`window.rikai` を出さない規則に反する：`appframe-page-bridge.ts` のヘッダー「防御」）。
- **F72 の「通常」を壊さない**：`deck:false` のバイト一致を、凍結ハッシュのテストで守る。
- **1920×1080 固定**：AI が 1080 で書いたレイアウト（`100vh` で縦に並べる・中央寄せ）が、窓の大きさで変わらない。
- **サムネイルを枠に撮らせる**：実測（Chrome 158。SL1・SL5）：同期の 1 タスクで付け替え・複製・戻すを行うと、ちらつきは 0（`requestAnimationFrame` のたびに現在のスライドを確認：不一致 0・付け替えは 16 回起きている）。要素 35 個のスライドは、1 枚あたり 4〜8ms（PNG は 11〜14KB。上限 120,000 字の範囲内）。

## 採らなかった案

- **別のスクリプトの橋**：上の理由（内部を二重に持つか公開する）。
- **親が窓の高さで枠を固定する（`pageFit` の `fitHeight(窓の高さ ÷ 縮小率)`）**：窓で変わる高さにすると、AI が 1080 で書いたレイアウトが、窓ごとに変わる。**AI の判断（試していない）**。
- **サムネイル：本文を丸ごと複製する**：要素数に比例して重い。実測（SL1）：要素 1535 個で 1 枚約 1.0 秒。対象のスライドだけを複製する形にした。
- **サムネイル：時間を分割して複製する**：計算済みスタイルを読む作業は、付け替えと同じ同期のタスクの中でしかできない。分割すると、付け替えたまま描画が挟まり、ちらつく（SL5 の判断。分割した実装は試していない）。そのため、重いスライド（1500 要素超）は撮らない。
- **サムネイル：小さな枠を並べる（案 A）**：**AI の判断（試していない）**：重い（スライドの枚数だけ、枠・橋を作る）。
- **サムネイル：題と番号のカードだけ（案 C）**：最小だが、見た目が分からない。SL1 の最初の形で、実測のあと、枠に撮らせる形（案 B）に決めた。撮れないときの代わりとして残る。
- **サムネイルに `OffscreenCanvas` を使う**：最初に試した。`convertToBlob` で 1 枚約 1 秒かかった。通常の canvas の `toDataURL` に替えると 4〜8ms になった（SL5 の実測）。

## 影響

- **【利用者向けの注意】`section.slide` を 2 枚以上持つ既存の HTML ページは、0.3.0 から「スライド」として扱われ、最初に「スライド」で開く**（設計書 §9.2 の Q1。0.2.x の `references/html-page.md` の旧い指示〔`.slide` ＋ `100vh`・`aspect-ratio`〕で作ったものが当たる）。**1920×1080 の舞台に縮小して出る**ので、**`vw`・`vh` や `aspect-ratio` で書いた旧いスライドは、見た目が変わる**（設計書の R5）。コードで確かめた事実：`SLIDE_BASE_CSS`（`shared/slide-fx.ts`）が、現在のスライドの幾何（`position`・`width`・`height`・`margin`・`max-width`・`max-height`・**`aspect-ratio:auto`**・`overflow`）を `!important` で上書きするので、**はみ出さない**。一方、枠が 1920px 幅なので `vw` は 19.2px・`vh` は 10.8px に解決する（設計書の見立て：`clamp(…, 4vw, 44px)` は上限の 44px になり、文字が小さく見える。**旧いスライドの見た目の実測は、この記録の時点では未確認**）。**対処**：(1) 上のバーの「**通常**」に切り替えれば、いままでどおり縦に並ぶ（切り替えは、ページごとに、タブの間だけ覚える：保存しない）。(2) **ページ全体でスライドとして扱いたくないとき**（`.slide` を別の意味で使うページ）は、**`<html>` か `<body>` に `data-no-deck`** を付ける（`hasDeck` が偽になり、「スライド」の切り替えも出ない。`<section>` などほかの要素に付けても効かない）。(3) 新しく書くスライドは、1920 の px で書く（`references/slides.md`。AI への指示は、SL6 で差し替えた）。書き出し（F71）の既存のスライドのあるページにも、スライドの実行部が入る（上の「書き出し」）。
- **橋の契約が増える**（足すだけ）：枠 → 画面は `slides`・`slide-state`（70ms に 1 回まで）・`nav`（信頼できる touch のスワイプ）・サムネイルの応答、画面 → 枠は `goto {rev, slide, step}`・`fx`・`pulse`・`thumb-req`。正本は `shared/htmlpage-bridge.ts`（`PageToFrame`・`parseSlides`・`parseSlideState`・`parseSlideThumb`・`parseNav`・`peekRev`）。`parsePageDoc(data, {deck})` は、`deck:true` ですべてのブロックに `slide`（整数 −1〜199）を求める。
- **`frameDocument` に `SLIDE_FX_CSS` の注入を足した**（`appframe-bridge.ts` に 2 か所）。
- **書き出し**（SL5）：`section.slide` が 2 枚以上の HTML ページの書き出しには、スライドの実行部（`STANDALONE_DECK_SCRIPT`）・`<style id="rk-deck">`・操作帯が入るようになった（**既存のスライドのあるページの書き出しが変わる**。deck でない書き出しは、sha256 のゴールデンで 1 バイトも変わらないことを固定した）。規約を使いつつ deck にしたくないページは、`<html>`・`<body>` の `data-no-deck` で外せる。`html-page-standalone.spec.ts` の見本は、これに合わせて直した（`section.slide` が 2 枚以上の 100vh の見本は class を `screen` に変え、「配色に対応しない」の見本には `data-no-deck` を付けた）。
- **左の一覧**：スライド表示の間、「見出し」の位置に、スライドの一覧（題と番号・縮小図）が入る。

## 確認

- Vitest（担当の報告）：`slides.test.ts` 47 件・`htmlpage-bridge.test.ts` の deck 分 16 件・`page-bridge-freeze.test.ts` 7 件ほか。橋の断片・枠の文書・画面全体・store の分（SL1）。敵意のある入力（負・小数・`NaN`・`Infinity`・巨大・`__proto__`・継承したキー・疎の巨大配列）と、上限の ±1 の境界を試した。敵対的な `slide-thumb`（偽の `id`・2 回目・別の `slide`・巨大・読めない PNG・読み込み中の内容変更）は、すべてカードに戻る。
- e2e（実際の Chrome 158。担当の報告）：`slides.spec.ts`（SL1 の時点で 17 件が通った）・`slide-overview.spec.ts`・`slide-compare.spec.ts`・`slide-export.spec.ts`・`slide-fx.spec.ts`。舞台は、窓 1360・760・1700×1000・1700×560・DPR 1.25 で、枠が収まった。
- **壊して確認**（担当の報告。最初に落ちなかったものは、テストを足して落ちるようにした）：SL0 は 97 通りの変異（無効な変異を除く）・SL1 は Vitest 32 通り・e2e 6 通り・SL5 は Vitest 24 通り・e2e 11 通り。橋のソースを 1 文字変える・`frameDocument` の並びを変える、で凍結ハッシュのテストが落ちる。
- **最終の件数**（親の作業ツリー：2026-12-12。担当の報告ではなく、親の確認）：Vitest **2491 件（213 ファイル）全通過**・lint 0（info 1 件）・typecheck・build 成功・`rikai 0.3.0`。**e2e は全体で 1 回**（`workers: 4`・約 6.9 分）：**970 件通過・3 件失敗**。失敗の内訳：①`html-page-compare:241`・②`max-view:667`：**どちらも単独で 3 回通る**（既知の不安定）。③`page-vh-loop:345`：**実際の退行ではなく、意図した挙動の変更**：`section.slide` が 2 枚以上のページは「スライド」とみなされる（SL5：並べて比べるでも、両方が deck なら deck の比べ方）ので、`page-vh-loop` の 100vh の見本（`class="slide"`）が deck になり、非 deck の比べ方の検査（`data-fit="window"`）が落ちた。**見本に `data-no-deck` を付けて、非 deck の意図を保った**（直したあと 11 件通過）。SL3 の狭い窓の退行（`download`・`save-html`・`turn`）は直り、全体で通った。**独立レビューなし・利用者の承認はまだ・実際のブラウザは Chrome だけ**。

## 既知の点（残る課題）

- **実際の人の操作・Safari・Firefox・ブラウザのズーム 110〜125%（DPR 1.25 のみ測定）・200 枚のスライドの性能は、未確認**。測ったのは Chrome 158 だけ。
- **要素 1200 個のスライドを撮る間、枠の主スレッドが約 420ms 止まる**（同期の準備 204ms・SVG は 14.5MB）。1500 要素を超えると撮らない。
- **擬似要素（`::before`・`::after`）と `canvas` は、縮小図に写らない**（既知の制限）。
- **`hasDeck`・`scanDeck`（ソースの字句の検査）は、HTML パーサーではない**：閉じタグの省略・`svg` の中の `section` は未検証。`hasDeck` と橋の `section.slide` の数が一致するかのコーパス試験は、SL0 が SL1 に求めたが、SL1 の報告にその確認はなく、**未確認**。200 枚・2MB のソースでの `scanDeck` の性能は未測定（`<` を 20 万個並べた入力が 2 秒以内に終わることだけ確認した）。
- 重ねた欄を開いた直後は、別の文書である枠への当たり判定の更新が 1〜2 フレーム遅れ、押下が枠に落ちることがある（e2e では待って回避した）。
- 比べる画面から戻ると、スライドの位置は先頭に戻る。
- Firefox の `zoom`（縦に並べるときだけ使う）は未確認。
