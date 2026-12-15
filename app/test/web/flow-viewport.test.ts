// フローのキャンバスの計算（F77：`web/flow/viewport.ts`・`edgePath.ts`）と、左のカード一覧のキーボード（`layout/cardNav.ts`）：純粋関数。
import { describe, expect, test } from 'vitest';
import { edgePath } from '../../src/web/flow/edgePath';
import type { Rect } from '../../src/web/flow/laid';
import {
  carryPose,
  centerOn,
  FIT_CAP,
  FOCUS_MIN_SCALE,
  fitOf,
  isFitted,
  isShown,
  LOD_SUMMARY,
  LOD_TITLE,
  lodOf,
  natOf,
  PAD,
  screenOf,
  transformOf,
} from '../../src/web/flow/viewport';
import { clampPan, fitPose, type Pose } from '../../src/web/focus/zoom';
import { isNavKey, type NavKey, nextInRow, nextRow, stopIndex } from '../../src/web/layout/cardNav';

const BOUNDS: Rect = { x: 100, y: -40, w: 2000, h: 1200 };
const VIEW = { w: 800, h: 600 };

describe('密度（LOD）・全体表示', () => {
  test('縮小が進むと、あらすじ→題の順に、出さない（境界の値を含む）', () => {
    expect(lodOf(1)).toBe('full');
    expect(lodOf(LOD_SUMMARY)).toBe('full');
    expect(lodOf(LOD_SUMMARY - 0.001)).toBe('title');
    expect(lodOf(LOD_TITLE)).toBe('title');
    expect(lodOf(LOD_TITLE - 0.001)).toBe('box');
  });

  test('全体表示：窓に収まる倍率。小さなフローは、等倍まで（引き伸ばさない）', () => {
    const big = natOf(BOUNDS);
    expect(big).toEqual({ w: 2000 + PAD * 2, h: 1200 + PAD * 2 });
    expect(fitOf(big, VIEW)).toBeLessThan(0.4);
    expect(fitOf(natOf({ x: 0, y: 0, w: 240, h: 108 }), VIEW)).toBe(FIT_CAP);
    expect(isFitted(fitPose(0.3), 0.3)).toBe(true);
    expect(isFitted({ scale: 0.31, x: 0, y: 0 }, 0.3)).toBe(false);
  });
});

describe('中央へ寄せる・見えているか', () => {
  const fit = fitOf(natOf(BOUNDS), VIEW);
  const q = { x: 1500, y: 560 }; // 外接の左上が原点の点（移動の範囲に収まる所）

  test('点が、窓の真ん中に来る。倍率は、最低でも FOCUS_MIN_SCALE まで上がる', () => {
    const p = centerOn(fitPose(fit), BOUNDS, VIEW, fit, q);
    expect(p.scale).toBeCloseTo(FOCUS_MIN_SCALE, 5);
    const s = screenOf(p, BOUNDS, VIEW, q);
    expect(s.x).toBeCloseTo(VIEW.w / 2, 3);
    expect(s.y).toBeCloseTo(VIEW.h / 2, 3);
  });

  test('すでに大きく寄せているなら、倍率は、そのまま（縮めない）', () => {
    const p = centerOn({ scale: 2, x: 0, y: 0 }, BOUNDS, VIEW, fit, q);
    expect(p.scale).toBe(2);
  });

  test('端のカードは、移動の範囲（窓の縁を越えない）に収まる：真ん中には、来ない', () => {
    const corner = { x: 5, y: 5 };
    const p = centerOn(fitPose(fit), BOUNDS, VIEW, fit, corner);
    expect(p).toEqual(clampPan(p, natOf(BOUNDS), VIEW));
    expect(screenOf(p, BOUNDS, VIEW, corner).x).toBeGreaterThan(0);
  });

  test('isShown：寄せたカードは見える・全体表示の外の点は見えない', () => {
    const r: Rect = { x: q.x - 120, y: q.y - 54, w: 240, h: 108 };
    expect(isShown(centerOn(fitPose(fit), BOUNDS, VIEW, fit, q), BOUNDS, VIEW, r)).toBe(true);
    expect(isShown({ scale: 1, x: 900, y: 0 }, BOUNDS, VIEW, { x: 0, y: 0, w: 10, h: 10 })).toBe(false);
  });

  test('transform：外接の左上が、窓の中で、screenOf と一致する', () => {
    const p: Pose = { scale: 0.5, x: 30, y: -20 };
    const t = screenOf(p, BOUNDS, VIEW, { x: 0, y: 0 });
    expect(transformOf(p, BOUNDS, VIEW)).toBe(`translate(${t.x}px, ${t.y}px) scale(0.5)`);
  });
});

