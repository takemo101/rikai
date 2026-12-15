// 「フローの HTML を保存」（F77）の、文書の決まりごと：CSP・`<style>` の中身（定数）・クラス名の許可の表・説明の文字・子ページの面の注記。
// **書き出し（`exportFlow.ts`）と、検査（`auditFlowExport.ts`）が、同じ定数を読む**（検査は、スクリプト・定数の `<style>` が、定数と完全に一致することを求める）。
//
// ## 見た目：画面（`flow/flow.css`・`flow/flow-modal.css`）と、同じ元から作る
//   画面のフローの CSS（`flow/flow.css`：カード・線・線の札・上の操作帯・左のカード一覧／`flow/flow-modal.css`：図の下の操作帯・詳細のモーダル）を、**そのまま**（`?raw`）、書き出した文書の `<style id="rk-flow-style">` に入れる（定数）。画面のカードの色・形・折り返し・選びの印・モーダルの作りを直せば、書き出しにも、そのまま効く（手で写さない）。
//   色・書体の変数（トークン）・アプリの共通の部品（ボタン `iconbtn`・左の一覧 `#side`・`.toc-*`・`.side-h`）・本文（Markdown）の規則・数式のフォントは、書き出しのときに、画面に読み込んだ CSS から、**文書の要素に当たる規則だけ**を取る（`exportCss.ts` の `pruneCss`。Markdown の書き出しと同じ）：もう 1 つの `<style id="rk-flow-screen">`。
//   この文書に固有の規則（全画面の枠・上のバー・左の一覧の開閉・外観の選び・矢じり・印刷・スクリプトなしのとき）だけ、ここ（`FLOW_DOC_CSS`）に、手で書く。外観は、`<html data-theme>`（ライト／ダーク：操作帯の選びが付ける）があればそれ・なければ（自動）`prefers-color-scheme`（OS の設定）に従う。
// **外への読み込みなし**：`url(`〔`data:`・`#` 以外〕・`@import`・外のフォント・画像を持たない。矢じりも、`marker`（`url(#…)` の参照）でなく、数値から作った `<path>`。
import type { FlowEdge } from '../../../shared/flow';
import flowScreenCss from '../../flow/flow.css?raw';
import flowModalCss from '../../flow/flow-modal.css?raw';
import { FLOW_IDS, FLOW_SCRIPT_SHA256, SIDE_WIDE_MIN } from './exportFlowScript';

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
 *  - 外観の選び（`.fb-theme`：操作帯の右端の自動｜ライト｜ダーク：画面の「表示」の選び〔`.viewopts`〕と同じ見た目）・文書の `color-scheme`・ライト／ダークの両方で描いた図（`.rk-light`・`.rk-dark`）は、`html[data-theme]`（なければ OS の設定）に従う。印刷は、いつもライト。
 *  - 詳細のモーダル：作りは画面と同じ（`flow-modal.css`）。ここは、開いている間だけ出す（`data-open`）・子ページの区画（`.rk-doc`）・動かないときの並びだけ。
 *  - 印の追加：矢じり（`.fe-arrow`）の色は、線と同じ（つながる線・選んだ線は、アクセントの色。選んだ線は、大きい矢じり）。
 *  - 子ページの本文（`.md`）：Markdown の書き出しと同じ見た目（画面の規則は、`<style id="rk-flow-screen">`）。
 */
