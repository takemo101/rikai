# rikai 仕様

製品要件・受け入れ条件・対象外・未決事項の**唯一の正本**。実装の状態は §6（[docs/status.md](docs/status.md)）の「状態」列。派生文書（[構成説明](docs/architecture.md)・[検証手順と記録](docs/verification.md) など）は、ここを根拠にし、要件を別管理しない。要件に影響する判断は、利用者の判断を反映して、ここを更新する。

**この SPEC.md は索引**：位置づけ・用語・機能の一覧・非機能要件・対象外・未決事項を持つ。機能の要件の本文は、グループ別の文書 [docs/features/](#3-機能要件)（F-ID の見出し）、実装の状態は [docs/status.md](docs/status.md)、利用者の決定は [docs/decisions/user-decisions.md](docs/decisions/user-decisions.md)、AI の設計の判断は ADR（[docs/decisions/](docs/decisions/README.md)）にある。**新しい要件・状態・決定を、どこに書くか**は、[AGENTS.md](AGENTS.md#新しい追記の場所)。**この製品の安全の不変条件（N1〜N4・N6。特に、AI が書いた HTML・JavaScript を隔離する N3）は、[§4](#4-非機能要件)。**

## 1. 位置づけ

資料にコメントして Submit すると、AI が**返信**と**資料の修正（新しい版）**で答える。このループを何度も回して、資料の内容を**理解できるまで**詰める**試作**。エージェント（主に Claude Code）のスキル `/rikai` と、そのスキルが起こすローカルのビューアで成り立つ。

- 資料は AI が作る（説明・PR の解説・設計・コードの解説）。理解するのは人間。
- 人間が書いたコメントは、AI が**資料の直し**と**返信**で受ける。AI は、理解を確かめる質問（選択肢・Yes/No など）も返す。
- 動くのは、Node.js 22 以上のある環境（確認したのは macOS だけ。[検証記録](docs/verification.md)）。
- 機能の層は決めていない。**新しい機能は、確認がそろうまで §6 の状態に「未確認」と残す。**

### 近いもの（参考にしたもの）

出典と、採用・不採用は [参考にした設計原則](docs/references.md)。

| 参考 | 借りたこと |
| --- | --- |
| [understand-mode](https://github.com/fkubota/understand-mode) | スキル → ローカルサーバー → ブラウザ、の流れ。無害化して描くビューア。合言葉つきの URL |
| [human-review](https://github.com/petergyang/human-review) | 文字列＋前後の文脈によるコメントの位置づけ。Submit で一括して送る。バックグラウンドの `poll` で AI を起こす |
| [sideshow](https://github.com/modem-dev/sideshow) | 対象ごとのスレッドと版。内容はデータで渡し、見た目はビューアが持つ |
| [hunk](https://github.com/modem-dev/hunk) | AI がまとめて注釈を付ける（`comment apply`）。1回の入力で複数を反映する |

## 2. 用語

| 用語 | 意味 |
| --- | --- |
| トピック | 理解の対象 1 つ。`.rikai/<topic>/` に保存する（`<topic>` は英小文字・数字・ハイフンで 48 字以内） |
| ページ | トピックの中の資料 1 枚。`root`（本編）と、返信から生える子ページ。ページごとに版を持つ |
| 版 | ページの改訂（Markdown・HTML・フロー・ボードの全文）。`v1`、`v2`…。作ったあとは書き換えない |
| スレッド | 1 つのコメントと、それに続く返信・質問・回答のやり取り |
| ask | AI がスレッドに付ける質問。型は `single_choice`・`multi_choice`・`yes_no`・`scale`・`free_text` |
| round | Submit 1 回分の送信内容。`rounds/NNN.json`。`pending`（AI が未処理）か `handled` |
| 未送信 | ブラウザで書いたが、まだ Submit していないコメント・返信・回答・解決の操作 |
| アンカー | コメントの位置。選んだ文（`quote`＋前後の文脈）か、ブロック（図・表・画像など）の指し方 |
| ビューア | `rikai open` が起こす、127.0.0.1 のローカルサーバーと、そのブラウザ画面 |
| 拡大表示 | 本文の画像・図・`html-app` の枠を、画面いっぱいに大きく見る表示（旧「個別表示」。F37・F43。0.28.0 で改名）。操作は「ズームイン」「ズームアウト」「全体に合わせる」（100% は、そのまま）。コードの識別子（`focus*`・`ui.lightbox`）は、そのまま |
| AI に送る | 未送信のものを、まとめて AI へ送る操作（旧「Submit」。F6。0.28.0 で、画面の言葉を改めた）。API（`/api/submit`）・この SPEC・docs の「Submit」は、そのまま（CLI には、`submit` というコマンドはない：「AI に送る」は画面の操作で、AI は `poll`／`pull` で受け取る。CLI のヘルプは、「AI に送る」と言う：F53）。「追加」「回答を保存」は、まだ AI には送られない |
| 変更の見せ方 | 本文の上のバーの切り替え：**通常｜変更を重ねる｜並べて比べる**（各 1 クリック。F11・F44・F49）。「変更を重ねる」は、前の版との差分を本文に重ねる。「並べて比べる」は、2 つの版を左右に並べる。選んでいるボタンを押すと、オフ（通常）に戻る |
| Markdown を保存 | 上のバー（ベルの左）のボタン：**いま見ているページの、いま見ている版の、元の Markdown を、ファイルとして保存する**（F50。0.30.0）。ブラウザの中で完結する（サーバーは増やさない）。コメント・差分の装飾は含まない |
| HTML を保存 | 上のバー（「Markdown を保存」の右）のボタン：**いま見ているページの、いま見ている版を、1 つで完結する HTML ファイルとして保存する**（F71。0.1.12）。ブラウザの中で完結する（サーバーは増やさない）。コメント・差分の装飾は含まない。`html-app` は、隔離した枠のまま入る。**書き出した HTML には、「Markdown をダウンロード」のボタンがある**（0.1.15：画像がなければ `.md`・あれば `assets/` を含む `.zip`） |
| スライド（スライドのあるページ） | `<section class="slide">` を 2 枚以上持つ HTML ページ。**いつもスライドで、1 枚ずつ見る**（「通常」への切り替えはない。`data-no-deck` のページを除く）。動き・段階表示はない（静止した 1 枚の絵）。F73 → [slides.md](docs/features/slides.md#f73-スライドモード) |
| 最大表示 | 左右の欄・上のバーを畳み、本文（スライドなら舞台）を窓いっぱいに見る表示。全ページで使え、保存しない。「拡大表示」（本文の画像・図・`html-app` の枠を大きく見る）とは別。F74 → [appearance.md](docs/features/appearance.md#f74-最大表示) |
| PowerPoint で保存 | スライドのあるページを、背景は画像・文字は編集できるテキストボックスの `.pptx` で保存する上のバーのボタン（ブラウザの中で完結）。F75 → [slides.md](docs/features/slides.md#f75-powerpoint-で保存) |
| PDF で保存 | スライドのあるページを、ブラウザの印刷の画面で PDF にする上のバーのボタン（1 スライド 1 ページ。資料のスクリプトは動かさない）。F76 → [slides.md](docs/features/slides.md#f76-pdf-で保存) |
| フロー | カード（手順・判断・開始・終了）と線のつながりでできた 1 つの図。**種別 `flow` のページ**の 1 つの版（`vN.flow.json`）。AI が JSON で書き、rikai が自動で配置して描く（座標は書かない）。カードを開くと、子ページ（Markdown）へ移れる。カード・線にコメントでき、版は新しい版として作る。向きの既定は縦長（`TB`）。書き出した HTML は、拡大縮小でき、カードを選ぶと詳細と子ページがモーダルで見え、ライト／ダークを選べる、動く 1 枚の文書。F77 → [flow.md](docs/features/flow.md)。**画面・docs では、「フローのカード」（右のパネルのスレッドのカードとは別）・「フローの線」（F35 の関連の線とは別）と書き分ける** |
| ボード | 画像（ボードのフレーム）の並びでできた 1 つのページ。**種別 `board` のページ**の 1 つの版（`vN.board.json`）。AI が、`assets/` の画像の名前と題・説明を JSON で書く（座標・印は書かない）。グリッド・ストリップ・書き込み・比較の 4 つの view で見て、フレームにコメントや書き込みができ、版は新しい版として作る。書き出した HTML は、読むだけ。F78〜F80 → [board.md](docs/features/board.md) |
| 動画のあるボード | `video`・`takes`・`sec` を持つフレームか `music` があるボード。詳細の再生・時刻のコメント・2 本の比較・通し再生ができる。F82〜F88 → [video-board.md](docs/features/video-board.md) |
| テイク | 1 つのシーンの 2 案の動画（`A`・`B`）。人が選ぶ |
| コマ・時刻・区間 | 動画の位置は 0 始まりのコマ番号（画面は `mm:ss:ff`）。区間は 2 つのコマ番号 |
| 固定（採用） | 人が「採用」にしたシーン。AI は変えられない（`apply` が断る）。ほかの状態は確認中・作り直し |
| 通し再生 | 全シーンを順に、曲に合わせて流す表示（F87） |
| 画面のエージェント | 画面から動かす AI（ACP で起こす子プロセス）。ターミナルの会話のエージェントとは別。F89〜F93 → [agent.md](docs/features/agent.md) |
| ボードのフレーム | ボードの 1 コマ（画像 1 枚＋題・説明）。**html-app の「枠」・`iframe` とは別**：docs では、必ず「ボードのフレーム」と書く。画像は、AI が `assets/` に置く（ラスタだけ。SVG は受けない）。画像が変わるたびに「画像の版」（v1・v2）が増える |
| 書き込みの印（印） | ボードの画像の上に、人が描いたもの（ペン・矢印・四角・丸・付箋ピン）。コメントの位置の一部で、画像の左上を原点とする正規化の座標で保存する。画像（のファイル名）ごとに持ち、新しい画像の上には描かない（「v1 への印」）。**F56 の「印を隠す」の印（番号の丸）とは別**。F79 → [board.md](docs/features/board.md#f79-ボードへの書き込み印送る画像の合成) |
| 送る画像 | 「AI に送る」で、ボードのフレームごとに、ブラウザで合成する PNG（元の画像＋未送信の書き込みの印＋番号の丸）。`assets/c-<ハッシュ>.png` に保存し、AI には `poll` の `composite`（絶対パス）で渡す。元の画像は書き換えない。F79 |
| 解説（`aside.notes`） | スライド 1 枚ごとの AI の補足（理解のため。発表の原稿ではない）。文字だけで、スライドの中には出さず、舞台の下の欄に出す。F73 → [slides.md](docs/features/slides.md#4-規約ai-が書くもの) |

## 3. 機能要件

**見た目の記述について**：F22〜F34 の、色・形・文字の具体的な記述（「オレンジ」「黄色」「温かい無彩色」「☰」など）は、**2026-11-23 に、デザインを作り直す前の見た目**（§8）。現在の見た目は、`app/src/web/styles/app.css`（**ライトとダークの 2 つ**：F36）。**要件（何ができるか・どう振る舞うか）は、変えていない**。

機能の要件の本文は、グループ別の文書にある（F-ID の見出し。複数のグループにまたがる機能は、1 か所に置き、ほかからはリンクする）。一覧の「状態」は、[docs/status.md](docs/status.md) の「状態」列の**最初の語**の写し（`確認済み`・`確認済み（一部）`・`実装済み・確認済み`・`実装済み・一部確認`・`実装済み・未確認`。F47〜F49 は、整理フェーズの行）。備考（e2e の回数・独立レビュー・利用者の承認・件数）は、status.md だけに書く。

### AI 側のコマンドとスキル

文書：[docs/features/ai-commands.md](docs/features/ai-commands.md)

| ID | 機能 | 状態 |
| --- | --- | --- |
| F1 | [トピックを作れる](docs/features/ai-commands.md#f1-トピックを作れる) | 確認済み |
| F2 | [ビューアを開ける](docs/features/ai-commands.md#f2-ビューアを開ける) | 確認済み |
| F7 | [AI が届いたものを読める](docs/features/ai-commands.md#f7-ai-が届いたものを読める) | 確認済み（一部） |
| F8 | [AI が 1 回の入力で返信と修正を反映できる](docs/features/ai-commands.md#f8-ai-が-1-回の入力で返信と修正を反映できる) | 確認済み |
| F18 | [エージェントのスキルとして使える](docs/features/ai-commands.md#f18-エージェントのスキルとして使える) | 実装済み・一部確認 |
| F19 | [待ち方をエージェントに合わせる](docs/features/ai-commands.md#f19-待ち方をエージェントに合わせる) | 実装済み・未確認 |
| F20 | [理解を確かめる返信を求める](docs/features/ai-commands.md#f20-理解を確かめる返信を求める) | 実装済み・未確認 |
| F53 | [バージョンとヘルプを見られる](docs/features/ai-commands.md#f53-バージョンとヘルプを見られる) | 実装済み・確認済み |
| F63 | [コメントの位置の手がかり（where）](docs/features/ai-commands.md#f63-コメントの位置の手がかりwhere) | 実装済み・確認済み |
| F64 | [プロジェクトごとの決まったポート](docs/features/ai-commands.md#f64-プロジェクトごとの決まったポート) | 実装済み・確認済み |
| F68 | [AI の進捗メッセージ（`rikai progress`）](docs/features/ai-commands.md#f68-ai-の進捗メッセージrikai-progress) | 実装済み・確認済み |
| F69 | [起動したまま新着を受け取る（`rikai watch`）](docs/features/ai-commands.md#f69-起動したまま新着を受け取るrikai-watch) | 実装済み・確認済み |

### 資料の書式

文書：[docs/features/doc-format.md](docs/features/doc-format.md)

| ID | 機能 | 状態 |
| --- | --- | --- |
| F9 | [返信は Markdown](docs/features/doc-format.md#f9-返信は-markdown) | 確認済み |
| F17 | [画像は assets のものだけ](docs/features/doc-format.md#f17-画像は-assets-のものだけ) | 確認済み |
| F26 | [コードブロックの種類で形式を書ける](docs/features/doc-format.md#f26-コードブロックの種類で形式を書ける) | 確認済み（一部） |
| F52 | [資料に draw.io の図を埋め込める](docs/features/doc-format.md#f52-資料に-drawio-の図を埋め込める) | 実装済み・確認済み |
| F57 | [資料に数式を書ける](docs/features/doc-format.md#f57-資料に数式を書ける) | 実装済み・確認済み |
| F58 | [資料に注意書きとタスクリストを書ける](docs/features/doc-format.md#f58-資料に注意書きとタスクリストを書ける) | 実装済み・確認済み |
| F59 | [インライン SVG は本文の幅に応じて縮む](docs/features/doc-format.md#f59-インライン-svg-は本文の幅に応じて縮む) | 実装済み・確認済み |

### コメントする

文書：[docs/features/comments.md](docs/features/comments.md)

| ID | 機能 | 状態 |
| --- | --- | --- |
| F3 | [文を選んでコメントできる](docs/features/comments.md#f3-文を選んでコメントできる) | 確認済み |
| F4 | [ブロックにコメントできる](docs/features/comments.md#f4-ブロックにコメントできる) | 確認済み |
| F5 | [コメントは下書きとして残る](docs/features/comments.md#f5-コメントは下書きとして残る) | 確認済み |
| F6 | [未送信をまとめて AI へ送る](docs/features/comments.md#f6-未送信をまとめて-ai-へ送る) | 確認済み |
| F24 | [コメントと返信に画像を付けられる](docs/features/comments.md#f24-コメントと返信に画像を付けられる) | 確認済み（一部） |
| F27 | [画面をシンプルにする](docs/features/comments.md#f27-画面をシンプルにする) | 確認済み（一部） |
| F60 | [削除を元に戻せる](docs/features/comments.md#f60-削除を元に戻せる) | 実装済み・確認済み |
| F62 | [クイックラベル](docs/features/comments.md#f62-クイックラベル) | 実装済み・確認済み |
| F67 | [コメント本文の inline Markdown](docs/features/comments.md#f67-コメント本文の-inline-markdown) | 実装済み・確認済み |

### 範囲で指す

文書：[docs/features/region-element.md](docs/features/region-element.md)

| ID | 機能 | 状態 |
| --- | --- | --- |
| F25 | [本文の好きな範囲を選んでコメントできる](docs/features/region-element.md#f25-本文の好きな範囲を選んでコメントできる) | 確認済み（一部） |
| F31 | [範囲の枠の調整と添付画像の拡大](docs/features/region-element.md#f31-範囲の枠の調整と添付画像の拡大) | 確認済み（一部） |
| F32 | [範囲を選ぶボタンは右下に浮かぶ](docs/features/region-element.md#f32-範囲を選ぶボタンは右下に浮かぶ) | 確認済み（一部） |
| F56 | [コメントの印を隠せる](docs/features/region-element.md#f56-コメントの印を隠せる) | 実装済み・確認済み |

### 大きく見る（拡大表示・個別表示）

文書：[docs/features/zoom.md](docs/features/zoom.md)

| ID | 機能 | 状態 |
| --- | --- | --- |
| F37 | [本文の画像と図を拡大表示できる](docs/features/zoom.md#f37-本文の画像と図を拡大表示できる) | 確認済み（一部） |
| F43 | [個別表示でコメントする](docs/features/zoom.md#f43-個別表示でコメントする) | 確認済み（一部） |
| F55 | [拡大表示でも関連の線で結ぶ](docs/features/zoom.md#f55-拡大表示でも関連の線で結ぶ) | 実装済み・確認済み |

### 版・差分・並べて比べる・保存

文書：[docs/features/versions.md](docs/features/versions.md)

| ID | 機能 | 状態 |
| --- | --- | --- |
| F11 | [資料は版で残る](docs/features/versions.md#f11-資料は版で残る) | 確認済み |
| F12 | [コメントは版が変わっても位置が追従する](docs/features/versions.md#f12-コメントは版が変わっても位置が追従する) | 確認済み（一部） |
| F44 | [版を並べて比べる](docs/features/versions.md#f44-版を並べて比べる) | 確認済み（一部） |
| F50 | [Markdown を保存](docs/features/versions.md#f50-markdown-を保存) | 実装済み・確認済み |
| F70 | [コメントの位置を近い文へ付け替える（自動の付け替え・要確認・孤児・手動の付け直し）](docs/features/versions.md#f70-コメントの位置を近い文へ付け替える自動の付け替え要確認孤児手動の付け直し) | 実装済み・確認済み |
| F71 | [HTML を保存](docs/features/versions.md#f71-html-を保存) | 実装済み・確認済み |
| F72 | [完全に HTML のページ](docs/features/html-page.md) | 実装済み・確認済み |
| F73 | [スライドモード](docs/features/slides.md) | 実装済み・確認済み |
| F74 | [最大表示](docs/features/appearance.md#f74-最大表示) | 実装済み・確認済み |
| F75 | [PowerPoint で保存](docs/features/slides.md#f75-powerpoint-で保存) | 実装済み・確認済み |
| F76 | [PDF で保存](docs/features/slides.md#f76-pdf-で保存) | 実装済み・確認済み |
| F77 | [フローモード](docs/features/flow.md#f77-フローモード) | 実装済み・一部確認 |
| F78 | [ストーリーボード（ページの種別 board・表示・コメント）](docs/features/board.md#f78-ストーリーボードページの種別-board表示コメント) | 実装済み・一部確認 |
| F79 | [ボードへの書き込み（印・送る画像の合成）](docs/features/board.md#f79-ボードへの書き込み印送る画像の合成) | 実装済み・一部確認 |
| F80 | [ボードの書き出し](docs/features/board.md#f80-ボードの書き出し) | 実装済み・一部確認 |
| F81 | [ペンタブレット（筆圧）での書き込み](docs/features/board.md#f81-ペンタブレット筆圧での書き込み) | 実装済み・一部確認 |
| F82 | [動画のあるボード（素材・再生・時刻表示）](docs/features/video-board.md#f82-動画のあるボード素材再生時刻表示) | 実装済み・一部確認 |
| F83 | [時刻と区間のコメント](docs/features/video-board.md#f83-時刻と区間のコメント) | 実装済み・一部確認 |
| F84 | [止めたコマへの書き込みと送る画像](docs/features/video-board.md#f84-止めたコマへの書き込みと送る画像) | 実装済み・一部確認 |
| F85 | [シーンの状態と固定](docs/features/video-board.md#f85-シーンの状態と固定) | 実装済み・一部確認 |
| F86 | [テイク・版の 2 つ並べ比較と採用](docs/features/video-board.md#f86-テイク版の-2-つ並べ比較と採用) | 実装済み・一部確認 |
| F87 | [全シーンの通し再生](docs/features/video-board.md#f87-全シーンの通し再生) | 実装済み・一部確認 |
| F88 | [動画ボードの書き出し](docs/features/video-board.md#f88-動画ボードの書き出し) | 実装済み・一部確認 |

### 画面のエージェント

文書：[docs/features/agent.md](docs/features/agent.md)

| ID | 機能 | 状態 |
| --- | --- | --- |
| F89 | [画面から新しい資料を作る](docs/features/agent.md#f89-画面から新しい資料を作る) | 実装済み・一部確認 |
| F90 | [画面のエージェントがコメントに答える](docs/features/agent.md#f90-画面のエージェントがコメントに答える) | 実装済み・一部確認 |
| F91 | [エージェントとモデルを選ぶ](docs/features/agent.md#f91-エージェントとモデルを選ぶ) | 実装済み・一部確認 |
| F92 | [していることの表示と許可の確認](docs/features/agent.md#f92-していることの表示と許可の確認) | 実装済み・一部確認 |
| F93 | [AI に聞く（チャット）](docs/features/agent.md#f93-ai-に聞くチャット) | 実装済み・一部確認 |


### 質問・解決・進み具合

文書：[docs/features/threads.md](docs/features/threads.md)

| ID | 機能 | 状態 |
| --- | --- | --- |
| F10 | [AI が質問を付けられ人間が答えられる](docs/features/threads.md#f10-ai-が質問を付けられ人間が答えられる) | 確認済み |
| F14 | [スレッドの状態が分かる](docs/features/threads.md#f14-スレッドの状態が分かる) | 確認済み |
| F21 | [理解の進み具合を数で見られる](docs/features/threads.md#f21-理解の進み具合を数で見られる) | 確認済み |
| F29 | [会話が長くなっても最新が見える](docs/features/threads.md#f29-会話が長くなっても最新が見える) | 確認済み（一部） |
| F30 | [答えないまま進んだ質問は小さく見せる](docs/features/threads.md#f30-答えないまま進んだ質問は小さく見せる) | 確認済み（一部） |
| F51 | [右パネルのカードを軽くする](docs/features/threads.md#f51-右パネルのカードを軽くする) | 実装済み・確認済み |

### トピックとページ

文書：[docs/features/topics-pages.md](docs/features/topics-pages.md)

| ID | 機能 | 状態 |
| --- | --- | --- |
| F13 | [返信から子ページを作って移れる](docs/features/topics-pages.md#f13-返信から子ページを作って移れる) | 確認済み |
| F15 | [複数のトピックを扱える](docs/features/topics-pages.md#f15-複数のトピックを扱える) | 確認済み |
| F16 | [レビューを終えられる](docs/features/topics-pages.md#f16-レビューを終えられる) | 確認済み |
| F34 | [終了の確認は画面のダイアログで行う](docs/features/topics-pages.md#f34-終了の確認は画面のダイアログで行う) | 確認済み（一部） |
| F54 | [終了したトピックを閲覧専用で見られる](docs/features/topics-pages.md#f54-終了したトピックを閲覧専用で見られる) | 実装済み・確認済み |
| F61 | [見出しの目次](docs/features/topics-pages.md#f61-見出しの目次) | 実装済み・確認済み |

### いま誰の番か・通知・更新

文書：[docs/features/turn-notify.md](docs/features/turn-notify.md)

| ID | 機能 | 状態 |
| --- | --- | --- |
| F38 | [画面の更新はサーバーの通知で届く](docs/features/turn-notify.md#f38-画面の更新はサーバーの通知で届く) | 確認済み（一部） |
| F39 | [いま誰の番かが一目で分かる](docs/features/turn-notify.md#f39-いま誰の番かが一目で分かる) | 確認済み（一部） |
| F41 | [確認すべきイベントをブラウザの通知で知らせる](docs/features/turn-notify.md#f41-確認すべきイベントをブラウザの通知で知らせる) | 確認済み（一部） |
| F46 | [ほかのトピックの新着も通知する](docs/features/turn-notify.md#f46-ほかのトピックの新着も通知する) | 確認済み（一部） |

### 見た目と広さ

文書：[docs/features/appearance.md](docs/features/appearance.md)

| ID | 機能 | 状態 |
| --- | --- | --- |
| F22 | [コメントと本文の位置が分かる](docs/features/appearance.md#f22-コメントと本文の位置が分かる) | 確認済み（一部） |
| F23 | [画面の広さを変えられる](docs/features/appearance.md#f23-画面の広さを変えられる) | 確認済み（一部） |
| F33 | [落ち着いた見た目と過去のコメントの整理](docs/features/appearance.md#f33-落ち着いた見た目と過去のコメントの整理) | 確認済み（一部） |
| F35 | [コメントと本文の対象を線で結ぶ](docs/features/appearance.md#f35-コメントと本文の対象を線で結ぶ) | 確認済み（一部） |
| F36 | [外観のモードを選べる](docs/features/appearance.md#f36-外観のモードを選べる) | 確認済み（一部） |
| F65 | [コメントの位置の概観（密度ストリップ）](docs/features/appearance.md#f65-コメントの位置の概観密度ストリップ) | 実装済み・確認済み |
| F66 | [本文の幅・書体・文字サイズを選べる](docs/features/appearance.md#f66-本文の幅書体文字サイズを選べる) | 実装済み・確認済み |

### html-app（実行できる枠）

文書：[docs/features/html-app.md](docs/features/html-app.md)

| ID | 機能 | 状態 |
| --- | --- | --- |
| F28 | [資料に実行できる枠 html-app を書ける](docs/features/html-app.md#f28-資料に実行できる枠-html-app-を書ける) | 確認済み（一部） |
| F40 | [html-app の枠と画面をつなぐ橋](docs/features/html-app.md#f40-html-app-の枠と画面をつなぐ橋) | 確認済み（一部） |
| F42 | [html-app の枠から下書きのコメントを作れる](docs/features/html-app.md#f42-html-app-の枠から下書きのコメントを作れる) | 確認済み（一部） |
| F45 | [枠から取った情報を情報の行にする](docs/features/html-app.md#f45-枠から取った情報を情報の行にする) | 確認済み（一部） |

### 画面の整理（ほかの機能の該当の部分を置き換える）

文書：[docs/features/ui-cleanup.md](docs/features/ui-cleanup.md)

| ID | 機能 | 状態 |
| --- | --- | --- |
| F47 | [小さな UI の直し](docs/features/ui-cleanup.md#f47-小さな-ui-の直し) | 確認済み（一部） |
| F48 | [名前と状態の言葉と上のバーの整理](docs/features/ui-cleanup.md#f48-名前と状態の言葉と上のバーの整理) | 確認済み（一部） |
| F49 | [拡大表示の統一と上のバーの切り替え](docs/features/ui-cleanup.md#f49-拡大表示の統一と上のバーの切り替え) | 実装済み・確認済み |

## 4. 非機能要件

N1〜N4・N6 は、この製品の安全の不変条件（[AGENTS.md](AGENTS.md#安全とプライバシーこの製品の不変条件)）。N3（隔離）の橋のメッセージの一覧は、[html-app](docs/features/html-app.md) の F40〜F44 にもある。

| ID | 要件 |
| --- | --- |
| N1 | **通信は、この Mac（127.0.0.1）だけ**：サーバーは `127.0.0.1` に、プロジェクトのルートの realpath から決まる 20000〜32767 の番号で待ち受ける（使われていれば次の 7 個、最後は OS の空きポート）。合言葉は、起動ごとに作る。ビューアの資料・コメント・回答を、外へ送らない。外部の画像・フォント・スクリプトを読み込まない（同梱のライブラリだけ）。アカウント・クラウド・API キーは要らない。**例外（0.7.0。F89〜F92）**：利用者が画面で選んだエージェントは、自分の提供元と通信し、資料・コメント・読んだプロジェクトのファイルを送る（選ぶときに同意を取る）。rikai は鍵を持たず、アダプターも取りに行かない |
| N2 | **サーバーへの操作は、合言葉を持つ画面だけ**：起動ごとに作る合言葉（URL の `?t=`）を、HttpOnly・SameSite=Strict の Cookie に移し（URL からは外す）、API と資産の配信で照合する。**Cookie の名前には、ポートを入れる**（`rikai_t_<ポート>`。ブラウザの Cookie は、ポートで分かれず、127.0.0.1 で共有されるので、名前が固定だと、別のプロジェクトの rikai を開いたとき、先の画面が 403 になる）。`Host`・`Origin` も検査し、別のページ・別のプロセスからの操作を断る。URL は人に見せない前提。**画面のエージェントの道具の入口 `/mcp`（0.7.0）**：画面の合言葉とは別の、エージェント専用の合言葉（`Authorization: Bearer`）。できるのは AI の操作だけで、人の操作（コメント・送る・終了・許可の答え）はできない。`Host`・`Origin` の検査は同じ |
| N3 | **AI が書いた Markdown/HTML は、非信頼のデータとして描く**：DOMPurify で無害化し（`<script>`・`<style>`・`<iframe>`・フォーム・`on*`・`style` 属性を除く）、**画面の中では、スクリプトを実行しない**。リンクは、`http(s)`・`mailto`・`page:` だけ。Mermaid は `securityLevel: strict`。人間が書いたコメントは、**HTML は解釈しない。inline の印（`**太字**`・`*斜体*`・`` `code` ``・`~~取り消し~~`・リンク）だけを、決まった 5 つの要素にする**（文字列から HTML を作らず、React の要素にする。リンクは `http(s)`・`mailto` だけ：F67）。`/asset/` の配信は、`sandbox` の CSP で、直接開かれてもスクリプトを動かさない。**唯一の例外は、実行できる枠**：`html-app`（F28）・完全に HTML のページ（F72）・スライド表示（F73）の枠は、AI が書いた JavaScript を、画面とは別の文書として、`sandbox`（`allow-same-origin` なし）と、外への通信を止める CSP で**隔離**して動かす。この隔離（`sandbox` の内容・`APP_CSP`・枠の中身を、サーバーが資料から取り出すこと）を、緩めない。**例外の例外は、印刷の枠（F76「PDF で保存」）だけ**：`sandbox` に `allow-modals` を足す（`window.print()` を呼ぶため。`allow-same-origin` は足さない）。条件は、①**使い捨て**（印刷が済む・やめる・見張りの時間切れで外す）②**画面の外に置く**③**資料の JavaScript を動かさない**（スクリプト・`on*`・`javascript:` を取り除き〔`printInert.ts`〕、入れる前に再検査して、残っていれば入れない）④中身は**サーバーの定数の文書 `/appframe/print`**（`PRINT_CSP`：`APP_CSP` と、`sandbox` の値だけが違う）⑤`Host`・`Origin`・合言葉の検査は、`/appframe/*` と同じ（[ADR-0089](docs/decisions/0089-pdf-print-frame.md)）。**「外への通信を止める」の許容した例外は、`<link rel=prerender>` の先読み（外への `GET`）だけ**（利用者の判断：2026-12-03。枠から読めるのは資料の内容だけで、合言葉・コメント・`.rikai/` のほかのデータは読めない：[ADR-0084](docs/decisions/0084-allow-prerender-get.md)）。**画面と枠のあいだの通信（橋）は、決まった種類だけ**：画面は、送り元の窓（`e.source`。`registerFrame` で登録した枠だけ）・形・値の範囲・大きさ・頻度を検査して受け、**値は、文字・画像のデータとしてだけ使う**（`innerHTML`・`eval`・`href` に使わない）。枠の DOM は書き換えない。**スライドのメッセージは、表示を変えるだけで、コメント・保存・外への操作に使わない**。**利用者が確認して Submit するまで、コメントの保存には、触れさせない**。`frameMeta` は、サーバーも、受けたときに検査する（`parseFrameMeta`。画面を信頼しない）。メッセージの種類・検査・数値の上限は、[architecture.md の「信頼の境界」](docs/architecture.md#信頼の境界)の表（枠ごとの行）と、[ADR-0079](docs/decisions/0079-html-page-isolated-frame.md)・[0081](docs/decisions/0081-html-page-comments-on-text-model.md)・[0082](docs/decisions/0082-page-selection-trust.md)・[0085](docs/decisions/0085-slides-deck-frame.md)・[0088](docs/decisions/0088-pptx-image-export.md)・[0089](docs/decisions/0089-pdf-print-frame.md)・[html-app](docs/features/html-app.md) の F40〜F44 が持つ（ここには写さない：書き写すと食い違う）。**フローのページ（F77）は、例外を増やさない**：画面では、**隔離の枠を使わない**（検査済みのデータを、React が文字として描く：[ADR-0090](docs/decisions/0090-flow-page-kind.md)）。**書き出した HTML（動く 1 枚の文書）に入るスクリプトは、固定の定数 1 つだけ**（AI の文字を含まない）で、**子ページは、データ（無害化済みの DOM）として入れる**。CSP の `<meta>` が、そのスクリプトの SHA-256 だけに、実行を許す（あとから足されたスクリプト・イベント属性は、動かない）。スクリプトは、見せるものを切り替えるだけで、文字を作らず、保存は `localStorage` のキー `rikai-html-theme`（外観の選び）1 つだけ・それ以外の保存・通信はない：[ADR-0093](docs/decisions/0093-flow-export-runtime.md)。**ボードのページ（F78〜F80）も、例外を増やさない**：画面では、**隔離の枠を使わず**（検査済みのデータを、React が文字として描く：[ADR-0095](docs/decisions/0095-board-page-kind.md)）、**画像は `assets/` のラスタ（png・jpg・gif・webp）だけで、SVG は受けない**（先頭のバイトで形式を決める）。画像の上の印の色・太さは、固定の表から引く。書き出した HTML に入るスクリプトは、固定の定数 1 つだけで、画像の `data:` は、画像の `<style>` の中にだけ置く：[ADR-0098](docs/decisions/0098-board-export.md) |
| N4 | **書き込む場所は、プロジェクト直下の `.rikai/` だけ**（スキルのインストールを除く）。トピックごとの変更は、ロックの下で、すべて成功するか、何も書かないかのどちらかにする。`.rikai/` は、既定で git に入れない。rikai が画面のエージェントのために書くもの（`.agent.json`・`.waiting-*`・`.claim.json`）も `.rikai/` の中（印はロック外で置くものがあり、`rev` は進めない）。**例外**：画面で選んだエージェント自身は、自分の置き場（`~/.claude` など）と一時フォルダに書く（pi は拡張の一時ファイル） |
| N5 | **利用者の環境に、追加の依存を要求しない**（2026-11-22 に、再開発〔Hono・React〕に合わせて変更。§8）：実行に要るのは **Node.js 22 以上だけ**（利用者側で `npm install` は要らない）。サーバー・CLI は、依存を含めて **1 つのファイルにバンドル**し、画面は、**ビルド済みの静的ファイル**を、`skills/rikai/` に同梱する（ビルド済みを、リポジトリにコミットする）。外部の画像・フォント・スクリプトを読み込まない。同梱する依存には、ライセンスを添える。オフラインで動く。開発側の依存は devDependencies（`app/package.json`）に限り、新しいものは、ライセンス・大きさ・保守状況を確かめてから足す |
| N6 | **資料・コメントを、ログ・文書・テストに残さない**：サーバーのログに、資料・コメントの中身を出さない。開発・検証には、作り物の内容を使う（利用者の実際の資料・コメントは使わない） |
| N7 | **データの形に版がある**：`meta.json` の `schema`（いまは 1。**HTML のページのあるトピックだけ 2**：[ADR-0080](docs/decisions/0080-schema-2.md)。**フローのページのあるトピックだけ 3**：[ADR-0090](docs/decisions/0090-flow-page-kind.md)。**ボードのページのあるトピックだけ 4**：[ADR-0095](docs/decisions/0095-board-page-kind.md)。**動画のあるボードのトピックだけ 5**：[ADR-0105](docs/decisions/0105-video-board-data.md)）。版のない古い形は、版 1 として読み、次の保存で版が入る。**このコードより新しい版（不正な値を含む）のトピックは、読み書きを 409 で断り、何も書き換えない**（古い rikai が、新しい形を壊さないため）。一覧には「新しい形式」の印を出す。形を変えるときは、版を上げて、古い形を読み替える処理を足す（[開発手順](docs/development.md#データの形を変えるとき)） |

## 5. 対象外

- Markdown のソースどうしの行単位の差分・ブロックの**移動**の追跡（移動したブロックは、「なくなった」と「追加」に見える）。
- AI が書いた **JavaScript を、画面の中で実行する資料**（隔離しない形）。隔離した枠（`html-app`）は、F28 で入れた。
- **複数人**での共同レビュー・ネットワーク越しの共有・クラウドへの保存。
- 資料の**手での直接編集**（コメントを介して AI が直す）。
- 画面のエージェント（F89〜F92）以外への MCP の公開・rikai 自身が API キーや提供元への接続を持つこと・アダプターやエージェントの自動の取得・Windows の画面のエージェント。
- ブラウザへ、**データごと**サーバーから押し出すこと（WebSocket は使わない。画面の更新は、SSE の「変わった」という通知だけを使う：F38）。

- **動画のあるボード（F82〜F88）で入れないもの**：波形・歌詞・並べ替え・タイムライン編集・4 分割・透過の重ね・動画の生成や再エンコード・費用表示・テイク 3 つ以上・H.264 の MP4／MOV（コマ数一定）以外の受け入れ・動画や音楽を含む書き出し。

## 6. 実装の状態

行ごとの状態・確認した範囲・未確認の範囲・凡例は、[docs/status.md](docs/status.md)。状態を書くのは、そこの表の「状態」列（上の機能の一覧の「状態」は、その列の**最初の語**だけの写し。括弧の中の e2e の回数・独立レビュー・利用者の承認・件数は、status.md だけに書く）。

## 7. 未決事項

決めてから実装する。決まったら、この表を更新して、判断の日付を添える。

決定・実装済みになった行は、[docs/decisions/user-decisions.md](docs/decisions/user-decisions.md#決定済みになった元の未決事項) へ移した。ここに残るのは、未決のものと、「やらない」と決めたもの。

| 項目 | 内容 |
| --- | --- |
| 他のエージェント | Claude Code・opencode 以外で、`poll` に近い待ち方（MCP・プラグイン・通知）を持つか。いまは「送りました」の合図だけ（opencode は、バックグラウンドの `poll` で自動再開することを確かめた：0.1.3。[ADR-0057](docs/decisions/0057-opencode-support.md)）。**0.1.11 で、標準出力を行ごとに読めるエージェント〔Monitor など〕向けに、`rikai watch` が入った**（F69。[ADR-0073](docs/decisions/0073-watch-cmd.md)。`poll` の置き換えではなく、追加の経路）。**実際の Claude Code の Monitor では、動作が未確認**（Node 製の親プロセスでだけ確認）・Windows は未確認 |
| 子ページの生成 | **やらない**（利用者の決定：2026-11-24）。いまは、AI が返信と同時に書く |
| 位置の手がかりの次の版・追従の強化など | **入れると決まっていた項目は、0.1.11 で、すべて入った**（利用者の決定：2026-11-29。「入れると決まっていて、まだ未実装のものを進めてください」。進捗メッセージ F68・自動の付け替え・要確認・孤児・手動の付け直し F70・幅と書体 F66・inline Markdown F67・`rikai watch` F69・質問の任意項目〔F10 の拡張〕・SKILL.md の運用の追記・重複語句の回帰テスト・`npx skills add` の調査〔下の「配布」〕。[状態は docs/status.md](docs/status.md#決定済み未実装)。2026-11-24 の「コメントの追従の強化：やらない」は、取り消し、**実装した**：[user-decisions](docs/decisions/user-decisions.md#決定済みになった元の未決事項)）。**見送り**：キーボード操作（利用者：「必要ないわ」） |
| 共有 | `.rikai/` をチームで共有する運用（`.gitignore` を消す）の、注意と補助を用意するか |
| 配布 | `npx`、各エージェントの公式のマーケットプレイス・ディレクトリへの公開（Anthropic のディレクトリへの提出など）。いまは、リポジトリから、各エージェントのプラグインとして入れる（F18）。**`npx skills add takemo101/rikai` の調査**（0.1.11。**実行していない：`vercel-labs/skills` v1.9.1〔コミット `e7fd0e9`・2026-11-27〕のソースを読んだだけ**）：`skills/rikai/SKILL.md`（フロントマターは `name`・`description` のみ）は、`skills/` の探索で見つかる・スキルのディレクトリ全体（`rikai.js`・`rikai-htmlapp-worker.js`・`public/`・`references/`）がコピーされる・`rikai.js` は `__dirname` 基準で `public/` を探す・置き場は project が `.agents/skills/rikai`（Claude Code は `.claude/skills/rikai` から symlink）・global が Claude Code `~/.claude/skills/rikai`・OpenCode `~/.config/opencode/skills/rikai`ほか。**ソースを読んだ限り、そのまま使える見込みが高い。ただし、実行していないので、未確認**（プロンプト・symlink 後の実行ビット・他のエージェントでの扱い・SKILL.md を YAML パーサーで実際に解析すること）。レイアウトの変更は不要。**`npx skills add` は README に載せない（実行して確かめてから：利用者の決定 2026-11-29）**。詳細：[docs/verification.md](docs/verification.md) |
| コメントの並べ方（案 B） | **やらない**（利用者の決定：2026-11-24）。カードを、本文の対象と同じ高さの右側に並べる案（Google ドキュメント型）は、入れない（F22 の番号・光り・強調は、そのまま） |
| 対応する環境 | Windows・Linux・Safari・Firefox の確認 |

## 8. 利用者の判断

- [利用者の決定](docs/decisions/user-decisions.md)：日付つきの表（利用者の依頼・指摘・選択）。
- [AI の設計の判断（ADR）](docs/decisions/README.md)：理由・採らなかった案。1 判断 1 ファイル。
