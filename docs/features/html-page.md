# html-page（ページ全体が HTML の資料）

この文書は、[SPEC.md](../../SPEC.md) の「機能要件」のうち、**html-page（ページ全体が HTML の資料。`show-me` 型）**を扱う。[SPEC.md の機能一覧へ戻る](../../SPEC.md#3-機能要件)。実装の状態・確認は [docs/status.md](../status.md)。

**F72（実装済み：S0〜S7 のすべて。確認済み〔e2e は全体 2 回・独立レビューなし・利用者の承認：あり（2026-12-02、PR #88・#89 のマージの依頼）〕）**。見出しは下の「[F72 完全に HTML のページ](#f72-完全に-html-のページ)」で、SPEC.md の機能一覧（§3）に 1 行ある。ブランチ `feat/html-page`・**マージ済み（PR #88・#89。リリースの公開は未確認）**。方式の決定は ADR：[0079 HTML ページは隔離した枠に入れる](../decisions/0079-html-page-isolated-frame.md)・[0080 SCHEMA 2](../decisions/0080-schema-2.md)・[0081 ページのコメントは、枠の文字の索引（文字列）の上に置く](../decisions/0081-html-page-comments-on-text-model.md)・[0082 枠の中の選択の信頼](../decisions/0082-page-selection-trust.md)。

この文書は、**設計の要点**と、**各段階の実装（設計書からの変更点・実測・未確認・既知の制約）**を残す（担当の設計書〔基準：`main` 0.1.14〕は、リポジトリの外にあり、消えうるため）。設計と実装が違う所は、「実装では」と書いて、設計を直してある（同じことを 2 か所に書かない）。**確認していないことは、「未確認」と書く。** 最終の件数（Vitest 2007・e2e 807 通過）は [verification.md](../verification.md) の「親による全体の再確認（F72。2026-12-02）」。

本文中の「§6」「§7」「§8」は、[SPEC.md](../../SPEC.md) の同じ番号の節を指す。

この文書の機能：

- [F72 完全に HTML のページ](#f72-完全に-html-のページ)

関連の機能（本文が参照するもの）：[F28・F40・F42・F45](html-app.md)（html-app の枠・橋・要素を選ぶ・枠から取った情報）・[F36](appearance.md#f36-外観のモードを選べる)・[F37](zoom.md#f37-本文の画像と図を拡大表示できる)・[F43](zoom.md#f43-個別表示でコメントする)・[F44](versions.md#f44-版を並べて比べる)・[F50](versions.md#f50-markdown-を保存)・[F56](region-element.md#f56-コメントの印を隠せる)・[F61](topics-pages.md#f61-見出しの目次)・[F70](versions.md#f70-コメントの位置を近い文へ付け替える自動の付け替え要確認孤児手動の付け直し)・[F71](versions.md#f71-html-を保存)。

### F72 完全に HTML のページ

**ページ全体が HTML の資料**（図解・インフォグラフィック・スライド・比較表。`rikai new <topic> --html`）を、**隔離した枠**で見せ、**文字列・範囲・要素**にコメントを付けられる。版が残り、「AI に送る」で AI が返信・新しい版を作る（利用者の依頼：2026-12-02。下の「1. 利用者の意図」）。方式は「2. 方式」（ADR：0079・0081・0082）、契約は「5. 契約」、段階ごとの実装は「実装の段階」。

**状態**：**実装済み（S0〜S7 のすべて：確認済み。e2e は全体 2 回・独立レビューなし・利用者の承認：あり〔2026-12-02、PR #88・#89 のマージの依頼〕）**（ブランチ `feat/html-page`。**マージ済み〔PR #88・#89〕。リリースの公開は未確認**。版は 0.2.0）。実装の状態の正本は [status.md](../status.md)。段階ごとの状態は、下の表。

| 段階 | 状態 |
|---|---|
| S0 契約 | **入った** |
| S0b 位置の整理 | **入った** |
| S1 データ・表示 | **入った** |
| S1B 枠の文字の索引 | **入った**（橋。画面の受け口は S3） |
| S2 要素のコメント | **入った**（S2b を含む） |
| S3 文字列のコメント | **入った** |
| S4 範囲のコメント | **入った** |
| S5a `where` | **入った**（`where-html`） |
| S5b 版の追従・目次 | **入った** |
| S6 比べる・書き出し | **入った** |
| S7 AI への指示・eval | **入った**（`where` の読み方を足した：コミット 3d9f9c1） |

**いまの利用者の見え方**：`rikai new <topic> --html` で作り、枠で表示し、版を切り替え、並べて比べ、HTML のソースと、HTML のページそのもの（[S6 の続き](#s6-の続きページそのものの書き出し021入った)）を保存できる。**コメントは 3 種類**付けられる：

- **文字列**（S3）：枠の中の文を選ぶと「コメント」が出る。
- **要素**（S2）：ページの上のバー（`.pagebar`）の「要素を選ぶ」で、枠の中の要素を選ぶ。
- **範囲**（S4）：右下の「範囲を選ぶ」で、矩形をドラッグする。範囲の画像が付く。

付けたコメントは、枠の中の強調（要素は外枠）・番号の丸・右のカード・関連の線・密度ストリップに出て、「AI に送る」で `poll` に `quote`・`prefix`・`suffix` か `sel`、そして `where`（`vN.html` の行）が届く。版を進めると、移った文は付け替わり、確信が低いものは「要確認」になり、見つからないものは位置なしになる（S5b）。左の目次に、ページの見出し（`h1`〜`h3`）が出る（S5b）。見送ったものは「見送るもの」。

**0.3.0 から（[F73 スライドモード](slides.md)）**：`<section class="slide">` を 2 枚以上持つ HTML ページは、「スライド」として、**いつも「スライド」で開く**（1 枚ずつ・解説・コメントのラベル・確認問題。**スライドは静止した 1 枚の絵で、動き・段階表示はない**：利用者の決定〔2026-12-12〕）。**「通常」へ戻す切り替えは、ない**（当初あった「通常｜スライド」は、利用者の依頼〔2026-12-12〕で廃止した）。この文書の記述は、**`data-no-deck` のページと、規約のないページ**（いままでの縦に並ぶ表示）の話。旧い指示で作った `vw`・`aspect-ratio`・`100vh` のスライドは、スライド表示（1920×1080 の舞台に縮小）で見た目が変わるので、崩れるときは、AI に書き直させるか、`<body data-no-deck>` を付ける（縦に並べて見る入口を足す案は、利用者の判断待ち：[slides.md](slides.md#リスクと未確認)）。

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

**橋と親の分担（実装の状態）**：**枠の側（`PAGE_BRIDGE_SOURCE`）は S1B で入り、S3 で、信頼できる操作の印と `moved`・`over` を足した**。**親（画面）の側は、S2〜S5b で入った**（`htmlpage/*`）：枠 1 つぶんの状態は、ストアに置かず、`pageComments`（React の外のクロージャ。枠の寿命と同じ）に持つ。位置は `useDoc` の `DocModel` に `ThreadLoc` の `'frame'` として書き、選んだ文は `pageSel`（Zustand。`store/pageSel.ts`）に、目次の見出しは `pageOutline`（Zustand。`store/pageOutline.ts`。2026-12-02 の整理で、どちらも `htmlpage/` から `store/` へ移し、`layout ⇄ htmlpage` の循環をなくした）に書く（ADR：[0081](../decisions/0081-html-page-comments-on-text-model.md)）。下の表は、3 種類の実現。

**3 種類のコメントの実現**：

| 種類 | 実装 |
|---|---|
| 文字列（S3） | 橋が、枠の中の選択（`selectionchange`・`mouseup`・`keyup`）を、text model のオフセットにして `selection`（`quote`〔2000 字まで〕・`prefix`・`suffix`〔32 字〕・`blockId`・`blockHash`・矩形）で送る。**利用者が選んだ選択だけ**を送る（信頼の 3 段：S3 の節。ADR：[0082](../decisions/0082-page-selection-trust.md)）。親は、検査して `Anchor` を作り、`pageSel` に入れ、`ActionBar` を選択の近く（矩形の右端 +24・上端 −38）に出す（親の `document` は、枠の中の選択を見られない）。強調は `hl`（`CSS.highlights`）。`CSS.highlights` がない枠は、矩形を枠の上に半透明で重ねる（押せない層） |
| 範囲（矩形。S4） | ドラッグは既存の `RegionSelect`（枠の上のオーバーレイ）。基準は、親が `probe` を送り、橋が `probed { base }`（矩形の左上を含むブロック。画像・`svg`・`canvas` があれば、その最初のもの）を返す。比率は、既存の `ratioRect`（基準のブロックに対する比率なので、ページの高さが版で変わってもずれにくい）。範囲の画像は、`snapshot-req` に `rect` を足して、**枠自身に撮らせる**（範囲と重なる要素だけを複製。撮れないとき〔要素が多すぎる・時間切れ・検査に通らない〕はトーストで知らせ、位置だけのコメント）。`rect` は、ページの橋ではなく **`BRIDGE_SOURCE` の `snapshot` に足した**（S4 の節） |
| 要素（S2） | 既存の `pick-start`（選択モード）を使い、`pick` に省略できる `block` を足す（`describe()` が `window.__rikaiBlockOf` から `block` を足し、親の検査は `parsePagePick`）。**選択モードのときだけ**親が `pick` を受ける（F42）。`Anchor.sel`（要素の selector）を持つ。入口は、ページの上のバー（`.pagebar`）に置く `AppToolbar`（幅・外観・要素を選ぶ）。バーは、スクロールしても `#docscroll` の上端に固定される（下の方でも選べる）。外枠（`pgblk`）・番号の丸・入力中の強調は、選んだ要素に重なり、上端付近ではバーの下に潜る（バーは z-index 4） |

**ブロックの決め方（橋）**：**実装では**、① `h1〜h6`・`p`・`li`・`dt`・`dd`・`pre`・`blockquote`・`figcaption`・`caption`・`summary`・`td`・`th` ② `img`・`canvas`・`video`・`table`・`figure`・最も外側の `svg` ③ `display` が `inline`・`contents` でない要素で、直接の子に空白でない文字を持つもの（①②の中にあるものは、別にしない） ④ 明示の `[data-rikai-block]`。①②④は入れ子にできる。`blockId` は `f0`・`f1`…（画面の `b<n>` と見分ける）。`blockHash` は**橋が計算**し、親は再計算せず比べるだけ（実装を 2 つにしない）。文字は、空白を畳んだ文字の djb2（`web/lib/dom.ts` の `hash`）。メディアは `tag|alt|aria-label|<title>|viewBox|子の数`。

**text model の規則**（**実装では**）：`document.body` のテキストノード（`script`・`style`・`noscript`・`template`・`head`・`svg` の `title`・`desc`・`metadata`・`iframe`・`object`・`embed`・`canvas`/`video`/`audio` の中身・`textarea`・`select`・橋の要素などを除く）。

- **空白は、CSS と同じに畳む**（`white-space: normal` の連続した空白・改行は 1 つの空白。ブロックの先頭・末尾・`<br>` の前後は落とす。`pre`・`white-space: pre*` はそのまま）。HTML の字下げが、引用・ハッシュ・前後の文脈に混ざらないため。畳んだ空白の元の位置は、文字ごとに持つ（設計は、生の文字のままだった）。
- **隠れた文字（`display: none`・`hidden`・`aria-hidden`・閉じた `details`）も含める**（タブ・アコーディオンの切り替えで、コメントの位置がずれない。隠れている間は、矩形が空＝位置なし）。
- ブロックの境・`<br>`・`svg` の `text`・`foreignObject`・位置を持つ `tspan` に、仮想の `\n`（ノードを持たない。続けて入れない）。
- **作り直し**：読み込み後・`MutationObserver`（`childList`・`characterData`・`subtree`）・`resize`・フォント読み込み後に、**350ms に 1 回まで**（設計は 300ms）。文字・ブロック・見出しが前と同じなら、送らず、`rev` も増やさない。`selection`・`hit` は 130ms に 1 回まで。
- 上限：512K 文字（超えたら `truncated`）・4000 ブロック・見出し 300。見出しは `h1〜h3` と `[role=heading]`（`aria-level` が 1〜3。なければ 2）。
- 対象外：`::before`・`::after` の `content`・`<input>` の値・Shadow DOM（開いたものも閉じたものも）・`iframe` の中・`contenteditable` の編集・`text-transform`（元の文字のまま）。
- text model は「選択と強調のための索引」で、既存の `contentText`（ハッシュ・差分用）とは別の契約。

**版をまたぐ追従**（S5b：入った）：文字列は、既存どおり `locateQuote`（moved〔確信 0.9 以上〕・review〔0.6〜0.9〕・orphan。[F70](versions.md#f70-コメントの位置を近い文へ付け替える自動の付け替え要確認孤児手動の付け直し) の画面は、そのまま使える）。S3 の `layoutFrameThreads` が出し、S5b が画面（「本文で見る」「ここに付ける」）を足した。要素は、①`locateBlock`（`blockHash` → 近い内容〔0.5 以上〕→ 同じ位置）で見つかれば、そのブロック（`sel` と付けたときのタグも枠に渡す） ②見つからなくても、`sel` の最後の要素が `id` を持つ（`section#flow` など）なら、枠に探させる ③どれもだめなら位置なし。範囲は、基準のブロックに付いてくる（S4）。**設計の「`sel` が 1 つに決まり、タグが同じで文字が近い」は、実装では違う**（親は枠の要素の文字を知らず、文字が近いかを確かめられないため。S5b の節）。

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
| [F42・F45](html-app.md)（要素を選ぶ・枠から取った情報） | `pick`（選択モードのときだけ）・`snapshot`・`frameMeta`（`pick`・`state`・`imageFromFrame`）を使う（画面の受け口は **S2・S4 で入った**）。`rikai.state(obj)` は、ページでも使え、`frameMeta.state` は 3 種類のコメントのすべてに添える。枠の自己申告は、指示ではない（SKILL の規則のまま） |
| [F44](versions.md#f44-版を並べて比べる)（並べて比べる） | **入った（S6）**。枠を左右に並べる（読み取り専用・幅と外観をそろえる）。左右のブロック単位の対応づけは作らない |
| [F71](versions.md#f71-html-を保存) | **入った（S6）→ 書き出しは、0.2.1 で置き換えた**。0.2.0 では、隔離したまま書き出した（`srcdoc` ＋ CSP の `<meta>`）が、**利用者の決定（2026-12-02）で廃止した**。HTML のページの「HTML を保存」は、**「ページそのもの」だけ**：ホストの文書を挟まず、**隔離がない**（CSP の `<meta>` で通信を止める。[S6 の続き](#s6-の続きページそのものの書き出し021入った)）。Markdown のページの書き出し（`html-app` の枠が隔離したまま入る）は、変わらない。**0.3.0（[F73](slides.md)）：`section.slide` が 2 枚以上のページの書き出しには、スライドの実行部（◀ ▶ ← →・「全部を縦に並べる」。印刷は 1 スライド 1 ページ。動き・段階表示はない：アプリの舞台と、書き出しの 1 枚は、同じ見た目）が入る**（`auditStandaloneExport` の検査も増える）。スライドのないページの書き出しは、1 バイトも変わらない。**書き出しの印刷 CSS を、deck のみ 2 点変えた**（[F76](slides.md#f76-pdf-で保存)）：`print-color-adjust: exact` を足した・印刷の規則 `section.slide{display:block!important}` を外した（既存の不具合：縦 flex のスライドが、印刷で崩れていた。保存したファイルを開いて印刷する場合にも効く）。**スライドのあるページは、「PowerPoint で保存」（背景は画像・文字は編集できるテキストボックスのハイブリッド）と「PDF で保存」（ブラウザの印刷の画面）もできる**（0.3.0：[F75](slides.md#f75-powerpoint-で保存)・[F76](slides.md#f76-pdf-で保存)） |
| [F50](versions.md#f50-markdown-を保存) | **入った（S1）**。HTML のページでは「HTML のソースを保存」（`<トピック>-<ページ>-v<版>.html`。AI が書いた元のまま・橋は入れない）。**0.3.0（[F75](slides.md#f75-powerpoint-で保存)）：スライドのあるページ（`section.slide` が 2 枚以上）では、この「HTML のソースを保存」は上のバーに出ない**（開くと 1920px 固定のスライドが縦に並んで崩れるため。その場所に「PowerPoint で保存」が出る）。deck のソースを保存する手段は、上のバーからはなくなる |
| F56・F61・F37・F43・F36 | F56：枠の強調は `hl` を空にして隠す（**S3 で入った**：印を隠すと、枠の中の強調と、要素の外枠が消え、戻すと戻る）。F61：目次に、枠の見出し（`h1〜h3`）を出す（**S5b で入った**）。F37・F43（拡大表示・個別表示）：ページの枠は対象にしない。F36：枠は `<html data-theme>` に従う（`prefers-color-scheme` は反映しない。**実測**：画面でライトを選んでも、OS がダークなら、枠の `prefers-color-scheme` はダークのままだった〔S7〕） |
| N1 | 外の画像・フォント・スクリプトは、CSP が止める（`img-src data:`・`connect-src 'none'`）。通信は 127.0.0.1 だけのまま。**実測**：枠から外へ出ようとした画像・スタイルシート・fetch・XHR は、すべて止まった（S1・S6） |
| N3 | `sandbox`・`APP_CSP`・サーバーが資料から中身を取り出す、の 3 つを緩めなかった。橋のメッセージの一覧は、下の「契約」が正本。**SPEC N3 と [html-app](html-app.md) の「橋のメッセージの一覧」へ、種類を足す作業は、この文書を直した時点で確認できていない**（`grep` で `page-doc` が SPEC.md にない） |
| N4 | `apply` は、すべて検証してから書く（種類の不一致・サイズ超過・両方指定は 400 で、何も書かない。**入った**） |
| N5 | 依存を足さない（`where-html` の字句解析・`revealWithMap` は自作。**入った**） |

## 5. 契約（S0・S1 で入ったもの）

- **型**（`shared/types.ts`）：`PageKind = 'md' | 'html'`・`PageInfo.kind?`（なければ `md`。**版をまたいで変えない**。`md` ⇄ `html` の変換はしない。`md` のページの子に `html` のページも作れる）・`RoundPage.kind?`・`Anchor.sel?: string`（200 字まで。省略できる＝既存のデータは変わらない）・`RoundAnchor.sel?`（S5a。`FeedbackAnchor` は継承）。
- **検査**（`shared/htmlpage-bridge.ts`・新。手書き・DOM に触れない・厳密で余分なキーを拒否・新しいオブジェクトを返す。**キーの過不足・整数の検査の道具は `shared/frame-check.ts`**）：`PAGE_TEXT_MAX = 512K`・`PAGE_BLOCKS_MAX = 4000`・`PAGE_HEADINGS_MAX = 300`・`PAGE_HTML_MAX = 2MB`・`PAGE_MAX_HEIGHT = 30000`。`parsePageDoc`・`parsePageSel`・`parseLocated`・`parseProbed`・`parseHit`・`parsePagePick`（S1B で足した）・`revealWithMap`（`reveal` と同じ置き換えを行い、元 ⇄ 置き換え後のオフセットの対応表を返す）。`reveal` の規則は `shared/reveal.ts` の `revealEdits`（置き換え箇所の一覧）に一本化した（2026-12-02 の整理で、`htmlapp-bridge.ts` から移した）。
- **橋のメッセージ**（すべて `{ __rikai: 1, type, … }`）：**一覧の正本は、コードの `shared/htmlpage-bridge.ts`**（先頭の一覧が枠 → 画面。画面 → 枠は同じファイルの `PageToFrame`）。**ここには一覧を複製しない**（2026-12-02 の整理で、4 か所にあって食い違っていたものを、この正本へ寄せた。`server/appframe-bridge.ts` のヘッダーも正本を指す）。この文書は、段階ごとの足し方だけを残す：`page-doc`・`selection`・`hit`・`located`・`probed` は S1B、内容のない `moved`・`over` は S3、`pick` の `block` は S3、`locate` の見出し〔`h<n>`〕と候補〔`cand`〕の目標は S5b、`snapshot-req` の省略できる `rect` は S4。`hl` の印の状態は `live`・`resolved`・`active`・`pending`・`cand`。`resize`・`pin`・`state`・`esc`・`snapshot`・`theme`・`pick-start`・`pick-cancel` は、html-app の橋から引き継いだもの。
- **入力の検査（枠から来る値は、非信頼）**：`rev` が古い値は捨てる。`selection.quote` が text model の `[s,e)` と一致すること。`located`・`probed` は、親が出した `id` の、その枠からの、1 回だけ。頻度の上限は、定数（`PAGE_DOC_RATE` 4 回/秒・`PAGE_SELECTION_RATE`・`PAGE_HIT_RATE` 8 回/秒）を決めてあり、**親の受け口（`pageComments`）が、`page-doc`・`selection`・`hit`・`moved`・`over` を、この定数で数えて捨てる**（S3。`moved`・`over` は `PAGE_SELECTION_RATE` と同じ上限。橋の側は、350ms・130ms 以上の間隔で送る）。**`moved` と `over` は、別々に数える**（2026-12-02 の修正：同じ窓で数えていたため、100vh のスライドで枠の中のホイールとポインターの揺らしを重ねると、最後の `moved` が落ち、番号の丸が文より 9.8px ずれたままになることがあった〔実機の Chrome で 12 回中 3 回。修正後は 12 回中 0 回。負荷平均が約 45 のマシン〕）。**`page-doc` が上限を超えたときは、最後の 1 つを覚え、窓が空いたあとに処理する**（同じ修正：以前は捨てていた。jsdom の合成メッセージでの確認で、実機で窓が空く条件の再現は未確認）。**見えない文字**：`page-doc.text` に `revealWithMap` をかけ、引用・前後の文脈・アンカーは置き換え後の文字で持つ（利用者に見えないタグ文字〔U+E0000〜〕の指示を、偽の `selection` で AI へ渡せないようにする。F42・F45 の不変条件）。**既知の制約**：S3 で、利用者の操作の信頼の 3 段（S3 の節）に絞ったが、利用者が枠を操作したあとに、資料の JS が偽造した選択は、通って `ActionBar` を出せる（コメントになるのは、利用者が「コメント」を押して文を書いて送ったときだけ。入力欄に引用が見える）。
- **`SCHEMA`**（ADR：[0080](../decisions/0080-schema-2.md)）：`SCHEMA = 2`。`saveMeta` は `schemaFor`（いまの schema と「html ページがあれば 2、なければ 1」の大きい方）を書く。**html ページのないトピックは、1 バイトも変わらない**（golden で確認）。古い rikai が html ページのあるトピックを開くと、既存の 409（「新しい rikai に更新してください」）になる。
- **ファイル・API・CLI**：版のファイルは `pages/<id>/vN.html`（`pageFileOf(meta, page, v)`。旧 `pageFile` は削除し、`where`・`appframe`・`peek`・`round`・`status`・`submit`・`/api/page`・`new` の呼び出しを移した）。`rikai new <topic> --html`（標準入力が HTML）。`apply` の `pages[]` は `markdown` か `html` の**どちらか 1 つ**・`revisions[]` は種類の合う方だけ（不一致・両方・どちらもなし・2MB 超は、他の誤りと一緒に集めて 400）。`GET /api/page/:slug/:page/:v` は `html` のとき `{ kind: 'html', html }`。**`GET /appframe/:slug/:page/:v/page`（新）**：既存と同じ検査（合言葉・`Host`・`Origin`）で、サーバーが `vN.html` を読み、`APP_CSP` つきで配る（種類違いは 404。2MB 超は 413）。`pull`・`poll`・`status` の出力は、HTML のページのときだけ `file` が `.html` で `kind: 'html'` が付く。`replies[]`・`threads[]`・`watch`・`peek` は変えない。
- **`where`**（S5a。下の節）：`shared/where-html.ts`（新。自作の字句解析）が、`quote` か `sel` から、`vN.html` の行と見出しの階層を求める（手がかりだけ。**見つからなければ出さない**。正本は画面）。
- **AI が版を直すとき**：全文を `revisions[].html` に渡す。コメントが付いた箇所の文字・`id` を、理由なく変えない（変えると orphan になる）。
- **画面**（S1）：`<article id="article" class="htmlpage">` に、隔離した枠（`.appview > .appscale > iframe`、`loading="eager"`）だけを置く（`#article` の ID は残す。`htmlpage/PageFrame.tsx`）。幅は `#article.htmlpage { max-width: 1320px }`（左 40px の余白を含めて、枠は 1280px。読む幅の設定は効かせない）。`docbar` は版の選択だけを出し、「変更を重ねる」は出さない。画像は `data:` だけ（`assets/` の参照は枠の中で読めない）。ページの上のバー（`.pagebar`：既存の `AppToolbar`）は S2 で入った。**バーは、`#docscroll` の上端に固定される**（PR #88。利用者の依頼：2026-12-02）。高さは `--pagebar-h`（31px）の 1 か所で持ち、折り返さず横スクロールする。本文を動かす処理（カード・目次の見出し・「本文で見る」）は、`web/lib/docCover.ts` でバーの高さを引き、見出し・カードはバーの下に着く。実測：バーは窓の高さの 3.4〜3.9%（1360・760・375px 幅）。375px 幅では、本文の列が約 155px で、「要素を選ぶ」は横にスクロールしないと見えない。

## 実装の段階

| 段階 | 状態 | 利用者に見える成果 | 確認方法 | 依存 | 規模 | リスク |
|---|---|---|---|---|---|---|
| **S0 契約** | **入った** | なし（型・検査・擬似の窓の試験の枠組み） | `pnpm test`：`parsePageDoc`・`parsePageSel`・`revealWithMap`・`parseResize(max)` の敵意のある入力 | — | S | 契約の取り違え（以降が、全部依存） |
| **S0b 位置の整理** | **入った** | **なし（見た目は 1px も変えない）** | 既存の e2e と、番号の丸・範囲の枠・線の位置の実測が**差 0** | — | M | 既存の描画を壊す。差 0 の実測で守る |
| **S1 データ・表示** | **入った** | `rikai new --html` で作れて、枠で表示。`apply` の `revisions[].html` で版が増え、`docbar` で切り替わる（コメントは S2〜S4） | `new --html` → 画面。`apply` の排他・サイズ・種類の不一致の 400。`md` のトピックの `meta.json` が 1 バイトも変わらない（golden）。html を持つトピックは `schema: 2` | S0 | M〜L | `pageFile` の呼び出しの取り違え。`SCHEMA` の移行 |
| **S1B 枠の文字の索引** | **入った** | なし（橋だけ） | 擬似の窓で text model の規則。実際の Chrome で、HTML 3 種（見出し・段落・SVG・スライド）の `page-doc` | S0 | M | 規則の抜け。巨大な HTML |
| **S2 要素のコメント** | **入った**（S2b を含む） | ページの上のバー。要素を選ぶと入力欄が開き、送るとカードが出る。外枠・丸・入力中の強調が、選んだ要素に重なる | e2e `htmlpage-pick.spec.ts`：`poll` に `anchor.sel`・`frameMeta.pick`・`where`。選択モード外の偽の `pick` で、下書きができない。外枠・丸が要素の 2px 以内 | S1・S0b | S | `pick` の `block` の追加（`parsePick` の厳密さを保つ） |
| **S3 文字列のコメント** | **入った** | 文を選ぶと「コメント」が出る。強調・番号の丸・線・右のパネル。「AI に送る」で届く | e2e `page-comments.spec.ts`：選択 → `ActionBar` の位置 → 送信 → `poll` の `quote`・`prefix`・`suffix`。強調：`CSS.highlights`（画素）。非対応：矩形の重ね | S1B・S0b・S1 | **L** | 座標の変換・`rev` の競合・隠れた文字・Highlight の対応 |
| **S4 範囲のコメント** | **入った** | 矩形をドラッグして、ページの一部にコメント。範囲の画像が付く | e2e `page-region.spec.ts`：枠の画像（PNG の画素）・`imageFromFrame`・位置だけのコメント・枠の位置（2px 以内） | S3 | M | `snapshot` の範囲切り出し（性能） |
| **S5a `where`** | **入った** | `poll` に `where`（`vN.html` の行・見出しの階層） | 単体の精度の実測（下の節）。`where` の行が `vN.html` と一致 | S1 | M | `where-html` の誤り（嘘の位置を出さない） |
| **S5b 版の追従・目次** | **入った** | 版を進めても強調が残る（移った文は付け替わる／要確認）。目次にページの見出し | e2e `page-follow.spec.ts`：新しい版で強調が残る・文を変えた版で要確認／見つからない・目次の位置 | S3 | M | `sel` の揺れ |
| **S6 差分・並べて比べる・書き出し** | **入った**（書き出しは、0.2.0 の隔離した枠のものを、0.2.1 で廃止して「ページそのもの」にした） | 枠 2 つ＋ソースの差分。「HTML のソースを保存」「HTML を保存」 | e2e：幅・外観の連動（0.2.0 の確認の「`srcdoc`・`sandbox`」は、廃止した書き出しのもの） | S1 | M | 巨大なページの書き出しの検査 |
| **S7 AI・文書・eval** | **入った** | AI が、指示だけで、使える HTML ページを作る | `references/html-page.md`・`SKILL.md`・`pnpm run eval:dry`・SPEC の F-ID・ADR・README。実際の AI での確認は未 | S0（草稿）・S3（確定） | M | AI の品質のばらつき |

**並行**（実装の順の記録）：S0 が最初。S0b ∥ S1 ∥ S1B。S2 ∥ S3（S2 は S0b・S1 が済めば S3 を待たない）。S4 ∥ S5b。S6 は S1 のあと、いつでも。S7 の確定は S3 のあと。共通のファイル（`doc/Article.tsx`・`store/doc.ts`・`overlay/*`・`server/appframe-bridge.ts`・`app.css`・`SKILL.md`・`help.ts`・`cli/main.ts`）は、所有者をファイルごとに 1 人にした。**全段階が `feat/html-page` に入った。リリース（未）**は、S1＋S2＋S3 を 1 つにする案だった（コメントのない HTML ページは価値が半分）。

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
- **未確認・既知の制約**：橋のスクリプトとの往復は S1B 以降。枠が再読み込みされて `rev` が 1 に戻ったときの扱いは、S3 の受け口が決めた（`rev` が戻ったら、矩形と選択を捨てる）。`rev` が前より新しいかは、この検査ではしない（呼ぶ側の責任）。S0 の単独では、実際の Chrome で試していない。

### S0b 位置の整理（入った）

**見た目は 1px も変えない**。`DocModel.locs` を直接読んでいた箇所（丸の高さ・範囲の枠・線・密度ストリップ・目次・`scrollIntoView`・`.linked`・ブロックの同一判定）を、2 つの窓口に集めた：

- **`store/doc.ts`（構造）**：`locKind`・`locEl`・`locEls`・`locBlockEl`・`locRatio`・`docOrder`。
- **`overlay/locs.ts`（新。測る・スクロール）**：`locBoxes`・`locLines`/`markLines`・`locTop`・`badgeTop`・`locRegion`/`regionGeom`・`scrollToLoc`。
- **規則**：`DocModel.locs` の中身は、窓口の外から読まない。種類（`ThreadLoc` の `kind: 'frame'`）を足す場所は、窓口の `switch` だけ（どの `switch` にも `default` を置かず、足し忘れは型エラーになる）。
- **`locTop` と `badgeTop` の 2 本立て**：もとのコードで、範囲の高さの定義が 2 通りあった（密度ストリップはブロックの上下に収める・丸は html-app の比率の収めだけ）。1 つにすると、極端な比率で 1px 以上変わるため、そのまま 2 本にした。
- **実測（差 0）**：見本（コメント 30 件：文 22・範囲 5・ブロック 3）で、幅 1360・1100・760、ライト・ダーク。各スクロール位置と操作のあとの `getBoundingClientRect` 607,400 値が、変更の前後で差 0。窓口を壊したビルド 2 種では差が出た（測る道具の確認）。特性テスト 20 件を足した。
- **未確認・残り**：`locEl` が 4 か所に残る（`focusBlock.threadsInBlock`・`Outline.tsx`・`ThreadsPanel` の `composerSlot`・`docOrder`）。どれも DOM の順序・包含を使う処理で、`'frame'` を足すときは順序の窓口が別に要る（**S3 で対応した**：`docOrder` は枠どうしを文字の位置の順にし、`composerSlot` は `composerSlotAt`・`DocModel.pendingAt`、`focusBlock` は枠を対象外にした。`Outline` は S5b で、枠の見出しを `sectionCountsAt` で数える）。ブロックの位置を直接見る e2e は薄い（実測と Vitest で捕まえる）。

### S1 データ・表示（入った）

「契約」の SCHEMA・ファイル・API・CLI・画面の項のとおり。段階の固有の点：

- **`SCHEMA` 2 と枠の配信**：`SCHEMA = 2`・`schemaFor`。古い rikai で実測すると、版 2 のトピックは `status`・`apply`・`pull` のどれも、既存の 409「新しい rikai に更新してください」になった。`GET /appframe/…/page` は、`frameDocument(html, mode, { page: true })` で包む（`APP_CSP`・nosniff・no-store・Referrer・DNS 先読み off・合言葉・`Host`・`Origin` の検査は、html-app の枠と同じ。ヘッダーの一致は試験で確認）。`frameDocument` は `opts.page` で橋の `MAXH` を 30000 にし、`PAGE_BRIDGE_SOURCE` を別の `<script>` で後ろに足す（`BRIDGE_SOURCE` の html-app 用の出力は、1 バイトも変えない）。
- **設計書からの変更・追加**：①**下の余白の測り（`tail`）**：`body{margin:0}` の下で、最後の要素の下の余白が body の外へ抜けると、枠の中に縦のスクロールバーが出た（e2e で再現）。ページ用の測りにだけ、その余白を高さに足す。②`describe()` に、`window.__rikaiBlockOf` が関数なら `m.block` を足す 3 行を入れた（S1B の頼み。html-app の枠には関数がなく、送る値は同じ）。③「変更を重ねる」は、無効（`title` で理由）ではなく、**出さない**。④読み込みの失敗は、`load` から 4 秒たっても高さの知らせが来ないとき、説明と「もう一度読み込む」を出す。⑤HTML ページの分岐は、`Article.tsx` ではなく `App.tsx` に最小の行で足した（S0b の所有ファイルと衝突させないため）。⑥コメントの入口（`Interact`）は、S1 の時点では HTML ページに出さなかった（S3 で渡すようにし、範囲は S4 で有効にした）。
- **golden**：同じ操作（`new`・コメント・`submit`・`pull`・`apply`・`status`）を、基準と新しい `rikai.js` で流し、時刻とルートを正規化して比べた。`meta.json`・`threads.json`・ページ・round・出力・ファイル一覧が、すべて同じ。
- **実測（実際の Chrome・e2e）**：表示・高さの追従（2400 超）・幅 1920／1360／760・余白 5 パターン・版の切り替え・ダーク・読み込み失敗・2MB ちょうどと +1 バイト。**安全**：親・top・localStorage・cookie・nav・`window.open`・origin・fetch・XHR・画像、`</body>` 後の script・CSP の `<meta>`・`<base>` がある細工ページ。外へ出ようとした画像・スタイルシートは、すべて CSP が止め、応答は 0 件。壊して確認：排他とサイズの検査を外す・`sandbox` に `allow-same-origin` を足す・`schemaFor` の max を外す、を同時に入れて、14 件が落ちた。
- **未確認・既知の制約**：S1B の本物の橋との結合は、S1 の単独では未確認（合成は親が行った）。Chrome 以外のブラウザ、ズーム 110%・125% は未確認。右パネルの案内文「本文の文を選ぶと『コメント』が出ます」は、S1 の時点では、コメントの入口がないのに HTML ページでも出た（入口は S2〜S4 で入った）。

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
- **未確認・既知の制約**：実際の画面に組み込んだ状態は S3 で確かめた（S3 の節）。Shadow DOM・`iframe` の中・`contenteditable`・`::before`/`::after` の文字・`text-transform`・`<input>` の値は、text model に入らない。畳んだ空白の途中は、最初の 1 文字に当たる。作り直しの契機は `childList`/`characterData` で、**属性だけの変更**（class で `display` が変わるなど）は、次の `load`・`resize`・700ms/2s の再計算か次の DOM 変更まで反映されない（S3 で、class・style・hidden・open の変更は、内容のない `moved` で親に知らせて、矩形を取り直す形にした：S3 の節）。資料が `data-theme` に従わないのに、ユーザー操作でダークにされると、強調はダークの配色になり、ライトの資料の上では薄く見える。`selection` の `rect` は選択全体の囲む矩形（`ActionBar` の位置の決め方は S3：矩形の右端 +24・上端 −38）。親が `page-doc` より先に `hl` を送る競合は、`rev` が違う `hl` を枠が無視し、親が再送する設計に任せている（未確認）。

### S2 要素のコメント（入った）

ページの上のバー（`.pagebar`）の「要素を選ぶ」で枠の中の要素を選び、入力欄でコメントを書いて送る。S2 は、まず S3 より前に作り（バーと入力欄まで）、S3 が入ったあと（S2b）に、丸・外枠・入力中の強調を、S3 の `'block'` の上に載せ直した。

- **作ったもの**：
  - `htmlpage/PageBar.tsx`：既存の `AppToolbar`（幅 375・768・1280・1920・自動／外観／要素を選ぶ）を置く（選択モードの案内文もバーの中）。終了したトピック〔`readOnly`〕では「要素を選ぶ」を出さない。バーは固定する（PR #88。`position: sticky`。覆われる高さは `web/lib/docCover.ts` で引く：§5 の「画面」を参照）。見た目は `htmlapp.css` の `.htmlpage .pagebar`（押す場所は 24×24px 以上）。
  - `htmlpage/pagePick.ts`：`pageAnchor`（`blockId`・`blockHash`・`blockTag`・`sel`〔`normSel` 済み〕・ラベル `枠から：<tag>`・引用なし。`block` がない要素は、ブロック項目を空にして、`pick.text` を `blockText` に入れる）。`openPagePick`（`frameMetaOf` を通して `openComposer` で入力欄を開く。入力欄は空のままで、自動では送らない）。
  - `htmlapp/frameBridge.ts`：`FrameHandlers` に `pagePick`（`block` つきの `pick` の検査）と、`onPick` の第 3 引数 `block`（選んだ要素に最も近いブロック）を足した。html-app の枠は、これらを渡さず、従来どおり（`onPick` は 2 引数）。
  - `PageComments.model()`：`parsePagePick` に渡す、枠の文字の索引（`pagePickParser` が読む）。
- **設計書からの変更点**：
  1. **外枠のクラス名を `pgblk` に改名した**（S3 の不具合の直し）：要素の外枠のクラス `blk` が、本文の `#article .blk { position: relative }` に負け、2 つ目の外枠が、流れの中に置かれて 1 つ目の下へずれた（実測：28px 下の要素に付いた）。S3 の e2e は外枠が 1 つだけで、気付けなかった。`pageComments.ts`・`htmlpage.css`・`pageMarks.ts` の 3 か所。
  2. 丸・外枠・入力中の強調・線は、S3 が `'block'`（要素）まで実装していたため、S2 は別に作らず、その上に載せた。
  3. 最初に作った、文字の索引を持つ最小の状態（`pageDocState.ts`）は、S3 の `pageComments` に統合して**削除した**（`onOther` の形も S3 に統一）。
- **実測**（実際の Chrome）：説明ページ・スライド（760px・ダーク）・タブに要素のコメントを付けた。外枠は選んだ要素そのものに重なり（2px 以内）、番号の丸はその高さで枠の左の余白に出る。`e2e/htmlpage-pick.spec.ts`：バー（幅・外観・1360／760・ライト／ダーク・Markdown のページにバーが出ない）・要素を選んで送信（`poll` に `anchor.sel`・`frameMeta.pick`・`where`）・偽の `pick`（選択モード外・偽の `block`・Esc）・外枠と丸の位置（入力中・追加後・SVG の図の中・幅 768／375／1920・別のタブへ切り替え・同じ要素に 2 件・隣り合う別の要素で取り違えない・要素が消えたとき位置なし）。
- **壊して確認**：外枠のクラスを `blk` に戻す（同じ要素に 2 件の e2e と、隣り合う要素の e2e が落ちた）・`pick` の照合用の索引を渡さない（要素を選んで送信する e2e が落ちた）・`canPick` を常に真にする（終了したトピックの単体テストが落ちた）。
- **未確認・既知の制約**：要素が消えた（`sel` も `block` もない）場合は、外枠も丸も出ず、カードだけが残る。ブロックに入らない要素（`block` が null：空の装飾 `div` など）は、入力欄までは開くが、外枠・丸は確認していない。**S3 の `onDoc` は、頻度の上限（1 秒に 4 つ）を超えた `page-doc` を捨てるだけで、最後の 1 つを覚えない**ため、洪水のあと、`pick` の照合用の索引が古いまま残る可能性がある（実機では再現していない：未確認）。保存された錨の `blockId` は、確認していない（`poll` には出ない）。

### S3 文字列のコメント（入った）

枠の中の文を、本物のマウスで選ぶと「コメント」が選択の近くに出る。書いて追加すると、枠の中の強調・番号の丸・右のカード・関連の線・密度ストリップに出て、「AI に送る」で `poll` に `quote`・`prefix`・`suffix`・`where` が届く。**カード・強調の操作**：カードを押すと枠の中の文へスクロールし、カードに触れると文が光る。枠の中の強調を押すと、そのカードが選ばれる。F56（印を隠す）で枠の中の強調が消え、戻すと戻る。**隠れた文字**（タブの切り替え）は、丸も強調も出さず、「見つからない」とは区別する（タブを切り替えると、丸が出入りする）。

- **設計の判断**（ADR：[0081](../decisions/0081-html-page-comments-on-text-model.md)・[0082](../decisions/0082-page-selection-trust.md)）：
  1. **状態の置き場**：枠 1 つぶんの状態は、ストアに置かず、`htmlpage/pageComments.ts`（React の外のクロージャ）の中に持つ（枠の寿命と同じで、作り直しのたびに古い値の始末が要るため）。画面の部品が読むのは 2 か所だけ：**位置**は `useDoc` の `DocModel` に、`ThreadLoc` の `'frame'` として書く。**選んだ文**は、新しい `htmlpage/pageSel.ts`（Zustand）に書き、`ActionBar` が購読する。
  2. **窓口の `'frame'`**（S0b の窓口に足した）：`store/doc.ts` に `PageFrameRef`（`toScreen`：枠の左上＋座標×縮小率）・`locShape`・`locOrder` を足した。`locEl` 系は `'frame'` で空を返す。`overlay/locs.ts` の `locBoxes`・`locLines`・`locTop`・`badgeTop`・`scrollToLoc` に `'frame'` を足した（矩形は枠の座標のまま持ち、読むときに画面の座標へ直す）。`Connectors.tsx` は `locShape` で端点を決める。番号は、矩形のある位置にだけ付ける。
  3. **`rev` の競合**：古い `located` と `selection` は捨てる。`located` は出した `id` の 1 回だけ受ける。再読み込み（`rev` が戻る）では、矩形と選択を捨てる。
- **利用者の操作の信頼の 3 段**（設計書にない追加。ADR 0082）：
  1. **橋**（`appframe-page-bridge.ts`）：信頼できる（`isTrusted`）`pointerup`・`keyup` の時点と同じ選択のときだけ `selection` を送る。資料の JS が作った選択・クリックのあとに資料の JS が作った選択・ドラッグの途中の選択は、送らない。
  2. **親**：偽の `selection` を `postMessage` で直接送られても、枠にフォーカスがなければ、バーを出さない。
  3. **既知の制約**：利用者が枠を操作した（フォーカスが枠に移った）あとに、資料の JS が偽造した選択は通る（e2e の対照ケースで示した）。コメントになるのは、利用者が押して書いて送ったときだけで、入力欄には引用が見える。
- **橋への追加**（`appframe-page-bridge.ts`。S1B の所有物）：信頼できる操作の印（上記）。内容のない **`moved`**（親が `hl`・`locate` を送ったあとだけ、150ms に 1 回まで。スクロール・`transitionend`・`animationend`・class・style・hidden・open の変更・文字が変わらない作り直しで送る）。内容のない **`over`**（ポインターが枠の中の要素に入るたび、130ms に 1 回まで。カードから枠へ移っても、親には `mouseout` が届かないため）。
- **そのほか**：`Interact` / `App.tsx`：HTML ページでも `Interact` を渡すようにした（S3 の時点で範囲だけ無効。S4 で有効）。`locEl` を使う 4 か所（S0b の「未確認・残り」）に対応した（`docOrder`・`composerSlotAt`・`DocModel.pendingAt`。`Outline` は S5b・`focusBlock` は枠を対象外）。
- **実測**（実際の Chrome。`e2e/page-comments.spec.ts` の 9 件。説明ページ・スライド・タブの 3 種類の資料で、本物のマウスのドラッグ）：バーの位置は、選択の矩形の右端 +24・上端 −38 に対し ±4px。番号の丸は、強調の行との縦の隙間が 2px 以内。強調の画素：ライト・ダークとも、未解決・選んだ状態で画素に出て、文字との AA（4.5）も満たす。そのほか：`poll` の中身・保存したアンカー・カードの操作・密度ストリップ・関連の線・F56・幅 1360 と 760・`CSS.highlights` なしの矩形（2px 以内）・タブ・`apply` の v2/v3・偽の選択でバーが出ない。**Vitest**：新設 6 ファイル（`pageModel`・`pageComments`〔偽の `rev`・偽の `tid`・巨大な入力・洪水・古い `located`・`__proto__`〕・`doc-frame`・`locs-frame`・`page-sel`・`htmlpage-comments`）と、橋の試験への追記（信頼ゲート・`moved`・`over`）・`logic.test.ts`（`composerSlotAt`）。既存の試験 2 ファイル（`appframe-page-bridge.test.ts`・`where-html-harness.ts`）の選択の擬似を、利用者の操作つき（新しい道具：`test/support/trusted-event.ts`）に変えた。
- **壊して確認**：12 通りのうち 11 通りで、対応する試験が落ちた（`rev` 検査の除去・応答済みの `located` を再度受ける・知らない `tid` の受け入れ・フォーカスゲートの除去・再読み込みの処理の除去・F56 の無視・生のオフセットへの変換の除去・同じブロックを決め手にする処理の除去・縮小率の無視・`docOrder` の枠の順の除去・枠が外れたときの判定の除去）。残り 1 通り（`hit` の既知 `tid` の検査）は、スレッド検索が重ねて防ぐので、片方を壊しても試験は落ちない。
- **未確認・既知の制約**：**性能は測っていない**（設計上は、`hl`・`locate` を 100ms でまとめ、矩形が同じなら `setModel` しない）。**縮小した枠の実機確認**は、S3 の時点ではできなかった（`toScreen` の縮小は Vitest で確認。幅の切り替えの e2e は S2b・S4 の節）。コメントを追加しても、枠の中の選択は残る（解除の合図が契約にない）。入力中の対象の「新」の丸と線は、枠では出さない（強調だけ）。本物のマウスで枠へ入るときに `over` が正しく届くかは、Playwright 上でだけ確認した。Safari・Firefox は未確認。

### S4 範囲のコメント（入った）

HTML ページでも右下の「範囲を選ぶ」が出て、ドラッグした矩形にコメントが付く。基準のブロックは、枠の橋に `probe` で問い、`parseProbed` で検査した答えを使う。範囲の画像は、枠に `snapshot-req { id, rect }` を送り、その範囲だけを PNG にして添付する（`frameMeta.imageFromFrame`。`rikai.state` があれば `frameMeta.state` も付く）。撮れないとき（要素が多すぎる・時間切れ・検査に通らない）は、トーストで知らせ、位置だけのコメントになる。範囲の枠・番号の丸・関連の線・密度ストリップは、基準の箱 × 比率で、Markdown の範囲と同じ描画に入り、版を進めても基準のブロックに付いてくる。入力中の範囲も、枠と「新」の丸が出て、枠のハンドルのドラッグで調整すると、基準を問い直し、比率と画像を作り直す（`htmlpage/pageRegion.ts`）。

- **設計書からの変更点**：
  1. **`rect` を `BRIDGE_SOURCE` の `snapshot(id, rect)` に足した**：ページの橋に足すと、`snapshot-req` に 2 つの橋が答えて、二重応答になるため。`rect` なしは従来と同じ処理で、html-app のメッセージに `rect` のキーは出ない。ただし、`BRIDGE_SOURCE` の**文字列自体は変わる**（設計書は「`PAGE_BRIDGE_SOURCE` だけ」の想定）。
  2. **範囲と重なる要素だけを複製する**：重ならない表示ボックスは、中身を空にして残す（サイズ・余白・並びのスタイルだけを写し、別枠の 2 万まで数える。残さないと、後ろの要素が上へずれるため）。重なる要素は 3000 まで数える。重ならないインライン要素は丸ごと残し、`display: contents` は子を 1 つずつ処理する。`canvas` は `<img>` に置き換える。画像は 2 倍で、長辺は 2400px まで。
  3. **危険側の扱い**：枠の外へ出た矩形は切る。偽の `probed` は、検査（ブロックの `id`・目印の一致・整数・長さ）・出した `id`・`rev` で捨てる。問い合わせは同時に 1 つで、2 秒で時間切れ。
  4. **`body.reg-drag`**（既存の不具合の直し）：枠の上でハンドルをドラッグすると、移動イベントが枠の文書に取られて、枠が動かなかった（別オリジンの `iframe` では、`pointer capture` が効かない）。ドラッグ中だけ、ページの枠が `pointer-events` を受けないようにした（`Overlays.tsx`・`htmlpage.css`。html-app の枠は対象にしない）。
  5. **Esc の直し**：枠の中を押したあとだと、フォーカスが枠にあって、「範囲を選ぶ」を Esc でやめられなかった。`RegionSelect.start` で、枠のフォーカスを外すようにした。
  6. S5b が「入力中の対象としては、『見つからない』扱い」と報告した、`rect` つきの範囲の入力中の扱いを直した（上記）。既存の `htmlpage.test.tsx` の「`regbtn` は hidden」を「出る」に更新した。
- **実測**（実際の Chrome。`e2e/page-region.spec.ts` の 13 件）：赤と青の帯・canvas（緑）・SVG・スライド（ダーク・760px）・幅 1920 の縮小枠で、画素・比率・枠の位置を確認した（位置は 2px 以内）。**性能**：要素 6000 個のページで、ドラッグから画像の添付まで約 730〜750ms（枠の高さの上限 30000px）。
- **壊して確認**：7 通り（古い `rev` の捨て・比率の基準をページ全体にする・枠への切り取り・範囲の位置で比率を落とす・`locTop` の clamp 外し・重なり判定を常に真にする・`body.reg-drag` の CSS 削除）で、対応する Vitest／e2e が落ちた。`snapshot-req` の `rect` の検査（`sane`）は、擬似の窓の試験では、不正な入力でも結果が null になるため、検査を外しても試験は落ちない（「例外を出さず、同じ `id` に 1 回だけ null で答える」ことの試験にとどまり、画像の振る舞いは e2e で確認）。
- **未確認・既知の制約**：**枠の中でのホバー・クリックでカードへ飛ぶ操作は、0.2.4 で入った**（下の「枠の中のホバー・クリック」の節。この段階の時点では未実装で、Markdown の範囲にある「範囲の枠をホバーしてカードが光る」「範囲を押してカードを選ぶ」が、HTML では出なかった）。ブラウザのズーム 110〜125% は未実測（縮小率の計算は幅 1920 の縮小枠でだけ確認）。範囲の画像は、固定配置・外部の画像・埋め込みフォントが多いページでは、見た目がずれることがある（元の `snapshot` と同じ限界）。S4 の複製で関連する既存 e2e（245 件）のうち 3 件が落ちた（`htmlpage-pick:256` と `page-follow:354` は、変更前の基準でも落ちる。`htmlapp-writeback:200` は 1 回目に落ち、単独の再実行で通った）。全体の e2e は確認中。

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
- **未確認・既知の制約**：e2e と実際の Chrome は S5a の単独では未確認（のちの段階の e2e は、`where` が出ることまでは確かめた：S2）。ブラウザの木とサーバーの木の差は、jsdom との比較でしか測っていない。辞書にない実体参照は `null`。行は `\n` だけで数える（単独の `\r` 区切りは未対応）。橋が `reveal` した引用（見えない文字を `\uXXXX` にしたもの）は、ソースの生の文字と合わず `null`。見本 20 種は自作で、実際の AI が書いた HTML ではない。

### S5b 版の追従・目次（入った）

要素コメントの探し直しと、要確認の画面（文字列のコメントの追従は、S3 の `layoutFrameThreads` が、Markdown と同じ関数・同じ値で出していて、画面が足りなかった）と、左の目次。

- **文字列の追従の画面**：**「本文で見る」**は、枠の中の候補へ動いて、4 秒だけ薄く塗る（`hl` の `st: 'cand'`。印を隠している間〔F56〕は塗らず、動かすだけ）。**「ここに付ける」**は、枠の文字の索引から文のアンカーを作って付け直す。**入力中に版が変わったとき**は、Markdown と同じ流儀で、新しい版に対象が見つかれば入力欄は残り、見つからなければ、書きかけが「対象を失った下書き」に残る。
- **要素のコメントの追従の規則**：①`locateBlock`（`blockHash` → 近い内容 → 同じ位置）で見つかれば、そのブロック（`sel` と、付けたときのタグも枠に渡す）。②見つからなくても、`sel` の最後の要素が `id` を持つ（`section#flow` など）なら、枠に探させる（`id` は空にして `probe` を付ける。枠が見つければ位置、見つけられなければ「見つからない」）。③どれもだめなら位置なし。**設計書の「文字が近い」は、親が枠の要素の文字を知らないため、確かめられない**。そこで `id` を要素の名前として信用する（**`id` のない `sel` は、別の要素に当たりうるので使わない**）（`htmlpage/pageReanchor.ts`）。
- **目次**：
  - **`Heading` の型**：`Heading` は `{ level, text, top() }`（見出しの位置を、呼ぶたびに測る関数を持つ）にした。DOM 側は `DomHeading`（`el` つき）で、既存の `sectionCounts` は据え置き。枠側に `sectionCountsAt` を足した。見出しは橋の上限 300 までで、400 個あっても目次は 300 行。
  - **見出しの位置の測り**：`locate` の `h<n>` の矩形で測る。見出しの始まりと同じ始まりのブロックがあれば、その要素の矩形（余白なし）で測る（文字の範囲で測ると、行の余白で約 5px ずれたため）。
  - **読んでいる見出しの判定**：HTML のページでは、先頭の見出しを下限にした（`floor=0`）。ページの余白で、最初の見出しが線より下になり、先頭で何も強調されなかったため。
- **状態の置き場**：枠 1 つぶんの追従・目次の土台は `htmlpage/pageAids.ts`、目次の見出しは Zustand の `pageOutline.ts`、`FollowNote` への入口は `pageHost()`。`pageComments.ts` には、8 か所に数行ずつ足しただけ。`pageModel.ts` の `FrameSpot` に `tag`・`probe` を足し、要素の位置を `elementSpot` に出した。`locate` に、見出し（`h<n>`）と候補（`cand`）の目標を足した。
- **実測**（実際の Chrome。`e2e/page-follow.spec.ts` の 10 件）：文（残す → moved → 要確認〔候補を見る・付ける・4 秒で消える〕→ 見つからない）・入力中に版が変わる／枠の読み込み中に 2 版続けて届く・要素（`id` 同じ・`id` を変えて `hash` 同じ・どちらもない。外枠と要素の差は 2px 以内）・目次（見出しを押したときの位置は 2px 以内〔最後の節で、それ以上上がらないときは、容器内にあることだけ確認〕・節の件数・見出しなし・300 超・1360／760）。既存の page-comments／htmlpage／page-bridge／outline／reanchor／versions／density／hide-marks／html-page-compare／html-page-export／anchor-duplicates の e2e（関係する 12 ファイル）も通った。Vitest の新規：`pageReanchor.test.ts`・`htmlpage-follow.test.tsx`（敵意のある入力：見出しが 301 の `page-doc`・古い `rev` の `located`・未知の `tid` の `located`）。
- **壊して確認**：10 通り（`aids.rects` を呼ばない・`probe` をやめる・`stableSel` を常に真にする・見つからない入力欄を下書きにしない・`>` を `>=` にする・`FollowNote` が枠の土台を使わない・F56 を無視する・`probe` を位置なしにしない・見出しをブロックで測らない・`relayout` で入力欄を確かめない）で、対応する試験が落ちた。
- **未確認・既知の制約**：`rk-cand` の強調は、画素・AA の確認をしていない（ライト／ダークとも）。`sel` だけを枠に探させる要素が `display:none` のタブ内にあるときは、`rects` が空になるため「見つからない」と表示される（タブを切り替えると位置に戻る：橋の `ok` が「見つけたが隠れている」と区別できないため、橋の契約を変えずに残した）。サーバーの `follow`（`apply` の出力）は、HTML のページでは出さないまま。

### S5c 退行の修正：`locate` の目標に `tag` を入れない（入った）

- **原因**：S5b が、枠へ送る `locate` の目標に `tag: blockTag` を入れていた。`blockTag` は**ブロックの**種類（SVG の中の `text` を選んでも、ブロックは `svg`）なので、枠が `sel` の要素の種類と合わず `sel` を捨て、要素でなくブロック全体（SVG 602×168）に外枠が出た（e2e `htmlpage-pick:256` で発見）。
- **直し**：`FrameSpot` と `locateTargetsOf`・`elementSpot` から `tag` を外した（`pageModel.ts`・`pageReanchor.ts`）。枠は先に `sel` を探す。
- **確認**：先に失敗する Vitest を書いた（`pageReanchor.test.ts`：「`blockTag` は、**ブロックの**種類…」）。e2e `htmlpage-pick:256` は、2 回目の全体の実行で通った。

### S6 並べて比べる・書き出し（入った。書き出しは 0.2.1 で廃止）

- **書き出しは、0.2.0 では入ったが、利用者の決定（2026-12-02）で、0.2.1 に廃止した**（`srcdoc` ＋ `sandbox` の `iframe` で包む書き出し）。HTML のページの書き出しは、「ページそのもの」だけ（[下の節](#s6-の続きページそのものの書き出し021入った)。[ADR-0083](../decisions/0083-html-page-standalone-export.md)）。この節の「書き出し」の詳細は、削った。
- **並べて比べる**：左右の版を、**読み取り専用の枠 2 つ**で並べる（本文の枠と同じ作り：`sandbox="allow-scripts"`・`/appframe/…/<版>/page`）。比較用ツールバーで、幅（375/768/1280/1920/自動）と外観（ライト／ダーク）が左右そろう。枠は `remember:false` で登録し、閉じても本文の枠の幅・外観の覚えに混ざらない。入口と操作（版の選択・閉じる・Esc）は Markdown と同じ。「変更を重ねる」「変更のある所だけ」は出さない。読み込みに失敗した枠には、説明と「もう一度読み込む」を出す。
  - **ソースの差分**：枠の下に折りたたみで置く（件数の札・行番号つき・変更の前後 3 行だけ残して畳む。開いたときに初めて組み立てる）。行単位にしたのは、AI が版を直すときに行単位でまとまって変わり、巨大な HTML でも固まらないため（計算にも、描く量にも上限がある）。`compare/comparePage.ts`・`compare/sourceDiff.ts`。
  - S1 が隠していた「並べて比べる」を、HTML ページでも出すよう `DocBar` を直した。
- **書き出し（廃止：0.2.1）**：0.2.0 で入った、`/appframe/…/page` を `srcdoc` に入れ、`sandbox="allow-scripts"` の `iframe` で包む書き出し（`exportPageDoc.ts`・`exportPageScript.ts`・`auditPageExport`・`PAGE_FALLBACK_HEIGHT`・高さの測りの 4 秒の打ち切りなど）は、廃止し、これらのコードも削除した。`isCspMeta`・`themeButton` は、残して `export` した。**Markdown のページの書き出しは変わらない**（担当の報告：数式・図・`html-app` の枠・画像・表・目次を含む資料の出力が前後で一致：25572 バイト・sha256 の先頭 `ea0452ac…`。`auditExport` に細工した 15 通りの文書を通した結果も一致）。

### S6 の続き：ページそのものの書き出し（0.2.1：入った）

- **依頼**：利用者の依頼（2026-12-02）：「HTML でエクスポートした時は流石に iframe でなくてもいいんじゃないの？」→ 案 (1) 隔離したまま・(2) もう 1 つ足す・(3) 置き換え、を示し、利用者の選択は「**2 で進めてみて**」（2 つの書き出しと保存メニューを作った）。**そのあと、利用者の決定（2026-12-02）：保存メニューの 2 択のスクリーンショットを見て、「show-me のようなモードでは、ページそのものを保存にしてほしい」→「隔離でのダウンロード必要ない」**。隔離した枠の書き出しと保存メニューを**廃止**し、HTML のページの書き出しは「ページそのもの」だけにした。隔離の置き換え方・除くものは、AI が決めた（[ADR-0083](../decisions/0083-html-page-standalone-export.md)）。PR #89。
- **何か**：資料の HTML を、`iframe`・`srcdoc` で包まず、**書き出した文書そのもの**にする。`100vh` のスライドが窓の高さどおりに出る（隔離した枠は、枠が伸びて中身が出ない）。**隔離はない**：資料の JS は、書き出した文書そのもの（`file://`）で動く。止めるのは通信だけで、CSP の `<meta>`（`sandbox`・`frame-ancestors`・`report-uri` を除いた `APP_CSP`）で止める。`sandbox`・`frame-ancestors` は `<meta>` では効かない。
- **入口**：上のバーの「HTML を保存」は、HTML のページでも、**ボタン 1 つ**（Markdown のページと同じ見た目・位置：26×26px。上のバーの高さは Markdown のページと同じ）。**押すとすぐ**、`<topic>-<page>-v<版>-page.html` で保存する。保存後はトースト・失敗（検査で拒まれたときを含む）はエラーのトースト。比べる画面では出ない。「HTML のソースを保存」（元の `vN.html`）は別のボタンのまま。メニューは、ない（最初に作ったが、廃止した）。`layout/SaveHtml.tsx`。
- **作り**（`doc/export/exportStandaloneDoc.ts`・`exportStandaloneScript.ts`）：資料を `DOMParser` で解釈し（実行されない）、`<head>` の先頭に、CSP の `<meta>`・`<meta charset>`・（配色への対応を示すページだけ）外観のスクリプトと `<style id="rk-base">` を置く。外観のボタン（32px・右上固定）は `<body>` の最後。**配色への対応を示さないページには、土台・スクリプト・ボタンのどれも入れない**（いつもライト）。**外観のスクリプトは `<head>` の先頭付近**：資料の CSS（`:root[data-theme=dark]`）と資料のスクリプトが読む `data-theme` が、最初の描画から正しくなるため（e2e で確認）。`BASE_STYLE`・`APP_CSP` は、`shared/htmlapp-theme.ts`・`shared/htmlapp-csp.ts` に移して共有した（サーバーの CSP の値は変えていない）。
- **書き出しから除くもの**（資料が書いていても）：`<meta http-equiv=refresh>`（CSP で止まらない）・`<base>`（`base-uri 'none'` で無効）・`<link>`・`<script src>`（CSP は止めるが、CSP を守らない環境で外へ読みに行かないように）。外の画像・`url()`・`@import`・`<iframe src>` は取り除かない（CSP が止める）。資料自身の CSP の `<meta>` は残る（ポリシーは交差するので、資料は緩められない）。
- **検査 `auditStandaloneExport`**（通らなければ書き出さず、エラーのトースト）：再解釈して、CSP の `<meta>` が最初の子で定数と完全一致・文字コードが 2 番目で先頭 1024 バイト以内・外観のスクリプトが 3 番目で定数と完全一致する 1 つだけ・土台の `<style>`・ボタンが定数どおり・`<base>`・`<link>`・`<script src>`・refresh がない、を見る。シリアライズ→再解釈で DOM が変わる形（`<math><mtext><table><mglyph><style><!--` など）は、ボタンの位置がずれるので拒む。**資料自身の `<script>`・属性・CSS は検査しない**。
- **ファイル名**：`<topic>-<page>-v<版>-page.html`（`lib/download.ts` の `standaloneFileName`）。元のソース（`…-v1.html`）と重ならない。
- **廃止した「隔離した枠の書き出し」との違い**（担当の報告。実際の Chrome 150 での実測を含む。0.2.1 で廃止したので、判断の材料として残す）：

| 観点 | 隔離した枠（廃止した書き出し） | ページそのもの |
|---|---|---|
| 資料の JS が動く場所 | `sandbox` の枠（origin なし） | 書き出した文書そのもの（`file://`） |
| `100vh` のスライド | 枠が 30080px まで伸びて、中身が出ない（実測） | 窓の高さどおり。4 節で文書の高さ＝4×窓の高さ（375／760／1280 で一致） |
| fetch・XHR・画像・外部スクリプト・CSS 等 | CSP で止まる | CSP の `<meta>` で止まる（同じ） |
| `<link rel=prerender>` の要求 | 漏れる | 漏れる |
| 外 URL のフレーム／フォームの接続 | 開く | 開く |
| `location`・リンク・`window.open` による移動・ポップアップ | `sandbox` で止まる | 止められない（実測：外へ届く） |
| `localStorage` | 枠は触れない | 触れる。`file://` では別のファイルからも読めた（実測：別ファイルが `from-export` を読めた） |
| CSP の `<meta>` を資料が消す | — | 消しても効力は残る（実測） |
| 緩める `<meta>` を足す・`document.open()` | — | 止まったまま（実測） |
| `<meta refresh>` | 枠が移れない | 書き出しから除く |
| ソースのダウンロードのボタン | あり | なし（元のソースは別ボタン） |
| 外観 | 親のボタン→枠へ `postMessage` | 同じ文書の `data-theme` |

  - `document.head.firstChild.remove()` の実測：消したあとも、`fetch`・画像・外部スクリプトが止まった。`head` を差し替えた場合・`document.open()`＋`write()` でも同様。
  - **止められないもの**：移動・ポップアップ・先読みの一部・`localStorage` の共有・WebRTC（WebRTC の STUN 通信は、実測していない：既知の限界として記載のみ）。**資料のスクリプトは、書き出した文書の中で動く**（隔離した枠にある隔離はない）。
- **`<link rel=prerender>` の漏れ**（実際の Chrome 150 で、外のサーバーを立てて測った。**許容した：利用者の判断 2026-12-03・[ADR-0084](../decisions/0084-allow-prerender-get.md)**）：`<link rel=prerender>`（静的でも JS 作でも）は、外のサーバーへ `GET` が届く。`prefetch-src 'none'` を足しても止まらない。**既存の画面の枠も同じ**（画面の枠の中でも `GET /js-prerender` が出た）で、`APP_CSP` 自体の穴。この変更とは無関係で、`APP_CSP` は変えていない。**Markdown のページの書き出しの `html-app` の枠**は、`APP_CSP` から作った `<meta>` の CSP を使う（F71 (4)）ので、同じ穴がある可能性が高い [INFERENCE：その枠では実測していない。0.2.0 の隔離した枠の書き出し〔廃止〕では、同じ漏れを実測した]。JS が作る外 URL の `iframe`・`form.submit()` は、要求は出ないが TCP 接続が 1 本開く。それ以外（`fetch`・XHR・画像・音声・動画・`sendBeacon`・WebSocket・EventSource・外部スクリプト・`import()`・`rel=prefetch|preload|modulepreload`・CSS・`@import`・`url()`・`srcdoc` のフレーム・`object`/`embed`・`ping`・Worker・`<base>`）は、要求 0・接続 0・違反報告ありだった。SPEC N3 の許容した例外：[SPEC N3](../../SPEC.md)。
- **確認**（隔離した枠の書き出しと保存メニューを廃止したあと）：担当の複製：Vitest 2043 件（181 ファイル）・lint 0・typecheck・build 成功・書き出し関係の e2e 122 件が通った（`html-page-standalone`・`html-page-compare`・`htmlpage`・`htmlpage-sticky`・`save-html*`）。**親の作業ツリーでは、Vitest だけ再確認した。e2e は、`PageVhLoop`（`100vh` で枠が真っ白になる問題の修正：作業中）のあとに、まとめて流す：確認中**。全体の e2e は、この変更のあとは流していない（変更前の担当の複製では 848 件が通った）。実際の Chrome：長い資料・スライド（`100vh`）・タブで「HTML を保存」を押し、`file://` で開いた：iframe なし・外への要求 0・ページエラー 0・保存の名前は `*-v1-page.html`・トーストが出た。スライドは 1280×800 で節の高さ 800×4、375×700 で 700×4。壊して確認：CSP から `default-src`・`connect-src` を落とす（unit 2 件・e2e 2 件が落ちた。`connect-src` だけを落としても `default-src 'none'` が補うので落ちない）・CSP を `<head>` の最初の子にしない（unit 31 件）・外観のスクリプトの完全一致の検査 2 か所を外す（unit 3 件）・refresh・base・link・`script src` を除かない（unit 4 件）・ボタンが `exportStandaloneHtml` を呼ばない（2 件）・ファイル名から `-page` を落とす（4 件）・Markdown のページも `exportStandaloneHtml` を使う（新規 1 件と既存 5 件）・`ExportError` の文言を一般の文言にする（新規 1 件と既存 1 件）。
- **未確認・残る課題**：Chrome 150 以外のブラウザ・Windows・`file://` の `localStorage` 共有と prerender の挙動（Chrome 150 だけの実測）・WebRTC の STUN 通信・実際のスクリーンリーダーの読み上げ。配色に対応するページに入る土台は、画面の枠と同じ `body{padding:12px}` を含むので、`100vh` の節が窓に正確に揃うのは、資料が `body{padding:0}` を自分で書いたとき（書かなければ 12px ずれる）。外観のボタンは 32px で、既存の書き出しの `rk-theme`（36px）より小さい（ページを覆わない大きさを優先）。376px 前後で上のバーが詰まるのは、この変更の前からのもの。

### `100vh` の循環の固定（0.2.1：入った）

> **0.3.0 以降**：`section.slide` を 2 枚以上持つページは、いつも「スライド」表示（1920×1080 固定で、この節の `100vh` の固定は使わない。「通常」への切り替えはない）。この節は、`data-no-deck` のページと規約のないページの話（[F73](slides.md)）。

- **きっかけ**：利用者の報告（2026-12-02）：「描画がされていません」。再現：`100vh` の節が 4 つのスライドが、画面で、枠 634×30000 になり、中身が見えない（真っ白）。
- **原因**：既存の揺れ防止（`ECHO`）が見るのは、「枠を伸ばしたとき、増える分が毎回同じ」場合だけ。節が 4 つだと、中身は枠の 4 倍に伸び（200 → 800 → 3200 → 12800 → 上限 30000）、増える分が毎回変わるので検出されず、上限まで止まらなかった。中身は 30000px の中央に置かれ、見えなかった。
- **設計の §4.1「`scroll` を知らせて親が `locate` し直す」仕組みは、すでに実装済みだった**（橋の `moved`）。`#docscroll` でなく枠の中のスクロールが起きたときにも、実際に追従することを、e2e で確認した。
- **検出**（ページの橋だけ）：枠の高さが変わった直後に、中身が「枠の増えた分の 90% 以上」増え、かつ中身が枠より高い測りが 2 回続いたら、循環とみなす。90% 未満の増え方は、収束するので、固定しない。
- **固定**：橋は高さを報告せず、**`pin`（内容なし）を 1 回だけ**送る。親は `parsePin`（`shared/htmlapp-resize.ts`）で検査し、`htmlpage/pageFit.ts` が、**本文の見える高さからバーを引いた値**に枠を固定する（縮小表示のときは縮小率で割る。下限 120・上限 30000）。窓の大きさには、`#docscroll` と枠の `ResizeObserver` と window の `resize` を、100ms でまとめて追従する。本文自身をスクロールさせないため、`#docscroll` の上下の余白（32px と 120px）を、枠の置き場の負の `margin` で打ち消す（値は計算済みスタイルから読む。これをしないと、枠の下 60px が隠れ、二重スクロールになる）。
- **親 → 枠の `vh` メッセージは、作らなかった**：`100vh` は枠の実際の高さに解決されるので、数値を伝える必要がなく、親が決める方が単純で、偽装もできないため。必要なら足せる。
- **枠の中のスクロールと追従**：親 → 枠に `scroll { dy, smooth }` を足した（枠は、有限で 100 万以下の数だけ受け取る）。固定中は、**目次の見出し・カードを押したとき・要確認の候補への移動が、枠の中をスクロールする**（`overlay/locs.ts`・`pageAids.ts`・`pageOutline.ts`・`layout/Outline.tsx`・`layout/outlineHeadings.ts`）。目次の「読んでいる見出し」は、固定中は、見える範囲の真ん中の線で決める（スライドは見出しが節の中ほどにあり、上端の線では、1 つ前の見出しが選ばれたため）。
- **並べて比べる**：左右それぞれが、同じ仕組みで固定する（比べる画面の見出しの下までの高さ。`compare/comparePage.ts`）。
- **解除**：中身が枠より低くなったとき（`m < innerHeight − 1`）だけ、橋が解除し、通常の `resize` に戻る（親は `resize` を受けると固定を解く）。一度固定したら、ちらつかない。
- **html-app は変えない**：html-app の橋は、バイト単位で同一（担当が確認）。変更は、`server/appframe-bridge.ts` のページの橋・`shared/htmlapp-resize.ts`・`web/htmlapp/frameBridge.ts`（`FrameHandlers` に `onPin`）・`PageFrame.tsx`。
- **AI への指示**：`skills/rikai/references/html-page.md` の `100vh` の記述は、「禁止」から「**避ける**。使うと、画面では、枠が窓の高さに固定され、その中でスクロールになる（全部は見える。ただし、ページ全体のスクロールではなく、枠の中のスクロール）」に変わった。eval の検査（`100vh` がない）と `SKILL.md` は、変えていない。
- **実測**（担当の報告。実際の Chrome）：
  - 前後の高さの推移：枠は 200 → 800 → 3200 と伸び、約 580ms で 825px に固定された（以前は 30000px まで伸びた）。
  - 4 つの `100vh` 節で、枠が窓の高さ（±2px）に固定され、スライド 1 が見える。ホイールで 2〜4 に進める（`scroll-snap` ありと、`min-height` だけの両方）。
  - スクロール後に文を選んで「コメント」を出すと、番号の丸は文の行に重なり（2px 以内）、強調と接続線も正しく出る。スライド 2 に戻すと丸が消え、3 に戻すと戻る。カードを押すと、枠の中の文へ動く。目次の見出しで各節へ移り、読んでいる見出しが追従する。
  - 窓 1360 → 760 → 375 と高さの変更・幅ボタン 1280・375・ダークで確認。
  - `aspect-ratio` のスライド・説明ページ・showcase（枠 16402px）・タブ・比較表は、自動の高さのまま（固定されない）。
  - 固定中に中身が低くなると解除し、また循環になると再固定する。
- **壊して確認**（9 通り。担当の報告）：検出のしきい値を無効化（`GROW=99`：bridge の Vitest 3 件・e2e）・余白の打ち消しを外す（pageFit の Vitest・e2e）・`scrollToLoc` の枠内スクロールを外す（e2e）・目次の真ん中の線を外す（e2e）・目次の枠内スクロールを外す（e2e）・`resize` で固定を解く処理を外す（e2e）・比べる画面の `onPin` を外す（e2e）・橋が解除しない（Vitest）・`scroll` の値検査を外す（Vitest）。それぞれ、落ちた。
- **確認**：親の作業ツリー（PageVhLoop まで合成）：Vitest 2060 件（182 ファイル）が全部通った（1 回目は、負荷で `export-standalone.test.ts` の「巨大・敵対的な入力」が 1 件落ち、再実行で全部通った：負荷で時間がかかるため、不安定）・lint 0・typecheck・build 成功・e2e は全体で 1 回（`workers: 4`・約 6.4 分）：**850 件が通り、1 件が失敗した**（`events:197`：既知の不安定。単独では 4 回通った）。担当の複製：Vitest 2084 件（183 ファイル）・e2e 全体 859 件が通った（新規 11 件を含む）。**独立レビューは、受けていない。利用者の承認は、まだ**。
- **未確認**（0.2.4 で一部を確かめた：下の「枠の中のホバー・クリック」の節）：固定中に中身が長くなる変化（`100vh` に依存しない形への変化）は、固定のままで解除しない・Chrome 150 以外のブラウザ・実際の AI が `100vh` を書いたときの `pnpm run eval` の採点。**0.2.4 で動くと確かめたもの**：固定した枠の中で「範囲を選ぶ」を使うこと・固定した枠で候補への移動（`scrollToCand`。「本文で見る」）を使うこと（どちらも `e2e/page-frame-hit.spec.ts`。以前は「範囲選択は未確認・`scrollToCand` は e2e なし」）。**枠の中でスクロールしたあと、文選択の入口バーは追従せず、その場に残る**（Markdown 本文でも同じ挙動なので、既存の仕様のまま）。

### 枠の中のホバー・クリック・バーの Tab・狭い窓の「+N」（0.2.4：入った）

- **きっかけ**：S4 の「未確認・既知の制約」（枠の中の範囲の枠・要素の外枠のホバー・クリックで、右のカードへ飛ぶ操作は未実装）と、`100vh` の節の「未確認」（固定した枠での範囲選択・「本文で見る」）、上のバーの Tab・狭い窓の「+N」を、確かめた（利用者の決定：2026-12-03「B：残りの作業を進める」）。結果は下の表。

| 項目 | 結果 |
|---|---|
| 枠の中のホバー・クリック（要素の外枠・範囲の枠） | **直した（実装）**。基準では e2e が落ちた |
| 固定した枠で「範囲を選ぶ」 | **動いた**（e2e を足した。壊れてはいなかった） |
| 固定した枠で「本文で見る」 | **動いた**（同上） |
| 上のバーへの Tab・枠の中の要素への Tab | バーへの Tab は、本文が跳ねない。**枠の中へ Shift+Tab で戻ると、要素の上端がバーの下に隠れた：直した** |
| 狭い窓の「+N」のポップアップ | **バーの下に潜らない**（760×700・375×700・375×480 の、どの位置の行でも。e2e を足した） |

- **仕組み**：親が **`zones`** メッセージ（`{ __rikai: 1, type: 'zones', rev, items }`。要素の外枠・範囲の枠の矩形：枠の座標・整数）を枠へ送る。枠の橋が、**信頼できる**（`isTrusted`）`mousemove`／`mouseover` と `click` の位置を矩形と照らし、`over`・`hit` に `tid` を載せて返す。**`pointer-events` の層は重ねない**。`preventDefault` はしないので、ボタン・リンクの操作は止まらない。**矩形**：範囲は、基準ブロックの矩形に比率を掛けたもの（`overlay/place.ts` と同じ計算）・要素は、ブロックの矩形そのもの。**文のコメントは含めない**。通信の一覧の正本は、これまでどおり `shared/htmlpage-bridge.ts`（`zones` は `PageToFrame` に入った）。
- **重なる矩形の優先順位**：**文の強調（押した文字が強調の中）が最優先**（最も細かい対象で、実際に光る文字だから）。次に、矩形のうち**面積が最小のもの**（Markdown の `regionTidAt` と同じ規則）。同じ面積なら、範囲・要素の順。
- **検査**：親は、`parseOver`（新規）と `parseHit` に、`hl` と `zones` で送った `tid` の集合を渡す（枠が `tid` を偽造できない）。橋は、`zones` の型・整数・座標の上限・個数・`rev` を検査する。頻度：橋は 130ms に 1 回まで。親は `hit` を 8 件／秒、`over` を 16 件／秒まで（`PAGE_OVER_RATE`）。**F56（印を隠す）の間は、`zones` を空にする**ので、ホバー・クリックは働かない。
- **`hit` の条件の変更**（既存の文の `hit` も同じ）：以前の「選択が残っていれば無視」をやめ、**`pointerdown` と `click` の位置が 5px 以内・ダブルクリックでない・信頼できる操作**とした（コメントを追加した直後は、`click` の時点で選択がまだ畳まれておらず、最初のクリックが効かなかったため）。副作用：キーで押した `click`（位置 0,0）は、直前の `pointerdown` がないので、偽の `hit` にならない。既存の単体テストは、信頼できるイベント（`dispatchTrusted`）に直した。信頼の根拠は [ADR-0082](../decisions/0082-page-selection-trust.md) の変更の記録。
- **e2e で見つけて直した 3 点**：(1) `over` の上限を 8 → 16 件／秒にした（落とした知らせは再送されず、止まったポインターのカードの光りが古いまま残るため）。(2) **枠の中のホバーでは、右のカードを `scrollIntoView` しない**（`linkThread` を `hoverLink.ts` に抜き出し、`reveal` フラグを付けた。別オリジンの枠の中では、親が最後に見たポインター位置が古いままで、パネルが動くと、ブラウザがその古い位置へ作り物の `mouseover` を送り、別のカードが光って置き換わった）。(3) 上の `hit` の条件。
- **バーへの Tab**：実測では、バーの全ボタンへの Tab・Shift+Tab で `#docscroll` の `scrollTop` は変わらなかった。**枠の中を Shift+Tab で戻ると**、フォーカスした高さ 100px のリンクの上端 31px がバーの下に隠れた（`scrollTop` 695・上端 44px・バー下端 75px）。**修正**：`htmlpage/pageFocus.ts`（新規）が、**枠にフォーカスがある間だけ**、`#docscroll` の `scroll-padding-top` にバーの高さを付ける（常に付けると、バーのボタンへ Tab で移るとき、本文が 800 → 0 に跳ねる。`iframe` には `focus`・`blur` が出ないので、窓の `blur`〔`activeElement` が枠〕と `focusin` を使う）。
- **テスト**：Vitest 2138 件（189 ファイル。基準は 2084 件）・e2e は `page-frame-hit.spec.ts` の 8 件（基準では 2 件が落ちた。修正後は 3 回連続で全件通過）。**壊して確認**：Vitest で 20 通りの改変が落ちた（最小面積 → 先頭・hover と click の `isTrusted` 除去・ドラッグ判定・ダブルクリック判定・`pointerdown` 必須の除去・文の優先を逆にする・`zones` の整数検査と個数上限の除去・古い `rev`・親側で `hl` の `tid` だけを使う・F56 の無視・`reveal`・`cand` の `tid` の確認の除去・範囲の比率の無視・範囲と要素の順を逆にする など）。e2e：`scroll-padding` を常に付ける・候補へのスクロールを外す・`toScreen` を 9px ずらす・ポップアップを常に上向きにする、で落ちた。**改変しても落ちなかった 1 通り**：`onZones` の `rev` 検査を外しても落ちない（使うときの `zonesRev` 照合と二重なので、`hl` に合わせて残した）。
- **未確認**：Chrome 150 だけ（Safari・Firefox は未確認）。枠の中でスクロールし、ポインターが止まったままのとき、橋は `mousemove` が来るまで再判定しない（次に動かすまで、光りが古いままになりうる）。「+N」のポップアップが上に開くかの判定（`place.ts`）は、バーの高さを見ない（窓の高さが極端に低いときだけ問題になりうる：実測では起きなかったので直していない）。ブラウザのズーム 110〜125% は未実測。人間の手での操作は未確認（Playwright のマウス操作で確認した）。全体の e2e：確認中。

### S7 AI への指示・eval（入った：草稿）

- **`skills/rikai/references/html-page.md`**（新）：いつ使うか（文章が主役なら Markdown・文章に図を足すなら show-me・途中に触れる部品が 1 つなら `html-app`・ページ全体が見た目なら HTML のページ。迷ったら Markdown。ページごとに種類が決まり、混ぜず、変えない）・作る・直す・足す（`new --html`・`apply` の `revisions[].html`/`pages[].html`・種類が合わないときのエラー文・1 版 2MB）・書き方（構造・本物のテキスト・外へ出ない・幅と高さ〔`100vh` は避ける：S7 の草稿では「禁止」だった。0.2.1 で変えた〕・ダーク〔橋の色変数／`color-scheme`＋`data-theme`。`prefers-color-scheme` は使わない〕・スライドの作法）・書いたあとの確認。`html-page-examples.md`（新）に、スライド・比較表・タブの例。`SKILL.md` に、補助ファイルの 1 行・「どの形にするか」・`--html`・`apply` の `html` を足した。
- **eval の新しい軸 `htmlPage`**：`expect.htmlPage` は `create`・`revise`・`none` の 3 つ。新ケース `html-revise`・`html-create`・`html-keep-md`。採点は `eval/html-page.ts`（完全な文書・骨組み・`id` が 3 つ以上・canvas や `::before` の文字がない・見える文字 40 字以上・外部資源がない・500KB 以内・`100vh` がない・`prefers-color-scheme` がない、など）。
- **実測**：`pnpm run eval:dry` は全 12 ケースが満点で、悪い見本（22 通り）が、狙った軸で落ちる。例の HTML 3 つは、実際の Chrome で、幅 375・768・1280（ライト）と 375・1280（ダーク）で横にはみ出さず、CSP の違反 0 件。`page-doc` の `text` に、見出し・段落・カード・SVG の `<text>`・隠れたタブの文字が入り、`::before`・canvas の文字は入らない。
- **未確認・既知の制約**：**実際の AI が、この指示だけで使える HTML を作るか**：0.2.3 以降に、実際の AI で `pnpm run eval` を流した（`html-create`・`html-revise`・`html-keep-md` は、各 3/3〔1 回：ばらつき未確認〕。[ADR-0070](../decisions/0070-skill-eval.md)）。採点は `apply` の `html` の規則を見る。`new --html` の標準入力は JSON ではないので、eval では採点できない。eval の大きさ目安（500KB）は実装側の仮の値。`apply` の助言の警告（外部参照・`100vh`）は、実装にまだなく、案内もしていない。**`where` の読み方（HTML 版）は、後のコミット 3d9f9c1 で足した**（`references/html-page.md` の「コメントの位置：`where`」・`SKILL.md`）。それ以外の案内（要素を選ぶ・幅の切り替えなど）が指示に足りているかは、この文書では確かめていない。

**`references/html-page.md` の改善**（0.2.4。利用者の決定：2026-12-03「A2：やる」）：(1) **幅 375px の図**：主例の SVG を `overflow-x:auto` の枠（`.scroll`）で包み、SVG に `min-width:600px` を付けた（幅 375 では SVG が 600px のまま横スクロール・ページ全体の `scrollWidth` は 375 のまま〔実際の Chrome で確認〕。幅 1280 では 720px で横スクロールなし）。「図は縮めない」を 1 項目足し、「画像・SVG は `max-width:100%`」を「画像は」に直した。(2) **`color-scheme` は自分で書かない**（自作の段階色は `light-dark(#fef3c7, #422006)` で書ける）：自分で `:root{color-scheme:light dark}` を書くと、詳細度で橋の `:where(:root[data-theme])` に勝ち、`data-theme="dark"` が効かない（実際の Chrome：ダークを選んでも背景が `rgb(255,255,255)` のまま。書かないページは、ダークで `rgb(9,9,11)`）。(3) **配色のオプトインの条件**：橋の変数を使い、自分では定義していないページだけが「対応」とみなされる（自分で定義したページに土台を付けると、背景だけが橋の色になり、ダークで文字が白くなるため）。(4) 番号は `li::marker` で作り、`counter()` の `::before` では作らない。(5) 長さは、画面の数を目安にする（実測：16 節・図 10 個で、幅 1280 に約 15,000px ＝約 17 画面。長くなるときは、節を絞るか、子ページに分ける）。(6) 矢印の `marker-end` は、1 つの `<path>` に 1 本（`M…M…` の 2 本の線では、矢印は最後の端にだけ付く：実測）。**未確認**：幅 375 のダークでは、端の影がほとんど見えない（スクリーンショットで確認）。

## 最大のリスク

1. **枠の座標の変換**：スクロール・縮小（`transform: scale`）・ブラウザのズーム・`resize` の遅れ・枠の中のアニメーション・`100vh` の循環で `overflow-y: auto` になった枠（**0.2.1 で、固定する実装を入れた**：[`100vh` の循環の固定](#100vh-の循環の固定021入った)）。対策：枠の座標で持って描くときに変換・`locate` を 100ms でまとめて取り直す・幅 375〜1920 とズームの実測（目標 ±1px）。**S1B で実測済み**：`devicePixelRatio` 1.25・2、枠の中のスクロール後、幅 375px で、`locate` の矩形が文字に重なる（x・y は 1px 未満の差）。**画面に組み込んだ状態（親の座標変換）は、S2〜S5b の e2e で実測済み**（実際の Chrome：バー ±4px・丸と外枠と範囲の枠と目次の位置は 2px 以内。幅 1360・760・1920 の縮小枠・ライト／ダーク）。**ブラウザのズーム 110〜125% は未実測**。アニメーション中の矩形はずれうる（既知の制約。S3 の `moved` で取り直す）。
2. **文字の索引のずれ**：描画（強調・矩形）と選択（`quote`）が、同じ文字の並びを使うことが前提。**S1B・S3 で実測済み**：実ドラッグ 5 通りで `quote`・`s`/`e` が一致（S1B）・本物のマウスで 3 種類の資料の選択（S3）・隠れた文字（タブ・閉じた `details`）・ブロックをまたぐ選択。`br`・`<ruby>`・`<bdi>`・`white-space: pre` の一部と、`contenteditable` は、**未確認**。
3. **AI が書く HTML の品質**：`100vh`・外部参照・`prefers-color-scheme`・`::before` の文字・`id` なし・巨大な `base64`。対策：`references/html-page.md` と `SKILL.md`・eval のケース（**S7 で入った**）。`apply` の助言の警告（`http(s)://` の `src`・`href`・`url()`・`@import`・`<link rel=stylesheet>`・`<form>`・`100vh`。警告だけで断らない）は**未**。確認方法：その指示だけを読んだ AI に作らせて、枠で開く（**未確認**）。

そのほか：巨大な HTML の性能（再構築のまとめ・上限・1 回の `locate` で返す矩形は 1 スレッド 8 まで・`snapshot` は重なる要素だけを複製。**実測**：S1B は要素約 11000 で `page-doc` まで約 130ms、S4 は要素 6000 個で範囲のドラッグから画像の添付まで約 730〜750ms。**S3 の画面への組み込みの性能は測っていない**）・Highlight API の挙動（`::highlight()` は背景色だけ。名前は `rk-*`）。

## 見送るもの

- スライドの発表モード（別窓・タイマー・原稿）。**スライドで 1 枚ずつ見る機能と切り替えの操作は、0.3.0 の [F73](slides.md) で入った**
- 「変更を重ねる」・並べて比べるのブロック単位の対応づけ
- `page:` リンク・外部リンクを開く操作
- 拡大表示（F37・F43）をページの枠に
- 枠の中の `iframe`・開いた Shadow DOM・`contenteditable` の編集の取り込み
- `assets/` の参照を `data:` に置き換える配信
- 枠の中の文字の編集（コメントだけ。直すのは AI）・枠からの `rikai.comment()`（F42 で入れないと決めた）
- `md` ⇄ `html` の変換・1 つの資料への混在
- キーボードショートカットの新設
- サーバー側の `follow[]`（HTML）
- 入力中の文字列の対象の「新」の丸と線（S3。強調だけ出す）

## 確認の方針と未確認

- 自動テスト（`pnpm test`）：橋の検査の敵意のある入力・`revealWithMap`・擬似の窓での橋のスクリプト・座標の変換・`normApply`・既存 `md` トピックの `meta.json` が変わらないこと（golden）・`where-html`・書き出しの再検査・枠 1 つぶんの状態（`pageComments`：偽の `rev`・偽の `tid`・洪水）・`'frame'` の窓口・追従（`pageReanchor`）。足した試験は、実装を壊して落ちることを確かめた（各段階の節）。設計にあった `applyFrameHighlights` という関数は、実装にない（枠の強調は `hl` の印で出し、`CSS.highlights` がない枠だけ `pageMarks.ts` の矩形の層）。
- e2e（実際の Chrome）：表示・橋（text model・選択・`hl`・`locate`）・**安全**（`allow-same-origin` がない・`APP_CSP`・敵意のある枠で画面が壊れない）・並べて比べる・書き出し・3 種類のコメントの端から端まで（`htmlpage-pick`・`page-comments`・`page-region`・`page-follow`：`poll` に `anchor`・`where` が届く・強調と外枠と丸の位置・版を進めたあと・F56）・退行（既存の spec が通る。S0b は差 0）。**全体の e2e の件数は、確認中**。**未確認**：実際の AI が版を直す経路（`apply` を AI が組み立てる部分）。
- **未確認**：Safari・Firefox での Highlight API・`caretPositionFromPoint` の挙動（実測は Chrome だけ）・ブラウザのズーム 110〜125%・S3 の画面への組み込みの性能・`rk-cand` の画素・人間の手でのマウス操作（`over`・`hit`：Chrome 150 で、Playwright のマウス操作では確認した：0.2.4 の節）・`shared/reanchor.ts` の本体の細部・`web/panel/*` の全体・実際の AI による HTML ページの作成（実際の AI の `eval` は流した：各 3/3 が 1 回で、ばらつきは未確認）。各段階の「未確認」は、上の節のとおり。実装の状態・確認の結果は [status.md](../status.md)・[verification.md](../verification.md)。
