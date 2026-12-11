// スライド表示（F73：`?deck=1` の枠）の、土台の CSS（定数）。サーバーが、`<style>` として、AI の中身より**前**に差し込む（`server/appframe-bridge.ts` の `frameDocument`）。
// **スライドの幾何（位置・大きさ・表示）にだけ `!important`**：現在のスライドを、1920×1080 に固定して出す・ほかのスライドは `display: none`（文字の索引には、隠れた文字として入っている）。
// 色・文字・スライドの中のレイアウトは、AI の CSS のまま（触らない）。`transform` には `!important` を付けない（切り替えの動き〔SL4〕が使う）。外部の読み込み（`@import`・`url(`）は、持たない（N1）。
// アニメーション（`SLIDE_FX_CSS`）は、下（SL4）：段階表示・入場・切り替え・強調・流れ。カタログは rikai が持つ（AI は、属性で選ぶ：CSS を書かせない）。

import type { FxMotion, FxTransition } from './htmlpage-bridge';

/** スライド表示の舞台の寸法（px）。親（`web/htmlapp/frameBridge.ts` の `stage`）も、この値で枠を固定する */
export const SLIDE_W = 1920;
export const SLIDE_H = 1080;

export const SLIDE_BASE_CSS = `html[data-rk-deck]{overflow:hidden!important}
html[data-rk-deck] body{margin:0!important;padding:0!important;width:${SLIDE_W}px!important;height:${SLIDE_H}px!important;overflow:hidden!important}
html[data-rk-deck] section.slide:not([data-rk-cur]){display:none!important}
html[data-rk-deck] section.slide[data-rk-cur]{position:absolute!important;left:0!important;top:0!important;width:${SLIDE_W}px!important;height:${SLIDE_H}px!important;margin:0!important;max-width:none!important;max-height:none!important;aspect-ratio:auto!important;box-sizing:border-box!important;overflow:hidden!important}
html[data-rk-deck] aside.notes{display:none!important}`;

// ---- 動き（SL4）：カタログ・動きの量・待ち時間 ----

/** 入場の動きの名前（`data-anim` の値。知らない値は `fade-up`）。橋と CSS が、同じ表を使う（`stagger`・`count-up`・`draw` は、下の CSS が、それぞれの形を持つ） */
export const ANIM_NAMES = [
  'fade-up',
  'fade-right',
  'fade-left',
  'zoom',
  'blur-in',
  'stagger',
  'count-up',
  'draw',
] as const;
export type AnimName = (typeof ANIM_NAMES)[number];
/** `stagger`：動かす子の数の上限（`:nth-child` の数。超えた子は、動かさない） */
export const STAGGER_MAX = 12;

/** 切り替えの動きの長さ（ms）。CSS の `animation-duration` より、少し長い（親が、これだけ待ってから、矩形を信じる） */
export const SLIDE_TR_MS = 500;
/** 入場の動きの長さ（ms。`stagger` を除く。`count-up`・`draw` の 0.9 秒が最長）。同上 */
export const SLIDE_ENTER_MS = 900;

/** 動かしたあとの位置を信じるまで、親が待つ時間（ms）。`none` と、切り替えなしは 0・`calm` は、フェードだけなので短い */
export function fxWaitMs(motion: FxMotion, transition: FxTransition, what: 'enter' | 'transition'): number {
  if (motion === 'none') return 0;
  if (what === 'transition' && transition === 'none') return 0;
  if (motion === 'calm') return 350;
  return what === 'enter' ? SLIDE_ENTER_MS : SLIDE_TR_MS;
}

const ENTER_EASE = 'cubic-bezier(.2,.8,.2,1)';

const staggerRules = Array.from(
  { length: STAGGER_MAX },
  (_, i) => `html[data-rk-deck] [data-rk-in=stagger]>:nth-child(${i + 1}){animation-delay:${i * 90}ms}`,
).join('\n');

/**
 * スライド表示の、動きの CSS（定数）。サーバーが、`SLIDE_BASE_CSS` と並べて、AI の中身より**前**に差し込む。**外部の読み込み（`@import`・`url(`・フォント）を持たない**（N1：試験が検査する）。
 * 属性は、橋だけが付ける（`data-rk-hide`・`data-rk-in`・`data-rk-tr`・`data-rk-pulse`・`<html>` の `data-rk-motion`・`data-rk-tr-kind`）：AI が見る DOM に、要素・文字を足さない。
 * `!important` は、AI の CSS に負けてはいけない所だけ（隠す・動きを止める）。入場・切り替え・強調は、`!important` なし（`data-no-anim` で、AI が自前の動きに置き換えられる）。
 * `content:` を使うのは、`count-up` と `flow` の `::after` だけ（疑似要素：文字の索引に入らない：設計書 §5.8）。
 */
