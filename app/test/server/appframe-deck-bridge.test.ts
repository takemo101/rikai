// スライド表示（F73：`?deck=1`）のときだけ、ページ用の橋に差し込む断片（`server/appframe-deck-bridge.ts`）：**本物の橋のスクリプトを、jsdom の窓の中で動かす**（`appframe-page-bridge.test.ts` と同じ作り：タイマー・時計は、試験が進める。
// 親の窓は、`postMessage` を記録するだけ）。枠が送る `page-doc`（`slide` つき）・`slides`・`slide-state`・`nav` は、**親が使う本物の検査**（`parsePageDoc`・`parseSlides`・`parseSlideState`・`parseNav`）を通して確かめる。
// 実際のレイアウト・`checkVisibility`・実際のタッチは、実際の Chrome（`e2e/slides.spec.ts`）で確かめる。
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, test } from 'vitest';
import { deckFragments, THUMB_FRAGMENT } from '../../src/server/appframe-deck-bridge';
import { PAGE_BRIDGE_SOURCE, pageBridgeSource } from '../../src/server/appframe-page-bridge';
import {
  parseKey,
  parseNav,
  parsePageDoc,
  parseSlideState,
  parseSlides,
  parseSlideThumb,
} from '../../src/shared/htmlpage-bridge';
import { SLIDES_MAX } from '../../src/shared/slides';
import { dispatchTrusted, dispatchTrustedKey } from '../support/trusted-event';

type Win = Window & typeof globalThis & { eval(s: string): unknown };
const doms: JSDOM[] = [];
afterEach(() => {
  for (const d of doms.splice(0)) d.window.close();
});

interface Sent {
  data: Record<string, unknown>;
}