describe('carryPose（版が変わって、外接が動いた）', () => {
  const nat = natOf(BOUNDS);
  const fit = fitOf(nat, VIEW);

  test('寄せていた所は、同じ画面の位置に残る：中心が右へ 100 動けば、姿勢は、倍率ぶん、足される', () => {
    const before: Pose = { scale: 1, x: 40, y: 10 };
    const next = carryPose(before, { x: 100, y: 0 }, nat, VIEW, fit, false);
    expect(next).toEqual(clampPan({ scale: 1, x: 140, y: 10 }, nat, VIEW));
    // 世界の同じ点（古い外接の左上が原点の q → 新しい外接では、q − shift）の、画面の位置が、変わらない
    const newBounds = { ...BOUNDS, x: BOUNDS.x + 100 };
    const q = { x: 700, y: 500 };
    const was = screenOf(before, BOUNDS, VIEW, q);
    const now = screenOf(next, newBounds, VIEW, { x: q.x - 100, y: q.y });
    expect(now.x).toBeCloseTo(was.x, 3);
    expect(now.y).toBeCloseTo(was.y, 3);
  });

  test('全体表示のままなら、全体表示に戻す', () => {
    expect(carryPose(fitPose(fit), { x: 300, y: 50 }, nat, VIEW, fit, true)).toEqual(fitPose(fit));
  });
});

describe('edgePath（点列 → SVG の d）', () => {
  test('2 点は直線・3 点以上は、すべての点を通る曲線・2 点未満は空', () => {
    expect(edgePath([])).toBe('');
    expect(edgePath([{ x: 1, y: 2 }])).toBe('');
    expect(
      edgePath([
        { x: 0, y: 0 },
        { x: 10, y: 5 },
      ]),
    ).toBe('M0 0L10 5');
    const d = edgePath([
      { x: 0, y: 0 },
      { x: 50, y: 20 },
      { x: 100, y: 0 },
    ]);
    expect(d.startsWith('M0 0C')).toBe(true);
    expect(d.match(/C/g)).toHaveLength(2);
    expect(d.endsWith('100 0')).toBe(true);
    expect(d).toMatch(/^[MLC0-9. -]+$/); // 数値と命令だけ
  });
});

describe('左のカード一覧のキーボード（部品の中の矢印キー）', () => {
  const key = (k: string, over: Partial<NavKey> = {}): NavKey => ({
    key: k,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    isComposing: false,
    keyCode: 0,
    ...over,
  });

  test('対象のキー：↑↓ Home End（行から行）・←→（行の中）。ほかは null', () => {
    for (const k of ['ArrowDown', 'ArrowUp', 'Home', 'End']) expect(isNavKey(key(k))).toBe('column');
    for (const k of ['ArrowLeft', 'ArrowRight']) expect(isNavKey(key(k))).toBe('row');
    for (const k of ['Enter', 'Tab', 'a', 'Escape', ' ']) expect(isNavKey(key(k))).toBeNull();
  });

  test('修飾キーつき・変換中（IME）は、処理しない（ブラウザ・変換に任せる）', () => {
    for (const m of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'] as const)
      expect(isNavKey(key('ArrowDown', { [m]: true }))).toBeNull();
    expect(isNavKey(key('ArrowDown', { isComposing: true }))).toBeNull();
    expect(isNavKey(key('ArrowDown', { keyCode: 229 }))).toBeNull();
  });

  test('縦の移動：端で止まる（巡らない）・Home／End・空の一覧は動かない', () => {
    expect(nextRow('ArrowDown', 0, 3)).toBe(1);
    expect(nextRow('ArrowDown', 2, 3)).toBe(2);
    expect(nextRow('ArrowUp', 0, 3)).toBe(0);
    expect(nextRow('ArrowUp', 2, 3)).toBe(1);
    expect(nextRow('Home', 2, 3)).toBe(0);
    expect(nextRow('End', 0, 3)).toBe(2);
    expect(nextRow('ArrowDown', 0, 0)).toBeNull();
    expect(nextRow('ArrowRight', 0, 3)).toBeNull();
  });

  test('行の中の移動：項目 ↔ 子ページのリンク。端・行の外（−1）は、動かない', () => {
    expect(nextInRow('ArrowRight', 0, 2)).toBe(1);
    expect(nextInRow('ArrowLeft', 1, 2)).toBe(0);
    expect(nextInRow('ArrowRight', 1, 2)).toBeNull();
    expect(nextInRow('ArrowLeft', 0, 2)).toBeNull();
    expect(nextInRow('ArrowRight', -1, 2)).toBeNull();
    expect(nextInRow('ArrowRight', 0, 1)).toBeNull();
    expect(nextInRow('ArrowDown', 0, 2)).toBeNull();
  });

  test('Tab の止まりは 1 つ：焦点のある項目・なければ選んでいるカード・なければ先頭。範囲に収める', () => {
    expect(stopIndex(2, 0, 5)).toBe(2);
    expect(stopIndex(null, 3, 5)).toBe(3);
    expect(stopIndex(null, -1, 5)).toBe(0);
    expect(stopIndex(9, 0, 5)).toBe(4);
    expect(stopIndex(null, -1, 0)).toBe(0);
  });
});
