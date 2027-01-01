# 決定の記録

[SPEC.md](../../SPEC.md) の §8「利用者の判断」の置き場。

- [利用者の決定](user-decisions.md)：日付つきの表（利用者の依頼・指摘・選択）と、決定済みになった、もとの未決事項。
- **ADR（設計の判断）**：AI の設計の判断（理由・採らなかった案・判断の範囲）。**1 判断 1 ファイル**（`NNNN-<題>.md`。番号は、足した順）。1 つの行に複数の判断が入っているものは、分けずに 1 ファイルにした。もとは SPEC.md の §8 の表の行で、文言は、そのまま移した（日付・版・RIK の番号を含む）。

## ADR の足し方

1. 次の番号で `docs/decisions/NNNN-<英小文字とハイフンの題>.md` を作る。先頭に、`# ADR-NNNN 題`・日付・関連の機能（`docs/features/` の F-ID の見出しへのリンク）・決定の元（利用者の決定）を書く。本文には、**何を決めたか・理由・採らなかった案**を書く。
2. 下の一覧に、1 行足す。[利用者の決定](user-decisions.md) の表の、元になった行の右の列にも、結ぶ。
3. 後から覆す判断は、書き換えず、新しい ADR を足して、古い ADR の先頭に「→ NNNN で変更」と書く。

## 一覧

