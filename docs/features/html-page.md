# html-page（ページ全体が HTML の資料）

この文書は、[SPEC.md](../../SPEC.md) の「機能要件」のうち、**html-page（ページ全体が HTML の資料。`show-me` 型）**を扱う。[SPEC.md の機能一覧へ戻る](../../SPEC.md#3-機能要件)。実装の状態・確認は [docs/status.md](../status.md)。

**F72（実装中：S0・S0b・S1・S1B・S5a（`where`）・S6（比べる・書き出し）・S7（AI への指示・eval）は入った。S2（要素のコメント）・S3（文字列のコメント）・S4（範囲）・S5b（版の追従・目次）は未）**。F-ID は **F72 を予約**している。`### F72 …` の見出しと SPEC.md の機能一覧の行は、S3 のあとに作る（いまは作らない）。方式の決定は ADR：[0079 HTML ページは隔離した枠に入れる](../decisions/0079-html-page-isolated-frame.md)・[0080 SCHEMA 2](../decisions/0080-schema-2.md)。

この文書は、**設計の要点**と、**入った段階の実装（設計書からの変更点・実測・既知の制約）**を残す（担当の設計書〔基準：`main` 0.1.14〕は、リポジトリの外にあり、消えうるため）。設計と実装が違う所は、「実装では」と書いて、設計を直してある（同じことを 2 か所に書かない）。**確認していないことは、「未確認」と書く。** 件数は「確認中」。

本文中の「§6」「§7」「§8」は、[SPEC.md](../../SPEC.md) の同じ番号の節を指す。

関連の機能（本文が参照するもの）：[F28・F40・F42・F45](html-app.md)（html-app の枠・橋・要素を選ぶ・枠から取った情報）・[F36](appearance.md#f36-外観のモードを選べる)・[F37](zoom.md#f37-本文の画像と図を拡大表示できる)・[F43](zoom.md#f43-個別表示でコメントする)・[F44](versions.md#f44-版を並べて比べる)・[F50](versions.md#f50-markdown-を保存)・[F56](region-element.md#f56-コメントの印を隠せる)・[F61](topics-pages.md#f61-見出しの目次)・[F70](versions.md#f70-コメントの位置を近い文へ付け替える自動の付け替え要確認孤児手動の付け直し)・[F71](versions.md#f71-html-を保存)。

## 状態

**実装中**（ブランチ `feat/html-page`。未マージ・未リリース。版は 0.1.15 のまま：S3 まで入れたあとに上げる）。段階ごとの状態は、下の表。実装の状態の正本は [status.md](../status.md)。

| 段階 | 状態 |
|---|---|
| S0 契約 | **入った**（コミット済み） |
| S0b 位置の整理 | **入った** |
| S1 データ・表示 | **入った**（コメントは、まだ付けられない） |
| S1B 枠の文字の索引 | **入った**（橋だけ。画面の受け口は S3） |
| S2 要素のコメント | **未** |
| S3 文字列のコメント | **未** |
| S4 範囲のコメント | **未** |
| S5a `where` | **入った**（`where-html`） |
| S5b 版の追従・目次 | **未** |
| S6 比べる・書き出し | **入った** |
| S7 AI への指示・eval | **入った**（草稿。確定は S3 のあと） |

**いまの利用者の見え方**：`rikai new <topic> --html` で作り、枠で表示し、版を切り替え、並べて比べ、HTML のソースと、隔離したままの HTML を保存できる。**コメントは、まだ付けられない**（要素・文字列・範囲とも、S2〜S4）。`poll` の `where`（`vN.html` の行）は、`sel`・`quote` を持つコメントが来れば出せる状態（画面の入口は未）。

## 1. 利用者の意図

利用者の依頼（2026-12-02）：

- **「モードとして、`show-me` というスキルみたいに、マークダウンではなく完全に HTML で理解させるようなモード」**（参考：humanlayer/skills の `show-me`）。
- 段階 1 は **`show-me` モード（AI への指示）**、段階 2 は **完全に HTML のページ**（この文書）。選択：**両方作る**。**コメントは、要素・範囲・文字列のすべてに付く**。
- つまり、ページ全体が HTML の資料（図解・インフォグラフィック・スライド）を、rikai の画面で見せ、**文字列（範囲選択）・範囲（矩形）・要素**にコメントでき、**版が残り**、「AI に送る」で AI が返信・新しい版を作る。

既存の `html-app` の枠（Markdown の中の部品。[F28](html-app.md)）は、そのまま残す。ページの種類 `kind: 'html'` と、機能名 `html-page` は、設計の仮の名前。

## 2. 方式

**ページ全体を、隔離した枠（`iframe sandbox="allow-scripts"`〔`allow-same-origin` なし〕＋ `APP_CSP`）に入れる。橋を拡張して、3 種類のコメントを実現する。**（ADR：[0079](../decisions/0079-html-page-isolated-frame.md)）

| 案 | 判定 | 理由 |
|---|---|---|
| **A 隔離した枠にページ全体を入れる** | **採用** | CSS・JS・SVG・`canvas`・アニメーションが全部動く。N3 を、いまの形のまま守れる。難所（親が枠の DOM を読めない）は、橋を細くしたまま解ける |
| B サニタイズして本文として直接描く | 不採用 | `<style>`・`<script>`・`style` 属性・フォームが落ち、デザインの自由度が低い（目的の「わかりやすさ重視の図解」に合わない） |
| C サニタイズ＋安全な CSS の部分集合 | 不採用 | CSS の許可リストの自作（N5：依存を足せない）・画面全体を覆って UI を偽装される・JS がなくタブ・スライダーが動かない |
| D 枠に `allow-same-origin` を足す | 不採用（絶対） | AI が書いた JS が、画面の DOM・合言葉・`/api` に触れる＝N3 違反 |

**核心**：

- 枠の中の文字を、**1 本の文字列（text model）**にして親へ送る（`page-doc`：`text`・`truncated`・`blocks`・`headings`・`rev`・`caps`）。
- **位置づけの計算は、親が、既存の `findQuote`・`locateQuote`・`locateBlock`（shared の純粋関数）のまま行う**。Markdown の本文と同じ計算で、`[s, e)` の文字の範囲を得る。
- 枠（橋）は、受け取った文字の範囲から `Range` を作り、**`CSS.highlights` で強調し、範囲の矩形を返すだけ**。**枠の DOM は書き換えない**（`mark` を挟まない）。強調の名前は、**実装では `rk-live`・`rk-resolved`・`rk-active`・`rk-pending`・`rk-cand`**（設計の `rikai-*` ではない）。
- 親は、矩形を、枠の座標から画面の座標へ変換して、番号の丸・線・密度ストリップに使う。

**橋と親の分担（実装の状態）**：**枠の側（`PAGE_BRIDGE_SOURCE`）は、S1B で入った**（`page-doc`・`selection`・`hit`・`located`・`probed` を送り、`hl`・`locate`・`probe` を受ける）。**親（画面）の側の受け口と、下の 3 種類の画面は未**（S2〜S4）。下の表は、その**設計**。

**3 種類のコメントの実現**：

| 種類 | 設計（実装の状態） |
|---|---|
| 文字列（S3：未） | 橋が、枠の中の選択（`selectionchange`・`mouseup`・`keyup`）を、text model のオフセットにして `selection`（`quote`〔2000 字まで〕・`prefix`・`suffix`〔32 字〕・`blockId`・`blockHash`・矩形）で送る（**橋の側は入った**）。親は、検査して `Anchor` を作り、`ActionBar` を選択の近くに出す（親の `document` は、枠の中の選択を見られない。**親の側は未**） |
| 範囲（矩形。S4：未） | ドラッグは既存の `RegionSelect`（枠の上のオーバーレイ）のまま。基準は、親が `probe` を送り、橋が `probed { base }`（矩形の左上を含むブロック。画像・`svg`・`canvas` があれば、その最初のもの）を返す（**橋の側は入った**）。比率は、既存の `ratioRect`（基準のブロックに対する比率なので、ページの高さが版で変わってもずれにくい）。範囲の画像は、`snapshot-req` に `rect` を足して、**枠自身に撮らせる**（範囲と重なる要素だけを複製。失敗・2 秒の時間切れは、いまと同じく位置だけのコメント。**`rect` は未**） |
| 要素（S2：未） | 既存の `pick-start`（選択モード）を使い、`pick` に省略できる `block` を足す（**橋の側は入った**：`describe()` が `window.__rikaiBlockOf` から `block` を足し、親の検査は `parsePagePick`）。**選択モードのときだけ**親が `pick` を受ける（F42）。`Anchor.sel`（要素の selector）を足す（**型・検査は入った**）。入口は、ページの上のバー（`.pagebar`）に置く `AppToolbar`（幅・外観・要素を選ぶ）（**未**） |

**ブロックの決め方（橋）**：**実装では**、① `h1〜h6`・`p`・`li`・`dt`・`dd`・`pre`・`blockquote`・`figcaption`・`caption`・`summary`・`td`・`th` ② `img`・`canvas`・`video`・`table`・`figure`・最も外側の `svg` ③ `display` が `inline`・`contents` でない要素で、直接の子に空白でない文字を持つもの（①②の中にあるものは、別にしない） ④ 明示の `[data-rikai-block]`。①②④は入れ子にできる。`blockId` は `f0`・`f1`…（画面の `b<n>` と見分ける）。`blockHash` は**橋が計算**し、親は再計算せず比べるだけ（実装を 2 つにしない）。文字は、空白を畳んだ文字の djb2（`web/lib/dom.ts` の `hash`）。メディアは `tag|alt|aria-label|<title>|viewBox|子の数`。

**text model の規則**（**実装では**）：`document.body` のテキストノード（`script`・`style`・`noscript`・`template`・`head`・`svg` の `title`・`desc`・`metadata`・`iframe`・`object`・`embed`・`canvas`/`video`/`audio` の中身・`textarea`・`select`・橋の要素などを除く）。

- **空白は、CSS と同じに畳む**（`white-space: normal` の連続した空白・改行は 1 つの空白。ブロックの先頭・末尾・`<br>` の前後は落とす。`pre`・`white-space: pre*` はそのまま）。HTML の字下げが、引用・ハッシュ・前後の文脈に混ざらないため。畳んだ空白の元の位置は、文字ごとに持つ（設計は、生の文字のままだった）。
- **隠れた文字（`display: none`・`hidden`・`aria-hidden`・閉じた `details`）も含める**（タブ・アコーディオンの切り替えで、コメントの位置がずれない。隠れている間は、矩形が空＝位置なし）。
- ブロックの境・`<br>`・`svg` の `text`・`foreignObject`・位置を持つ `tspan` に、仮想の `\n`（ノードを持たない。続けて入れない）。
- **作り直し**：読み込み後・`MutationObserver`（`childList`・`characterData`・`subtree`）・`resize`・フォント読み込み後に、**350ms に 1 回まで**（設計は 300ms）。文字・ブロック・見出しが前と同じなら、送らず、`rev` も増やさない。`selection`・`hit` は 130ms に 1 回まで。
- 上限：512K 文字（超えたら `truncated`）・4000 ブロック・見出し 300。見出しは `h1〜h3` と `[role=heading]`（`aria-level` が 1〜3。なければ 2）。
- 対象外：`::before`・`::after` の `content`・`<input>` の値・Shadow DOM（開いたものも閉じたものも）・`iframe` の中・`contenteditable` の編集・`text-transform`（元の文字のまま）。
- text model は「選択と強調のための索引」で、既存の `contentText`（ハッシュ・差分用）とは別の契約。

**版をまたぐ追従**（S5b：未）：文字列は、既存どおり `locateQuote`（moved〔確信 0.9 以上〕・review〔0.6〜0.9〕・orphan。[F70](versions.md#f70-コメントの位置を近い文へ付け替える自動の付け替え要確認孤児手動の付け直し) の画面は、そのまま使える）。要素・範囲は、①`sel` が 1 つに決まり、タグが同じで文字が近い（類似度 0.5 以上）→そのまま ②だめなら `locateBlock`（`blockHash` → 近い内容 → 同じ位置） ③どれもだめなら位置なし。

## 3. 利用者の判断（2026-12-02）

設計書の 10 の質問に、**推奨を採用**（利用者の決定の記録は [user-decisions.md](../decisions/user-decisions.md)）。

| # | 質問 | 決定 |
|---|---|---|
| 1 | 方式 | **隔離した枠（A）** |
| 2 | ページの種類 | **ページ単位で `md` か `html`**（混在しない。Markdown の途中に HTML のページ全体を混ぜない） |
| 3 | サイズの上限 | **1 版 2MB（UTF-8）**（画像は `data:`） |
| 4 | 差分 | **「変更を重ねる」は無効**。**「並べて比べる」は枠 2 つ＋ソースの差分** |
| 5 | 書き出し | **隔離した `iframe` のまま**（F71）。**「Markdown を保存」は、HTML のページでは「HTML のソースを保存」に替える** |
| 6 | `SCHEMA` | **HTML ページのあるトピックだけ 2**（ないトピックは 1 のまま） |
| 7 | 初版で見送る | **発表モード・拡大表示・`page:` リンク・`assets/` の `data:` 置換・開いた Shadow DOM** |
| 8 | 対象のブラウザ | **Highlight API 対応**（Chrome 105+・Safari 17.2+・Firefox 140+）。**非対応は矩形の重ね**。実測：Chrome だけ（S1B）。Safari・Firefox は**未確認** |
| 9 | `apply` の `follow[]` | **HTML のページでは、初版は出さない**（サーバーの文字は、ブラウザの text model と一致しないため。状態は画面で見る） |
| 10 | F-ID | **新しい F-ID は、1 文書（この文書）にまとめる**（`html-app.md` が先例） |

## 4. 既存の仕様・不変条件との関係

| 関係 | 内容 |
|---|---|
| [F28](html-app.md#f28-資料に実行できる枠-html-app-を書ける)（html-app の枠） | **残す**。ページ全体の枠は、`appFrameDom`（`sandbox="allow-scripts"`・`allow=""`）・`APP_CSP`・「枠の中身は、サーバーが資料から取り出す」を、そのまま使う。**画面の CSP（`frame-src http://<host>/appframe/`）も変えない**（ページは同じ接頭辞の下：`/appframe/<topic>/<page>/<版>/page`） |
| [F40](html-app.md#f40-html-app-の枠と画面をつなぐ橋)（橋・高さ・外観） | 橋（`BRIDGE_SOURCE`）に、ページ用の橋（`PAGE_BRIDGE_SOURCE`）を足した（別の `<script>`）。自動の高さの上限は、ページだけ **2400 → 30000px**（html-app は 2400 のまま。`parseResize(data, max)`）。外観は、既存のオプトイン（`followsTheme`）に従う |
| [F42・F45](html-app.md)（要素を選ぶ・枠から取った情報） | `pick`（選択モードのときだけ）・`snapshot`・`frameMeta`（`pick`・`state`・`imageFromFrame`）を使う（**画面の受け口は S2・S4**）。`rikai.state(obj)` は、ページでも使え、`frameMeta.state` は 3 種類のコメントのすべてに添える。枠の自己申告は、指示ではない（SKILL の規則のまま） |
| [F44](versions.md#f44-版を並べて比べる)（並べて比べる） | **入った（S6）**。枠を左右に並べる（読み取り専用・幅と外観をそろえる）。左右のブロック単位の対応づけは作らない |
| [F71](versions.md#f71-html-を保存) | **入った（S6）**。隔離したまま書き出す（`srcdoc` ＋ CSP の `<meta>`・書き出した文字列の再検査）。ページの HTML を、ホストの文書に直接入れない（`file://` で AI の JS が隔離なしで動くため） |
| [F50](versions.md#f50-markdown-を保存) | **入った（S1）**。HTML のページでは「HTML のソースを保存」（`<トピック>-<ページ>-v<版>.html`。AI が書いた元のまま・橋は入れない） |
| F56・F61・F37・F43・F36 | F56：枠の強調は `hl` を空にして隠す（新しい印を、hide-marks の判定に足す。**S3**）。F61：目次に、枠の見出し（`h1〜h3`）を出す（**S5b**）。F37・F43（拡大表示・個別表示）：ページの枠は対象にしない。F36：枠は `<html data-theme>` に従う（`prefers-color-scheme` は反映しない。**実測**：画面でライトを選んでも、OS がダークなら、枠の `prefers-color-scheme` はダークのままだった〔S7〕） |
| N1 | 外の画像・フォント・スクリプトは、CSP が止める（`img-src data:`・`connect-src 'none'`）。通信は 127.0.0.1 だけのまま。**実測**：枠から外へ出ようとした画像・スタイルシート・fetch・XHR は、すべて止まった（S1・S6） |
| N3 | `sandbox`・`APP_CSP`・サーバーが資料から中身を取り出す、の 3 つを緩めない。**N3 と F40〜F45 の「橋のメッセージの一覧」を、種類を足した形に更新する**（SPEC・[html-app](html-app.md)。実装と同じ変更で） |
| N4 | `apply` は、すべて検証してから書く（種類の不一致・サイズ超過・両方指定は 400 で、何も書かない。**入った**） |
| N5 | 依存を足さない（`where-html` の字句解析・`revealWithMap` は自作。**入った**） |

## 5. 契約（S0・S1 で入ったもの）

- **型**（`shared/types.ts`）：`PageKind = 'md' | 'html'`・`PageInfo.kind?`（なければ `md`。**版をまたいで変えない**。`md` ⇄ `html` の変換はしない。`md` のページの子に `html` のページも作れる）・`RoundPage.kind?`・`Anchor.sel?: string`（200 字まで。省略できる＝既存のデータは変わらない）・`RoundAnchor.sel?`（S5a。`FeedbackAnchor` は継承）。
- **検査**（`shared/htmlpage-bridge.ts`・新。手書き・DOM に触れない・厳密で余分なキーを拒否・新しいオブジェクトを返す）：`PAGE_TEXT_MAX = 512K`・`PAGE_BLOCKS_MAX = 4000`・`PAGE_HEADINGS_MAX = 300`・`PAGE_HTML_MAX = 2MB`・`PAGE_MAX_HEIGHT = 30000`。`parsePageDoc`・`parsePageSel`・`parseLocated`・`parseProbed`・`parseHit`・`parsePagePick`（S1B で足した）・`revealWithMap`（`reveal` と同じ置き換えを行い、元 ⇄ 置き換え後のオフセットの対応表を返す）。`reveal` の規則は `htmlapp-bridge.ts` の `revealEdits`（置き換え箇所の一覧）に一本化した。
- **橋のメッセージ**（すべて `{ __rikai: 1, type, … }`）：枠 → 親は `page-doc`・`selection`・`hit`・`located`・`probed`（新）と、`resize`・`pick`（`block` を足した）・`state`・`esc`・`snapshot`（既存）。親 → 枠は `hl { rev, marks }`・`locate { id, rev, targets }`・`probe { id, x, y, w, h }`（新）と、`snapshot-req { id }`・`theme`・`pick-start`・`pick-cancel`（既存。**`snapshot-req` の `rect` は S4：未**）。
- **入力の検査（枠から来る値は、非信頼）**：`rev` が古い値は捨てる。`selection.quote` が text model の `[s,e)` と一致すること。`located`・`probed` は、親が出した `id` の、その枠からの、1 回だけ。頻度の上限は、定数（`PAGE_DOC_RATE` 4 回/秒・`PAGE_SELECTION_RATE`・`PAGE_HIT_RATE` 8 回/秒）を決めてあり、**数えて捨てる受け口は S3：未**（橋の側は、350ms・130ms 以上の間隔で送る）。**見えない文字**：`page-doc.text` に `revealWithMap` をかけ、引用・前後の文脈・アンカーは置き換え後の文字で持つ（利用者に見えないタグ文字〔U+E0000〜〕の指示を、偽の `selection` で AI へ渡せないようにする。F42・F45 の不変条件）。**既知の制約**：枠のコードは、偽の `selection` で `ActionBar` を出せる（コメントになるのは、利用者が「コメント」を押して文を書いて送ったときだけ。入力欄に引用が見える）。
- **`SCHEMA`**（ADR：[0080](../decisions/0080-schema-2.md)）：`SCHEMA = 2`。`saveMeta` は `schemaFor`（いまの schema と「html ページがあれば 2、なければ 1」の大きい方）を書く。**html ページのないトピックは、1 バイトも変わらない**（golden で確認）。古い rikai が html ページのあるトピックを開くと、既存の 409（「新しい rikai に更新してください」）になる。
- **ファイル・API・CLI**：版のファイルは `pages/<id>/vN.html`（`pageFileOf(meta, page, v)`。旧 `pageFile` は削除し、`where`・`appframe`・`peek`・`round`・`status`・`submit`・`/api/page`・`new` の呼び出しを移した）。`rikai new <topic> --html`（標準入力が HTML）。`apply` の `pages[]` は `markdown` か `html` の**どちらか 1 つ**・`revisions[]` は種類の合う方だけ（不一致・両方・どちらもなし・2MB 超は、他の誤りと一緒に集めて 400）。`GET /api/page/:slug/:page/:v` は `html` のとき `{ kind: 'html', html }`。**`GET /appframe/:slug/:page/:v/page`（新）**：既存と同じ検査（合言葉・`Host`・`Origin`）で、サーバーが `vN.html` を読み、`APP_CSP` つきで配る（種類違いは 404。2MB 超は 413）。`pull`・`poll`・`status` の出力は、HTML のページのときだけ `file` が `.html` で `kind: 'html'` が付く。`replies[]`・`threads[]`・`watch`・`peek` は変えない。
- **`where`**（S5a。下の節）：`shared/where-html.ts`（新。自作の字句解析）が、`quote` か `sel` から、`vN.html` の行と見出しの階層を求める（手がかりだけ。**見つからなければ出さない**。正本は画面）。
- **AI が版を直すとき**：全文を `revisions[].html` に渡す。コメントが付いた箇所の文字・`id` を、理由なく変えない（変えると orphan になる）。
- **画面**（S1）：`<article id="article" class="htmlpage">` に、隔離した枠（`.appview > .appscale > iframe`、`loading="eager"`）だけを置く（`#article` の ID は残す。`htmlpage/PageFrame.tsx`）。幅は `#article.htmlpage { max-width: 1320px }`（左 40px の余白を含めて、枠は 1280px。読む幅の設定は効かせない）。`docbar` は版の選択だけを出し、「変更を重ねる」は出さない。画像は `data:` だけ（`assets/` の参照は枠の中で読めない）。**`.pagebar` と `AppToolbar` は未**（S2）。

## 実装の段階

| 段階 | 状態 | 利用者に見える成果 | 確認方法 | 依存 | 規模 | リスク |
|---|---|---|---|---|---|---|
| **S0 契約** | **入った** | なし（型・検査・擬似の窓の試験の枠組み） | `pnpm test`：`parsePageDoc`・`parsePageSel`・`revealWithMap`・`parseResize(max)` の敵意のある入力 | — | S | 契約の取り違え（以降が、全部依存） |
| **S0b 位置の整理** | **入った** | **なし（見た目は 1px も変えない）** | 既存の e2e と、番号の丸・範囲の枠・線の位置の実測が**差 0** | — | M | 既存の描画を壊す。差 0 の実測で守る |
| **S1 データ・表示** | **入った** | `rikai new --html` で作れて、枠で表示。`apply` の `revisions[].html` で版が増え、`docbar` で切り替わる。**コメントは、まだ付けない** | `new --html` → 画面。`apply` の排他・サイズ・種類の不一致の 400。`md` のトピックの `meta.json` が 1 バイトも変わらない（golden）。html を持つトピックは `schema: 2` | S0 | M〜L | `pageFile` の呼び出しの取り違え。`SCHEMA` の移行 |
| **S1B 枠の文字の索引** | **入った** | なし（橋だけ） | 擬似の窓で text model の規則。実際の Chrome で、HTML 3 種（見出し・段落・SVG・スライド）の `page-doc` | S0 | M | 規則の抜け。巨大な HTML |
| **S2 要素のコメント** | **未** | ページの上のバー。要素を選ぶと入力欄が開き、送るとカードが出る | e2e：`poll` に `anchor.sel`・`frameMeta.pick`。選択モード外の偽の `pick` で、下書きができない | S1・S0b | S | `pick` の `block` の追加（`parsePick` の厳密さを保つ） |
| **S3 文字列のコメント** | **未** | 文を選ぶと「コメント」が出る。強調・番号の丸・線・右のパネル。「AI に送る」で届く | e2e：選択 → `ActionBar` の位置 → 送信 → `poll` の `quote`・`prefix`・`suffix`。強調：`CSS.highlights`。非対応：矩形の重ね | S1B・S0b・S1 | **L** | 座標の変換・`rev` の競合・隠れた文字・Highlight の対応 |
| **S4 範囲のコメント** | **未** | 矩形をドラッグして、ページの一部にコメント。範囲の画像が付く | e2e：枠の画像（PNG）・`imageFromFrame`・位置だけのコメント | S3 | M | `snapshot` の範囲切り出し（性能） |
| **S5a `where`** | **入った** | `poll` に `where`（`vN.html` の行・見出しの階層） | 単体の精度の実測（下の節）。`where` の行が `vN.html` と一致 | S1 | M | `where-html` の誤り（嘘の位置を出さない） |
| **S5b 版の追従・目次** | **未** | 版を進めても強調が残る（移った文は付け替わる／要確認）。目次にページの見出し | e2e：新しい版で強調が残る・文を変えた版で要確認／見つからない | S3 | M | `sel` の揺れ |
| **S6 差分・並べて比べる・書き出し** | **入った** | 枠 2 つ＋ソースの差分。「HTML のソースを保存」「HTML を保存」 | e2e：幅・外観の連動。書き出した文書が既存の再検査に通り、`srcdoc`・`sandbox`・CSP の `<meta>` がある | S1 | M | 巨大なページの `measureFrameHeight`。書き出しの検査 |
| **S7 AI・文書・eval** | **入った**（草稿） | AI が、指示だけで、使える HTML ページを作る | `references/html-page.md`・`SKILL.md`・`pnpm run eval:dry`・SPEC の F-ID・ADR・README | S0（草稿）・S3（確定） | M | AI の品質のばらつき |

**並行**：S0 が最初。S0b ∥ S1 ∥ S1B。S2 ∥ S3（S2 は S0b・S1 が済めば S3 を待たない）。S4 ∥ S5b。S6 は S1 のあと、いつでも。S7 の確定は S3 のあと。共通のファイル（`doc/Article.tsx`・`store/doc.ts`・`overlay/*`・`server/appframe-bridge.ts`・`app.css`・`SKILL.md`・`help.ts`・`cli/main.ts`）は、所有者をファイルごとに 1 人にする。**リリース**：S1＋S2＋S3 を 1 つ（コメントのない HTML ページは価値が半分）。S4・S5b・S6 は続けて。

### S0 契約（入った）

型・検査・試験の道具。**利用者に見える変化はなく、既存の動作・出力・保存データは変わらない**。

- **作ったもの**：上の「契約」の型・`shared/htmlpage-bridge.ts`・`revealEdits`/`normSel`/`isTagName`（`htmlapp-bridge.ts`）・`parseResize(data, max = MAX_HEIGHT)`（既定は 2400 のまま）・`normAnchor` の `sel`・試験の道具（`test/support/page-frame.ts`：擬似の窓）。
- **設計書からの変更点（9 点）**：
  1. **`PageDoc` の座標**：`text`・`blocks[].s/e`・`headings[].s` は「見える形」（`reveal` 後）の座標で、`locateQuote` などにそのまま渡せる。`raw`（枠が送った文字）と `map`（`toShown`/`toRaw`）も持つ。`selection` の `s`/`e`、`hl`・`locate` の `s`/`e` は生の座標。
  2. **`PageBlock.text` は枠が送らない**（余分なキーとして拒否）。親が `text.slice(s,e)` で作り、`BlockInfo` に渡す。
  3. **`parseLocated(data, expectId, known)`**：`known`（要求した `tid` の集合）は必須。集合外・重複は拒否。戻り値に `rev` を足した（古い文字の索引に対する応答を、親が見分けるため）。
  4. **`parseProbed(data, expectId, model)`**：基準の `id`・`hash` が `model.blocks` にあるかを確かめる。
  5. **`parsePageSel` は設計より厳しい**：引用の前後に空白がない・`prefix`/`suffix` が生の文字の直前・直後と一致・`blockId`/`blockHash` が `model.blocks` と合う・見える形にした引用が 2000 字を超えたら拒否（`normAnchor` が途中で切って、再探索できない引用にならないように）。
  6. **`prefix`/`suffix`**：設計に 32 字と 64 字の食い違いがあった。実装は、**橋が 32 字を送り、検査は 64 字まで受ける**（見える形が 64 字を超えたら、引用から遠い側を切る）。
  7. **`sel` は切らない**：200 字を超える `sel` は、切らずに持たない扱い（切った selector は別の要素を指すため）。`\uXXXX` は 1 字と数える。画面で整えた `sel` をサーバーがもう一度整えても同じ（`normSel`）。
  8. **ブロックの `id`・`hash`・`tag` の形**：`id` は `/^f[0-9]{1,6}$/` で重複なし、`hash` は `/^[0-9a-z]{1,16}$/`、`tag` は標準名か `custom`。橋は、この形で出す。
  9. **未知のキー**：`parsePick` と同じく、余分なキーのあるメッセージは**全体を捨てる**（キーだけ落とす形ではない）。そのほか `parsePick` が持たない点を足した：自分の持つキーだけを読む（継承したキーでは通らない）・配列は要素を読む前に長さで断る・`rev` は文書と一致すること。
- **実測**：新しい試験 34 件。39 通りの変異のうち、38 通りで試験が落ちた（残り 1 通り〔`s >= e` の判定〕は、別の検査が同じことを保証する等価な変異で、判定は明示のため残した）。`reveal` を一本化したあとの出力は、20 万個の乱数入力で旧実装と一致した（使い捨ての比較で、試験には残していない）。基準と変更後の `rikai.js` で同じ操作列を流して、21 ファイルがすべて一致した。
- **未確認・既知の制約**：橋のスクリプトとの往復は S1B 以降。枠が再読み込みされて `rev` が 1 に戻ったときの扱いは、S3 の受け口で決める（`rev` が前より新しいかは、検査しない：呼ぶ側の責任）。実際の Chrome では試していない。

### S0b 位置の整理（入った）

**見た目は 1px も変えない**。`DocModel.locs` を直接読んでいた箇所（丸の高さ・範囲の枠・線・密度ストリップ・目次・`scrollIntoView`・`.linked`・ブロックの同一判定）を、2 つの窓口に集めた：

- **`store/doc.ts`（構造）**：`locKind`・`locEl`・`locEls`・`locBlockEl`・`locRatio`・`docOrder`。
- **`overlay/locs.ts`（新。測る・スクロール）**：`locBoxes`・`locLines`/`markLines`・`locTop`・`badgeTop`・`locRegion`/`regionGeom`・`scrollToLoc`。
- **規則**：`DocModel.locs` の中身は、窓口の外から読まない。種類（`ThreadLoc` の `kind: 'frame'`）を足す場所は、窓口の `switch` だけ（どの `switch` にも `default` を置かず、足し忘れは型エラーになる）。
- **`locTop` と `badgeTop` の 2 本立て**：もとのコードで、範囲の高さの定義が 2 通りあった（密度ストリップはブロックの上下に収める・丸は html-app の比率の収めだけ）。1 つにすると、極端な比率で 1px 以上変わるため、そのまま 2 本にした。
- **実測（差 0）**：見本（コメント 30 件：文 22・範囲 5・ブロック 3）で、幅 1360・1100・760、ライト・ダーク。各スクロール位置と操作のあとの `getBoundingClientRect` 607,400 値が、変更の前後で差 0。窓口を壊したビルド 2 種では差が出た（測る道具の確認）。特性テスト 20 件を足した。
- **未確認・残り**：`locEl` が 4 か所に残る（`focusBlock.threadsInBlock`・`Outline.tsx`・`ThreadsPanel` の `composerSlot`・`docOrder`）。どれも DOM の順序・包含を使う処理で、`'frame'` を足すときは順序の窓口が別に要る。`pending`（入力中の対象）は `ThreadLoc` ではなく `DocModel.pending` の要素で、いまも要素を直接測っている。ブロックの位置を直接見る e2e は薄い（実測と Vitest で捕まえる）。

### S1 データ・表示（入った）

「契約」の SCHEMA・ファイル・API・CLI・画面の項のとおり。段階の固有の点：

- **`SCHEMA` 2 と枠の配信**：`SCHEMA = 2`・`schemaFor`。古い rikai で実測すると、版 2 のトピックは `status`・`apply`・`pull` のどれも、既存の 409「新しい rikai に更新してください」になった。`GET /appframe/…/page` は、`frameDocument(html, mode, { page: true })` で包む（`APP_CSP`・nosniff・no-store・Referrer・DNS 先読み off・合言葉・`Host`・`Origin` の検査は、html-app の枠と同じ。ヘッダーの一致は試験で確認）。`frameDocument` は `opts.page` で橋の `MAXH` を 30000 にし、`PAGE_BRIDGE_SOURCE` を別の `<script>` で後ろに足す（`BRIDGE_SOURCE` の html-app 用の出力は、1 バイトも変えない）。
- **設計書からの変更・追加**：①**下の余白の測り（`tail`）**：`body{margin:0}` の下で、最後の要素の下の余白が body の外へ抜けると、枠の中に縦のスクロールバーが出た（e2e で再現）。ページ用の測りにだけ、その余白を高さに足す。②`describe()` に、`window.__rikaiBlockOf` が関数なら `m.block` を足す 3 行を入れた（S1B の頼み。html-app の枠には関数がなく、送る値は同じ）。③「変更を重ねる」は、無効（`title` で理由）ではなく、**出さない**。④読み込みの失敗は、`load` から 4 秒たっても高さの知らせが来ないとき、説明と「もう一度読み込む」を出す。⑤HTML ページの分岐は、`Article.tsx` ではなく `App.tsx` に最小の行で足した（S0b の所有ファイルと衝突させないため）。⑥コメントの入口（`Interact`）は、HTML ページでは出さない。
- **golden**：同じ操作（`new`・コメント・`submit`・`pull`・`apply`・`status`）を、基準と新しい `rikai.js` で流し、時刻とルートを正規化して比べた。`meta.json`・`threads.json`・ページ・round・出力・ファイル一覧が、すべて同じ。
- **実測（実際の Chrome・e2e）**：表示・高さの追従（2400 超）・幅 1920／1360／760・余白 5 パターン・版の切り替え・ダーク・読み込み失敗・2MB ちょうどと +1 バイト。**安全**：親・top・localStorage・cookie・nav・`window.open`・origin・fetch・XHR・画像、`</body>` 後の script・CSP の `<meta>`・`<base>` がある細工ページ。外へ出ようとした画像・スタイルシートは、すべて CSP が止め、応答は 0 件。壊して確認：排他とサイズの検査を外す・`sandbox` に `allow-same-origin` を足す・`schemaFor` の max を外す、を同時に入れて、14 件が落ちた。
- **未確認・既知の制約**：S1B の本物の橋との結合は、S1 の単独では未確認（合成は親が行った）。Chrome 以外のブラウザ、ズーム 110%・125% は未確認。右パネルの案内文「本文の文を選ぶと『コメント』が出ます」は、HTML ページでも出る（コメントの入口は S2 以降）。

### S1B 枠の文字の索引（入った）

橋は `PAGE_BRIDGE_SOURCE`（`server/appframe-page-bridge.ts`）。役目と規則は「方式」の text model。

- **橋の構成**：ES5 の IIFE（`String.raw` の文字列）。`.call`・`.apply`・`.bind`・`JSON`・配列や文字列の組み込み関数・正規表現を使わない。使う組み込みは読み込み時に退避し、呼ぶのも退避した `Reflect.apply`（`parent` も退避）。受けるのは、`message` を `capture` で最初に登録し、`event.source` が退避した `parent` のものだけ。公開するのは `window.__rikaiBlockOf`（`defineProperty` で書換不可）だけで、`window.rikai` は出さない。DOM は書き換えない（強調は `CSS.highlights`・スタイルは `adoptedStyleSheets`。なければ `<style>` を 1 つ）。リスナーは `passive`・観察だけ。
- **親からの入力も、枠が検査する**：型・`rev`・長さ・`id` の形（`l\d+`・`p\d+`）が合わなければ無視。不正な印は、その印だけ捨てる。`located` は、`tid` が重なれば最初の 1 つだけ返す。
- **設計書からの変更点（5 点）**：
  1. **空白は CSS と同じに畳む**（`pre`・`white-space: pre*` は例外）。畳んだ空白の元の位置は、文字ごとに持つ。
  2. `svg` の `text`・`foreignObject`・位置を持つ `tspan` にも、仮想の `\n` を入れる（ラベルがくっつかない）。
  3. 隠れた文字（`display:none`・`hidden`・`aria-hidden`・閉じた `details`）は設計どおり含める。`iframe`・`object`・`embed`・`canvas`/`video`/`audio` の中身・`textarea`・`select` は除く。
  4. **位置なしの判定**（`rects: []`・`ok: false`）：`display:none` は矩形が空になることで、閉じた `details` は `checkVisibility()` で行う（閉じた `details` の中は、Chrome が箱を返すため）。
  5. 文字・ブロック・見出しが前と同じなら、送らず、`rev` も増やさない（完全一致で比較）。
- **契約への追加**：`parsePagePick(data, model)` と `PickBlock`（block つきの `pick` の検査）。`parsePick` は `block` キーを拒否したまま。
- **実測（実際の Chrome）**：
  - **3 種類の HTML**（インフォグラフィック・説明ページ・スライド）：`page-doc` の文字は、枠の本文の文字（空白を除いて比較）と一致した。`::before` と開いた Shadow DOM の文字は含めず、`display:contents` 内・`position:absolute` の文字・SVG の `text` は含めた。閉じた `details` の文字は含めた。
  - **実ドラッグの選択**：5 通り（段落・リスト・表のセル・スライドの見出し・グリッド）で、`quote`・`s`/`e` が一致し、矩形が選んだ文字に ±4px 以内で重なった（実測の `Range` との差は ±3px 以内）。ブロックをまたぐ選択では、引用に仮想の `\n` が入る。
  - **`hl` の画素**：ライト・ダークで、5 状態のすべてが画素で出て、文字は WCAG 4.5 以上。DOM は変わらず、消すと元の画素に戻る。
  - **`devicePixelRatio` 1.25・2**：`locate` の矩形が実際の文字に重なる（x・y は 1px 未満、幅・高さは 2px 未満の差）。枠の中のスクロール後と、幅を 375px に変えた後も同じ。
  - **性能**：要素約 11000 で、読み込みから `page-doc` まで約 130ms。**洪水**：rAF で 240 フレーム書き換え続けて、`page-doc` は 4.2 秒で 13 回（どの 1 秒でも 3 回以下）、最後の状態は届いた。
  - **資料の JS の破壊**：`call`/`apply`/`bind`・`Array`/`String`/`JSON` の組み込み・`Object.prototype` の汚染・`postMessage` と `parent` の差し替え・`body` の削除を受けても、`hl`・`locate`・`probe`・`selection` が動き、差し替えた先には何も漏れない。
  - 橋の壊して確認：7 種の改変（`script` の除外・間引き・`event.source` の検査・`hl` の `rev` の検査・空白の畳み・`postMessage`/`charCodeAt` の呼び方）で、試験が落ちた。e2e の不安定さは、橋ではなく試験の待ち方（途中の `selection` に当たる）と、ブラウザがドラッグの入力を 1〜3% 落とすことだった。待ち方を最終の引用との一致にし、ドラッグを最大 3 回までやり直す形に直して、320 回中 0 失敗。
- **未確認・既知の制約**：実際の画面（S3）に組み込んだ状態は未確認。Shadow DOM・`iframe` の中・`contenteditable`・`::before`/`::after` の文字・`text-transform`・`<input>` の値は、text model に入らない。畳んだ空白の途中は、最初の 1 文字に当たる。作り直しの契機は `childList`/`characterData` で、**属性だけの変更**（class で `display` が変わるなど）は、次の `load`・`resize`・700ms/2s の再計算か次の DOM 変更まで反映されない。資料が `data-theme` に従わないのに、ユーザー操作でダークにされると、強調はダークの配色になり、ライトの資料の上では薄く見える。`selection` の `rect` は選択全体の囲む矩形（`ActionBar` の位置の決め方は S3）。親が `page-doc` より先に `hl` を送る競合は、`rev` が違う `hl` を枠が無視し、親が再送する設計に任せている（未確認）。

### S5a `where`（入った）

`rikai pull`/`poll`/`watch` の `where` に、HTML ページのコメントの `vN.html` の行を出す（`shared/where-html.ts`。依存なし）。`sel` を `RoundAnchor` に通した（Markdown の round は 1 バイトも変わらない）。

- **設計**：HTML を 1 回走査して、①見える文字（空白をすべて除いたもの）と、各文字のソースの位置 ②見出し（`h1`〜`h3`・`role=heading`） ③要素の木 ④実体参照（`&amp;`・`&nbsp;`・`&#x…;`・主な名前つき約 130 個）の元の位置、を作る。
  - 数えないもの：タグ・属性・コメント・`<script>`/`<style>`・`noscript`/`template`/`textarea`/`select`・head の `title`・svg の `title`/`desc`/`metadata`。枠の橋の text model と同じ範囲（隠れた文字は、橋と同じく数える）。
  - 引用は、本文と両方から空白をすべて落として比べる（橋がブロックの境に入れる仮想の `\n` は、サーバーには CSS が分からないため）。`lines` は、引用の最初の文字から最後の文字までの行。タグ・改行・実体参照をまたいでも `approx` にならない。
  - 同じ引用が複数あるときは、前後の文脈（prefix/suffix）の一致文字数で決める。同点・一致が 2 文字未満・出現が 200 超は、決めない（`null`）。
  - 要素（`sel`）は、橋の `selectorOf` の形（`tag#id`・`tag.class:nth-of-type(n)` を ` > ` でつないだもの・`CSS.escape` の戻し込み）を、ソースの木で探す。木は、省略された終了タグ（`p`/`li`/`dd`/`tr`/`td`）と暗黙の `tbody`/`html`/`head`/`body` を簡易に補う（ブラウザの木と細部が違いうる）ので、**1 つに決まり、文字が合う（照合できないときは selector だけ頼る）ときだけ**使う。照合の手がかり（`frameMeta.pick.text`〔枠の自己申告〕・`anchor.blockText`）は、確かめるだけに使い、位置の決定には使わない。
  - 引用と `sel` が両方あれば、要素の中に絞って探す。要素の中でも決められなければ、要素全体の行（`approx: true`）。それ以外の `approx` は出さない。
  - **`block` は HTML には付けない**（ブロックは CSS で決まり、サーバーには分からない。`Where.block` を省略可にした。Markdown は今まで通り付く）。`headings` は `h1`〜`h3` の階層で各 100 字まで。行は `\n` で数える。上限は 1 版の上限（2MB）で、超えたら解析せず `null`。
  - `follow` は HTML では出さないまま（設計どおり）。`peek` に行の範囲を指定する機能は、もとからない。
- **精度の実測**（作り物の HTML 20 種：インフォグラフィック・スライド・表・実体参照・インライン要素・同じ文の重複・省略された終了タグ・`html`/`head`/`body` なしの断片・大文字タグ・`template`/`noscript` など。選択は、本物の橋を jsdom で動かして得た `quote`/`prefix`/`suffix`。正解は jsdom〔parse5〕のソースの位置）：

  | 種類 | 件数 | 正しい行 | 出さない（null） | 誤った行 |
  |---|---|---|---|---|
  | 引用（文脈あり） | 733 | 727（99.2%） | 6 | **0** |
  | 引用（文脈なし：同じ文は決められないのが正解） | 733 | 683 | 50 | **0** |
  | 要素（`sel`） | 169 | 169（100%） | 0 | **0** |

  null の 6 件は、辞書にない実体参照（`&bigstar;`）を含む引用だけ。**性能**：1MB で解析と `where` が約 20〜35ms。60,000 段の入れ子を含む入力でも合計 2 秒未満（最初は O(n²) で 5 秒かかり、探す深さの上限 128 を入れて直した）。壊して確認：17 種の改変で試験が落ちた。
- **未確認・既知の制約**：e2e と実際の Chrome は未確認。ブラウザの木とサーバーの木の差は、jsdom との比較でしか測っていない。辞書にない実体参照は `null`。行は `\n` だけで数える（単独の `\r` 区切りは未対応）。橋が `reveal` した引用（見えない文字を `\uXXXX` にしたもの）は、ソースの生の文字と合わず `null`。見本 20 種は自作で、実際の AI が書いた HTML ではない。

### S6 並べて比べる・書き出し（入った）

- **並べて比べる**：左右の版を、**読み取り専用の枠 2 つ**で並べる（本文の枠と同じ作り：`sandbox="allow-scripts"`・`/appframe/…/<版>/page`）。比較用ツールバーで、幅（375/768/1280/1920/自動）と外観（ライト／ダーク）が左右そろう。枠は `remember:false` で登録し、閉じても本文の枠の幅・外観の覚えに混ざらない。入口と操作（版の選択・閉じる・Esc）は Markdown と同じ。「変更を重ねる」「変更のある所だけ」は出さない。読み込みに失敗した枠には、説明と「もう一度読み込む」を出す。
  - **ソースの差分**：枠の下に折りたたみで置く（件数の札・行番号つき・変更の前後 3 行だけ残して畳む。開いたときに初めて組み立てる）。行単位にしたのは、AI が版を直すときに行単位でまとまって変わり、巨大な HTML でも固まらないため（計算にも、描く量にも上限がある）。`compare/comparePage.ts`・`compare/sourceDiff.ts`。
  - S1 が隠していた「並べて比べる」を、HTML ページでも出すよう `DocBar` を直した。
- **書き出し**：サーバーが配る `/appframe/…/page` に CSP の `<meta>` を足して `srcdoc` に入れ、`sandbox="allow-scripts"` の `iframe` で包む（`doc/export/exportPageDoc.ts`：`buildPageDocument`・`auditPageExport`）。ホストの CSP は `HOST_CSP`。外観のボタンとソースのダウンロードのボタンつき（目次はなし）。ホストのスクリプトは `PAGE_HOST_SCRIPT`（`exportPageScript.ts`。高さの上限は `PAGE_MAX_HEIGHT`。`HOST_SCRIPT` は 1 バイトも変えない）。「HTML のソースをダウンロード」は、元の HTML を base64 の `<template id="rk-src">` に入れ、バイト単位で一致する。ファイル名：書き出しは `<topic>-v<N>-export.html`、元のソースの保存は `<topic>-v<N>.html`。
  - **検査の分け方**：`auditExport` の骨組み・枠・属性の検査を `auditHead`/`auditBody` に切り出し、Markdown とページで共有した。`auditPageExport` は、次に加えて Markdown の部品の混入を拒む：枠がちょうど 1 つ・`srcdoc` の CSP が `default-src`/`img-src`/`font-src`/`frame-src`/`object-src`/`base-uri`/`form-action`/`connect-src` をすべて止めている・ソースの `<template>` が固定の形。
  - **巨大・遅いページ**：`measureFrameHeight` は、最後の知らせから 0.6 秒・全体で 4 秒で必ず終わる。測れなければ高さ 720px（`PAGE_FALLBACK_HEIGHT`）で書き出す。
- **実測**：
  - Markdown の出力は前後で不変（書き出し文書全体・`HOST_SCRIPT`・`EXPORT_CSS`/`TOC_CSS`・「並べて比べる」の DOM が、43848 バイトのまま一致）。
  - **書き出して `file://` で開いた安全の確認**：`fetch`・XHR・画像・外部スクリプト・入れ子の枠・`window.parent`・`top`・`window.open`・`localStorage` は、すべて止まった（外への要求は 0）。`</body>` の後の `<script>`・自前の CSP の `<meta>`・`<base>`・`</template>`・`</script>`・`"` があっても、ホストのスクリプト・枠・template は 1 つのまま。`<meta refresh>`・`location`・リンク・フォームの送信は、ホストの CSP の `frame-src about:` が止め、要求は出ず、枠はエラーページになる（自分自身が壊れるだけ）。
  - 壊して確認：`frameBlock` に `allow-same-origin` を足して検査も外すと、e2e で `parent:string,top:touched` となり、隔離が破れるのを捕まえた。ほか 7 種（ホストのスクリプトの一致検査・`srcdoc` の CSP の検査・枠が 1 つかの検査・測りの上限・比べる枠の `page: true`・`remember:true` など）で、対応する試験が落ちた。
- **未確認・既知の制約**：Chrome 以外のブラウザは未確認。外観の切り替えは、配色への対応を示したページ（`var(--color-*)`）だけで確かめた（対応しないページは常にライト）。書き出した文書の WebRTC・DNS の先読みは、既存の既知の限界のまま（今回は検査していない）。

### S7 AI への指示・eval（入った：草稿）

- **`skills/rikai/references/html-page.md`**（新）：いつ使うか（文章が主役なら Markdown・文章に図を足すなら show-me・途中に触れる部品が 1 つなら `html-app`・ページ全体が見た目なら HTML のページ。迷ったら Markdown。ページごとに種類が決まり、混ぜず、変えない）・作る・直す・足す（`new --html`・`apply` の `revisions[].html`/`pages[].html`・種類が合わないときのエラー文・1 版 2MB）・書き方（構造・本物のテキスト・外へ出ない・幅と高さ〔`100vh` 禁止〕・ダーク〔橋の色変数／`color-scheme`＋`data-theme`。`prefers-color-scheme` は使わない〕・スライドの作法）・書いたあとの確認。`html-page-examples.md`（新）に、スライド・比較表・タブの例。`SKILL.md` に、補助ファイルの 1 行・「どの形にするか」・`--html`・`apply` の `html` を足した。
- **eval の新しい軸 `htmlPage`**：`expect.htmlPage` は `create`・`revise`・`none` の 3 つ。新ケース `html-revise`・`html-create`・`html-keep-md`。採点は `eval/html-page.ts`（完全な文書・骨組み・`id` が 3 つ以上・canvas や `::before` の文字がない・見える文字 40 字以上・外部資源がない・500KB 以内・`100vh` がない・`prefers-color-scheme` がない、など）。
- **実測**：`pnpm run eval:dry` は全 12 ケースが満点で、悪い見本（22 通り）が、狙った軸で落ちる。例の HTML 3 つは、実際の Chrome で、幅 375・768・1280（ライト）と 375・1280（ダーク）で横にはみ出さず、CSP の違反 0 件。`page-doc` の `text` に、見出し・段落・カード・SVG の `<text>`・隠れたタブの文字が入り、`::before`・canvas の文字は入らない。
- **未確認・既知の制約**：**実際の AI が、この指示だけで使える HTML を作るか**は未確認（`pnpm run eval` を流していない）。`new --html` の標準入力は JSON ではないので、eval では採点できず、同じ規則を `apply` の `html` で見る。eval の大きさ目安（500KB）は実装側の仮の値。`apply` の助言の警告（外部参照・`100vh`）は、実装にまだなく、案内もしていない。**要素を選ぶ・幅の切り替え・文字／範囲のコメントの案内、`where` の読み方（HTML 版）は、S2〜S5 のあと**（確定は S3 のあと）に足す。

## 最大のリスク

1. **枠の座標の変換**：スクロール・縮小（`transform: scale`）・ブラウザのズーム・`resize` の遅れ・枠の中のアニメーション・`100vh` の循環で `overflow-y: auto` になった枠。対策：枠の座標で持って描くときに変換・`locate` を 100ms でまとめて取り直す・幅 375〜1920 とズームの実測（目標 ±1px）。**S1B で実測済み**：`devicePixelRatio` 1.25・2、枠の中のスクロール後、幅 375px で、`locate` の矩形が文字に重なる（x・y は 1px 未満の差）。**画面に組み込んだ状態（親の座標変換）は S3：未確認**。アニメーション中の矩形はずれうる（既知の制約）。
2. **文字の索引のずれ**：描画（強調・矩形）と選択（`quote`）が、同じ文字の並びを使うことが前提。**S1B で実測済み**：実ドラッグ 5 通りで `quote`・`s`/`e` が一致。隠れた文字・`br`・ブロックの境・`<ruby>`・`<bdi>`・`white-space: pre` の一部と、`contenteditable` は、**未確認**。
3. **AI が書く HTML の品質**：`100vh`・外部参照・`prefers-color-scheme`・`::before` の文字・`id` なし・巨大な `base64`。対策：`references/html-page.md` と `SKILL.md`・eval のケース（**S7 で入った**）。`apply` の助言の警告（`http(s)://` の `src`・`href`・`url()`・`@import`・`<link rel=stylesheet>`・`<form>`・`100vh`。警告だけで断らない）は**未**。確認方法：その指示だけを読んだ AI に作らせて、枠で開く（**未確認**）。

そのほか：巨大な HTML の性能（再構築のまとめ・上限・1 回の `locate` で返す矩形は 1 スレッド 8 まで・`snapshot` は重なる要素だけを複製）・Highlight API の挙動（`::highlight()` は背景色だけ。名前は `rk-*`）。

## 見送るもの

- スライドの発表モード・スライドの切り替えの操作
- 「変更を重ねる」・並べて比べるのブロック単位の対応づけ
- `page:` リンク・外部リンクを開く操作
- 拡大表示（F37・F43）をページの枠に
- 枠の中の `iframe`・開いた Shadow DOM・`contenteditable` の編集の取り込み
- `assets/` の参照を `data:` に置き換える配信
- 枠の中の文字の編集（コメントだけ。直すのは AI）・枠からの `rikai.comment()`（F42 で入れないと決めた）
- `md` ⇄ `html` の変換・1 つの資料への混在
- キーボードショートカットの新設
- サーバー側の `follow[]`（HTML）

## 確認の方針と未確認

- 自動テスト（`pnpm test`）：橋の検査の敵意のある入力・`revealWithMap`・擬似の窓での橋のスクリプト・座標の変換・`normApply`・既存 `md` トピックの `meta.json` が変わらないこと（golden）・`where-html`・書き出しの再検査。足した試験は、実装を壊して落ちることを確かめる。`applyFrameHighlights`（Markdown と同じ結果）は S3 で足す。
- e2e（実際の Chrome）：入った段階の分は、表示・橋（text model・選択・`hl`・`locate`）・**安全**（`allow-same-origin` がない・`APP_CSP`・敵意のある枠で画面が壊れない）・並べて比べる・書き出し・退行（既存の spec が通る。S0b は差 0）。**未**：文字列／要素／範囲のコメントの端から端まで（`poll` → `apply` → 強調が残る）・F56（S2〜S5b）。
- **未確認**：S1B 以外の実ブラウザ（Safari・Firefox）での Highlight API・`caretPositionFromPoint` の挙動・実際の画面に組み込んだ座標の変換・`shared/reanchor.ts` の本体の細部・`web/panel/*` の全体・実際の AI による HTML ページの作成。各段階の「未確認」は、上の節のとおり。実装の状態・確認の結果は [status.md](../status.md)・[verification.md](../verification.md)。