/** 橋を、窓の中で動かす。`deck`：スライドの断片つきか */
async function mk(body: string, deck = true, head = '', before?: (win: Win) => void) {
  const dom = new JSDOM(`<!doctype html><html><head>${head}</head><body>${body}</body></html>`, {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  doms.push(dom);
  const win = dom.window as unknown as Win;
  await new Promise<void>((r) => win.addEventListener('load', () => r()));
  const posts: Sent[] = [];
  (win as unknown as Record<string, unknown>).__sink = (data: Record<string, unknown>) => void posts.push({ data });
  const parent = win.eval('({postMessage:function(d,t){window.__sink(d,t);}})') as Window;
  Object.defineProperty(win, 'parent', { value: parent, configurable: true });
  let now = 1_000_000;
  const timers: { at: number; fn: () => void }[] = [];
  (win as unknown as Record<string, unknown>).setTimeout = (fn: () => void, ms: number) => {
    timers.push({ at: now + Math.max(0, ms || 0), fn });
    return timers.length;
  };
  (win as unknown as Record<string, unknown>).Date = { now: () => now };
  before?.(win); // 橋が、組み込みを退避する前に、窓を作り物にする（jsdom にないレイアウトなど）
  win.eval(pageBridgeSource(deck));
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
  advance(10);
  const of = (type: string): Record<string, unknown>[] => posts.filter((p) => p.data.type === type).map((p) => p.data);
  const toBridge = (data: unknown, source: unknown = parent): void => {
    const ev = new win.MessageEvent('message', { data });
    Object.defineProperty(ev, 'source', { value: source });
    win.dispatchEvent(ev);
  };
  const curId = (): string | null => win.document.querySelector('section.slide[data-rk-cur]')?.id ?? null;
  const marked = (): number => win.document.querySelectorAll('[data-rk-cur]').length;
  /** 親が持つ値と同じ検査を通した、最後の `slides`・`page-doc` */
  const parsed = () => {
    const doc = parsePageDoc(of('page-doc').at(-1), { deck: true });
    const slides = doc ? parseSlides(of('slides').at(-1), doc) : null;
    return { doc, slides };
  };
  const goto = (slide: number, rev?: number): void => {
    const r = rev ?? (of('page-doc').at(-1)?.rev as number);
    toBridge({ __rikai: 1, type: 'goto', rev: r, slide });
  };
  return { win, posts, parent, advance, of, toBridge, curId, marked, parsed, goto, now: () => now };
}

const slide = (n: number, attrs = '', inner = ''): string =>
  `<section class="slide" ${attrs}><h2>見出し ${n}</h2><p>本文 ${n}</p>${inner}</section>`;
const DECK3 = `<main>${slide(1, 'id="a"', '<aside class="notes">解説 1</aside>')}${slide(2, 'data-title="二枚目" id="b"')}${slide(3, 'data-slide-id="c3"')}</main>`;

describe('橋の断片：deck: false は、いまの橋と同じ（足さない）', () => {
  test('`pageBridgeSource(false)` は `PAGE_BRIDGE_SOURCE`。deck の断片は、すべて空。deck: true のときだけ、別の文字列', () => {
    expect(pageBridgeSource(false)).toBe(PAGE_BRIDGE_SOURCE);
    expect(Object.values(deckFragments(false)).every((v) => v === '')).toBe(true);
    expect(pageBridgeSource(true)).not.toBe(PAGE_BRIDGE_SOURCE);
    expect(pageBridgeSource(true).length).toBeGreaterThan(PAGE_BRIDGE_SOURCE.length);
  });

  test('deck でない枠：`slides`・`slide-state`・`slide` つきのブロックを送らない。`data-rk-cur` を付けない。`goto` は、無視', async () => {
    const f = await mk(DECK3, false);
    expect(f.of('page-doc')).toHaveLength(1);
    expect(f.of('slides')).toHaveLength(0);
    expect(f.of('slide-state')).toHaveLength(0);
    const blocks = f.of('page-doc')[0]?.blocks as Array<Record<string, unknown>>;
    expect(blocks.every((b) => !('slide' in b))).toBe(true);
    expect(parsePageDoc(f.of('page-doc')[0])).not.toBeNull(); // 通常の検査（`slide` のキーを許さない）を通る
    f.goto(1, 1);
    f.advance(300);
    expect(f.marked()).toBe(0);
    expect(f.of('slide-state')).toHaveLength(0);
  });

  test('断片は、DOM に、文字・要素を足さない：`textContent`・`innerHTML`・`createTextNode`・`createElement`・`appendChild`・`insertAdjacentText` を呼ばない（属性だけ）。縮小図の断片は別に走査する：切り離した canvas を作る `createElement` だけを許し、画面に付ける・書く API は、持たない', () => {
    const all = Object.values(deckFragments(true)).join('\n');
    expect(all).toContain(THUMB_FRAGMENT);
    const rest = all.replace(THUMB_FRAGMENT, '');
    const writes = [
      'textContent',
      'innerHTML',
      'outerHTML',
      'createTextNode',
      'createElement',
      'appendChild',
      'insertAdjacentText',
      'insertAdjacentHTML',
      'insertBefore',
      'replaceChild',
      'removeChild',
    ];
    for (const api of writes) {
      // 読む（`textOf` は、退避した textContent の getter）のは、文字の索引のため：書き込み・要素の追加の呼び出しだけを、禁じる
      if (api === 'textContent') {
        expect(rest).not.toMatch(/\.textContent\s*=/);
        continue;
      }
      expect(rest, api).not.toContain(api);
    }
    expect(rest).toContain('setAttr(');
    expect(rest).toContain('rmAttr(');
    // 縮小図：作る要素は、画像にするための canvas だけ（切り離したまま）。生きている DOM に、付ける・書く・消す API は、持たない
    expect(THUMB_FRAGMENT.match(/createElement/g)).toHaveLength(1);
    expect(THUMB_FRAGMENT).toContain("'canvas'");
    for (const api of writes.filter((a) => a !== 'createElement')) {
      if (api === 'textContent') expect(THUMB_FRAGMENT).not.toMatch(/\.textContent\s*=/);
      else expect(THUMB_FRAGMENT, api).not.toContain(api);
    }
    // 生きている DOM に付ける属性は、現在のスライドの印（`data-rk-cur`）だけ（複製の属性は、`style`・`xmlns`・`media`・`srcset`・`src`）
    const liveAttrs = [...THUMB_FRAGMENT.matchAll(/(?:setAttr|rmAttr)\((\w+),'([\w-]+)'/g)].map(
      (m) => `${m[1]}:${m[2]}`,
    );
    expect(liveAttrs.filter((a) => a.endsWith(':data-rk-cur')).length).toBeGreaterThan(0);
    expect(new Set(liveAttrs.filter((a) => !/^(d|c):/.test(a)).map((a) => a.split(':')[1]))).toEqual(
      new Set(['data-rk-cur']),
    );
  });
});

describe('スライドの検出（`SLIDE_RULE`）：入れ子は外側だけ・`template` は数えない・200 枚まで・`hidden`・`display: none` も数える', () => {
  test('3 枚：一覧（id・題・解説・hash）と、各ブロックの `slide`。親の検査（`parseSlides`・`parsePageDoc(deck)`）を通る', async () => {
    const f = await mk(`<h1>外</h1>${DECK3}`);
    const { doc, slides } = f.parsed();
    expect(doc).not.toBeNull();
    expect(slides).not.toBeNull();
    expect(slides?.items.map((i) => [i.id, i.title, i.note])).toEqual([
      ['a', '見出し 1', '解説 1'],
      ['b', '二枚目', ''],
      ['c3', '見出し 3', ''],
    ]);
    expect(slides?.items.every((i) => /^[0-9a-z]{1,16}$/.test(i.hash))).toBe(true);
    // 各ブロック：スライドの外は −1・中は 0 始まりの番号
    const byText = (t: string) => doc?.blocks.find((b) => b.text === t)?.slide;
    expect(byText('外')).toBe(-1);
    expect(byText('見出し 1')).toBe(0);
    expect(byText('本文 2')).toBe(1);
    expect(byText('本文 3')).toBe(2);
    expect(f.of('slides')[0]?.rev).toBe(f.of('page-doc')[0]?.rev);
  });

  test('入れ子の `section.slide` は、外側だけ（内側のブロックは、外側の番号）。`template` の中・`hidden`・`display: none` のスライドの扱い', async () => {
    const body =
      slide(1, '', `<section class="slide inner"><p>内側</p></section>`) +
      slide(2, 'hidden') +
      slide(3, 'style="display:none"') +
      `<template>${slide(9)}</template>` +
      `<div class="slide">div は数えない</div>`;
    const f = await mk(body);
    const { doc, slides } = f.parsed();
    expect(slides?.items).toHaveLength(3); // 内側・template・div は、数えない／hidden・display:none は、数える
    expect(doc?.blocks.find((b) => b.text === '内側')?.slide).toBe(0);
    expect(doc?.blocks.find((b) => b.text === '本文 2')?.slide).toBe(1);
    expect(doc?.blocks.find((b) => b.text === 'div は数えない')?.slide).toBe(-1);
    expect(doc?.text).not.toContain('見出し 9'); // `template` の中は、走査しない
  });

  test('200 枚まで：201 枚目以降は、数えない。そのブロックは `slide: -1`（一覧の範囲を超えた番号を、付けない）', async () => {
    const f = await mk(Array.from({ length: SLIDES_MAX + 5 }, (_, i) => slide(i + 1)).join(''));
    const { doc, slides } = f.parsed();
    expect(slides?.items).toHaveLength(SLIDES_MAX);
    expect(doc?.blocks.find((b) => b.text === `本文 ${SLIDES_MAX}`)?.slide).toBe(SLIDES_MAX - 1);
    expect(doc?.blocks.find((b) => b.text === `本文 ${SLIDES_MAX + 1}`)?.slide).toBe(-1);
    expect(doc?.blocks.every((b) => (b.slide as number) < SLIDES_MAX)).toBe(true);
  });

  test('題：`data-title` → 最初の見出し（h1〜h3・role=heading）→ 「スライド N」。空白は 1 つに整え、120 字まで', async () => {
    const f = await mk(
      `<section class="slide" data-title="  長い   題 ${'あ'.repeat(200)}"><p>x</p></section>` +
        `<section class="slide"><p>見出しなし</p><h3> 三  番目 </h3></section>` +
        `<section class="slide"><div role="heading" aria-level="2">役割の見出し</div></section>` +
        `<section class="slide"><p>見出しなし</p></section>`,
    );
    const titles = f.parsed().slides?.items.map((i) => i.title) ?? [];
    expect(titles[0]?.startsWith('長い 題 ')).toBe(true);
    expect(titles[0]?.length).toBe(120);
    expect(titles.slice(1)).toEqual(['三 番目', '役割の見出し', 'スライド 4']);
  });

  test('ID：`data-slide-id` → `id` → 自動（`a-` ＋目印）。形が正しくないものは使わない。重なれば、後ろに `-2`・`-3`', async () => {
    const f = await mk(
      `<section class="slide" data-slide-id="x" id="ignored"><p>1</p></section>` +
        `<section class="slide" id="y"><p>2</p></section>` +
        `<section class="slide" data-slide-id="bad id!" id="z"><p>3</p></section>` +
        `<section class="slide"><p>4</p></section>` +
        `<section class="slide" data-slide-id="x"><p>5</p></section>` +
        `<section class="slide" data-slide-id="x"><p>6</p></section>`,
    );
    const ids = f.parsed().slides?.items.map((i) => i.id) ?? [];
    expect(ids.slice(0, 3)).toEqual(['x', 'y', 'z']);
    expect(ids[3]).toMatch(/^a-[0-9a-z]+$/);
    expect(ids.slice(4)).toEqual(['x-2', 'x-3']);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('解説：スライドの直接の子の `aside.notes` の文字だけ（子孫の `aside.notes`・HTML の記号は、文字として）。2000 字まで', async () => {
    const f = await mk(
      `<section class="slide"><aside class="notes">&lt;b&gt;強い&lt;/b&gt; <i>ほか</i> ${'い'.repeat(2100)}</aside></section>` +
        `<section class="slide"><div><aside class="notes">深い所</aside></div></section>`,
    );
    const items = f.parsed().slides?.items ?? [];
    expect(items[0]?.note.startsWith('<b>強い</b> ほか い')).toBe(true);
    expect(items[0]?.note.length).toBe(2000);
    expect(items[1]?.note).toBe('');
  });

  test('スライドが 1 枚もない：`slides` は、空の一覧で届く（親が、「スライドがありません」を出す）。`slide-state` は送らない', async () => {
    const f = await mk('<p>ふつうのページ</p>');
    expect(f.of('slides')[0]?.items).toEqual([]);
    expect(f.of('slide-state')).toHaveLength(0);
  });
});

describe('現在のスライド：`data-rk-cur`（属性だけ）と `slide-state`', () => {
  test('最初は 1 枚目：`data-rk-cur` は、ちょうど 1 つ。`slide-state`（cur 0）が、`slides` と同じ `rev` で届く（親の検査を通る）', async () => {
    const f = await mk(DECK3);
    expect(f.curId()).toBe('a');
    expect(f.marked()).toBe(1);
    const { slides } = f.parsed();
    const st = parseSlideState(f.of('slide-state').at(-1), slides as NonNullable<typeof slides>);
    expect(st).toEqual({ rev: slides?.rev, cur: 0 });
  });

  test('`goto`：範囲内の整数だけ。移ると `data-rk-cur` が移り（常に 1 つ）、`slide-state` が届く。同じ位置は、何も送らない', async () => {
    const f = await mk(DECK3);
    f.goto(2);
    f.advance(200);
    expect(f.win.document.querySelector('[data-rk-cur]')?.getAttribute('id')).toBe(null); // 3 枚目は、id なし（data-slide-id だけ）
    expect(f.win.document.querySelector('[data-rk-cur]')?.getAttribute('data-slide-id')).toBe('c3');
    expect(f.marked()).toBe(1);
    const { slides } = f.parsed();
    expect(parseSlideState(f.of('slide-state').at(-1), slides as NonNullable<typeof slides>)).toMatchObject({
      cur: 2,
    });
    const n = f.of('slide-state').length;
    f.goto(2);
    f.advance(200);
    expect(f.of('slide-state')).toHaveLength(n); // 同じ位置：送り直さない
  });

  test.each([
    ['範囲外（件数）', { slide: 3 }],
    ['負', { slide: -1 }],
    ['小数', { slide: 1.5 }],
    ['文字', { slide: '1' }],
    ['NaN', { slide: Number.NaN }],
    ['巨大', { slide: 2 ** 40 }],
    ['slide がない', { slide: undefined }],
    ['古い rev', { slide: 1, rev: 0 }],
    ['新しい rev', { slide: 1, rev: 99 }],
    ['rev の型', { slide: 1, rev: '1' }],
  ])('偽の `goto`（%s）は、無視する：位置は動かず、`slide-state` も送らない', async (_name, over) => {
    const f = await mk(DECK3);
    const before = f.of('slide-state').length;
    f.toBridge({ __rikai: 1, type: 'goto', rev: 1, ...over });
    f.advance(300);
    expect(f.win.document.querySelector('[data-rk-cur]')?.getAttribute('id')).toBe('a');
    expect(f.of('slide-state')).toHaveLength(before);
  });

  test('親の窓でないところからの `goto`・`__rikai` のない／型の違うメッセージは、無視する', async () => {
    const f = await mk(DECK3);
    const rev = f.of('page-doc')[0]?.rev;
    f.toBridge({ __rikai: 1, type: 'goto', rev, slide: 1 }, { postMessage() {} }); // 別の窓
    f.toBridge({ type: 'goto', rev, slide: 1 });
    f.toBridge({ __rikai: 2, type: 'goto', rev, slide: 1 });
    f.toBridge(null);
    f.toBridge('goto');
    f.advance(300);
    expect(f.win.document.querySelector('[data-rk-cur]')?.getAttribute('id')).toBe('a');
  });

  test('`slide-state` の頻度：続けて `goto` しても、70ms に 1 回まで（最後の位置を、あとで送る）', async () => {
    const f = await mk(DECK3);
    f.advance(500);
    const base = f.of('slide-state').length;
    f.goto(1);
    f.goto(2);
    f.goto(0);
    f.goto(2);
    expect(f.of('slide-state').length - base).toBe(1); // 最初の 1 回だけ、すぐ
    f.advance(200);
    const states = f.of('slide-state').slice(base);
    expect(states.length).toBe(2);
    expect(states.at(-1)).toMatchObject({ cur: 2 }); // 最後の位置
  });

  test('文字が変わる（`rev` が進む）と、`slides` と `slide-state` が、新しい `rev` で届く。現在の位置は、保たれる（一覧が足りなくなれば、先頭）', async () => {
    const f = await mk(DECK3);
    f.goto(1);
    f.advance(300);
    const rev1 = f.of('page-doc').at(-1)?.rev as number;
    f.win.document.querySelector('main')?.appendChild(f.win.document.createElement('p')).append('足した文');
    f.advance(1000);
    const rev2 = f.of('page-doc').at(-1)?.rev as number;
    expect(rev2).toBeGreaterThan(rev1);
    expect(f.of('slides').at(-1)?.rev).toBe(rev2);
    const { slides } = f.parsed();
    expect(parseSlideState(f.of('slide-state').at(-1), slides as NonNullable<typeof slides>)).toMatchObject({
      rev: rev2,
      cur: 1,
    });
    expect(f.marked()).toBe(1);
    // 古い `rev` の `goto` は、無視される
    f.goto(2, rev1);
    f.advance(300);
    expect(f.win.document.querySelector('[data-rk-cur]')?.getAttribute('id')).toBe('b');
  });

  test('スライドが減って、現在の位置が範囲外になったら、先頭に戻る', async () => {
    const f = await mk(DECK3);
    f.goto(2);
    f.advance(300);
    f.win.document.querySelectorAll('section.slide')[2]?.remove();
    f.win.document.querySelectorAll('section.slide')[1]?.remove();
    f.advance(1000);
    expect(f.parsed().slides?.items).toHaveLength(1);
    expect(f.win.document.querySelector('[data-rk-cur]')?.getAttribute('id')).toBe('a');
    expect(f.marked()).toBe(1);
  });
});

describe('タッチのスワイプ：信頼できる `touchstart`・`touchend` の、水平の移動（40px 以上・縦より横が大きい）だけが `nav`', () => {
  const touch = (x: number, y: number) => ({ clientX: x, clientY: y });
  const swipe = (
    f: Awaited<ReturnType<typeof mk>>,
    from: [number, number],
    to: [number, number],
    trusted = true,
  ): void => {
    const send = (type: string, props: Record<string, unknown>): void => {
      if (trusted) dispatchTrusted(f.win, type, {}, props);
      else f.win.dispatchEvent(Object.assign(new f.win.Event(type, { bubbles: true }), props));
    };
    send('touchstart', { touches: [touch(...from)] });
    send('touchend', { changedTouches: [touch(...to)], touches: [] });
  };

  test('左へ払う＝`next`・右へ払う＝`prev`（親の検査 `parseNav` を通る）。250ms に 1 回まで', async () => {
    const f = await mk(DECK3);
    swipe(f, [300, 100], [100, 110]);
    expect(f.of('nav').map((m) => parseNav(m))).toEqual(['next']);
    swipe(f, [100, 100], [300, 100]); // 250ms 以内：送らない
    expect(f.of('nav')).toHaveLength(1);
    f.advance(300);
    swipe(f, [100, 100], [300, 100]);
    expect(f.of('nav').map((m) => parseNav(m))).toEqual(['next', 'prev']);
  });

  test.each([
    ['短い（40px 未満）', [100, 100], [130, 100]],
    ['縦のほうが大きい', [100, 100], [180, 300]],
    ['縦だけ', [100, 100], [100, 300]],
  ] as const)('%s：送らない', async (_n, from, to) => {
    const f = await mk(DECK3);
    swipe(f, [...from], [...to]);
    expect(f.of('nav')).toHaveLength(0);
  });

  test('資料の JS が作ったタッチ（`isTrusted` が偽）・指が 2 本の操作は、送らない', async () => {
    const f = await mk(DECK3);
    swipe(f, [300, 100], [100, 100], false);
    expect(f.of('nav')).toHaveLength(0);
    dispatchTrusted(f.win, 'touchstart', {}, { touches: [touch(300, 100), touch(310, 100)] });
    dispatchTrusted(f.win, 'touchend', {}, { changedTouches: [touch(100, 100)], touches: [] });
    expect(f.of('nav')).toHaveLength(0);
  });

  test('片方だけ偽のタッチ：本物の touchstart のあとの、偽の touchend（資料の JS）・偽の touchstart のあとの、本物の touchend は、どちらも送らない', async () => {
    const f = await mk(DECK3);
    dispatchTrusted(f.win, 'touchstart', {}, { touches: [touch(300, 100)] });
    f.win.dispatchEvent(
      Object.assign(new f.win.Event('touchend', { bubbles: true }), { changedTouches: [touch(100, 100)], touches: [] }),
    );
    expect(f.of('nav')).toHaveLength(0);
    f.win.dispatchEvent(
      Object.assign(new f.win.Event('touchstart', { bubbles: true }), { touches: [touch(300, 100)] }),
    );
    dispatchTrusted(f.win, 'touchend', {}, { changedTouches: [touch(100, 100)], touches: [] });
    expect(f.of('nav')).toHaveLength(0);
  });
});

describe('矢印キー（`key`：← → ＝ prev・next）', () => {
  type F = Awaited<ReturnType<typeof mk>>;
  const keys = (f: F): unknown[] => f.of('key').map((m) => parseKey(m));
  const body = (f: F): HTMLElement => f.win.document.body;
  const KEYDECK = `<main>${slide(1, 'id="a"', '<input id="in"><textarea id="ta"></textarea><select id="se"><option>a</option></select><div id="ce" contenteditable="true">x</div><div id="sl" role="slider" tabindex="0">s</div><div id="sl2" role="Slider  button" tabindex="0">s</div><div id="tb" role="tab">t</div><video id="vd" controls></video><button id="bt">b</button>')}${slide(2, 'id="b"')}</main>`;

  test('← ＝ prev・→ ＝ next を、親の検査 `parseKey` を通る形で送り、`preventDefault` する', async () => {
    const f = await mk(KEYDECK);
    expect(dispatchTrustedKey(body(f), { key: 'ArrowLeft' })).toBe(true);
    f.advance(100);
    expect(dispatchTrustedKey(body(f), { key: 'ArrowRight' })).toBe(true);
    expect(keys(f)).toEqual(['prev', 'next']);
    expect(f.of('key').every((m) => Object.keys(m).sort().join() === '__rikai,key,type')).toBe(true);
  });

  test('ほかのキー（↑ ↓ Home End PageUp PageDown Space Enter Tab 文字）は、送らず、`preventDefault` もしない', async () => {
    const f = await mk(KEYDECK);
    for (const key of [
      'ArrowUp',
      'ArrowDown',
      'Home',
      'End',
      'PageUp',
      'PageDown',
      ' ',
      'Enter',
      'Tab',
      'a',
      'Left',
      'Right',
    ]) {
      f.advance(100);
      expect(dispatchTrustedKey(body(f), { key }), key).toBe(false);
    }
    expect(f.of('key')).toHaveLength(0);
  });

  test.each([
    ['Shift', { shiftKey: true }],
    ['Ctrl', { ctrlKey: true }],
    ['Alt', { altKey: true }],
    ['Meta', { metaKey: true }],
    ['変換中（isComposing）', { isComposing: true }],
    ['変換中（keyCode 229）', { keyCode: 229 }],
  ] as const)('%s：送らない・`preventDefault` しない', async (_n, extra) => {
    const f = await mk(KEYDECK);
    expect(dispatchTrustedKey(body(f), { key: 'ArrowRight', ...extra })).toBe(false);
    expect(f.of('key')).toHaveLength(0);
  });

  test.each([
    ['input', '#in'],
    ['textarea', '#ta'],
    ['select', '#se'],
    ['contenteditable', '#ce'],
    ['role=slider', '#sl'],
    ['role の先頭の語・大文字（`Slider  button`）', '#sl2'],
    ['role=tab', '#tb'],
    ['video', '#vd'],
  ])('%s にフォーカスがある（そこから届く）：送らない・`preventDefault` しない（標準を優先）', async (_n, sel) => {
    const f = await mk(KEYDECK);
    const el = f.win.document.querySelector(sel) as HTMLElement;
    expect(dispatchTrustedKey(el, { key: 'ArrowLeft' })).toBe(false);
    expect(f.of('key')).toHaveLength(0);
  });

  test('ボタンにフォーカスがあるとき（← → の標準がない）は、送る', async () => {
    const f = await mk(KEYDECK);
    dispatchTrustedKey(f.win.document.getElementById('bt') as HTMLElement, { key: 'ArrowRight' });
    expect(keys(f)).toEqual(['next']);
  });

  test('ほかの処理が `preventDefault` した（資料の JS が、自分で ← → を使った）ときは、送らない：バブリングで受ける', async () => {
    const f = await mk(KEYDECK);
    f.win.document.getElementById('bt')?.addEventListener('keydown', (e) => e.preventDefault());
    dispatchTrustedKey(f.win.document.getElementById('bt') as HTMLElement, { key: 'ArrowRight' });
    expect(f.of('key')).toHaveLength(0);
  });

  test('資料の JS が作ったキー（`isTrusted` が偽）は、送らない', async () => {
    const f = await mk(KEYDECK);
    body(f).dispatchEvent(new f.win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(f.of('key')).toHaveLength(0);
  });

  test('文字を選んでいる（範囲のある選択）ときは、送らず、`preventDefault` もしない（選択を動かす標準を残す）。選択を解くと、また送る。カーソルだけ（折りたたんだ選択）は、送る', async () => {
    const f = await mk(KEYDECK);
    const p = f.win.document.querySelector('p') as HTMLElement;
    const range = f.win.document.createRange();
    range.selectNodeContents(p);
    const sel = f.win.getSelection() as Selection;
    sel.removeAllRanges();
    sel.addRange(range);
    expect(dispatchTrustedKey(body(f), { key: 'ArrowRight' })).toBe(false);
    expect(f.of('key')).toHaveLength(0);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    f.advance(100);
    expect(dispatchTrustedKey(body(f), { key: 'ArrowRight' })).toBe(true);
    expect(keys(f)).toEqual(['next']);
  });

  test('頻度：続けて押しても 50ms に 1 回まで。押しっぱなし（`repeat`）は 200ms に 1 回まで（捨てた回も `preventDefault` する：横スクロールさせない）', async () => {
    const f = await mk(KEYDECK);
    expect(dispatchTrustedKey(body(f), { key: 'ArrowRight' })).toBe(true);
    expect(dispatchTrustedKey(body(f), { key: 'ArrowRight' })).toBe(true); // 同じ時刻：捨てる
    expect(f.of('key')).toHaveLength(1);
    f.advance(60);
    dispatchTrustedKey(body(f), { key: 'ArrowRight' });
    expect(f.of('key')).toHaveLength(2);
    f.advance(100);
    expect(dispatchTrustedKey(body(f), { key: 'ArrowRight', repeat: true })).toBe(true); // 160ms：まだ
    expect(f.of('key')).toHaveLength(2);
    f.advance(110);
    dispatchTrustedKey(body(f), { key: 'ArrowRight', repeat: true }); // 前に送ってから 210ms
    expect(f.of('key')).toHaveLength(3);
  });

  test('スライドが 0 枚（検出できない）のときは、送らず、`preventDefault` もしない', async () => {
    const f = await mk('<main><p>スライドなし</p></main>');
    expect(dispatchTrustedKey(body(f), { key: 'ArrowRight' })).toBe(false);
    expect(f.of('key')).toHaveLength(0);
  });

  test('deck でない枠は、キーを何も送らず、`preventDefault` もしない（足さない）', async () => {
    const f = await mk(KEYDECK, false);
    expect(dispatchTrustedKey(body(f), { key: 'ArrowRight' })).toBe(false);
    expect(f.of('key')).toHaveLength(0);
  });
});

/** jsdom には、レイアウトがない：文字のない（矩形が空の）スライドとして、`full-text` を動かす（`Range.getClientRects` を、空にする：橋が、組み込みを退避する前に） */
const noRects = (win: Win): void => {
  win.Range.prototype.getClientRects = (() => []) as never;
};

describe('縮小図（`thumb-req` → `slide-thumb`）：生きている DOM に足すのは、現在のスライドの印の付け替えと戻しだけ', () => {
  const req = (f: Awaited<ReturnType<typeof mk>>, id: unknown, slide: unknown, size: unknown = 'thumb'): void =>
    f.toBridge({ __rikai: 1, type: 'thumb-req', id, slide, size });

  /** DOM の変更を、すべて記録する（属性名・子の追加／削除・文字の変更） */
  function watch(f: Awaited<ReturnType<typeof mk>>): () => { attrs: string[]; structural: number } {
    const log: MutationRecord[] = [];
    const mo = new f.win.MutationObserver((l) => void log.push(...l));
    mo.observe(f.win.document, { attributes: true, childList: true, subtree: true, characterData: true });
    return () => {
      log.push(...mo.takeRecords());
      mo.disconnect();
      return {
        attrs: [...new Set(log.filter((r) => r.type === 'attributes').map((r) => r.attributeName as string))],
        structural: log.filter((r) => r.type !== 'attributes').length,
      };
    };
  }

  test('別のスライドを撮る：同期の中で `data-rk-cur` を付け替え、戻す。終わったあと、現在のスライドは元のまま（常に 1 つ）。変わった属性は `data-rk-cur` だけ・子・文字の変更は 0', async () => {
    const f = await mk(DECK3);
    expect(f.curId()).toBe('a');
    const done = watch(f);
    req(f, 's12', 2);
    expect(f.curId()).toBe('a'); // 戻っている（描画を挟まない：同じタスクの中）
    expect(f.marked()).toBe(1);
    const m = done();
    expect(m.attrs).toEqual(['data-rk-cur']); // 付け替えは、確かに起きた
    expect(m.structural).toBe(0);
    // 撮れなかった（jsdom は、画像を読み込まない）：時間（THUMB_GIVE_UP_MS）が来たら、png: null で答える（失敗を、成功に見せない）
    expect(f.of('slide-thumb')).toHaveLength(0);
    f.advance(2000);
    expect(f.of('slide-thumb')).toEqual([{ __rikai: 1, type: 'slide-thumb', id: 's12', slide: 2, png: null }]);
  });

  test('現在のスライドを撮る：印は動かさない（付け替えなし）。`slide-thumb` の形は、親の検査 `parseSlideThumb` を通る', async () => {
    const f = await mk(DECK3);
    const done = watch(f);
    req(f, 's7', 0);
    expect(done()).toEqual({ attrs: [], structural: 0 });
    f.advance(2000);
    const { doc, slides } = f.parsed();
    expect(doc && slides).toBeTruthy();
    const { parseSlideThumb } = await import('../../src/shared/htmlpage-bridge');
    expect(parseSlideThumb(f.of('slide-thumb')[0], 's7', slides as NonNullable<typeof slides>, 'thumb')).toEqual({
      id: 's7',
      slide: 0,
      png: null,
    });
  });

  test('要素が多すぎるスライド（1500 超）：撮らずに、すぐ `png: null`。印の付け替えも、しない', async () => {
    const heavy = `<main>${slide(1, 'id="a"')}<section class="slide" id="h"><div>${'<i></i>'.repeat(1600)}</div></section></main>`;
    const f = await mk(heavy);
    const done = watch(f);
    req(f, 's3', 1);
    f.advance(10);
    expect(f.of('slide-thumb')).toEqual([{ __rikai: 1, type: 'slide-thumb', id: 's3', slide: 1, png: null }]);
    expect(f.curId()).toBe('a');
    expect(done().structural).toBe(0);
  });

  test('不正な要求は、答えない・触らない：id の形・`slide` の範囲・整数でない・親でない窓から・deck でない枠', async () => {
    const f = await mk(DECK3);
    const done = watch(f);
    for (const [id, s] of [
      ['x1', 0],
      ['s', 0],
      ['s12345678901', 0],
      [5, 0],
      ['s1', -1],
      ['s1', 3],
      ['s1', 1.5],
      ['s1', '1'],
      ['s1', Number.NaN],
    ] as const)
      req(f, id, s);
    f.toBridge({ __rikai: 1, type: 'thumb-req', id: 's1', slide: 1, size: 'thumb' }, {}); // 親でない窓
    f.advance(2000);
    expect(f.of('slide-thumb')).toHaveLength(0);
    expect(done()).toEqual({ attrs: [], structural: 0 });
    const plain = await mk(DECK3, false);
    req(plain, 's1', 1);
    plain.advance(2000);
    expect(plain.of('slide-thumb')).toHaveLength(0);
    expect(plain.marked()).toBe(0);
  });

  test('`size`：`thumb`・`full-text` だけ（`full` も、答えない）。ない・知らない値・型違い（`__proto__`・`toString`・配列・大文字）の要求は、答えない・触らない', async () => {
    const f = await mk(DECK3);
    const done = watch(f);
    f.toBridge({ __rikai: 1, type: 'thumb-req', id: 's1', slide: 1 }); // size なし
    for (const size of [
      null,
      'FULL',
      'full',
      'full ',
      'FULL-TEXT',
      'full-text ',
      'large',
      'constructor',
      '__proto__',
      ['full-text'],
      { toString: () => 'full-text' },
      1,
      true,
    ])
      req(f, 's1', 1, size);
    f.advance(10_000);
    expect(f.of('slide-thumb')).toHaveLength(0);
    expect(done()).toEqual({ attrs: [], structural: 0 });
  });

  test('`full-text`：別のスライドは、同期の中で `data-rk-cur` を付け替え、戻す（見ている位置は変えない）。撮れなければ（jsdom は画像を読まない）、9 秒（THUMB_FULL_GIVE_UP_MS）で `png: null`。`thumb` の 1.8 秒では、答えない', async () => {
    const f = await mk(DECK3, true, '', noRects);
    expect(f.curId()).toBe('a');
    const done = watch(f);
    req(f, 's21', 2, 'full-text');
    expect(f.curId()).toBe('a'); // 戻っている
    expect(f.marked()).toBe(1);
    const m = done();
    expect(m.attrs).toEqual(['data-rk-cur']);
    expect(m.structural).toBe(0);
    f.advance(2000);
    expect(f.of('slide-thumb')).toHaveLength(0); // 縮小図の時間（1.8 秒）では、諦めない
    f.advance(7500);
    expect(f.of('slide-thumb')).toEqual([
      { __rikai: 1, type: 'slide-thumb', id: 's21', slide: 2, png: null, runs: null },
    ]);
  });

  test('`full-text` の SVG は、1920×1080 の等倍（`thumb` は 480×270 で、viewBox は 1920×1080）', async () => {
    const f = await mk(DECK3, true, '', noRects);
    const shown: string[] = [];
    const proto = f.win.HTMLImageElement.prototype;
    const orig = Object.getOwnPropertyDescriptor(proto, 'src') as PropertyDescriptor;
    Object.defineProperty(proto, 'src', {
      ...orig,
      set(v: string) {
        shown.push(decodeURIComponent(v.replace(/^data:image\/svg\+xml;charset=utf-8,/, '')));
      },
    });
    req(f, 's1', 0, 'thumb');
    f.advance(2000);
    req(f, 's2', 0, 'full-text');
    expect(shown).toHaveLength(2);
    expect(shown[0]).toMatch(/^<svg [^>]*width="480" height="270" viewBox="0 0 1920 1080"/);
    expect(shown[1]).toMatch(/^<svg [^>]*width="1920" height="1080" viewBox="0 0 1920 1080"/);
  });

  test('PNG にする大きさ：`thumb` は 480×270（上限を超えたら半分の 240×135 で 1 度だけ撮り直す）・`full-text` は 1920×1080 の 1 度だけ（半分にしない・上限を超えたら `png: null`）。上限以内なら、その PNG をそのまま返す', async () => {
    const f = await mk(DECK3, true, '', noRects);
    const w = f.win;
    // jsdom は、画像を読まず・canvas も描かない：読み込みの成功・描画・PNG の文字列を、作り物にする
    const imgSrc = Object.getOwnPropertyDescriptor(w.HTMLImageElement.prototype, 'src') as PropertyDescriptor;
    Object.defineProperty(w.HTMLImageElement.prototype, 'src', {
      ...imgSrc,
      set(this: HTMLImageElement) {
        queueMicrotask(() => this.onload?.(new w.Event('load')));
      },
    });
    const dims: Array<[number, number]> = [];
    let make = (_w: number): string => '';
    w.HTMLCanvasElement.prototype.getContext = (() => ({ drawImage() {} })) as never;
    w.HTMLCanvasElement.prototype.toDataURL = function (this: HTMLCanvasElement) {
      dims.push([this.width, this.height]);
      return make(this.width);
    };
    const png = (n: number): string => `data:image/png;base64,${'A'.repeat(n)}`;
    const flush = async (): Promise<void> => {
      for (let i = 0; i < 5; i++) await Promise.resolve();
    };
    const lastPng = (): unknown => f.of('slide-thumb').at(-1)?.png;
    const { SLIDE_FULL_CHARS, SLIDE_THUMB_CHARS } = await import('../../src/shared/slides');

    make = () => png(100);
    req(f, 's1', 0, 'thumb');
    await flush();
    expect(dims).toEqual([[480, 270]]);
    expect(lastPng()).toBe(png(100));

    dims.length = 0;
    make = (cw) => png(cw === 480 ? SLIDE_THUMB_CHARS + 1 : 100); // 上限超え → 半分で、もう 1 度
    req(f, 's2', 0, 'thumb');
    await flush();
    expect(dims).toEqual([
      [480, 270],
      [240, 135],
    ]);
    expect(lastPng()).toBe(png(100));

    dims.length = 0;
    make = () => png(SLIDE_FULL_CHARS - 'data:image/png;base64,'.length); // ちょうど上限
    req(f, 's3', 0, 'full-text');
    await flush();
    expect(dims).toEqual([[1920, 1080]]);
    expect(String(lastPng()).length).toBe(SLIDE_FULL_CHARS);

    dims.length = 0;
    make = () => png(SLIDE_FULL_CHARS); // 上限超え：半分にしない（1 度だけ）・null
    req(f, 's4', 0, 'full-text');
    await flush();
    expect(dims).toEqual([[1920, 1080]]);
    expect(lastPng()).toBeNull();
  });

  test('撮っている最中の次の要求は、すぐ `png: null`（同時に 1 つ）。最初の要求の応答は、その後に届く', async () => {
    const f = await mk(DECK3);
    req(f, 's1', 1);
    req(f, 's2', 2);
    expect(f.of('slide-thumb')).toEqual([{ __rikai: 1, type: 'slide-thumb', id: 's2', slide: 2, png: null }]);
    f.advance(2000);
    expect(f.of('slide-thumb').map((m) => m.id)).toEqual(['s2', 's1']);
  });
});

describe('文字の実行（`thumb-req` の `size: "full-text"`：PowerPoint の書き出し）', () => {
  const req = (f: Awaited<ReturnType<typeof mk>>, id: string, slide: number, size: string): void =>
    f.toBridge({ __rikai: 1, type: 'thumb-req', id, slide, size });
  const flush = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  const png = `data:image/png;base64,${'A'.repeat(100)}`;
  const INSTALLED = ['Hiragino Sans', 'Menlo']; // 作り物の「入っている書体」
  const CH = 10; // 作り物のレイアウト：1 行 10 字（`layout({ ch })` で変える）・1 字 20px 幅・行の高さ 10px・行の間隔 12px・テキストノードごとに縦の位置を 100px ずつずらす（8 つで一巡：舞台の中に収める）
  /**
   * jsdom にはレイアウトがない：Range の矩形を、作り物にする（テキストノードごとに、縦の位置を変え、`data-w` の字数で折り返す）。実際の矩形・行の分け・書体・色は、実際の Chrome（`e2e/slide-pptx-text.spec.ts`）で確かめる。
   * 画像にする部分（読み込み・canvas）も、作り物にする
   */
  const layout =
    (opts: { ch?: number } = {}) =>
    (win: Win): void => {
      const ch = opts.ch ?? CH;
      const rect = (l: number, t: number, w: number, h: number) => ({
        left: l,
        top: t,
        right: l + w,
        bottom: t + h,
        width: w,
        height: h,
        x: l,
        y: t,
      });
      const nodes: Node[] = [];
      win.Range.prototype.getClientRects = function (this: Range) {
        const tn = this.startContainer;
        if (!nodes.includes(tn)) nodes.push(tn);
        const y0 = 100 + 100 * (nodes.indexOf(tn) % 8);
        const lines = new Map<number, [number, number]>();
        for (let i = this.startOffset; i < this.endOffset; i++) {
          const line = Math.floor(i / ch);
          const col = i % ch;
          const cur = lines.get(line);
          lines.set(line, cur ? [cur[0], col + 1] : [col, col + 1]);
        }
        const out = [...lines].map(([line, [a, b]]) => rect(100 + 20 * a, y0 + 12 * line, 20 * (b - a), 10));
        return Object.assign(out, { item: (i: number) => out[i] }) as unknown as DOMRectList;
      };
      const imgSrc = Object.getOwnPropertyDescriptor(win.HTMLImageElement.prototype, 'src') as PropertyDescriptor;
      Object.defineProperty(win.HTMLImageElement.prototype, 'src', {
        ...imgSrc,
        set(this: HTMLImageElement) {
          queueMicrotask(() => this.onload?.(new win.Event('load')));
        },
      });
      // canvas：描画は作り物・書体の有無（`measureText`）は、「入っている書体」の一覧にある名前のときだけ、幅が違う（総称だけのときと）
      win.HTMLCanvasElement.prototype.getContext = (() => {
        const ctx = {
          font: '',
          fillStyle: '#000000',
          drawImage() {},
          measureText() {
            return { width: INSTALLED.some((n) => ctx.font.includes(`"${n}"`)) ? 777 : 100 };
          },
        };
        return ctx;
      }) as never;
      win.HTMLCanvasElement.prototype.toDataURL = () => png;
    };
  const SLIDE = `<main>
    <section class="slide" id="a" data-title="一枚目">
      <h2 style="font-size:60px;color:#ff0000;font-weight:700;text-align:center;font-family:-apple-system,BlinkMacSystemFont,'Hiragino Sans','Noto Sans JP',sans-serif">見出し</h2>
      <p style="font-size:40px;color:#102030;font-style:italic;letter-spacing:2px;font-family:ui-monospace,monospace">十二三四五六七八九十一二三四五六七八九</p>
      <p style="font-size:30px;color:#000000">  Hello,   <b style="font-weight:700">world</b>  &amp; &lt;b&gt; </p>
      <aside class="notes" style="font-size:30px">解説は入れない</aside>
      <div style="display:none;font-size:30px">隠す</div>
      <div style="opacity:0;font-size:30px">透明</div>
      <div style="visibility:hidden;font-size:30px">不可視</div>
      <script style="font-size:30px">var x = 1;</script>
      <style style="font-size:30px">p{}</style>
    </section>
    <section class="slide" id="b"><h2 style="font-size:60px">二枚目</h2></section></main>`;
  const runsOf = async (
    slide = 0,
    body = SLIDE,
    size = 'full-text',
    ch = CH,
  ): Promise<{ f: Awaited<ReturnType<typeof mk>>; msg: Record<string, unknown> | undefined }> => {
    const f = await mk(body, true, '', layout({ ch }));
    req(f, 's1', slide, size);
    await flush();
    return { f, msg: f.of('slide-thumb').at(-1) };
  };

  test('現在のスライドの文字が、表示上の 1 行ごとに入る：折り返し（10 字ごと）・太さ・斜体・字間・色・揃え・書体（擬似名と総称を除く）・空白を詰める。見えない・解説・script・style は入らない', async () => {
    const { f, msg } = await runsOf();
    const runs = msg?.runs as Array<Record<string, unknown>>;
    expect(msg?.png).toBe(png);
    expect(runs.map((r) => r.t)).toEqual([
      '見出し',
      '十二三四五六七八九十',
      '一二三四五六七八九',
      'Hello, world & <b>'.slice(0, 6),
      'world',
      '& <b>',
    ]);
    const h = runs[0] as Record<string, unknown>;
    expect(h).toMatchObject({
      x: 100,
      y: 100,
      w: 60,
      h: 10,
      fs: 60,
      fw: 700,
      it: false,
      ff: 'Hiragino Sans',
      al: 'c',
      ul: false,
      ls: 0,
    });
    expect(['#ff0000', '#FF0000']).toContain(h.c);
    const code = runs[1] as Record<string, unknown>;
    expect(code).toMatchObject({ x: 100, w: 200, fs: 40, fw: 400, it: true, ff: 'monospace', al: 'l', ls: 2 });
    expect(runs[1]?.y).toBe(200);
    expect(runs[2]?.y).toBe(212); // 折り返した 2 行目
    expect(runs[2]).toMatchObject({ x: 100, w: 180 });
    // 応答は、親の検査（`parseSlideThumb`）を通る
    const doc = f.parsed();
    const parsed = parseSlideThumb(msg, 's1', doc.slides as NonNullable<typeof doc.slides>, 'full-text');
    expect(parsed?.runs?.length).toBe(runs.length);
  });

  test('書体：実際に使える（入っている）先頭の、総称でない名前。入っていない SF Mono の次の Menlo を選ぶ（画面で描かれた書体）。どれも入っていなければ、総称の目印', async () => {
    const p = (ff: string, t: string): string => `<p style="font-size:30px;font-family:${ff}">${t}</p>`;
    const body = `<main><section class="slide" id="a">${p('ui-monospace,&quot;SF Mono&quot;,Menlo,Consolas,monospace', '甲')}${p('&quot;Nope One&quot;,&quot;Nope Two&quot;,monospace', '乙')}${p('Nope,serif', '丙')}${p('Nope,sans-serif', '丁')}${p('&quot;Hiragino Sans&quot;,Menlo', '戊')}</section></main>`;
    const { msg } = await runsOf(0, body);
    expect(((msg?.runs ?? []) as Array<{ ff: string }>).map((r) => r.ff)).toEqual([
      'Menlo',
      'monospace',
      'serif',
      '',
      'Hiragino Sans',
    ]);
  });

  test('回転・縦書きの文字は、実行にしない（画像のまま：複製で透明にしない）。回転のない文字は、これまでどおり', async () => {
    const shown: string[] = [];
    const body = `<main><section class="slide" id="a"><p style="font-size:30px">横</p><p id="rot" style="font-size:30px;transform:matrix(0,-1,1,0,0,0)">回転</p><div style="transform:matrix(0.7,0.7,-0.7,0.7,0,0)"><p style="font-size:30px">傾き</p></div><div style="transform:matrix(2,0,0,2,0,0)"><p style="font-size:30px">拡大</p></div><p id="vert" style="font-size:30px;writing-mode:vertical-rl">縦</p></section></main>`;
    const f = await mk(body, true, '', (w) => {
      layout()(w);
      const proto = w.HTMLImageElement.prototype;
      const orig = Object.getOwnPropertyDescriptor(proto, 'src') as PropertyDescriptor;
      Object.defineProperty(proto, 'src', {
        ...orig,
        set(this: HTMLImageElement, v: string) {
          shown.push(decodeURIComponent(v.replace(/^data:image\/svg\+xml;charset=utf-8,/, '')));
          orig.set?.call(this, v);
        },
      });
    });
    req(f, 's1', 0, 'full-text');
    await flush();
    const runs = (f.of('slide-thumb').at(-1)?.runs ?? []) as Array<{ t: string; fs: number }>;
    expect(runs.map((r) => r.t)).toEqual(['横', '拡大']);
    expect(runs.map((r) => r.fs)).toEqual([30, 60]); // 軸に沿った拡大（2 倍）は、文字の大きさに掛ける
    const svg = shown[0] ?? '';
    // 回転・傾き・縦書きの `p` は、文字を透明にしない
    const style = (id: string): string => new RegExp(`<p[^>]*id="${id}"[^>]*style="([^"]*)"`).exec(svg)?.[1] ?? '';
    expect(style('rot')).not.toBe('');
    expect(style('rot')).not.toContain('color:transparent');
    expect(style('vert')).not.toContain('color:transparent');
    expect(svg).toContain('color:transparent!important');
  });

  test('`thumb` の応答は、`runs` を持たない（いままでの形のまま）。`full-text` で撮れなければ `png: null`・`runs: null`', async () => {
    const { msg } = await runsOf(0, SLIDE, 'thumb');
    expect(Object.keys(msg ?? {})).toEqual(['__rikai', 'type', 'id', 'slide', 'png']);
    const f = await mk(DECK3, true, '', noRects); // 画像は、読み込まれない（jsdom）→ 9 秒で諦める
    req(f, 's1', 0, 'full-text');
    f.advance(9500);
    expect(f.of('slide-thumb')).toEqual([
      { __rikai: 1, type: 'slide-thumb', id: 's1', slide: 0, png: null, runs: null },
    ]);
  });

  test('撮っている最中の次の要求は、すぐ `png: null`・`runs: null`（`full-text` のとき）', async () => {
    const f = await mk(DECK3, true, '', layout());
    req(f, 's1', 0, 'full-text');
    req(f, 's2', 1, 'full-text');
    expect(f.of('slide-thumb')).toEqual([
      { __rikai: 1, type: 'slide-thumb', id: 's2', slide: 1, png: null, runs: null },
    ]);
  });

  test('画像に撮る複製は、文字を透明にする（color・text-fill・影・線・下線）・リストの印は残す（`--rk-mc`）。縮小図（`thumb`）の複製は、いままでどおり（透明にしない）。見ている窓の文書は、変えない（付け替えの属性だけ）', async () => {
    const shown: string[] = [];
    const body = `<main><section class="slide" id="a"><ul style="font-size:30px;color:#123456"><li style="display:list-item;color:#123456">項目</li></ul><svg><text x="1" y="2" style="fill:#f00">図</text></svg></section><section class="slide" id="b"><p style="font-size:30px">二</p></section></main>`;
    const f = await mk(body, true, '', (w) => {
      layout()(w);
      const proto = w.HTMLImageElement.prototype;
      const orig = Object.getOwnPropertyDescriptor(proto, 'src') as PropertyDescriptor;
      Object.defineProperty(proto, 'src', {
        ...orig,
        set(this: HTMLImageElement, v: string) {
          shown.push(decodeURIComponent(v.replace(/^data:image\/svg\+xml;charset=utf-8,/, '')));
          orig.set?.call(this, v);
        },
      });
    });
    const before = f.win.document.body.innerHTML;
    req(f, 's1', 0, 'thumb');
    await flush();
    req(f, 's2', 0, 'full-text');
    await flush();
    expect(shown).toHaveLength(2);
    const [plain, text] = shown as [string, string];
    expect(plain).not.toContain('transparent');
    expect(plain).not.toContain('--rk-mc');
    expect(text).toMatch(/[;"]color:transparent!important/); // `text-decoration-color` の一部ではなく、`color` そのもの
    expect(text).toContain('-webkit-text-fill-color:currentcolor!important');
    expect(text).toContain('text-shadow:none!important');
    expect(text).toContain('text-decoration-color:transparent!important');
    expect(text).toContain('fill:transparent!important;stroke:none!important'); // SVG の text
    expect(text).toContain('::marker{color:var(--rk-mc,transparent)!important}');
    expect(f.win.document.body.innerHTML).toBe(before);
  });

  test('上限：行が 800 を超える・1 行が 300 字を超える・合計が 60,000 字を超える・入れ子が深すぎる は、撮れなかった（`png: null`・`runs: null`）。上限ちょうどは通る', async () => {
    const sec = (inner: string): string => `<main><section class="slide" id="a">${inner}</section></main>`;
    const p = (t: string): string => `<p style="font-size:10px">${t}</p>`;
    const many = (n: number): string => sec(Array.from({ length: n }, () => p('あ')).join(''));
    const lines = (n: number, len: number): string =>
      sec(Array.from({ length: n }, () => p('あ'.repeat(len))).join(''));
    const deep = (n: number): string => sec(`${'<div style="font-size:10px">'.repeat(n)}あ${'</div>'.repeat(n)}`);
    // 1 行 1000 字までを 1 行にする作り物（`ch` を大きく）：1 つの `p` が 1 つの実行
    const n1 = async (body: string, ch = 1000): Promise<number | null> => {
      const msg = (await runsOf(0, body, 'full-text', ch)).msg;
      return Array.isArray(msg?.runs) ? msg.runs.length : null; // 撮れなかった（`png: null`・`runs: null`）は null
    };
    expect(await n1(many(801))).toBeNull();
    expect(await n1(many(800))).toBe(800);
    expect(await n1(lines(1, 301))).toBeNull();
    expect(await n1(lines(1, 300))).toBe(1);
    expect(await n1(lines(201, 300))).toBeNull(); // 60,300 字
    expect(await n1(lines(200, 300))).toBe(200); // 60,000 字ちょうど
    expect(await n1(deep(230))).toBeNull();
    expect(await n1(deep(150))).toBe(1);
    // 折り返しの行も、行ごとに数える（10 字ずつ 31 行：どの行も 300 字以内）
    expect(await n1(lines(1, CH * 31), CH)).toBe(31);
  });

  test('文字が 1 つもないスライドは、`runs: []`（画像だけ）。別のスライド（現在でない）も、文字が取れる（付け替えの間に集める）', async () => {
    const { msg, f } = await runsOf(1, SLIDE);
    expect(((msg?.runs ?? []) as Array<{ t: string }>).map((r) => r.t)).toEqual(['二枚目']);
    expect(f.curId()).toBe('a');
    const empty = await runsOf(0, '<main><section class="slide" id="a"><img alt=""></section></main>');
    expect(empty.msg?.runs).toEqual([]);
  });
});

describe('静止したスライド：橋は、現在のスライドの印（`data-rk-cur`）のほかに、何も付けない。文字の索引を壊さない（設計書 §5.8）', () => {
  /** 資料に残っている `data-step`・`data-anim` などは、ただの属性（無視される） */
  const LEGACY = `<main>
<section class="slide" id="a"><h2>一枚目</h2>
  <p id="s1" data-step="1" data-anim="zoom" data-delay="200">一段目</p>
  <p id="s2" data-step="2" data-anim="count-up" data-to="128">128</p>
</section>
<section class="slide" id="b" data-no-anim><h2>二枚目</h2><ul data-anim="stagger"><li>あ</li><li>い</li></ul></section>
<section class="slide" id="c"><h2>三枚目</h2><svg><path d="M0 0L10 10" data-step="1" data-anim="draw" pathLength="1"/></svg></section>
</main>`;

  /** DOM の属性の名前を、すべて数える（`style` を含む） */
  const attrNames = (f: Awaited<ReturnType<typeof mk>>): string[] => {
    const names = new Set<string>();
    for (const el of f.win.document.querySelectorAll('*')) for (const a of el.getAttributeNames()) names.add(a);
    return [...names].sort();
  };

  test('`data-step`・`data-anim` を持つ資料でも、`goto` を繰り返して付くのは `data-rk-cur` だけ（`data-rk-hide`・`data-rk-in`・`data-rk-tr`・`data-rk-pulse`・`style` を付けない）。資料の属性は、そのまま', async () => {
    const f = await mk(LEGACY);
    const before = attrNames(f);
    const log: MutationRecord[] = [];
    const mo = new f.win.MutationObserver((l) => void log.push(...l));
    mo.observe(f.win.document, { attributes: true, subtree: true, childList: true, characterData: true });
    for (const s of [1, 2, 0, 2, 1, 0, 0, 2]) {
      f.goto(s);
      f.advance(300);
      expect(f.marked()).toBe(1); // 現在のスライドの印は、常に 1 つ
    }
    log.push(...mo.takeRecords());
    mo.disconnect();
    expect(log.filter((r) => r.type !== 'attributes')).toHaveLength(0); // 要素・文字の追加は、ない
    const changed = new Set(log.map((r) => r.attributeName));
    expect([...changed]).toEqual(['data-rk-cur']);
    for (const bad of [
      'data-rk-hide',
      'data-rk-in',
      'data-rk-tr',
      'data-rk-pulse',
      'data-rk-motion',
      'data-rk-tr-kind',
    ])
      expect(attrNames(f), bad).not.toContain(bad);
    expect(attrNames(f)).toEqual(before);
    // 最初から全部が見える：隠す印も、段階も、ない（資料の属性は、そのまま残っている）
    expect(f.win.document.getElementById('s2')?.getAttribute('data-step')).toBe('2');
    expect(f.win.document.querySelectorAll('[data-step]')).toHaveLength(3);
    expect(f.win.document.querySelector('[data-rk-hide]')).toBeNull();
  });

  test('`goto` の前後で、`page-doc` の `text`・`rev`・`slides` が同じ（新しい `page-doc` を送らない）。DOM に、要素・文字を足さない。余計なキー（古い `step`）は、無視される', async () => {
    const f = await mk(LEGACY);
    const doc = () => f.parsed().doc;
    const before = {
      text: doc()?.text,
      rev: f.of('page-doc').at(-1)?.rev,
      docs: f.of('page-doc').length,
      body: f.win.document.body.textContent,
      elements: f.win.document.getElementsByTagName('*').length,
      slides: JSON.stringify(f.of('slides').at(-1)?.items),
    };
    for (const s of [1, 2, 0, 2, 1, 0]) {
      f.goto(s);
      f.advance(200);
    }
    // 古い形の `goto`（`step` つき）：`slide`・`rev` が正しければ、動く（余計なキーは、橋は検査しない）
    f.toBridge({ __rikai: 1, type: 'goto', rev: before.rev, slide: 2, step: 3 });
    f.advance(200);
    expect(f.curId()).toBe('c');
    f.advance(5000);
    expect(f.of('page-doc')).toHaveLength(before.docs);
    expect(f.of('page-doc').at(-1)?.rev).toBe(before.rev);
    expect(doc()?.text).toBe(before.text);
    expect(f.win.document.body.textContent).toBe(before.body);
    expect(f.win.document.getElementsByTagName('*').length).toBe(before.elements);
    expect(JSON.stringify(f.of('slides').at(-1)?.items)).toBe(before.slides);
    // 隠れたスライドの文字も、文字の索引に入っている（隠れた文字も含める規則）
    expect(before.text).toContain('二枚目');
    expect(before.text).toContain('一段目');
  });

  test('消えたメッセージ（`fx`・`pulse`）は、届いても、何も起きない：DOM の変更なし・返信なし', async () => {
    const f = await mk(LEGACY);
    const sent = f.posts.length;
    const mo = new f.win.MutationObserver(() => {});
    mo.observe(f.win.document, { attributes: true, subtree: true, childList: true, characterData: true });
    const rev = f.of('page-doc').at(-1)?.rev;
    f.toBridge({ __rikai: 1, type: 'fx', motion: 'calm', transition: 'zoom' });
    f.toBridge({ __rikai: 1, type: 'pulse', rev, k: 'blk', id: 'f0' });
    f.advance(3000);
    expect(mo.takeRecords()).toHaveLength(0);
    mo.disconnect();
    expect(f.posts.length).toBe(sent);
  });
});
