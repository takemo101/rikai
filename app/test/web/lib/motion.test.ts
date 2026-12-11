// @vitest-environment jsdom
// 動きの量（F73・SL4）：`parseMotion`・`parseTransition`（項目ごとの検査）・`auto` の解決（OS の「視差効果を減らす」）と、実行中の変化への追従・解除。
import { afterEach, expect, test, vi } from 'vitest';
import {
  DEFAULT_MOTION,
  DEFAULT_TRANSITION,
  parseMotion,
  parseTransition,
  prefersReduced,
  resolveMotion,
  subscribeReduced,
} from '../../../src/web/lib/motion';
import { DEFAULT_UI, loadUi, UI_KEY } from '../../../src/web/lib/storage';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

test('parseMotion・parseTransition：列挙の値だけ。知らない値・型違い・オブジェクト・配列は、既定', () => {
  for (const m of ['auto', 'full', 'calm', 'none']) expect(parseMotion(m)).toBe(m);
  for (const t of ['fade', 'slide', 'zoom', 'none']) expect(parseTransition(t)).toBe(t);
  for (const bad of [undefined, null, 1, true, '', 'FULL', ' full', 'full ', 'huge', {}, [], ['full'], '__proto__']) {
    expect(parseMotion(bad), String(bad)).toBe(DEFAULT_MOTION);
    expect(parseTransition(bad), String(bad)).toBe(DEFAULT_TRANSITION);
  }
  expect(DEFAULT_MOTION).toBe('auto');
  expect(DEFAULT_TRANSITION).toBe('slide');
  expect(parseTransition('auto')).toBe('slide'); // 切り替えに `auto` はない
  expect(parseMotion('slide')).toBe('auto'); // 動きの量に `slide` はない
});

test('保存した設定（`rikai-ui`）：項目ごとに検査する。壊れた `motion` は、ほかの項目（`transition`・`links`）に及ばない。古い保存（項目なし）は、既定', () => {
  expect(DEFAULT_UI.motion).toBe('auto');
  expect(DEFAULT_UI.transition).toBe('slide');
  localStorage.setItem(UI_KEY, JSON.stringify({ links: false, motion: 'huge', transition: 'zoom' }));
  expect(loadUi()).toMatchObject({ links: false, motion: 'auto', transition: 'zoom' });
  localStorage.setItem(UI_KEY, JSON.stringify({ motion: 'calm', transition: { x: 1 } }));
  expect(loadUi()).toMatchObject({ motion: 'calm', transition: 'slide' });
  localStorage.setItem(UI_KEY, JSON.stringify({ links: false }));
  expect(loadUi()).toMatchObject({ motion: 'auto', transition: 'slide' });
});

test('`auto`：OS の「視差効果を減らす」なら `none`・そうでなければ `full`。ほかの値は、そのまま', () => {
  expect(resolveMotion('auto', true)).toBe('none');
  expect(resolveMotion('auto', false)).toBe('full');
  for (const m of ['full', 'calm', 'none'] as const) {
    expect(resolveMotion(m, true)).toBe(m);
    expect(resolveMotion(m, false)).toBe(m);
  }
});

function fakeMatchMedia(initial: boolean) {
  const listeners = new Set<() => void>();
  const mq = {
    matches: initial,
    addEventListener: vi.fn((_t: string, cb: () => void) => void listeners.add(cb)),
    removeEventListener: vi.fn((_t: string, cb: () => void) => void listeners.delete(cb)),
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => mq),
  );
  return {
    mq,
    listeners,
    set(v: boolean) {
      mq.matches = v;
      for (const cb of [...listeners]) cb();
    },
  };
}

test('OS の設定を読む（`prefers-reduced-motion: reduce`）。実行中の変化に追従し、解除すると、呼ばない。`matchMedia` がない環境でも、落ちない', () => {
  const m = fakeMatchMedia(false);
  expect(prefersReduced()).toBe(false);
  const seen: boolean[] = [];
  const off = subscribeReduced(() => seen.push(prefersReduced()));
  m.set(true);
  m.set(false);
  expect(seen).toEqual([true, false]);
  expect(vi.mocked(globalThis.matchMedia).mock.calls.every(([q]) => q === '(prefers-reduced-motion: reduce)')).toBe(
    true,
  );
  off();
  m.set(true);
  expect(seen).toEqual([true, false]);
  expect(m.listeners.size).toBe(0);
  vi.stubGlobal('matchMedia', undefined);
  expect(prefersReduced()).toBe(false);
  expect(() => subscribeReduced(() => {})()).not.toThrow();
});
