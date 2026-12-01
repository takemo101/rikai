# html-page（ページ全体が HTML の資料）

この文書は、[SPEC.md](../../SPEC.md) の「機能要件」のうち、**html-page（ページ全体が HTML の資料。`show-me` 型）**を扱う。[SPEC.md の機能一覧へ戻る](../../SPEC.md#3-機能要件)。実装の状態・確認は [docs/status.md](../status.md)。

**F72（設計中）**。F-ID は、実装が進んでから割り当てる（**F72 を予約**。いまは `### F72 …` の見出しを作らない。SPEC.md の機能一覧にも、まだ足さない）。方式の決定は、S1 のあとに ADR にする。**ADR は、実装が入ってから**。

この文書は、**設計の要点**を残す（担当の設計書〔基準：`main` 0.1.14〕は、リポジトリの外にあり、消えうるため）。**確認していないことは、「未確認」と書く。** 件数は「確認中」。

本文中の「§6」「§7」「§8」は、[SPEC.md](../../SPEC.md) の同じ番号の節を指す。

関連の機能（本文が参照するもの）：[F28・F40・F42・F45](html-app.md)（html-app の枠・橋・要素を選ぶ・枠から取った情報）・[F36](appearance.md#f36-外観のモードを選べる)・[F37](zoom.md#f37-本文の画像と図を拡大表示できる)・[F43](zoom.md#f43-個別表示でコメントする)・[F44](versions.md#f44-版を並べて比べる)・[F50](versions.md#f50-markdown-を保存)・[F56](region-element.md#f56-コメントの印を隠せる)・[F61](topics-pages.md#f61-見出しの目次)・[F70](versions.md#f70-コメントの位置を近い文へ付け替える自動の付け替え要確認孤児手動の付け直し)・[F71](versions.md#f71-html-を保存)。

## 状態

**設計済み・S0（契約）実装中・実装は、まだ入っていない**（ブランチ `feat/ux-0115`〔0.1.15〕）。段階は [実装の段階](#実装の段階)。実装の状態の正本は [status.md](../status.md)。

## 1. 利用者の意図

利用者の依頼（2026-12-02）：

- **「モードとして、`show-me` というスキルみたいに、マークダウンではなく完全に HTML で理解させるようなモード」**（参考：humanlayer/skills の `show-me`）。
- 段階 1 は **`show-me` モード（AI への指示）**、段階 2 は **完全に HTML のページ**（この文書）。選択：**両方作る**。**コメントは、要素・範囲・文字列のすべてに付く**。
- つまり、ページ全体が HTML の資料（図解・インフォグラフィック・スライド）を、rikai の画面で見せ、**文字列（範囲選択）・範囲（矩形）・要素**にコメントでき、**版が残り**、「AI に送る」で AI が返信・新しい版を作る。

既存の `html-app` の枠（Markdown の中の部品。[F28](html-app.md)）は、そのまま残す。ページの種類 `kind: 'html'` と、機能名 `html-page` は、設計の仮の名前。

## 2. 方式（推奨）

**ページ全体を、隔離した枠（`iframe sandbox="allow-scripts"`〔`allow-same-origin` なし〕＋ `APP_CSP`）に入れる。橋を拡張して、3 種類のコメントを実現する。**

| 案 | 判定 | 理由 |
|---|---|---|
| **A 隔離した枠にページ全体を入れる** | **採用** | CSS・JS・SVG・`canvas`・アニメーションが全部動く。N3 を、いまの形のまま守れる。難所（親が枠の DOM を読めない）は、橋を細くしたまま解ける |
| B サニタイズして本文として直接描く | 不採用 | `<style>`・`<script>`・`style` 属性・フォームが落ち、デザインの自由度が低い（目的の「わかりやすさ重視の図解」に合わない） |
| C サニタイズ＋安全な CSS の部分集合 | 不採用 | CSS の許可リストの自作（N5：依存を足せない）・画面全体を覆って UI を偽装される・JS がなくタブ・スライダーが動かない |
| D 枠に `allow-same-origin` を足す | 不採用（絶対） | AI が書いた JS が、画面の DOM・合言葉・`/api` に触れる＝N3 違反 |

**核心**：

- 枠の中の文字を、**1 本の文字列（text model）**にして親へ送る（`page-doc`：`text`・`blocks`・`headings`・`rev`・`caps`）。
- **位置づけの計算は、親が、既存の `findQuote`・`locateQuote`・`locateBlock`（shared の純粋関数）のまま行う**。Markdown の本文と同じ計算で、`[s, e)` の文字の範囲を得る。
- 枠（橋）は、受け取った文字の範囲から `Range` を作り、**`CSS.highlights` で強調し、範囲の矩形を返すだけ**。**枠の DOM は書き換えない**（`mark` を挟まない）。
- 親は、矩形を、枠の座標から画面の座標へ変換して、番号の丸・線・密度ストリップに使う。

**3 種類のコメントの実現**：

| 種類 | 設計 |
|---|---|
| 文字列 | 橋が、枠の中の選択（`selectionchange`・`mouseup`・`keyup`）を、text model のオフセットにして `selection`（`quote`〔2000 字まで〕・`prefix`・`suffix`〔32 字〕・`blockId`・`blockHash`・矩形）で送る。親は、検査して `Anchor` を作り、`ActionBar` を選択の近くに出す（親の `document` は、枠の中の選択を見られない） |
| 範囲（矩形） | ドラッグは既存の `RegionSelect`（枠の上のオーバーレイ）のまま。基準は、親が `probe` を送り、橋が `probed { base }`（矩形の左上を含むブロック。画像・`svg`・`canvas` があれば、その最初のもの）を返す。比率は、既存の `ratioRect`（基準のブロックに対する比率なので、ページの高さが版で変わってもずれにくい）。範囲の画像は、`snapshot-req` に `rect` を足して、**枠自身に撮らせる**（範囲と重なる要素だけを複製。失敗・2 秒の時間切れは、いまと同じく位置だけのコメント） |
| 要素 | 既存の `pick-start`（選択モード）を使い、`pick` に省略できる `block` を足す。**選択モードのときだけ**親が `pick` を受ける（F42）。`Anchor.sel`（要素の selector）を足す。入口は、ページの上のバー（`.pagebar`）に置く `AppToolbar`（幅・外観・要素を選ぶ） |

**ブロックの決め方（橋）**：意味のあるタグ（`h1〜h6`・`p`・`li`・`pre`・`td` ほか）・メディア（最も外側の `svg`・`img`・`canvas`・`video`・`table`・`figure`）・直接の文字を持つ箱（`div.num` など。最も内側の 1 つ）・明示の `[data-rikai-block]`。`blockId` は `f0`・`f1`…（画面の `b<n>` と見分ける）。`blockHash` は**橋が計算**し、親は再計算せず比べるだけ（実装を 2 つにしない）。

**text model の規則**：`document.body` のテキストノード（`script`・`style`・`noscript`・`template`・`head`・橋の要素などを除く）。**隠れた文字（`display: none`・`hidden`）も含める**（タブ・アコーディオンの切り替えで、コメントの位置がずれない。隠れている間は、矩形が空＝位置なし）。ブロックの境と `<br>` に仮想の `\n`（ミニファイされた HTML で文字がくっつかないように）。読み込み後・`MutationObserver`・フォント読み込み後に、300ms でまとめて作り直し、文字の `hash` が変わらなければ送らない。上限は 512K 文字（超えたら `truncated`）・4000 ブロック・見出し 300。対象外：`::before` の `content`・`<input>` の値・閉じた Shadow DOM・`iframe` の中（開いた Shadow DOM は初版で見ない）。text model は「選択と強調のための索引」で、既存の `contentText`（ハッシュ・差分用）とは別の契約。

**版をまたぐ追従**：文字列は、既存どおり `locateQuote`（moved〔確信 0.9 以上〕・review〔0.6〜0.9〕・orphan。[F70](versions.md#f70-コメントの位置を近い文へ付け替える自動の付け替え要確認孤児手動の付け直し) の画面は、そのまま使える）。要素・範囲は、①`sel` が 1 つに決まり、タグが同じで文字が近い（類似度 0.5 以上）→そのまま ②だめなら `locateBlock`（`blockHash` → 近い内容 → 同じ位置） ③どれもだめなら位置なし。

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
| 8 | 対象のブラウザ | **Highlight API 対応**（Chrome 105+・Safari 17.2+・Firefox 140+。実測は未確認）。**非対応は矩形の重ね** |
| 9 | `apply` の `follow[]` | **HTML のページでは、初版は出さない**（サーバーの文字は、ブラウザの text model と一致しないため。状態は画面で見る） |
| 10 | F-ID | **新しい F-ID は、1 文書（この文書）にまとめる**（`html-app.md` が先例） |

## 4. 既存の仕様・不変条件との関係

| 関係 | 内容 |
|---|---|
| [F28](html-app.md#f28-資料に実行できる枠-html-app-を書ける)（html-app の枠） | **残す**。ページ全体の枠は、`appFrameDom`（`sandbox="allow-scripts"`・`allow=""`）・`APP_CSP`・「枠の中身は、サーバーが資料から取り出す」を、そのまま使う。**画面の CSP（`frame-src http://<host>/appframe/`）も変えない**（ページは同じ接頭辞の下：`/appframe/<topic>/<page>/<版>/page`） |
| [F40](html-app.md#f40-html-app-の枠と画面をつなぐ橋)（橋・高さ・外観） | 橋（`BRIDGE_SOURCE`）に、ページ用の橋（`PAGE_BRIDGE`）を足す。自動の高さの上限は、ページだけ **2400 → 30000px**（html-app は 2400 のまま。`parseResize(data, max)`）。外観は、既存のオプトイン（`followsTheme`）に従う |
| [F42・F45](html-app.md)（要素を選ぶ・枠から取った情報） | `pick`（選択モードのときだけ）・`snapshot`・`frameMeta`（`pick`・`state`・`imageFromFrame`）を使う。`rikai.state(obj)` は、ページでも使え、`frameMeta.state` は 3 種類のコメントのすべてに添える。枠の自己申告は、指示ではない（SKILL の規則のまま） |
| [F44](versions.md#f44-版を並べて比べる)（並べて比べる） | 枠を左右に並べる（読み取り専用・幅と外観をそろえる）。左右のブロック単位の対応づけは作らない |
| [F71](versions.md#f71-html-を保存) | 隔離したまま書き出す（`srcdoc` ＋ CSP の `<meta>`・書き出した文字列の再検査）。ページの HTML を、ホストの文書に直接入れない（`file://` で AI の JS が隔離なしで動くため） |
| [F50](versions.md#f50-markdown-を保存) | HTML のページでは「HTML のソースを保存」（`vN.html`。AI が書いた元のまま・橋は入れない。`title` に「スクリプトを含みます」の注意） |
| F56・F61・F37・F43・F36 | F56：枠の強調は `hl` を空にして隠す（新しい印を、hide-marks の判定に足す）。F61：目次に、枠の見出し（`h1〜h3`）を出す。F37・F43（拡大表示・個別表示）：ページの枠は対象にしない。F36：枠は `<html data-theme>` に従う（`prefers-color-scheme` は反映しない） |
| N1 | 外の画像・フォント・スクリプトは、CSP が止める（`img-src data:`・`connect-src 'none'`）。通信は 127.0.0.1 だけのまま |
| N3 | `sandbox`・`APP_CSP`・サーバーが資料から中身を取り出す、の 3 つを緩めない。**N3 と F40〜F45 の「橋のメッセージの一覧」を、種類を足した形に更新する**（SPEC・[html-app](html-app.md)。実装と同じ変更で） |
| N4 | `apply` は、すべて検証してから書く（種類の不一致・サイズ超過・両方指定は 400 で、何も書かない） |
| N5 | 依存を足さない（`where-html` の字句解析・`revealWithMap` は自作） |

## 5. 契約の草案の要点（S0 で、型・検査・試験を先に作る）

- **型**（`shared/types.ts`）：`PageKind = 'md' | 'html'`・`PageInfo.kind?`（なければ `md`。**版をまたいで変えない**。`md` ⇄ `html` の変換はしない。`md` のページの子に `html` のページも作れる）・`RoundPage.kind?`・`Anchor.sel?: string`（200 字まで。`normAnchor` が長さを切る。省略できる＝既存のデータは変わらない）。
- **検査**（`shared/htmlpage-bridge.ts`・新。手書き・DOM に触れない・厳密で余分なキーを拒否・新しいオブジェクトを返す）：`PAGE_TEXT_MAX = 512K`・`PAGE_BLOCKS_MAX = 4000`・`PAGE_HEADINGS_MAX = 300`・`PAGE_HTML_MAX = 2MB`・`PAGE_MAX_HEIGHT = 30000`。`parsePageDoc`・`parsePageSel`・`parseLocated`・`parseProbed`・`parseHit`・`revealWithMap`（`reveal` と同じ置き換えを行い、元 ⇄ 置き換え後のオフセットの対応表を返す）。
- **橋のメッセージ**（すべて `{ __rikai: 1, type, … }`）：枠 → 親は `page-doc`・`selection`・`hit`・`located`・`probed`・`resize`・`pick`（`block` を足す）・`state`・`esc`・`snapshot`。親 → 枠は `hl { rev, marks }`・`locate { id, rev, targets }`・`probe { id, x, y, w, h }`・`snapshot-req { id, rect? }`・`theme`・`pick-start`・`pick-cancel`。
- **入力の検査（枠から来る値は、非信頼）**：`rev` が古い値は捨てる。`selection.quote` が text model の `[s,e)` と一致すること。`located`・`probed` は、親が出した `id` の、その枠からの、1 回だけ。頻度の上限（`page-doc` 4 回/秒・`selection`・`hit` 8 回/秒）。**見えない文字**：`page-doc.text` に `revealWithMap` をかけ、引用・前後の文脈・アンカーは置き換え後の文字で持つ（利用者に見えないタグ文字〔U+E0000〜〕の指示を、偽の `selection` で AI へ渡せないようにする。F42・F45 の不変条件）。**既知の制約**：枠のコードは、偽の `selection` で `ActionBar` を出せる（コメントになるのは、利用者が「コメント」を押して文を書いて送ったときだけ。入力欄に引用が見える）。
- **`SCHEMA`**：`saveMeta` は `max(いまの schema, html ページがあれば 2 なければ 1)` を書く（現在のコードは `SCHEMA = 1`）。**html ページのないトピックは、1 バイトも変わらない**。古い rikai が html ページのあるトピックを開くと、既存の 409（「新しい rikai に更新してください」）になる。
- **ファイル・API・CLI**：版のファイルは `pages/<id>/vN.html`（`pageFileOf(meta, page, v)`。現在の `pageFile` は `vN.md` 固定で、`where`・`appframe`・`peek`・`round` が使う）。`rikai new <topic> --html`（標準入力が HTML）。`apply` の `pages[]` は `markdown` か `html` の**どちらか 1 つ**・`revisions[]` は種類の合う方だけ（不一致・両方・どちらもなし・2MB 超は 400）。`GET /api/page/:slug/:page/:v` は `html` のとき `{ kind: 'html', html }`。**`GET /appframe/:slug/:page/:v/page`（新）**：既存と同じ検査（合言葉・`Host`・`Origin`）で、サーバーが `vN.html` を読み、`APP_CSP` つきで配る（`kind !== 'html'` は 404。2MB 超は配らない）。`rikai status` のページ一覧に `kind`。`replies[]`・`threads[]`・`watch`・`peek` は変えない。
- **`where`**：`shared/where-html.ts`（新。自作の字句解析）が、`quote` か `frameMeta.pick.text` から、`vN.html` の行と見出しの階層を求める（手がかりだけ。**見つからなければ出さない**。正本は画面）。
- **AI が版を直すとき**：全文を `revisions[].html` に渡す。コメントが付いた箇所の文字・`id` を、理由なく変えない（変えると orphan になる）。
- **画面**：`<article id="article" class="htmlpage">` に、`.pagebar` と枠（`.appview > .appscale > iframe`、`loading="eager"`）だけを置く（`#article` の ID は残す）。幅は本文の列いっぱい・上限 1280px。`docbar` は「変更を重ねる」を無効（`title` で理由）。画像は `data:` だけ（`assets/` の参照は枠の中で読めない）。

## 実装の段階

| 段階 | 利用者に見える成果 | 確認方法 | 依存 | 規模 | リスク |
|---|---|---|---|---|---|
| **S0 契約** | なし（型・検査・擬似の窓の試験の枠組み） | `pnpm test`：`parsePageDoc`・`parsePageSel`・`revealWithMap`・`parseResize(max)` の敵意のある入力 | — | S | 契約の取り違え（以降が、全部依存） |
| **S0b 位置の整理** | **なし（見た目は 1px も変えない）** | 既存の e2e と、番号の丸・範囲の枠・線の位置の実測が**差 0** | — | M | 既存の描画を壊す。差 0 の実測で守る |
| **S1 データ・表示** | `rikai new --html` で作れて、枠で表示。`apply` の `revisions[].html` で版が増え、`docbar` で切り替わる。**コメントは、まだ付けない** | `new --html` → 画面。`apply` の排他・サイズ・種類の不一致の 400。`md` のトピックの `meta.json` が 1 バイトも変わらない（golden）。html を持つトピックは `schema: 2` | S0 | M〜L | `pageFile` の呼び出しの取り違え。`SCHEMA` の移行 |
| **S1B 枠の文字の索引** | なし（橋だけ） | 擬似の窓で text model の規則。実際の Chrome で、HTML 3 種（見出し・段落・SVG・スライド）の `page-doc` | S0 | M | 規則の抜け。巨大な HTML |
| **S2 要素のコメント** | ページの上のバー。要素を選ぶと入力欄が開き、送るとカードが出る | e2e：`poll` に `anchor.sel`・`frameMeta.pick`。選択モード外の偽の `pick` で、下書きができない | S1・S0b | S | `pick` の `block` の追加（`parsePick` の厳密さを保つ） |
| **S3 文字列のコメント** | 文を選ぶと「コメント」が出る。強調・番号の丸・線・右のパネル。「AI に送る」で届く | e2e：選択 → `ActionBar` の位置 → 送信 → `poll` の `quote`・`prefix`・`suffix`。強調：`CSS.highlights`。非対応：矩形の重ね | S1B・S0b・S1 | **L** | 座標の変換・`rev` の競合・隠れた文字・Highlight の対応 |
| **S4 範囲のコメント** | 矩形をドラッグして、ページの一部にコメント。範囲の画像が付く | e2e：枠の画像（PNG）・`imageFromFrame`・位置だけのコメント | S3 | M | `snapshot` の範囲切り出し（性能） |
| **S5 版の追従・目次・`where`** | 版を進めても強調が残る（移った文は付け替わる／要確認）。目次にページの見出し。`poll` に `where` | e2e：新しい版で強調が残る・文を変えた版で要確認／見つからない。`where` の行が `vN.html` と一致 | S3（`where-html` は S1 から並行可） | M〜L | `sel` の揺れ・`where-html` の誤り（嘘の位置を出さない） |
| **S6 差分・並べて比べる・書き出し** | 枠 2 つ＋ソースの差分。「HTML のソースを保存」「HTML を保存」 | e2e：幅・外観の連動。書き出した文書が既存の再検査に通り、`srcdoc`・`sandbox`・CSP の `<meta>` がある | S1 | M | 巨大なページの `measureFrameHeight`。書き出しの検査 |
| **S7 AI・文書・eval** | AI が、指示だけで、使える HTML ページを作る | `references/html-page.md`・`SKILL.md`・`pnpm run eval:dry`・SPEC の F-ID・ADR・README | S0（草稿）・S3（確定） | M | AI の品質のばらつき |

**並行**：S0 が最初。S0b ∥ S1 ∥ S1B。S2 ∥ S3（S2 は S0b・S1 が済めば S3 を待たない）。S4 ∥ S5。S6 は S1 のあと、いつでも。S7 の確定は S3 のあと。共通のファイル（`doc/Article.tsx`・`store/doc.ts`・`overlay/*`・`server/appframe-bridge.ts`・`app.css`・`SKILL.md`・`help.ts`・`cli/main.ts`）は、所有者をファイルごとに 1 人にする。**リリース**：S1＋S2＋S3 を 1 つ（コメントのない HTML ページは価値が半分）。S4・S5・S6 は続けて。

**S0b（位置の整理）**：いまの `ThreadLoc` は DOM の要素（`mark`・ブロック・範囲）を持ち、番号の丸・線・密度ストリップ・目次・`scrollIntoView` が `getBoundingClientRect()` で測る。枠の中は DOM を持てないので、位置を**画面の座標に直す関数（`locBoxes`・`locTop`・`scrollToLoc`）の後ろに隠す**（`ThreadLoc` に `kind: 'frame'` を足すのは S3。S0b では作らない）。目次の `Heading` は `el` に依存しない型にする。枠の座標は枠の座標で持ち、描くときに `scale = rect.width / offsetWidth` で画面の座標へ変換する。

## 最大のリスク

1. **枠の座標の変換**：スクロール・縮小（`transform: scale`）・ブラウザのズーム・`resize` の遅れ・枠の中のアニメーション・`100vh` の循環で `overflow-y: auto` になった枠。対策：枠の座標で持って描くときに変換・`locate` を 100ms でまとめて取り直す・幅 375〜1920 とズームの実測（目標 ±1px。**未確認**）。アニメーション中の矩形はずれうる（既知の制約）。
2. **文字の索引のずれ**：描画（強調・矩形）と選択（`quote`）が、同じ文字の並びを使うことが前提。隠れた文字・`br`・ブロックの境・`contenteditable`・`<ruby>`・`<bdi>`・`text-transform`・`white-space: pre` が、選択の `quote` と text model で同じになるかは**未確認**（S1B の擬似の窓の試験と、実際の Chrome で確かめる）。
3. **AI が書く HTML の品質**：`100vh`・外部参照・`prefers-color-scheme`・`::before` の文字・`id` なし・巨大な `base64`。対策：`references/html-page.md` と `SKILL.md`（`100vh` を使わない・安定した `id`・本物のテキスト・画像は `data:` で 2MB まで）・`apply` の助言の警告（`http(s)://` の `src`・`href`・`url()`・`@import`・`<link rel=stylesheet>`・`<form>`・`100vh`。警告だけで断らない）・eval のケース。確認方法：その指示だけを読んだ AI に作らせて、枠で開く（S7）。

そのほか：巨大な HTML の性能（再構築のまとめ・上限・1 回の `locate` で返す矩形は 1 スレッド 8 まで・`snapshot` は重なる要素だけを複製）・Highlight API の挙動（`::highlight()` は背景色だけ。名前は `rikai-*`）。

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

- 自動テスト（`pnpm test`）：橋の検査の敵意のある入力・`revealWithMap`・擬似の窓での橋のスクリプト・`applyFrameHighlights`（Markdown と同じ結果）・座標の変換・`normApply`・既存 `md` トピックの `meta.json` が変わらないこと（golden）・`where-html`。足した試験は、実装を壊して落ちることを確かめる。
- e2e（実際の Chrome）：表示・文字列／要素／範囲のコメントの端から端まで（`poll` → `apply` → 強調が残る）・位置の実測・**安全**（`allow-same-origin` がない・`APP_CSP`・敵意のある枠で画面が壊れない）・並べて比べる・書き出し・F56・**退行（既存の spec が通る。S0b は差 0）**。
- **未確認**（設計の段階で、実際には試していない）：実際の Chrome での Highlight API・`caretPositionFromPoint` の挙動・上記のリスクの実測・`shared/reanchor.ts` の本体の細部・`web/panel/*` の全体。実装の状態・確認の結果は [status.md](../status.md)・[verification.md](../verification.md)。
