// 「フローの HTML を保存」（F77）の、文書の決まりごと：CSP・`<style>` の中身（定数）・`<style>` の `id`。子ページの許可の表（クラス・注記）は `exportFlowClasses.ts`。
// **書き出し（`exportFlow.ts`）と、検査（`auditFlowExport.ts`）が、同じ定数を読む**（検査は、スクリプト・定数の `<style>` が、定数と完全に一致することを求める）。
//
// ## 見た目：画面（`flow/flow.css`・`flow/flow-modal.css`）と、同じ元から作る
//   画面のフローの CSS（`flow/flow.css`：カード・線・線の札・上の操作帯・左のカード一覧／`flow/flow-modal.css`：図の下の操作帯・詳細のモーダル）を、**そのまま**（`?raw`）、書き出した文書の `<style id="rk-flow-style">` に入れる（定数）。画面のカードの色・形・折り返し・選びの印・モーダルの作りを直せば、書き出しにも、そのまま効く（手で写さない）。
//   色・書体の変数（トークン）・アプリの共通の部品（ボタン `iconbtn`・左の一覧 `#side`・`.toc-*`・`.side-h`）・本文（Markdown）の規則・数式のフォントは、書き出しのときに、画面に読み込んだ CSS から、**文書の要素に当たる規則だけ**を取る（`exportCss.ts` の `pruneCss`。Markdown の書き出しと同じ）：もう 1 つの `<style id="rk-flow-screen">`。
//   この文書に固有の規則（全画面の枠・上のバー・左の一覧の開閉・外観の選び・矢じり・印刷・スクリプトなしのとき）だけ、ここ（`FLOW_DOC_CSS`）に、手で書く。外観は、`<html data-theme>`（ライト／ダーク：操作帯の選びが付ける）があればそれ・なければ（自動）`prefers-color-scheme`（OS の設定）に従う。
// **外への読み込みなし**：`url(`〔`data:`・`#` 以外〕・`@import`・外のフォント・画像を持たない。矢じりも、`marker`（`url(#…)` の参照）でなく、数値から作った `<path>`。
import flowScreenCss from '../../flow/flow.css?raw';
import flowModalCss from '../../flow/flow-modal.css?raw';
import { SIDE_WIDE_MIN } from '../../lib/breakpoints';
import { FLOW_IDS, FLOW_SCRIPT_SHA256 } from './exportFlowScript';

/**
 * 書き出した文書の最初の子の CSP：すべてを止め、**スクリプトは、定数のスクリプトの SHA-256 だけ**（`script-src 'sha256-…'`：ほかのスクリプト・イベント属性は、動かない）・`style-src` は `<style>` と `style` 属性（KaTeX の組版）・
 * 画像・フォントは `data:` だけ。通信（`connect-src`）・フレーム・フォーム・`<base>`・`<object>` は、すべて止まる。外への要求は、0
 */
export const FLOW_CSP = `default-src 'none'; script-src 'sha256-${FLOW_SCRIPT_SHA256}'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'`;

/** `<style>` の `id`：画面から取った規則（トークン・本文・フォント。書き出すときに作る）／定数（画面のフローの CSS＋この文書の規則） */
export const FLOW_SCREEN_STYLE_ID = 'rk-flow-screen';
export const FLOW_STYLE_ID = 'rk-flow-style';

const ID = (k: keyof typeof FLOW_IDS): string => `#${FLOW_IDS[k]}`;

