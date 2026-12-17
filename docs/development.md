# 開発手順

調査・変更・検証・PR を、一つの作業単位として進める手順。製品仕様ではなく、[AGENTS.md](../AGENTS.md) の規約を、具体的な運用に結び付ける。

## 正本と開始時の読取り順

| 対象 | 正本・役割 |
|---|---|
| 製品要件・受け入れ条件・実装の状態・未決事項 | [SPEC.md](../SPEC.md)（索引）・[機能の文書](features/)・[実装の状態](status.md) が唯一の正本 |
| 作業規約・操作権限・不変条件 | [AGENTS.md](../AGENTS.md)。本書は、その派生手順であり、追加の実施許可ではない |
| Issue の現在の状態・Report | mikan（[下記](#mikan-の-issue-進行)）。文書に Status の写しを維持しない |
| 構成・観測方法・証拠 | [構成説明](architecture.md)、[検証手順と記録](verification.md) |

1. 依頼の対象と、SPEC の該当節（機能の文書の F-ID の見出し・[実装の状態](status.md)・未決事項）を読む。
2. AGENTS と本書を読み、変更範囲・許可された操作・確認方法を特定する。既存の利用者の変更を保持する。
3. [構成説明](architecture.md) の該当箇所と、実際のソースを読む。

## 作業単位と最小の経路

一回の作業を、利用者に見える一つの成果と、それを観測する方法で定義する。許可された範囲の**最小で安全な端から端までの経路**を早く確かめ、周辺の抽象化や将来対応を先行させない。

- 調べて分かる環境の前提は、先に読む。設定・認証を変えて、前提不足を補わない。
- **画面・実際のエージェントでしか確かめられないことは、一時のプロジェクトと作り物の資料で、先に小さく確かめる。** 試行の前に、仮説・結果を区別できる観測・停止条件を決める。
- 利用者が報告した結果は、事実として扱う。同じ失敗を確認するだけの再試行や、根拠のない推測の修正はしない。

## 環境

- **使う人**：Node.js 22 以上（SPEC N5。npm のパッケージは要らない：配布物は、依存を含めて 1 ファイルにバンドルしてある）。**開発する人**：Node.js **22.12 以上**（Vitest・Vite の要求。20 では、ネイティブの部品が入らず、`pnpm test` が落ちる）と pnpm。作者の環境の確認は 24.15.0（[検証記録](verification.md#環境記録の前提)）。
- ブラウザ：Chromium 系で確認した。Safari・Firefox は未確認。
- OS：macOS で確認した。Linux・Windows は未確認。
- `rsync`（`install.sh` が使う）。

### 開発の土台（再開発〔Hono・React〕。2026-11-22〜。SPEC §8）

サーバー・CLI（`app/src/{server,cli,shared}/`。RIK-035）と、**画面（`app/src/web/`。RIK-036）も、TypeScript に移した**。画面は、React 19・Vite・Zustand・TanStack Query・Hono RPC の型（`hc`）。見た目は、`styles/app.css`・`connectors.css` と、機能フォルダの CSS（`htmlapp/htmlapp.css`・`compare/compare.css`・`focus/focus.css`。読み込み順は `main.tsx`。`biome.json` は、`src/web/*/*.css` を検査の対象外にしている）（CSS フレームワークは使わない。アイコンは lucide-react）。旧 UI（`app.js`・`style.css`・`vendor/` ほか）と、ルートの `test/` は、なくなった。段階：土台（RIK-034）→ サーバーと CLI（RIK-035）→ フロント（RIK-036。済）→ 仕上げ（RIK-037）。

- **`app/` が、開発用のワークスペース**（TypeScript のソース・テスト・設定・開発の依存）。**リポジトリのルートの `package.json` には、依存を書かない**：ルートは、プラグインの宣言（pi の `pi.skills`・各エージェントのマニフェスト）で、pi が、git から入れるとき、`npm install --omit=dev` を、ルートで実行する。開発の依存がルートにあると、そのたびに、npm のレジストリへ問い合わせて、オフラインでは失敗する（レビューで、9 秒・`ENOTCACHED` を確認）。
- 開発の依存は **pnpm**（ルートで `pnpm install`。`pnpm-lock.yaml` をコミット。esbuild のビルドスクリプトは `pnpm-workspace.yaml` の `allowBuilds` で許可）。利用者の環境には、依存を要求しない（バンドルして `skills/rikai/` に同梱：SPEC N5）。
- 言語は TypeScript（strict）。`app/src/shared/`：サーバー・CLI・画面が共有する、DOM に触れない純粋な関数と型（`anchor.ts`・`diff.ts`・`progress.ts`・`types.ts`・`api.ts`）。**状態は、モジュールの変数にしない**：`createStore(root)`・`createApp` の引数・`createActions` の `hooks` で、渡す。画面の状態は、`app/src/web/store/`（Zustand）と TanStack Query（`api/`）。
- **配布物は、ビルドして `skills/rikai/` に置き、コミットする**：`pnpm run build`（= `build:server` + `build:web`）が、`skills/rikai/rikai.js`・`rikai-htmlapp-worker.js`・`THIRD-PARTY-LICENSES.txt`（サーバー・CLI）と、`skills/rikai/public/`（画面：`index.html`・`favicon.svg`・`assets/`・`THIRD-PARTY-LICENSES.txt`）を書き換える。**`app/src/` を変えたら、`pnpm run build` をして、出力もコミットする**（`app/test/build.test.ts` が、ソースから作り直したものと、コミットしたもの〔`public/` 全体を含む〕が同じか確かめる。古いと、`pnpm test` が落ちる）。これらは生成物なので、手で編集しない。`vite build` を単独で動かすと `skills/rikai/public/` を空にして書き換える（試すときは `--outDir /tmp/…`）。
- **画面の依存**（react・vite・lucide-react〔アイコン。ISC〕・tanstack・zustand・dompurify・mermaid・marked ほか）は、`app/package.json` の `devDependencies` に置き、ビルドで `public/assets/` に同梱する。ライセンスは、ビルドが `public/THIRD-PARTY-LICENSES.txt` に出す（手で書かない）。ルートの `package.json` に `dependencies` はない。`public/` は約 5.6MB（Mermaid の図の種類ごとの chunk が大半。必要になるまで読まない）。**ファイル名にハッシュは付けない**（`assets/index.js` など。サーバーは全応答 `no-store` なので、キャッシュ破りは要らない。付けると、1 行の変更で、chunk の名前が連鎖して変わり、コミットする `public/` の差分が膨らむ）。**例外は SharedWorker のファイル**（`eventsWorker-<ハッシュ>.js`）：同じオリジン・同じ URL なら、開いている古いタブのワーカーを共有してしまうので、中身が変わったら URL も変える（中身が変わらない限り名前は変わらず、履歴は膨らまない）。

| コマンド（ルートで） | 内容 |
|---|---|
| `pnpm test` | Vitest（`app/test/**/*.test.{ts,tsx}`）だけ（サーバー・CLI・共有・画面〔jsdom〕・配布物）。ルートの `test/` は、なくなった。`app/vitest.web.config.ts` は、画面（`app/test/web/`）だけを、サーバーのビルドなしで動かす設定（`pnpm --dir app exec vitest run -c vitest.web.config.ts`） |
| `pnpm run build` | `build:server`（`app/scripts/build.ts`）と `build:web`（`app/vite.config.ts`）：バンドルを、`skills/rikai/` に書く（上のとおり。コミットする） |
| `pnpm run test:e2e` | Playwright（実際の Chrome）の e2e。[e2e](#e2e実際の-chrome) |
| `pnpm run typecheck` | `tsc --noEmit` |
| `pnpm run lint` | `biome check`（整形・Lint。`pnpm run format` で直す。対象は `app/src/`・`app/test/**/*.ts`・`app/scripts/`・設定ファイル） |

新しいテストは `app/test/` に `*.test.ts`（画面の部品は `*.test.tsx`。`app/test/web/`。ファイルの先頭に `// @vitest-environment jsdom`）で書く（Vitest。`node:assert/strict` も使える）。**足したテストは、実装を壊して、落ちることを、一度確かめる**（これまでと同じ）。

**プラグインの導入の確認（下の「プラグイン」の行）は、開発の複製ではなく、`/tmp` に新しく `git clone` したものから行う**：`pnpm install` 済みの複製から入れると、`node_modules`（180〜580MB。エージェントによる）まで、複製される（レビューで確認）。

## 実行

リポジトリのまま動かせる。**`--root` で、一時のプロジェクトを指す**（実際のプロジェクトの `.rikai/` を、触らない）。

```bash
RK="node $PWD/skills/rikai/rikai.js --root /tmp/rk-dev"   # skills/rikai/rikai.js は、ビルドしたバンドル。app/src/ を変えたあとは、先に pnpm run build。※ zsh では、`$RK` が単語に分かれず失敗する：zsh なら、関数 `rk() { node "$PWD/skills/rikai/rikai.js" --root /tmp/rk-dev "$@"; }` にして、`rk …` と呼ぶ（SKILL.md のコマンドの定義と同じ理由）
mkdir -p /tmp/rk-dev

$RK new demo --title "試し" <<'MD'
# 試し
作り物の本文です。
MD
NO_OPEN=1 $RK open demo --no-open      # url が出る。ブラウザで開く
$RK poll demo --timeout 60             # ブラウザで Submit すると、内容が出て終わる
$RK status
$RK apply demo <<'JSON'                 # SKILL.md の例を流す
{"replies":[{"thread":"t1","body":"返信です。"}]}
JSON
$RK stop; rm -rf /tmp/rk-dev
```

**画面の開発サーバー**（`pnpm --dir app dev`。Vite。`http://127.0.0.1:5173/`）：rikai のサーバーを、別に起こし、`RIKAI_SERVER=http://127.0.0.1:<ポート>`（`.rikai/.server.json` の `port`）を付けて動かす（付けないと、起動時にエラー）。`/api`・`/asset`・`/appframe` だけ、そこへ proxy する。**先に、サーバーの URL（`http://127.0.0.1:<ポート>/?t=<合言葉>`）を、一度開いて、Cookie を付ける**。ホスト名は 127.0.0.1 にそろえる（詳しくは、`app/vite.config.ts` の先頭のコメント）。

| コマンド | 内容 |
|---|---|
| `rikai new <topic> --title … [--source …]` | 標準入力の Markdown からトピックを作る |
| `rikai open <topic> [--no-open]` | サーバーを起こし、URL を出す（`NO_OPEN=1` でも、ブラウザを開かない） |
| `rikai poll <topic> [--timeout 秒]` | `pending` の round を待って出す（既定 12 時間） |
| `rikai watch <topic> [--timeout 秒]` | 起動したままで、「AI に送る」が押されるたびに、標準出力に 1 行の JSON を出し続ける（`poll` の連続版。標準出力を行ごとに読めるエージェント向け。`poll` の置き換えではない） |
| `rikai pull <topic>` | 待たずに、`pending` があれば出す |
| `rikai apply <topic>` | 標準入力の JSON を反映する |
| `rikai status [topic]` | 未処理の round などを見る |
| `rikai progress <topic> "<文>"` | 長い修正の途中で、画面の上のバーに「AI：<文>」を 1 行（60 字以内）出す（保存しない一時の表示） |
| `rikai stop` | サーバーを止める |
| `rikai serve`（内部） | サーバー本体。`open` が起こす。直接は使わない |

共通：`--root <dir>`（プロジェクトルート。省略時は `git rev-parse --show-toplevel`、なければ cwd）。

- サーバーのログ：`<root>/.rikai/.server.log`。起動の情報：`<root>/.rikai/.server.json`。
- ブラウザの URL に合言葉が入っている。画面共有・スクリーンショットで見せない。
- **サーバーを残さない**：検証のあと、`rikai stop` で止める（止め忘れたら `.server.json` の `pid` を `kill`）。

## 検証の入口

変更の確認は、**自動テスト（`pnpm test`）と、手作業**で行う。結果は [検証手順と記録](verification.md) に、日付と環境つきで残す。

```bash
pnpm test           # Vitest（app/test/**/*.test.{ts,tsx}）。ブラウザ・実際のエージェントは使わない（Node 22.12 以上）
pnpm run test:e2e   # 実際の Chrome（Playwright。先に pnpm run build。下の「e2e」）
```

| テスト（`app/test/server/`・`app/test/shared/`・`app/test/web/`・`app/test/build.test.ts`） | 試すこと |
|---|---|
| `server/store.test.ts` | トピックの作成と検査・`mutate` が失敗したら何も書かず、ロックを残さないこと・`rev`・トピックの作成もロックの下で行うこと（ほかの操作が持っている間は作らない）・ロックを待ち切れたら 503 |
| `server/actions.test.ts` | 画面からの操作（コメント・返信・編集・削除・解決・Submit）の検査と、Submit の中身 |
| `server/ask.test.ts` | `ask` と回答の検査（5 つの型）・回答の流れ・送信済みの回答の拒否 |
| `server/apply.test.ts` | `apply` の検証（誤りを全部返して、何も書かない）・反映・`round` 指定・二重の改訂・未返信の通知・**`threads.json`・`meta.json` の保存（`rename`）が失敗したら、`apply`・`submit` とも、書いたものを全部戻し、同じ操作をやり直せること** |
| `server/poll.test.ts` | `peek`（`poll`・`pull` の出力）・`closed`・全トピックが閉じたときの合図 |
| `server/closed-readonly.test.ts` | 終了したトピックへの書き込み（`comment`・`reply`・`answer`・`edit`・`delete`・`resolve`・`submit`・`attach`）が、`409` で拒否されること・`end` の再送は 200（F54） |
| `shared/anchor.test.ts` | `findQuote`・`locateBlock`・`similarity`（コメントの探し直し） |
| `shared/diff.test.ts` | `diffText`（元に戻せること・変更箇所・大きな入力）・`matchBlocks`（同じ・変更・追加・削除・種類の違い・区間の制約・空・重複）・**同点の順**（前の版の先頭側を削除・今の版の末尾側を追加。最長共通部分列の辿り `lcsWalk` は 1 か所で、`diffText`・`matchBlocks`・`diffLines` が使う） |
| `server/progress.test.ts` | `progressOf`（空・解決・質問・送信済みと未送信の回答・別の質問への回答・AI 起点のスレッド）と、実際の操作の流れでの数 |
| `server/plugin.test.ts` | プラグインの宣言と配置の食い違い：スキルの場所・名前（ディレクトリ名と一致）・SKILL.md の frontmatter の項目（omp が、余計な項目のあるスキルを読み込まない）・`plugin.json` の項目と、`package.json` との名前・版の一致・各カタログの指す場所・pi の `skills`。**SKILL.md が案内する補助ファイル（`references/…md`）が、実在し・空でなく・案内されていない補助ファイルもないこと**（整理フェーズ ⑤b）。各エージェントの検証コマンドは、含めない（手元の CLI に依存するため。上の表） |
| `server/server.test.ts`・`app.test.ts`・`serve.test.ts`・`cli.test.ts` | 合言葉・`Host`・`Origin`・Cookie・CSP・配信のパス（`app.request()`、または実際に待ち受けて）・`rikai open` の `.server.json` の権限（0600）・`rikai serve` が、すべてのトピックが閉じたら自分で終わること（バンドルした CLI を子プロセスで動かす。`serve` が終了の処理を取りつける経路）・存在しないトピックへの `open` が 404 で、サーバーを起動せず `.rikai/` も作らないこと・同名の `new` を同時に流して成功が 1 つだけであること・`new --title --html`（`--html` を題の値にしない）・負の `--timeout` が 400・`poll`・`pull`・`status` の出力の形・壊れた `%` の符号・`Object` の名前のページ・本文が `null` の POST が 4xx であること |
| `server/attach.test.ts`・`region.test.ts`・`htmlapp.test.ts`・`image.test.ts` | 添付の画像（保存・検査）・範囲（`region`）・`html-app` の取り出しと `/appframe` の応答 |
| `server/undo-delete.test.ts`・`server/port.test.ts`・`server/where.test.ts`・`shared/where.test.ts` | F60：`delete` の記録と `restore`（同じ ID・同じ位置・逆順・拒否の 409／404／410・二重に戻らない・`assets/` を消さない）・F64：`portCandidates`（範囲・8 個・決まっていること）と `listenFirstFree`（`EADDRINUSE` で次へ・全部使われていれば 0・他のエラーは投げる）・F63：`parseDoc`・`whereOf`（見出しの階層・`lines`・`approx`・出さない場合・前付け・`$$` の中の `#`） |
| `web/layout/outline.test.ts`・`web/overlay/strip.test.ts`・`web/panel/quick-labels.test.tsx`・`web/layout/undo-strip.test.tsx`・`web/doc/where-blocks.test.ts`・`eval/`（`app/test/eval/`：score・cases・adapter・`html-page.test.ts`・`skill-examples.test.ts`・`slides.test.ts`） | F61：目次の集め方・件数・階層／F65：目盛りの位置・種類・出さない条件／F62：チップ・`addQuickLabel`／F60：トースト（5 秒・ボタン・別タブ・フォーカス）／F63：描いた DOM のブロックと `where` の食い違い（アラートの印の行など）／eval：採点（13 軸）・ケース 16 個（よい出力が満点・悪い出力が狙った軸で落ちる）・アダプタ・HTML のページの規則（`references/` の完全な HTML の例が、自分の規則に通ること・悪い見本が規則ごとの理由で落ちること。**規則は、実行する面〔`<script>` の中身・`on*=` 属性・`javascript:`〕にだけ当てるので、本文・`<code>` に説明として書いた `fetch` などの語では落ちない**）・**`skill-examples.test.ts`：`SKILL.md` の `apply` の例と `html-page.md` の `apply` の例と `slides.md` の確認問題の例が、本物の `cmdApply` に通ること・`html-page.md` の出力の例が、実際の出力と同じこと**・**`slides.test.ts`：`slides` 軸の検査（規約・px で書く・`id` を保つ・確認問題）と、悪い見本が狙った軸で落ちること** |
| `shared/frame-check.test.ts`・`shared/htmlapp-bridge.test.ts`・`shared/frame-size.test.ts`・`server/appframe-bridge.test.ts`・`web/htmlapp/frameBridge.test.ts` | 枠から来る値の検査の道具（`parseBare`：ちょうど 2 つのキー・余分なキー・足りない・別の `type`・継承したキーは不可。`exactKeys`）・`resize`（3 キーちょうど）・`pin`・`pick-cancel` の、余分なキーの拒否・**3 つの橋の文字列（`BRIDGE_SOURCE`・`PAGE_FRAME_BRIDGE`・`PAGE_BRIDGE_SOURCE`）が、`</script`・`<!--`・`.call(`・`.apply(`・`.bind(` を含まないこと** |
| `shared/htmlpage-bridge.test.ts`・`shared/where-html.test.ts`・`server/htmlpage.test.ts`・`htmlpage-frame.test.ts`・`appframe-page-bridge.test.ts`・`where-html-poll.test.ts`・`anchor-sel.test.ts`・`web/htmlpage/`（`htmlpage`・`htmlpage-comments`・`htmlpage-follow`・`htmlpage-pick`・`htmlpage-state`・`pageFit`・`pageReanchor`・`pageRegion`・`pageFrameRef` の各テスト）・`web/compare/{compare-page.test.tsx,source-diff.test.ts}`・`web/doc/export-standalone.test.ts`・`web/layout/save-html-page.test.tsx`・`web/overlay/locs.test.ts`・`web/store/doc-locs.test.ts`（F72：完全な HTML のページ） | 枠から来るメッセージの検査（`parsePageDoc` ほか：余分なキー・継承したキー・範囲・`rev`・引用の一致。引用・前後の文脈・ラベルの上限が、`normAnchor`・`selection.ts` と同じこと）／`where-html`（タグ・実体参照をまたぐ引用・同じ文が複数・`sel`・性能・病的な入力）／`new --html`・`apply` の `html` の排他と大きさ・`schema` が 2 になる条件・`pageFileOf`・古い形の保存が変わらないこと／`/appframe/…/page` の応答と防御のヘッダー／ページ用の橋（jsdom：text model・間引き・敵対的な JS）／枠・版の切り替え・ソースの保存の画面（**「HTML のソースを保存」が失敗したら、そのボタンの名前で案内する**）／比べる画面（枠 2 つ・ソースの差分。**2100 行がすべて変わる差分で、描く行が 4000 で止まり、省略の文が出ること**）・書き出し（ページそのもの：`auditStandaloneExport`。「HTML を保存」はボタン 1 つで、押すと `exportStandaloneHtml`・名前とトースト・拒まれたときのエラー・Markdown のページが変わらないこと）／位置の窓口（`locs`・`doc.ts`）の、もとの計算を写した値の固定／**`htmlpage-state`：位置と番号・強調の状態・再読み込み・`hit` の許可と頻度・`page-doc` が 1 秒に 4 つを超えても最後の 1 つを処理すること・`moved` と `over` を別々の頻度で数えること・「本文で見る」の押し直し・終了したら「要素を選ぶ」を出さないこと・片付け**／**`pageFrameRef`：縮小率・`toScreen`・`toFrame`・`scrollBy`・`scrollToCenter`** |
| `shared/slides.test.ts`・`shared/deck-scan.test.ts`・`shared/slide-stage.test.ts`・`shared/slides-diff.test.ts`・`server/appframe-deck-bridge.test.ts`・`appframe-deck-doc.test.ts`・`anchor-slide.test.ts`・`slide-comments.test.ts`・`page-bridge-freeze.test.ts`・`web/htmlpage/{htmlpage-slides,htmlpage-slide-comments}.test.tsx`・`web/htmlpage/{pageSlideModel,slideGoto,slideThumbs}.test.ts`・`web/layout/{slide-overview,useIdle}.test.tsx`・`web/lib/escape-max.test.ts`・`web/panel/slideLabels.test.ts`・`web/store/{slides,stage}.test.ts`・`web/doc/export-standalone-deck.test.ts`・`web/interact/geometry.test.ts`（F73 スライド・F74 最大表示） | スライドの検出（`hasDeck`・`scanDeck`：`deck-scan.test.ts`）と ◀ ▶ の位置の計算（`nextSlide`・`prevSlide`。位置は、スライドの番号だけ）・舞台の CSS（`SLIDE_BASE_CSS`）が外を読まず、動き〔`animation`・`transition`・`@keyframes`〕を持たないこと・版の間のスライドの差分（`diffSlides`）／橋の断片：`deck: false` は、これまでの橋と同じ（足さない）・DOM に文字・要素を足さない・`goto`（`{rev, slide}`）／`frameDocument`・`/appframe/…/page` は、`deck=1` のときだけスライドの橋と土台の CSS（deck の `<style>` は 1 つだけ）／`anchor.slide` の検査（`normSlide`：形・`n` の範囲。ない既存の形は 1 バイトも変わらない）・`poll` の出力の `anchor.slide`・`where`・Q7（同じスライド・同じ文・未解決・人の・未送信が既にあれば、既存の ID を返す）／画面：規約のあるページは、いつも「スライド」で開く（「通常｜スライド」の切り替えは出ない）・規約のないページには、スライドの操作帯・一覧が出ない・「このスライド｜すべて」・カードを押すと先に `goto`・ラベル（押した状態）・サムネイル（要求は同時に 1 つ）・概観・操作帯が操作のない間は消えること／最大表示：Esc の順序（`escape-max`）・1 操作 1 回の `set`（`stage`）／書き出し：スライドのない書き出しは、1 バイトも変わらない（ゴールデン）。〔動きの削除（2026-12-12）で、`slide-fx.test.ts`・`appframe-deck-fx.test.ts`・`htmlpage-slide-fx.test.tsx`・`lib/motion.test.ts` は、なくなった〕 |
| `web/htmlpage/slide-keys.test.tsx`・`web/lib/deckLayout.test.ts`・`web/layout/{deck-scrub,max-notes-button,slide-notes}.test.tsx`・`web/layout/scrub-math.test.ts`・`server/appframe-deck-bridge.test.ts` の `key` の分（F73：矢印キー・進み具合の線・解説欄。e2e：`slide-keys`・`slide-scrub`・`slide-notes`・`slide-export-parity`・`slide-region`・`slide-export`） | **矢印キー**：向き（`slideKeyDir`：修飾キー・変換中は null）・効かない場所（`keyTargetBlocked`・`slideKeysBlocked`）・頻度のゲート（`repeat` は 200ms・1 秒に 20 回）・橋の `key` の検査（`parseKey`：余分なキー・未知の値）・選択中は動かさない・`compare` の枠は無視する／**進み具合の線（スライダー）**：クリック・ドラッグ・目盛り・ホバーのプレビュー（撮影を頼まない）・`role="slider"` のキー・つかむ間に最大表示の帯を消さない（`deck-scrub`・`scrub-math`）／**解説欄**：畳む・広げる・解説がなければ出さない・文を `。` で分けて出す・最大表示の「解説」の帯のボタン（`slide-notes`・`max-notes-button`）／**舞台の下の高さ**（`trackDeckUnder`：`#doc` の `--deck-under`。`deckLayout`）／e2e：実際の Chrome・本物の隔離した枠で、キー・線・解説欄・書き出しを操作する。**`slide-export-parity`：アプリで見るスライドと、書き出した HTML で見るスライドの、画素の一致（0.000%）**。 |
| `web/doc/{pptx,pptx-text,export-pptx,zip-store}.test.ts`・`web/layout/save-pptx.test.tsx`・`web/htmlpage/page-slides-capture.test.ts`・`web/htmlpage/slideThumbs.test.ts` の `capture` の分・`shared/{slides,htmlpage-bridge}.test.ts` の `parseSlideRuns` の分・`server/appframe-deck-bridge.test.ts` の `size` と行の分（F75：PowerPoint で保存。**ハイブリッド 1 つ**。e2e：`slide-pptx`） | **`pptx`・`pptx-text`**：PPTX の XML の組み立て（`[Content_Types]` の Override・16:9 の `sldSz`・rels の `Id` が重ならないこと・エスケープ・制御文字の除去・代替テキストの上限。背景の画像＋ 1 行 1 つの `p:sp txBox="1"`：個数・EMU〔px×6350〕・`sz`〔fs×50〕・`algn`・`wrap="none"`・整形式）／**`zip-store`**：`crc32` と `buildZip` が、`ZIP_SOURCE`（書き出した HTML の中の zip）と**同じバイト列**になること・ファイル数が 65535 を超えたら投げること／**`export-pptx`**：部分成功・中止では、ファイルを作らないこと・同時に起動しないこと・比べる画面と別の版の枠では出さないこと・800 行超の失敗の案内（ちょうど 800 行は通る）・成功のトーストが「文字 N 行を編集できます」を含むこと／**`parseSlideRuns`（敵対的な入力）**：余分なキー・欠けたキー・範囲外・NaN・巨大な値は、全体を捨てる／**橋（jsdom）**：行の分け方・上限・書体・回転の文字は行にしないこと／**`slideThumbs`・`page-slides-capture`**：`size` は `thumb`｜`full-text` の 2 つだけ（`full` には答えない）・`runs` が付かない応答は不正・撮る要求は同時に 1 つ／**`save-pptx`**：保存のボタン（選択のメニューはない）・進み具合・エラー・狭い窓（375px：「表示」のメニューの中に 1 項目）／e2e `slide-pptx`：実際の Chrome で、保存した zip を展開し、18 枚の背景画像（1920×1080 の PNG：**文字のインクが残っていないこと**）・文字の 100%（回転 1 つを除く）がテキストボックスに入ること・ボックスが舞台の中にあること・解説（発表者ノート）・代替テキストを調べる。撮影中に別のスライドへ移っても、各画像が正しいスライドであること・やめる・要素 1500 超でエラー（ファイルを作らない）・deck でないページにボタンが出ないこと・ダーク。アプリの舞台との画素の比較は、舞台の文字を透明にして比べる |
| `server/appframe-print.test.ts`・`shared/print-frame.test.ts`・`web/doc/{export-pdf,print-frame,export-inert,export-inert-failclosed}.test.ts`・`web/layout/save-pdf.test.tsx`（F76：PDF で保存。e2e：`slide-pdf`） | **`appframe-print`**：`GET /appframe/print`（定数の文書・`Host`／`Origin`／合言葉の検査は `/appframe/*` と同じ・`PRINT_CSP`・枠の中の実行部）／**`print-frame`**（shared・web）：枠から画面への知らせの形（`parseBare`）・段ごとの見張りと、**各知らせは 1 回だけ効くこと**・枠の寿命の上限（`print-begin` のあとは別の長い上限）・`sandbox` が**ちょうど** `allow-scripts allow-modals`（`allow-same-origin` なし）・ほかの枠の `sandbox` は `FRAME_SANDBOX` のままであること・同時に 1 つ・片付け／**`export-inert`**：資料の JS の取り除き（`<script>` すべて・`on*`・`javascript:` などの URL・`iframe`・`noscript` など。空白・大文字小文字で隠したものも。画像の `data:image/svg+xml` は残す）・こちらの実行部は、内容の完全一致・属性なし・`<head>` の直下だけを認める／**`export-inert-failclosed`**：取り除きを何もしないものに差し替えても、再検査が `ExportError` で止めること／**`export-pdf`・`save-pdf`**：ファイル名（`<title>`）・ボタン（deck のページだけ・狭い窓は「表示」のメニュー・比べる画面では出さない）・資料のスクリプトを取り除いたときだけの知らせ／e2e `slide-pdf`：実際の Chrome の本物の `print()`（差し替えなし）で、`beforeprint` まで進むこと・**敵対的な資料**（`alert` を含む全ベクター・偽造メッセージ・`Promise.prototype.then` の差し替え・`about:blank`／`srcdoc` の子枠）でダイアログ 0 件・偽の `print-end` のあとも枠と札が残ること・JS で描いた部分は空になること |
| `web/lib/notesHeight.test.ts`・`web/layout/notes-resizer.test.tsx`・`web/layout/slide-notes.test.tsx`・`web/layout/max-notes-button.test.tsx`・`web/lib/deckLayout.test.ts`・`web/storage.test.ts` の `notesH` の分（F73：解説欄の固定の高さ。e2e：`slide-notes-resize`・`slide-notes`） | 割合 ⇄ px の換算（最小 96px・最大＝領域の 60% と「舞台 280px を残す高さ」の小さいほう）・保存した値の検査（`parseNotesH`：範囲外・数でない値は既定の 0.26）／仕切りの操作（ドラッグ・キー〔↑ ↓ 16px・PageUp／PageDown 64px・Home／End〕・ダブルクリックで既定・IME 中は無視）／解説のないスライドの表示（「解説がありません」）・どのスライドにも解説がないデッキでは欄を出さないこと／畳んで始める判定（設定した高さで、舞台が 360px 以上か）／e2e：窓 4 つ・全 18 枚で、スライドを移っても舞台の高さが変わらないこと・ライト／ダーク・タッチ・外への通信 0 |
| `shared/{flow,where-flow}.test.ts`・`server/{apply-flow,flow-store,flow-cli,flow-api,flow-poll,anchor-flow}.test.ts`・`web/{flow-layout,flow-viewport,flow-diff,flow-threads}.test.ts`・`web/flow-page.test.tsx`・`web/doc/export-flow.test.ts`・`web/layout/save-flow.test.tsx`・`eval/flow.test.ts`（F77：フロー。e2e：`flow`・`flow-comments`・`flow-compare`・`flow-export`） | **フロー（F77）**：`normFlow` の敵意のある入力（未知のキー・座標・重複 `id`・端点なし・自己ループ・巨大な配列・長さの上限・見えない文字・`flow` が文字列・種別の取り違え）・`schemaFor`（flow で 3・html で 2・なしで 1・下げない）・`pageExt` の網羅・**Markdown・HTML のトピックの保存形が、1 バイトも変わらないこと**は `board-golden.test.ts`（`golden-before-board.json`）が固定し、フローの保存形（`schema` 3・`v1.flow.json`・`meta.json` のキーの順）は `flow-store.test.ts`。**新しい種類を足すときは、新しい golden を足さず、既存の golden に、その種類の場面を足す**・`apply` が「すべて成功か、何も書かない」・`new --flow`・`/api/page` の 3 択・`locateFlow`・`diffFlows`・`edgeIdOf`・`where-flow`・`poll` の `anchor.flow`・配置（`id` 順の正規化・決定性・そろえ）・姿勢・LOD・`overlayFlows`・書き出し（`export-flow`：壊した文書 44 種を、`auditFlowExport` が落とす）。**他の書き出しが 1 バイトも変わらないこと**は `web/doc/export-golden.test.ts`（sha256） |
| `shared/{board,board-marks,where-board}.test.ts`・`server/{apply-board,board-store,board-comment,board-submit,board-api,board-cli,board-golden,image-size}.test.ts`・`support/{board.ts,golden-board-scenario.ts,comment-child.ts,golden-before-board.json}`（F78・F79：ボードの契約。e2e：`board`・`board-comments`・`board-draw`） | **ボード（F78・F79）の契約**：`normBoard`・`normMarks` の敵意のある入力（未知のキー・座標のキー・`__proto__`・継承キー・NaN・範囲外・巨大な配列・見えない文字・512KB）・`asset` を読み捨てる・`locateBoard`・`boardNo`・`diffBoards`・`schemaFor`（board で 4）・**`golden-before-board.json`**（ボードを足す前の実装で出した。Markdown・HTML・フローのトピックの保存ファイルと `/api/page`・`/api/topic` の応答が 1 バイトも変わらない）・画像の検査（実画像〔PNG・JPEG・GIF・WebP〕・寸法だけを偽った画像・SVG・拡張子の偽装・シンボリックリンク・合計 400MB の境界・疎なファイル）・同じ名前で中身が違う → 400・**別プロセスの `apply` 2 つ・`comment` 2 つの競合**（`support/comment-child.ts`：60 本の上限）・`marks` API・`submit` の `boards[]`・`poll` の出力（`poll-output.md` の例と一致） |
| `web/{board-viewport,board-select,board-page,board-threads,board-comments,board-mark-geom,board-draw-simplify,board-draw-tools,board-draw-store,board-composite-plan}.test.ts(x)`・`web/doc/{export-board,export-board-parity,export-board-script}.test.ts(x)`・`web/layout/save-board.test.tsx`・`eval/{board,board-skill-examples}.test.ts`（F78〜F80：ボードの画面・書き出し・eval。e2e：`board`・`board-comments`・`board-draw`・`board-export`） | **ボードの画面**：姿勢の式（`viewport`）・`boardSel`・← →・Esc の段・`frameStatus`・`marksOf`・`markShape` の `d`・`simplify`（64 点以下・始点・終点）・座標の正規化・`compositePlan`・元に戻す／やり直す・jsdom の描画。**書き出し**：`auditBoardExport`（拒む変異 51 件）・スクリプトを jsdom で動かし、画面の関数と全キー・ランダム入力で突き合わせる・画面の部品を React で描いた結果と、書き出しの要素が同じ構造であること（パリティ）・`BOARD_SCRIPT_SHA256` がスクリプトから求めた値と一致 |
| `build.test.ts` | コミットした配布物（`skills/rikai/` のバンドル・worker・ライセンス表と、画面〔`skills/rikai/public/` 全体〕）が、ソースから作り直したものと同じこと（古いと落ちる。`pnpm run build`。画面は、別プロセス・本番の環境で `vite build` して比べる） |
| `web/`（`app/test/web/`。jsdom） | 画面：本文の描画（`doc/markdown.test.ts`：無害化・リンク・画像・形式・html-app の置き場・返信）・番号の層の位置の計算・パネル・入力のロジック・ask・入口のバーと範囲の計算・API の呼び出し（`queries`・`mutations`）・ルート・localStorage・ストア。**部品のテストは、同じ名前のフォルダに置く**（機能フォルダ：`test/web/{compare,focus,htmlapp,htmlpage}/`・層：`test/web/{layout,panel,interact,overlay,store,lib,doc}/`。`test/web/` の直下には、層に属さないもの〔ルート・API・localStorage など〕を置く）。ページの試験の補助は `test/web/helpers.tsx`（`serveTopic`〔サーバーを立てたページ〕・`htmlPage`・`mdPage`〔ページの応答〕・`byId`・`articleFrame`・`fromFrame`〔枠からの知らせを送る〕ほか） |

`app/test/server/helpers.ts` が、一時のプロジェクト（`os.tmpdir()`）と、作り物の資料・コメントを用意する。利用者の `.rikai/` には触れない。**jsdom では、位置・大きさの測定が要るもの（番号の層の置き直し・範囲の選択のドラッグ・実際の描画の見た目）は、試せない**。それは、次の e2e と、手作業で確かめる。

| 目的 | 方法 |
|---|---|
| コマンドの経路（作る → Submit → 読む → 反映） | 上の「実行」。ブラウザの代わりに、HTTP を直接叩ける（`.server.json` の `port`・`token`、ヘッダー `X-Rikai-Token`。`POST /api/comment`・`/api/submit` など） |
| `apply` の検証 | 誤った JSON（存在しない `thread`・空の `body`・不正な ID・存在しない `parent`）を流して、`errors` が返ること。成功する入力を流して、`handledRounds`・`newPages`・`revised` が返ること |
| 画面 | ブラウザで `open` の URL を開き、コメント・Submit・`apply` の反映・版の切り替え・子ページへの遷移を操作する。画面の確認に、作り物の内容を使う |
| 無害化 | 資料に `<script>`・`<img onerror>`・`[x](javascript:…)`・外部の画像 URL を入れて、実行されない・表示されないこと |
| 認証 | 合言葉なしの `GET /api/topics` が 403 になること |
| インストール | `CLAUDE_SKILLS_DIR=/tmp/x bash install.sh`。実際の `~/.claude/skills` へは、依頼があるときだけ |
| プラグイン | 各エージェントの検証コマンド：`claude plugin validate .`・`grok plugin validate .`・`agy plugin validate .`。入れる確認は、**`HOME=/tmp/x` を付けて**（`~/.claude` などを変えない）：`claude plugin marketplace add <リポジトリ> && claude plugin install rikai@rikai`・`codex plugin marketplace add <リポジトリ> && codex plugin add rikai@rikai`・`grok plugin install <リポジトリ> --trust`・`agy plugin install <リポジトリ>`・`omp plugin marketplace add <リポジトリ> && omp plugin install rikai@rikai`・`pi install <リポジトリ>`。実際のエージェントでの確認は、`claude --plugin-dir`・`omp --plugin-dir`・`pi -e` で、その実行の間だけ読み込ませる |
| **PowerPoint で保存（F75）の外部の確認**（手作業：自動テストに入れない。リポジトリに何も足さない） | **python-pptx**：`pip install --target /tmp/pptx-venv python-pptx`（一時の場所。**リポジトリには入れない**）で入れ、保存した `.pptx` を `Presentation(...)` で開く。確認した点：読み込めて・再保存できる（ハイブリッドも、画像のみの版も。python-pptx 1.0.2）。画像のみの版では、さらに `slide_width`/`slide_height` が 12192000×6858000（16:9）・各スライドの図形は `Picture` 1 つ（位置 (0,0)・大きさは全面・画像は 1920×1080 の PNG）・ノートの文・代替テキスト・`dc:title`・作成者が空であることを確かめた（ハイブリッドでは、図形の内訳までは確かめていない）。**Keynote**：一時のファイル（`/tmp` の下）を、`open -a` で開いて 15〜20 秒待ってから AppleScript で書き出す（`open` の AppleEvent が、購読の確認の待ちで時間切れになるため）。18 枚・ノート・PDF 書き出し（18 ページ）が通ることを確かめ、`close saving no` で閉じ（保存しない）、作業後に Keynote を終了する。**縦の補正（`fs × 0.09` 下げる）は、Keynote で、18 枚のデッキの 348 行の文字の位置を測って決めた**（補正前は、文字が約 0.094em 高く、補正後の中央値は 0px）：**PowerPoint で同じとは限らない**。**未確認：PowerPoint 実機・Google スライド・Windows の書体の置き換え**（上は、構造の検証と Keynote での読み込みで、PowerPoint で開けることの証明ではない。書体が入っていない環境では、位置や折り返しがずれ、等幅のコードが比例書体になる） |
| **PDF で保存（F76）の外部の確認**（手作業：自動テストに入れない） | 枠が受け取った HTML を、`setContent` して `page.pdf()` で作った PDF（**実際の印刷の画面ではない**）を、`pdftotext -raw`（文字を取り出せる）・`pdftoppm`（ページを PNG にして、アプリの見た目と比べる）で調べた：18 ページ・`MediaBox [0 0 1440 810]`（1920×1080px）・`printBackground:false` でも背景が出る。**人の確認待ち（自動化できない）**：実際の印刷の画面が開くこと（非ヘッドレス Chrome）・画面の外の枠から印刷した内容が空白でないこと・`<title>` が既定のファイル名になること・余白なし／ヘッダー・フッターなし／「背景のグラフィック」なしでも背景が出ること・`afterprint` で札が消えること・`afterprint` が来ない環境で「閉じる」を押したときの挙動・開いている印刷の画面があるときの枠の寿命（上限 10 分）・Chrome が `print()` の間に親のタイマーを止めるか・印刷時の `prefers-color-scheme`（ライト固定は `beforeprint` の属性変更で行う：実機で未確認）・Safari・Firefox |

自動テストを足すときは、`app/test/server/<領域>.test.ts`（`anchor`・`diff` のような、共有の純粋な関数は `app/test/shared/`、画面は `app/test/web/`）に、Vitest と `node:assert/strict` で書く。**足したテストは、実装を壊して（たとえば、検査を外して）、落ちることを、一度確かめる**。

### e2e（実際の Chrome）

`pnpm run test:e2e`（ルートで。Playwright。`app/e2e/*.spec.ts`。件数は、手書きせず、`pnpm run test:e2e` の出力で確かめる：`shell`・`loop`・`select`・`region`・`panel`・`ask`・`versions`・`formats`・`security`・`links`・`same-line`・`theme`・`zoom`・`events`・`turn`・`htmlapp-bridge`・`notify`・`htmlapp-writeback`・`focus`・`compare`・`frame-meta`・`notify-topics`・`htmlpage`・`page-bridge`・`html-page-compare`・`html-page-standalone`・`flow`・`flow-comments`・`flow-compare`・`flow-export` ほか）。**実際の Chrome**（headless）で、画面を、本物のマウス・キーで操作する。ブラウザは、ダウンロードしない。

- 環境変数：**`RIKAI_CHROME`**（Chrome の実行ファイルの、**パス**。**e2e の実行に必要**：e2e は、実際の Chrome を使う。**なければ、一般的な場所**〔macOS の `/Applications/Google Chrome.app`・Linux は `PATH` 上の `google-chrome`・`google-chrome-stable`・`chromium`・`chromium-browser`〕**から探し、どれもなければ、skip**。ブラウザは、ダウンロードしない。**リポジトリに、個人のパス〔自分のホームの下の、特定の Chrome など〕を書かない**：自分の Chrome は、環境変数で渡す）・`RIKAI_CLI`（試す `rikai.js`。既定は、`skills/rikai/rikai.js`。画面は、その隣の `public/` から配られる。**先に `pnpm run build`**）。
- 環境変数：**`RIKAI_IDLE_MS`**（サーバーが終わるまでの待ち〔ミリ秒〕。既定 10 分。**試験のためだけに、短くする**：`cli.test.ts` が、実プロセスで寿命を試すときに使う）。
- 1 つのテストにつき、使い捨てのプロジェクトを `os.tmpdir()`（`mkdtemp`）に作り、サーバー（使い捨てのルートから決まるポート〔F64〕。使われていれば次の候補）を起こす。終わりに stop して消す（利用者の `.rikai/` には触れない）。**4 つの worker で、ファイル単位に並列**に流す（`playwright.config.ts` の `workers: 4`。1 つのファイルの中は順に。テストどうしは、状態を共有しない）。順に流したいときは `--workers=1`。各テストは、127.0.0.1 以外への通信が 0 件であることも確かめる。
- 画面を変えたら流す（`workers: 4` で、**約 8 分**〔全体の 1 回。機能が増えるたびに変わる：件数・所要は、手書きせず、`pnpm run test:e2e` の出力と、[verification.md](verification.md) の最新の記録で確かめる〕）。`--workers=1` では、さらにかかる。自動テスト（jsdom）で試せない、選択・範囲・出方を守る。**足したテストは、実装を壊して、落ちることを、確かめる**。
- **見本・検証データの作り方の注意**（F55。[ADR-0059](decisions/0059-focus-links.md)）：図・画像の範囲コメントを、API で直接作る（`threads.json` に書く）ときは、**ノードの比率を実際の DOM から取り**（丸い数にしない）、**`blockId`・`blockHash`・`blockTag`・`blockText` も、対象のブロックの `data-bid`・`data-bhash` などから取る**（1 つずれた番号にすると、枠が見出しなど別の箱に描かれる。「画像の選択がおかしい」「図の範囲がズレる」と見えた例は、どちらもこの見本のデータの問題だった）。範囲の基準は、描かれた図の `svg`。
- **e2e の補助**（`app/e2e/`。同じ道具を spec ごとに作り直さない。**`*-ui.ts`・`*-samples.ts`・`fixtures.ts`・`env.ts`・`color.ts`・`relay.ts`・`export-helpers.ts` など、spec でないファイルは、各ファイルの先頭のコメントが入口**。下は、よく使うものの例）：`fixtures.ts`（サーバー・ブラウザ）・`ui.ts`（`ui(page)`：`lightbox`・`lbStage`・`dock`・`dockComposer` などの場所、`stableBox`・`appFramesReady`・`clickUntilPicked`・`expectOverlap`・`blockRef`・`postComment` ほか）・`page-ui.ts`（HTML のページ：開く・枠を取る・座標・ドラッグ・ホイール・強調の数）・`slide-ui.ts`（スライド：`openDeck`・`count`・`nextBtn`・`stage`・`goTo`・`settleBoxes`・`flushRender`・`pngDiff`・撮影の `shot`）・`deck-sample.ts`（`deckDoc`・`deckMaker`：スライドの資料の組み立て）・`slide-fixtures.ts`（スライドの見本）・`png.ts`（`readPng(buf).at(x, y)` で RGBA）・`svg-fit.spec.ts` の `measureFit`。
- **撮影と手作業の確認**（目で確かめる用。合否には使わない）：撮影は、環境変数 **`RIKAI_SHOTS=<dir>`** を付けたときだけ、`<dir>` に書く（`slide-ui.ts` の `shot`・`page-ui.ts`。未設定なら何も書かない：`/tmp` に跡を残さない）。**個人の資料に頼る試験は、`app/scripts/manual/`**（`pptx-shots.spec.ts`・`real-deck.spec.ts`・`playwright.config.ts`）に置く：通常の `playwright test` に入らない、開発者の手作業の確認（実物の資料〔`RICH_DECK=<.html のパス>`：作者の手元のもの。リポジトリには入れない〕・目で見る撮影）。`app/` で `RICH_DECK=<資料> RIKAI_SHOTS=<dir> ./node_modules/.bin/playwright test --config scripts/manual/playwright.config.ts`。環境変数がなければ、その試験は skip になる。
- **既知の不安定な e2e**（**単独では通る・並列の負荷のときだけ落ちる**。行番号は書かない：ファイル名で探す）：**原因を直したもの**：`loop.spec` の取り直し（製品の取り直しの順序の不具合：直した）・`hide-boxes.spec`（枠の画像の名前が後から付く競争）・`closed-view.spec`（レイアウトが落ち着く前に測っていた）・`focus.spec`（待ちを観測に変えた：原因の特定はしていない）・`events.spec` の 7 タブ・復旧・ワーカーを持つタブを閉じる試験（固定の待ちを、中継が見た要求の順の観測〔`readyRefetched`〕に変えた）・`htmlapp-writeback.spec` の座標の押下（枠が選択モードの知らせを受ける前に押していた：`clickAtUntilPicked` に直した）・HTML のページの e2e の補助（`app/e2e/page-ui.ts` に集め、固定の待ちを観測に置き換えた。`html-page-compare` の、2 つ目の枠の文書ができる前に押す競争は、`openCompare` に観測を足して直した。`page-follow` の「Frame was detached」は、原因を特定していない）。詳細は [verification.md](verification.md) の該当の節。**まだ起きうるもの**（いずれも、負荷をかけても再現しなかった、または単独で通る）：`events.spec` の 1 件目（500ms が試す内容そのもの）と、極端な負荷でタブを開く段階の時間切れ・`compare.spec`・`htmlapp-writeback.spec`・`svg-fit.spec`（窓幅 1360・1100・760：列を超えない。右下の目印の右の余白が許容を超えた。単独の `--repeat-each` では通る。原因は未特定）・`reanchor.spec`（本文のドラッグ選択）・`save-html-host.spec`・`closed-view.spec`（選択直後の `#act-comment` が出ない）・`bars-and-frames.spec`。**`html-page-compare` の 3 版選択と安全・`save-html-host` は、168 回・80 回流して 1 回も失敗せず、原因は未特定（直していない）**。**e2e の待ちは、時間ではなく、枠・位置・状態の観測で行う**（`e2e/ui.ts` の `stableBox`・`appFramesReady`）。**`waitForTimeout` は、「起きないことの確認」（待っても何も起きないこと）にだけ残し、理由をコメントに書く**。長い待ちが重なる `events.spec` の `describe` は、タイムアウトを 120 秒にしている。**`write-discipline.test.ts` の許可表は、保証ではなく、レビューを促す補助**。**Vitest の `cli.test.ts` の「コマンドごとのヘルプ」・`cli-stdin`（2MB）は、負荷（load average 約 24）で 5 秒を超えることがある**（単独では通る。「コマンドごとのヘルプ」は、40 秒指定に直した）。全体を並列で流すと、重い 2 つの試験（`revealWithMap`・`export-standalone` の `MAX_BYTES`）が 5 秒のタイムアウトで落ちることがある（単独では通る）。**直す前に、変更とは無関係かを、変更前の複製で確かめる**。

### eval（SKILL.md の評価。開発側のみ）

`SKILL.md`（と `references/`）が、実際の AI に、正しい入力で `rikai apply` を打たせられているかを、固定のケースで採点する（`app/eval/`。**配布物には入らない**。[ADR-0070](decisions/0070-skill-eval.md)）。

```bash
pnpm --dir app eval:dry          # AI を呼ばない：`app/eval/cases/` の全ケースのよい出力が満点・悪い出力が狙った軸で落ちることを確かめる
pnpm --dir app eval              # アダプタ経由で、実際の AI を呼ぶ（既定は claude -p）。--runs（既定 3）・--case・--model・--timeout・--out・--cmd（または RIKAI_EVAL_CMD）
pnpm --dir app eval -- --print-prompt <id>   # AI に渡すプロンプトを出す
```

- **実行は手動だけ**：費用がかかる（`eval` は `claude -p` を、`app/eval/cases/` のケース数 × 回数（既定 3）だけ呼ぶ）。CI・自動テストに載せない。**流す前に、利用者の許可を取る**。結果は `app/eval/out/`（git 対象外）。
- **採点**：`apply` の入力を、**本物の `cmdApply`**（`/tmp/rikai-eval-*` の使い捨てのプロジェクト）に流し、通らなければ総合点 0。15 軸：`valid`・`replied`・`revision`・`ask`・`page`・`round`・`safe`・`quotes`・`htmlApp`・`visual`・`brief`・`htmlPage`・`slides`・`flow`・`board`（`brief` は、コードブロックを除いた文章が、返信 300 字・資料 400 字以内。`htmlPage` は、HTML のページを作る・直すケースで、`apply` の `html` の規則〔骨組み・外への読み込みなし・`100vh` なしなど〕を見る：`app/eval/html-page.ts`。**規則は、実行される面にだけ当てる**：`<script>`（`src` なし）の中身・開始タグの `on*=` 属性値・`javascript:` の URL。`100vh`・`height:100%` は `<style>`・`style=` の中だけ。`prefers-color-scheme` は、`<style>`・`style=` に加えて、`<script>` の中（`matchMedia`）にも当てる。**本文・`<code>` に、説明として書いた `fetch` などの語では、落とさない**。`<form>`・パスワード欄は、文書全体を見る。規則の表は `html-page.ts` の `SANDBOX_RULES` の 1 つで、`html-app` 用の `APP_RULES`〔`score.ts`〕は、それから作る。`new --html` の標準入力は、`apply` の JSON ではないので、採点できない。**`slides` は、スライドのケースだけ**〔`app/eval/slides.ts`：純粋関数。規約〔`section.slide` が 2 枚以上・`data-title`・一意の `data-slide-id`〕・px で書く・**`data-step`・`data-anim` を使っていない**〔動きの削除〔2026-12-12〕で足した：スライドは静止した 1 枚の絵〕・版を直しても `id` を保つ・確認問題〔`threads[].anchor.slide.id` ＋ `ask`〕・文章中心の資料にスライドを作らない。上限は、本物の定数〔`shared/slides.ts`〕を使う〕）。**ケースを足す・採点を変えるときは、`eval:dry` で、よい出力が満点・悪い出力が狙った軸で落ちることを確かめ、採点の基準を別に書き写さず、本物の検査を使う**。`SKILL.md`・`references/` の `apply` の例は、`app/test/eval/skill-examples.test.ts` が、本物の `cmdApply` に流す（AI を呼ばない。`pnpm test` で動く）。
- **SKILL.md の変更と、実 AI の eval の結果**（2026-12-03。0.2.3）：実 AI の eval（`claude -p`）で落ちた 5 ケースの応答を読み、`SKILL.md` を 2 つ直した：**質問・確認のコメントには、返信だけで答え、資料は直さない**（直すのは、利用者が直すことを頼んだときと、資料の誤り・不足を AI 自身が見つけたときだけ。「資料に書いていないことを聞かれた」だけでは、直す理由にならない）・**資料を直すときは、コメントが付いた文（`anchor.quote`）を、そのまま残す**（説明は、前後に足す）。`frame-range` の採点は、`docMust` を、固定の色（`37, 99, 235`）から、**「青系」**（赤が小さく青が大きい rgb、または青の強い `#rrggbb`）に直した：依頼が「青系に変えたい」なので、AI の `rgb(40, 90, 200)` などを落とさない。製品の意図（質問は返信だけ・誤りの指摘は返信と新しい版）は変えていない（[ADR-0070](decisions/0070-skill-eval.md)）。**結果**（各ケース 3 回のうちの満点の数。実 AI の eval は、直す前が 36 回〔12 ケース × 3〕・直した後が 15 回〔5 ケース × 3〕で、**直した後は 1 回だけ流した**）：

| ケース | 前 | 後 |
|---|---|---|
| `explain` | 0/3 | 3/3 |
| `html-keep-md` | 0/3 | 3/3 |
| `frame-range` | 0/3 | 3/3 |
| `multi-threads` | 2/3 | 3/3 |
| `check` | 2/3 | 2/3 |

**`check`**（2026-12-03 の決定：クイズに `free_text` を足すのを**許さない**。0.2.4）：直す前は、クイズの返信に `single_choice` を付けたうえで、別のスレッドに `free_text` の質問を足した 1 回で落ちていた。`SKILL.md` の ask の節に、「クイズ・理解の確認の依頼では、選択式だけを使い、`free_text` を別のスレッドにも足さない」を 1 行足し、`check.ts` に悪い例（選択式のほかに、別のスレッドへ `free_text` を足す：`breaks: 'ask'`）を足した。採点器（`score.ts` の `askAxis`）は、返信と `threads` のすべての `ask` の型を見て、選択式以外を減点するので、直していない。実 AI の eval（1 回）：**`check` 2/3 → 3/3**・`html-create`・`html-revise`・`html-keep-md`・`show-me` は 3/3 を保った（悪化なし）。`references/html-page.md` も直した：幅 375 の図は、横スクロールの枠で包む（SVG に `min-width`）・`color-scheme` を自分で書かない（書くと、`data-theme="dark"` が効かない：実際の Chrome で、背景が白のままになることを確かめた）・自分で変数を定義した資料は、橋の土台の対象にならない・`li::marker` を使う（`counter()` の `::before` を使わない）・長さは画面の数を目安にする・`marker-end` は 1 つの `<path>` に 1 本。**未確認**：結果は 1 回分で、ばらつきの幅は見ていない（3 回以上の安定は未確認）・`claude -p` 以外のアダプタは流していない。
- **フローの指示と eval**（2026-12-15。0.4.0。F77）：`skills/rikai/references/flow.md`（いつフローにするか・JSON の形・**`id` の規則**・カード 7〜25 枚・座標を書かない・`decision` の線に `label`・子ページ・`poll` の `anchor.flow`・直し方）・`SKILL.md`（最小）・`references/poll-output.md`（「フローのコメント」の節：実際の出力を流し直して照合する）。**`new --flow`**（標準入力が Flow JSON：`rikai new <topic> --flow < flow.json`。`--html` と同時は 400。子ページ付きは、`new` のあと `apply` の `pages[]`・`revisions[].flow` で作る）と、`apply` の `revisions[].flow`・`pages[].flow`・`threads[].anchor.flow`・出力の `flow[]` を、サンプルの JSON で実際に流して確かめる（`test/eval/skill-examples.test.ts`）。eval：**軸 `flow`**（`app/eval/flow.ts`：純粋関数。14 軸目）とケース 4 つ（`flow-create`・`flow-revise`・`flow-subpage`・`flow-keep-md`。全体で 20 ケース。`pnpm run eval:dry` で、悪い見本〔計 44 件〕が、狙った軸で落ちる）。**実際の AI の結果は、`flow-create`・`flow-revise` を各 1 回だけ**（全軸 100%。合格とは言えない。`flow-revise` の 1 回目は、ケースが `flow.md` の例と同じで、AI が例を写せたため、採らなかった）。`flow-subpage`・`flow-keep-md` は、実際の AI では流していない。
- **ボードの指示と eval**（2026-12-17。F78〜F80）：`skills/rikai/references/board.md`（いつボードにするか・JSON の形・`id` の規則・**画像の用意の手段**〔この環境で試して `apply` を通ったものだけ。SVG は受けない〕・画像は新しい名前で出す・フレームは 4〜30 枚が目安・ラベルの応え方・`poll` の `anchor.board`）・`SKILL.md`（最小）・`references/poll-output.md`（「ボードのコメント」の節：`board-submit.test.ts` の `poll` の実出力）。**`new --board`**（標準入力が Board JSON：`rikai new <topic> --board < board.json`。`--html`・`--flow` と同時は 400。画像は、まだなくてよい。画像を置いたあと、`apply` の `pages[]`・`revisions[].board` で版にする）。eval：**軸 `board`**（`eval/board.ts`・`board-assets.ts`・`score.ts`）・**ケース 5 件**（`board-create`・`board-revise`・`board-marks`・`board-label`・`board-keep-md`。AI は 1 回の応答でファイルを書けないので、fixture が、書いた画像名のうちまだないものを、小さな作り物の画像として置く）・悪い見本（座標・SVG・外部 URL・`..`・`id` の振り直し・同じ名前のまま「変えた」ことにする・差分だけを渡す、など）。`eval:dry` は 25 ケース OK。**実際の AI は、`board-create`・`board-revise` を各 1 回だけ流した**（結果は検証記録）。
- **スライドの指示と eval**（2026-12-12。0.3.0。F73）：`skills/rikai/references/slides.md`（規約・1920×1080 の px・「動き・段階表示は使わない（静止した 1 枚の絵。書いても、無視される）」・解説・確認問題・`poll` の読み方とラベルの応え方・版の直し方）と `slides-examples.md`（SL6 で 7 枚・SL6b で 8 枚の例）を足し、eval に **`slides` 軸**と **4 ケース**（`slides-create`・`slides-revise`・`slides-quiz`・`slides-keep-md`。組み立ては `cases/slides-deck.ts`）を足した（eval は **16 ケース・13 軸**・悪い見本は、SL6 の時点で**合計 38 個**：その後、動きの削除と SL6b で増減したので、いまの数は未確認。**動きの削除のとき、`slides` 軸に、「`data-step`・`data-anim` を使っていない」の規則を足した**：書けば減点）。`eval:dry` は 16 ケースとも満点で、悪い見本は、狙った軸で落ちる。**実 AI の eval**（各ケース 3 回のうちの満点の数。実 AI を流したのは、29 回。**動きの削除より前の記録**）：

| ケース | 前 | 後 |
|---|---|---|
| `slides-quiz` | 0/3 | 3/3 |
| `slides-create` | 2/3 | 1/3 |
| `slides-revise` | 3/3 | 3/3 |
| `slides-keep-md` | 3/3 | 3/3 |

  **`slides-quiz`** は、確認問題を返信の `ask` に付けたり（2 回）、`threads[]` と二重に付けたり（1 回）していたのを、「確認問題は `threads[]` で出し、返信の `ask` には付けない」（返信の `ask` には「？確認問題」の印が出ない：`isQuizThread` が `origin: 'ai'` を要求する）と書いて直した。**`slides-create` は 2/3 → 1/3 に下がった**：`slides` 軸は 100% だが、返信の `page` キーを使わず、本文の `[…](page:…)` で案内して、2 回 0.94 になった（前に落ちた 1 回は、Markdown の root に `revisions[].html` を渡して、`apply` が通らなかったもの）。**返信の `page` キーを使わせる 1 句を、`slides.md` に足したが、回数の上限に達したあとなので、測っていない**。既存の 5 ケース（`html-create`・`html-revise`・`html-keep-md`・`show-me`・`check`）は、`SKILL.md` を変えた状態で、各 1 回、すべて 100%（悪化なし）。**未確認**：実 AI のばらつき（各 3 回）・上の `page` キーの 1 句の効果・`claude -p` 以外のアダプタ。
- **SL6b：スライドの指示の直しと、`slides` 軸の検査の追加**（2026-12-12。複雑なデッキを作らせて見つかった点：`slides.md`・`slides-examples.md`・`html-page-examples.md`・`eval/slides.ts` だけを変えた。コードは触っていない）：**`zoom` の行を削除した**（`zoom: calc(100vw / 1920px)` は、書き出しの `scale` と二重に縮む：実際の Chrome で、書き出したページを幅 1280 で開くと、スライドの幅が `zoom` ありは 801px・なしは 1201px。`slides.md`・例・eval のケースの組み立てから消し、代わりに「縮める書き方〔`zoom`・`@media`・`vw`〕を書かない」を書いた。eval は、`zoom: calc(100vw…)` を px の検査で落とす）。**文字数・文字の大きさ・図の高さ・見出し・解説・確認問題の置き場の規約を足した**（見える文字は 200 字を目安に 300 字まで・本文 44px・表 40px・図の文字 28px 以上・`height:100%` 禁止・見出しは 1 行・`aside.notes` のある `.slide` は `min-height: 1080px`・解説は `margin-top: auto`・問いのスライドがなければ同じ `apply` の `revisions[].html` で足してから指す）。**eval に、28px 未満の文字を落とす検査を足した**（CSS の `font-size`・`font:` の短縮形・SVG の `font-size` 属性。`aside.notes` は除く。本文 44px・表 40px は、文脈で決まるので検査しない）。壊して確認：文字サイズの検査を外すと、新しい悪い見本 4 件が落ち、解説の除外を外すと、「小さい解説は落ちない」のテストが落ちる。**`slides-create`（各 3 回）**：最初（SL6 の前）満点 **2/3** → SL6 の後 **1/3** → SL6b の指示（次の 2 句を足す前）**1/3**（満点 1・`apply` が通らない 1〔Markdown の `root` に確認問題を付けた：`threads[].page` が `root`〕・0.64 が 1〔確認だけして、作らずに返信だけで終えた〕）→ **2 句**（「頼まれたら、確認せずに、その返信で作る」「`threads[].page` は、スライドのあるページ・確認問題は頼まれたときだけ」）**を足した後 2/3**（親が、足した後の指示で、もう一度 3 回流した：結果は `app/eval/out/eval-2026-12-11T23-03-11-304Z.json`〔`.gitignore` 済みの出力で、コミットされない〕。満点の回は 3 回中 2 回で、残る 1 回は、Markdown のページに `revisions[].html` を渡して `apply` が通らなかったもの）。**この 2 句が効いたとは言えない**：各 3 回で、2/3・1/3・1/3・2/3 は、ばらつきの範囲に収まる（失敗の形も、回ごとに違う）。**未確認**：実 AI のばらつきの幅（各 3 回だけ）・`zoom` を外した例の確認は Chrome 158 だけ（Safari・Firefox は未確認）。
- **限界**：`safe` は出力の文字を見る近似・画像つきのコメントと `Read` は対象外・`--tools ""` と標準入力のプロンプトが意図どおり働くかは、実際に流して確かめる（未確認）。

## 変更の進め方

1. 守る振る舞い（SPEC の該当 ID）を確かめる方法があるか見る。なければ、先に決める（上の表）。
2. 変更して、上の方法で確かめる。
3. SKILL.md に影響するか確かめる（`apply` の入力・`ask` の型・コマンド・待ち方）。影響すれば、同じ変更で直し、**直した例の入力を、実際に `apply` に流す**。
4. SPEC（要件。状態は [status.md](status.md)〔SPEC §6〕）・構成説明・検証記録・README に影響するなら、同じ変更で更新する（[AGENTS.md](../AGENTS.md#文書とツールの保守)）。

### コマンドを足す

1. `app/src/cli/main.ts` の `main()` の `switch` に `case` を足す。引数の解釈は `app/src/cli/args.ts` の `parseArgs`（値を取るオプションは、そのまま〔`--名前 値`〕。値を取らないものだけ、`BOOLEAN_FLAGS`〔`no-open`・`view`・`help`・`version`〕に足す。`--force` は、誰も読んでいないので、なくした）。中身が検査や書き込みなら、`app/src/server/` に置く。
2. `app/src/cli/help.ts` の定数（`COMMANDS` ほか）に、コマンドの説明・オプション・例を足す（全体のヘルプと各コマンドのヘルプは、同じデータから描かれる。`cli.test.ts` が、`main.ts` の `case`・読む `flags` との一致を検査する）。
3. 規則・検査は、コマンドの関数に置く（`main()` に書かない）。失敗は `HttpError` を投げる（`main()` が `{ok:false,errors}` と終了コード 1 にする）。
4. `SKILL.md` の手順・`README.md` のコマンド表・`docs/development.md` の表を直す。

### ask の型を足す

1. `app/src/server/ask.ts`：`ASK_TYPES`・`normAsk`（AI の入力の検査）・`normAnswer`（人間の回答の検査）。型は `app/src/shared/types.ts`（`Ask`・`AskAnswer`）。
2. `app/src/web/panel/AskView.tsx`・`panel/logic.ts`：`askDraftValid`・ask の入力の描画・下書き。
3. `SKILL.md` の `ask` の表と、SPEC F10（[threads.md](features/threads.md#f10-ai-が質問を付けられ人間が答えられる)）を直す。
4. **選択肢の型（`single_choice`・`multi_choice`）の任意項目**（`recommended`・`why`・`reversible`・選択肢の `pros`・`cons`。F10 の拡張）：`normAsk` の境界で 1 度だけ検査する。型違い・空・上限超え・**選択肢の型以外に付けたもの**（黙って捨てない）は `ok:false`。既存の質問（任意項目なし）は、保存される形を変えない。画面は `AskView`（`details` は `label` の外）。

## データの形を変えるとき

`meta.json` の `schema`（`app/src/server/store.ts` の `SCHEMA` は、コードが読める最大の版で、4。**保存される版は、いまは 1（HTML のページのあるトピックだけ 2・フローのページのあるトピックだけ 3・ボードのページのあるトピックだけ 4）**：`schemaFor` が、内容が必要とする版〔ボードのページがあれば 4・フローのページがあれば 3・HTML のページがあれば 2・なければ 1〕と、いまの版の大きい方を決め、下げない）が、データの形の版（SPEC N7）。版は `meta.json` にだけ書く。`threads.json`・`rounds/`・`pages/` の形の変更も、この版を上げて表す。**既存の `.rikai/` を、壊さない**。

- 形を**足すだけ**（古い形に、新しい項目がなくても読める）なら、版は上げない。読む側が、項目がなくても動くようにする。
- 形を**変える・消す**（古い形のままでは読めない）ときは、次の順で行う。
  1. `SCHEMA` を 1 つ上げる。
  2. 古い形を、新しい形へ読み替える移行を足す。`meta.json` の変更は `Store.loadMeta`、`threads.json` の変更は `Store.loadThreads`（**それぞれ、読む場所**。`loadMeta` を通らずに `loadThreads` を呼ぶ経路がある：`topicState`・`peek`・`status`）で、版（`meta.json` から読む）を見て、1 つずつ上げる関数にする。**`meta.json` だけを読み替えて、`schema` を新しい版で保存すると、`threads.json` が古い形のまま、新しい版と書かれてしまう**。`mutate` が保存するのは、`meta.json` と `threads.json` だけなので、この 2 つは、同じ `mutate` の中で、まとめて読み替えて保存する。**`rounds/` の各ファイルは、`mutate` では保存されない**（`submit` が作り、`cmdApply` が `handled` にするときだけ書き換える）。`rounds/` の形を変えるときは、`meta.json` の版ではなく、**ファイル自身の形**（項目の有無）で判断して読み替えるか、`mutate` が、全部の round を書き換えるように広げる。移行は、読んだ値を直すだけにして、保存は、次の `mutate` に任せる（読むだけの操作が、ファイルを書き換えない）。
  3. 古い形のデータを入れた自動テストを足す（`app/test/server/store.test.ts` の「版のない古い形」を参考に）。
  4. SPEC N7・構成説明・この節を更新する。
- 新しい rikai で作られたトピックを、古い rikai が開くと、409 で断る（何も書き換えない）。古い rikai を使い続ける人は、`rikai` を更新する。

## 同梱ライブラリの更新

画面の依存（marked・DOMPurify・mermaid・react ほか）は、`app/package.json` の `devDependencies` にあり、ビルドで `skills/rikai/public/assets/` に同梱される（オフラインで動かすため）。サーバー側の marked（`html-app` の取り出し）も、同じ npm の版を、`rikai.js` にバンドルしている。**脆弱性の修正は、自動では入らない**：ときどき確かめる。

```bash
pnpm audit                 # 修正のある版を探す（ルートで）
pnpm --dir app update      # 依存を更新（pnpm-lock.yaml が変わる）
pnpm run build             # skills/rikai/ の配布物を作り直す（ライセンス表も、自動で更新される）
pnpm test && pnpm run test:e2e
```

更新したら、配布物（`skills/rikai/`）と `pnpm-lock.yaml` を、一緒にコミットする。画面で、Mermaid の図・表・無害化（[検証の入口](#検証の入口)）を確かめる。marked の描画 API（`renderer.code({text, lang})`）が変わると、`app/src/web/doc/render/markdown.ts` の `renderer` を直す必要がある。DOMPurify の設定（`PURIFY`）の挙動も、版で変わりうる。
**KaTeX（0.18）の扱い**（F57。0.1.8）：KaTeX は `app/package.json` の `devDependencies`（`katex`）にあり、mermaid が `^0.18` を要求するので、**同じ版（0.18.x）にそろえる**（0.19 にすると chunk が重複する）。フォント（woff2 20 個）は `skills/rikai/public/assets/KaTeX_*.woff2` に、**埋め込まずに同梱**し（`vite.config.ts`。ハッシュなしのファイル名）、`katex.min.css` の woff・ttf は除く。更新したら、`THIRD-PARTY-LICENSES.txt`（KaTeX は MIT・フォントは SIL OFL 1.1）が更新されることと、数式のない資料で katex の chunk・CSS・フォントを読まないこと（`e2e/math.spec.ts`）を確かめる。**見本・検証データを作るときの注意**（F59）：`viewBox` のない SVG の見本は、`width`・`height` が px の数でないと、補完されない。


## mikan の Issue 進行

**初期化済み**（2026-11-21。`mikan init -k RIK -n rikai`）。Issue の ID は `RIK-<番号>` で、mikan が採番する。進め方は、voice-control の運用に倣う。

- `.mikan/` 全体は Git 管理外（`.git/info/exclude`）のローカル作業状態であり、別の clone へ Issue やボード設定は引き継がれない。配下を直接参照・編集せず、文書のリンク対象にも含めない。Issue の読取り、Status 更新、Report 追加は mikan MCP だけで行う（初期化だけが CLI の `mikan init`）。
- 使える機能は、`search_tools` で発見し、`get_tool_details` で schema と分類を確認する。読取り専用と分類されたものだけを `call_read_tool`、更新または未分類を `call_write_tool` から呼ぶ。**`get_issue` は未分類で、`call_read_tool` に拒否される**（読むだけと確かめてから、`call_write_tool` を使う。2026-11-21 に確認）。
- **Issue の ID の接頭辞（`RIK`）を、作るたびに確かめる**。2026-11-21 に、RIK-001 を `completed` へ移した直後に、プロジェクトのキーが `MIK`（既定）に戻り、次の Issue が `MIK-001` で作られた（原因は未特定。再現の手順も未確認）。`mikan init -k RIK -n rikai` を、もう一度実行すると、キーが戻る（既存の Issue は消えない。作業用のコピーで確認した）。誤った ID の Issue は、`archived` に移して、作り直した。
- 実装 Issue は **`backlog → ready → active → completed`** の順で進める。各遷移の直前に、現在の Status を再読取りし、期待する前状態に一致することを確認する。

| Status | 扱い |
|---|---|
| `backlog` | 候補。Issue があるだけでは着手許可にならない |
| `ready` | 対象範囲、前提・依存、SPEC の条件と今回の操作権限を確認済み |
| `active` | 実装直前に移す。同時に active の実装 Issue は最大 1 件 |
| `blocked` | 未承認、前提不足、検査失敗、未解決レビュー、merge・同期・受け入れの阻害などを理由付きで記録する |
| `completed` | 必要な検証・レビュー・受け入れ、PR の normal merge、workspace 同期、Report が揃った後にだけ移す |

- 通常の流れ：実装 → 対象と失敗ケースの検証（[検証の入口](#検証の入口)）→ 独立レビュー → 指摘修正 → PR → `main` へ normal merge → **GitButler 同期（`but pull`。毎回）** → Report → Status を再読取りして `completed`。
- 検査失敗・未解決レビュー・未マージ・同期の未完了・受け入れの不足は、`active` または理由付き `blocked` に残し、完成を宣言して次の実装 Issue を開始しない。**人間の確認（実際の Claude Code での通し・実際のマウス操作など。[検証記録](verification.md#人間の確認待ち)）は、別の判断として残る**。Issue の完了は、製品全体の受け入れではない。
- Report に、対象と SPEC 節、実行した確認と結果、独立レビューと指摘対応、PR・merge commit、同期結果、受け入れの範囲、未実施事項を記録する。詳細な実機の証拠は [検証記録](verification.md) へリンクする。
- **Issue・Report・Status にも、利用者の資料・コメントの中身・個人の情報を書かない**（[AGENTS.md](../AGENTS.md#安全とプライバシーこの製品の不変条件)）。

## Git・GitHub・GitButler

リポジトリは GitHub の公開リポジトリ（`takemo101/rikai`）。基本のブランチは **`main`**。**GitButler で進める**：`main` を target（`origin/main`）にする。**作業ツリー（HEAD）は、適用中のブランチの数で変わる**（GitButler 0.23 以降。`but setup` は不要）：0 個なら `main`・1 個ならそのブランチ・**2 個以上を並行して適用したときだけ**、GitButler が管理する `gitbutler/workspace`。この `gitbutler/workspace` は、**手で動かさない**。

`but status` が、このリポジトリで、`but setup` なしに動くことを確認した（2026-11-21。`but` 0.23.2。`main`・`origin/main` が共通の base として出る）。

- **Git の書込みは `but`**。raw Git の `add`・`commit`・`checkout`・`merge`・`rebase`・`push` で書き込まない（読取りは可）。変更は、専用の branch に `but commit -b <branch> -m <message> <ids…>`。`main` へ直接 commit しない。新しい branch は `but branch new <名前>`。
- 変更の確認：`but diff`（未コミットの差分と ID）、`but status`（branch・commit の概観）。ID は、直前の出力からそのまま写す。
- 同期：`but pull`（target の更新を、適用中のブランチに取り込む）。先に確認したいときは `but pull --check`。
- **PR を merge したら、毎回、すぐに同期する**：`but pull` → `but status`（base が merge 後の `main`、統合された branch が消えている。HEAD は `main`、または適用中のブランチ）。同期が済むまで、次の作業・PR を始めない。
- PR：`but pr new <branch> -F <message-file>`（push を含む）。PR を依頼されたときだけ作る。PR の target・head・差分を確かめてから、`main` へ normal merge する。admin・force・保護の迂回・`but land` による PR 回避をしない。
- PR の説明に、変更の内容・確認した範囲・確認していない範囲を書く（[検証手順と記録](verification.md) と整合）。
- push・公開・リリース・認証は、利用者の依頼があるときだけ。**秘密・個人の情報（トークン・API キー・個人のパス・利用者の資料・コメント・サーバーの合言葉）をコミットしない**（コミットの前に確かめる）。`.rikai/` は、`.rikai/.gitignore` で除かれる。
- コミットの作者は、リポジトリの設定（`user.name`・`user.email`）のまま。
- **積んだ PR（スタック）、衝突の解決（`but resolve`）、`but unapply`** は、voice-control の運用で確認された手順があるが、**rikai では、まだ試していない**。必要になったら、`but --help` と voice-control の [開発手順](https://github.com/takemo101/voice-control/blob/main/docs/development.md) を読んで、試してから、この節に書く。

コミットの粒度：利用者に見える一つの変更（実装・文書）を、まとめて 1 commit。無関係な変更を混ぜない。メッセージは、何を・なぜ変えたかを、1 行目に短く（`feat:`・`fix:`・`docs:`・`chore:`）。

## リリース

タグ・GitHub Release・配布物は、まだ決めていない（SPEC §7 の「配布」）。いまの配布は、リポジトリの clone と `install.sh`、各エージェントのプラグイン（README）。リリースを行うときは、利用者の依頼があるときだけ。

### 版（プラグインの更新）

**利用者に見える変更（特に `skills/rikai/` の中身）を `main` に入れるときは、`package.json` と `plugin.json` の `version` を、同じ値に上げる**（`app/test/server/plugin.test.ts` が、食い違いを検出する）。理由：omp・codex・agy は、この版で、入れた複製を管理する。**版を上げないと、更新しても、古い複製のまま**（レビューで、omp と codex で確認）。Claude Code は、`.claude-plugin/` に版がないので、git のコミットで更新される（`.claude-plugin/` に版を足さない：足すと、Claude Code も、上げるまで更新しなくなる）。
