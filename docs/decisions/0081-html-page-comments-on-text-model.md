# ADR-0081 HTML ページのコメントは、枠の文字を 1 本の文字列にして、親が既存の `locateQuote`・`locateBlock` で位置を決める：強調は CSS Custom Highlight API で、枠の DOM は書き換えない

- 日付：2026-12-02
- 種別：AI の設計の判断（S1B・S2・S3・S4・S5b で実装：ブランチ `feat/html-page`・マージ済み〔PR #88・#89〕）
- 関連の機能：[F72（完全に HTML のページ）](../features/html-page.md)・[F70](../features/versions.md#f70-コメントの位置を近い文へ付け替える自動の付け替え要確認孤児手動の付け直し)・[F61](../features/topics-pages.md#f61-見出しの目次)・[F56](../features/region-element.md#f56-コメントの印を隠せる)・SPEC N3
- 決定の元：[利用者の決定](user-decisions.md)（2026-12-02：コメントは「要素・範囲・文字列のすべてに付く」の選択と、段階 S2〜S7 の実装の依頼。方式〔隔離した枠〕は [ADR-0079](0079-html-page-isolated-frame.md)）。
- 一覧：[ADR の一覧](README.md)
- 関連の ADR：[ADR-0079](0079-html-page-isolated-frame.md)（隔離した枠・方式）・[ADR-0082](0082-page-selection-trust.md)（枠の中の選択の信頼）・[ADR-0076](0076-reanchor-design.md)（付け替え）

## 決めたこと

- **枠は、文字の索引だけを送る**：枠の橋（`PAGE_BRIDGE_SOURCE`）が、枠の中の文字を **1 本の文字列**にして、`page-doc`（`text`・`blocks`・`headings`・`rev`・`caps`）として親へ送る。親は、`shared/htmlpage-bridge.ts` の厳密な検査（余分なキーを拒否・整数・長さ・`rev` と `id` の突き合わせ）を通したものだけを使う。
- **位置づけの計算は、親が、Markdown の本文と同じ関数・同じ値で行う**（`web/htmlpage/pageModel.ts`・`pageReanchor.ts`）：
  - **文字列**：`findQuote`・`locateQuote`。確信 0.9 以上は moved、0.6〜0.9 は review、それ未満は orphan（Markdown と同じ。S3 の担当の報告）。同じ引用が複数あるときは、付けたときと同じブロック（`blockId`・`blockHash`）を決め手にする。
  - **要素**：`locateBlock`（`blockHash` が同じ → 内容が近い → 同じ位置）。見つからなくても、`sel` の最後の要素が `id` を持つ（`section#flow` など）なら、枠に探させる（`probe`）。`id` のない `sel` は、別の要素に当たりうるので使わない（S5b の担当の報告）。
  - **範囲**：基準のブロックを `locateBlock` で求め、比率（基準のブロックの箱に対する割合）で置く。基準のブロックは、枠に `probe` で問い、`probed` を検査して使う。範囲の画像は、枠に `snapshot-req { id, rect }` を送り、枠が作る（S4）。
- **強調は CSS Custom Highlight API（`rk-live` など。候補は `rk-cand`）**：枠は、受け取った文字の範囲から `Range` を作り、`CSS.highlights` で強調し、矩形を返す（`hl`・`locate` → `located`）。**枠の DOM は書き換えない**（`mark` を挟まない）。`CSS.highlights` がない枠では、親が、矩形を枠の上に、押せない半透明の層として重ねる（S3）。
- **矩形は、枠の座標のまま持ち、読むときに画面の座標へ直す**：`PageFrameRef.toScreen`（枠の左上＋座標×縮小率。縮小率は `getBoundingClientRect` の幅 ÷ `offsetWidth`）。位置が動いたら、枠が内容のない `moved` を送り（150ms に 1 回まで。親が `hl`・`locate` を送ったあとだけ）、親が矩形を取り直す。
- **状態の置き場**：枠 1 つぶんの状態は、枠の寿命と同じなので、ストアに置かず、`htmlpage/pageComments.ts` のクロージャに持つ（土台は `pageAids.ts`）。画面の部品が読むのは、位置（`useDoc` の `DocModel` の `ThreadLoc` の `'frame'`）・選んだ文（`pageSel.ts`・Zustand）・目次の見出し（`pageOutline.ts`・Zustand）。
- **版の追従・目次**：文のコメントの追従（moved・review・orphan）は、Markdown と同じ。「本文で見る」は枠の中の候補へ動かして 4 秒だけ薄く塗り（`hl` の `st:'cand'`）、「ここに付ける」は枠の文字の索引から文のアンカーを作る。目次の見出しは `page-doc.headings`（上限 300）で、位置は `locate` の `h<n>` の矩形（S5b）。

## 理由

- **Markdown の本文と同じ計算を使える**：版をまたぐ追従（F70）・要確認・孤児・カード・線・密度ストリップが、そのまま使える。計算を枠の側に作り直さず、橋は細いまま（[ADR-0079](0079-html-page-isolated-frame.md)）。
- **枠の DOM を書き換えない**：AI の JS・CSS・レイアウトと衝突しない（ADR-0079 の理由）。text model（親が見る文字の並び）が、強調で変わらない。
- **矩形を枠の座標で持つ**と、枠の幅の切り替え（縮小）・ブラウザのズームは、`toScreen` の縮小率だけで吸収できる（S2 の e2e：幅 768・375・1920 に切り替えても、外枠が追従する。S4 の e2e：幅 1920 の縮小枠で、位置は 2px 以内）。

## 採らなかった案

- **枠の中に `mark` を挟む**：**AI の判断（試していない）**：枠の DOM を書き換えると、AI の JS・CSS と衝突しうる。枠の橋は `MutationObserver` で text model を作り直すので、書き換えそのものが、作り直しを起こす。CSS Custom Highlight API なら、DOM を触らずに強調できる。
- **親の DOM に取り込む**：[ADR-0079](0079-html-page-isolated-frame.md) の B・C・D（サニタイズして直接描く・安全な CSS の部分集合・`allow-same-origin`）と同じ理由で採らない。
- **枠の座標を持たず、画面の座標で持つ**：**AI の判断（試していない）**：画面の座標は、枠の幅の切り替え・ズーム・スクロール・タブの切り替え・版の更新のたびに、すべての位置を測り直すことになる。枠の座標で持てば、枠が動いたときだけ取り直し（`moved`）、画面への変換は、読むときに 1 か所（`toScreen`）で済む。

## 影響

- **橋のメッセージの種類が増える**：枠 → 画面は `page-doc`・`selection`・`located`・`probed`・`hit`・`moved`・`over`、画面 → 枠は `hl`・`locate`・`probe`、`snapshot-req` の任意の `rect`、`pick` の `block`（`BRIDGE_SOURCE` の `pick` に、ページの橋の `__rikaiBlockOf` が答える）。[SPEC N3](../../SPEC.md) に 1 文足した。html-app の橋の一覧（[F40〜F44](../features/html-app.md)）は、この文書の持ち主が必要なら直す。
- **`BRIDGE_SOURCE` の文字列が変わる**：`snapshot(id, rect)` に `rect` を足した（S4）。ページの橋に足すと、`snapshot-req` に 2 つの橋が答えて、二重の応答になるため。`rect` なしの動作と、html-app のメッセージ（`rect` のキーは出ない）は同じ（S4 の担当の報告）。
- **既存の画面の変更**：位置の読み方を、窓口（`store/doc.ts`・`overlay/locs.ts`）の `'frame'` の場合へ足した（S3）。外枠のクラスは `pgblk`（`blk` は、本文の `#article .blk { position: relative }` に負けて、2 つ目の外枠がずれた：S2 の担当の報告）。範囲の枠のドラッグ中は `body.reg-drag` で、HTML ページの枠だけが pointer-events を受けない（別オリジンの枠では、pointer capture が効かず、枠の文書が移動のイベントを取る：S4 の担当の報告）。
- **サーバーの `follow`（`apply` の出力）は、HTML ページでは出さないまま**（[ADR-0079](0079-html-page-isolated-frame.md)）。

## 確認

実装の状態と確認の範囲は、[docs/status.md](../status.md)・[docs/verification.md](../verification.md)（この ADR には、観測の詳細を複製しない）。全体の Vitest・e2e の件数は、確認中。各段階の担当の報告（実際の Chrome の e2e）：

- S2（要素）：`htmlpage-pick.spec.ts` 18 件が通った。外枠・丸が要素の 2px 以内に重なる・SVG の図の中・スライドの幅の切り替え・タブの切り替え・同じ要素に 2 件・隣り合う別の要素で取り違えない・要素が消えたら位置なし。
- S3（文字列）：`page-comments.spec.ts` 9 件（本物のマウスのドラッグ。説明ページ・スライド・タブ）。バーは選択の矩形に ±4px、番号の丸は強調の行との縦の隙間が 2px 以内、強調の画素（ライト・ダーク）、`CSS.highlights` なしの矩形が 2px 以内。
- S4（範囲）：`page-region.spec.ts` 13 件。画素・比率・枠の位置（2px 以内。幅 1920 の縮小枠を含む）。要素 6000 個のページで、ドラッグから画像の添付まで約 730〜750ms。
- S5b（追従・目次）：`page-follow.spec.ts` 10 件（残す → moved → 要確認 → 見つからない・入力中の版の変化・要素の探し直し・目次の位置は 2px 以内）。
- 担当の報告：実装を壊して確かめた（S3：12 通りのうち 11 通りで落ちた。S5b：10 通りすべて。S2・S4 も複数）。落ちなかったもの：S3 の `hit` の既知 `tid` 検査（スレッド検索が重ねて防ぐ）・S4 の `snapshot-req` の `rect` の検査（`sane`：疑似窓の試験では、不正入力でも結果が null になる。実際の画像の振る舞いは e2e で確認）。

## 既知の点（残る課題）

- **範囲：枠の中でのホバー・クリックでカードへ飛ぶ操作は、未実装**。親は枠の中のマウスを見られず、橋の `hit` は文字の強調にしか対応しない。番号の丸・線・カードからのホバーは働く（S4）。
- **要素：`display: none` のタブの中にある要素を、`sel` だけで探させると、「見つからない」と表示される**（タブを切り替えると位置に戻る。橋の `ok` が、「見つけたが隠れている」と区別できない：S5b）。設計書の「文字が近い」は、親が枠の要素の文字を知らないので、確かめられない（`id` を要素の名前として信用する）。
- **頻度の上限を超えた `page-doc` は捨て、最後の 1 つを覚えない**（`onDoc`）。洪水のあと、`pick` の照合用の索引が古いままになる可能性がある（S2 の担当の指摘。実機では再現していない）。
- 枠のコメントを追加しても、枠の中の選択は残る（解除の合図が契約にない：S3）。入力中の対象の「新」の丸と線は、文字列では出さない（強調のみ：S3）。
- 範囲の画像は、固定配置・外部の画像・埋め込みフォントが多いページでは、見た目がずれることがある（元の `snapshot` と同じ限界：S4）。
- 未確認：ブラウザのズーム 110〜125%（S4）・`rk-cand` の強調の画素・AA（S5b）・本物のマウスで枠へ入るときの `over`（Playwright 上でのみ確認：S3）・性能（S3 は測っていない）・Chrome 以外のブラウザ。アニメーション中の矩形はずれうる（設計書の既知の制約）。
