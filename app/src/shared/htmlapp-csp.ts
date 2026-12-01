// 実行できる枠（html-app）・完全な HTML のページの枠の、CSP（`sandbox`・通信の遮断など）。**1 か所だけで持つ**：サーバー（`server/app.ts`：`/appframe/…` の応答の `Content-Security-Policy` ヘッダー）と、
// 書き出し（`web/doc/export/`：HTML の書き出しの `<meta http-equiv="Content-Security-Policy">`。`<meta>` で効かない指示〔`sandbox`・`frame-ancestors`・報告先〕を除いて使う：`exportFrames.ts` の `metaCsp`）が、同じ文字を使う。
// 各指示の理由・止められないもの（既知の限界）は、`server/app.ts` の、この定数を使う場所のコメントを読む。
export const APP_CSP =
  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
