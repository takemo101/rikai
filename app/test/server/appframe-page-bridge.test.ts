// 完全な HTML のページの枠の中の橋（`server/appframe-page-bridge.ts`）：**本物の橋のスクリプトを、jsdom の窓の中で動かす**（`eval`）。
// 擬似（jsdom にないものを、試験が補う）：① レイアウト：文字の矩形は、テキストノードごとに「x = 文字の位置 × 10・y = 文書の順の番号 × 20・幅 = 文字数 × 10・高さ 16」・要素の矩形は `data-box="x,y,w,h"`
// （`getClientRects`・`getBoundingClientRect`・`elementsFromPoint`・`caretRangeFromPoint`）② `CSS.highlights`・`Highlight`（Map と、範囲を持つだけの Set）③ タイマー・`Date.now`（試験が進める）
// ④ 親の窓（`postMessage` を記録するだけ）。実際のレイアウト・Highlight の描画・実際のドラッグ選択・巨大な HTML・アニメーションの洪水は、実際の Chrome（`e2e/page-bridge.spec.ts`）で確かめる。

import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, test } from 'vitest';
import { PAGE_BRIDGE_SOURCE } from '../../src/server/appframe-page-bridge';
import { COORD_MAX } from '../../src/shared/htmlapp-bridge';
import {
  PAGE_BLOCKS_MAX,
  PAGE_TEXT_MAX,
  type PageDoc,
  parseHit,
  parseLocated,
  parsePageDoc,
  parsePagePick,
  parsePageSel,
  parseProbed,
} from '../../src/shared/htmlpage-bridge';
import { dispatchTrusted } from '../support/trusted-event';

interface Sent {
  data: Record<string, unknown>;
  target: unknown;
}
type Win = Window &
  typeof globalThis & {
    eval(s: string): unknown;
    __rikaiBlockOf?: (el: Element) => unknown;
  };

/** Highlight の擬似（`installHighlight`）：範囲を持つだけ */
interface FakeHighlight {
  ranges: Set<Range>;
  priority: number;
}
const hls = (w: Win): Map<string, FakeHighlight> =>
  (w as unknown as { CSS: { highlights: Map<string, FakeHighlight> } }).CSS.highlights;

interface Opts {
  head?: string;
  /** 橋より前に、窓の中で動かす */
  pre?: string;
  /** 橋を入れない（資料の JS が先に動く場合の試験用ではなく、橋の入れ方を試験が決めたいとき） */
  noBridge?: boolean;
  /** Highlight API を、窓に足さない（非対応のブラウザ） */
  noHighlight?: boolean;
}

const frames: JSDOM[] = [];
afterEach(() => {
  for (const d of frames.splice(0)) d.window.close();
});

/** 擬似のレイアウト：文字の矩形・要素の矩形。テキストノードの番号は、body の文書の順 */
function installLayout(win: Win): void {
  const gcs = win.getComputedStyle.bind(win); // 資料の JS が、あとから置き換えても、試験の道具は動く
  const textNodes = (): Text[] => {
    const out: Text[] = [];
    const w = win.document.createTreeWalker(win.document.body, 4 /* SHOW_TEXT */);
    for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n as Text);
    return out;
  };
  const rects = (r: Range): { left: number; top: number; width: number; height: number }[] => {
    const out: { left: number; top: number; width: number; height: number }[] = [];
    const all = textNodes();
    all.forEach((n, i) => {
      if (!r.intersectsNode(n)) return;
      const a = n === r.startContainer ? r.startOffset : 0;
      const b = n === r.endContainer ? r.endOffset : n.data.length;
      if (b <= a) return;
      // display: none の中の文字は、箱を持たない
      const el = n.parentElement;
      if (el && gcs(el).display === 'none') return;
      out.push({ left: a * 10, top: i * 20, width: (b - a) * 10, height: 16 });
    });
    return out;
  };
  const proto = win.Range.prototype as unknown as Record<string, unknown>;
  proto.getClientRects = function (this: Range) {
    return rects(this);
  };
  proto.getBoundingClientRect = function (this: Range) {
    const rs = rects(this);
    if (!rs.length) return { left: 0, top: 0, width: 0, height: 0 };
    const l = Math.min(...rs.map((r) => r.left));
    const t = Math.min(...rs.map((r) => r.top));
    const rr = Math.max(...rs.map((r) => r.left + r.width));
    const b = Math.max(...rs.map((r) => r.top + r.height));
    return { left: l, top: t, width: rr - l, height: b - t };
  };
  const box = (el: Element): { left: number; top: number; width: number; height: number } => {
    const v = el.getAttribute('data-box');
    if (!v) return { left: 0, top: 0, width: 0, height: 0 };
    const [x = 0, y = 0, w = 0, h = 0] = v.split(',').map(Number);
    return { left: x, top: y, width: w, height: h };
  };
  (win.Element.prototype as unknown as Record<string, unknown>).getBoundingClientRect = function (this: Element) {
    return box(this);
  };
  const docProto = win.Document.prototype as unknown as Record<string, unknown>;
  docProto.elementsFromPoint = function (this: Document, x: number, y: number) {
    const hit = [...this.body.querySelectorAll('[data-box]')].filter((el) => {
      const b = box(el);
      return x >= b.left && x <= b.left + b.width && y >= b.top && y <= b.top + b.height;
    });
    return [...hit.reverse(), this.body, this.documentElement];
  };
  docProto.caretRangeFromPoint = function (this: Document, x: number, y: number) {
    const all = textNodes();
    const n = all[Math.max(0, Math.min(all.length - 1, Math.floor(y / 20)))];
    if (!n) return null;
    const r = this.createRange();
    r.setStart(n, Math.max(0, Math.min(n.data.length, Math.round(x / 10))));
    r.collapse(true);
    return r;
  };
}

/** Highlight API の擬似（窓の中で作る：窓の Map・Set を使う） */
function installHighlight(win: Win): void {
  win.eval(
    'window.CSS={highlights:new Map(),escape:function(s){return String(s);}};' +
      'window.Highlight=class Highlight{constructor(){this.ranges=new Set();this.priority=0;}add(r){this.ranges.add(r);return this;}};',
  );
}

