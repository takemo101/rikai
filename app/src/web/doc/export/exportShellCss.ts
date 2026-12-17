// フロー・ボードの書き出し（`exportFlowStyle.ts`・`exportBoardStyle.ts`）の文書に、**一語まで同じ規則**：全画面の枠・上のバー・外観の切り替え（太陽・月）・左の一覧（`#side`）の幅と開閉・狭い窓の詰め・スクリプトなしの土台。
// 各文書は、`[...SHELL_CSS, …固有の規則]` を、画面の CSS のあとに置く。**同じ選択子で内容が違う規則（`.rk-cols>.rk-main` など）は、ここに入れない**（順序の入れ替えで効きが変わる：各文書に置く）。
// 数値は、画面の `app.css` と同じ手書き：`#side` の幅（230px）・上のバーの高さ（44px：`#top`）・狭い窓の詰め（900px・560px）。`#side` は、スクリプトの `FLOW_IDS.side`・`BOARD_IDS.side`（同じ `side`）。
import { SIDE_WIDE_MIN } from '../../lib/breakpoints';

/**
 * 書き出した文書の最初の子の CSP：すべてを止め、**スクリプトは、定数のスクリプトの SHA-256 だけ**（`script-src 'sha256-…'`：ほかのスクリプト・イベント属性は、動かない）・`style-src` は `<style>` と `style` 属性・
 * 画像・フォントは `data:` だけ。通信（`connect-src`）・フレーム・フォーム・`<base>`・`<object>` は、すべて止まる。外への要求は、0
 */
export const docCsp = (scriptSha256: string): string =>
  `default-src 'none'; script-src 'sha256-${scriptSha256}'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'`;

export const SHELL_CSS: readonly string[] = [
  // 外観：`<html data-theme>`（ライト／ダーク：ボタンで選ぶ）がなければ、OS の設定（自動）。画面の CSS（`<style id="rk-…-screen">`）と同じ規則を、ここにも置く（画面の CSS を取れないとき〔試験〕も、選びが効く）
  ':root{color-scheme:light dark}',
  ':root[data-theme=light]{color-scheme:light}',
  ':root[data-theme=dark]{color-scheme:dark}',
  '[hidden]{display:none!important}',
  'html,body{height:100%;margin:0}',
  'body{background:var(--paper);color:var(--ink)}',
  'body>.rk-app{display:flex;flex-direction:column;min-height:100%}',
  'html.rk-js body{overflow:hidden}',
  'html.rk-js body>.rk-app{position:fixed;inset:0;min-height:0}',
  // 上のバー：画面の `#top` と同じ（44px・下に線・題は 13.5px の太字）。左の端が、一覧の開閉（☰）
  '.rk-bar{flex:none;box-sizing:border-box;display:flex;align-items:center;gap:10px;height:44px;padding:0 12px;background:var(--paper);border-bottom:1px solid var(--line)}',
  '.rk-bar>button.iconbtn{flex:none}',
  '.rk-title{flex:0 1 auto;min-width:0;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13.5px;font-weight:600;line-height:1.4;color:var(--ink)}',
  '.rk-ver{flex:none;display:inline-flex;align-items:center;min-height:20px;padding:0 8px;font-size:11px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--ink-2);border:1px solid var(--line-strong);border-radius:10px}',
  // 外観の切り替え：上のバーの右端のアイコン 1 つ（画面の `#btn-theme` と同じ `button.iconbtn`：26px）。いま見えている外観の絵だけ出す（ライト＝太陽・ダーク＝月）：`data-theme` があればそれ・なければ OS の設定（標準の書き出しと同じ規則）
  '.rk-bar>.rk-theme{margin-left:auto}',
  '.rk-theme svg{width:15px;height:15px}',
  '.rk-moon{display:none}',
  '@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .rk-sun{display:none}:root:not([data-theme=light]) .rk-moon{display:block}}',
  ':root[data-theme=dark] .rk-sun{display:none}',
  ':root[data-theme=dark] .rk-moon{display:block}',
  '.rk-theme:focus-visible{outline:2px solid var(--accent);outline-offset:2px}',
  // 左の一覧（`#side`）と、本文の列
  '.rk-cols{position:relative;flex:1 1 0;min-height:0;display:flex}',
  `#side{flex:none;box-sizing:border-box;width:230px}`,
  `@media (min-width:${SIDE_WIDE_MIN}px){.rk-app[data-side=closed] #side{display:none}}`,
  `@media (max-width:${SIDE_WIDE_MIN - 1}px){html.rk-js #side{position:absolute;top:0;bottom:0;left:0;z-index:40;visibility:hidden;box-shadow:var(--shadow-pop)}html.rk-js .rk-app[data-drawer=open] #side{visibility:visible}}`,
  // 狭い窓：上のバーの余白を詰める（画面の `#top` と同じ）
  '@media (max-width:900px){.rk-bar{gap:8px;padding:0 8px}}',
  '@media (max-width:560px){.rk-bar{gap:4px;padding:0 4px}.rk-ver{display:none}}',
  // スクリプトが動かないとき：ふつうの縦の並び（固有の規則は、各文書）
  'html:not(.rk-js) body>.rk-app{min-height:0}',
];
