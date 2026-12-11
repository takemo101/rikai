// @vitest-environment jsdom
// 舞台まわりの高さ（`htmlpage/deckLayout.ts`）：解説欄を広げて始めてよいか（`notesFit`：最大の解説欄を出しても、舞台が 360px 以上）・舞台の下の高さを `#doc` の `--deck-under` に入れ、止めると外す（`trackDeckUnder`）。
// jsdom にはレイアウトがない：寸法は、要素の `clientHeight`・`offsetHeight`・`getBoundingClientRect` を差し替えて与える。実際の寸法は、実際の Chrome の e2e（`e2e/slide-notes.spec.ts`）。
import { afterEach, expect, test } from 'vitest';
import {
  DECK_UNDER_VAR,
  NOTES_MAX_RATIO,
  notesFit,
  STAGE_MIN_H,
  trackDeckUnder,
} from '../../../src/web/htmlpage/deckLayout';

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

test('notesFit：最大の解説欄（本文の領域の 40%）を出しても、舞台が 360px 以上のときだけ、広げて始める', () => {
  const host = document.createElement('div');
  const stage = document.createElement('div');
  const notes = document.createElement('div');
  const set = (total: number, stageH: number, notesH: number): void => {
    size(host, { clientHeight: total });
    size(stage, { offsetHeight: stageH });
    size(notes, { offsetHeight: notesH });
  };
  // 舞台以外（上のバー・操作帯）が 73px：total × 0.6 − 73 ≥ 360 ⇔ total ≥ 721.7
  expect(NOTES_MAX_RATIO).toBe(0.4);
  expect(STAGE_MIN_H).toBe(360);
  set(722, 722 - 73, 0);
  expect(notesFit(host, stage, notes)).toBe(true);
  set(721, 721 - 73, 0);
  expect(notesFit(host, stage, notes)).toBe(false);
  // 解説欄の今の高さに、よらない（畳んで 32px・広げて 280px：舞台は、その分だけ小さい）
  set(756, 756 - 73 - 32, 32);
  expect(notesFit(host, stage, notes)).toBe(true);
  set(756, 756 - 73 - 280, 280);
  expect(notesFit(host, stage, notes)).toBe(true);
  set(600, 600 - 73 - 32, 32);
  expect(notesFit(host, stage, notes)).toBe(false);
  // 測れない（レイアウトのない環境）：広げる
  set(0, 0, 0);
  expect(notesFit(host, stage, notes)).toBe(true);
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
