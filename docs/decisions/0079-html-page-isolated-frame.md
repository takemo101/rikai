# ADR-0079 HTML ページは、隔離した枠（`iframe sandbox="allow-scripts"` ＋ `APP_CSP`）に入れる：親の DOM には入れず、位置づけの計算は親、強調と矩形は枠の橋が担う

- 日付：2026-12-02
- 種別：AI の設計の判断（段階の実装中：ブランチ `feat/html-page`・マージ済み〔PR #88・#89〕）
- 関連の機能：[F72（完全に HTML のページ）](../features/html-page.md)・[F28](../features/html-app.md#f28-資料に実行できる枠-html-app-を書ける)・[F40・F42・F45](../features/html-app.md)・[F71](../features/versions.md#f71-html-を保存)・SPEC N3
- 決定の元：[利用者の決定](user-decisions.md)（2026-12-02：「モードとして、`show-me` というスキルみたいに、マークダウンではなく完全に HTML で理解させるようなモード」→ 選択：両方作る・コメントは要素・範囲・文字列のすべてに付く。設計の 10 の質問への判断は、方式〔隔離した枠〕を含めて、推奨を採用した）。
- 一覧：[ADR の一覧](README.md)
- 関連の ADR：[ADR-0080](0080-schema-2.md)（`SCHEMA` 2）

## 決めたこと

- **ページ全体が HTML の資料（`kind: 'html'`）は、既存の `html-app` の枠と同じ隔離に入れる**：`appFrameDom`（`sandbox="allow-scripts"`・`allow=""`。**`allow-same-origin` を足さない**）・`APP_CSP`・**枠の中身は、サーバーが資料から取り出す**（`GET /appframe/<topic>/<page>/<版>/page`。サーバーが `vN.html` を読み、リクエストの中身は使わない）。画面の CSP（`frame-src http://<host>/appframe/`）は変えない（ページは同じ接頭辞の下）。N3 の 3 つの柱（`sandbox`・`APP_CSP`・サーバーが中身を取り出す）は、どれも緩めていない。
- **親が枠の DOM を読めない難所は、橋を細くしたまま解く**（設計の方式。**S0〜S7 のすべてが実装済み**：text model〔S1B〕・強調と矩形〔S3〕・要素〔S2〕・範囲〔S4〕・版の追従と目次〔S5b〕。文字列としてのコメントの決定は [ADR-0081](0081-html-page-comments-on-text-model.md)）：
  - 枠の橋（`PAGE_BRIDGE_SOURCE`。`BRIDGE_SOURCE` のあとに、別の `<script>` として足す）が、枠の中の文字を **1 本の文字列（text model）**にして親へ送る（`page-doc`：`text`・`blocks`・`headings`・`rev`・`caps`）。
  - **位置づけの計算は、親が、既存の shared の関数（`findQuote`・`locateQuote`・`locateBlock`）のまま行う**。枠は、受け取った文字の範囲から `Range` を作り、`CSS.highlights` で強調して、矩形を返すだけ。**枠の DOM は書き換えない**（`mark` を挟まない）。
  - 枠から来る値は非信頼：親が、手書きの厳密な検査（`shared/htmlpage-bridge.ts`：余分なキーを拒否・整数・長さ・`rev`・`id` の突き合わせ）を通し、見えない文字は `revealWithMap` で置き換える。
- **ページ用の変更は、html-app に及ぼさない**：自動の高さの上限は、ページだけ 2400 → 30000px（`parseResize(data, max)`。html-app は 2400 のまま）。S1 の担当の報告：html-app の枠の文書の出力は変えていない（`BRIDGE_SOURCE` の `describe()` に、ページの橋が定義したときだけ働く 3 行を足したが、html-app の枠が送る値は同じ）。**変更の記録（2026-12-02。0.2.1）**：`100vh` の循環の固定（`pin`・`scroll`）を、ページの橋だけに足した。html-app の橋は、バイト単位で同一（担当が確認）：[html-page.md](../features/html-page.md#100vh-の循環の固定021入った)。
- **書き出し（F71）も、隔離した `iframe` のまま**：ページの HTML を、ホストの文書に直接入れない（S6。`srcdoc` ＋ CSP の `<meta>`・書き出した文字列の再検査）。**→ 廃止した（2026-12-02。0.2.1）**：利用者の決定「隔離でのダウンロード必要ない」で、HTML のページの書き出しは、「ページそのもの」（隔離なし。CSP の `<meta>` で通信を止める）だけになった：[ADR-0083](0083-html-page-standalone-export.md)。

## 理由

- **N3「AI が書いた JS は、隔離した枠の中だけ」を、いまの形のまま守れる**。目的（図解・インフォグラフィック・スライドで理解を進める）に必要な表現力（CSS・JS・SVG・`canvas`・アニメーション・タブ・スライダー）も、そのまま出る。
- **難所（親が枠の DOM を読めない）は、計算を親へ・枠は索引と矩形だけ、と分けると、橋が細いまま解ける**。Markdown の本文と同じ計算（`locateQuote` など）を使うので、版をまたぐ追従（F70 の画面）もそのまま使える。
- **枠の DOM を書き換えない**：AI の JS・CSS・レイアウトと衝突せず、text model も変わらない。

## 採らなかった案

- **親の DOM に入れる**（設計書の B・C・D）：
  - **B サニタイズして本文として直接描く**：選択・強調・位置は、いまの仕組みがそのまま効く。しかし `PURIFY` が `style`・`script`・`style` 属性・フォームを落とすので、デザインの自由度が低い（目的に合わない）。
  - **C サニタイズ ＋ 安全な CSS の部分集合**：CSS の許可リストの自作が要る（N5：依存を足せない）。`position: fixed` で画面全体を覆って UI を偽装できる。JS がなく、タブ・スライダーが動かない。
  - **D 枠に `allow-same-origin` を足す**：AI が書いた JS が、画面の DOM・合言葉・`/api` に触れる。**N3 違反（絶対に採らない）**。
- **Shadow DOM（親の文書の中に shadow root を作って入れる）**：設計書の比較表には、独立した案として載っていない（設計書にある Shadow DOM の記述は、「開いた Shadow DOM を text model で見ない」だけ）。**AI の判断**（この実装では試していない）：Shadow DOM が分けるのは DOM と CSS で、スクリプトは、親と同じ文書・同じオリジンで動く。中の JS が、画面の DOM・合言葉・`/api` に届く点で、D と同じ。N3 の隔離にならない。
- **サーバーで HTML を解析して、位置を求める**：設計書の記述（§3.3）：**サーバーの文字は、ブラウザの text model と一致しない**（隠れた文字・CSS・JS が足した文字）。選択と強調と矩形は、描いた結果の DOM にしか存在しないので、位置づけの正本は画面（親と枠の橋）にする。サーバーでやるのは、**手がかりだけ**（`where-html`：`vN.html` の行と見出しの階層。見つからなければ出さない）。**`apply` の `follow[]` は、HTML のページでは、初版は出さない**（サーバーの文字が、画面の text model と食い違うため）。

## 影響

- **画面の位置の持ち方を変える**：`ThreadLoc` は DOM の要素を持ち、番号の丸・線・密度ストリップ・目次が測る。枠の中は DOM を持てないので、位置を画面の座標に直す関数（`locBoxes`・`locTop`・`scrollToLoc`）の後ろに隠す（S0b：見た目は変えない。実測差 0）。`kind: 'frame'` は S3 で実装した。枠の座標は枠の座標で持ち、描くときに `scale` で変換する。
- **橋のメッセージの種類が増える**（`page-doc`・`selection`・`hit`・`located`・`probed`・`hl`・`locate`・`probe` ほか）。SPEC N3 と html-app の「橋のメッセージの一覧」を、実装と同じ変更で更新する必要がある（設計書の注記）。
- **データ・API**：`pages[id].kind`・`pages/<id>/vN.html`・`rikai new --html`・`apply` の `markdown` と `html` の排他・1 版 2MB。データの版は 2 になる（[ADR-0080](0080-schema-2.md)）。
- **ページ単位で `md` か `html`**（混在しない・変換しない）。「変更を重ねる」は無効。「並べて比べる」は枠 2 つ ＋ ソースの差分（S6）。「Markdown を保存」は、HTML のページでは「HTML のソースを保存」に替わる。
- **対象のブラウザ**は、Highlight API に対応するもの（Chrome 105+・Safari 17.2+・Firefox 140+。実測は未確認）。非対応は矩形の重ね（S3）。

## 確認

実装の状態と確認の範囲は、[docs/status.md](../status.md)・[docs/verification.md](../verification.md)（この ADR には、観測の詳細を複製しない）。段階 S1 の担当の報告：枠の中から試した `fetch`・XHR・画像・スタイルシートは `csp` で止まり、親・`top`・`localStorage`・cookie・`window.open` に触れない（e2e）。`sandbox` に `allow-same-origin` を足すと、既存の html-app の sandbox の試験を含めて落ちることも、確認した。

## 既知の点（残る課題）

- **枠のコードは、偽の `selection` を送れる**（コメントになるのは、利用者が「コメント」を押して文を書いて送ったときだけ）。**橋が `isTrusted` の操作のあとだけ `selection` を送り、親がフォーカスのない `selection` を捨てるので、出せる範囲は狭まった**（[ADR-0082](0082-page-selection-trust.md)。残る限界：利用者が枠を操作したあとに、資料の JS が偽造した選択）。
- **WebRTC・DNS の先読み・無限ループ・移動（`location=`）は、CSP では止められない**（既存の html-app の枠と同じ既知の限界）。
- 実際の Chrome での Highlight API・`caretPositionFromPoint`・枠の座標の変換（スクロール・縮小・ズーム）の実測は、S3 の範囲で、いまは未確認。アニメーション中の矩形はずれうる（設計書の既知の制約）。
- Chrome 以外のブラウザは、未確認。