export const FLOW_DOC_CSS = [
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
  // 外観の選び（自動｜ライト｜ダーク）：画面の「表示」の選び（`.viewopts`）と同じ：つながった 3 つのボタン・選んでいるものは、太字・アクセントの枠・地（色だけにしない：太さ・枠の太さ・`aria-pressed`）
  '.fb-theme{display:inline-flex;align-items:stretch}',
  '.fb-theme .fb-th{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:28px;margin-left:-1px;padding:0 10px;font-size:var(--fs-s);line-height:1.4;white-space:nowrap;color:var(--ink-2);background:var(--card);border:1px solid var(--line-strong);border-radius:0}',
  '.fb-theme .fb-th:first-child{margin-left:0;border-radius:var(--r) 0 0 var(--r)}',
  '.fb-theme .fb-th:last-child{border-radius:0 var(--r) var(--r) 0}',
  '.fb-theme .fb-th svg.lucide{width:14px;height:14px}',
  '.fb-theme .fb-th:hover{background:var(--hover);color:var(--ink)}',
  '.fb-theme .fb-th[aria-pressed=true]{position:relative;z-index:1;font-weight:600;color:var(--accent-ink);background:var(--accent-soft);border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}',
  '.fb-theme .fb-th:focus-visible{position:relative;z-index:2;outline:2px solid var(--accent);outline-offset:2px}',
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
  '@media (max-width:560px){.rk-bar{gap:4px;padding:0 4px}.rk-ver{display:none}.fb-theme .fb-th{padding:0 7px}}',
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
  'html:not(.rk-js) .flowtop :is(button,.fb-pct,.fb-theme){display:none}',
  // 動き：動きを減らす設定では、出さない
  '@media (prefers-reduced-motion:reduce){.fc,.flmodal,.flmodal-back{transition:none!important;animation:none!important}}',
  // 印刷：ライトの配色（外観の選びに関わらず：画面の CSS は、`light-dark()` を、`:root` の変数の切り替え〔`--lightningcss-light`・`--lightningcss-dark`〕に変えているので、`color-scheme` に加えて、その切り替えも、ライトに戻す）・ライトの図・色を落とさない・操作帯の部品・左の一覧・図の下の操作帯・詳細の枠は出さない（図は、いま見ている範囲）
  `@media print{:root,:root[data-theme]{color-scheme:light;--lightningcss-light:initial;--lightningcss-dark: }.rk-light{display:block!important}.rk-dark{display:none!important}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}.flowtop button,.fb-theme,.rk-bar>button,${ID('side')},.flowstrip{display:none!important}}`,
].join('\n');

/** 書き出した文書の `<style id="rk-flow-style">`（定数）：画面のフローの CSS（カード・線・一覧）＋ 詳細・操作帯の CSS ＋ この文書の規則 */
export const FLOW_STYLE = `${flowScreenCss}\n${flowModalCss}\n${FLOW_DOC_CSS}`;

/** 書き出した文書の、フローの部分（`.rk-app`）の `class` に使ってよい語（検査の許可の表）。ここにない語は、許さない。子ページの本文（`article.md` の中）は、別の検査 */
export const FLOW_CLASSES: Readonly<Record<string, true>> = {
  'rk-app': true,
  'rk-bar': true,
  'rk-title': true,
  'rk-ver': true,
  'rk-cols': true,
  'rk-main': true,
  'rk-body': true,
  'rk-links': true,
  'rk-modal': true,
  'rk-side': true,
  'rk-docs': true,
  'rk-doc': true,
  'rk-note': true,
  flowtop: true,
  flowbar: true,
  flowvp: true,
  flowworld: true,
  flowedges: true,
  flowstage: true,
  flowbody: true,
  flowstrip: true,
  iconbtn: true,
  'fb-pct': true,
  'fb-fit': true,
  'fb-info': true,
  'fb-hint': true,
  'fb-extra': true,
  'fb-theme': true,
  'fb-th': true,
  lucide: true,
  'turn-sr': true,
  fe: true,
  'fe-plain': true,
  'fe-back': true,
  'fe-line': true,
  'fe-arrow': true,
  'fe-arrow-sel': true,
  'fe-hit': true,
  'fe-halo': true,
  'fe-label': true,
  'fe-label-plain': true,
  'has-lt': true,
  'fe-lt': true,
  'fe-ct': true,
  fc: true,
  'fc-shape': true,
  'fc-head': true,
  'fc-kind': true,
  'fc-tag': true,
  'fc-title': true,
  'fc-sum': true,
  'fc-page': true,
  'k-start': true,
  'k-step': true,
  'k-decision': true,
  'k-end': true,
  't-neutral': true,
  't-info': true,
  't-good': true,
  't-warn': true,
  't-bad': true,
  toc: true,
  'fl-list': true,
  'side-h': true,
  'side-hb': true,
  'side-hn': true,
  'toc-row': true,
  'toc-item': true,
  'fl-item': true,
  'fl-kind': true,
  'toc-ns': true,
  'toc-nb': true,
  'fl-open': true,
  'fs-hint': true,
  'fs-sel': true,
  'fs-kind': true,
  'fs-title': true,
  'fs-btn': true,
  'fs-detail': true,
  'fs-off': true,
  'flmodal-back': true,
  flmodal: true,
  'flm-close': true,
  'flm-scroll': true,
  'flm-body': true,
  'flm-chips': true,
  'flm-chip': true,
  'flm-kind': true,
  'flm-title': true,
  'flm-sum': true,
  'flm-nosum': true,
  'flm-cond': true,
  'flm-ends': true,
  'flm-end': true,
  'flm-linkwrap': true,
  'flm-links': true,
  'flm-h': true,
  'flm-link': true,
  'flm-link-t': true,
  'flm-link-l': true,
  'flm-linkedge': true,
  'flm-more': true,
  'flm-child': true,
  'flm-md': true,
  md: true,
};