/**
 * この文書に固有の規則（画面のフローの CSS のあとに置く：同じ強さなら、こちらが勝つ）。
 *  - 全画面：スクリプトが動くとき（`html.rk-js`）は、窓いっぱいに、上のバー（44px：画面の `#top`）＋左の一覧・図の列（操作帯・図・図の下の操作帯）。動かないときは、ふつうの縦の並び（図は、スクロール・子ページは、図の下に全部）。
 *  - 左の一覧（`#side`：画面と同じ id・同じ CSS）：広い窓（`SIDE_WIDE_MIN` 以上）は、図の横に並べる（既定は開く・☰ で閉じる）・狭い窓は、図に重ねて出す（ドロワー：既定は閉じる・☰・Esc・選ぶと閉じる）。
 *  - 外観の切り替え（`#rk-theme`：上のバーの右端のアイコン 1 つ：太陽・月。画面の上のバーの外観のボタンと同じ `button.iconbtn`）・文書の `color-scheme`・ライト／ダークの両方で描いた図（`.rk-light`・`.rk-dark`）は、`html[data-theme]`（なければ OS の設定）に従う。印刷は、いつもライト。
 *  - 詳細のモーダル：作りは画面と同じ（`flow-modal.css`）。ここは、開いている間だけ出す（`data-open`）・子ページの区画（`.rk-doc`）・動かないときの並びだけ。
 *  - 印の追加：矢じり（`.fe-arrow`）の色は、線と同じ（つながる線・選んだ線は、アクセントの色。選んだ線は、大きい矢じり）。
 *  - 子ページの本文（`.md`）：Markdown の書き出しと同じ見た目（画面の規則は、`<style id="rk-flow-screen">`）。
 */
