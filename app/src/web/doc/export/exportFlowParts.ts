// 「フローの HTML を保存」（F77）の、文書の決まりごと：CSP・`<style>` の中身（定数）・クラス名の許可の表・説明の文字・子ページの面の注記。
// **書き出し（`exportFlow.ts`）と、検査（`auditFlowExport.ts`）が、同じ定数を読む**（検査は、スクリプト・定数の `<style>` が、定数と完全に一致することを求める）。
//
// ## 見た目：画面（`flow/flow.css`）と、同じ元から作る
//   画面のフローの CSS（`flow/flow.css`：カード・線・線の札・上のバー）を、**そのまま**（`?raw`）、書き出した文書の `<style id="rk-flow-style">` に入れる（定数）。画面のカードの色・形・折り返し・選びの印を直せば、書き出しにも、そのまま効く（手で写さない）。
//   色・書体の変数（トークン）・本文（Markdown）の規則・数式のフォントは、書き出しのときに、画面に読み込んだ CSS から、**文書の要素に当たる規則だけ**を取る（`exportCss.ts` の `pruneCss`。Markdown の書き出しと同じ）：もう 1 つの `<style id="rk-flow-screen">`。
//   この文書に固有の規則（全画面の枠・外観の選び・カードの詳細のモーダル・矢じり・狭い窓・印刷・スクリプトなしのとき）だけ、ここ（`FLOW_DOC_CSS`）に、手で書く。外観は、`<html data-theme>`（ライト／ダーク：操作帯の選びが付ける）があればそれ・なければ（自動）`prefers-color-scheme`（OS の設定）に従う。
// **外への読み込みなし**：`url(`〔`data:`・`#` 以外〕・`@import`・外のフォント・画像を持たない。矢じりも、`marker`（`url(#…)` の参照）でなく、数値から作った `<path>`。
import type { Flow, FlowEdge } from '../../../shared/flow';
import flowScreenCss from '../../flow/flow.css?raw';
import { DIRECTION_LABEL } from '../../lib/flowNames';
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
 *  - 全画面：スクリプトが動くとき（`html.rk-js`）は、窓いっぱいに、上の操作帯＋図。動かないときは、ふつうの縦の並び（図は、スクロール・子ページは、図の下に全部）。
 *  - 外観の選び（`.fb-theme`：操作帯の自動｜ライト｜ダーク）・文書の `color-scheme`・ライト／ダークの両方で描いた図（`.rk-light`・`.rk-dark`）は、`html[data-theme]`（なければ OS の設定）に従う。印刷は、いつもライト。
 *  - 詳細（`.rk-pane`）：モーダル（`.rk-modal`：窓いっぱいの幕の中央・幅 min(960px, 92vw)・高さ最大 88vh・中でスクロール・狭い窓は全面）。選んだカードの題・種類・あらすじ・つながる線・子ページ（`section.rk-doc`）。閉じている間は、見えない（`body` の `data-pane` がない間）。
 *  - 印の追加：つながるカード（`.rk-rel`）。矢じり（`.fe-arrow`）の色は、線と同じ（選ぶと、アクセントの色）。
 *  - 子ページの本文（`.md`）：Markdown の書き出しと同じ見た目（画面の規則は、`<style id="rk-flow-screen">`）。モーダルの中は、大きな文字・読みやすい幅（72ch）。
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
  // 上の操作帯：画面の `.flowtop`・`.flowbar` と同じ。題は、左に
  '.rk-title{margin:0;flex:none;max-width:min(40ch,50%);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;font-weight:600;line-height:1.4;color:var(--ink)}',
  '.flowbar .fb-info{overflow:hidden;text-overflow:ellipsis}',
  // 外観の選び（自動｜ライト｜ダーク）：つながった 3 つのボタン。選んでいるものは、色・太字・地（色だけにしない：`aria-pressed`）
  '.fb-theme{display:inline-flex;align-items:stretch;overflow:hidden;border:1px solid var(--line-strong);border-radius:var(--r);background:var(--card)}',
  '.flowbar .fb-th{display:inline-flex;align-items:center;gap:5px;min-height:28px;padding:3px 10px;font-size:var(--fs-s);color:var(--ink-2);background:transparent;border:0;border-radius:0;white-space:nowrap}',
  '.flowbar .fb-th+.fb-th{border-left:1px solid var(--line-strong)}',
  '.flowbar .fb-th:hover{background:var(--hover);color:var(--ink)}',
  '.flowbar .fb-th[aria-pressed=true]{background:var(--accent-soft);color:var(--accent-ink);font-weight:700}',
  '.flowbar .fb-th:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}',
  '.rk-app>.rk-body{position:relative;flex:1 1 0;min-height:0;display:flex}',
  '.rk-app>.rk-body>.flowvp{min-width:0}',
  '.flowvp:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}',
  '.fe-label{cursor:default}',
  '.fe-arrow{fill:var(--fl-edge)}',
  '.fe-rel .fe-arrow,.fe-sel .fe-arrow{fill:var(--accent)}',
  '.flowvp[data-sel] .fe-plain .fe-arrow{opacity:.28}',
  // 詳細のモーダル（スクリプトが動くとき）：窓いっぱいの幕（`.rk-modal`）の中央に、詳細（`.rk-pane`：幅 min(960px, 92vw)・高さ最大 88vh・中でスクロール）。開いていない間は、見えない（`.rk-body` の `data-pane` がない間）。狭い窓は、全面
  'html.rk-js .rk-app>.rk-body:not([data-pane]) .rk-modal{display:none}',
  'html.rk-js .rk-modal{position:fixed;inset:0;z-index:50;box-sizing:border-box;display:flex;align-items:center;justify-content:center;padding:6vh 4vw;background:var(--scrim);overscroll-behavior:contain}',
  '.rk-pane{display:flex;flex-direction:column;min-width:0;background:var(--surface);color:var(--ink)}',
  'html.rk-js .rk-pane{width:min(960px,92vw);max-height:88vh;overflow:hidden;border:1px solid var(--line-strong);border-radius:var(--r-l);box-shadow:0 24px 64px rgba(0,0,0,.35)}',
  '.rk-pane-head{flex:none;display:flex;align-items:center;gap:10px;min-height:52px;padding:8px 14px 8px 24px;border-bottom:1px solid var(--line)}',
  '.rk-pane-kind{flex:none;display:inline-flex;align-items:center;min-height:22px;padding:0 10px;font-size:12px;font-weight:600;color:var(--ink-2);border:1px solid var(--line-strong);border-radius:11px}',
  '.rk-pane-title{flex:1 1 auto;min-width:0;margin:0;overflow-wrap:anywhere;font-size:18px;font-weight:600;line-height:1.4}',
  '.rk-pane-close{flex:none;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;padding:0;color:var(--ink-2);background:var(--card);border:1px solid var(--line-strong);border-radius:var(--r)}',
  '.rk-pane-close:hover{background:var(--hover);color:var(--ink)}',
  '.rk-pane-close:focus-visible{outline:2px solid var(--accent);outline-offset:2px}',
  '.rk-pane-scroll{flex:1 1 auto;min-height:0;overflow:auto;padding:12px 16px 40px;overscroll-behavior:contain}',
  'html.rk-js .rk-pane-scroll{padding:16px 24px 40px;font-size:17px}',
  '.rk-pane-scroll:focus{outline:none}',
  '.rk-pane-scroll:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}',
  // 読みやすい幅：あらすじ・つながる線・子ページの本文は、同じ幅（72 文字ぶん）の列に、中央で揃える
  'html.rk-js .rk-pane-scroll>*{max-width:72ch;margin-left:auto;margin-right:auto}',
  '.rk-pane-sum{margin:0 0 8px;color:var(--ink-2);line-height:1.6;overflow-wrap:anywhere}',
  '.rk-pane-links{list-style:none;display:flex;flex-wrap:wrap;gap:8px;margin:8px 0;padding:0}',
  '.rk-pane-links button{display:inline-flex;align-items:center;min-height:32px;padding:4px 12px;font-size:var(--fs-s);color:var(--ink-2);background:var(--card);border:1px solid var(--line-strong);border-radius:var(--r);text-align:left}',
  '.rk-pane-links button:hover{background:var(--hover);border-color:var(--accent)}',
  '.rk-pane-links button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}',
  '.rk-nodoc{margin:12px 0 0;color:var(--muted);font-size:var(--fs-s)}',
  'html.rk-js .rk-nodoc{font-size:inherit}',
  '.rk-doc{margin-top:14px;padding-top:10px;border-top:1px solid var(--line)}',
  '.rk-doc-title{margin:0 0 8px;font-size:12px;font-weight:600;color:var(--muted)}',
  '.rk-note{margin:8px 0;padding:6px 10px;color:var(--ink-2);border:1px dashed var(--line-strong);border-radius:var(--r)}',
  // 子ページの本文が、どんなクラス・位置の指定を持っても、この区画の外へ出ない（`position: fixed`・`absolute` の基準になり、はみ出しは切る）：クラスの許可表（検査）の、もう一重の守り
  '.rk-docs>.rk-doc{contain:layout paint}',
  '.rk-doc .md{min-width:0;overflow-wrap:anywhere}',
  'html.rk-js .rk-doc .md{font-size:inherit;line-height:1.85}',
  '.rk-doc .md>svg,.rk-doc .md>p>svg{max-width:100%;height:auto}',
  '.rk-doc .md a.rk-cardlink{color:var(--accent-ink);background:var(--accent-soft);text-decoration:none;padding:0 5px;border-radius:var(--r-s)}',
  // 読み上げ用の、線の一覧（見えない）
  '.rk-app>.rk-links{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;list-style:none}',
  // ライト・ダークの両方で描いた図：外観の選び（`data-theme`）で、どちらかを出す。選びがなければ（自動）、OS の設定
  '.rk-dark{display:none}',
  '@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .rk-light{display:none}:root:not([data-theme=light]) .rk-dark{display:block}}',
  ':root[data-theme=dark] .rk-light{display:none}',
  ':root[data-theme=dark] .rk-dark{display:block}',
  // 狭い窓：モーダルは、全面
  '@media (max-width:760px){html.rk-js .rk-modal{padding:0}html.rk-js .rk-pane{width:100%;height:100%;max-height:none;border:0;border-radius:0;box-shadow:none}.rk-pane-head{padding-left:14px}.rk-pane-scroll{padding:12px 14px 32px}}',
  // スクリプトが動かないとき：図は、スクロール・子ページは、図の下に、全部（選ぶ操作の部品は、出さない）
  'html:not(.rk-js) body>.rk-app{min-height:0}',
  'html:not(.rk-js) .rk-app>.rk-body{display:block}',
  'html:not(.rk-js) .flowvp{height:70vh;overflow:auto}',
  'html:not(.rk-js) .flowworld{position:relative}',
  'html:not(.rk-js) .fc,html:not(.rk-js) .flowvp{cursor:default}',
  'html:not(.rk-js) .rk-pane{display:block;border-top:1px solid var(--line-strong)}',
  `html:not(.rk-js) :is(.rk-pane-head,.rk-pane-sum,.rk-pane-links,${ID('noDoc')}){display:none}`,
  'html:not(.rk-js) .rk-pane-scroll{overflow:visible;font-size:inherit}',
  'html:not(.rk-js) .flowbar :is(button,.fb-pct,.fb-theme){display:none}',
  // 動き：モーダルは、ふわっと出る。動きを減らす設定では、出さない
  '@keyframes rk-fade{from{opacity:0}to{opacity:1}}',
  '@media (prefers-reduced-motion:no-preference){html.rk-js .rk-modal{animation:rk-fade .14s ease-out}}',
  '@media (prefers-reduced-motion:reduce){.fc,.rk-pane,.rk-modal{transition:none!important;animation:none!important}}',
  // 印刷：ライトの配色（外観の選びに関わらず：画面の CSS は、`light-dark()` を、`:root` の変数の切り替え〔`--lightningcss-light`・`--lightningcss-dark`〕に変えているので、`color-scheme` に加えて、その切り替えも、ライトに戻す）・ライトの図・色を落とさない・操作帯の部品と詳細の枠は出さない（図は、いま見ている範囲）
  '@media print{:root,:root[data-theme]{color-scheme:light;--lightningcss-light:initial;--lightningcss-dark: }.rk-light{display:block!important}.rk-dark{display:none!important}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}.flowtop button,.fb-theme{display:none}}',
].join('\n');