export const SLIDE_FX_CSS = `html[data-rk-deck] [data-rk-hide]{opacity:0!important;visibility:hidden!important}
@keyframes rk-fade-up{from{opacity:0;transform:translateY(60px)}to{opacity:1;transform:none}}
@keyframes rk-fade-right{from{opacity:0;transform:translateX(-80px)}to{opacity:1;transform:none}}
@keyframes rk-fade-left{from{opacity:0;transform:translateX(80px)}to{opacity:1;transform:none}}
@keyframes rk-zoom{from{opacity:0;transform:scale(.6)}60%{transform:scale(1.06)}to{opacity:1;transform:none}}
@keyframes rk-blur-in{from{opacity:0;filter:blur(24px)}to{opacity:1;filter:none}}
@keyframes rk-calm{from{opacity:0}to{opacity:1}}
@keyframes rk-draw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
@property --rk-n{syntax:'<integer>';inherits:false;initial-value:0}
@keyframes rk-count{from{--rk-n:0}}
html[data-rk-deck] [data-rk-in=fade-up],html[data-rk-deck] [data-rk-in=stagger]>*{animation:rk-fade-up .6s ${ENTER_EASE} both}
html[data-rk-deck] [data-rk-in=fade-right]{animation:rk-fade-right .6s ${ENTER_EASE} both}
html[data-rk-deck] [data-rk-in=fade-left]{animation:rk-fade-left .6s ${ENTER_EASE} both}
html[data-rk-deck] [data-rk-in=zoom]{animation:rk-zoom .55s ${ENTER_EASE} both}
html[data-rk-deck] [data-rk-in=blur-in]{animation:rk-blur-in .7s ease both}
html[data-rk-deck] [data-rk-in=calm]{animation:rk-calm .35s ease both}
html[data-rk-deck] [data-rk-in=draw]{stroke-dasharray:1;stroke-dashoffset:1;animation:rk-draw .9s ease both}
${staggerRules}
html[data-rk-deck] [data-rk-in=count-up]{position:relative;counter-reset:rk-n var(--rk-n);-webkit-text-fill-color:transparent;animation:rk-count .9s ${ENTER_EASE} both}
html[data-rk-deck] [data-rk-in=count-up]::after{content:counter(rk-n);position:absolute;inset:0;box-sizing:border-box;padding:inherit;-webkit-text-fill-color:currentcolor}
@keyframes rk-tr-fade{from{opacity:0}to{opacity:1}}
@keyframes rk-tr-next{from{opacity:0;transform:translateX(160px)}to{opacity:1;transform:none}}
@keyframes rk-tr-prev{from{opacity:0;transform:translateX(-160px)}to{opacity:1;transform:none}}
@keyframes rk-tr-zoom{from{opacity:0;transform:scale(.92)}to{opacity:1;transform:none}}
html[data-rk-deck] section.slide[data-rk-tr=jump],html[data-rk-deck][data-rk-tr-kind=fade] section.slide[data-rk-tr]{animation:rk-tr-fade .4s ease both}
html[data-rk-deck][data-rk-tr-kind=slide] section.slide[data-rk-tr=next]{animation:rk-tr-next .45s ${ENTER_EASE} both}
html[data-rk-deck][data-rk-tr-kind=slide] section.slide[data-rk-tr=prev]{animation:rk-tr-prev .45s ${ENTER_EASE} both}
html[data-rk-deck][data-rk-tr-kind=zoom] section.slide[data-rk-tr=next],html[data-rk-deck][data-rk-tr-kind=zoom] section.slide[data-rk-tr=prev]{animation:rk-tr-zoom .45s ${ENTER_EASE} both}
html[data-rk-deck][data-rk-motion=calm] section.slide[data-rk-tr]{animation:rk-tr-fade .3s ease both!important}
@keyframes rk-pulse{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--color-accent,#2563eb) 70%,transparent)}70%{box-shadow:0 0 0 36px transparent}100%{box-shadow:0 0 0 0 transparent}}
html[data-rk-deck] [data-rk-pulse]{animation:rk-pulse .9s ease-out 2}
html[data-rk-deck][data-rk-motion=calm] [data-rk-pulse],html[data-rk-deck][data-rk-motion=none] [data-rk-pulse],html[data-rk-deck] [data-no-anim] [data-rk-pulse],html[data-rk-deck] [data-rk-pulse][data-no-anim]{animation:none!important;outline:3px solid var(--color-accent,#2563eb)!important;outline-offset:4px}
@keyframes rk-flow{from{left:0;opacity:0}15%{opacity:1}85%{opacity:1}to{left:calc(100% - 22px);opacity:0}}
html[data-rk-deck] [data-anim=flow]{position:relative}
html[data-rk-deck] [data-anim=flow]::after{content:'';position:absolute;left:0;top:50%;width:22px;height:22px;margin-top:-11px;border-radius:50%;background:var(--color-accent,#2563eb);pointer-events:none;animation:rk-flow 1.6s linear infinite}
html[data-rk-deck][data-rk-motion=calm] [data-anim=flow]::after,html[data-rk-deck][data-rk-motion=none] [data-anim=flow]::after,html[data-rk-deck] [data-no-anim] [data-anim=flow]::after,html[data-rk-deck] [data-anim=flow][data-no-anim]::after{display:none}
html[data-rk-deck][data-rk-motion=none] *,html[data-rk-deck][data-rk-motion=none] *::before,html[data-rk-deck][data-rk-motion=none] *::after{animation:none!important;transition:none!important}`;
