# ADR-0089 「PDF で保存」は、ブラウザの印刷の画面を使う：使い捨ての印刷の枠（`allow-scripts allow-modals`）に、資料の JavaScript を取り除いた書き出し文書を入れる

- 日付：2026-12-12
- 種別：AI の設計の判断（F76 で実装：ブランチ `feat/slides`・版 0.3.0。**隔離を緩める例外**：独立レビュー〔安全性〕を受けた）
- 関連の機能：F76（PDF で保存。[slides.md](../features/slides.md)）・[F73（スライドモード）](../features/slides.md)・[F71](../features/versions.md#f71-html-を保存)・SPEC N1・N3・N5
- 決定の元：[利用者の決定](user-decisions.md)（2026-12-12：「PDF が良さそうだね」。方式〔印刷の画面を使う〕は、AI の判断：下の理由）
- 一覧：[ADR の一覧](README.md)
- 関連の ADR：[ADR-0079](0079-html-page-isolated-frame.md)（隔離した枠）・[ADR-0083](0083-html-page-standalone-export.md)（ページそのものの書き出し）・[ADR-0085](0085-slides-deck-frame.md)（スライドの枠・印刷の CSS）・[ADR-0088](0088-pptx-image-export.md)

## 決めたこと

- **deck（スライドのあるページ）を見ているときだけ**、上のバーに「**PDF で保存**」を出す（「HTML を保存」の右隣。狭い窓〔≤560px〕では「表示」のメニューの中。比べる画面では出ない）。**ブラウザの印刷の画面を使う**：利用者が、送り先を「PDF に保存」にする。rikai は、PDF のファイルを直接作らない。
- **印刷の枠**：画面の外（`left:-10000px`）・`aria-hidden`・`tabindex=-1` の使い捨ての `iframe`（`iframe[data-rikai-print]`。**同時に 1 つ**）。**`sandbox` は、ちょうど `allow-scripts allow-modals`**（`allow-same-origin`・`allow-popups` を足さない）。`srcdoc` は使わない。印刷する文書の `<title>` は `<トピック>-<ページ>-v<版>`（root のページはページ名なし：`pdfTitle`）に差し替える。外観を持つ文書は、`beforeprint` で `data-theme` を `light` にする（OS がダークでも、PDF が黒地にならない）。
- **サーバーの定数の文書 `GET /appframe/print`**（`server/appframe-print.ts`）：中身は定数で、**資料・トピック・パス・クエリを読まない**・ディスクに書かない。CSP は `PRINT_CSP`（`APP_CSP` の `sandbox` だけが `allow-scripts allow-modals`：`default-src 'none'`・`connect-src 'none'`・`frame-src 'none'`・`form-action 'none'`・`base-uri 'none'` は同じ）。入口の検査（`Host`・`Origin`・合言葉）は、ほかの `/appframe/*` と同じ（`Origin: null` の枠は 403）。`/appframe/print/x`・`/appframe/<トピック>/<ページ>/<版>/print` は 404。画面の CSP（`frame-src http://<host>/appframe/`）は変えていない。
- **受け渡し**：画面（親）が、枠の `print-ready` を受けたあと、**書き出した HTML を、その枠の窓だけに、1 回だけ `postMessage` する**。枠の実行部が、受理したら受け口を外し、`document.write` で入れ、読み込みとフォントの用意が終わってから `print()` を呼ぶ。枠 → 画面の知らせは `print-ready`・`print-call`・`print-begin`（`beforeprint`）・`print-end`（`afterprint`）・`print-returned` の 5 つだけ。親は、`e.source`（枠の窓）と形（`parseBare`：キーが `__rikai` と `type` ちょうど）を検査する。**各知らせは、1 つの枠で 1 回だけ効く**（偽の知らせで見張りを延ばせない）。
- **片付けと見張り**：「閉じる」・`afterprint`・見張りのどれか。**見張りは段ごと**：枠の作成 → `print-ready` が 10 秒・`print-ready` → `print-call` が 60 秒・`print-call` → `print-begin`／`print-end` が 10 秒（切れたら、「印刷の画面を開けませんでした。ブラウザの印刷（Ctrl／⌘+P）を、書き出した HTML で、お使いください」のエラーのトースト）。重い資料の読み込みを誤報にしないため、`print-call` から数え直す。**枠の寿命の上限は、作成から 5 分**。`print-begin` のあとは、枠を必ず片付けるまでを 10 分にする（2 回目の `print-begin` では延びない）。10 分にした理由は、開いている印刷の画面を壊さないため。印刷の画面が開いたら、札「印刷の画面を開きました。送信先を『PDF に保存』にしてください」と「閉じる」を出す。
- **資料の JavaScript を、印刷の枠に入れない**（独立レビューの F-1 への対応）：印刷する文書は、`exportStandaloneText` を通したあと、`doc/export/printInert.ts` で、動かせるものを取り除く。
  - **取り除くもの**：資料由来の `<script>` すべて（`type`・`id`・`src` を問わず。SVG・`foreignObject` の中も）・`on*` 属性・`ping`・`action`・`formaction`・`javascript:`・`vbscript:`・`data:text/html`・`data:application/xhtml+xml` の URL（空白・タブ・大文字小文字で隠したものも）・`javascript:` を値にする SVG の `<set>`／`<animate*>`・`iframe`・`frame`・`object`・`embed`・`applet`・`base`・`link`・`portal`・`fencedframe`・`template`・**`noscript`**（スクリプトありで解釈し直すと、中身がタグになる攻撃があるため）。画像の `data:image/svg+xml` は残す。
  - **こちらの実行部の判定**：内容の完全一致・属性なし・`<head>` の直下。資料が `id="rk-deck"` を名乗っても、属性があるので取り除かれる。
  - **fail-closed の再検査**：取り除いたあとの文字列を、解釈し直して、**動かせるものが 1 つでも残れば `ExportError`**（印刷しない）。取り除きを何もしないものに差し替えても、再検査が止める（`export-inert-failclosed.test.ts`）。
  - 呼び出しは deck の PDF 印刷だけに効く（「HTML を保存」の出力は変わらない）。**取り除いたものがあるとき（`removed > 0`）だけ**、トースト「資料のスクリプトは、印刷では動かしません。JavaScript で描いた部分は、PDF に出ないことがあります」と、札の「（資料のスクリプトは、動かしていません）」を出す。
- **印刷の CSS を直した**（deck の書き出しだけ。deck でない書き出しは、1 バイトも変わらない：sha256 のゴールデン）：①`print-color-adjust: exact` を足した（これがないと、「背景のグラフィック」のチェックなしで、背景が白になる）。②`section.slide{display:block!important}` を外した（**既存の不具合**：縦 flex・`gap`・`justify-content:center` のスライドが、印刷で崩れ、アプリの見た目と違った。先に失敗する e2e を書いて確認した）。この CSS は、deck のページの「HTML を保存」の出力にも入るので、**保存したファイルを、利用者が開いて印刷したときの見た目も変わる**（安全には関係しない）。

## 理由

- **印刷の画面なら、文字が選べて、背景も出る PDF になる**：実測（Chrome）：`/tmp/RichDeck/page.html`（スクリプト 0 個）は 18 ページ・`MediaBox [0 0 1440 810]`（1920×1080px）・`pdftotext -raw` で文字が取り出せる・`printBackground:false` でも背景色が出る。ボタンを押してから `print()` までは 142ms。アプリの見た目と一致する（`pdftoppm` で 1〜3 ページを確認）。
- **サーバー側に PDF を作る部品を足さない**（N5）。
- **`srcdoc` でなく、サーバーの定数の文書にした理由（実測）**：`srcdoc` の枠には、画面の CSP（`script-src 'self'`）が引き継がれ、インラインのスクリプトが止まる（`Executing inline script violates … script-src 'self'`）。書き出しの実行部と `print()` を呼ぶ実行部は、どちらもインラインなので、`srcdoc` では印刷できない。
- **`allow-modals` が要る理由**：Chrome は、これがないと、sandbox の枠の `print()` を無視する（壊して確認で確認した）。付けるのは、この枠だけ。ほかの枠の `sandbox` は `FRAME_SANDBOX`（`allow-scripts` だけ）のままで、テストで固定した。

## 採らなかった案

- **サーバー側で PDF を作る**：利用者に Node.js だけを要求する N5 に反する（ヘッドレスブラウザが要る）。
- **画像だけの PDF（スライドを画像にして PDF に入れる）**：文字が選べない・検索できない。
- **今見ている表示の枠を印刷する**：表示の枠には `allow-modals` がないので、Chrome が `print()` を無視する（親から `contentWindow.print()` も呼べない：別オリジン）。**表示の枠に `allow-modals` を足す案は、下の F-1 のリスクを、常時の表示に広げる**ので採らない。
- **二重の枠**（外側が `allow-scripts allow-modals`・内側が、資料を `srcdoc` に入れた `allow-scripts` だけの子枠。レビューの提案）：**未測定**：入れ子の枠の印刷が、1 スライド 1 ページに分割されるか・`srcdoc` が外側の CSP を引き継いで、内側のインラインのスクリプトが動くか。**AI の判断（試していない）**：実測が要り、実装が増える。資料の JS を取り除く方式で、F-1 は解消したので、実測は見送った。
- **書き出した HTML を、利用者が開いて印刷する案内だけにする**：新しい権限は要らないが、手順が増える。**ブロックされたときの、フォールバックの案内として残した**（上のトースト）。

## 独立レビューの結果と対応

独立の安全性レビュー（`security-reviewer`）を受けた。**範囲の限界**：**読解のみ**（git・bash が使えず、**コミットの差分そのものは見ていない**。現在のファイルを読んだ）・**Chrome の実行・サーバーの起動はしていない**（ブラウザの挙動は、読解と一般知識による推定）。機能全体の独立レビューではない。**結果：Medium 1・Low 2・Info 2**。

| 指摘 | 内容 | 対応 |
|---|---|---|
| **F-1（Medium）** | 資料の JS が、子 `iframe`（`about:blank`・`srcdoc`）から `alert` などを呼べる（子枠は `allow-modals` を引き継ぐ）・枠の寿命（`print-begin` などの偽造・`Promise.prototype.then` の差し替え）を資料が握れる。`allow-modals` で**新しく生じた能力** | **対応済み**：**資料の JS を、印刷の枠に入れない**（上の取り除き＋fail-closed の再検査）。(a) 子枠を作る JS が入らないので `alert` は出ない（`about:blank`・`srcdoc` の子と `setInterval` を使った敵対的な資料で、ダイアログ 0 件：e2e）。(b) 偽造元の JS が動かない・各知らせは 1 回だけ・寿命の上限は延びない（偽の `print-end` のあとも、枠と札が残ることを e2e で確認）。(c) 差し替えを入れた資料でも、枠の `print()` は動く |
| F-2（Low） | 隔離を緩める決定の記録がない | **この ADR**。SPEC N3・`architecture.md` への明記は、別の担当（**この ADR の時点では、未確認**） |
| F-3（Low） | 10 秒の見張りに、HTML の受け渡し・描画が含まれ、重い資料で誤報になりうる | **対応済み**：段ごとの見張り（上）。重い読み込みを模した単体テスト |
| F-4（Info） | 試験の抜け（`about:blank`・`srcdoc` の子枠の `alert`・偽造・`Promise` の差し替え） | **対応済み**：敵対的な資料の e2e に置き換えた（本物の `print()`・差し替えなし） |
| F-5（Info） | `defineProperty` の失敗が黙って握りつぶされる | **変更なし**：補助として残し、「資料の JS は枠に入らない」ことが主防御と注記した（Chrome での成功は e2e で確認） |

**確かめられた（問題なし）**：枠の隔離（`allow-same-origin` なし・親の DOM・`localStorage`・`parent`／`top` に触れない）・`PRINT_CSP` が `sandbox` 以外 `APP_CSP` と同一・`/appframe/print` の入口の検査と定数の文書・親の `postMessage` の受け取り（`e.source` と形）・書き出しの印刷 CSS（`auditStandaloneExport` の完全一致）・`<title>` の XSS の道なし。

## 影響

- **N3 の例外**：「枠の `sandbox` は `allow-scripts` だけ」に、**印刷の枠（`allow-modals` つき）の例外が、条件つきで加わる**：使い捨て・画面の外・資料の JS を動かさない・同時 1 つ・定数の文書。SPEC N3 と `architecture.md` の信頼の境界への明記は、**この ADR の時点では未反映**。
- **JS で描く資料**：JavaScript で描いた部分は、PDF に出ないことがある（e2e：静的な見出しは残り、JS で描いた文字は出ない。トーストで知らせる）。スクリプトのない資料は、「HTML を保存」の出力と、取り除いたあとの PDF を比べて、**18 ページ・画素差 0・抽出テキスト一致**（知らせは出ない）。
- **新しい部品**：`server/appframe-print.ts`・`shared/print-frame.ts`・`web/doc/export/{printFrame,exportPdf,printInert}.ts`・`layout/{SavePdf,pdfSave}`・`store/pdfSave.ts`。保存の名前の関数が 5 つになった（`pdfFileName`）。

## 確認

- **Vitest**（担当の報告）：231 ファイル・2834 件が通った（新規：`export-inert`・`export-inert-failclosed`・`print-frame`・`appframe-print`・`export-pdf`・`save-pdf` ほか）。**親の作業ツリー**：Vitest 2831 件（231 ファイル）・lint 0（info 1 件）・typecheck・build 成功。
- **e2e**（実際の Chrome）：`slide-pdf.spec.ts` の 15 件が通った（敵対的な資料：本物の `print()`・`alert` 含む全ベクター・偽造・`Promise` の差し替え・`about:blank`／`srcdoc` の子枠・親の `document`・`localStorage`・`top.location` に触れない・`window.open`・自己遷移・フォーム送信・ダウンロード・`fetch`・外への要求 0）。関係する e2e のまとめて実行は、初回に 4 件失敗したが、個別に再実行すると 4 ファイル 78 件が通った（まとめて流したときの負荷による不安定と見ている：**原因は未確認**）。**最終の全体の e2e（ハイブリッド・PDF・レビュー対応の後。親の確認・`workers: 4`・1 回・8.0 分）：1107 件通過・失敗 4・スキップ 2**。失敗 4（`html-page-compare:180`・`html-page-standalone:502`・`page-follow:64`・`svg-fit:222`）は、**4 つとも単独で 3 回ずつ、計 12 回すべて通過**（負荷で落ちる不安定：**不安定でないとは言わない**）。`slide-pdf` は、失敗に入っていない。
- **壊して確認**（担当の報告）：取り除きを外す・属性の検査を外し `id` を名乗ったものを残す・`on*` を残す・`noscript` を残す・再検査を外す・寿命の上限を外す・知らせを 1 回だけにしない・見張りを `print-call` から数え直さない・知らせを出さない、で落ちた（`id` だけで判定する変更は、属性なしの検査が先に効くので等価で、落ちない）。1 回目の実装では、16 通りのうち 15 通りが落ちた（`allow-same-origin`／`allow-popups` を足す・ほかの枠に `allow-modals` を足す・`allow-modals` を外す・片付けを外す・同時 2 つを許す・`e.source` の検査を外す・`alert` の無効化を外す・`print-color-adjust` を外す・`display:block` を戻す・`<title>` を差し替えない・10 秒の待ちを外す・ライト固定を外す・札を出さない。落ちなかったのは、実行中ガードを外す等価な変異）。
- **独立レビュー：PDF の印刷の枠の安全性のみ**（上の「独立レビューの結果と対応」。**読解のみ・直した後の再レビューなし**）。機能全体の独立レビューではない。利用者の承認はまだ。

## 既知の点（残る課題）

- **実際の印刷の画面（非ヘッドレス Chrome）での確認は、自動化できず、人の確認待ち**：印刷の画面が開くこと・画面の外の枠から印刷した内容が空白でないこと・`<title>` が既定のファイル名になること・余白なし／ヘッダー・フッターなし／「背景のグラフィック」チェックなしでも背景が出ること・`afterprint` で札が消えること。ヘッドレスの実際の `print()` は、`beforeprint` まで進む（そのあと `afterprint` は返らない）。PDF の中身は、`page.pdf()` で確かめた（実際の印刷の画面ではない）。
- **枠の寿命の 10 分は、未確認**：実際の印刷の画面で、枠を消すと印刷の画面が消えるかどうか。Chrome が `window.print()` の間に親のタイマーを止めるか。
- **`noscript` の mXSS は、ブラウザと同じ解釈の再検査と取り除きで止まる設計**だが、パーサーの差による未知の変形がないとは言い切れない。
- **Safari・Firefox は未確認**（`print()` の扱い・`defineProperty` の成否）。印刷時の `prefers-color-scheme`（ライト固定は `beforeprint` の属性変更：実機で未確認）。`afterprint` を出さない環境で「閉じる」を押したときの挙動。
- 実機の Chrome で、子枠の `alert` がどう出るか（クロスオリジンの子フレームの JS ダイアログの抑止：`SuppressDifferentOriginSubframeJSDialogs`）は、レビューも未確認だった。**この版では、資料の JS が枠に入らないので、影響しない**。