const FLOW_DOC_CSS = [
  // 外観：`<html data-theme>`（ライト／ダーク：ボタンで選ぶ）がなければ、OS の設定（自動）。画面の CSS（`<style id="rk-flow-screen">`）と同じ規則を、ここにも置く（画面の CSS を取れないとき〔試験〕も、選びが効く）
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
  '.flowbar .fb-info{overflow:hidden;text-overflow:ellipsis}',
  // 外観の切り替え：上のバーの右端のアイコン 1 つ（画面の `#btn-theme` と同じ `button.iconbtn`：26px）。いま見えている外観の絵だけ出す（ライト＝太陽・ダーク＝月）：`data-theme` があればそれ・なければ OS の設定（標準の書き出しと同じ規則）
  '.rk-bar>.rk-theme{margin-left:auto}',
  '.rk-theme svg{width:15px;height:15px}',
  '.rk-moon{display:none}',
  '@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .rk-sun{display:none}:root:not([data-theme=light]) .rk-moon{display:block}}',
  ':root[data-theme=dark] .rk-sun{display:none}',
  ':root[data-theme=dark] .rk-moon{display:block}',
  '.rk-theme:focus-visible{outline:2px solid var(--accent);outline-offset:2px}',
  // 左の一覧と、図の列
  '.rk-cols{position:relative;flex:1 1 0;min-height:0;display:flex}',
  '.rk-cols>.rk-main{flex:1 1 0;min-width:0}',
  `${ID('side')}{flex:none;box-sizing:border-box;width:230px}`,
  `@media (min-width:${SIDE_WIDE_MIN}px){.rk-app[data-side=closed] ${ID('side')}{display:none}}`,
  `@media (max-width:${SIDE_WIDE_MIN - 1}px){html.rk-js ${ID('side')}{position:absolute;top:0;bottom:0;left:0;z-index:40;visibility:hidden;box-shadow:var(--shadow-pop)}html.rk-js .rk-app[data-drawer=open] ${ID('side')}{visibility:visible}}`,
  '.flowvp:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}',
  // 矢じり：数値から作った `<path>`。選んだ線は、大きい矢じり（`fe-arrow-sel`）
  '.fe-arrow{fill:var(--fl-edge)}',
  '.fe-rel .fe-arrow{fill:var(--accent)}',
  '.fe-arrow-sel{display:none;fill:var(--accent)}',
  '.fe-sel .fe-arrow{display:none}',
  '.fe-sel .fe-arrow-sel{display:inline}',
  // 詳細のモーダル（スクリプトが動くとき）：開いていない間は、見えない（`#rk-modal` の `data-open` がない間）。見た目は、画面と同じ（`flow-modal.css`：窓いっぱいの幕・中央の窓・狭い窓は全面）
  `html.rk-js ${ID('modal')}:not([data-open]){display:none}`,
  '.flm-scroll:focus{outline:none}',
  '.flm-scroll:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}',
  // 子ページの区画：画面の `.flm-child` と同じ（つながる線の下に、線で区切って並べる）。子ページが、そのカードのものだけ見える
  '.flm-scroll>.rk-docs>.flm-child{margin-top:16px}',
  '.rk-note{margin:8px 0;padding:6px 10px;color:var(--ink-2);border:1px dashed var(--line-strong);border-radius:var(--r)}',
  // 子ページの本文が、どんなクラス・位置の指定を持っても、この区画の外へ出ない（`position: fixed`・`absolute` の基準になり、はみ出しは切る）：クラスの許可表（検査）の、もう一重の守り
  '.rk-docs>.rk-doc{contain:layout paint}',
  '.rk-doc .md{min-width:0;overflow-wrap:anywhere}',
  '.rk-doc .md>svg,.rk-doc .md>p>svg{max-width:100%;height:auto}',
  '.rk-doc .md a.rk-cardlink{color:var(--accent-ink);background:var(--accent-soft);text-decoration:none;padding:0 5px;border-radius:var(--r-s)}',
  // 読み上げ用の、線の一覧（見えない）
  '.rk-app>.rk-links{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;list-style:none}',
  // ライト・ダークの両方で描いた図：外観の選び（`data-theme`）で、どちらかを出す。選びがなければ（自動）、OS の設定
  '.rk-dark{display:none}',
  '@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .rk-light{display:none}:root:not([data-theme=light]) .rk-dark{display:block}}',
  ':root[data-theme=dark] .rk-light{display:none}',
  ':root[data-theme=dark] .rk-dark{display:block}',
  // 狭い窓：上のバーの余白を詰める（画面の `#top` と同じ）
  '@media (max-width:900px){.rk-bar{gap:8px;padding:0 8px}}',
  '@media (max-width:560px){.rk-bar{gap:4px;padding:0 4px}.rk-ver{display:none}}',
  // スクリプトが動かないとき：図は、スクロール・子ページは、図の下に、全部（選ぶ操作の部品・左の一覧・操作帯・つながる線は、出さない）
  'html:not(.rk-js) body>.rk-app{min-height:0}',
  'html:not(.rk-js) :is(.rk-cols,.rk-main,.rk-body){display:block;flex:none}',
  'html:not(.rk-js) .flowvp{height:70vh;overflow:auto}',
  'html:not(.rk-js) .flowworld{position:relative}',
  'html:not(.rk-js) .fc,html:not(.rk-js) .fe-label,html:not(.rk-js) .flowvp{cursor:default}',
  `html:not(.rk-js) :is(${ID('side')},.rk-bar>button,.flowstrip,.fb-hint,.flm-close,[data-detail]){display:none}`,
  'html:not(.rk-js) .flmodal-back{position:static;display:block;padding:0;background:none;animation:none}',
  'html:not(.rk-js) .flmodal{width:auto;max-height:none;overflow:visible;border-top:1px solid var(--line-strong);border-radius:0;background:transparent;box-shadow:none;animation:none}',
  'html:not(.rk-js) .flm-scroll{overflow:visible}',
  'html:not(.rk-js) .flowtop :is(button,.fb-pct){display:none}',
  // 動き：動きを減らす設定では、出さない
  '@media (prefers-reduced-motion:reduce){.fc,.flmodal,.flmodal-back{transition:none!important;animation:none!important}}',
  // 印刷：ライトの配色（外観の選びに関わらず：画面の CSS は、`light-dark()` を、`:root` の変数の切り替え〔`--lightningcss-light`・`--lightningcss-dark`〕に変えているので、`color-scheme` に加えて、その切り替えも、ライトに戻す）・ライトの図・色を落とさない・操作帯の部品・左の一覧・図の下の操作帯・詳細の枠は出さない（図は、いま見ている範囲）
  `@media print{:root,:root[data-theme]{color-scheme:light;--lightningcss-light:initial;--lightningcss-dark: }.rk-light{display:block!important}.rk-dark{display:none!important}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}.flowtop button,.rk-bar>button,${ID('side')},.flowstrip{display:none!important}}`,
].join('\n');

/** 書き出した文書の `<style id="rk-flow-style">`（定数）：画面のフローの CSS（カード・線・一覧）＋ 詳細・操作帯の CSS ＋ この文書の規則 */
export const FLOW_STYLE = `${flowScreenCss}\n${flowModalCss}\n${FLOW_DOC_CSS}`;
