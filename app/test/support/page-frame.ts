// 完全な HTML のページ（`shared/htmlpage-bridge.ts`）の試験の道具：擬似の枠（画面の側の試験用）と、正しい形のメッセージの作り手。
// 本物の `window.postMessage`・`iframe` は使わない：**メッセージの受け口を、テストが、関数として直接呼ぶ**（枠 → 画面）。画面 → 枠のメッセージは、記録するだけ。
// DOM に触れない（node でも jsdom でも使える）。橋のスクリプト（枠の側。`server/appframe-page-bridge.ts`）を、疑似の窓で動かす道具は、その試験が持つ。
import { type PageDoc, parsePageDoc, parseSlides } from '../../src/shared/htmlpage-bridge';
import type { SlideItem, SlidesInfo } from '../../src/shared/slides';

/** 画面 → 枠へ送ったメッセージ（`contentWindow.postMessage` の記録） */
export interface SentMessage {
  data: Record<string, unknown>;
  targetOrigin: string;
}

/** 受け口に渡す、`message` イベントの、使う部分だけ（`e.data`・`e.source`・`e.origin`。枠のオリジンは `"null"`） */
export interface FakeMessageEvent {
  data: unknown;
  source: unknown;
  origin: string;
}

export interface FakeWindow {
  postMessage(data: Record<string, unknown>, targetOrigin: string): void;
}

export interface FakePageFrame {
  /** `iframe.contentWindow` の代わり：`e.source` の照合に使う。`postMessage` は、`sent` に記録するだけ */
  readonly contentWindow: FakeWindow;
  /** 画面が枠へ送ったメッセージ（古い順） */
  readonly sent: SentMessage[];
  /** `type` が合うものだけ */
  sentOf(type: string): Record<string, unknown>[];
  /** 枠 → 画面：`data` を、枠から来たメッセージとして、受け口に渡す（`source` は、この枠の `contentWindow`） */
  fromFrame(data: unknown): void;
  /** 枠でない窓（別の枠・ほかのタブ・親自身）から来たメッセージ：受け口が、捨てることの試験用 */
  fromElsewhere(data: unknown): void;
  /** `source` が null（detached な枠）のメッセージ */
  fromNowhere(data: unknown): void;
  /** `sent` を空にする */
  clear(): void;
}

/**
 * 擬似の枠を作る。`deliver`：画面の側の受け口（`message` イベントを受ける関数。本物なら `window.addEventListener('message', …)` に付くもの）を、テストが渡す。
 * 例：`const frame = makeFakePageFrame((e) => onMessage(e)); frame.fromFrame({ __rikai: 1, type: 'page-doc', … });`
 */
export function makeFakePageFrame(deliver: (e: FakeMessageEvent) => void): FakePageFrame {
  const sent: SentMessage[] = [];
  const contentWindow: FakeWindow = {
    postMessage(data, targetOrigin) {
      sent.push({ data, targetOrigin });
    },
  };
  const elsewhere = { postMessage() {} };
  return {
    contentWindow,
    sent,
    sentOf: (type) => sent.map((m) => m.data).filter((d) => d.type === type),
    fromFrame: (data) => deliver({ data, source: contentWindow, origin: 'null' }),
    fromElsewhere: (data) => deliver({ data, source: elsewhere, origin: 'null' }),
    fromNowhere: (data) => deliver({ data, source: null, origin: 'null' }),
    clear: () => void sent.splice(0),
  };
}

// ---- 正しい形のメッセージ ----

/** 枠の橋が送る形のメッセージ：`{ __rikai: 1, type, …fields }` */
export const wire = (type: string, fields: Record<string, unknown> = {}): Record<string, unknown> => ({
  __rikai: 1,
  type,
  ...fields,
});

