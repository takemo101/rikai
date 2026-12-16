// 「フローの HTML を保存」（F77）の、子ページ（Markdown を描いた HTML）の許可の表：本文に付けてよい `class`・図・数式の中に付けてはいけない `class`・面に出す注記。
// **書き出し（`exportFlowPages.ts`：`tidy`）と、検査（`auditFlowExport.ts`）が、同じ表を読む**。フローの領域（上のバー・図・詳細の枠）は、同じ関数で作り直した `outerHTML` との完全一致で検査される：この表は、読まない。

/** 子ページの面に出す注記（定数。検査は、この表にある文だけを許す）。`omitted`：上限を超えた・`notmd`：Markdown でないページ（HTML・フロー） */
export const DOC_NOTES = {
  omitted: 'この子ページは、書き出しの上限（ページ数・大きさ）を超えたため、含めていません。アプリで開いてください。',
  notmd: 'この子ページは、Markdown ではない（HTML・フロー）ため、書き出しには含めていません。アプリで開いてください。',
} as const;
export type DocNote = keyof typeof DOC_NOTES;

// ---- 子ページの本文の `class`（許可表） ----
// 子ページの本文は、AI が書いた Markdown（生の HTML を含む）から作る。`class` は、無害化（`PURIFY`）を通っても残るので、**文書の部品の名前（`rk-app`・`fc`・`rk-pane` …）や、画面の CSS のクラス**（`turn-sr`・`viewpop` …）を付けて、
// 文書全体を覆う偽の面・見えない文字を作れてしまう。そこで、**本文が、実際に使うクラスだけ**を許す（書き出し `tidy()` が、ほかを落とす・検査 `auditDocBody` が、表にないものを拒む）。

/** 本文のどこにでも付いてよいクラス：本文の描画が付けるもの（`md`・コードの言語・タスク・アラート・図・数式・代わりの文字・`page:` のカードへのリンク・ライト／ダークの対） */
const DOC_CLASS_ANY =
  /^(?:rk-cardlink|rk-light|rk-dark|img-blocked|mm-err|dx-note|mermaid-block|mermaid-error|drawio-block|math-(?:block|inline|src|out|done|error)|task-(?:item|box|done)|language-[A-Za-z0-9_+#.-]{1,40})$/;
/** 整形ブロック（`.fmt`：diff・json・terminal・trace）の中だけのクラス：`fmt.ts` が付けるもの */
const DOC_CLASS_FMT =
  /^(?:fmt|fmt-(?:diff|json|term|trace)|dl|meta|hunk|add|del|a-[fg]\d{1,3}|a-[bdiu]|j[bcklnps]|t[bdmnrstz])$/;
/** 図・数式の中身（Mermaid・draw.io・KaTeX が作る要素）に付けてはいけないクラス（その 1）：書き出した文書の部品（上のバー・一覧・図・詳細の枠）の名前。手で、`FLOW_STYLE`（`exportFlowStyle.ts`）に出てくるクラスと合わせる。図の中のクラス名は、AI が、図の定義（`classDef` など）で、決められる */
const ISLAND_DENIED_CLASSES: Readonly<Record<string, true>> = {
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

/** 同（その 2）：選び・つながり・入力中の印と、左の一覧の「選択中」の印（`flow.css` の状態のクラス） */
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
/** 図・数式の中身：`class` の 1 語が、許されるか（文書の部品・画面のフローの部品の名前だけを、拒む：`ISLAND_DENIED_CLASSES`・`FLOW_STATE_CLASSES`・`rk-` で始まる語） */
export const isIslandClass = (token: string): boolean =>
  !(Object.hasOwn(ISLAND_DENIED_CLASSES, token) || Object.hasOwn(FLOW_STATE_CLASSES, token) || token.startsWith('rk-'));
/** 図・数式の置き場（中は、Mermaid・draw.io・KaTeX の出力）：`tidy`・検査が、同じ範囲を見る */
export const DOC_ISLAND = '.mermaid-block, .drawio-block, .math-block, .math-inline';
