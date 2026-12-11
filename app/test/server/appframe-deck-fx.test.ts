// スライド表示（F73）の動き（SL4）：段階表示・入場・切り替え・`fx`・`pulse`。**本物の橋のスクリプトを、jsdom の窓の中で動かす**（`appframe-deck-bridge.test.ts` と同じ作り：タイマー・時計は、試験が進める。親の窓は、`postMessage` を記録するだけ）。
// 確かめること：`data-step` の数え方（1〜50・最大が `steps`）・`data-rk-hide` の付け外し・入場の印（`data-rk-in`：既定 `fade-up`・知らない値は `fade-up`・`count-up`・`draw`・`stagger`）と、`animationend`／時間での後始末・
// 戻るときは動かさない・`data-no-anim`・`fx`（`none`・`calm`・不正な値は無視）・切り替えの向き（`data-rk-tr`）・`pulse`（対象の検査・見えない要素は光らせない）・
// **文字の索引を壊さない**（段階・入場・切り替え・`pulse` の前後で、`page-doc` の `text`・`rev` が同じ：設計書 §5.8）・敵対的な入力。実際のレイアウト・`checkVisibility`・実際の動きは、実際の Chrome（`e2e/slide-fx.spec.ts`）。
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, test } from 'vitest';
import { pageBridgeSource } from '../../src/server/appframe-page-bridge';
import { type PageDoc, parsePageDoc, parseSlideState, parseSlides } from '../../src/shared/htmlpage-bridge';

type Win = Window & typeof globalThis & { eval(s: string): unknown };
const doms: JSDOM[] = [];
afterEach(() => {
  for (const d of doms.splice(0)) d.window.close();
});

