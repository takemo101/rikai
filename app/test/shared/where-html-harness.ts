// `where-html` の精度の試験の道具：**本物の橋（`server/appframe-page-bridge.ts`）を jsdom の窓の中で動かし**、利用者が付けるのと同じ形のコメントの位置（選択の `quote`・`prefix`・`suffix`・要素の `sel`）を作る。
// 正解は、jsdom が持つ、パーサの**ソースの位置**（`includeNodeLocations`）：その位置の、行。擬似（jsdom にないものを補う）：文字の矩形・タイマー・親の窓（`appframe-page-bridge.test.ts` と同じ流儀）。
import { JSDOM } from 'jsdom';
import { PAGE_BRIDGE_SOURCE } from '../../src/server/appframe-page-bridge';
import { TEXT_MAX } from '../../src/shared/htmlapp-bridge';
import { dispatchTrusted } from '../support/trusted-event';

export interface Case {
  kind: 'text' | 'element';
  /** 何を選んだか（失敗の表示用） */
  desc: string;
  quote?: string;
  prefix?: string;
  suffix?: string;
  sel?: string;
  /** 枠が申告する、選んだ要素の文字（`frameMeta.pick.text` の代わり） */
  pick?: string;
  /** 正しい行：始まりの行が入りうる範囲・終わりの行が入りうる範囲（ソースの位置から求めた、ブラウザの木の要素・テキストノードの行） */
  start: [number, number];
  end: [number, number];
}

type Win = Window & typeof globalThis & { eval(s: string): unknown };

const SKIP_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'head',
  'textarea',
  'select',
  'iframe',
  'object',
  'embed',
  'audio',
  'canvas',
  'video',
]);

/** 橋の text model が数えるテキストノードか（`body` の中で、数えない要素の中ではない） */
function counted(n: Node): boolean {
  for (let e = n.parentElement; e; e = e.parentElement) {
    const t = e.localName;
    if (SKIP_TAGS.has(t)) return false;
    if (e.closest('svg') && (t === 'title' || t === 'desc' || t === 'metadata')) return false;
  }
  return true;
}