/** 書き出した文書の `<style id="rk-flow-style">`（定数）：画面のフローの CSS＋この文書の規則 */
export const FLOW_STYLE = `${flowScreenCss}\n${FLOW_DOC_CSS}`;

/** 書き出した文書の、フローの部分（`.rk-app`）の `class` に使ってよい語（検査の許可の表）。ここにない語は、許さない。子ページの本文（`article.md` の中）は、別の検査 */
export const FLOW_CLASSES: Readonly<Record<string, true>> = {
  'rk-app': true,
  'rk-bar': true,
  'rk-title': true,
  'rk-meta': true,
  'rk-body': true,
  'rk-links': true,
  'rk-modal': true,
  'rk-pane': true,
  'rk-pane-head': true,
  'rk-pane-kind': true,
  'rk-pane-title': true,
  'rk-pane-close': true,
  'rk-pane-scroll': true,
  'rk-pane-sum': true,
  'rk-pane-links': true,
  'rk-nodoc': true,
  'rk-docs': true,
  'rk-doc': true,
  'rk-doc-title': true,
  'rk-note': true,
  flowtop: true,
  flowbar: true,
  flowvp: true,
  flowworld: true,
  flowedges: true,
  iconbtn: true,
  'fb-pct': true,
  'fb-fit': true,
  'fb-info': true,
  'fb-theme': true,
  'fb-th': true,
  lucide: true,
  'turn-sr': true,
  fe: true,
  'fe-plain': true,
  'fe-back': true,
  'fe-line': true,
  'fe-arrow': true,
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
  md: true,
};

/** 子ページの面に出す注記（定数。検査は、この表にある文だけを許す）。`omitted`：上限を超えた・`notmd`：Markdown でないページ（HTML・フロー） */
export const DOC_NOTES = {
  omitted: 'この子ページは、書き出しの上限（ページ数・大きさ）を超えたため、含めていません。アプリで開いてください。',
  notmd: 'この子ページは、Markdown ではない（HTML・フロー）ため、書き出しには含めていません。アプリで開いてください。',
} as const;
export type DocNote = keyof typeof DOC_NOTES;

/** 操作帯の、1 行の説明 */
export const metaLine = (flow: Flow, version: number): string =>
  `v${version}・カード ${flow.cards.length} 枚・線 ${flow.edges.length} 本・向き：${DIRECTION_LABEL[flow.direction]}`;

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
