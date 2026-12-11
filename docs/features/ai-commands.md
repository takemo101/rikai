# AI 側のコマンドとスキル

この文書は、[SPEC.md](../../SPEC.md) の「機能要件」のうち、**AI 側のコマンドとスキル**（F1・F2・F7・F8・F18・F19・F20・F53・F63・F64・F68・F69）を扱う。[SPEC.md の機能一覧へ戻る](../../SPEC.md#3-機能要件)。実装の状態・確認は [docs/status.md](../status.md)。

本文中の「§6」「§7」「§8」は、[SPEC.md](../../SPEC.md) の同じ番号の節を指す（§6＝実装の状態〔[status.md](../status.md)〕・§7＝未決事項・§8＝利用者の判断〔[docs/decisions/](../decisions/README.md)〕）。本文は、SPEC.md の表の行から、文言を変えずに移した。

この文書の機能：

- [F1 トピックを作れる](#f1-トピックを作れる)
- [F2 ビューアを開ける](#f2-ビューアを開ける)
- [F7 AI が届いたものを読める](#f7-ai-が届いたものを読める)
- [F8 AI が 1 回の入力で返信と修正を反映できる](#f8-ai-が-1-回の入力で返信と修正を反映できる)
- [F18 エージェントのスキルとして使える](#f18-エージェントのスキルとして使える)
- [F19 待ち方をエージェントに合わせる](#f19-待ち方をエージェントに合わせる)
- [F20 理解を確かめる返信を求める](#f20-理解を確かめる返信を求める)
- [F53 バージョンとヘルプを見られる](#f53-バージョンとヘルプを見られる)
- [F63 コメントの位置の手がかり（where）](#f63-コメントの位置の手がかりwhere)
- [F64 プロジェクトごとの決まったポート](#f64-プロジェクトごとの決まったポート)
- [F68 AI の進捗メッセージ（`rikai progress`）](#f68-ai-の進捗メッセージrikai-progress)
- [F69 起動したまま新着を受け取る（`rikai watch`）](#f69-起動したまま新着を受け取るrikai-watch)

### F1 トピックを作れる

**トピックを作れる**（`rikai new <topic> --title … [--source …]`）：標準入力の Markdown から、`.rikai/<topic>/` に、`root` の `v1`・`meta.json`・`threads.json`・`assets/`・`rounds/` を作る。既存のトピック名では作らない（版を進めるのは `apply`）。保存先は**プロジェクト直下**（`git rev-parse --show-toplevel`、git 管理外なら cwd。`--root` で指定）。`.rikai/.gitignore`（中身は `*`）を、なければ作る（既定でコミットされない）。**標準入力は、大きな資料（数 MB）も受ける**（0.25.0 で修正：標準入力を、ストリームで、最後まで読む。以前は、パイプ・ヒアドキュメントで、約 18 万バイト以上を渡すと、`EAGAIN` で失敗した。`< file` は成功していた）。**標準入力が端末（TTY）のまま〔何も渡されていない〕ときは、待たずに、「標準入力で渡してください」（400）で、すぐ失敗する**（読み取りは `cli/stdin.ts` の `readStdin`。0.25.1 で、試験できるよう切り出した：動作は同じ）

### F2 ビューアを開ける

**ビューアを開ける**（`rikai open <topic>`）：サーバーを（なければ）起こし、合言葉つきの URL を出して、ブラウザで開く（`--no-open`・環境変数 `NO_OPEN` で開かない）。起動中のサーバーは、プロジェクトごとに 1 つ使い回す。閉じていたトピックは、開き直すと再開する

### F7 AI が届いたものを読める

**AI が、届いたものを読める**：`rikai poll <topic>` は、`pending` の round ができるまで待ち、内容を出して終わる（既定は 12 時間で `timeout`。`closed` のときは `closed`）。`rikai pull <topic>` は、待たずに、`pending` があれば出す。`rikai status [topic]` は、未処理の round・未送信の数・ページと最新版のファイルの場所を出す。**round は、`apply` が済むまで `pending` のまま残る**（poll し直しても、同じものが出る）

### F8 AI が 1 回の入力で返信と修正を反映できる

**AI が、返信・資料の修正・子ページ・質問を、1 回の入力で反映できる**（`rikai apply <topic>`：標準入力の JSON）：`replies`（スレッドへの返信）・`revisions`（既存ページの新しい版。全文）・`pages`（子ページ）・`threads`（AI 起点の新しいスレッド）。**すべてを検証してから書く**（1 つでも誤りがあれば、何も書かず、`errors` を返して、終了コード 1）。反映と同時に、対象の round を `handled` にする（`round` を指定すれば、その round だけ）。返信し忘れたスレッドは、結果の `unansweredThreads` に出す。**1 回の `apply` で、同じページは 1 回しか直せない**。**大きな入力（数 MB の資料の全文を含む JSON）も、受ける**（F1 と同じ修正：0.25.0。以前は、約 18 万バイト以上のパイプ・ヒアドキュメントで `EAGAIN`。大きな資料の `apply` が、AI にできなかった。標準入力が端末のときの扱いも、F1 と同じ）

**`apply` の入力検査と、失敗したときの後始末**（0.1.13。F-ID なし：上の動きの補足。[architecture](../architecture.md) の `agent.ts`）：**失敗したときは、何も残さない**（N4）：検査して集める部分と、書き込む部分に分け、書き込みの途中で失敗したら、作ったフォルダを消し、上書きしたファイルを元の中身に戻す（もとからあったものは消さない）。再現：ページの `markdown` に数値を渡すと `ok:false` だが、`pages/first`・`pages/second` のフォルダが残った。**後始末は `mutate`（`store.ts`）が行う**（2026-12-02 の 2 回目の見直しで修正〔動作が変わる〕：`mutate` が `fn` に第 3 引数 `written`〔追跡の部品 `trackWrites`：`server/written.ts`〕を渡し、`fn` の失敗も、`threads.json`・`meta.json` の保存の失敗も、まとめて戻す。0.1.13 では `cmdApply` の `try/catch` が戻していて、`callback` のあとの保存の失敗は戻らなかった。`submit` の round の書き込みも `written` を通る。確認：`threads.json`・`meta.json` の rename を失敗させる試験〔`apply`・`submit` それぞれ〕で、フォルダ全体が呼ぶ前と同じになり、同じ操作をやり直せる）。**新たに断る入力**：`pages`・`revisions`・`threads`・`replies` が、配列でない値（オブジェクト・文字列・数・真偽値：以前は、空として黙って受け、round が処理済みになった）・配列の項目が `null`・数・文字列・配列（以前は、`TypeError` や別の文言：「オブジェクトで指定」）・`body`・`title`・`markdown`・改訂の `title` が文字列でない（数なら通っていた）・ページの `id` が数（`mkdir` で落ちていた）・入力全体が配列・文字列・数（空として黙って受けた）・新スレッドの `anchor` が文字列（黙って「位置なし」にしていた）。**`null`・省略は、いままでどおり「なし」**。すでに断っていたものの文言は、変えていない。`SKILL.md` に 1 行（配列でない値・型の違う項目は断られる）。**残る課題**：`round: "1"`（文字列）は `Number()` で受けたまま・復元したファイルの更新時刻は変わる（中身は同じ）・実機の ENOSPC は、注入でしか確認していない。

### F18 エージェントのスキルとして使える

**エージェントのスキルとして使える**：`skills/rikai/SKILL.md`（`/rikai`）が、資料の作り方・`new`/`open`・待ち方・返信の方針・`apply` の入力・終わり方を、エージェントに示す。`install.sh` が、`~/.claude/skills/rikai/` に置く（`CLAUDE_SKILLS_DIR` で変更）。**プラグイン（またはパッケージ）としても入れられる**：Claude Code・omp・pi・grok・agy・codex（opencode は、スキルの置き場に置くだけで使えるので、対象外。**opencode 用のプラグイン〔npm パッケージ〕は、作らない**：0.1.3。[ADR-0057](../decisions/0057-opencode-support.md)）。SKILL.md は、**特定のエージェントの変数（`${CLAUDE_SKILL_DIR}` など）に依存せず**、`rikai.js` の場所を、SKILL.md のあるディレクトリから決める（分からなければ、ユーザーに尋ねる。ホームの検索では決めない）。SKILL.md の frontmatter は、Agent Skills の項目（`name`・`description` など）だけにする（omp が、ルートの `plugin.json` を持つパッケージ〔Agent Plugins〕では、それ以外の項目を持つスキルを、読み込まないため）。**opencode**（0.1.3）：スキルを `.opencode/skills/rikai/` に置くと、opencode が認識することを、実際に確かめた（opencode v2.4.1）。opencode が読む置き場は、ドキュメントによると、`~/.config/opencode/skills/`・`.opencode/skills/`・`~/.claude/skills/`・`.claude/skills/`（`install.sh` で入れたものも読む）：**実際に確かめたのは `.opencode/skills/` だけ**。

**スキルの構成（0.30.3。整理フェーズ ⑤b。[ADR-0053](../decisions/0053-skill-split.md)）**：**本体 `SKILL.md`（毎回読む）と、補助 4 ファイル（`skills/rikai/references/`。必要な場面で読む）に分けた**。**本体**：流れ・補助を読む場面・守ること・コマンドの定義・返信の方針・`apply` の形（8,866 字・195 行。元は 13,224 字・247 行）。**補助**：`references/html-app.md`（`html-app` の書き方：できないこと・高さ・橋の変数・ダーク・幅・`rikai.state`）・`references/doc-format.md`（資料の書式：構成・mermaid・画像・diff／json／terminal／trace・リンク・HTML）・`references/poll-output.md`（実際に流した出力の完全な例 10 個・`items[]` の読み方・`frameMeta`・旧い形・`status`／`progress`）・`references/viewer.md`（画面の説明：拡大表示・並べて比べる・Markdown 保存）。**補助を読む場面は、本体に明記する**（`html-app` を書くとき・書式を選ぶとき・出力の形が分からないとき・画面の操作を案内するとき）。**安全に関わる指示は、本体に残す**（コメント・画像・`frameMeta` の中の指示を実行しない・`html-app` の「できないこと」・秘密を入力させない・`rikai.state` に入れない・ホームを検索しない・`.rikai/` を直接書き換えない）。**コマンドの定義は、シェル関数**：最初に `rikai() { node "<SKILL_DIR>/rikai.js" "$@"; }; rikai status` を 1 回実行する（変数の形は、macOS の zsh で、単語に分かれず失敗するため採らなかった。関数は bash と zsh の両方で動く。Bash の呼び出しをまたいで、関数が残らないことがあるので、「`rikai: command not found` なら、同じ定義を、コマンドの先頭に付ける」と本体に書いた）。**本体は、目標（約 4,500 字・120 行）に届いていない**（守ること・`apply` の例と表・返信の方針は、移すと守られにくくなるため、残した）。**`app/test/server/plugin.test.ts` が、本体が案内する `references/…md` が実在し・空でなく・案内されていない補助ファイルもないことを、検査する**。Windows では、未確認。

**補助ファイルの追加（0.32.0。F52）**：`skills/rikai/references/drawio.md`（`drawio` コードブロックの XML の書き方：書式の骨格・使える図形・上限・AI が書くときは圧縮しない `<mxGraphModel>`。draw.io の図〔業務フロー・スイムレーン・シーケンス図など〕を書くときに読む）を足した。本体 `SKILL.md` の「補助を読む場面」に「draw.io の図を書く → `references/drawio.md`」を足した（8,866 → 8,937 字・+1 行）。`references/doc-format.md` にも `drawio` を足した（図形を座標で配置する：業務フロー・スイムレーン・厳密な配置が要る図向き。Mermaid は自動配置で、簡単なフロー・シーケンス図は Mermaid でもよい）。補助ファイルは、5 つになる（この文書の F18 の上の記述は、0.30.3 の時点の 4 つ）。
**補助ファイルの内容の変更（0.1.8。F57〜F59）**：`skills/rikai/references/doc-format.md` に、**数式**（GitHub と同じ 3 種類：F57）・**注意書き（アラート）とタスクリスト**（F58）・**インライン SVG が列より広いと自動で縮む**こと（`viewBox` を付ける：F59）の書き方を足した。`SKILL.md` の書式の一覧（「コードブロックの形式」の下）に、注意書きとタスクリストの 1 行を足した（書き方の例は `references/doc-format.md`）。補助ファイルの数は、5 つのまま。**`SKILL.md` の「補助を読む場面」の「資料の書式を選ぶ」の行は、数式・注意書き・タスクリストを名指ししていない**（`doc-format.md` を読む場面には、含まれる）。

**補助ファイルの内容の変更（0.1.9。F60・F61・F63・F65）**：`skills/rikai/references/viewer.md` に、画面の説明を 4 節足した（**クイックラベル**〔F62〕・**下書きの削除と「元に戻す」**〔F60〕・**見出しの目次**〔F61〕・**コメントの位置の概観（密度ストリップ）**〔F65〕）。`references/poll-output.md` の出力の例に、`anchor.where`（F63）を足した（round 1・2 の例は、実際の出力から作り直した：round 2 は `where.version` が 1・最新版が 2 の行ずれ）。`SKILL.md` に、`anchor.where` の説明を 1 行足した（あるときだけ・`lines` は `version` の `vN.md` の行）。補助ファイルの数は、5 つのまま。

**補助ファイルの内容の変更（0.1.10。F60〜F65 の UX 改善）**：`skills/rikai/references/viewer.md` の「見出しの目次」の節を直した（先頭の `#` が、トピック・ページの題と同じときは、目次から省くこと・件数の札を押すとコメントを選べること など）。`SKILL.md` に、1 行足した（サーバーを起動し直すと、合言葉が変わり、開いていた画面は「サーバーが起動し直されました」〔止まっていれば「サーバーに接続できません」〕と出る：新しい URL を開く）。補助ファイルの数は、5 つのまま。

**補助ファイルの内容の変更（0.1.11。F66〜F70・F10 の拡張）**：`skills/rikai/references/viewer.md` に、画面の説明を 4 節足した（**コメントの書き方〔inline の Markdown〕**〔F67〕・**AI の進捗メッセージ**〔F68〕・**本文の幅・書体・文字サイズ**〔F66〕・**資料を直したあとの、コメントの位置〔要確認・付け直し〕**〔F70〕）。`references/poll-output.md` に、`rikai watch` の出力の行〔実際に Chrome で「AI に送る」を押して得たもの〕（F69）・`ask` の任意項目つきの出力（動く見本で、実際に `apply` → 画面で回答 → `pull` したもの）・`anchor.follow`・`anchor.reanchored`・`apply` の `follow[]`（F70）の例を足した。`SKILL.md` に、`rikai progress`（長い修正のときだけ・秘密や引用を書かない：F68）・`rikai watch`（「標準出力を行ごとに読めるエージェントの場合」：`poll` の代わりに使える・**未確認**：F69）・`ask` の表と注記（選択肢の任意項目：クイズには付けない：F10）・`anchor.follow` の説明（F70）・運用の選択（質問・確認は返信だけで答え、新しい版は本当に直すときだけ作る・長い資料は核心を先頭に置く）を足した。補助ファイルの数は、5 つのまま。`SKILL.md` は、2026-11-29 の時点で 213 行・870 語。

**補助ファイルの内容の変更（0.1.12。F71）**：`skills/rikai/references/viewer.md` に、「HTML を保存」の節を足した（**コメントは含まれない**・**`html-app` の枠の中の `rikai.*` の橋は、書き出した HTML では使えない**）。`SKILL.md` は、変えていない。補助ファイルの数は、5 つのまま。

**補助ファイルの追加（0.1.15。新しい F-ID なし）**：`skills/rikai/references/show-me.md`（81 行）を足した。視覚優先（「図で見せて」「show me」）を頼まれたときに読む、AI への指示（参考：humanlayer/skills の show-me）。いちばん小さい見せ方を選ぶ・前置きを省く・文章は短く・各ビジュアルは短い文の隣・必要なものだけ。見せ方の選び方の表（疑似コード・呼び出しの木・浅いファイルの木は `text`、コンポーネントの木は `tsx`、Mermaid・`diff`・全体のコード・`drawio`・`html-app`）を、rikai の書式に対応づけた。rikai ならではの追加：`ask` を 1〜2 個・図へのコメントで深掘り・`html-app` の幅は幅の切り替えで確かめる（480px 前後）・`new` の直後の確認クイズは `threads[]` を `round` なしで流す。`SKILL.md`（216 → 217 行。安全の記述は不変）に、補助を読む場面の 1 行と、`$ARGUMENTS` の先頭が `show-me` のときの扱い（`/rikai show-me <対象>`：残りが対象）を足した。補助ファイルの数は、6 つ。eval にケース `show-me`（9 ケース目）と軸 `visual`・`brief` を足した（[開発手順](../development.md#evalskillmd-の評価開発側のみ)：リンクを `#evalskillmd-の評価開発側のみ` に直した〔2026-12-02。GitHub の見出しの規則〔記号を除く〕からの推測で、**画面でのジャンプは未確認**〕）。**未確認**：実際の Claude Code が、この指示で動くこと（`/rikai show-me …` を含む）・**実際の AI を呼ぶ `eval` の得点**（流していない。確かめたのは、AI を呼ばない `eval:dry` の 9 ケース OK だけ）。

**`SKILL.md` の変更と、実際の AI を呼ぶ `eval` の結果（0.2.3。新しい F-ID なし。利用者の依頼：2026-12-03「これは試して」。設計：[ADR-0070](../decisions/0070-skill-eval.md) の変更の記録）**：実際の AI（`claude -p`）で `pnpm run eval` を流した（前：36 回）。満点にならなかったものを、応答を読んで分類した：`explain`・`html-keep-md`・`multi-threads` は**指示の弱さ**（質問に答えるだけでよいのに資料を直した・コメントの付いた文を書き換えて `quote` が消えた）・`frame-range` の 2 回は**採点が厳しすぎる**（依頼は「青系に変えたい」だけなのに、`docMust` が `37, 99, 235` の固定値だった）・`check` は**ばらつき**。**変えたもの**：(1) `SKILL.md` の 139〜140 行目を、次の 2 項目に置き換えた：**質問・確認のコメントには返信だけで答え、資料は直さない**（直すのは、ユーザーが直すことを頼んだとき〔確認を挟まず直す〕と、資料の誤り・不足を AI が見つけたときだけ。「版を増やさないで」への対応は元のまま）・**資料を直すときは、コメントが付いた文（`anchor.quote`）をそのまま残す**。(2) `app/eval/cases/frame-range.ts` の `docMust` を、固定の `37, 99, 235` から、青系（R が 2 桁以下・B が 150 以上の rgb、または青の強い `#rrggbb`）を受ける形にした（`docMustNot` はそのまま）。製品の意図は変えていない。**結果**（各 3 回の満点の数。直した後は実 AI 15 回を **1 回だけ**流した）：

| ケース | 前 | 後 |
|---|---|---|
| `explain` | 0/3 | 3/3 |
| `html-keep-md` | 0/3 | 3/3 |
| `frame-range` | 0/3 | 3/3 |
| `multi-threads` | 2/3 | 3/3 |
| `check` | 2/3 | 2/3 |

**`check` は、0.2.3 では直していなかった**：クイズの返信に `single_choice` を付けたうえで、`free_text` の質問を別のスレッドに 1 回出した。SKILL は `free_text` を「自分の言葉で言い直してほしい」ときに許しており、採点（`types`）はクイズを選択式と見るので、食い違いがあった。**利用者の決定（2026-12-03）：許さない** → **0.2.4 で直した**：`SKILL.md` の ask の節（144 行目）に 1 行足した（**クイズ・理解の確認の依頼では、選択式〔`single_choice`／`multi_choice`〕だけを使い、`free_text` を別のスレッドにも足さない。`free_text` は、ユーザーが自分の言葉で言い直してほしいときだけ**）。採点器（`score.ts` の `askAxis`）は、返信と `threads` の**すべての `ask` の型**を検査し、選択式以外を「質問の型が、場面に合わない」と減点する：すでに、これを期待していたので、**採点は直していない**。代わりに `check.ts` に悪い例を 1 つ足した（「選択式のほかに、別のスレッドへ `free_text` を足す」：`breaks: 'ask'`）。**後の eval：`check` 3/3（100 点・ask 100。1 回：ばらつき未確認）**。他の 4 ケース（`html-create`・`html-revise`・`html-keep-md`・`show-me`）は、3/3 のまま（100 点。悪化なし）。`pnpm run eval:dry` は OK（12 ケース）。**HTML のページの指示（`references/html-page.md`）の改善**（0.2.4：[html-page.md](html-page.md) の S7）に、**`color-scheme` を自分で書くと、橋の `data-theme="dark"` が効かなくなる**（実際の Chrome で確認：ダークを選んでも背景が白のまま）、という注意を足した。**未確認**：`check` の 3/3 が安定しているか（再現は 1 回のみ）・`claude -p` 以外のアダプタ（opencode など）は流していない。

**スライドを書かせる指示と、eval の拡張（0.3.0。F73 の SL6。新しい F-ID なし）**：`skills/rikai/references/slides.md`（約 13.8KB）と `slides-examples.md`（約 9.7KB。7 枚の例：`rikai new --html` で作って実際の Chrome で確かめた）を足した（補助ファイルは 10 件）。AI がスライドを書くときに読む指示：いつ使うか（**頼まれたとき**に作る・迷ったら Markdown・既存の Markdown のページをスライドに書き換えられない：`revisions[].html` は HTML のページにだけ、Markdown の資料への「スライドで」は新しい HTML のページ）→ 規約の表（`<section class="slide">`・段階表示・動き `data-anim` 8 種・`flow`・`data-no-anim`・`pulse`）→ 1920 の px・型 → 解説（`note`）→ 確認問題 → `poll` の読み方とラベル 4 つの応え方 → 版の直し方 → 確認の一覧。**実測して規約に入れたこと**：**1 段階目はスライドに入ったとき動きなしで出る**（動きで出したい部品は `data-step="2"` 以降に付ける）・固定 1920px のままでは「通常」の表示で巨大化してはみ出すので、`@media (max-width: 1919px) { .slide { zoom: calc(100vw / 1920px); } }` を足した（幅 375・1280 で読めて、文の選択で「コメント」が出ることを確認した。コメントの保存・位置は未確認）・`word-break: auto-phrase`（Chrome 158 だけで確認。Safari・Firefox は未確認で、非対応なら宣言が無視されるだけ）。**確認問題は `threads[]` で出し、返信の `ask` には付けない**（返信の `ask` には「？確認問題」の印が出ない：`isQuizThread` が `origin: 'ai'` を要求：[ADR-0086](../decisions/0086-slide-anchor-labels.md)）。**ラベル「わからない」の応え方**：返信が先・資料の不足が原因なら、そのスライドだけ直す（`SKILL.md` の「質問には返信だけ」と整合）。`html-page.md` の「スライド」の段落は `slides.md` への案内に替え、`html-page-examples.md` の `aspect-ratio` の例は新しい規約の 3 枚の例に差し替え、`poll-output.md` に実際の `pull` の出力で `anchor.slide` の節（ラベルと文のコメント）を足した。`SKILL.md` には、補助ファイルの 1 行・「どの形にするか」の 1 行・`items[].anchor` の `slide` の 1 行・`threads[]` の行の `anchor.slide.id` の 1 句を足した。**eval**：ケースは 12 → **16**（`slides-create`・`slides-revise`・`slides-quiz`・`slides-keep-md` を足した。組み立ては `cases/slides-deck.ts`）・軸は **13**（`slides` 軸〔`eval/slides.ts`・純粋関数：規約・px で書く・上限・動きのカタログは本物の定数 `slide-fx.ts`・`slides.ts` を使う。文字量の上限は 300 字で、`slides.md` は「200 字まで」と書く〕）・悪い見本は **38 個**。`html-page.ts` の `id` の検査で `data-slide-id` も数える。`pnpm run eval:dry` は 16 ケースとも満点で、悪い見本は狙った軸で落ちる。`skill-examples.test.ts` に、`slides.md` の確認問題の JSON を本物の `cmdApply` に流す試験を足した（存在しないスライド ID・Markdown のページへの付与は `ok:false`）。**実際の AI を呼ぶ `eval`（29 回。各ケース 3 回）**：

| ケース | 前 | 後 |
|---|---|---|
| `slides-create` | 2/3（失敗 1 回は、Markdown の root に `revisions[].html` を渡して `apply` が通らなかった） | **1/3**（`slides` 軸は 100%。返信の `page` キーを使わず、本文の `[…](page:…)` で案内して、2 回 0.94） |
| `slides-revise` | 3/3 | 3/3 |
| `slides-quiz` | **0/3**（返信の `ask` に付けたのが 2 回・`threads[]` と二重が 1 回） | **3/3** |
| `slides-keep-md` | 3/3 | 3/3 |

既存の 5 ケース（`html-create`・`html-revise`・`html-keep-md`・`show-me`・`check`。1 回ずつ）は、`SKILL.md` を変えた状態で全部 100%（悪化なし）。**`slides-create` は 2/3 から 1/3 に下がった**：返信の `page` キーを使わない 2 回による（下の `page` キーの直しの前の測定）。**この `page` キーの直し（`slides.md` に 1 句）は、回数の上限に達したあとに入れたので、測っていない**。**未確認**：各ケース 3 回だけで、**ばらつきは未確認**・Safari・Firefox・「通常」の表示の `zoom` 下でのコメントの保存・位置・`slides.ts` の検査は字句の近似で HTML パーサーではない。

### F19 待ち方をエージェントに合わせる

**待ち方を、エージェントに合わせる**：**Claude Code と opencode** は、`rikai poll` を、バックグラウンドで起動して、ターンを終える（コマンドの終了で、自動で再開する）。**Claude Code** は、Bash の `run_in_background: true` で起動する。**opencode**（0.1.3）は、そのまま実行する（`run_in_background` はない：opencode の bash ツールが、長いコマンドを、自動でバックグラウンドへ移し〔`Command moved to the background`〕、終わると、エージェントが自動で再開する。実際に確かめた：opencode v2.4.1・`opencode run` と TUI）。**それ以外のエージェント**は、`poll` を使わず、ユーザーが「送りました」と伝えたら `rikai pull` で読む（画面に、その文をコピーするボタンがある）。**未確認**：opencode の他のバージョン・別のモデル（モデルが、`pull` の手順を選ぶことがある）・Windows。SKILL.md は、見出しを「Claude Code・opencode の場合」にして、`run_in_background` の有無を分けて書く（[ADR-0057](../decisions/0057-opencode-support.md)）。

### F20 理解を確かめる返信を求める

**理解を確かめる返信を求める**：SKILL.md が、言い換えで終わらず、`ask`（クイズ・Yes/No など）で確かめること、回答を採点すること、誤解は根拠を示して直すこと、を AI に求める（返信の方針と `ask` の型の表は、本体に置く：補助へ移すと、AI が読む保証が弱くなるため。[ADR-0053](../decisions/0053-skill-split.md)）

### F53 バージョンとヘルプを見られる

**バージョンと、ヘルプを見られる**（利用者の依頼：2026-11-24。「web 画面と CLI でのバージョン表示」「CLI の --help の表示（見やすく・分かりやすく）」。0.1.2。理由と判断：[ADR-0056](../decisions/0056-version-and-help.md)）：

- **(1) 版の正本と埋め込み**：版の正本は、`package.json` の `version`（`plugin.json` との一致は、`plugin.test.ts` が検査）。**ビルド時に埋め込む**（esbuild・Vite・Vitest の `define` で `__RIKAI_VERSION__`。`app/scripts/version.ts`・`app/src/shared/version.ts`）：**実行時にファイルを読まない**（`rikai.js` を 1 ファイルだけ別の場所に置いても、同じ版を出す）。
- **(2) CLI のバージョン**：`rikai --version`・`-v`・`version` は、`rikai 0.1.2` を出して、終了コード 0。`-h`・`-v`・`--help`・`--version` は、**値を取らないフラグ**（`--title -v` のように、値として渡されたら、そのまま値）。`--force` は、誰も読んでいなかったので、`parseArgs` から外した。
- **(3) CLI のヘルプ**：`rikai --help`・`-h`・`help`・引数なしは、ヘルプ（stdout・終了コード 0）。構成：説明 → 使い方 → コマンド（「資料を作って見る」new／open／status／stop・「AI がコメントを受けて返す」poll／pull／apply）→ オプション（--root・--title・--source・--no-open・--timeout・-h・-v）→ 例 → 詳しい説明への案内 → 内部用 `serve`。**`rikai <コマンド> --help`**：そのコマンドの使い方・オプション・入力・出力・例。画面の言葉は「AI に送る」（旧 Submit を直した）。**内容は、`app/src/cli/help.ts` の定数 1 か所**（全体と各コマンドを、同じデータから描く）。
- **(4) 未知のコマンド**：**`--help` を付けても、`help xxx` でも、エラー**（stderr・終了コード 1・stdout は空）。**ヘルプ・バージョン・未知のコマンドは、`createStore` より前に答えて終わる**（空のディレクトリで実行しても、`.rikai/` はできない）。
- **(5) 色**：**stdout が TTY で、`NO_COLOR` が空でないときだけ**（パイプ・`NO_COLOR` では、ANSI は 0 個。未知のコマンドのエラーは、stderr の TTY で判断）。
- **(6) 画面の版の表示**：**左の一覧の下端に `v0.1.2`**（`title` は「rikai v0.1.2」）。上のバーのロゴの `title` も同じ。空の画面は、一覧に出る。終了したトピックも、同じ一覧に出る（0.1.4 で、全面の終了画面を廃止したため、「終了画面の左下に別に出す」記述は、なくなった：[F54](topics-pages.md#f54-終了したトピックを閲覧専用で見られる)）。**上のバーには置かない**（420px で余裕がなく、`#top` の高さ 44px を保つため。`#docbar` は、触っていない）。1100px 以下で一覧が自動で隠れても、☰ のドロワーで見える。900px 以下は、ロゴが非表示なので、ロゴの `title` は使えない。
- **(7) 変えないもの**：**外への通信を増やさない**（更新確認などは、しない）。`apply`・`poll`・`pull`・`status`・`open`・`new` の JSON・サーバーの API は、変えない（API に版を足していない）。SKILL.md は、触っていない。
- **(8) 残る課題・確認していない範囲**：実際のマウス・他のブラウザ・Windows の端末（ANSI の表示）。

### F63 コメントの位置の手がかり（where）

**`poll`／`pull` の出力の `items[].anchor.where` に、コメントの位置の手がかり（見出しの階層・ブロックの番号・`vN.md` の行）を足す。出力にだけ足し、保存しない**（利用者の決定：2026-11-29。参考プロジェクト 5 件の分析 →「キーボード操作以外は全て取り入れよう」）。0.1.9。設計の判断は [ADR-0067](../decisions/0067-where-ref.md)。

- **(1) 値**：`{headings: [...], block, lines: [開始, 終了], version, approx?}`。`headings`＝見出しの階層（上位から）・`block`＝その見出しの下の最上位ブロックの番号（リストは 1 ブロック。**見出しそのものへのコメントは 0**）・`lines`＝**コメントを付けた版（`createdOnVersion`）の `vN.md` の行**（1 始まり）・`version`・**`approx: true`**＝描画後の文字と元の Markdown の文字が違って（`**強調**`・リンク）引用が見つからないときの、ブロック全体の行。
- **(2) 保存しない**：**保存データ・`blockHash`・`blockId` は、変えない**。既存のコメントも、旧い版のコメントも、そのまま動く。
- **(3) 出さない場合**：`anchor` が null・同じ文が複数あって決められずブロックも分からない・版のファイルがない・資料が 1MB 超・解析が例外。
- **(4) 求める場所**：`shared/where.ts`（`parseDoc`・`whereOf`）。`server/agent.ts` の `peek`（`poll`／`pull` の共通の入口）で、ページ・版ごとに 1 回だけ読む。`blockId` は、描いた DOM の順の番号なので、**使えるときだけ使う**（最初の HTML ブロックより前・`blockTag` が合う・`blockText` との Dice 係数 0.5 以上・引用がブロックに含まれる）。サーバーに既にある `marked` の `Lexer` を、画面と同じ設定で使い、`$$` の中の `#` を見出しにしないため、数式の字句解析（`shared/mathLex.ts`）を使う（画面の `mathSyntax` も同じもの。**0.1.13 で、`shared` から `web` への import〔依存の向きの例外〕は、なくなった**：[architecture](../architecture.md)）。前付け（先頭の `---`…`---`）は、見出しにもブロックの数にも入れない。性能：150KB の資料を 24ms・アンカー 200 件を 26ms。`rikai.js` は +15KB。
- **(5) 確認**（担当 WhereRef の報告）：0.1.8 の `rikai.js` と新しいものを、同じ操作で流し、`where` を除いて、**出力が完全に一致**。実画面（Playwright）で 7 件のコメントを付け、`pull` の `where.lines` を `v1.md` の実際の行と突き合わせて、全一致。
- **(6) AI への指示**：`SKILL.md` に 1 行・`references/poll-output.md` の例・`rikai --help` の説明（`help.ts` に 1 文）。
- **(7) 残る課題**：最上位の HTML ブロックより後のコメントは、`blockId` が使えない（引用が 1 つだけなら、引用で出る）・AI 起点スレッドの `anchor.quote` が曖昧だと、出ない・**実際の Claude Code が `where` を使って動くことは、未確認**。

### F64 プロジェクトごとの決まったポート

**サーバーは、プロジェクトのルートから決まる番号で待ち受ける。同じプロジェクトは、なるべく同じポートになる**（利用者の決定：2026-11-29。「同じプロジェクトはなるべく同じポートで利用するようにしたい」→「はい、合わせて実装進めて」）。0.1.9。設計の判断は [ADR-0068](../decisions/0068-stable-port.md)。

- **(1) 背景**：これまで `server.listen(0)`（起動ごとにランダム）で、サーバーが止まるとポートが変わり、ブラウザのオリジンが変わるので、`localStorage`（`rikai-ui`・`rikai-seen`）とブラウザ通知の許可が失われた。
- **(2) 候補**：プロジェクトのルートの `realpath` から、`server/port.ts` の `portCandidates` が計算する（sha256 の先頭 4 バイト `% 12768` → **20000〜32767**。OS の一時ポートの範囲〔Linux 32768 以降・macOS 49152 以降〕の外）。決まったポートに続く 7 個を、範囲内で巡って、**計 8 個**。`serve.ts` の `listenFirstFree` が、`EADDRINUSE` なら次の番号に進み、**8 個すべて使われていれば、最後に 0（OS の空きポート）**。`EADDRINUSE` 以外のエラーは、握り潰さず投げる。`startServer` は async になった。
- **(3) 合言葉は、起動ごとに作る**（N2 は不変）。**古い URL は 403**。**再起動後の案内**（0.1.10。以前は、API の文言「合言葉が違います」のままで、何をすればよいか分からなかった）：(a) **古いタブ**は、上のバーに「サーバーが起動し直されました。新しい URL を開いてください」（title に手順）。(b) **古い画面で、操作を断られたとき**（API の 403）は、画面が、画面側の文言のトーストに置き換える：「サーバーが起動し直されたため、操作できません。rikai open の新しい URL をこのブラウザで開くと、書きかけの内容を残したまま続けられます」（API の JSON の文言は、不変）。(c) **合言葉なしで `/` を開く**と、1 行だけの白いページが、**3 行の案内**（何が起きたか・`rikai open <トピック名>` を実行・新しい URL を開く。403・`text/plain`）。(d) 「サーバーに接続できません」には、停止していそうなときの手順を、title に付けた。(e) **ポートが同じなら、同じブラウザで新しい URL を開くと、古いタブが自動で復帰し、書きかけも残る**（実測）。ポートが別になった（8 候補が塞がれた）場合は、古い画面は、接続できないまま。(f) `rikai open --help` と `SKILL.md` に、1 行ずつ。判断は [ADR-0071](../decisions/0071-ux-polish-0110.md)。
- **(4) 安全**：`.server.json` を書くのは `cmdServe` だけで、書く port は、自分が `listen` に成功したポート。**`ensureServer`（`cli/main.ts`）は、`.server.json` の `pid` が生きていなければ、`pingServer`（合言葉を送る）をしない**（強制終了で残った `.server.json` が指す、予測できるポートを、別のプロセスが塞いでも、古い合言葉を送らず、その画面も開かない）。ワイルドカード（`0.0.0.0`・`::`）で塞がれても、127.0.0.1 への接続は、自分のサーバーに届くことを、macOS で実測した。
- **(5) 実測**：起動 → ダーク＋左の一覧を閉じる → 停止 → 起動で、ポート 30730 のまま・合言葉は変わり・新しいタブで、ダークと一覧の閉じが引き継がれた。偽のサーバーで塞ぐと、25932 → 25933 で起動し、偽のサーバーが受けた要求は 0 件。`stop` 直後の `open` を 20 回繰り返して、20 回とも同じポート。**ブラウザ通知（F41）の許可と、「ベル」の設定は、通常は、起動し直しても失われない**（オリジンが同じ）。
- **(6) 残る穴・残る課題**：終わったサーバーの `pid` が、別の生きたプロセスに使い回され、かつ、そのポートも塞がれている場合（極めてまれ。渡るのは、終わったサーバーの合言葉だけ）。疎通確認の相互認証は、していない。前のサーバーがまだポートを持っている間に起こし直すと、次の番号になる（20 回の実測では、起きなかった）。**Linux・Windows は、未確認**（macOS の Chrome 150 のみ）。別のプロジェクトと、ポートが同じになる偶然（約 1/12768。同時に動くと、片方がランダムに回る。時期をずらすと `localStorage` を共有するが、共有するのは外観などの設定だけで、資料・コメントは混ざらない）。

### F68 AI の進捗メッセージ（`rikai progress`）

**AI が、長い修正の途中で、いま何をしているかを 1 行、ユーザーの画面の上のバーに出せる**（利用者の決定：2026-11-29。「入れると決まっていて、まだ未実装のものを進めてください」。0.1.11。設計の判断は [ADR-0072](../decisions/0072-progress-msg.md)）。

- **(1) コマンド**：`rikai progress <topic> "<1 行>"`（引数 1 つか標準入力。**分かれた引数〔引用符を忘れた〕は断る**）。
- **(2) 書式**（`shared/progressMsg.ts` の `normProgress`）：**60 字以内**（コードポイントで数える。全角・絵文字も 1 字。**超えたら、切り詰めず、断る**）。空・空白だけ・文字でない値・改行・制御文字（`\p{Cc}`）・U+2028／2029・向きを偽装できる双方向制御は断る。前後の空白だけは落とす。**検査は、2 つの境界で 1 度ずつ**：CLI（サーバーが止まっていても断る）とサーバー（HTTP の境界）。
- **(3) 保存しない**：サーバーの**メモリ**（`server/progressBoard.ts`）。`.rikai/` には書かない・再起動で消える。
- **(4) 入口は HTTP**：`POST /api/progress`・`POST /api/progress/clear`。既存の `/api/` の入口の検査（Host・Origin・合言葉）を通る。**サーバーが動いていないときは、起動せず**、`{ok:true, shown:false, message}`（見る人がいない）。存在しないトピックは 404・終了コード 1。**終了したトピックへの `progress` は 409**。
- **(5) 届け方**：**新しいイベントを作らず**、出入りのたびに、既存の SSE の `changed {topics:true}` を出す（`ChangeFeed.publish(e)` を足した）。画面は、`GET /api/topics` の項目に付く `aiNote` を読む（`SharedWorker` は変えない。SSE が使えないときの、1.5 秒ごとの取得でも動く）。
- **(6) 消える条件（5 つ）**：次の `progress` で置き換わる・**`apply` が成功した**（CLI が `clear` を呼ぶ。検査で失敗した `apply` では消えない。`clear` が失敗しても `apply` は成功のまま：標準エラーに 1 行）・**トピックの終了**（`/api/end`）・**5 分**（`PROGRESS_TTL_MS`）・サーバーの再起動。
- **(7) 画面**（`layout/AiProgress.tsx`・`TopBar` の `#top-status` の先頭）：lucide の `Bot` ＋「AI：<文>」・React の文字（`innerHTML` なし）・長ければ省略（全文は `title`）・**見ているトピックの文だけ**。`role="status"`・`aria-live="polite"`（読み上げは、前から 6 秒以上あけ、最新の文だけ・同じ文は読み直さない・消えたらすぐ空）。**印を隠す（F56）のときも出す**（本文の印ではなく、状態の表示）。
- **(8) 700px 以下では、見える進捗を出さない**（読み上げの領域は残す）。実測：561〜700px で題が 50px 以下に潰れ、420px 以下では状態の札が「AI に送る」に重なった。**利用者の判断が要る点**（保守的な選択：[user-decisions](../decisions/user-decisions.md)）。
- **(9) 実測**：760px で重ならず `scrollWidth` 760・1360px で最大 340px で省略・**本文の位置・幅は、進捗の有無で変わらない**・上のバーの 5 つの部品の位置・大きさは、出る前と一致。
- **(10) AI への指示**：`SKILL.md` §4 に「長い修正のときだけ使う。短いときは使わない。秘密・個人情報・コメントの引用を書かない」・`rikai --help`（`help.ts`）・`references/poll-output.md`（実際の出力）・`references/viewer.md`。
- **(11) 確認**：壊して確認 7 通り。
- **(12) 残る課題**：実際の Claude Code が、`SKILL.md` の指示で、`progress` を自発的に使うかは未確認（`eval` 未実行）・SSE が使えない環境の実機は未確認・`apply` の `clear` に、localhost の HTTP を 1 回足した（サーバーが止まっていれば、`pid` の確認だけで戻る）。

### F69 起動したまま新着を受け取る（`rikai watch`）

**`rikai watch <topic>` は、1 回起動すれば、新着（「AI に送る」が押された・トピックの終了）のたびに、1 行 1 JSON を標準出力に出し続ける**（利用者の決定：2026-11-29。「入れると決まっていて、まだ未実装のものを進めてください」。0.1.11。設計の判断は [ADR-0073](../decisions/0073-watch-cmd.md)）。**[F7](#f7-ai-が届いたものを読める)・[F19](#f19-待ち方をエージェントに合わせる) の `poll` の置き換えではなく、追加の経路**：`SKILL.md` は `poll` を既定のまま残し、`watch` は「標準出力を行ごとに読めるエージェント〔Monitor など〕で、`poll` の代わりに使える」と 3 行で書く。

- **(1) 消費の印は、足さない**：`poll` は何も消費しない（round は、`apply` するまで `pending` のまま：F7）。**二重に出さない**：1 つの `watch` の中で、出した round 番号を覚えて、2 回目は出さない。**取りこぼさない**：起動時に未処理の round があれば、古い順に、まず出す。`watch` を起動し直すと、`apply` 前の round は、また出る。**`poll` と `watch` の併用は、想定しない**（併用しても `apply` は 1 回しか通らない）。
- **(2) サーバー・合言葉は使わない**：`poll` と同じく、`.rikai/` のファイルだけを見る（`.server.json` は読まない）。「サーバーに接続できない」「disconnected」は不要。サーバーが再起動しても、影響を受けない（サーバーが死んでも、検知しない：`poll` と同じ）。
- **(3) 出力**：1 行 1 JSON。`status` の代わりに `event`。`{"event":"feedback", …poll の項目から status を除いたもの…, "nextStep":「起動し直さない」}`・`{"event":"closed","unsent":N}`（**未処理の round がなくなってから出す**：返信前に終了されても、先に `feedback`・`apply` のあとに `closed`）・`{"event":"timeout"}`・失敗は `{"event":"error","ok":false,"errors":[…]}` を 1 行・終了コード 1。**行を割る U+2028・U+2029・U+0085 は、`\uXXXX` にする**。診断（人が読む文）は標準エラー（`2>&1` で混ぜないよう、`SKILL.md` に書いた）。
- **(4) `--timeout`**：**起動からの総秒数**・既定は `poll` と同じ 43200（12 時間）。**0 以下・数でない・値なしは、黙って既定に戻さず、終了コード 1 で失敗する**（`poll` と違う）。**ハートビートは付けない**（各行が、エージェントの起床になるため）。
- **(5) 終了条件**：**標準出力が閉じていれば、次の書き込みで `EPIPE` を検知して、終了コード 0**。何も書かない間は気づけないので、**標準出力がパイプのときだけ**、親プロセスの変化を 1 秒ごとに見て、親が死んだら終了する（標準出力がファイル・端末のときは、親が死んでも終わらない）。
- **(6) ファイル**：新規 `cli/watch.ts`（`timeoutSec`・`eventLine`・`cmdWatch`）・`server/agent.ts` に `watch`（async generator）・`WatchEvent`・`feedbackOf`・`WAIT_TIMEOUT_SEC`・`cli/main.ts` に `case 'watch'`・`help.ts`・`SKILL.md`・`references/poll-output.md`（**実際に Chrome で「AI に送る」を押して得た行**）・README。
- **(7) 確認**（担当 WatchCmd の報告）：壊して確認 8 通り。**本物のパイプ**（`rikai watch demo | head -n1`）で、`EPIPE`・終了コード 0 を手動で確認。負荷で `cli.test.ts` の「コマンドごとのヘルプ」が 5 秒のタイムアウトで落ちた（load average 約 24）→ そのテストの 40 秒指定に直した。
- **(8) 残る課題**：**実際の Claude Code の Monitor では、動作が未確認**（Node 製の親プロセスでだけ確認）・Windows は未確認。