export async function casesOf(html: string): Promise<Case[]> {
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, includeNodeLocations: true });
  const win = dom.window as unknown as Win;
  if (win.document.readyState !== 'complete') await new Promise<void>((r) => win.addEventListener('load', () => r()));
  const posts: Record<string, unknown>[] = [];
  (win as unknown as Record<string, unknown>).__sink = (d: Record<string, unknown>) => void posts.push(d);
  const parent = win.eval('({postMessage:function(d,t){window.__sink(d,t);}})') as Window;
  Object.defineProperty(win, 'parent', { value: parent, configurable: true });
  // 擬似のレイアウト（矩形は、数えるだけ）
  const proto = win.Range.prototype as unknown as Record<string, unknown>;
  proto.getClientRects = () => [{ left: 0, top: 0, width: 10, height: 16 }];
  proto.getBoundingClientRect = () => ({ left: 0, top: 0, width: 10, height: 16 });
  const boxes = new Map<Element, { x: number; y: number }>();
  (win.Element.prototype as unknown as Record<string, unknown>).getBoundingClientRect = function (this: Element) {
    const b = boxes.get(this);
    return b ? { left: b.x, top: b.y, width: 100, height: 18 } : { left: 0, top: 0, width: 0, height: 0 };
  };
  (win.Document.prototype as unknown as Record<string, unknown>).elementsFromPoint = function (
    this: Document,
    x: number,
    y: number,
  ) {
    const hit = [...boxes].filter(([, b]) => x >= b.x && x <= b.x + 100 && y >= b.y && y <= b.y + 18).map(([el]) => el);
    return [...hit.reverse(), this.body, this.documentElement];
  };
  let now = 1_000_000;
  const timers: { at: number; fn: () => void }[] = [];
  (win as unknown as Record<string, unknown>).setTimeout = (fn: () => void, ms: number) => {
    timers.push({ at: now + Math.max(0, ms || 0), fn });
    return timers.length;
  };
  (win as unknown as Record<string, unknown>).Date = { now: () => now };
  win.eval(PAGE_BRIDGE_SOURCE);
  const advance = (ms: number): void => {
    const end = now + ms;
    for (;;) {
      let next = -1;
      for (let i = 0; i < timers.length; i++)
        if ((timers[i]?.at ?? 0) <= end && (next < 0 || (timers[i]?.at ?? 0) < (timers[next]?.at ?? 0))) next = i;
      if (next < 0) break;
      const [t] = timers.splice(next, 1) as [{ at: number; fn: () => void }];
      now = Math.max(now, t.at);
      t.fn();
    }
    now = end;
  };
  await new Promise((r) => setTimeout(r, 0));
  advance(10);
  const getSel = win.getSelection.bind(win);
  const fire = (): void => void win.document.dispatchEvent(new win.Event('selectionchange'));
  const select = (a: Node, ao: number, b: Node, bo: number): Record<string, unknown> | null => {
    getSel()?.removeAllRanges();
    fire();
    advance(200);
    const before = posts.length;
    getSel()?.setBaseAndExtent(a, ao, b, bo);
    fire();
    dispatchTrusted(win, 'pointerup'); // 利用者が、選び終えた（橋は、信頼できる操作のあとの選択だけを送る）
    advance(200);
    const m = posts.slice(before).findLast((p) => p.type === 'selection');
    return m && !m.none ? m : null;
  };
  const toBridge = (data: unknown): void => {
    const ev = new win.MessageEvent('message', { data });
    Object.defineProperty(ev, 'source', { value: parent });
    win.dispatchEvent(ev);
  };

  const out: Case[] = [];
  const loc = (n: Node) => dom.nodeLocation(n) as { startLine: number; endLine: number } | null | undefined;

  // ---- 文字列：テキストノードごとに、全体・一部・ノードをまたぐ範囲 ----
  const walker = win.document.createTreeWalker(win.document.body, 4);
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode())
    if (counted(n) && /\S{2}/.test((n as Text).data) && loc(n)) nodes.push(n as Text);
  const span = (t: Text): [number, number] => {
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(t.data) as RegExpExecArray;
    return [(m[1] as string).length, t.data.length - (m[3] as string).length];
  };
  const add = (a: Text, ao: number, b: Text, bo: number, desc: string): void => {
    const m = select(a, ao, b, bo);
    const la = loc(a);
    const lb = loc(b);
    if (!m || !la || !lb) return;
    out.push({
      kind: 'text',
      desc,
      quote: String(m.quote),
      prefix: String(m.prefix),
      suffix: String(m.suffix),
      start: [la.startLine, la.endLine],
      end: [lb.startLine, lb.endLine],
    });
  };
  nodes.forEach((t, i) => {
    const [s, e] = span(t);
    add(t, s, t, e, `全体 #${i}`);
    if (e - s >= 8) add(t, s + Math.floor((e - s) / 4), t, s + Math.floor(((e - s) * 3) / 4), `一部 #${i}`);
    for (let k = 1; k <= 3; k++) {
      const u = nodes[i + k];
      if (!u) break;
      const [us, ue] = span(u);
      add(t, s + Math.floor((e - s) / 2), u, us + Math.ceil((ue - us) / 2), `またぐ #${i}→#${i + k}`);
    }
  });

  // ---- 要素：ブロックの selector（橋の probe が返す `sel`）----
  let row = 0;
  for (const el of win.document.body.querySelectorAll('*')) boxes.set(el, { x: 0, y: row++ * 20 });
  const seen = new Set<string>();
  let pid = 0;
  for (const [el, b] of [...boxes]) {
    const before = posts.length;
    toBridge({ __rikai: 1, type: 'probe', id: `p${++pid}`, x: b.x + 5, y: b.y + 5, w: 5, h: 5 });
    const probed = posts.slice(before).find((p) => p.type === 'probed');
    const base = probed?.base as { sel: string } | null | undefined;
    if (!base?.sel || seen.has(base.sel)) continue;
    seen.add(base.sel);
    let found: NodeListOf<Element>;
    try {
      found = win.document.querySelectorAll(base.sel);
    } catch {
      continue;
    }
    const target = found[0];
    if (found.length !== 1 || !target) continue; // 橋が、1 つに決まる selector を作れなかった（4 段まで）
    const l = dom.nodeLocation(target) as {
      startLine: number;
      endLine: number;
      startTag?: { startLine: number };
    } | null;
    if (!l?.startTag) continue; // 暗黙の要素（ソースにない）
    out.push({
      kind: 'element',
      desc: `${target.localName} ${base.sel} (${el.localName})`,
      sel: base.sel,
      pick: (target.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX),
      start: [l.startTag.startLine, l.startTag.startLine],
      end: [l.startLine, l.endLine + 1],
    });
  }
  win.close();
  return out;
}