/** 子ページの面に出す注記（定数。検査は、この表にある文だけを許す）。`omitted`：上限を超えた・`notmd`：Markdown でないページ（HTML・フロー） */
export const DOC_NOTES = {
  omitted: 'この子ページは、書き出しの上限（ページ数・大きさ）を超えたため、含めていません。アプリで開いてください。',
  notmd: 'この子ページは、Markdown ではない（HTML・フロー）ため、書き出しには含めていません。アプリで開いてください。',
} as const;
export type DocNote = keyof typeof DOC_NOTES;

/** 読み上げ用の、線の 1 行：`始点 → 終点（label）`。端点のカードがなければ、`id` */
export const linkLine = (e: FlowEdge, titleOf: ReadonlyMap<string, string>): string =>
  `${titleOf.get(e.from) ?? e.from} → ${titleOf.get(e.to) ?? e.to}${e.label ? `（${e.label}）` : ''}`;

/** `href` に付ける、カードへのリンク（子ページの中の `page:` のリンク）：`#card=<id>` */
export { CARD_HASH_PREFIX } from './exportFlowScript';

// ---- 子ページの本文の `class`（許可表） ----
// 子ページの本文は、AI が書いた Markdown（生の HTML を含む）から作る。`class` は、無害化（`PURIFY`）を通っても残るので、**文書の部品の名前（`rk-app`・`fc`・`rk-pane` …）や、画面の CSS のクラス**（`turn-sr`・`viewpop` …）を付けて、
// 文書全体を覆う偽の面・見えない文字を作れてしまう。そこで、**本文が、実際に使うクラスだけ**を許す（書き出し `tidy()` が、ほかを落とす・検査 `auditDocBody` が、表にないものを拒む）。

/** 本文のどこにでも付いてよいクラス：本文の描画が付けるもの（`md`・コードの言語・タスク・アラート・図・数式・代わりの文字・`page:` のカードへのリンク・ライト／ダークの対） */
const DOC_CLASS_ANY =
  /^(?:rk-cardlink|rk-light|rk-dark|img-blocked|mm-err|dx-note|mermaid-block|mermaid-error|drawio-block|math-(?:block|inline|src|out|done|error)|task-(?:item|box|done)|language-[A-Za-z0-9_+#.-]{1,40})$/;
/** 整形ブロック（`.fmt`：diff・json・terminal・trace）の中だけのクラス：`fmt.ts` が付けるもの */
const DOC_CLASS_FMT =
  /^(?:fmt|fmt-(?:diff|json|term|trace)|dl|meta|hunk|add|del|a-[fg]\d{1,3}|a-[bdiu]|j[bcklnps]|t[bdmnrstz])$/;
/** 図・数式の中身（Mermaid・draw.io・KaTeX が作る要素）に付いてはいけないクラス：文書の部品・画面のフローの部品の名前（`FLOW_CLASSES`）と、その選びの印。図の中のクラス名は、AI が、図の定義（`classDef` など）で、決められる */
const FLOW_STATE_CLASSES: Readonly<Record<string, true>> = {
  sel: true,
  rel: true,
  cur: true,
  'fl-check': true,
  'fe-rel': true,
  'fe-sel': true,
  'fe-label-rel': true,
  'fe-label-sel': true,
  'fc-check': true,
  'fc-halo': true,
  pending: true,
};
/** 図・数式の外：`class` の 1 語が、許されるか。`fmt` の語は、`.fmt` の中（`inFmt`）だけ */
export const isDocClass = (token: string, inFmt: boolean): boolean =>
  DOC_CLASS_ANY.test(token) || ((inFmt || token === 'fmt' || token.startsWith('fmt-')) && DOC_CLASS_FMT.test(token));
/** 図・数式の中身：`class` の 1 語が、許されるか（文書の部品・画面のフローの部品の名前だけを、拒む） */
export const isIslandClass = (token: string): boolean =>
  !(Object.hasOwn(FLOW_CLASSES, token) || Object.hasOwn(FLOW_STATE_CLASSES, token) || token.startsWith('rk-'));
/** 図・数式の置き場（中は、Mermaid・draw.io・KaTeX の出力）：`tidy`・検査が、同じ範囲を見る */
export const DOC_ISLAND = '.mermaid-block, .drawio-block, .math-block, .math-inline';
