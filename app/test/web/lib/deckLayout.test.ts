// @vitest-environment jsdom
// 舞台まわりの高さ（`lib/deckLayout.ts`）：寸法を測る（`measureDeck`：本文の領域の高さと、舞台・解説欄を除いた高さ）・変化を見る（`observeDeck`）・解説欄を広げて始めてよいか（`notesFit`：設定した高さの欄を出しても、舞台が 360px 以上）・舞台の下の高さを `#doc` の `--deck-under` に入れ、止めると外す（`trackDeckUnder`）。
// jsdom にはレイアウトがない：寸法は、要素の `clientHeight`・`offsetHeight`・`getBoundingClientRect` を差し替えて与える。実際の寸法は、実際の Chrome の e2e（`e2e/slide-notes.spec.ts`）。
import { afterEach, expect, test } from 'vitest';
import {
  DECK_UNDER_VAR,
  type DeckBox,
  measureDeck,
  notesFit,
  observeDeck,
  STAGE_MIN_H,
  trackDeckUnder,
} from '../../../src/web/lib/deckLayout';

const size = (e: HTMLElement, props: Record<string, number>): void => {
  for (const [k, v] of Object.entries(props)) Object.defineProperty(e, k, { value: v, configurable: true });
};
const rect = (e: HTMLElement, top: number, bottom: number): void => {
  e.getBoundingClientRect = () => ({
    top,
    bottom,
    left: 0,
    right: 100,
    width: 100,
    height: bottom - top,
    x: 0,
    y: top,
    toJSON: () => ({}),
  });
};

afterEach(() => {
  document.body.replaceChildren();
});

function boxOf(): { box: DeckBox; set: (total: number, stageH: number, notesH: number) => void } {
  const box: DeckBox = {
    host: document.createElement('div'),
    stage: document.createElement('div'),
    notes: document.createElement('div'),
  };
  return {
    box,
    set: (total, stageH, notesH) => {
      size(box.host, { clientHeight: total });
      size(box.stage, { offsetHeight: stageH });
      size(box.notes, { offsetHeight: notesH });
    },
  };
}

test('measureDeck：本文の領域の高さと、舞台・解説欄を除いた高さ。解説欄の今の高さ（畳む・広げる）に、よらない。解説欄のいまの高さ（notes）を添える。測れない（高さ 0）なら null', () => {
  const { box, set } = boxOf();
  set(800, 800 - 73, 0); // 解説欄なし
  expect(measureDeck(box)).toEqual({ total: 800, other: 73, notes: 0 });
  set(800, 800 - 73 - 32, 32); // 畳んだ（見出し行だけ）
  expect(measureDeck(box)).toEqual({ total: 800, other: 73, notes: 32 });
  set(800, 800 - 73 - 208, 208); // 広げた
  expect(measureDeck(box)).toEqual({ total: 800, other: 73, notes: 208 });
  set(0, 0, 0);
  expect(measureDeck(box)).toBeNull();
});

test('notesFit：設定した割合の解説欄を出しても、舞台が 360px 以上のときだけ、広げて始める', () => {
  const { box, set } = boxOf();
  expect(STAGE_MIN_H).toBe(360);
  // 舞台以外が 73px・割合 0.26：total − 73 − round(0.26 × total) ≥ 360 ⇔ total ≥ 585.1（0.26 × total が 96 以上のとき）
  set(586, 586 - 73, 0);
  expect(notesFit(box, 0.26)).toBe(true);
  set(584, 584 - 73, 0);
  expect(notesFit(box, 0.26)).toBe(false);
  // 解説欄の今の高さに、よらない（畳んで 32px・広げて 208px：舞台は、その分だけ小さい）
  set(700, 700 - 73 - 32, 32);
  expect(notesFit(box, 0.26)).toBe(true);
  set(700, 700 - 73 - 208, 208);
  expect(notesFit(box, 0.26)).toBe(true);
  // 割合を大きくすると、広げて始められる窓が、狭まる（最大 60%・舞台 280px まで）
  set(800, 800 - 73, 0);
  expect(notesFit(box, 0.26)).toBe(true);
  expect(notesFit(box, 0.5)).toBe(false); // 欄 400px（上限 447 の内）：舞台は 800 − 73 − 400 = 327 < 360
  // 最小 96px：割合が小さくても、96px 未満にはならない（低い窓：舞台 = total − other − 96）
  set(520, 520 - 73, 0);
  expect(notesFit(box, 0.05)).toBe(false); // 欄は 96px：舞台は 520 − 73 − 96 = 351 < 360
  set(540, 540 - 73, 0);
  expect(notesFit(box, 0.05)).toBe(true); // 540 − 73 − 96 = 371
});