async function mk(body: string, deck = true, pre?: (win: Win) => void) {
  const dom = new JSDOM(`<!doctype html><html><head></head><body>${body}</body></html>`, {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  doms.push(dom);
  const win = dom.window as unknown as Win;
  await new Promise<void>((r) => win.addEventListener('load', () => r()));
  const posts: Record<string, unknown>[] = [];
  (win as unknown as Record<string, unknown>).__sink = (data: Record<string, unknown>) => void posts.push(data);
  const parent = win.eval('({postMessage:function(d,t){window.__sink(d,t);}})') as Window;
  Object.defineProperty(win, 'parent', { value: parent, configurable: true });
  let now = 1_000_000;
  const timers: { at: number; fn: () => void }[] = [];
  (win as unknown as Record<string, unknown>).setTimeout = (fn: () => void, ms: number) => {
    timers.push({ at: now + Math.max(0, ms || 0), fn });
    return timers.length;
  };
  (win as unknown as Record<string, unknown>).Date = { now: () => now };
  pre?.(win);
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
  const of = (type: string): Record<string, unknown>[] => posts.filter((p) => p.type === type);
  const toBridge = (data: unknown, source: unknown = parent): void => {
    const ev = new win.MessageEvent('message', { data });
    Object.defineProperty(ev, 'source', { value: source });
    win.dispatchEvent(ev);
  };
  const rev = (): number => of('page-doc').at(-1)?.rev as number;
  const goto = (slide: number, step: number, r?: number): void =>
    toBridge({ __rikai: 1, type: 'goto', rev: r ?? rev(), slide, step });
  const fx = (motion: unknown, transition: unknown): void => toBridge({ __rikai: 1, type: 'fx', motion, transition });
  const q = (sel: string): Element | null => win.document.querySelector(sel);
  const qa = (sel: string): Element[] => [...win.document.querySelectorAll(sel)];
  const attr = (sel: string, name: string): string | null => q(sel)?.getAttribute(name) ?? null;
  /** `animationend`（CSS が出す）を、要素に送る */
  const animEnd = (el: Element, name = 'rk-fade-up'): void => {
    const ev = new win.Event('animationend', { bubbles: true });
    Object.defineProperty(ev, 'animationName', { value: name });
    el.dispatchEvent(ev);
  };
  const state = () => {
    const doc = parsePageDoc(of('page-doc').at(-1), { deck: true });
    const slides = doc ? parseSlides(of('slides').at(-1), doc) : null;
    const st = slides ? parseSlideState(of('slide-state').at(-1), slides) : null;
    return { doc, slides, st: st ? { cur: st.cur, step: st.step } : null };
  };
  return { win, posts, advance, of, toBridge, rev, goto, fx, q, qa, attr, animEnd, state };
}

const DECK = `<main>
<section class="slide" id="a"><h2 id="ha">一枚目</h2>
  <p id="s1" data-step="1">一段目</p>
  <p id="s2" data-step="2" data-anim="zoom">二段目</p>
  <p id="s3" data-step="3" data-anim="未知の動き">三段目</p>
</section>
<section class="slide" id="b"><h2>二枚目</h2><p id="plain">段階なし</p></section>
<section class="slide" id="c"><h2>三枚目</h2>
  <ul id="list" data-step="1" data-anim="stagger"><li>あ</li><li>い</li><li>う</li></ul>
  <b id="num" data-step="2" data-anim="count-up" data-to="128">128</b>
  <b id="nonum" data-step="3" data-anim="count-up" data-to="12x">12x</b>
  <svg><path id="dr" d="M0 0L10 10" data-step="4" data-anim="draw" pathLength="1"/><path id="dr2" d="M0 0L5 5" data-step="4" data-anim="draw"/></svg>
</section>
<section class="slide" id="d" data-no-anim><h2>四枚目</h2><p id="na" data-step="1">自前の動き</p><p id="na2" data-step="2">自前 2</p></section>
</main>`;

describe('段階の数え方と、隠す（`data-rk-hide`）', () => {
  test('`steps` は、スライドの中の `data-step` の最大（1〜50 の整数だけ）。0・51・小数・数でない・空は、無視。親の検査（`parseSlides`）を通る', async () => {
    const f = await mk(
      `<section class="slide"><h2>x</h2><p data-step="1">a</p><p data-step="3">b</p></section>` +
        `<section class="slide"><h2>y</h2><p data-step="0">a</p><p data-step="51">b</p><p data-step="1.5">c</p><p data-step="x">d</p><p data-step="">e</p></section>` +
        `<section class="slide"><h2>z</h2><p data-step="50">a</p></section>` +
        `<section class="slide"><h2>w</h2><p>なし</p></section>`,
    );
    expect(f.state().slides?.items.map((i) => i.steps)).toEqual([3, 0, 50, 0]);
  });

  test('最初のスライドは、1 段階目が出た状態：2 段階目以降に `data-rk-hide`（`slide-state` の `step` は 1）。段階の抜け（1,3）は、空の段階として数える', async () => {
    const f = await mk(DECK);
    expect(f.state().st).toEqual({ cur: 0, step: 1 });
    expect(f.q('#s1')?.hasAttribute('data-rk-hide')).toBe(false);
    expect(f.q('#s2')?.hasAttribute('data-rk-hide')).toBe(true);
    expect(f.q('#s3')?.hasAttribute('data-rk-hide')).toBe(true);
    expect(f.q('#plain')?.hasAttribute('data-rk-hide')).toBe(false);
  });

  test('`goto` で段階を進める：外す・新しく出る部品に `data-rk-in`（既定 `fade-up`・指定の動き・知らない値は `fade-up`）。戻るときは、隠すだけ（動かさない）', async () => {
    const f = await mk(DECK);
    f.goto(0, 2);
    f.advance(100);
    expect(f.q('#s2')?.hasAttribute('data-rk-hide')).toBe(false);
    expect(f.attr('#s2', 'data-rk-in')).toBe('zoom');
    expect(f.q('#s3')?.hasAttribute('data-rk-hide')).toBe(true);
    f.goto(0, 3);
    f.advance(100);
    expect(f.attr('#s3', 'data-rk-in')).toBe('fade-up');
    expect(f.state().st).toEqual({ cur: 0, step: 3 });
    // 戻る：隠す・入場の印は外す（動かさない）
    f.goto(0, 1);
    f.advance(100);
    expect(f.q('#s2')?.hasAttribute('data-rk-hide')).toBe(true);
    expect(f.q('#s3')?.hasAttribute('data-rk-hide')).toBe(true);
    expect(f.qa('[data-rk-in]')).toHaveLength(0);
    // 再び進める：もう一度、動く（印を付け直す）
    f.goto(0, 2);
    expect(f.attr('#s2', 'data-rk-in')).toBe('zoom');
  });

  test('別のスライドへ入る：入場の動きは付けない（`jump`・前の段階が出し終わった状態）。段階の外の部品を、触らない', async () => {
    const f = await mk(DECK);
    f.goto(2, 4); // `jump`：出し終えた状態
    f.advance(100);
    expect(f.qa('#c [data-rk-hide]')).toHaveLength(0);
    expect(f.qa('[data-rk-in]')).toHaveLength(0);
    expect(f.q('#a #s2')?.hasAttribute('data-rk-hide')).toBe(true); // 離れたスライドの隠しは、そのまま
  });

  test('範囲外・古い `rev`・小数・`NaN`・文字・`step` が `steps` 超え・負は、無視（丸めない）', async () => {
    const f = await mk(DECK);
    const before = f.state().st;
    for (const bad of [
      { slide: 0, step: 4 },
      { slide: 0, step: -1 },
      { slide: 1, step: 1 }, // 段階なしのスライドに、step 1
      { slide: 0, step: 1.5 },
      { slide: 0, step: Number.NaN },
      { slide: 0, step: '2' },
      { slide: 9, step: 0 },
    ])
      f.toBridge({ __rikai: 1, type: 'goto', rev: f.rev(), ...bad });
    f.goto(0, 2, f.rev() + 1);
    f.advance(300);
    expect(f.state().st).toEqual(before);
    expect(f.qa('[data-rk-in]')).toHaveLength(0);
  });
});

describe('入場の動き：`stagger`・`count-up`・`draw`・後始末', () => {
  test('`stagger`（親に付ける）：親に `data-rk-in="stagger"`。最後の子の `animationend` で外す（途中の子では外さない）', async () => {
    const f = await mk(DECK);
    f.goto(2, 0);
    f.goto(2, 1);
    f.advance(10);
    expect(f.attr('#list', 'data-rk-in')).toBe('stagger');
    const kids = f.qa('#list > li');
    f.animEnd(kids[0] as Element);
    expect(f.attr('#list', 'data-rk-in')).toBe('stagger');
    f.animEnd(kids[2] as Element);
    expect(f.q('#list')?.hasAttribute('data-rk-in')).toBe(false);
  });

  test('`count-up`：本物の文字は、そのまま（最終値）・`--rk-n` を足し・終われば外す。`data-to` が整数でない／ない：動かさない。`draw`：`pathLength="1"` がないものは `fade-up`', async () => {
    const f = await mk(DECK);
    f.goto(2, 1);
    f.goto(2, 2);
    expect(f.attr('#num', 'data-rk-in')).toBe('count-up');
    expect((f.q('#num') as HTMLElement).style.getPropertyValue('--rk-n')).toBe('128');
    expect(f.q('#num')?.textContent).toBe('128'); // 文字を書き換えない
    f.animEnd(f.q('#num') as Element, 'rk-count');
    expect(f.q('#num')?.hasAttribute('data-rk-in')).toBe(false);
    expect((f.q('#num') as HTMLElement).style.getPropertyValue('--rk-n')).toBe('');
    f.goto(2, 3);
    expect(f.q('#nonum')?.hasAttribute('data-rk-in')).toBe(false); // `data-to` が数でない
    expect(f.q('#nonum')?.hasAttribute('data-rk-hide')).toBe(false); // 出すことは出す
    expect(f.q('#nonum')?.textContent).toBe('12x');
    f.goto(2, 4);
    expect(f.attr('#dr', 'data-rk-in')).toBe('draw');
    expect(f.attr('#dr2', 'data-rk-in')).toBe('fade-up');
  });

  test('`animationend` が来なくても、時間で外す（画面の外・止められた動き：`count-up` の透明な文字が、残らない）。続けて動かした要素の新しい印を、古い時間が切らない', async () => {
    const f = await mk(DECK);
    f.goto(2, 1);
    f.goto(2, 2);
    expect(f.q('#num')?.hasAttribute('data-rk-in')).toBe(true);
    f.advance(1500);
    f.goto(2, 1); // 戻る
    f.goto(2, 2); // もう一度
    expect(f.q('#num')?.hasAttribute('data-rk-in')).toBe(true);
    f.advance(1200); // 最初の印の時間（2600ms）は切れたが、新しい印は、まだ
    expect(f.q('#num')?.hasAttribute('data-rk-in')).toBe(true);
    f.advance(2000);
    expect(f.q('#num')?.hasAttribute('data-rk-in')).toBe(false);
    expect((f.q('#num') as HTMLElement).style.getPropertyValue('--rk-n')).toBe('');
  });

  test('自分の動き（`rk-` で始まらない `animationName`）の `animationend` では、外さない', async () => {
    const f = await mk(DECK);
    f.goto(0, 2);
    f.animEnd(f.q('#s2') as Element, 'my-own');
    expect(f.q('#s2')?.hasAttribute('data-rk-in')).toBe(true);
    f.animEnd(f.q('#s2') as Element, 'rk-zoom');
    expect(f.q('#s2')?.hasAttribute('data-rk-in')).toBe(false);
  });
});

describe('動きの量（`fx`）と `data-no-anim`', () => {
  test('`fx`：`<html>` に `data-rk-motion`・`data-rk-tr-kind`。知らない値・型違い・余分な値は、無視（前のまま）', async () => {
    const f = await mk(DECK);
    f.fx('calm', 'zoom');
    expect(f.win.document.documentElement.getAttribute('data-rk-motion')).toBe('calm');
    expect(f.win.document.documentElement.getAttribute('data-rk-tr-kind')).toBe('zoom');
    for (const [m, t] of [
      ['huge', 'fade'],
      ['full', 'spin'],
      [{ toString: () => 'full' }, 'fade'],
      ['__proto__', 'fade'],
      ['constructor', 'fade'],
      [1, 'fade'],
      ['full', undefined],
    ])
      f.fx(m, t);
    expect(f.win.document.documentElement.getAttribute('data-rk-motion')).toBe('calm');
    expect(f.win.document.documentElement.getAttribute('data-rk-tr-kind')).toBe('zoom');
  });

  test('`none`：入場の印を付けない（すぐ出る）・切り替えの印も付けない。動いている最中の印は、外す', async () => {
    const f = await mk(DECK);
    f.goto(0, 2);
    expect(f.q('#s2')?.hasAttribute('data-rk-in')).toBe(true);
    f.fx('none', 'slide');
    expect(f.qa('[data-rk-in],[data-rk-tr],[data-rk-pulse]')).toHaveLength(0);
    f.goto(0, 3);
    expect(f.q('#s3')?.hasAttribute('data-rk-hide')).toBe(false);
    expect(f.q('#s3')?.hasAttribute('data-rk-in')).toBe(false);
    f.goto(1, 0);
    expect(f.q('#b')?.hasAttribute('data-rk-tr')).toBe(false);
  });

  test('`calm`：入場は、フェードだけ（`data-rk-in="calm"`。`count-up`・`draw`・`stagger` も、同じ）', async () => {
    const f = await mk(DECK);
    f.fx('calm', 'slide');
    f.goto(0, 2);
    expect(f.attr('#s2', 'data-rk-in')).toBe('calm');
    f.goto(2, 0);
    f.goto(2, 1);
    expect(f.attr('#list', 'data-rk-in')).toBe('calm');
    f.goto(2, 2);
    expect(f.attr('#num', 'data-rk-in')).toBe('calm');
    expect(f.q('#num')?.textContent).toBe('128');
  });

  test('`data-no-anim`（部品・スライド・`<html>`）：その範囲には、入場・切り替えの印を付けない（出し入れは、する）', async () => {
    const f = await mk(DECK);
    f.goto(3, 0);
    f.goto(3, 1); // スライド全体が `data-no-anim`
    f.goto(3, 2);
    expect(f.q('#na2')?.hasAttribute('data-rk-hide')).toBe(false);
    expect(f.q('#na2')?.hasAttribute('data-rk-in')).toBe(false);
    expect(f.q('#d')?.hasAttribute('data-rk-tr')).toBe(false);
    // 部品に付ける
    const g = await mk(DECK.replace('id="s2"', 'id="s2" data-no-anim'));
    g.goto(0, 2);
    expect(g.q('#s2')?.hasAttribute('data-rk-in')).toBe(false);
    g.goto(0, 3);
    expect(g.q('#s3')?.hasAttribute('data-rk-in')).toBe(true);
    // `<html>` に付ける
    const h = await mk(DECK);
    h.win.document.documentElement.setAttribute('data-no-anim', '');
    h.goto(0, 2);
    h.goto(1, 0);
    expect(h.qa('[data-rk-in],[data-rk-tr]')).toHaveLength(0);
  });
});

describe('切り替え（`data-rk-tr`）', () => {
  test('隣へ進む＝`next`・戻る＝`prev`・それ以外へ＝`jump`。新しいスライドだけに付け、旧スライドの印は外す。`animationend` で外す', async () => {
    const f = await mk(DECK);
    f.goto(1, 0);
    expect(f.attr('#b', 'data-rk-tr')).toBe('next');
    f.goto(0, 1);
    expect(f.q('#b')?.hasAttribute('data-rk-tr')).toBe(false);
    expect(f.attr('#a', 'data-rk-tr')).toBe('prev');
    f.animEnd(f.q('#a') as Element, 'rk-tr-prev');
    expect(f.q('#a')?.hasAttribute('data-rk-tr')).toBe(false);
    f.goto(3, 0);
    expect(f.attr('#d', 'data-rk-tr')).toBe(null); // `data-no-anim`
    f.goto(2, 0);
    expect(f.attr('#c', 'data-rk-tr')).toBe('prev');
    f.goto(0, 1);
    expect(f.attr('#a', 'data-rk-tr')).toBe('jump');
  });

  test('切り替えなし（`transition: none`）：印を付けない。時間でも外す', async () => {
    const f = await mk(DECK);
    f.fx('full', 'none');
    f.goto(1, 0);
    expect(f.q('#b')?.hasAttribute('data-rk-tr')).toBe(false);
    f.fx('full', 'slide');
    f.goto(0, 1);
    expect(f.q('#a')?.hasAttribute('data-rk-tr')).toBe(true);
    f.advance(3000);
    expect(f.q('#a')?.hasAttribute('data-rk-tr')).toBe(false);
  });
});

describe('`pulse`（強調）', () => {
  const blockId = (doc: PageDoc | null, text: string): string => doc?.blocks.find((b) => b.text === text)?.id ?? '';

  test('ブロック（`blk`）・文（`text`）：対象の要素に `data-rk-pulse`。時間（2 回ぶん）で外す。続けて別の対象：前のを外す', async () => {
    const f = await mk(DECK);
    f.toBridge({ __rikai: 1, type: 'pulse', rev: f.rev(), k: 'blk', id: blockId(f.state().doc, '一段目') });
    expect(f.q('#s1')?.hasAttribute('data-rk-pulse')).toBe(true);
    const doc = f.state().doc;
    const at = doc?.text.indexOf('一枚目') ?? -1;
    f.toBridge({ __rikai: 1, type: 'pulse', rev: f.rev(), k: 'text', s: at, e: at + 3 });
    expect(f.q('#s1')?.hasAttribute('data-rk-pulse')).toBe(false);
    expect(f.q('#ha')?.hasAttribute('data-rk-pulse')).toBe(true);
    f.advance(1000);
    expect(f.q('#ha')?.hasAttribute('data-rk-pulse')).toBe(true);
    f.advance(1000);
    expect(f.qa('[data-rk-pulse]')).toHaveLength(0);
  });

  test('`sel` で探す：1 つに決まり、`tag` が合うときだけ。`motion: none`・`calm`・`data-no-anim`：枠線だけ（短い時間）', async () => {
    const f = await mk(DECK);
    f.toBridge({ __rikai: 1, type: 'pulse', rev: f.rev(), k: 'blk', id: 'f999', sel: '#s1', tag: 'p' });
    expect(f.q('#s1')?.hasAttribute('data-rk-pulse')).toBe(true);
    f.advance(2000);
    f.toBridge({ __rikai: 1, type: 'pulse', rev: f.rev(), k: 'blk', id: 'f999', sel: '#s1', tag: 'div' });
    expect(f.q('#s1')?.hasAttribute('data-rk-pulse')).toBe(false); // `tag` が違う
    f.fx('calm', 'slide');
    f.toBridge({ __rikai: 1, type: 'pulse', rev: f.rev(), k: 'blk', id: 'f999', sel: '#s1' });
    f.advance(1100);
    expect(f.qa('[data-rk-pulse]')).toHaveLength(0); // 枠線だけ：1 秒で外す
  });

  test('見えない要素（まだ出ていない段階・隠れたスライド）は、光らせない（`checkVisibility` がある窓で）', async () => {
    // jsdom に `checkVisibility` はない：橋は、読み込み時に窓の関数を退避する。擬似の関数を、橋より前に足す（実際の見え方は、e2e）
    const f = await mk(DECK, true, (win) => {
      (win.Element.prototype as unknown as { checkVisibility: (o: unknown) => boolean }).checkVisibility = function (
        this: Element,
      ) {
        return !this.hasAttribute('data-rk-hide');
      };
    });
    f.toBridge({ __rikai: 1, type: 'pulse', rev: f.rev(), k: 'blk', id: blockId(f.state().doc, '二段目') });
    expect(f.q('#s2')?.hasAttribute('data-rk-pulse')).toBe(false);
    f.toBridge({ __rikai: 1, type: 'pulse', rev: f.rev(), k: 'blk', id: blockId(f.state().doc, '一段目') });
    expect(f.q('#s1')?.hasAttribute('data-rk-pulse')).toBe(true);
  });

  test('古い `rev`・範囲外のオフセット・知らない `k`・型違い・余分な値・巨大な `sel`・`deck: false` の枠：何もしない（例外も出さない）', async () => {
    const f = await mk(DECK);
    const rev = f.rev();
    const len = f.state().doc?.text.length ?? 0;
    for (const m of [
      { rev: rev + 1, k: 'blk', id: 'f1' },
      { rev, k: 'text', s: -1, e: 3 },
      { rev, k: 'text', s: 5, e: 5 },
      { rev, k: 'text', s: 0, e: len + 1 },
      { rev, k: 'text', s: 0.5, e: 3 },
      { rev, k: 'text', s: '0', e: 3 },
      { rev, k: 'rect', id: 'f1' },
      { rev, k: 'blk', id: 7 },
      { rev, k: 'blk', id: 'x1' },
      { rev, k: 'blk', id: 'f99999999999' },
      { rev, k: 'blk', id: 'x1', sel: 'x'.repeat(5000) },
      { rev, k: 'blk', id: 'x1', sel: '###', tag: 3 },
      { rev: '1', k: 'blk', id: 'f1' },
      { k: 'blk', id: 'f1' },
      null,
    ])
      f.toBridge({ __rikai: 1, type: 'pulse', ...(m as object) });
    expect(f.qa('[data-rk-pulse]')).toHaveLength(0);
    const g = await mk(DECK, false);
    g.toBridge({ __rikai: 1, type: 'pulse', rev: g.rev(), k: 'blk', id: 'f1' });
    g.toBridge({ __rikai: 1, type: 'fx', motion: 'none', transition: 'none' });
    expect(g.qa('[data-rk-pulse],[data-rk-hide],[data-rk-in]')).toHaveLength(0);
    expect(g.win.document.documentElement.hasAttribute('data-rk-motion')).toBe(false);
  });

  test('親の窓以外（`event.source`）から来た `fx`・`goto`・`pulse` は、無視', async () => {
    const f = await mk(DECK);
    const other = {};
    f.toBridge({ __rikai: 1, type: 'fx', motion: 'none', transition: 'none' }, other);
    f.toBridge({ __rikai: 1, type: 'goto', rev: f.rev(), slide: 0, step: 3 }, other);
    f.toBridge({ __rikai: 1, type: 'pulse', rev: f.rev(), k: 'blk', id: 'f1' }, other);
    expect(f.win.document.documentElement.hasAttribute('data-rk-motion')).toBe(false);
    expect(f.state().st).toEqual({ cur: 0, step: 1 });
    expect(f.qa('[data-rk-pulse]')).toHaveLength(0);
  });
});

describe('文字の索引を壊さない（設計書 §5.8）', () => {
  test('段階・入場・切り替え・`fx`・`pulse` の前後で、`page-doc` の `text`・`rev` が同じ（新しい `page-doc` を送らない）。DOM に、要素・文字を足さない', async () => {
    const f = await mk(DECK);
    const before = {
      text: f.state().doc?.text,
      rev: f.rev(),
      docs: f.of('page-doc').length,
      html: f.win.document.body.textContent,
      elements: f.win.document.getElementsByTagName('*').length,
      slides: JSON.stringify(f.of('slides').at(-1)?.items),
    };
    for (const [s, st] of [
      [0, 2],
      [0, 3],
      [0, 1],
      [1, 0],
      [2, 1],
      [2, 2],
      [2, 4],
      [3, 2],
      [0, 1],
    ] as const) {
      f.goto(s, st);
      f.advance(200);
    }
    f.fx('calm', 'zoom');
    f.fx('none', 'none');
    f.fx('full', 'slide');
    f.toBridge({ __rikai: 1, type: 'pulse', rev: f.rev(), k: 'blk', id: 'f0' });
    f.advance(5000);
    expect(f.of('page-doc').length).toBe(before.docs);
    expect(f.rev()).toBe(before.rev);
    expect(f.state().doc?.text).toBe(before.text);
    expect(f.win.document.body.textContent).toBe(before.html);
    expect(f.win.document.getElementsByTagName('*').length).toBe(before.elements);
    expect(JSON.stringify(f.of('slides').at(-1)?.items)).toBe(before.slides);
    // 隠れた段階の文字も、文字の索引に入っている（隠れた文字も含める規則）
    expect(before.text).toContain('三段目');
  });

  test('動きの印は、時間が過ぎれば、すべて外れる（残らない）', async () => {
    const f = await mk(DECK);
    f.goto(0, 3);
    f.goto(1, 0);
    f.goto(2, 1);
    f.goto(2, 2);
    f.toBridge({ __rikai: 1, type: 'pulse', rev: f.rev(), k: 'blk', id: 'f0' });
    f.advance(10_000);
    expect(f.qa('[data-rk-in],[data-rk-tr],[data-rk-pulse]')).toHaveLength(0);
  });
});
