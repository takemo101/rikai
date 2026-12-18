// @vitest-environment jsdom
// ペンタブレット（筆圧）の入力（F81：`board/draw/BoardDrawLayer.tsx`）：ペンの筆圧が、入力欄の組の印の `pressures` になる（`pointerup` の 0 は使わない）・マウスや筆圧のないペンは持たない・
// ペンの線の間の指は無視／指の線をペンが奪う・別のポインターの `pointercancel` は線を捨てない・ペンの消しゴム端（`buttons & 32`）は消しゴム。
// 実機（Wacom・Apple Pencil）は確認していない。座標の合成・実際のポインターは、実際の Chrome の e2e。
import { fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { BoardFrame } from '../../src/shared/board';
import type { BoardMark } from '../../src/shared/types';
import { topicKey } from '../../src/web/api/queries';
import { queryClient } from '../../src/web/api/queryClient';
import { BoardDrawLayer } from '../../src/web/board/draw/BoardDrawLayer';
import { addDraftMark, type FrameCtx, resetBoardDraw, useBoardDraw } from '../../src/web/store/boardDraw';
import { useUi } from '../../src/web/store/ui';
import { meta, renderWithClient, resetAll, topicState } from './helpers';

const FRAME: BoardFrame = {
  id: 'a',
  image: 'a.png',
  title: '一つ目',
  asset: { w: 1000, h: 750, sha: '0123456789abcdef', rev: 1, hist: [] },
};
const ctx: FrameCtx = { page: 'root', frame: FRAME, n: 1, image: 'a.png', threads: [] };
const marksIn = (): readonly BoardMark[] => useUi.getState().composer?.anchor.board?.marks ?? [];

let layer: HTMLElement;
const pointer = (type: 'Down' | 'Move' | 'Up' | 'Cancel', x: number, over: Record<string, unknown> = {}): void => {
  const init = {
    pointerId: 1,
    pointerType: 'pen',
    pressure: 0.5,
    clientX: x,
    clientY: 300,
    button: 0,
    buttons: 1,
    ...over,
  };
  fireEvent[`pointer${type}`](layer, init);
};
/** ペンで、x = 100, 130, … へ動かす（筆圧 `prs`）。最後は、`pressure: 0` の pointerup（実測：離した瞬間は 0） */
const stroke = (prs: readonly number[], over: Record<string, unknown> = {}): void => {
  prs.forEach((p, i) => {
    pointer(i === 0 ? 'Down' : 'Move', 100 + i * 30, { pressure: p, ...over });
  });
  pointer('Up', 100 + prs.length * 30, { pressure: 0, buttons: 0, ...over });
};

beforeEach(() => {
  resetAll();
  resetBoardDraw();
  location.hash = '#/demo/root';
  queryClient.setQueryData(
    topicKey('demo'),
    topicState({
      threads: [],
      meta: meta({ pages: { root: { title: 'ボード', parent: null, versions: 1, createdAt: '', kind: 'board' } } }),
    }),
  );
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.setPointerCapture = vi.fn();
  proto.releasePointerCapture = vi.fn();
  proto.hasPointerCapture = vi.fn(() => false);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    right: 1000,
    bottom: 750,
    width: 1000,
    height: 750,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  useBoardDraw.setState({ tool: 'pen' });
  const { container } = renderWithClient(
    <BoardDrawLayer slug="demo" ctx={ctx} nat={{ w: 1000, h: 750 }} entries={undefined} />,
  );
  layer = container.querySelector('.bd-draw') as HTMLElement;
});
afterEach(() => vi.restoreAllMocks());

test('ペンの筆圧が、組の印の pressures になる：points と同じ長さ・各 0〜1・最後は pointerup の 0 ではなく、直前の筆圧', () => {
  stroke([0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]);
  const m = marksIn()[0];
  expect(m?.kind).toBe('pen');
  expect(m?.pressures).toHaveLength(m?.points.length ?? -1);
  expect(m?.pressures?.[0]).toBe(0.2);
  expect(m?.pressures?.at(-1)).toBe(0.9);
  expect(m?.pressures?.every((p) => p >= 0 && p <= 1)).toBe(true);
});

test('筆圧のない入力は、キーを持たない：マウス・指・筆圧が 0.5 に固定のペン', () => {
  stroke([0.5, 0.5, 0.5, 0.5, 0.5, 0.5], { pressure: 0.5 });
  expect(marksIn()[0]?.kind).toBe('pen');
  expect(marksIn()[0]).not.toHaveProperty('pressures');
  useUi.getState().closeComposer();
  stroke([0.2, 0.4, 0.6, 0.8], { pointerType: 'mouse', pointerId: 3 });
  expect(marksIn()[0]?.kind).toBe('pen');
  expect(marksIn()[0]).not.toHaveProperty('pressures');
});

test('ペンの線の間の指（パーム）は無視：touch の pointerdown・別のポインターの pointercancel で、ペンの線は消えない', () => {
  pointer('Down', 100, { pressure: 0.2 });
  pointer('Move', 200, { pressure: 0.4 });
  pointer('Down', 500, { pointerId: 2, pointerType: 'touch', pressure: 1 });
  pointer('Cancel', 500, { pointerId: 2, pointerType: 'touch' });
  pointer('Move', 300, { pressure: 0.8 });
  pointer('Up', 300, { pressure: 0, buttons: 0 });
  const m = marksIn()[0];
  expect(m?.points.at(0)?.[0]).toBeCloseTo(0.1);
  expect(m?.points.at(-1)?.[0]).toBeCloseTo(0.3);
});

test('ペン自身の pointercancel は、線を捨てる', () => {
  pointer('Down', 100, { pressure: 0.2 });
  pointer('Move', 200, { pressure: 0.8 });
  pointer('Cancel', 200);
  pointer('Up', 300, { pressure: 0, buttons: 0 });
  expect(marksIn()).toHaveLength(0);
});

test('指の線の途中にペンが来ると、指の線を捨てて、ペンの線を始める', () => {
  pointer('Down', 500, { pointerType: 'touch', pointerId: 2, pressure: 0 });
  pointer('Move', 600, { pointerType: 'touch', pointerId: 2, pressure: 0 });
  stroke([0.2, 0.5, 0.9, 0.9], { pointerId: 5 });
  pointer('Up', 700, { pointerType: 'touch', pointerId: 2, buttons: 0 });
  const m = marksIn();
  expect(m).toHaveLength(1);
  expect(m[0]?.pressures).toBeDefined();
  expect(m[0]?.points.at(0)?.[0]).toBeCloseTo(0.1);
  expect(m[0]?.points.at(-1)?.[0]).toBeLessThan(0.3);
});

test('ペンの消しゴム端（buttons & 32）は、道具がペンでも消しゴム：組の印を消し、描かない', () => {
  addDraftMark(ctx, {
    kind: 'pen',
    color: 'red',
    width: 2,
    points: [
      [0.1, 0.4],
      [0.9, 0.4],
    ],
  });
  expect(marksIn()).toHaveLength(1);
  // ふつうのペン先：消えない
  pointer('Down', 500, { buttons: 1, clientY: 300 });
  pointer('Up', 500, { buttons: 0, clientY: 300 });
  expect(marksIn()).toHaveLength(1);
  // 消しゴム端
  pointer('Down', 500, { buttons: 32, clientY: 300 });
  pointer('Up', 500, { buttons: 0, clientY: 300 });
  expect(marksIn()).toHaveLength(0);
});