async function mkFrame(body: string, opts: Opts = {}) {
  const dom = new JSDOM(`<!doctype html><html><head>${opts.head ?? ''}</head><body>${body}</body></html>`, {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  frames.push(dom);
  const win = dom.window as unknown as Win;
  await new Promise<void>((r) => win.addEventListener('load', () => r()));
  const posts: Sent[] = [];
  // 親の窓（擬似）：postMessage は、窓の中の関数（資料の JS が `Function.prototype.apply` などを壊すと、本物と同じく、影響を受ける）。記録は、試験側の関数へ、そのまま渡す
  (win as unknown as Record<string, unknown>).__sink = (data: Record<string, unknown>, target: unknown) =>
    void posts.push({ data, target });
  const parent = win.eval('({postMessage:function(d,t){window.__sink(d,t);}})') as Window;
  Object.defineProperty(win, 'parent', { value: parent, configurable: true });
  installLayout(win);
  if (!opts.noHighlight) installHighlight(win);
  // タイマー・時計（試験が進める）
  let now = 1_000_000;
  const timers: { at: number; fn: () => void }[] = [];
  (win as unknown as Record<string, unknown>).setTimeout = (fn: () => void, ms: number) => {
    timers.push({ at: now + Math.max(0, ms || 0), fn });
    return timers.length;
  };
  (win as unknown as Record<string, unknown>).Date = { now: () => now };
  if (opts.pre) win.eval(opts.pre);
  if (!opts.noBridge) win.eval(PAGE_BRIDGE_SOURCE);
  const advance = (ms: number): void => {
    const end = now + ms;
    for (;;) {
      let next = -1;
      for (let i = 0; i < timers.length; i++)
        if (
          (timers[i] as { at: number }).at <= end &&
          (next < 0 || (timers[i] as { at: number }).at < (timers[next] as { at: number }).at)
        )
          next = i;
      if (next < 0) break;
      const [t] = timers.splice(next, 1) as [{ at: number; fn: () => void }];
      now = Math.max(now, t.at);
      t.fn();
    }
    now = end;
  };
  /** MutationObserver（microtask）を流してから、時計を進める */
  const settle = async (ms = 400): Promise<void> => {
    await new Promise((r) => setTimeout(r, 0));
    advance(ms);
  };
  const of = (type: string): Record<string, unknown>[] => posts.filter((p) => p.data.type === type).map((p) => p.data);
  const last = (type: string): Record<string, unknown> | undefined => of(type).at(-1);
  const doc = (): PageDoc => {
    const d = parsePageDoc(last('page-doc'));
    if (!d) throw new Error('page-doc が、検査を通らない');
    return d;
  };
  const toBridge = (data: unknown, source: unknown = parent): void => {
    const ev = new win.MessageEvent('message', { data });
    Object.defineProperty(ev, 'source', { value: source });
    win.dispatchEvent(ev);
  };
  const $ = (s: string): Element => {
    const el = win.document.querySelector(s);
    if (!el) throw new Error(`要素がない: ${s}`);
    return el;
  };
  const textOf = (s: string, i = 0): Text => {
    const el = $(s);
    const n = [...el.childNodes].filter((c) => c.nodeType === 3)[i] as Text | undefined;
    if (!n) throw new Error(`テキストがない: ${s}`);
    return n;
  };
  const getSel = win.getSelection.bind(win); // 資料の JS が、あとから置き換えても、試験の道具は動く
  /** 利用者が、文を選ぶ（ドラッグ・キー）：選択が変わり、その選択のまま、信頼できる pointerup が届く。`by: 'script'`：資料の JS が作った選択（利用者の操作なし） */
  const select = (a: Node, ao: number, b: Node, bo: number, by: 'user' | 'script' = 'user'): void => {
    getSel()?.setBaseAndExtent(a, ao, b, bo);
    win.document.dispatchEvent(new win.Event('selectionchange'));
    if (by === 'user') dispatchTrusted(win, 'pointerup');
  };
  return { win, posts, parent, advance, settle, of, last, doc, toBridge, $, textOf, select, now: () => now };
}

type Frame = Awaited<ReturnType<typeof mkFrame>>;

/** 利用者の押す操作：信頼できる pointerdown → 同じ位置（`up` があれば、そこ）の click */
function press(f: Frame, x: number, y: number, init: MouseEventInit = {}, up?: { x: number; y: number }): void {
  dispatchTrusted(f.win, 'pointerdown', { clientX: x, clientY: y, button: 0, ...init });
  dispatchTrusted(f.win, 'click', { clientX: up?.x ?? x, clientY: up?.y ?? y, button: 0, ...init });
}

/** 文書を作って、最初の page-doc まで進める */
async function opened(body: string, opts: Opts = {}): Promise<Frame> {
  const f = await mkFrame(body, opts);
  f.advance(10);
  return f;
}

const EXPLAIN = `<h1>見出し</h1>
  <p>本文   です。
     二行目 <b>太字</b> 後ろ</p>
  <ul><li>一</li><li>二</li></ul>
  <div>box <span>in</span></div>`;

describe('text model（文字の索引）', () => {
  test('ブロックごとに、仮想の改行で区切る。空白は畳む（字下げ・連続した空白・改行）。ブロックの範囲は、ちょうどその文字', async () => {
    const f = await opened(EXPLAIN);
    const doc = f.doc();
    expect(doc.text).toBe('見出し\n本文 です。 二行目 太字 後ろ\n一\n二\nbox in\n');
    expect(doc.blocks.map((b) => [b.id, b.tag, b.text, b.label])).toEqual([
      ['f0', 'h1', '見出し', '見出し'],
      ['f1', 'p', '本文 です。 二行目 太字 後ろ', '本文 です。 二行目 太字 後ろ'],
      ['f2', 'li', '一', '一'],
      ['f3', 'li', '二', '二'],
      ['f4', 'div', 'box in', 'box in'],
    ]);
    expect(doc.headings).toEqual([{ level: 1, text: '見出し', s: 0 }]);
    expect(doc.truncated).toBe(false);
    expect(doc.caps).toEqual({ highlight: true });
    expect(doc.rev).toBe(1);
    // 親へ送る先は '*'（枠は、オリジンのない文書）
    expect(f.posts.every((p) => p.target === '*')).toBe(true);
  });

  test('ブロックの目印（hash）：文字の hash は、空白を畳んだ文字の djb2。同じ文字なら同じ（字下げが違っても）', async () => {
    const a = await opened('<p>こんにちは   世界</p>');
    const b = await opened('<p>\n   こんにちは\n 世界\n</p>');
    expect(a.doc().blocks[0]?.hash).toBe(b.doc().blocks[0]?.hash);
    const c = await opened('<p>こんにちは世界</p>');
    expect(c.doc().blocks[0]?.hash).not.toBe(a.doc().blocks[0]?.hash);
  });

  test('隠れた文字（display:none・hidden・aria-hidden）も含める。script・style・noscript・template・textarea・svg の title は除く', async () => {
    const f = await opened(
      '<p>表</p><p style="display:none">隠れ</p><p hidden>隠れ2</p><p aria-hidden="true">読み上げない</p>' +
        '<script>var x="スクリプトの文字";</script><style>p{color:red}</style><noscript>無スクリプト</noscript>' +
        '<template><p>鋳型</p></template><textarea>入力欄</textarea><select><option>選択肢</option></select>' +
        '<svg><title>図の題</title><desc>説明</desc><text>ラベル</text></svg><p>裏</p>',
    );
    const t = f.doc().text;
    expect(t).toContain('隠れ');
    expect(t).toContain('隠れ2');
    expect(t).toContain('読み上げない');
    expect(t).toContain('ラベル');
    for (const s of ['スクリプトの文字', 'color:red', '無スクリプト', '鋳型', '入力欄', '選択肢', '図の題', '説明'])
      expect(t).not.toContain(s);
    expect(t).toBe('表\n隠れ\n隠れ2\n読み上げない\nラベル\n裏\n');
  });

  test('br：仮想の改行（続けてもそのまま）。ブロックの前後の空白・br の前後の空白は落とす。インラインの間の空白は残す', async () => {
    const f = await opened('<p>一行目<br>二行目 <br> 三行目</p><p><b>太</b> <i>斜</i></p><p>前 <br><br>後</p>');
    expect(f.doc().text).toBe('一行目\n二行目\n三行目\n太 斜\n前\n\n後\n');
  });

  test('pre・white-space:pre は、そのまま（空白・改行を畳まない）。pre-line は、改行だけ残す', async () => {
    const f = await opened(
      '<pre>a  b\n  c</pre><div style="white-space:pre-wrap">x   y</div><div style="white-space:pre-line">p   q\nr</div>',
    );
    expect(f.doc().text).toBe('a  b\n  c\nx   y\np q\nr\n');
  });

  test('直接の文字を持つ箱（div.num・span の display:block）が、ブロックになる。インラインの span は、ならない。①②の中の箱は、別にしない', async () => {
    const f = await opened(
      '<div class="card"><div class="num">100</div><div class="label">売上</div><span>inline</span><span style="display:block">blk</span></div>' +
        '<p>段落 <span style="display:block">p の中</span></p>',
    );
    const doc = f.doc();
    expect(doc.blocks.map((b) => [b.tag, b.text])).toEqual([
      ['div', '100'],
      ['div', '売上'],
      ['span', 'blk'],
      ['p', '段落 p の中'],
    ]);
    expect(doc.text).toBe('100\n売上\ninline\nblk\n段落 p の中\n');
  });

  test('明示（data-rikai-block）・表（table と td）・図（figure と figcaption）・img・svg（最も外側だけ）・canvas・video', async () => {
    const f = await opened(
      '<section data-rikai-block id="s1"><span>節</span></section>' +
        '<table><tr><td>甲</td><th>乙</th></tr></table>' +
        '<figure><img alt="猫" src="data:,"><figcaption>図 1</figcaption></figure>' +
        '<svg viewBox="0 0 10 10"><title>丸</title><svg><text>内側</text></svg></svg><canvas></canvas><video></video>',
    );
    const doc = f.doc();
    expect(doc.blocks.map((b) => b.tag)).toEqual([
      'section',
      'table',
      'td',
      'th',
      'figure',
      'img',
      'figcaption',
      'svg',
      'canvas',
      'video',
    ]);
    expect(doc.blocks.find((b) => b.tag === 'img')?.label).toBe('猫');
    expect(doc.blocks.find((b) => b.tag === 'svg')?.label).toBe('丸');
    // 入れ子のブロックの範囲：外側は、内側を含む
    const table = doc.blocks.find((b) => b.tag === 'table');
    const td = doc.blocks.find((b) => b.tag === 'td');
    expect(table && td && table.s <= td.s && td.e <= table.e).toBe(true);
    // svg の text は、仮想の改行で区切る（ラベルがくっつかない）
    const g = await opened(
      '<svg><text>Q1</text><text>Q2</text><text><tspan x="0">a</tspan><tspan x="0">b</tspan></text></svg>',
    );
    expect(g.doc().text).toBe('Q1\nQ2\na\nb\n');
  });

  test('見出し：h1〜h3 と role=heading（aria-level。なければ 2）。h4 以降・aria-level 4 は入れない。見出しの s は、その文字の始まり', async () => {
    const f = await opened(
      '<h1>一</h1><h2>二</h2><h3>三</h3><h4>四</h4><div role="heading" aria-level="3">役割</div><div role="heading">既定</div><div role="heading" aria-level="4">深い</div>',
    );
    const doc = f.doc();
    expect(doc.headings.map((h) => [h.level, h.text])).toEqual([
      [1, '一'],
      [2, '二'],
      [3, '三'],
      [3, '役割'],
      [2, '既定'],
    ]);
    for (const h of doc.headings) expect(doc.text.slice(h.s, h.s + h.text.length)).toBe(h.text);
  });

  test('見えない文字（ゼロ幅・タグ文字）は、枠は生のまま送る（親が reveal で見える形にする）。NUL・サロゲートの対も、壊さない', async () => {
    const f = await opened('<p>a\u200Bb\u{E0041}c😀</p>');
    const msg = f.last('page-doc') as { text: string };
    expect(msg.text).toBe('a\u200Bb\u{E0041}c😀\n');
    const doc = f.doc();
    expect(doc.text).toBe('a\\u200Bb\\u{E0041}c😀\n'); // 親の検査が、見える形にする
  });

  test('上限：文字（512K）・ブロック（4000）。超えたら、そこで切って truncated', async () => {
    const big = 'あ'.repeat(PAGE_TEXT_MAX / 2);
    const f = await opened(`<p>${big}</p><p>${big}</p><p>${big}</p>`);
    const msg = f.last('page-doc') as { text: string; truncated: boolean; blocks: { e: number }[] };
    expect(msg.truncated).toBe(true);
    expect(msg.text.length).toBeLessThanOrEqual(PAGE_TEXT_MAX);
    expect(msg.text.length).toBeGreaterThan(PAGE_TEXT_MAX - 10);
    expect(msg.blocks.every((b) => b.e <= msg.text.length)).toBe(true);
    expect(parsePageDoc(msg)).not.toBeNull();
    const many = await opened('<p>x</p>'.repeat(PAGE_BLOCKS_MAX + 500));
    const m2 = many.last('page-doc') as { blocks: unknown[]; truncated: boolean };
    expect(m2.blocks.length).toBe(PAGE_BLOCKS_MAX);
    expect(parsePageDoc(m2)).not.toBeNull();
  });

  test('page-doc は、親の検査（parsePageDoc）を通る：ブロックは昇順・id は f<n>・hash は 36 進数・tag は標準かカスタム', async () => {
    const f = await opened(`${EXPLAIN}<my-card style="display:block">カスタム</my-card><svg><text>x</text></svg>`);
    const doc = f.doc();
    expect(doc.blocks.map((b) => b.tag)).toContain('custom');
    const msg = f.last('page-doc') as { blocks: { hash: string; id: string }[] };
    for (const b of msg.blocks) {
      expect(b.hash).toMatch(/^[0-9a-z]{1,16}$/);
      expect(b.id).toMatch(/^f[0-9]{1,6}$/);
    }
  });
});

describe('rev・作り直し・間引き', () => {
  test('文字・構造が変わったら rev を 1 増やして送る。同じなら送らない（ノードの付け替えだけ・属性だけ）', async () => {
    const f = await opened('<p id="a">一</p><p>二</p>');
    expect(f.of('page-doc')).toHaveLength(1);
    // 同じ文字に、付け替える
    const p = f.$('#a');
    p.textContent = '一';
    await f.settle();
    expect(f.of('page-doc')).toHaveLength(1);
    p.setAttribute('class', 'x');
    await f.settle();
    expect(f.of('page-doc')).toHaveLength(1);
    // 変わった
    p.textContent = '一一';
    await f.settle();
    expect(f.of('page-doc')).toHaveLength(2);
    expect(f.last('page-doc')?.rev).toBe(2);
    // 構造だけ変わった（同じ文字）：ブロックの境が変わるので、送る
    f.win.document.body.innerHTML = '<p>一一二</p>';
    await f.settle();
    expect(f.last('page-doc')?.rev).toBe(3);
    expect(f.doc().text).toBe('一一二\n');
  });

  test('間引き：DOM を毎フレーム書き換える洪水でも、page-doc は 1 秒に 3 回まで（画面の上限 4 回の下）', async () => {
    const f = await opened('<p id="c">0</p>');
    const before = f.of('page-doc').length;
    const start = f.now();
    for (let i = 1; i <= 200; i++) {
      f.$('#c').textContent = String(i);
      await new Promise((r) => setTimeout(r, 0));
      f.advance(16);
    }
    f.advance(400);
    const elapsed = (f.now() - start) / 1000;
    const sent = f.of('page-doc').length - before;
    expect(sent).toBeGreaterThanOrEqual(3);
    expect(sent / elapsed).toBeLessThanOrEqual(3.1);
    // 最後の状態は、必ず届く
    expect(f.doc().text).toBe('200\n');
  });

  test('結果が同じなら、作り直しても rev は変わらず、強調は付け直される（ノードが替わっても）', async () => {
    const f = await opened('<p id="a">強調する文</p>');
    f.toBridge({ __rikai: 1, type: 'hl', rev: 1, marks: [{ tid: 't1', s: 0, e: 3, st: 'live' }] });
    const first = [...(hls(f.win).get('rk-live')?.ranges ?? [])][0];
    expect(first?.toString()).toBe('強調す');
    f.$('#a').textContent = '強調する文';
    await f.settle();
    expect(f.last('page-doc')?.rev).toBe(1);
    const again = [...(hls(f.win).get('rk-live')?.ranges ?? [])][0];
    expect(again?.toString()).toBe('強調す');
    expect(again).not.toBe(first);
  });
});

describe('selection', () => {
  const sel = (f: Frame) => f.last('selection');

  test('選択を、生のオフセット・引用・前後の文脈・始まりのブロック・矩形で送る。親の検査（parsePageSel）を通る', async () => {
    const f = await opened(EXPLAIN);
    const t = f.textOf('p', 0); // "本文   です。\n     二行目 "
    f.select(t, 0, t, 6); // 「本文   で」
    f.advance(200);
    const m = sel(f);
    const doc = f.doc();
    const parsed = parsePageSel(m, doc);
    expect(parsed).toMatchObject({ quote: '本文 で', blockId: 'f1', rev: 1 });
    expect(m).toMatchObject({ s: 4, e: 8, quote: '本文 で', prefix: '見出し\n' });
    expect(String(m?.suffix).startsWith('す。 二行目 太字 後ろ\n一\n二')).toBe(true);
    expect(m?.suffix).toBe(doc.text.slice(8, 8 + 32));
    // 矩形：擬似のレイアウト（x = 文字の位置×10、y = ノードの番号×20）
    expect(m?.rect).toEqual({ x: 0, y: 40, w: 60, h: 16 }); // 3 番目のテキストノード（見出し・空白・本文）：y = 40
    expect(doc.blocks[1]?.hash).toBe(m?.blockHash);
  });

  test('ブロックをまたぐ選択：引用に仮想の改行が入る。始まりのブロックの id。前後の空白・改行は、引用から削る', async () => {
    const f = await opened(EXPLAIN);
    f.select(f.textOf('h1'), 1, f.textOf('li:nth-child(2)'), 1);
    f.advance(200);
    const m = sel(f);
    expect(m?.quote).toBe('出し\n本文 です。 二行目 太字 後ろ\n一\n二');
    expect(m?.blockId).toBe('f0');
    expect(parsePageSel(m, f.doc())).not.toBeNull();
    // 空白だけ（段落の間）を選んでも、何も選ばない
    f.select(f.textOf('p', 0), 4, f.textOf('p', 0), 5);
    f.advance(200);
    expect(sel(f)).toEqual({ __rikai: 1, type: 'selection', none: true });
  });

  test('空の選択・折りたたまれた選択は { none: true }。選択が消えたら 1 回だけ none（同じ none を続けない）。同じ選択は、続けて送らない', async () => {
    const f = await opened(EXPLAIN);
    f.select(f.textOf('h1'), 0, f.textOf('h1'), 0);
    f.advance(200);
    expect(f.of('selection')).toHaveLength(0); // はじめから、何も選んでいない：送らない
    f.select(f.textOf('h1'), 0, f.textOf('h1'), 3);
    f.advance(200);
    expect(f.of('selection')).toHaveLength(1);
    f.win.document.dispatchEvent(new f.win.Event('selectionchange'));
    f.advance(200);
    expect(f.of('selection')).toHaveLength(1);
    f.win.getSelection()?.removeAllRanges();
    f.win.document.dispatchEvent(new f.win.Event('selectionchange'));
    f.advance(200);
    f.win.document.dispatchEvent(new f.win.Event('selectionchange'));
    f.advance(200);
    expect(f.of('selection').map((m) => m.none)).toEqual([undefined, true]);
  });

  test('間引き：選択の変化が続いても、selection は 1 秒に 7 回まで（画面の上限 8 回の下）。最後の状態は届く', async () => {
    const f = await opened(`<p>${'あ'.repeat(300)}</p>`);
    const t = f.textOf('p');
    const start = f.now();
    for (let i = 1; i <= 120; i++) {
      f.select(t, 0, t, i + 1);
      f.advance(16);
    }
    f.advance(300);
    const elapsed = (f.now() - start) / 1000;
    expect(f.of('selection').length / elapsed).toBeLessThanOrEqual(7.9);
    expect(String(f.last('selection')?.quote).length).toBe(121);
  });

  test('引用が 2000 字を超える選択は、2000 字で切る（親が受け取れる大きさ）。サロゲートペアを割らない', async () => {
    const f = await opened(`<p>${'😀'.repeat(1500)}</p>`);
    const t = f.textOf('p');
    f.select(t, 0, t, 3000);
    f.advance(200);
    const q = sel(f)?.quote as string;
    expect(q.length).toBeLessThanOrEqual(2000);
    expect(q.length % 2).toBe(0);
    expect(parsePageSel(sel(f), f.doc())).not.toBeNull();
  });

  test('文字ノードの外（要素の境）の選択：どちらの端でも、文字の範囲に直る。畳んだ空白の途中も', async () => {
    const f = await opened('<p>前<b>強</b>後</p><p>次</p>');
    // (p, 0) → (p, 3)：子の 0 番目の前から、3 番目の後ろまで
    f.select(f.$('p'), 0, f.$('p'), 3);
    f.advance(200);
    expect(sel(f)?.quote).toBe('前強後');
    f.select(f.$('p'), 1, f.win.document.body, 2);
    f.advance(200);
    expect(sel(f)?.quote).toBe('強後\n次');
    expect(parsePageSel(sel(f), f.doc())).not.toBeNull();
    // 畳んだ空白の途中
    const g = await opened('<p>あ   い</p>');
    g.select(g.textOf('p'), 2, g.textOf('p'), 5);
    g.advance(200);
    expect(sel(g)?.quote).toBe('い');
    g.select(g.textOf('p'), 0, g.textOf('p'), 3);
    g.advance(200);
    expect(sel(g)?.quote).toBe('あ');
  });

  test('作り直しの途中（DOM が変わって、まだ作り直していない）は、古い索引で送らない：作り直してから、新しい rev で送る。選択は、新しい位置で', async () => {
    const f = await opened('<p id="a">あいう</p>');
    f.select(f.textOf('#a'), 0, f.textOf('#a'), 2);
    f.advance(200);
    expect(sel(f)).toMatchObject({ rev: 1, s: 0, e: 2 });
    // 選んだ段落の前に、段落を足す（選択は、そのまま）
    f.win.document.body.insertAdjacentHTML('afterbegin', '<p>前の段落</p>');
    await new Promise((r) => setTimeout(r, 0));
    f.win.document.dispatchEvent(new f.win.Event('selectionchange'));
    f.advance(50); // 作り直しの前（350ms の間引きの中）：古い rev では、送らない
    expect(f.of('selection').every((m) => m.rev === 1)).toBe(true);
    f.advance(1000);
    const last = sel(f);
    expect(last).toMatchObject({ rev: 2, s: 5, e: 7, quote: 'あい' });
    expect(parsePageSel(last, f.doc())).not.toBeNull();
  });

  // ---- 利用者の操作の印（isTrusted の pointerup・keyup）：資料の JS が作った選択は、利用者の選択ではない ----

  test('資料の JS が作った選択（利用者の操作なし）は、送らない。送らないので、none も出さない', async () => {
    const f = await opened(EXPLAIN);
    f.select(f.textOf('h1'), 0, f.textOf('h1'), 3, 'script');
    f.advance(500);
    expect(f.of('selection')).toHaveLength(0);
  });

  test('利用者のクリックのあとに、資料の JS が選択した（コピーのボタンなど）：操作のあとの選択は、送らない', async () => {
    const f = await opened(EXPLAIN);
    dispatchTrusted(f.win, 'pointerup'); // ボタンを押した（選択は、まだない）
    f.select(f.textOf('h1'), 0, f.textOf('h1'), 3, 'script'); // クリックの処理が、選択を作る
    f.advance(500);
    expect(f.of('selection')).toHaveLength(0);
  });

  test('資料の JS が送る偽の pointerup・keyup（isTrusted が偽）では、操作にならない', async () => {
    const f = await opened(EXPLAIN);
    f.select(f.textOf('h1'), 0, f.textOf('h1'), 3, 'script');
    for (const type of ['pointerup', 'keyup', 'mouseup'])
      f.win.dispatchEvent(new f.win.Event(type, { bubbles: true, cancelable: true }));
    f.advance(500);
    expect(f.of('selection')).toHaveLength(0);
  });

  test('キーで選んだ（keydown で選択が変わり、信頼できる keyup）：送る', async () => {
    const f = await opened(EXPLAIN);
    f.select(f.textOf('h1'), 0, f.textOf('h1'), 3, 'script'); // Shift+→ で、選択が変わった（keydown の処理）
    dispatchTrusted(f.win, 'keyup');
    f.advance(500);
    expect(f.of('selection')).toHaveLength(1);
    expect(parsePageSel(f.last('selection'), f.doc())).toMatchObject({ quote: '見出し' });
  });

  test('利用者が選んだあと、資料の JS が選択を変えた：変えた選択は送らず、親には、選びが外れた（none）と知らせる', async () => {
    const f = await opened(EXPLAIN);
    f.select(f.textOf('h1'), 0, f.textOf('h1'), 3);
    f.advance(500);
    expect(f.of('selection')).toHaveLength(1);
    f.select(f.textOf('h1'), 1, f.textOf('h1'), 2, 'script');
    f.advance(500);
    expect(f.of('selection').map((m) => m.none)).toEqual([undefined, true]);
  });

  test('ドラッグの途中（pointerup の前）は、送らない：離したときに、1 回', async () => {
    const f = await opened(EXPLAIN);
    f.select(f.textOf('h1'), 0, f.textOf('h1'), 1, 'script');
    f.select(f.textOf('h1'), 0, f.textOf('h1'), 2, 'script');
    f.advance(500);
    expect(f.of('selection')).toHaveLength(0);
    dispatchTrusted(f.win, 'pointerup');
    f.advance(500);
    expect(f.of('selection')).toHaveLength(1);
    expect(f.last('selection')).toMatchObject({ s: 0, e: 2 });
  });
});

describe('moved（位置が動いた知らせ）', () => {
  const movedCount = (f: Frame): number => f.of('moved').length;

  test('親が強調・位置を求めるまでは、送らない。求めたあと、スクロール・transitionend・animationend で、150ms に 1 回まで・内容のない知らせ', async () => {
    const f = await opened('<p>あいうえお</p>');
    f.win.dispatchEvent(new f.win.Event('scroll'));
    f.advance(500);
    expect(movedCount(f)).toBe(0);
    f.toBridge({ __rikai: 1, type: 'locate', id: 'l1', rev: 1, targets: [] });
    for (const type of ['scroll', 'transitionend', 'animationend', 'scroll'])
      f.win.dispatchEvent(new f.win.Event(type));
    f.advance(10);
    expect(movedCount(f)).toBe(1); // 続けて起きても、1 回にまとまる
    expect(f.last('moved')).toEqual({ __rikai: 1, type: 'moved' });
    f.win.dispatchEvent(new f.win.Event('scroll'));
    f.advance(100);
    expect(movedCount(f)).toBe(1); // 150ms の間隔
    f.advance(100);
    expect(movedCount(f)).toBe(2);
  });

  test('見え方だけが変わる変更（hidden・class・style・open の属性）・文字が変わらない作り直しでも、親へ知らせる（タブの切り替えで、丸が出入りする）。属性の変更は、page-doc を送らない', async () => {
    const f = await opened('<p id="a">表</p><p id="b" hidden>裏</p>');
    f.toBridge({ __rikai: 1, type: 'locate', id: 'l1', rev: 1, targets: [] });
    f.advance(500);
    const docs = f.of('page-doc').length;
    const before = movedCount(f);
    f.$('#b').removeAttribute('hidden');
    await new Promise((r) => setTimeout(r, 0)); // MutationObserver（microtask）
    f.advance(500);
    expect(movedCount(f)).toBeGreaterThan(before);
    expect(f.of('page-doc')).toHaveLength(docs); // 文字は変わらない：page-doc は、送らない
  });

  test('over：信頼できる（isTrusted）マウスが、枠の中の要素に入るたび（130ms に 1 回まで）。対象がなければ、tid のない知らせ。資料の JS が作った mouseover は、送らない', async () => {
    const f = await opened('<p>あ</p>');
    const over = (): number => f.of('over').length;
    f.win.dispatchEvent(new f.win.MouseEvent('mouseover', { bubbles: true, clientX: 5, clientY: 5 })); // 資料の JS
    expect(over()).toBe(0);
    dispatchTrusted(f.win, 'mouseover', { clientX: 5, clientY: 5 });
    f.advance(0);
    dispatchTrusted(f.win, 'mouseover', { clientX: 6, clientY: 5 });
    f.advance(0);
    expect(over()).toBe(1); // 続けて起きても、130ms の間は 1 回（後の分は、まとめて、窓が空いてから 1 回）
    expect(f.last('over')).toEqual({ __rikai: 1, type: 'over' });
    f.advance(200);
    expect(over()).toBe(2);
    f.advance(1000);
    expect(over()).toBe(2); // それ以上は、出ない
    dispatchTrusted(f.win, 'mouseover', { clientX: 7, clientY: 5 });
    f.advance(200);
    expect(over()).toBe(3);
  });
});

describe('zones（要素の外枠・範囲の枠）：枠が、ポインターを、親が教えた矩形と照らす', () => {
  const BODY = '<p>あいうえおかきくけこ</p><div data-box="0,100,400,300"></div>';
  const zones = (f: Frame, items: unknown[], over: Record<string, unknown> = {}): void =>
    f.toBridge({ __rikai: 1, type: 'zones', rev: 1, items, ...over });
  const BIG = { tid: 'big', x: 0, y: 100, w: 400, h: 300 };
  const SMALL = { tid: 'small', x: 50, y: 150, w: 100, h: 100 };
  /** ポインターを動かして、130ms 待つ */
  const move = (f: Frame, x: number, y: number): void => {
    dispatchTrusted(f.win, 'mousemove', { clientX: x, clientY: y });
    f.advance(200);
  };
  const overs = (f: Frame): unknown[] => f.of('over');

  test('矩形の上へ動くと tid つきの over（動くたびに、130ms に 1 回まで。止まっていれば、出ない）。重なるときは、面積が最小のもの（同じ面積は、並びの先）。外へ出ると、tid なしを 1 回', async () => {
    const f = await opened(BODY);
    zones(f, [BIG, SMALL]);
    move(f, 300, 300);
    expect(f.last('over')).toEqual({ __rikai: 1, type: 'over', tid: 'big' });
    f.advance(1000);
    expect(overs(f)).toHaveLength(1); // 止まっていれば、出ない
    move(f, 310, 310);
    expect(overs(f)).toHaveLength(2); // 動けば、同じ対象でも送り直す（親がカードの光りを戻していても、また光る）
    dispatchTrusted(f.win, 'mousemove', { clientX: 311, clientY: 310 });
    f.advance(0);
    expect(overs(f)).toHaveLength(3);
    dispatchTrusted(f.win, 'mousemove', { clientX: 312, clientY: 310 });
    dispatchTrusted(f.win, 'mousemove', { clientX: 313, clientY: 310 });
    f.advance(0);
    expect(overs(f)).toHaveLength(3); // 130ms の間は、まとめる
    f.advance(200);
    expect(overs(f)).toHaveLength(4);
    move(f, 100, 200); // 小さい矩形は、大きい矩形の内側
    expect(f.last('over')).toEqual({ __rikai: 1, type: 'over', tid: 'small' });
    move(f, 600, 600); // 外
    expect(f.last('over')).toEqual({ __rikai: 1, type: 'over' });
    const n = overs(f).length;
    move(f, 610, 610); // 外のまま：続けて送らない
    expect(overs(f)).toHaveLength(n);
    const g = await opened(BODY);
    zones(g, [
      { tid: 'first', x: 0, y: 100, w: 100, h: 100 },
      { tid: 'second', x: 0, y: 100, w: 100, h: 100 },
    ]);
    move(g, 50, 150);
    expect(g.last('over')).toEqual({ __rikai: 1, type: 'over', tid: 'first' });
  });

  test('窓の外へ出た（relatedTarget なしの mouseout）：tid なしの over。窓の中の要素から要素への mouseout は、何もしない', async () => {
    const f = await opened(BODY);
    zones(f, [BIG]);
    move(f, 300, 300);
    dispatchTrusted(f.win, 'mouseout', { relatedTarget: f.$('p') });
    expect(overs(f)).toHaveLength(1);
    dispatchTrusted(f.win, 'mouseout', { relatedTarget: null });
    expect(f.last('over')).toEqual({ __rikai: 1, type: 'over' });
    dispatchTrusted(f.win, 'mouseout', { relatedTarget: null });
    expect(overs(f)).toHaveLength(2); // もう、外にいる
    // 動いた直後（照らしの待ち）に、外へ出た：待っていた位置（対象の上）では、送らない
    dispatchTrusted(f.win, 'mousemove', { clientX: 300, clientY: 300 });
    f.advance(0);
    expect(overs(f)).toHaveLength(3);
    dispatchTrusted(f.win, 'mousemove', { clientX: 301, clientY: 300 }); // 130ms の間：待つ
    dispatchTrusted(f.win, 'mouseout', { relatedTarget: null });
    expect(overs(f)).toHaveLength(4); // 外へ出た知らせ
    f.advance(500);
    expect(overs(f)).toHaveLength(4);
    expect(f.last('over')).toEqual({ __rikai: 1, type: 'over' });
  });

  test('資料の JS が作った mousemove・click は、使わない（isTrusted が偽）', async () => {
    const f = await opened(BODY);
    zones(f, [BIG]);
    f.win.dispatchEvent(new f.win.MouseEvent('mousemove', { bubbles: true, clientX: 300, clientY: 300 }));
    f.win.dispatchEvent(new f.win.MouseEvent('click', { bubbles: true, clientX: 300, clientY: 300, button: 0 }));
    f.advance(300);
    expect(f.of('over')).toHaveLength(0);
    expect(f.of('hit')).toHaveLength(0);
  });

  test('クリック：矩形の上なら、tid つきの hit（観察だけ：preventDefault・stopPropagation しない）。外・右ボタン・文字を選んでいる間は、送らない。130ms に 1 回まで', async () => {
    const f = await opened(BODY);
    zones(f, [BIG, SMALL]);
    let defaultPrevented = false;
    let reached = false;
    f.win.addEventListener('click', () => {
      reached = true;
    });
    f.$('div').addEventListener('click', (e) => {
      defaultPrevented = e.defaultPrevented;
    });
    press(f, 100, 200);
    expect(f.of('hit')).toEqual([{ __rikai: 1, type: 'hit', tid: 'small' }]);
    expect(reached).toBe(true);
    expect(defaultPrevented).toBe(false);
    f.advance(200);
    press(f, 300, 300);
    expect(f.last('hit')).toEqual({ __rikai: 1, type: 'hit', tid: 'big' });
    const n = f.of('hit').length;
    press(f, 301, 300); // 130ms 以内
    f.advance(200);
    press(f, 600, 600); // 外
    press(f, 300, 300, { button: 2 }); // 右ボタン
    f.advance(200);
    press(f, 300, 300, {}, { x: 380, y: 300 }); // ドラッグ（押した位置と離した位置が遠い）
    press(f, 300, 300, { detail: 2 }); // ダブルクリック
    dispatchTrusted(f.win, 'click', { clientX: 300, clientY: 300, button: 0 }); // キーで押した click
    expect(f.of('hit')).toHaveLength(n);
  });

  test('利用者が押している間に、資料の JS が送った click（isTrusted が偽）は、使わない', async () => {
    const f = await opened(BODY);
    zones(f, [BIG]);
    dispatchTrusted(f.win, 'pointerdown', { clientX: 300, clientY: 300, button: 0 });
    f.win.dispatchEvent(new f.win.MouseEvent('click', { bubbles: true, clientX: 300, clientY: 300, button: 0 }));
    expect(f.of('hit')).toHaveLength(0);
  });

  test('文の強調が優先：強調の文字の上では、矩形より文の tid。強調の外では、矩形', async () => {
    const f = await opened('<p data-box="0,0,200,16">あいうえおかきくけこ</p>');
    f.toBridge({ __rikai: 1, type: 'hl', rev: 1, marks: [{ tid: 'text', s: 2, e: 4, st: 'live' }] });
    zones(f, [{ tid: 'wrap', x: 0, y: 0, w: 200, h: 16 }]);
    move(f, 25, 8); // 3 文字目：強調の中
    expect(f.last('over')).toEqual({ __rikai: 1, type: 'over', tid: 'text' });
    move(f, 75, 8); // 文字の矩形の中だが、強調の外
    expect(f.last('over')).toEqual({ __rikai: 1, type: 'over', tid: 'wrap' });
    f.advance(200);
    press(f, 25, 8);
    expect(f.last('hit')).toEqual({ __rikai: 1, type: 'hit', tid: 'text' });
    f.advance(200);
    press(f, 75, 8);
    expect(f.last('hit')).toEqual({ __rikai: 1, type: 'hit', tid: 'wrap' });
  });

  test('親からの zones も検査する：rev が違う・親でない窓・不正な項目（tid・整数・大きさ・座標の上限・個数）は、使わない。不正な項目だけ捨てる。空で置き換わる', async () => {
    const f = await opened(BODY);
    zones(f, [BIG], { rev: 2 });
    f.toBridge({ __rikai: 1, type: 'zones', rev: 1, items: [BIG] }, {}); // 親でない窓
    move(f, 300, 300);
    expect(f.of('over')).toHaveLength(0);
    zones(f, [
      { tid: '', x: 0, y: 100, w: 400, h: 300 },
      { tid: 'long'.repeat(20), x: 0, y: 100, w: 400, h: 300 },
      { tid: 'frac', x: 0.5, y: 100, w: 400, h: 300 },
      { tid: 'nan', x: Number.NaN, y: 100, w: 400, h: 300 },
      { tid: 'zero', x: 0, y: 100, w: 0, h: 300 },
      { tid: 'huge', x: COORD_MAX + 1, y: 100, w: 400, h: 300 },
      { tid: 'num', x: 0, y: 100, w: 400, h: 300 },
      null,
      7,
      BIG,
    ]);
    move(f, 300, 300);
    expect(f.of('over')).toEqual([{ __rikai: 1, type: 'over', tid: 'num' }]); // 不正なものは、飛ばした。残るのは、最初の有効なもの
    zones(f, new Array(2001).fill({ ...BIG, tid: 'huge' })); // 個数の上限（PAGE_LOCATE_MAX）を超えた：全体を使わない（前の zones のまま）
    move(f, 310, 310);
    expect(f.last('over')).toEqual({ __rikai: 1, type: 'over', tid: 'num' });
    zones(f, []); // 空：置き換わる
    move(f, 320, 320);
    expect(f.last('over')).toEqual({ __rikai: 1, type: 'over' });
  });

  test('作り直しで rev が変わったら、zones は古い：使わない（親が zones を再送するまで）', async () => {
    const f = await opened('<p id="a">あいうえお</p><div data-box="0,100,400,300"></div>');
    zones(f, [BIG]);
    f.$('#a').textContent = 'かきくけこさし';
    await f.settle();
    move(f, 300, 300);
    press(f, 300, 300);
    expect(f.of('hit')).toHaveLength(0);
    expect(f.of('over').filter((m) => 'tid' in m)).toHaveLength(0);
    zones(f, [BIG], { rev: 2 });
    f.advance(200);
    move(f, 301, 301);
    expect(f.last('over')).toEqual({ __rikai: 1, type: 'over', tid: 'big' });
  });
});

describe('hl（強調）', () => {
  const marks = (f: Frame, name: string): string[] =>
    [...(hls(f.win).get(name)?.ranges ?? [])].map((r) => r.toString());

  test('状態ごとの Highlight に、範囲を入れる（DOM は書き換えない）。優先度：active > pending > live > cand > resolved。空の状態は消す', async () => {
    const f = await opened('<p id="p">あいうえおかきくけこ</p>');
    const html = f.win.document.body.innerHTML;
    f.toBridge({
      __rikai: 1,
      type: 'hl',
      rev: 1,
      marks: [
        { tid: 'a', s: 0, e: 2, st: 'live' },
        { tid: 'b', s: 3, e: 5, st: 'resolved' },
        { tid: 'c', s: 5, e: 8, st: 'active' },
        { tid: 'd', s: 8, e: 10, st: 'pending' },
        { tid: 'e', s: 1, e: 4, st: 'cand' },
      ],
    });
    expect(marks(f, 'rk-live')).toEqual(['あい']);
    expect(marks(f, 'rk-resolved')).toEqual(['えお']);
    expect(marks(f, 'rk-active')).toEqual(['かきく']);
    expect(marks(f, 'rk-pending')).toEqual(['けこ']);
    expect(marks(f, 'rk-cand')).toEqual(['いうえ']);
    const pri = (n: string): number => hls(f.win).get(n)?.priority ?? -1;
    expect([pri('rk-active'), pri('rk-pending'), pri('rk-live'), pri('rk-cand'), pri('rk-resolved')]).toEqual([
      4, 3, 2, 1, 0,
    ]);
    expect(f.win.document.body.innerHTML).toBe(html); // 本文の DOM は、そのまま
    f.toBridge({ __rikai: 1, type: 'hl', rev: 1, marks: [{ tid: 'a', s: 0, e: 2, st: 'live' }] });
    expect([...hls(f.win).keys()]).toEqual(['rk-live']);
    f.toBridge({ __rikai: 1, type: 'hl', rev: 1, marks: [] });
    expect(hls(f.win).size).toBe(0);
  });

  test('範囲は、畳んだ空白・タグをまたいでも、見えている文字に合う。仮想の改行・空白で始まる/終わる範囲は、実際の文字に寄せる', async () => {
    const f = await opened('<p>前   <b>太字</b>   後</p><p>次</p>');
    const text = f.doc().text; // 前 太字 後\n次\n
    expect(text).toBe('前 太字 後\n次\n');
    const range = (s: number, e: number): string => {
      f.toBridge({ __rikai: 1, type: 'hl', rev: 1, marks: [{ tid: 'x', s, e, st: 'live' }] });
      return marks(f, 'rk-live').join('|');
    };
    expect(range(0, 1)).toBe('前');
    expect(range(2, 4)).toBe('太字');
    expect(range(0, 6)).toBe('前   太字   後'); // 畳んだ空白は、元の位置のまま含まれる
    expect(range(5, 8)).toBe('後次'); // 仮想の改行は、DOM にない：ブロックをまたぐ範囲
    expect(range(6, 7)).toBe(''); // 仮想の改行だけの範囲は、範囲にならない
    expect(range(1, 2)).toBe(' '); // 畳んだ空白は、1 つの空白（元の最初の 1 文字）に当たる
  });

  test('rev が違う hl は無視する（親が再送する）。範囲外・不正な印は、その印だけ捨てる。親の窓以外・型違いのメッセージは無視', async () => {
    const f = await opened('<p>あいうえお</p>');
    f.toBridge({ __rikai: 1, type: 'hl', rev: 7, marks: [{ tid: 'a', s: 0, e: 2, st: 'live' }] });
    expect(hls(f.win).size).toBe(0);
    f.toBridge({
      __rikai: 1,
      type: 'hl',
      rev: 1,
      marks: [
        { tid: 'ok', s: 0, e: 2, st: 'live' },
        { tid: 'big', s: 0, e: 9999, st: 'live' },
        { tid: 'neg', s: -1, e: 2, st: 'live' },
        { tid: 'flip', s: 3, e: 2, st: 'live' },
        { tid: 'frac', s: 0.5, e: 2, st: 'live' },
        { tid: 'bad', s: 0, e: 2, st: 'constructor' },
        { tid: '', s: 0, e: 2, st: 'live' },
        { tid: 5, s: 0, e: 2, st: 'live' },
        null,
        'x',
      ],
    });
    expect(marks(f, 'rk-live')).toEqual(['あい']);
    f.toBridge({ __rikai: 1, type: 'hl', rev: 1, marks: [] });
    f.toBridge({ __rikai: 1, type: 'hl', rev: 1, marks: [{ tid: 'a', s: 0, e: 2, st: 'live' }] }, {}); // 別の窓から
    f.toBridge({ __rikai: 1, type: 'hl', rev: 1, marks: [{ tid: 'a', s: 0, e: 2, st: 'live' }] }, null);
    f.toBridge({ __rikai: 2, type: 'hl', rev: 1, marks: [{ tid: 'a', s: 0, e: 2, st: 'live' }] });
    f.toBridge({ type: 'hl', rev: 1, marks: [{ tid: 'a', s: 0, e: 2, st: 'live' }] });
    f.toBridge('hl');
    f.toBridge(null);
    expect(hls(f.win).size).toBe(0);
  });

  test('Highlight API がない窓：caps.highlight は偽。hl は、何もしない（矩形の重ねは、親が locate の矩形で行う）。スタイルは、あるときだけ、1 つ（本文の外）', async () => {
    const f = await opened('<p>あいう</p>', { noHighlight: true });
    expect(f.doc().caps).toEqual({ highlight: false });
    f.toBridge({ __rikai: 1, type: 'hl', rev: 1, marks: [{ tid: 'a', s: 0, e: 2, st: 'live' }] });
    const sheets = (w: Win): unknown[] => [
      ...((w.document as unknown as { adoptedStyleSheets: unknown[] }).adoptedStyleSheets ?? []),
    ];
    expect(f.win.document.querySelectorAll('style')).toHaveLength(0);
    expect(sheets(f.win)).toHaveLength(0);
    // 対応する窓では、強調の色を、adoptedStyleSheets に 1 つだけ入れる（DOM は書き換えない。何度 hl を送っても 1 つ）
    const g = await opened('<p>あいう</p>');
    g.toBridge({ __rikai: 1, type: 'hl', rev: 1, marks: [{ tid: 'a', s: 0, e: 2, st: 'live' }] });
    g.toBridge({ __rikai: 1, type: 'hl', rev: 1, marks: [{ tid: 'a', s: 0, e: 3, st: 'live' }] });
    expect(sheets(g.win)).toHaveLength(1);
    expect(g.win.document.querySelectorAll('style')).toHaveLength(0);
    // adoptedStyleSheets がない窓：<style> を head に 1 つ
    const h = await opened('<p>あいう</p>', {
      pre: 'Object.defineProperty(Document.prototype,"adoptedStyleSheets",{value:undefined,configurable:true});',
    });
    h.toBridge({ __rikai: 1, type: 'hl', rev: 1, marks: [{ tid: 'a', s: 0, e: 2, st: 'live' }] });
    h.toBridge({ __rikai: 1, type: 'hl', rev: 1, marks: [{ tid: 'a', s: 0, e: 3, st: 'live' }] });
    const styles = [...h.win.document.querySelectorAll('style')];
    expect(styles).toHaveLength(1);
    expect(styles[0]?.parentElement?.tagName).toBe('HEAD');
    expect(styles[0]?.textContent).toContain('::highlight(rk-live)');
    expect(styles[0]?.textContent).toContain(':root[data-theme="dark"] ::highlight(rk-active)');
    // スタイルを足しても、text model は変わらない（rev は 1 のまま）
    await h.settle();
    expect(h.last('page-doc')?.rev).toBe(1);
    await g.settle();
    expect(g.last('page-doc')?.rev).toBe(1);
  });
});

describe('locate（位置の矩形）', () => {
  const locate = (f: Frame, targets: unknown[], over: Record<string, unknown> = {}) => {
    f.toBridge({ __rikai: 1, type: 'locate', id: 'l1', rev: 1, targets, ...over });
    return f.last('located') as
      | {
          id: string;
          rev: number;
          items: { tid: string; rects: { x: number; y: number; w: number; h: number }[]; ok: boolean }[];
        }
      | undefined;
  };

  test('文字の範囲：枠の座標の矩形（整数）。同じ行は、1 つにまとめる。タグをまたぐ範囲も', async () => {
    const f = await opened('<p>あいう<b>えお</b>かき</p><p>く</p>');
    const out = locate(f, [{ tid: 't1', k: 'text', s: 1, e: 6 }]);
    expect(out?.id).toBe('l1');
    expect(out?.rev).toBe(1);
    // あいう(0〜30)・えお(0〜20)・かき(0〜20) は、擬似のレイアウトでは別の行（ノードごとに y が違う）：3 つの矩形
    expect(out?.items[0]?.ok).toBe(true);
    expect(out?.items[0]?.rects.length).toBeGreaterThanOrEqual(3);
    for (const r of out?.items[0]?.rects ?? [])
      for (const v of Object.values(r)) expect(Number.isInteger(v)).toBe(true);
    expect(parseLocated(f.last('located'), 'l1', new Set(['t1']))).not.toBeNull();
  });

  test('矩形が 8 個を超えたら、順に区切って囲む。巨大な座標は、±100000 に丸める', async () => {
    const f = await opened(`<p>${Array.from({ length: 30 }, (_, i) => `<b>w${i}</b>`).join('')}</p>`);
    const out = locate(f, [{ tid: 't', k: 'text', s: 0, e: 80 }]);
    expect(out?.items[0]?.rects.length).toBe(8);
    expect(parseLocated(f.last('located'), 'l1', new Set(['t']))).not.toBeNull();
    f.win.document.body.setAttribute('data-box', '0,0,1,1');
    const g = await opened('<div id="d" data-box="-9999999,-9999999,99999999,99999999">x</div>');
    const b = locate(g, [{ tid: 'b', k: 'blk', id: 'f0' }]);
    expect(b?.items[0]?.rects[0]).toEqual({
      x: -COORD_MAX,
      y: -COORD_MAX,
      w: 2 * COORD_MAX,
      h: 2 * COORD_MAX,
    });
  });

  test('隠れた文字（display:none）・畳んだ空白だけ・範囲外は、位置なし（rects は空・ok は偽）', async () => {
    const f = await opened('<p>表</p><p style="display:none">隠れ</p>');
    const out = locate(f, [
      { tid: 'hid', k: 'text', s: 2, e: 4 },
      { tid: 'oob', k: 'text', s: 0, e: 999 },
      { tid: 'flip', k: 'text', s: 3, e: 2 },
      { tid: 'frac', k: 'text', s: 0.5, e: 2 },
      { tid: 'ok', k: 'text', s: 0, e: 1 },
    ]);
    expect(out?.items.map((i) => [i.tid, i.ok])).toEqual([
      ['hid', false],
      ['oob', false],
      ['flip', false],
      ['frac', false],
      ['ok', true],
    ]);
  });

  test('ブロック：id から要素の矩形（data-box。0 の箱は位置なし）。sel が 1 つに決まり、tag が合えば、その要素の矩形。合わなければ id', async () => {
    const f = await opened(
      '<div class="a" data-box="10,20,30,40">甲</div><div class="b" data-box="1,2,3,4">乙<span id="in" data-box="5,6,7,8">内</span></div><div class="c">丙</div>',
    );
    const rect = (target: Record<string, unknown>) => locate(f, [{ tid: 'x', k: 'blk', ...target }])?.items[0];
    expect(rect({ id: 'f0' })?.rects).toEqual([{ x: 10, y: 20, w: 30, h: 40 }]);
    expect(rect({ id: 'f2' })).toMatchObject({ rects: [], ok: false }); // 箱が 0
    expect(rect({ id: 'f9' })).toMatchObject({ ok: false });
    expect(rect({ id: 'f0', sel: 'div.b' })?.rects).toEqual([{ x: 1, y: 2, w: 3, h: 4 }]);
    expect(rect({ id: 'f0', sel: 'div.b', tag: 'div' })?.rects).toEqual([{ x: 1, y: 2, w: 3, h: 4 }]);
    expect(rect({ id: 'f0', sel: '#in', tag: 'span' })?.rects).toEqual([{ x: 5, y: 6, w: 7, h: 8 }]);
    expect(rect({ id: 'f0', sel: '#in', tag: 'div' })?.rects).toEqual([{ x: 10, y: 20, w: 30, h: 40 }]); // タグが違う：id へ
    expect(rect({ id: 'f0', sel: 'div' })?.rects).toEqual([{ x: 10, y: 20, w: 30, h: 40 }]); // 1 つに決まらない：id へ
    expect(rect({ id: 'f0', sel: '::bad(' })?.rects).toEqual([{ x: 10, y: 20, w: 30, h: 40 }]); // 不正な selector でも壊れない
  });

  test('rev が違う要求は、位置なしで返す（応答の rev は、いまの索引の rev）。不正な要求は、答えない。tid の重複は 1 つ', async () => {
    const f = await opened('<p>あいう</p>');
    const stale = locate(f, [{ tid: 't', k: 'text', s: 0, e: 2 }], { rev: 5 });
    expect(stale).toMatchObject({ rev: 1, items: [{ tid: 't', rects: [], ok: false }] });
    f.posts.length = 0;
    for (const bad of [
      { id: 'x1' },
      { id: 'l1', rev: 'a' },
      { id: 'l1', targets: 'x' },
      { id: 'l1', targets: new Array(2001).fill({ tid: 'a', k: 'text', s: 0, e: 1 }) },
      { id: 'l123456789012' },
    ])
      locate(f, [], bad);
    expect(f.of('located')).toHaveLength(0);
    const dup = locate(f, [
      { tid: 'a', k: 'text', s: 0, e: 1 },
      { tid: 'a', k: 'text', s: 0, e: 2 },
      { tid: '', k: 'text', s: 0, e: 2 },
      { tid: 'b', k: 'nope' },
    ]);
    expect(dup?.items.map((i) => i.tid)).toEqual(['a', 'b']);
    expect(parseLocated(f.last('located'), 'l1', new Set(['a', 'b']))).not.toBeNull();
  });
});

describe('probe（範囲の基準）', () => {
  const probe = (f: Frame, x: number, y: number, w = 10, h = 10) => {
    f.toBridge({ __rikai: 1, type: 'probe', id: 'p1', x, y, w, h });
    return f.last('probed') as { id: string; base: Record<string, unknown> | null };
  };

  test('矩形の左上を含むブロック。画像・svg・canvas があれば、その最初のもの。id・hash・tag・label・sel・rect。親の検査を通る', async () => {
    const f = await opened(
      '<div class="card" id="card" data-box="0,0,200,100"><p data-box="10,10,100,20">段落の文字</p><svg id="fig" data-box="10,40,100,50"><title>棒グラフ</title></svg></div>',
    );
    const doc = f.doc();
    const onText = probe(f, 20, 15);
    expect(onText.base).toMatchObject({
      id: 'f0',
      tag: 'p',
      label: '段落の文字',
      rect: { x: 10, y: 10, w: 100, h: 20 },
    });
    expect(parseProbed(f.last('probed'), 'p1', doc)?.base?.sel).toBe('p');
    const onSvg = probe(f, 50, 50);
    expect(onSvg.base).toMatchObject({ id: 'f1', tag: 'svg', label: '棒グラフ', sel: 'svg#fig' });
    // 左上がブロックの外：重なりが最大のブロック
    const outside = probe(f, 95, 5, 40, 10);
    expect(outside.base).toMatchObject({ id: 'f0' });
    // 何もない
    const none = probe(f, 5000, 5000, 5, 5);
    expect(none.base).toBeNull();
    expect(parseProbed(f.last('probed'), 'p1', doc)).toEqual({ id: 'p1', base: null });
  });

  test('不正な要求は、答えない。sel は、1 つに決まるまで、親の要素を足す（4 段まで）。200 字を超える selector は、空', async () => {
    const f = await opened('<section><p data-box="0,0,10,10">甲</p><p data-box="0,20,10,10">乙</p></section>');
    for (const bad of [
      { id: 'q1' },
      { id: 'p1', x: 'a' },
      { id: 'p1', x: 1, y: 1, w: NaN, h: 1 },
      { id: 'p1', x: 1, y: 1, w: 1 },
    ])
      f.toBridge({ __rikai: 1, type: 'probe', ...bad });
    expect(f.of('probed')).toHaveLength(0);
    expect(probe(f, 1, 1).base?.sel).toBe('p:nth-of-type(1)');
    expect(probe(f, 1, 21).base?.sel).toBe('p:nth-of-type(2)');
    const cls = 'x'.repeat(60);
    const g = await opened(
      `<div class="${cls}"><div class="${cls}"><div class="${cls}"><div class="${cls}"><p data-box="0,0,10,10">深い</p></div></div></div></div>`,
    );
    expect(probe(g, 1, 1).base?.sel).toBe('p');
  });
});

describe('hit（強調を押した）', () => {
  test('親が hl で教えた強調の上のクリックだけ、tid を送る（文字の矩形の外・選択中・hl のない窓・右ボタンは送らない）。狭い方が優先', async () => {
    const f = await opened('<p>あいうえおかきくけこ</p>');
    const click = (x: number, y: number, over: MouseEventInit = {}): void => press(f, x, y, over);
    click(25, 8);
    expect(f.of('hit')).toHaveLength(0);
    f.toBridge({
      __rikai: 1,
      type: 'hl',
      rev: 1,
      marks: [
        { tid: 'wide', s: 0, e: 10, st: 'live' },
        { tid: 'narrow', s: 2, e: 4, st: 'resolved' },
      ],
    });
    click(25, 8); // 3 文字目：narrow の中（x = 20〜40）
    expect(f.of('hit')).toEqual([{ __rikai: 1, type: 'hit', tid: 'narrow' }]);
    f.advance(200);
    click(75, 8);
    expect(f.last('hit')).toEqual({ __rikai: 1, type: 'hit', tid: 'wide' });
    expect(parseHit(f.last('hit'), new Set(['wide', 'narrow']))).toBe('wide');
    const n = f.of('hit').length;
    f.advance(200);
    click(75, 100); // 文字の矩形の外（y = 100）
    click(500, 8); // 文字の矩形の外（x）
    f.advance(200);
    click(75, 8, { button: 2 });
    f.advance(200);
    f.advance(200);
    press(f, 75, 8, {}, { x: 135, y: 8 }); // 文字を選ぶドラッグ（押した位置と離した位置が遠い）
    press(f, 75, 8, { detail: 2 }); // ダブルクリック（語の選択）
    dispatchTrusted(f.win, 'click', { clientX: 75, clientY: 8, button: 0 }); // キーで押した click（直前に pointerdown がない）
    expect(f.of('hit')).toHaveLength(n);
    f.advance(200);
    const t = f.textOf('p');
    f.win.getSelection()?.setBaseAndExtent(t, 0, t, 3); // 前に選んだ文が残っていても、押せる（click の時点では、選択は、まだ畳まれていない）
    click(75, 8);
    expect(f.of('hit')).toHaveLength(n + 1);
  });

  test('作り直しで rev が変わったら、hl の印は古い：hit を送らない（親が hl を再送するまで）', async () => {
    const f = await opened('<p id="a">あいうえお</p>');
    f.toBridge({ __rikai: 1, type: 'hl', rev: 1, marks: [{ tid: 'w', s: 0, e: 5, st: 'live' }] });
    f.$('#a').textContent = 'かきくけこさし';
    await f.settle();
    press(f, 25, 8);
    expect(f.of('hit')).toHaveLength(0);
  });
});

describe('pick の block（__rikaiBlockOf）', () => {
  test('要素を含む最も近いブロック、なければ要素に含まれる最初のブロック。親の検査（parsePagePick）を通る。書き換え・削除できない', async () => {
    const f = await opened(
      '<section id="s"><p id="p">段落<b id="b">太字</b></p><span id="free">枠外</span></section><div id="wrap"><h2 id="h">題</h2></div>',
    );
    const blockOf = f.win.__rikaiBlockOf as (
      el: Element,
    ) => { id: string; hash: string; tag: string; text: string } | null;
    expect(blockOf(f.$('#b'))).toMatchObject({ id: 'f0', tag: 'p', text: '段落太字' });
    expect(blockOf(f.$('#wrap'))).toMatchObject({ tag: 'h2', text: '題' });
    expect(blockOf(f.$('#free'))).toBeNull(); // 枠外のインラインの要素：含むブロックも、含まれるブロックもない
    expect(blockOf(f.$('#s'))).toMatchObject({ id: 'f0', tag: 'p' });
    expect(blockOf(f.win.document.body as unknown as Element)).toMatchObject({ id: 'f0' });
    expect(blockOf(null as unknown as Element)).toBeNull();
    const pick = {
      __rikai: 1,
      type: 'pick',
      selector: '#b',
      tag: 'b',
      text: '太字',
      rect: { x: 1, y: 2, w: 3, h: 4 },
      styles: {},
      frame: { w: 100, h: 100 },
    };
    const doc = f.doc();
    const b = blockOf(f.$('#b'));
    expect(parsePagePick({ ...pick, block: b }, doc)).toMatchObject({
      pick: { tag: 'b' },
      block: { id: 'f0', tag: 'p' },
    });
    expect(parsePagePick({ ...pick, block: { ...b, hash: 'zz' } }, doc)).toBeNull();
    expect(parsePagePick({ ...pick, block: { ...b, extra: 1 } }, doc)).toBeNull();
    expect(parsePagePick(pick, doc)).toMatchObject({ block: null });
    f.win.eval('try{window.__rikaiBlockOf=function(){return 1}}catch(e){}');
    expect(f.win.__rikaiBlockOf).toBe(blockOf);
    expect(Object.keys(f.win).filter((k) => k.startsWith('__rikai') || k === 'rikai')).toEqual([]); // 列挙されない・window.rikai を公開しない
  });
});

describe('防御（資料の JS が、組み込みを壊しても）', () => {
  const HOSTILE = `
    var calls=0;
    Function.prototype.call=function(){throw new Error('call');};
    Function.prototype.apply=function(){throw new Error('apply');};
    Function.prototype.bind=function(){throw new Error('bind');};
    Array.prototype.push=function(){throw new Error('push');};
    Array.prototype.slice=function(){throw new Error('slice');};
    Array.prototype.forEach=function(){throw new Error('forEach');};
    Array.prototype.join=function(){throw new Error('join');};
    Array.prototype.indexOf=function(){return -1;};
    Array.prototype.concat=function(){throw new Error('concat');};
    String.prototype.slice=function(){throw new Error('slice');};
    String.prototype.charAt=function(){return '';};
    String.prototype.charCodeAt=function(){return 0;};
    String.prototype.split=function(){throw new Error('split');};
    String.prototype.indexOf=function(){return -1;};
    String.prototype.replace=function(){return '';};
    Number.prototype.toString=function(){return 'x';};
    Map.prototype.get=function(){throw new Error('get');};
    Map.prototype.set=function(){throw new Error('set');};
    JSON.stringify=function(){throw new Error('JSON');};
    JSON.parse=function(){throw new Error('JSON');};
    Object.prototype.s=999;Object.prototype.e=999;Object.prototype.rev=999;Object.prototype.tid='evil';Object.prototype.k='text';Object.prototype.type='hl';
    Object.keys=function(){throw new Error('keys');};
    Math.floor=function(){return 0;};Math.min=function(){return 0;};
    window.postMessage=function(){throw new Error('pm');};
    window.addEventListener=function(){throw new Error('ael');};
    EventTarget.prototype.addEventListener=function(){throw new Error('ael');};
    Node.prototype.contains=function(){return false;};
    Element.prototype.getAttribute=function(){return 'x';};
    window.getComputedStyle=function(){throw new Error('gcs');};
    window.getSelection=function(){throw new Error('gs');};
    window.setTimeout=function(){throw new Error('st');};
    Reflect.apply=function(){throw new Error('apply');};
    Date.now=function(){return 0;};
    window.parent={postMessage:function(m){window.__leak=(window.__leak||0)+1;}};
  `;

  test('call・apply・bind・Array/String/Number/Map の prototype・JSON・Object.prototype・Math・postMessage・addEventListener・parent を壊されても、橋は動く。外へは、本物の親にだけ送る', async () => {
    const f = await opened('<h1>見出し</h1><p id="p">あいうえおかきくけこ</p>');
    expect(f.of('page-doc')).toHaveLength(1);
    const reg = hls(f.win);
    f.win.eval(HOSTILE);
    // DOM を変える（MutationObserver）→ 作り直し → 送る
    f.$('#p').textContent = '壊された後の文';
    await f.settle();
    expect(f.last('page-doc')?.rev).toBe(2);
    expect(f.doc().text).toBe('見出し\n壊された後の文\n');
    expect((f.win as unknown as { __leak?: number }).__leak).toBeUndefined();
    // 親からのメッセージ：hl・locate・probe
    f.toBridge({ __rikai: 1, type: 'hl', rev: 2, marks: [{ tid: 'a', s: 4, e: 7, st: 'live' }] });
    expect([...(new Map([...reg]).get('rk-live')?.ranges ?? [])].map((r) => r.toString())).toEqual(['壊され']);
    f.toBridge({ __rikai: 1, type: 'locate', id: 'l9', rev: 2, targets: [{ tid: 'a', k: 'text', s: 4, e: 7 }] });
    expect(f.last('located')).toMatchObject({ id: 'l9', rev: 2, items: [{ tid: 'a', ok: true }] });
    f.toBridge({ __rikai: 1, type: 'probe', id: 'p9', x: 1, y: 1, w: 1, h: 1 });
    expect(f.last('probed')).toMatchObject({ id: 'p9' });
    // 選択
    f.select(f.textOf('#p'), 0, f.textOf('#p'), 3);
    f.advance(300);
    expect(parsePageSel(f.last('selection'), f.doc())).toMatchObject({ quote: '壊され' });
    expect((f.win as unknown as { __leak?: number }).__leak).toBeUndefined();
  });

  test('window.parent の置き換え・body の削除でも、橋は落ちない（空の索引を送る）。資料の JS が送った偽のメッセージ（自分の窓から）は、受けない', async () => {
    const f = await opened('<p>本文</p>');
    f.win.eval('window.parent={postMessage:function(){window.__leak=1;}};');
    f.win.eval('document.body.remove();');
    await f.settle();
    expect((f.win as unknown as { __leak?: number }).__leak).toBeUndefined();
    expect(f.last('page-doc')).toMatchObject({ text: '', blocks: [], headings: [] });
    // 自分の窓からの hl（source が自分）は無視
    f.toBridge({ __rikai: 1, type: 'hl', rev: 2, marks: [{ tid: 'a', s: 0, e: 1, st: 'live' }] }, f.win);
    expect(hls(f.win).size).toBe(0);
  });

  test('橋は、ページを妨げない：preventDefault・stopPropagation をしない・本文の DOM・属性を書き換えない（強調・スタイルは、DOM の外）・リスナーは受動的', async () => {
    const f = await mkFrame('<p id="p">あいう</p>', { noBridge: true });
    const calls: string[] = [];
    const proto = f.win.EventTarget.prototype as unknown as { addEventListener: (...a: unknown[]) => void };
    const orig = proto.addEventListener;
    proto.addEventListener = function (this: unknown, type: unknown, fn: unknown, o: unknown) {
      calls.push(`${String(type)}:${JSON.stringify(o ?? null)}`);
      return orig.call(this, type, fn, o);
    };
    f.win.eval(PAGE_BRIDGE_SOURCE);
    const body = f.win.document.body.outerHTML;
    f.advance(10);
    f.toBridge({ __rikai: 1, type: 'hl', rev: 1, marks: [{ tid: 'a', s: 0, e: 2, st: 'live' }] });
    f.select(f.textOf('#p'), 0, f.textOf('#p'), 2);
    f.advance(300);
    expect(f.win.document.body.outerHTML).toBe(body);
    // 選択・クリックのリスナーは、受動的（passive）
    expect(calls).toEqual(
      expect.arrayContaining([
        'message:true',
        'selectionchange:{"passive":true}',
        'mouseup:{"capture":true,"passive":true}',
        'keyup:{"capture":true,"passive":true}',
        'click:{"capture":true,"passive":true}',
      ]),
    );
    const ev = new f.win.MouseEvent('click', { bubbles: true, cancelable: true, clientX: 1, clientY: 1 });
    f.$('#p').dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
  });
});
