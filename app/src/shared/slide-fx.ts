// スライド表示（F73：`?deck=1` の枠）の、土台の CSS（定数）。サーバーが、`<style>` として、AI の中身より**前**に差し込む（`server/appframe-bridge.ts` の `frameDocument`）。
// **スライドの幾何（位置・大きさ・表示）にだけ `!important`**：現在のスライドを、1920×1080 に固定して出す・ほかのスライドは `display: none`（文字の索引には、隠れた文字として入っている）。
// 色・文字・スライドの中のレイアウトは、AI の CSS のまま（触らない）。`transform` には `!important` を付けない（切り替えの動き〔SL4〕が使う）。外部の読み込み（`@import`・`url(`）は、持たない（N1）。
// アニメーション（`SLIDE_FX_CSS`）は、SL4。

/** スライド表示の舞台の寸法（px）。親（`web/htmlapp/frameBridge.ts` の `stage`）も、この値で枠を固定する */
export const SLIDE_W = 1920;
export const SLIDE_H = 1080;

export const SLIDE_BASE_CSS = `html[data-rk-deck]{overflow:hidden!important}
html[data-rk-deck] body{margin:0!important;padding:0!important;width:${SLIDE_W}px!important;height:${SLIDE_H}px!important;overflow:hidden!important}
html[data-rk-deck] section.slide:not([data-rk-cur]){display:none!important}
html[data-rk-deck] section.slide[data-rk-cur]{position:fixed!important;left:0!important;top:0!important;width:${SLIDE_W}px!important;height:${SLIDE_H}px!important;margin:0!important;max-width:none!important;max-height:none!important;aspect-ratio:auto!important;box-sizing:border-box!important;overflow:hidden!important}
html[data-rk-deck] aside.notes{display:none!important}`;
