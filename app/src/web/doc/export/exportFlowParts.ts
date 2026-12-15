// 「フローの HTML を保存」（F77・FL4）の、文書の決まりごと：CSP・`<style>` の中身（定数）・クラス名の許可の表・説明の文字。**書き出し（`exportFlow.ts`）と、検査（`auditFlowExport.ts`）が、同じ定数を読む**（検査は、`<style>` が定数と完全に一致することを求める）。
// 見た目は、画面（`flow/flow.css`）のカード・線・線の札と同じ規則（色・枠・形・折り返し・省略）：**カード・線の位置は、画面と同じ配置（`flow/layout.ts`）から求める**。色は、画面のトークン（`styles/app.css`）の値：外観は、`prefers-color-scheme`（OS の設定）に従う。
// **スクリプトなし・外の読み込みなし**：`url(`・`@import`・外のフォント・画像を持たない。矢じりも、`marker`（`url(#…)` の参照）でなく、数値から作った `<path>`。

import type { Flow, FlowEdge } from '../../../shared/flow';
import { DIRECTION_LABEL } from '../../lib/flowNames';

/** 書き出した文書の最初の子の CSP：すべてを止め、`style-src` だけ（`<style>` と `style` 属性）を許す。スクリプト・通信・フレーム・画像・フォントの読み込みは、すべて止まる */
export const FLOW_CSP = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

/** `<style>` の `id`（検査が探す） */
export const FLOW_STYLE_ID = 'rk-flow-style';

const SANS = '-apple-system,BlinkMacSystemFont,"Hiragino Sans","Noto Sans JP","Segoe UI",sans-serif';
const MONO = 'ui-monospace,"SF Mono",Menlo,Consolas,monospace';

/** 外観の変数（`styles/app.css` の `light-dark(ライト, ダーク)` の値と同じ） */
const LIGHT = {
  paper: '#fff',
  card: '#fff',
  line: '#e4e4e7',
  lineStrong: '#d4d4d8',
  ink: '#18181b',
  ink2: '#3f3f46',
  muted: '#63636b',
  accent: '#2563eb',
  ok: '#15803d',
  warn: '#b45309',
  err: '#b91c1c',
} as const;
const DARK = {
  paper: '#09090b',
  card: '#18181b',
  line: '#27272a',
  lineStrong: '#52525b',
  ink: '#fafafa',
  ink2: '#d4d4d8',
  muted: '#a1a1aa',
  accent: '#60a5fa',
  ok: '#4ade80',
  warn: '#fbbf24',
  err: '#f87171',
} as const;

const vars = (v: typeof LIGHT | typeof DARK): string =>
  `--paper:${v.paper};--card:${v.card};--line:${v.line};--line-strong:${v.lineStrong};--ink:${v.ink};--ink-2:${v.ink2};--muted:${v.muted};--accent:${v.accent};--ok:${v.ok};--warn:${v.warn};--err:${v.err}`;