test('notesFit：測れない（レイアウトのない環境）ときは、広げる', () => {
  const { box, set } = boxOf();
  set(0, 0, 0);
  expect(notesFit(box, 0.26)).toBe(true);
});

test('observeDeck：本文の領域・舞台・解説欄の大きさの変化を、`ResizeObserver` で見る。止めると外れる', () => {
  const seen: Element[] = [];
  let disconnected = 0;
  let fire: () => void = () => {};
  class FakeRO {
    constructor(cb: () => void) {
      fire = cb;
    }
    observe(e: Element): void {
      seen.push(e);
    }
    disconnect(): void {
      disconnected++;
    }
  }
  const prev = globalThis.ResizeObserver;
  globalThis.ResizeObserver = FakeRO as unknown as typeof ResizeObserver;
  try {
    const { box } = boxOf();
    let calls = 0;
    const stop = observeDeck(box, () => calls++);
    expect(seen).toEqual([box.host, box.stage, box.notes]);
    fire();
    expect(calls).toBe(1);
    stop();
    expect(disconnected).toBe(1);
  } finally {
    globalThis.ResizeObserver = prev;
  }
});

test('trackDeckUnder：`#doc` に、舞台の下の高さ（doc の下端 − 舞台の下端）を入れ、止めると外す。`#doc` がなければ何もしない', () => {
  const doc = document.createElement('main');
  doc.id = 'doc';
  const host = document.createElement('div');
  const stage = document.createElement('div');
  host.append(stage);
  doc.append(host);
  document.body.append(doc);
  rect(doc, 44, 800);
  rect(stage, 75, 456);
  const stop = trackDeckUnder(host, stage);
  expect(doc.style.getPropertyValue(DECK_UNDER_VAR)).toBe('344px');
  stop();
  expect(doc.style.getPropertyValue(DECK_UNDER_VAR)).toBe('');
  // 舞台が下端を越えても、負にならない
  rect(stage, 75, 900);
  trackDeckUnder(host, stage)();
  const lone = document.createElement('div');
  expect(() => trackDeckUnder(lone, lone)()).not.toThrow();
});

test('trackDeckUnder：最大表示で、操作帯が浮かぶ（絶対位置）とき、「範囲を選ぶ」が帯の上へ避けるよう、帯の高さ ＋ 6px を足す。浮かばない（通常）ときは、足さない。後から描かれた帯も拾う', async () => {
  const doc = document.createElement('main');
  doc.id = 'doc';
  const host = document.createElement('div');
  const stage = document.createElement('div');
  const barHost = document.createElement('div');
  barHost.className = 'deck-barhost';
  host.append(stage, barHost);
  doc.append(host);
  document.body.append(doc);
  rect(doc, 44, 800);
  rect(stage, 75, 756); // 舞台の下は 44px（帯が浮かんでいるので、帯の分は入らない）
  const stop = trackDeckUnder(host, stage);
  expect(doc.style.getPropertyValue(DECK_UNDER_VAR)).toBe('44px'); // 帯はまだ描かれていない
  // 帯が描かれる（React の根）：通常（static）のあいだは、足さない
  const bar = document.createElement('div');
  bar.className = 'deckbar max-float';
  size(bar, { offsetHeight: 42 });
  barHost.append(bar);
  await new Promise((r) => setTimeout(r, 0)); // MutationObserver
  expect(doc.style.getPropertyValue(DECK_UNDER_VAR)).toBe('44px');
  // 最大表示：浮かぶ（絶対位置）
  bar.style.position = 'absolute';
  size(stage, {});
  stop();
  const stop2 = trackDeckUnder(host, stage);
  expect(doc.style.getPropertyValue(DECK_UNDER_VAR)).toBe('92px'); // 44 + 42 + 6
  stop2();
  expect(doc.style.getPropertyValue(DECK_UNDER_VAR)).toBe('');
});