/** 橋が計算する目印の代わり（djb2 の 36 進数。`web/lib/dom.ts` の `hash` と同じ形：[0-9a-z]） */
export const blockHash = (s: string): string => {
  let x = 5381;
  for (let i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0;
  return (x >>> 0).toString(36);
};

export interface BlockSpec {
  text: string;
  tag?: string;
  label?: string;
  hash?: string;
  /** 見出しにもする（目次用）：1〜3 */
  heading?: 1 | 2 | 3;
  /** スライド表示（deck）の枠のブロック：スライド番号（0 始まり。外は −1）。**1 つでも指定すると、すべてのブロックに `slide` キーが付く**（指定のないものは −1：deck の形） */
  slide?: number;
}

/**
 * 正しい `page-doc` メッセージ（生のオフセット）：ブロックの文字を、ブロックの境の仮想の `\n`（文字を持たない区切り。設計 §2.7）でつないで、1 本の `text` にする。
 * ブロックの `id` は `f0`・`f1`…（文書の順）。`over`：キーを上書き・足す（敵意のある入力を作るとき。値を `undefined` にすると、そのキーを外す）
 */
export function pageDocMessage(
  blocks: ReadonlyArray<string | BlockSpec>,
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  let text = '';
  const deck = blocks.some((spec) => typeof spec !== 'string' && spec.slide !== undefined);
  const outBlocks: Array<Record<string, unknown>> = [];
  const headings: Array<Record<string, unknown>> = [];
  blocks.forEach((spec, i) => {
    const b: BlockSpec = typeof spec === 'string' ? { text: spec } : spec;
    if (i > 0) text += '\n';
    const s = text.length;
    text += b.text;
    outBlocks.push({
      id: `f${i}`,
      hash: b.hash ?? blockHash(b.text),
      tag: b.tag ?? (b.heading ? `h${b.heading}` : 'p'),
      label: b.label ?? b.text.slice(0, 40),
      s,
      e: text.length,
      ...(deck ? { slide: b.slide ?? -1 } : {}),
    });
    if (b.heading) headings.push({ level: b.heading, text: b.text, s });
  });
  const msg: Record<string, unknown> = wire('page-doc', {
    rev: 1,
    text,
    truncated: false,
    blocks: outBlocks,
    headings,
    caps: { highlight: true },
    ...over,
  });
  for (const k of Object.keys(msg)) if (msg[k] === undefined) delete msg[k];
  return msg;
}

/** `pageDocMessage` を検査して通した、親が持つ文書（`PageDoc`）。通らなければ、試験の誤り（例外）。`deck: true`：スライド表示の枠の文書（ブロックに `slide` を持つ。`BlockSpec.slide` を指定する） */
export function pageDoc(
  blocks: ReadonlyArray<string | BlockSpec>,
  over: Record<string, unknown> = {},
  opts?: { deck?: boolean },
): PageDoc {
  const doc = parsePageDoc(pageDocMessage(blocks, over), opts);
  if (!doc) throw new Error('pageDoc: 正しい形のはずの page-doc が、検査に通らなかった');
  return doc;
}

// ---- スライド（F73：`?deck=1` の枠） ----

/** スライド 1 枚の指定：`blocks` が、そのスライドのブロック（文字・`BlockSpec`。`slide` は自動で付く）。省略した項目は、既定（`id`＝`s<n>`・`title`＝`スライド <n+1>`・`steps`＝0・`note`＝''・`hash`＝ブロックの文字から） */
export interface SlideSpec {
  blocks: ReadonlyArray<string | BlockSpec>;
  id?: string;
  title?: string;
  steps?: number;
  note?: string;
  hash?: string;
}

/** 正しい `slides` メッセージ（`items`：`SlideItem` の形）。`over`：上書き・足す（`undefined` で外す） */
export function slidesMessage(
  rev: number,
  items: ReadonlyArray<SlideItem>,
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  const msg: Record<string, unknown> = wire('slides', { rev, items: items.map((it) => ({ ...it })), ...over });
  for (const k of Object.keys(msg)) if (msg[k] === undefined) delete msg[k];
  return msg;
}

/** 正しい `slide-state` メッセージ。`over`：上書き・足す（`undefined` で外す） */
export function slideStateMessage(
  rev: number,
  cur: number,
  step: number,
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  const msg: Record<string, unknown> = wire('slide-state', { rev, cur, step, ...over });
  for (const k of Object.keys(msg)) if (msg[k] === undefined) delete msg[k];
  return msg;
}

/** 1×1 の透明な PNG（`slide-thumb` の、正しい `png`） */
export const PNG_1PX =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/** 正しい `slide-thumb` メッセージ。`over`：上書き・足す（`undefined` で外す） */
export function slideThumbMessage(
  id: string,
  slide: number,
  png: string | null = PNG_1PX,
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  const msg: Record<string, unknown> = wire('slide-thumb', { id, slide, png, ...over });
  for (const k of Object.keys(msg)) if (msg[k] === undefined) delete msg[k];
  return msg;
}

/** 正しい `nav` メッセージ（スワイプ） */
export const navMessage = (
  dir: 'next' | 'prev' = 'next',
  over: Record<string, unknown> = {},
): Record<string, unknown> => wire('nav', { dir, ...over });

/** 正しい `key` メッセージ（枠の中で押された ← →） */
export const keyMessage = (
  key: 'next' | 'prev' = 'next',
  over: Record<string, unknown> = {},
): Record<string, unknown> => wire('key', { key, ...over });

/**
 * スライドのあるページの、枠が送るメッセージ一式：`page-doc`（各ブロックに `slide`）・`slides`。`outside`：スライドの外のブロック（先頭に置く。`slide` は −1）。
 * `doc`・`slides` は、検査を通した、親が持つ値。`docOver`・`slidesOver`：メッセージの上書き（敵意のある入力を作る）
 */
export function deckFixture(
  specs: ReadonlyArray<SlideSpec>,
  opts: {
    rev?: number;
    outside?: ReadonlyArray<string | BlockSpec>;
    docOver?: Record<string, unknown>;
    slidesOver?: Record<string, unknown>;
  } = {},
): {
  docMessage: Record<string, unknown>;
  slidesMsg: Record<string, unknown>;
  doc: PageDoc;
  slides: SlidesInfo;
} {
  const rev = opts.rev ?? 1;
  const blocks: BlockSpec[] = (opts.outside ?? []).map((b) => ({
    ...(typeof b === 'string' ? { text: b } : b),
    slide: -1,
  }));
  const items: SlideItem[] = specs.map((spec, i) => {
    const own = spec.blocks.map((b): BlockSpec => ({ ...(typeof b === 'string' ? { text: b } : b), slide: i }));
    blocks.push(...own);
    return {
      id: spec.id ?? `s${i}`,
      title: spec.title ?? `スライド ${i + 1}`,
      steps: spec.steps ?? 0,
      note: spec.note ?? '',
      hash: spec.hash ?? blockHash(own.map((b) => b.text).join('\n')),
    };
  });
  const docMessage = pageDocMessage(blocks, { rev, ...opts.docOver });
  const doc = pageDoc(blocks, { rev }, { deck: true });
  const slidesMsg = slidesMessage(rev, items, opts.slidesOver);
  const slides = parseSlides(slidesMsg, doc);
  if (!slides) throw new Error('deckFixture: 正しい形のはずの slides が、検査に通らなかった');
  return { docMessage, slidesMsg, doc, slides };
}

/** 正しい `selection`（生のオフセット）：`doc` の `raw` の [s, e)。引用・前後の文脈（32 字）は、`raw` から切る。`over`：上書き（`undefined` で外す） */
export function selectionMessage(
  doc: PageDoc,
  s: number,
  e: number,
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  const block = doc.blocks.find((b) => doc.map.toRaw(b.s) <= s && s < doc.map.toRaw(b.e));
  const msg: Record<string, unknown> = wire('selection', {
    rev: doc.rev,
    s,
    e,
    quote: doc.raw.slice(s, e),
    prefix: doc.raw.slice(Math.max(0, s - 32), s),
    suffix: doc.raw.slice(e, e + 32),
    blockId: block?.id ?? '',
    blockHash: block?.hash ?? '',
    rect: { x: 10, y: 20, w: 100, h: 18 },
    ...over,
  });
  for (const k of Object.keys(msg)) if (msg[k] === undefined) delete msg[k];
  return msg;
}