/** 書き出した文書の `<style>` の中身（定数） */
export const FLOW_STYLE = [
  `:root{color-scheme:light dark;${vars(LIGHT)}}`,
  `@media (prefers-color-scheme:dark){:root{${vars(DARK)}}}`,
  '*{box-sizing:border-box}',
  `html,body{margin:0}body{font:13px/1.6 ${SANS};color:var(--ink);background:var(--paper);-webkit-font-smoothing:antialiased}`,
  '.rk-flow{padding:24px}',
  '.rk-head h1{margin:0 0 4px;font-size:20px;line-height:1.3;font-weight:700;overflow-wrap:anywhere}',
  '.rk-meta{margin:0 0 16px;font-size:12px;color:var(--muted)}',
  '.rk-scroll{overflow:auto;padding:24px;border:1px solid var(--line);border-radius:8px}',
  '.rk-stage{position:relative}',
  '.rk-edges{position:absolute;left:0;top:0;overflow:visible}',
  '.fe-line{fill:none;stroke:var(--muted);stroke-width:1.5px}',
  '.fe-arrow{fill:var(--muted)}',
  // 線の札
  `.fe-label{position:absolute;display:flex;align-items:center;gap:4px;padding:0 8px;overflow:hidden;white-space:nowrap;font-size:11px;line-height:1;color:var(--ink-2);background:var(--paper);border:1px solid var(--line-strong);border-radius:12px}`,
  '.fe-lt{flex:0 0 auto;max-width:100%;overflow:hidden;text-overflow:ellipsis;font-weight:600}',
  `.fe-ct{flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;font-family:${MONO};font-size:10px;color:var(--muted)}`,
  // カード：種類は形（開始＝丸みの強い箱・手順＝箱・判断＝切り欠き・終了＝二重の枠）。色調は枠と地の色
  `.fc{--tn:var(--muted);--tn-bg:var(--card);position:absolute;display:flex;flex-direction:column;justify-content:center;gap:2px;padding:8px 12px;overflow:hidden;text-align:left;font-size:13px;color:var(--ink);background:var(--tn-bg);border:1.5px solid var(--tn);border-radius:8px}`,
  '.fc.t-info{--tn:var(--accent)}',
  '.fc.t-good{--tn:var(--ok)}',
  '.fc.t-warn{--tn:var(--warn)}',
  '.fc.t-bad{--tn:var(--err)}',
  '.fc:is(.t-info,.t-good,.t-warn,.t-bad){--tn-bg:color-mix(in srgb,var(--tn) 9%,var(--card))}',
  '.fc.k-start{border-radius:54px;padding-inline:26px}',
  '.fc.k-end{box-shadow:inset 0 0 0 3px var(--tn-bg),inset 0 0 0 4.5px var(--tn)}',
  '.fc.k-decision{border:0;background:transparent;padding-inline:38px}',
  '.fc.k-decision .fc-shape{position:absolute;inset:0;width:100%;height:100%}',
  '.fc.k-decision .fc-shape polygon{fill:var(--tn-bg);stroke:var(--tn);stroke-width:1.5px}',
  '.fc>:not(.fc-shape){position:relative}',
  '.fc-head{display:flex;align-items:center;gap:6px;min-width:0;font-size:11px;line-height:16px;color:var(--muted)}',
  '.fc-kind{flex:none;font-weight:600}',
  '.fc-tag{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0 6px;border:1px solid var(--line-strong);border-radius:8px}',
  '.fc-title{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;overflow:hidden;font-size:14px;font-weight:600;line-height:1.3;overflow-wrap:anywhere}',
  '.fc-sum{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;overflow:hidden;font-size:12px;line-height:1.35;color:var(--muted);overflow-wrap:anywhere}',
  // 読み上げ用の、線の一覧（見えない）
  '.rk-links{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;list-style:none}',
  // 印刷：ライトの配色・色を落とさない・図は、切らずに全体を出す
  `@media print{:root{color-scheme:light;${vars(LIGHT)}}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}.rk-flow{padding:0}.rk-scroll{overflow:visible;border:0;padding:8px}}`,
].join('');

/** 書き出した文書の `class` に使ってよい語（検査の許可の表）。ここにない語は、許さない */
export const FLOW_CLASSES: Readonly<Record<string, true>> = {
  'rk-flow': true,
  'rk-head': true,
  'rk-meta': true,
  'rk-scroll': true,
  'rk-stage': true,
  'rk-edges': true,
  'rk-links': true,
  fe: true,
  'fe-line': true,
  'fe-arrow': true,
  'fe-label': true,
  'fe-lt': true,
  'fe-ct': true,
  fc: true,
  'fc-shape': true,
  'fc-head': true,
  'fc-kind': true,
  'fc-tag': true,
  'fc-title': true,
  'fc-sum': true,
  'k-start': true,
  'k-step': true,
  'k-decision': true,
  'k-end': true,
  't-neutral': true,
  't-info': true,
  't-good': true,
  't-warn': true,
  't-bad': true,
};

/** 見出しの下の、1 行の説明 */
export const metaLine = (flow: Flow, version: number): string =>
  `v${version}・カード ${flow.cards.length} 枚・線 ${flow.edges.length} 本・向き：${DIRECTION_LABEL[flow.direction]}`;

/** 読み上げ用の、線の 1 行：`始点 → 終点（label）`。端点のカードがなければ、`id` */
export const linkLine = (e: FlowEdge, titleOf: ReadonlyMap<string, string>): string =>
  `${titleOf.get(e.from) ?? e.from} → ${titleOf.get(e.to) ?? e.to}${e.label ? `（${e.label}）` : ''}`;