| ADR | 日付 | 題 | 関連の機能 |
| --- | --- | --- | --- |
| [0001](0001-data-schema-version.md) | 2026-11-21 | データの形の版は meta.json にだけ持つ | — |
| [0002](0002-version-diff-by-block.md) | 2026-11-21 | 版の差分は、ブロックの対応づけから作る | [F11](../features/versions.md#f11-資料は版で残る) |
| [0003](0003-progress-counts-only.md) | 2026-11-21 | 理解の進み具合は、数だけを見せる | [F21](../features/threads.md#f21-理解の進み具合を数で見られる) |
| [0004](0004-split-server-into-lib.md) | 2026-11-21 | rikai.js を責務ごとに lib へ分ける | — |
| [0005](0005-plugin-root-at-repo-root.md) | 2026-11-21 | プラグインのルートは、リポジトリのルートにする | [F18](../features/ai-commands.md#f18-エージェントのスキルとして使える) |
| [0006](0006-skill-frontmatter.md) | 2026-11-21 | SKILL.md の frontmatter を絞る | [F18](../features/ai-commands.md#f18-エージェントのスキルとして使える) |
| [0007](0007-plugin-update-by-version.md) | 2026-11-21 | プラグインの更新は、版で管理する | [F18](../features/ai-commands.md#f18-エージェントのスキルとして使える) |
| [0008](0008-distribute-built-artifacts.md) | 2026-11-22 | 成果物を skills/rikai/ にコミットして配る | — |
| [0009](0009-node-22-floor.md) | 2026-11-22 | Node の下限を 20 から 22 に変える | — |
| [0010](0010-react-ui-migration.md) | 2026-11-23 | 画面を React に切り替えた | — |
| [0011](0011-design-rebuild-0-16.md) | 2026-11-23 | 画面のデザインを作り直した | [F22](../features/appearance.md#f22-コメントと本文の位置が分かる)・[F23](../features/appearance.md#f23-画面の広さを変えられる)・[F33](../features/appearance.md#f33-落ち着いた見た目と過去のコメントの整理)・[F35](../features/appearance.md#f35-コメントと本文の対象を線で結ぶ) |
| [0012](0012-same-row-comments.md) | 2026-11-23 | 同じ行の複数のコメントの見せ方 | [F22](../features/appearance.md#f22-コメントと本文の位置が分かる)・[F35](../features/appearance.md#f35-コメントと本文の対象を線で結ぶ) |
| [0013](0013-appearance-modes.md) | 2026-11-23 | 外観のモード（ライト・ダーク・システム）の方式 | [F36](../features/appearance.md#f36-外観のモードを選べる) |
| [0014](0014-narrow-window-panel.md) | 2026-11-23 | 狭い窓で右パネルの幅を自動で狭くする | [F23](../features/appearance.md#f23-画面の広さを変えられる) |
| [0015](0015-zoom-image-and-diagram.md) | 2026-11-23 | 本文の画像・図の拡大の方式 | [F37](../features/zoom.md#f37-本文の画像と図を拡大表示できる) |
| [0016](0016-sse-updates.md) | 2026-11-23 | 画面の更新を SSE にした | [F38](../features/turn-notify.md#f38-画面の更新はサーバーの通知で届く) |
| [0017](0017-turn-indicator.md) | 2026-11-23 | 「いま、誰の番か」の表示 | [F39](../features/turn-notify.md#f39-いま誰の番かが一目で分かる) |
| [0018](0018-your-turn-rule.md) | 2026-11-23 | 「あなたの番」の条件 | [F39](../features/turn-notify.md#f39-いま誰の番かが一目で分かる) |
| [0019](0019-htmlapp-bridge.md) | 2026-11-23 | html-app の橋（段階 1） | [F40](../features/html-app.md#f40-html-app-の枠と画面をつなぐ橋) |
| [0020](0020-color-supply-opt-in.md) | 2026-11-23 | 配色の供給をオプトインにした | [F40](../features/html-app.md#f40-html-app-の枠と画面をつなぐ橋) |
| [0021](0021-color-match-by-bridge-names.md) | 2026-11-23 | 配色の対応の判定を、橋が配る名前に絞った | [F40](../features/html-app.md#f40-html-app-の枠と画面をつなぐ橋) |
| [0022](0022-browser-notifications.md) | 2026-11-23 | ブラウザの通知にした | [F41](../features/turn-notify.md#f41-確認すべきイベントをブラウザの通知で知らせる) |
| [0023](0023-region-image-frame-box.md) | 2026-11-23 | 範囲選択の画像で、枠を「枠の箱」に置き換えた | [F25](../features/region-element.md#f25-本文の好きな範囲を選んでコメントできる) |
| [0024](0024-htmlapp-writeback.md) | 2026-11-23 | html-app の書き戻し（段階 2） | [F42](../features/html-app.md#f42-html-app-の枠から下書きのコメントを作れる) |
| [0025](0025-reveal-invisible-chars.md) | 2026-11-23 | 枠から来た見えない文字は、見える形にした | [F42](../features/html-app.md#f42-html-app-の枠から下書きのコメントを作れる) |
| [0026](0026-notification-icon-png.md) | 2026-11-23 | 通知の icon を PNG の data: にした | [F41](../features/turn-notify.md#f41-確認すべきイベントをブラウザの通知で知らせる) |
| [0027](0027-focus-view.md) | 2026-11-23 | 個別表示にした | [F37](../features/zoom.md#f37-本文の画像と図を拡大表示できる)・[F43](../features/zoom.md#f43-個別表示でコメントする) |
| [0028](0028-focus-frame-width-default.md) | 2026-11-23 | 個別表示の枠の幅の既定を、本文に揃えた | [F43](../features/zoom.md#f43-個別表示でコメントする) |
| [0029](0029-reveal-zwj-exception.md) | 2026-11-24 | reveal の例外（キーキャップ・絵文字の間の ZWJ） | [F42](../features/html-app.md#f42-html-app-の枠から下書きのコメントを作れる)・[F43](../features/zoom.md#f43-個別表示でコメントする) |
| [0030](0030-compare-versions-design.md) | 2026-11-24 | 版を並べて比べる（F44）の設計 | [F44](../features/versions.md#f44-版を並べて比べる) |
| [0031](0031-compare-restore-on-close.md) | 2026-11-24 | 比べる画面を閉じるときの復元 | [F44](../features/versions.md#f44-版を並べて比べる) |
| [0032](0032-stdin-eagain.md) | 2026-11-24 | 大きな標準入力の EAGAIN の修正 | [F1](../features/ai-commands.md#f1-トピックを作れる)・[F8](../features/ai-commands.md#f8-ai-が-1-回の入力で返信と修正を反映できる) |
| [0033](0033-compare-new-version-arrives.md) | 2026-11-24 | 比べている間に新しい版が届いたとき | [F44](../features/versions.md#f44-版を並べて比べる) |
| [0034](0034-read-stdin-module.md) | 2026-11-24 | readStdin を cli/stdin.ts に切り出した | — |
| [0035](0035-framemeta-data-shape.md) | 2026-11-24 | データの形の拡張（frameMeta） | [F45](../features/html-app.md#f45-枠から取った情報を情報の行にする) |
| [0036](0036-framemeta-design.md) | 2026-11-24 | F45 の設計 | [F45](../features/html-app.md#f45-枠から取った情報を情報の行にする) |
| [0037](0037-framemeta-only-comment.md) | 2026-11-24 | 本文が空で frameMeta だけのコメント | [F45](../features/html-app.md#f45-枠から取った情報を情報の行にする) |
| [0038](0038-notify-all-topics-design.md) | 2026-11-24 | F46（ほかのトピックの通知）の設計 | [F46](../features/turn-notify.md#f46-ほかのトピックの新着も通知する) |
| [0039](0039-fresh-id-cap.md) | 2026-11-24 | 一覧の fresh の上限 | [F46](../features/turn-notify.md#f46-ほかのトピックの新着も通知する) |
| [0040](0040-version-switch-keeps-draft.md) | 2026-11-24 | 版の切り替えで、書きかけのコメントを閉じない | [F11](../features/versions.md#f11-資料は版で残る)・[F39](../features/turn-notify.md#f39-いま誰の番かが一目で分かる) |
| [0041](0041-phase2-infra.md) | 2026-11-24 | 整理フェーズ ②（インフラ）の判断 | [F47](../features/ui-cleanup.md#f47-小さな-ui-の直し) |
| [0042](0042-status-words-table.md) | 2026-11-24 | 状態の言葉の表 | [F48](../features/ui-cleanup.md#f48-名前と状態の言葉と上のバーの整理) |
| [0043](0043-phase3a-review-fixes.md) | 2026-11-24 | 整理フェーズ ③a のレビューの指摘への対応 | [F48](../features/ui-cleanup.md#f48-名前と状態の言葉と上のバーの整理) |
| [0044](0044-phase3c-dedupe.md) | 2026-11-24 | 整理フェーズ ③c：コードの土台の整理 | — |
| [0045](0045-attachment-lightbox-view-only.md) | 2026-11-24 | 添付の拡大表示を、ドックなし・見るだけにした | [F49](../features/ui-cleanup.md#f49-拡大表示の統一と上のバーの切り替え) |
| [0046](0046-phase3b-review-fixes.md) | 2026-11-24 | 整理フェーズ ③b のレビューの指摘への対応 | [F49](../features/ui-cleanup.md#f49-拡大表示の統一と上のバーの切り替え) |
| [0047](0047-phase4a-structure.md) | 2026-11-24 | 整理フェーズ ④a：構造の整理 | — |
| [0048](0048-phase4b-appbridge-split.md) | 2026-11-24 | 整理フェーズ ④b：appBridge の分割 | [F40](../features/html-app.md#f40-html-app-の枠と画面をつなぐ橋) |
| [0049](0049-phase4c-folders.md) | 2026-11-24 | 整理フェーズ ④c：フォルダ化 | [F44](../features/versions.md#f44-版を並べて比べる)・[F43](../features/zoom.md#f43-個別表示でコメントする)・[F28](../features/html-app.md#f28-資料に実行できる枠-html-app-を書ける) |
| [0050](0050-save-markdown.md) | 2026-11-24 | Markdown を保存の仕様と設計 | [F50](../features/versions.md#f50-markdown-を保存) |
| [0051](0051-save-markdown-icon-only.md) | 2026-11-24 | 「Markdown を保存」を、常にアイコンだけにした | [F50](../features/versions.md#f50-markdown-を保存) |
| [0052](0052-compare-sticky-head-offset.md) | 2026-11-24 | 並べて比べる画面の版の見出しの固定位置を、容器の余白の分だけ負にして、変数で共有した | [F44](../features/versions.md#f44-版を並べて比べる) |
| [0053](0053-skill-split.md) | 2026-11-24 | 整理フェーズ ⑤b：SKILL.md を、本体と補助ファイルに分けた | [F18](../features/ai-commands.md#f18-エージェントのスキルとして使える)・[F20](../features/ai-commands.md#f20-理解を確かめる返信を求める) |
| [0054](0054-card-lighten.md) | 2026-11-24 | 右パネルのカードの軽量化（P5）：返信欄を畳む・札を外す・字と押す領域 | [F51](../features/threads.md#f51-右パネルのカードを軽くする)・[F45](../features/html-app.md#f45-枠から取った情報を情報の行にする) |
| [0055](0055-drawio-block.md) | 2026-11-24 | draw.io の図（`drawio` コードブロック）：公式ビューアを使わず、自前で XML → SVG に描く | [F52](../features/doc-format.md#f52-資料に-drawio-の図を埋め込める)・[F37](../features/zoom.md#f37-本文の画像と図を拡大表示できる)・[F43](../features/zoom.md#f43-個別表示でコメントする) |
| [0056](0056-version-and-help.md) | 2026-11-24 | バージョン表示と `--help`：版はビルド時に埋め込み、ヘルプは 1 か所のデータから描く | [F53](../features/ai-commands.md#f53-バージョンとヘルプを見られる) |
| [0057](0057-opencode-support.md) | 2026-11-24 | opencode 対応：プラグインは作らず、スキルだけにした。待ち受けは、SKILL.md で `run_in_background` の有無を分けた | [F18](../features/ai-commands.md#f18-エージェントのスキルとして使える)・[F19](../features/ai-commands.md#f19-待ち方をエージェントに合わせる) |
| [0058](0058-closed-topic-readonly.md) | 2026-11-25 | 終了したトピックは、全面の終了画面をやめて、閲覧専用で見られるようにした | [F54](../features/topics-pages.md#f54-終了したトピックを閲覧専用で見られる)・[F16](../features/topics-pages.md#f16-レビューを終えられる)・[F34](../features/topics-pages.md#f34-終了の確認は画面のダイアログで行う) |
| [0059](0059-focus-links.md) | 2026-11-25 | 拡大表示にも関連の線を引く：共用部品・`ui.links` の共有・760px 未満は引かない。見本のデータの問題の記録 | [F55](../features/zoom.md#f55-拡大表示でも関連の線で結ぶ)・[F35](../features/appearance.md#f35-コメントと本文の対象を線で結ぶ)・[F43](../features/zoom.md#f43-個別表示でコメントする) |
| [0060](0060-hide-region-boxes.md) | 2026-11-25 | 範囲の枠を一括で隠せるようにした。html-app の見出しの注意文は、見える文字をやめ、`title`・`aria-label` に残した（隠す対象と状態名は、[0061](0061-hide-all-marks.md) で変更） | [F56](../features/region-element.md#f56-コメントの印を隠せる)・[F31](../features/region-element.md#f31-範囲の枠の調整と添付画像の拡大)・[F28](../features/html-app.md#f28-資料に実行できる枠-html-app-を書ける)・[F43](../features/zoom.md#f43-個別表示でコメントする)・[F55](../features/zoom.md#f55-拡大表示でも関連の線で結ぶ) |
| [0061](0061-hide-all-marks.md) | 2026-11-25 | 隠すモードを、範囲の枠だけから、コメントの印すべてに広げた。拡大表示の html-app の番号の丸を、画像・図と同じ規則にした（ADR-0060 の一部を変更） | [F56](../features/region-element.md#f56-コメントの印を隠せる)・[F43](../features/zoom.md#f43-個別表示でコメントする)・[F55](../features/zoom.md#f55-拡大表示でも関連の線で結ぶ) |
| [0062](0062-math-katex.md) | 2026-11-26 | 数式は KaTeX（0.18）で、GitHub と同じ 3 種類の書き方に対応する。HTML のまま拡大し、元の TeX を本文の文字として持つ | [F57](../features/doc-format.md#f57-資料に数式を書ける)・[F37](../features/zoom.md#f37-本文の画像と図を拡大表示できる)・[F43](../features/zoom.md#f43-個別表示でコメントする)・[F25](../features/region-element.md#f25-本文の好きな範囲を選んでコメントできる) |
| [0063](0063-alerts-and-tasklist.md) | 2026-11-26 | アラート（注意書き）とタスクリストは、`input` を許可せず、題を DOM に入れずに描く | [F58](../features/doc-format.md#f58-資料に注意書きとタスクリストを書ける) |
| [0064](0064-svg-fit.md) | 2026-11-27 | インライン SVG を、本文の横幅に応じて伸縮させる：`viewBox` の補完と、範囲の画像の修正 | [F59](../features/doc-format.md#f59-インライン-svg-は本文の幅に応じて縮む)・[F37](../features/zoom.md#f37-本文の画像と図を拡大表示できる)・[F25](../features/region-element.md#f25-本文の好きな範囲を選んでコメントできる) |
| [0065](0065-undo-delete.md) | 2026-11-29 | 削除の「元に戻す」は、サーバーの記録と `restore` で行う（画面での遅延削除は採らない） | [F60](../features/comments.md#f60-削除を元に戻せる)・[F54](../features/topics-pages.md#f54-終了したトピックを閲覧専用で見られる) |
| [0066](0066-outline-toc.md) | 2026-11-29 | 見出しの目次は、本文の DOM から集める。件数は未解決のスレッドを数え、印を隠しても出す | [F61](../features/topics-pages.md#f61-見出しの目次)・[F56](../features/region-element.md#f56-コメントの印を隠せる) |
| [0067](0067-where-ref.md) | 2026-11-29 | 位置の手がかり（`where`）は、出力にだけ足し、保存しない。`marked` の `Lexer` を画面と同じ設定で使う | [F63](../features/ai-commands.md#f63-コメントの位置の手がかりwhere) |
| [0068](0068-stable-port.md) | 2026-11-29 | サーバーのポートを、プロジェクトのルートから決める（20000〜32767・8 候補・最後は OS の空き）。合言葉は毎回作る | [F64](../features/ai-commands.md#f64-プロジェクトごとの決まったポート) |
| [0069](0069-density-strip.md) | 2026-11-29 | 密度ストリップの「出さない条件」は、窓幅でなく、本文の右の空きの測定で決める | [F65](../features/appearance.md#f65-コメントの位置の概観密度ストリップ)・[F56](../features/region-element.md#f56-コメントの印を隠せる) |
| [0070](0070-skill-eval.md) | 2026-11-29 | SKILL.md の評価（eval）は、開発側だけに置く。実行は手動・本物の `cmdApply` で採点する（F-ID なし） | [F18](../features/ai-commands.md#f18-エージェントのスキルとして使える)・[ADR-0053](0053-skill-split.md) |
| [0071](0071-ux-polish-0110.md) | 2026-11-29 | 0.1.9 の機能の UI/UX 改善：「元に戻す」は削除した場所の帯に・目次の H1 を省く・件数の札はボタン・再起動後の案内は画面側の文言（F60〜F65・F54 の仕様を直す） | [F60](../features/comments.md#f60-削除を元に戻せる)・[F61](../features/topics-pages.md#f61-見出しの目次)・[F62](../features/comments.md#f62-クイックラベル)・[F64](../features/ai-commands.md#f64-プロジェクトごとの決まったポート)・[F65](../features/appearance.md#f65-コメントの位置の概観密度ストリップ)・[F54](../features/topics-pages.md#f54-終了したトピックを閲覧専用で見られる) |
| [0072](0072-progress-msg.md) | 2026-11-29 | AI の進捗メッセージは、保存せず、既存の SSE の `changed` と `aiNote` で届ける。HTTP の入口・60 字・700px 以下では見える進捗を出さない | [F68](../features/ai-commands.md#f68-ai-の進捗メッセージrikai-progress)・[F56](../features/region-element.md#f56-コメントの印を隠せる) |
| [0073](0073-watch-cmd.md) | 2026-11-29 | `rikai watch`：`poll` の置き換えではなく、消費の印を足さない追加の経路。`event`・`closed` は返信後・ハートビートなし・親の死亡検知はパイプのときだけ | [F69](../features/ai-commands.md#f69-起動したまま新着を受け取るrikai-watch)・[F7](../features/ai-commands.md#f7-ai-が届いたものを読める)・[F19](../features/ai-commands.md#f19-待ち方をエージェントに合わせる) |
| [0074](0074-inline-markdown.md) | 2026-11-29 | コメント本文の inline Markdown は、木にして `createElement` で描く（許可は 5 要素・リンクは `http(s)`・`mailto`・5000 字まで・`_` を斜体にしない）。SPEC N3 の言い換え | [F67](../features/comments.md#f67-コメント本文の-inline-markdown) |
| [0075](0075-view-prefs.md) | 2026-11-29 | 本文の見え方（幅・書体・文字サイズ）は、`data-view-*` と CSS で決め、書体はシステムのフォントだけにする | [F66](../features/appearance.md#f66-本文の幅書体文字サイズを選べる)・[F36](../features/appearance.md#f36-外観のモードを選べる) |
| [0076](0076-reanchor-design.md) | 2026-11-29 | コメントの位置の付け替えは、保存せず再計算する。迷うものは自動にしない。手動の付け直しだけが `anchor` を書き換える（`Thread.version`・`reanchor`・CSS Highlight API） | [F70](../features/versions.md#f70-コメントの位置を近い文へ付け替える自動の付け替え要確認孤児手動の付け直し)・[F12](../features/versions.md#f12-コメントは版が変わっても位置が追従する) |
| [0077](0077-write-discipline-test.md) | 2026-11-29 | 書き込みの許可リストを、テストで固定する（閲覧では、書かない）（F-ID なし） | [F54](../features/topics-pages.md#f54-終了したトピックを閲覧専用で見られる)・[ADR-0076](0076-reanchor-design.md) |
| [0078](0078-html-export.md) | 2026-11-30 | 「HTML を保存」：本文を `mdToFragment` で作り直し、CSS は要素に当たる規則だけを取り、図はライトとダークの両方を描き、親に制限 CSP と枠の meta CSP を置き、書き出した文字列を検査してから書き出す | [F71](../features/versions.md#f71-html-を保存)・[F50](../features/versions.md#f50-markdown-を保存)・[F28](../features/html-app.md#f28-資料に実行できる枠-html-app-を書ける) |
| [0079](0079-html-page-isolated-frame.md) | 2026-12-02 | HTML ページは、隔離した枠（`sandbox="allow-scripts"` ＋ `APP_CSP`）に入れる：親の DOM・Shadow DOM・サーバーでの解析は採らず、位置づけの計算は親、強調と矩形は枠の橋が担う | [F72](../features/html-page.md)・[F28](../features/html-app.md#f28-資料に実行できる枠-html-app-を書ける)・[F71](../features/versions.md#f71-html-を保存) |
| [0080](0080-schema-2.md) | 2026-12-02 | `SCHEMA` 2：HTML ページのあるトピックだけ版 2 で保存し、Markdown のトピックは版 1 のまま。古い rikai は 409 で断る | [F72](../features/html-page.md)・[ADR-0079](0079-html-page-isolated-frame.md) |
| [0081](0081-html-page-comments-on-text-model.md) | 2026-12-02 | HTML ページのコメントは、枠の文字を 1 本の文字列にして、親が既存の `locateQuote`・`locateBlock` で位置を決める：強調は CSS Custom Highlight API・枠の DOM は書き換えない・矩形は枠の座標で持つ | [F72](../features/html-page.md)・[F70](../features/versions.md#f70-コメントの位置を近い文へ付け替える自動の付け替え要確認孤児手動の付け直し)・[ADR-0079](0079-html-page-isolated-frame.md) |
| [0082](0082-page-selection-trust.md) | 2026-12-02 | 枠の中の選択の信頼：橋は、利用者の操作（`isTrusted`）のあとの選択だけを送り、親は、枠にフォーカスがないときの `selection` を捨てる。利用者の操作のあとに、資料の JS が偽造した選択は、防げない | [F72](../features/html-page.md)・[F42](../features/html-app.md#f42-html-app-の枠から下書きのコメントを作れる)・[ADR-0079](0079-html-page-isolated-frame.md) |
| [0083](0083-html-page-standalone-export.md) | 2026-12-02 | HTML ページの書き出しは「ページそのもの」だけにする：隔離を CSP の `<meta>` に置き換える（`sandbox`・`frame-ancestors` は `<meta>` で効かない）・外観のスクリプトは `<head>` の先頭付近・`<meta refresh>`・`<base>`・`<link>`・`<script src>` は書き出さない。隔離した枠の書き出しは廃止した（利用者の決定：「隔離でのダウンロード必要ない」） | [F72](../features/html-page.md#s6-の続きページそのものの書き出し021入った)・[F71](../features/versions.md#f71-html-を保存)・[ADR-0079](0079-html-page-isolated-frame.md) |
| [0084](0084-allow-prerender-get.md) | 2026-12-03 | `<link rel=prerender>` の外への `GET` を、許容する（`APP_CSP` は変えない）。理由：枠から読めるのは資料の内容だけで、合言葉・コメント・`.rikai/` のほかのデータは読めない・AI が敵対的な資料を書く場合だけ・JS が作る `<link>` は止められないので、静的なものを除いても完全には塞げない。SPEC N3 の例外に明記（利用者の決定：「許容でもいいんじゃない」） | [F28](../features/html-app.md#f28-資料に実行できる枠-html-app-を書ける)・[F72](../features/html-page.md)・[ADR-0083](0083-html-page-standalone-export.md) |
| [0085](0085-slides-deck-frame.md) | 2026-12-12 | **→ 「通常｜スライド」の切り替えと、動き（段階表示・アニメーション）は、廃止・削除した（変更の記録：2026-12-12・0.3.0）**。当時の判断：スライドは、同じ枠を `?deck=1` で作り直して見せる：橋は 1 本（`deck:false` の出力はバイト一致：凍結ハッシュのテスト）・枠は 1920×1080 固定で縮める・`pageFit` は使わない・サムネイルは枠に撮らせる（同期の 1 タスク・1500 要素超はカード） | [F73](../features/slides.md)・[F72](../features/html-page.md)・[ADR-0079](0079-html-page-isolated-frame.md) |
| [0086](0086-slide-anchor-labels.md) | 2026-12-12 | スライド全体を指すコメントは、アンカーに `slide`（`{id, n?, title?}`）を足して持つ：ラベルは普通のコメント（文が本文）・`SCHEMA` は上げない・位置は索引から導く・サーバーでも冪等（Q7）・スライド全体を指すものに付け直しは出さない | [F73](../features/slides.md)・[F62](../features/comments.md#f62-クイックラベル)・[ADR-0080](0080-schema-2.md) |
| [0087](0087-max-view.md) | 2026-12-12 | 最大表示（全ページ）：CSS のクラスで列を上書きし、欄は `position: fixed` で本文の上に重ねる（本文の幅は変わらない）・保存しない・層を決める・浮かぶ入力カード・狭い窓（≤560px）では「表示」のメニューの中に置く | [F74](../features/appearance.md#f74-最大表示)・[F73](../features/slides.md)・[F56](../features/region-element.md#f56-コメントの印を隠せる) |
| [0088](0088-pptx-image-export.md) | 2026-12-12 | **→ 方式は、ハイブリッド 1 つに一本化した（変更の記録：2026-12-12・0.3.0。画像のみの方式と選択のメニューは削除）**。当時の判断：「PowerPoint で保存」：1 枚 1 枚を 1920×1080 の画像にして PPTX に入れる（画像方式。編集できる PPTX は採らない）・画像は枠に撮らせる（`thumb-req` に `size`）・失敗したらファイルを作らない・zip は TS 版と `ZIP_SOURCE` のバイト一致の試験で固定・同一性は `id` と外観（`hash` は load 直後に変わる） | F75（[slides.md](../features/slides.md#f75-powerpoint-で保存)）・[ADR-0085](0085-slides-deck-frame.md) |
| [0089](0089-pdf-print-frame.md) | 2026-12-12 | 「PDF で保存」：ブラウザの印刷の画面を使う（直接生成しない：サーバー側 PDF は N5 に反する・画像だけの PDF は文字が選べない）・使い捨ての印刷の枠（`allow-scripts allow-modals`・サーバーの定数の文書 `/appframe/print`）・**資料の JS を印刷の枠に入れない**（取り除き＋fail-closed の再検査：独立レビュー F-1 への対応）・段ごとの見張り | F76（[slides.md](../features/slides.md#f76-pdf-で保存)）・[ADR-0085](0085-slides-deck-frame.md)・[ADR-0088](0088-pptx-image-export.md) |
| [0090](0090-flow-page-kind.md) | 2026-12-15 | フローは、新しいページの種類 `flow`：原本は版ごとの JSON（`vN.flow.json`・AI は座標を書かない）・`SCHEMA` 3（flow のページのあるトピックだけ。古い rikai は 409）・種類の分岐は `never` の網羅・**隔離の枠を使わない**（検査済みのデータを、React が文字として描く。N3 の例外を増やさない） | F77（[flow.md](../features/flow.md)）・[ADR-0079](0079-html-page-isolated-frame.md)・[ADR-0080](0080-schema-2.md) |
| [0091](0091-flow-layout-dagre.md) | 2026-12-15 | フローの配置は `@dagrejs/dagre`（動的 import の chunk）：入力を `id` 順に正規化・前の配置との平行移動をそろえる・カードと線の札は固定の大きさ。**版をまたぐ安定は完全でない**（実測の表）。採らなかった案：ELK・自前の配置・前の版の順で入力・AI の座標のヒント | F77（[flow.md](../features/flow.md#52-自動配置adr-0091)）・[ADR-0090](0090-flow-page-kind.md) |
| [0092](0092-flow-anchor.md) | 2026-12-15 | フローのコメントは、アンカーに `flow`（`{kind: card\|edge, id, …}`）を足して持つ：位置は `id`・版の追従は `locateFlow`（`id` → 題・端点 → 近さ → 位置なし）・線の導く ID・`apply` が手がかりを付ける・`flow[]` の出力・ラベルを流用しない・手動の付け直しは出さない | F77（[flow.md](../features/flow.md#6-コメント)）・[ADR-0086](0086-slide-anchor-labels.md)・[ADR-0090](0090-flow-page-kind.md) |
| [0093](0093-flow-export-runtime.md) | 2026-12-15 | フローの HTML の書き出しは、**固定の定数スクリプト 1 つ＋子ページを書き出し時に埋め込む**（動く 1 枚の文書）：CSP の `script-src` はそのハッシュだけ・検査は完全一致＋禁止の表＋`PURIFY` の再実行・子ページは DOM として入れる・見た目は `flow.css` を `?raw` で共有・パリティ試験。採らなかった案：スクリプトなしのまま・子ページを別ファイル・画面で見るだけ。**ADR-0090 の FL4 の「スクリプトなし」を変更した** | F77（[flow.md](../features/flow.md#8-書き出し)）・[ADR-0090](0090-flow-page-kind.md)・[ADR-0083](0083-html-page-standalone-export.md) |
| [0094](0094-flow-detail-modal.md) | 2026-12-15 | フローの詳細は、帯でなく**「1 行の操作帯（`FlowStrip`）＋モーダル（`FlowModal`）」**にする（選ぶ〔1 回〕と詳細を見る〔もう一度・ダブルクリック・「詳細を見る」・一覧でもう一度〕を分ける・Esc は `escape.ts` の 2.5 段）・**ホイールは移動**（Ctrl／⌘＋ホイールが拡大縮小）・**向きの既定を `TB`** に・配色はライト・ダーク別設計。採らなかった案：帯のまま高さを変える・右の面を広げる・折り返し・画面の向きの切り替え | F77（[flow.md](../features/flow.md#53-線拡大縮小密度)）・[ADR-0091](0091-flow-layout-dagre.md)・[ADR-0093](0093-flow-export-runtime.md) |
| [0095](0095-board-page-kind.md) | 2026-12-17 | ボードは、新しいページの種類 `board`：原本は版ごとの JSON（`vN.board.json`）・`SCHEMA` 4（ボードのページのあるトピックだけ。古い rikai は 409）・画像は `assets/` のラスタだけ（SVG は受けない）・`asset`（寸法・ハッシュ・画像の版）はサーバーが求め、同じ名前の中身の変更は 400・**隔離の枠を使わない**。採らなかった案：SVG を受ける・PNG に直す入口・`SCHEMA` を上げない・`realpath` の検査（到達できず削除） | F78（[board.md](../features/board.md#f78-ストーリーボードページの種別-board表示コメント)）・[ADR-0090](0090-flow-page-kind.md)・[ADR-0080](0080-schema-2.md) |
| [0096](0096-board-marks-anchor.md) | 2026-12-17 | 書き込みの印は、アンカーに `board`（`frame`＋`marks`）を足し、画像の左上を原点とする正規化の座標で持つ：上限（1 コメント 12・256 点・ペン 64 点・同じ画像に 60 本は `mutate` の中で数える）・ペンは画面が間引く・印の付け先は画像の名前・`rect` を使わない・`marks` API で未送信の印を置き換える・サーバーが手がかりを付け直す・`reanchor` は拒否 | F79（[board.md](../features/board.md#f79-ボードへの書き込み印送る画像の合成)）・[ADR-0092](0092-flow-anchor.md)・[ADR-0095](0095-board-page-kind.md) |
| [0097](0097-board-composite-image.md) | 2026-12-17 | 送る画像は、ブラウザの canvas で合成して `attach` で保存する（サーバーは画像を扱わない）：印の形は `d` を `Path2D` に渡して画面と共有・失敗は黙って落とさず「この画像なしで送る」を選ばせる・見せたプレビューがそのまま送られる（`data:`）・`submit` の `boards[]` は名前と紐づけだけを検査し、人の印だけが対象 | F79（[board.md](../features/board.md#3-送る画像adr-0097)）・[ADR-0096](0096-board-marks-anchor.md) |
| [0098](0098-board-export.md) | 2026-12-17 | ボードの書き出し：JSON（原本と同じ文字）＋HTML（読むだけ：グリッド・ストリップ・「大きく見る」）・**画像を `<style>` のクラスに 1 回だけ**（CSS の変数にしない）・60MB の上限は `ExportError`・audit は `<main>` を作り直して完全一致・**比較を入れない**（HTML が約 2 倍になる）・画面と `board.css` を共有 | F80（[board.md](../features/board.md#f80-ボードの書き出し)）・[ADR-0093](0093-flow-export-runtime.md) |
| [0099](0099-board-labels.md) | 2026-12-17 | ボードのラベル（わかった／わからない）は、「コメント＋解決」の変種：スライドの `LABELS` を流用しない・「わかった」は作ってすぐ解決・サーバーの重複判定は解決済みでも同じスレッド・`ok` を件数に入れない・画像の名前を鍵にする・「わかった」は直さず、返信は一言 | F78（[board.md](../features/board.md#6-コメント)）・[ADR-0086](0086-slide-anchor-labels.md)・[ADR-0092](0092-flow-anchor.md) |
| [0100](0100-pptx-google-fonts.md) | 2026-12-17 | PowerPoint の書体は選べるようにする（既定は「ページのまま」）：「Google スライド向け」は書体の名前と箱の余裕だけを変える・案 2（置き換えの表）は採らない・Google スライドでの結果は未確認 | [F75](../features/slides.md#f75-powerpoint-で保存) |
| [0101](0101-board-pen-pressure.md) | 2026-12-17 | ボードのペンの筆圧：ペンの印だけの任意の `pressures`（`SCHEMA` は上げない）・塗りの輪郭 1 本の `<path>`・AI には筆圧を出さない・パームはペンの線の間だけ無視する・実機は未確認 | [F81](../features/board.md#f81-ペンタブレット筆圧での書き込み) |
| [0102](0102-board-caption-height.md) | 2026-12-18 | ボードの説明欄の高さ：仕切りの部品をスライドの解説欄と共通にする・値は px で別の項目（`boardCapH`）・変えていなければ CSS のまま・書き出しには入れない | [F78 の 5.5](../features/board.md#55-説明欄の高さ) |
| [0103](0103-pptx-box-slack.md) | 2026-12-18 | PowerPoint の箱の余裕は、書体の選びと独立に、いつも足す（`fs`×2＋行の幅×0.35）：隣の箱の手前で止める（接した隣には、最小の余裕まで食い込む）・`wrap="none"` は変えない・`spAutoFit` は足さない | [F75](../features/slides.md#f75-powerpoint-で保存) |
| [0104](0104-board-caption-type.md) | 2026-12-18 | ボードの説明欄の文字の組みを、スライドの解説欄に合わせる（15px・行間 1.8・段落の間 0.4em・42em・左右 16px）：メモは説明のあとの 1 行・既定の高さを 168px（≤560px は 124px）に上げる・書き出しの説明欄も同じ見た目になる | [F78](../features/board.md#f78-ストーリーボードページの種別-board表示コメント) |
| [0105](0105-video-board-data.md) | 2026-12-26 | **→ 0117 で廃止**。動画は新しい種別にせず、ボードを広げる（`SCHEMA` 5） | [F82](../features/video-board.md#f82-動画のあるボード素材再生時刻表示) |
| [0106](0106-video-media-mp4.md) | 2026-12-26 | **→ 0117 で廃止**。受ける動画と MP4 の解析 | [F82](../features/video-board.md#f82-動画のあるボード素材再生時刻表示) |
| [0107](0107-video-range-delivery.md) | 2026-12-26 | **→ 0117 で廃止**。動画・音声の Range 配信 | [F82](../features/video-board.md#f82-動画のあるボード素材再生時刻表示) |
| [0108](0108-video-state-lock.md) | 2026-12-26 | **→ 0117 で廃止**。状態と固定 | [F85](../features/video-board.md#f85-シーンの状態と固定) |
| [0109](0109-video-two-deck-sync.md) | 2026-12-26 | **→ 0117 で廃止**。2 本の比較の同期 | [F86](../features/video-board.md#f86-テイク版の-2-つ並べ比較と採用) |
| [0110](0110-video-frame-still.md) | 2026-12-26 | **→ 0117 で廃止**。コマの静止画と送る画像 | [F84](../features/video-board.md#f84-止めたコマへの書き込みと送る画像) |
| [0111](0111-screen-agent-over-acp.md) | 2026-12-26 | サーバーがエージェントを ACP で起こし、道具は MCP で渡す | [F89](../features/agent.md#f89-画面から新しい資料を作る)・[F90](../features/agent.md#f90-画面のエージェントがコメントに答える) |
| [0112](0112-agent-permissions-and-sandbox.md) | 2026-12-26 | 画面のエージェントの許可・サンドボックス・道具の範囲 | [F92](../features/agent.md#f92-していることの表示と許可の確認) |
| [0113](0113-terminal-screen-handoff.md) | 2026-12-26 | 待ちと引き渡しの印によるターミナルとの共存 | [F90](../features/agent.md#f90-画面のエージェントがコメントに答える) |
| [0114](0114-agent-result-dialog.md) | 2026-12-27 | 画面のエージェントの欄と、返答のモーダル | [F92](../features/agent.md#f92-していることの表示と許可の確認) |
| [0115](0115-agent-chat.md) | 2026-12-27 | 画面の AI のチャット（資料の会話と全体の会話） | [F93](../features/agent.md#f93-ai-に聞くチャット) |
| [0116](0116-board-region-and-zoom.md) | 2026-12-27 | ボードの「範囲を選ぶ」と、拡大の戻し・全画面の絵の使い分け | [F79](../features/board.md#f79-ボードへの書き込み印送る画像の合成) |
| [0117](0117-remove-video-board.md) | 2027-01-01 | 動画のあるボードを削除した（版 5 は使い回さない） | [F82](../features/video-board.md#f82-動画のあるボード素材再生時刻表示) |
