// 実行できる枠（html-app）・完全な HTML のページの枠の、CSP（`sandbox`・通信の遮断など）。**1 か所だけで持つ**：サーバー（`server/app.ts`：`/appframe/…` の応答の `Content-Security-Policy` ヘッダー）と、
// 書き出し（`web/doc/export/`：HTML の書き出しの `<meta http-equiv="Content-Security-Policy">`。`<meta>` で効かない指示〔`sandbox`・`frame-ancestors`・報告先〕を除いて使う：`exportFrames.ts` の `metaCsp`）が、同じ文字を使う。

/**
 * 枠の `sandbox` の値（枠の `iframe` の属性〔`web/htmlapp/apps.ts`・書き出しの `exportFrames.ts`〕と、下の `APP_CSP` の `sandbox` が、同じ値を使う）。**`allow-scripts` だけ**：
 * `allow-same-origin` を付けない（オリジンのない文書になり、画面の DOM・Cookie・合言葉・localStorage に、触れない）。
 * ポップアップ・上の画面の移動・フォームの送信・ダウンロード・ポインタのロックも、できない。足さない（AGENTS.md の不変条件）
 */
export const FRAME_SANDBOX = 'allow-scripts';

// 実行できる枠：AI が書いた JavaScript を、**隔離して**動かす。画面（`server/app.ts` の `indexCsp`）とは、別の文書として配る。各指示の理由：
// - `sandbox`：上の `FRAME_SANDBOX`
// - `default-src 'none'`・`connect-src 'none'`：外への通信（fetch・XHR・WebSocket・画像・フォント・外のスクリプト）を、すべて止める。
//   読めるのは、文書の中のものだけ（インラインのスクリプト・スタイル・data: の画像・フォント）。eval は、使えない
// - `frame-src 'none'`・`object-src 'none'`・`base-uri 'none'`・`form-action 'none'`・`frame-ancestors 'self'`（この画面の枠としてだけ、入れられる）
// - 枠が**自分の位置（URL）を変える**のを止めているのは、枠の側ではなく、**画面の CSP（`indexCsp` の `frame-src http://<host>/appframe/`）**：枠が `/appframe/` の外へ動いても、画面の `frame-src` が、読み込みを止める（`docs/decisions/0083`）
// - `X-DNS-Prefetch-Control: off`（`server/app.ts` が付ける）：DNS の先読みを止める（枠の中の `<link rel=dns-prefetch>` など）
// 止められないもの（既知の限界）：**WebRTC**（STUN・TURN への通信。CSP の `connect-src` の対象でなく、`webrtc` ディレクティブも、Chrome 150 では効かない〔実測〕。枠の中に、`srcdoc` の iframe を作ると、
// 子の文書は、新しい realm で、元の RTCPeerConnection を持つ。`frame-src` は、`about:srcdoc`・`about:blank` を止めない。直接呼ぶ道だけを塞ぐ補助は、迂回できるので、置かない）・（DNS の先読みの、一部）。
// 枠の中には、画面の秘密は渡らない（上のとおり、触れない）。枠の中で、利用者が入力した文字は、外へ出せる（枠の見出しで、秘密を入れないよう伝える）
const frameCsp = (sandbox: string): string =>
  `sandbox ${sandbox}; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`;
export const APP_CSP = frameCsp(FRAME_SANDBOX);

/**
 * 「PDF で保存」（F76）の**印刷用の使い捨ての枠**の `sandbox`：`allow-scripts` に、**`allow-modals` だけ**を足す。Chrome は、`sandbox` の枠の中の `window.print()` を、`allow-modals` なしでは無視する（印刷の画面は、モーダルのダイアログの一種）。
 * `allow-same-origin`（画面の DOM・Cookie・合言葉・localStorage に触れる）・`allow-popups`・`allow-top-navigation`・`allow-forms`・`allow-downloads` は、足さない。**この値を使うのは、この枠だけ**（表示用の枠・比べる枠・書き出しは `FRAME_SANDBOX` のまま）。
 */
export const PRINT_SANDBOX = `${FRAME_SANDBOX} allow-modals`;

/** 印刷用の枠の文書（`/appframe/print`）に付ける CSP：`sandbox` 以外は、`APP_CSP` と同じ（通信・外の読み込み・フレーム・フォームの送信を止める）。印刷の枠の `iframe` の `sandbox` 属性（`PRINT_SANDBOX`）と、同じ値 */
export const PRINT_CSP = frameCsp(PRINT_SANDBOX);
