// フローのキャンバスの計算（F77：`web/flow/viewport.ts`・`edgePath.ts`）と、左のカード一覧のキーボード（`layout/cardNav.ts`）：純粋関数。
import { describe, expect, test } from 'vitest';
import { edgePath } from '../../src/web/flow/edgePath';
import type { Rect } from '../../src/web/flow/laid';
import {
  carryPose,
  centerOn,
  FIT_CAP,
  fitOf,
  isShown,
  LOD_SUMMARY,
  LOD_TITLE,
  lodOf,
  natOf,
  OPEN_FIT_MIN,
  openPose,
  PAD,
  READ_SCALE,
  readableScale,
  screenOf,
  startCard,
  transformOf,
} from '../../src/web/flow/viewport';
import { isNavKey, type NavKey, nextInRow, nextRow, stopIndex } from '../../src/web/layout/cardNav';
import type { Size } from '../../src/web/lib/geom';
import {
  clampPan,
  fitPose,
  isFitted,
  isZoomWheel,
  type Pose,
  panByWheel,
  resizedPose as resizedPoseWith,
  wheelPx,
  zoomWheelFactor,
} from '../../src/web/lib/zoom';

const BOUNDS: Rect = { x: 100, y: -40, w: 2000, h: 1200 };
const VIEW = { w: 800, h: 600 };
const resizedPose = (pose: Pose, nat: Size, prev: Size, view: Size): Pose =>
  resizedPoseWith(pose, nat, prev, view, fitOf);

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
  const q = { x: 1100, y: 640 }; // 外接の左上が原点の点（読める倍率 0.9 でも、移動の範囲に収まる所）

  test('点が、窓の真ん中に来る。全体が読めない（0.75 未満）なら、倍率は、読める倍率（READ_SCALE）まで上がる', () => {
    expect(fit).toBeLessThan(OPEN_FIT_MIN);
    const p = centerOn(fitPose(fit), BOUNDS, VIEW, fit, q);
    expect(p.scale).toBeCloseTo(READ_SCALE, 5);
    const s = screenOf(p, BOUNDS, VIEW, q);
    expect(s.x).toBeCloseTo(VIEW.w / 2, 3);
    expect(s.y).toBeCloseTo(VIEW.h / 2, 3);
  });

  test('開いたときと同じ規則：読める倍率（0.9）の姿勢なら、倍率は変えない（動かすだけ）。全体が 0.75 以上で読める図は、拡大しない', () => {
    const open = openPose(BOUNDS, VIEW, 'LR', { x: BOUNDS.x, y: 400, w: 240, h: 108 });
    expect(open.scale).toBe(READ_SCALE);
    expect(centerOn(open, BOUNDS, VIEW, fit, q).scale).toBe(READ_SCALE);
    const small: Rect = { x: 0, y: 0, w: 700, h: 300 };
    const smallFit = fitOf(natOf(small), VIEW);
    expect(smallFit).toBeGreaterThanOrEqual(OPEN_FIT_MIN);
    expect(centerOn(fitPose(smallFit), small, VIEW, smallFit, { x: 500, y: 200 }).scale).toBe(smallFit);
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

describe('開いたときの倍率（openPose・readableScale）', () => {
  const wide: Rect = { x: 100, y: -40, w: 6000, h: 2000 }; // 横長：全体に合わせると 0.2 に届かない
  const cardAt = (x: number, y: number): Rect => ({ x, y, w: 240, h: 108 });

  test('規則：全体が収まる倍率が 0.75 以上なら全体に合わせ、未満なら 0.9。境の値は、全体に合わせる側', () => {
    expect(readableScale(1)).toBe(1);
    expect(readableScale(OPEN_FIT_MIN)).toBe(OPEN_FIT_MIN);
    expect(readableScale(OPEN_FIT_MIN - 0.001)).toBe(READ_SCALE);
    expect(readableScale(0.19)).toBe(READ_SCALE);
    expect(READ_SCALE).toBe(0.9);
    expect(OPEN_FIT_MIN).toBe(0.75);
  });

  test('密度（LOD）との整合：読める倍率は、あらすじ・札まで出る（full）。開く倍率（0.75 以上）は、あらすじまで出る（full）。読める倍率でカードの字が読める大きさ（題 13px・あらすじ 11px 以上）', () => {
    expect(READ_SCALE).toBeGreaterThanOrEqual(LOD_SUMMARY);
    expect(lodOf(READ_SCALE)).toBe('full');
    expect(OPEN_FIT_MIN).toBeGreaterThan(LOD_TITLE);
    expect(lodOf(OPEN_FIT_MIN)).toBe('full');
    // カードの字（`flow.css`：題 15px・あらすじ 12.5px）を、読める倍率で画面に出したときの大きさ
    expect(15 * READ_SCALE).toBeGreaterThanOrEqual(13);
    expect(12.5 * READ_SCALE).toBeGreaterThanOrEqual(11);
  });

  test('全体が 0.75 以上：全体に合わせる（中央）。開始カードの位置は、使わない', () => {
    const small: Rect = { x: 0, y: 0, w: 700, h: 300 };
    const p = openPose(small, VIEW, 'LR', cardAt(0, 150));
    expect(p).toEqual(fitPose(fitOf(natOf(small), VIEW)));
  });

  test('LR：0.9 で、開始カードの左端が、窓の左寄り（外接の余白の分）・高さは、窓の真ん中', () => {
    const start = cardAt(wide.x, 800);
    const p = openPose(wide, VIEW, 'LR', start);
    expect(p.scale).toBe(READ_SCALE);
    expect(p).toEqual(clampPan(p, natOf(wide), VIEW)); // 移動の範囲に収まる
    const s = screenOf(p, wide, VIEW, { x: start.x - wide.x, y: start.y - wide.y });
    expect(s.x).toBeCloseTo(PAD * READ_SCALE, 3);
    const mid = screenOf(p, wide, VIEW, { x: start.x - wide.x, y: start.y - wide.y + start.h / 2 });
    expect(mid.y).toBeCloseTo(VIEW.h / 2, 3);
    expect(isShown(p, wide, VIEW, { x: start.x - wide.x, y: start.y - wide.y, w: start.w, h: start.h })).toBe(true);
  });

  test('TB：0.9 で、開始カードの上端が、窓の上寄り・横は、窓の真ん中', () => {
    const tall: Rect = { x: -40, y: 100, w: 700, h: 6000 };
    const start = cardAt(tall.x + (tall.w - 240) / 2, tall.y);
    const p = openPose(tall, VIEW, 'TB', start);
    expect(p.scale).toBe(READ_SCALE);
    const top = screenOf(p, tall, VIEW, { x: start.x - tall.x, y: start.y - tall.y });
    expect(top.y).toBeCloseTo(PAD * READ_SCALE, 3);
    const mid = screenOf(p, tall, VIEW, { x: start.x - tall.x + start.w / 2, y: start.y - tall.y });
    expect(mid.x).toBeCloseTo(VIEW.w / 2, 3);
  });

  test('開始カードが、外接の端から離れていても、その高さ（LR）が、窓の真ん中に来る。外接の外へは、はみ出さない', () => {
    const start = cardAt(wide.x + 1500, 700); // 途中にある開始カード
    const p = openPose(wide, VIEW, 'LR', start);
    const mid = screenOf(p, wide, VIEW, { x: start.x - wide.x + start.w / 2, y: start.y - wide.y + start.h / 2 });
    expect(mid.y).toBeCloseTo(VIEW.h / 2, 3);
    expect(p).toEqual(clampPan(p, natOf(wide), VIEW));
  });

  test('開始カードがなければ（空のフロー）、全体表示', () => {
    expect(openPose(wide, VIEW, 'LR', null)).toEqual(fitPose(fitOf(natOf(wide), VIEW)));
  });

  test('開始カード：最初の start・なければ 1 番目。skip（削除したカード）は、数えない', () => {
    const c = (
      id: string,
      kind: 'start' | 'step',
    ): { card: { id: string; kind: 'start' | 'step'; title: string } } & Rect => ({
      card: { id, kind, title: id },
      x: 0,
      y: 0,
      w: 1,
      h: 1,
    });
    const cards = [c('a', 'step'), c('b', 'start'), c('c', 'start')];
    expect(startCard(cards)?.card.id).toBe('b');
    expect(startCard([c('a', 'step'), c('b', 'step')])?.card.id).toBe('a');
    expect(startCard(cards, (id) => id === 'b')?.card.id).toBe('c');
    expect(startCard(cards, (id) => id !== 'a')?.card.id).toBe('a');
    expect(startCard([c('a', 'step'), c('b', 'step')], (id) => id === 'a')?.card.id).toBe('b');
    expect(startCard([])).toBeNull();
  });
});

describe('resizedPose（窓の大きさが変わった）', () => {
  const nat = natOf(BOUNDS);
  const small = { w: 600, h: 400 };

  test('全体表示のままだったなら、新しい窓の全体表示に合わせ直す', () => {
    const was = fitOf(nat, small);
    expect(resizedPose(fitPose(was), nat, small, VIEW)).toEqual(fitPose(fitOf(nat, VIEW)));
  });

  test('読める倍率（0.9）・動かした位置は、保つ（移動の範囲には収める）', () => {
    const open: Pose = { scale: READ_SCALE, x: 120, y: 0 };
    expect(resizedPose(open, nat, VIEW, { w: 900, h: 640 })).toEqual(clampPan(open, nat, { w: 900, h: 640 }));
    expect(resizedPose(open, nat, VIEW, { w: 900, h: 640 }).scale).toBe(READ_SCALE);
  });

  test('前の大きさが 0（隠れていた）なら、全体表示だったとは見ない：開いた倍率・位置を、全体表示に戻さない', () => {
    const open: Pose = { scale: READ_SCALE, x: 120, y: 0 };
    expect(fitOf(nat, { w: 0, h: 0 })).toBe(1); // 0 の窓に、`fitOf` は 1 を返す（だから、見分ける）
    expect(resizedPose(open, nat, { w: 0, h: 0 }, VIEW)).toEqual(clampPan(open, nat, VIEW));
    expect(resizedPose(open, nat, { w: VIEW.w, h: 0 }, VIEW).scale).toBe(READ_SCALE);
  });

  test('新しい大きさが 0（隠れている間）なら、姿勢は、そのまま。戻ったとき（前が 0）も、保つ', () => {
    const open: Pose = { scale: READ_SCALE, x: 120, y: 0 };
    const hidden = resizedPose(open, nat, VIEW, { w: 0, h: 0 });
    expect(hidden).toEqual(open);
    expect(resizedPose(hidden, nat, { w: 0, h: 0 }, VIEW)).toEqual(clampPan(open, nat, VIEW));
  });

  test('新しい窓の全体表示より小さい倍率には、ならない（下限は全体表示）', () => {
    const tiny: Pose = { scale: 0.05, x: 0, y: 0 };
    expect(resizedPose(tiny, nat, VIEW, VIEW).scale).toBe(fitOf(nat, VIEW));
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
  test('2 点は 1 本の曲線・3 点以上は、すべての点を通る曲線・2 点未満は空', () => {
    expect(edgePath([], 'LR')).toBe('');
    expect(edgePath([{ x: 1, y: 2 }], 'TB')).toBe('');
    expect(
      edgePath(
        [
          { x: 0, y: 0 },
          { x: 10, y: 5 },
        ],
        'LR',
      ),
    ).toBe('M0 0C5 0 5 5 10 5');
    const d = edgePath(
      [
        { x: 0, y: 0 },
        { x: 50, y: 20 },
        { x: 100, y: 0 },
      ],
      'LR',
    );
    expect(d.startsWith('M0 0C')).toBe(true);
    expect(d.match(/C/g)).toHaveLength(2);
    expect(d.endsWith('100 0')).toBe(true);
    expect(d).toMatch(/^[MC0-9. -]+$/); // 数値と命令だけ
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

describe('ホイール：ふつうのホイール＝移動・Ctrl／⌘ ＋ ホイール＝拡大縮小', () => {
  test('isZoomWheel：Ctrl か ⌘ が付いたときだけ（つまむ動きは、Ctrl つきのホイールで届く）', () => {
    expect(isZoomWheel({ ctrlKey: false, metaKey: false })).toBe(false);
    expect(isZoomWheel({ ctrlKey: true, metaKey: false })).toBe(true);
    expect(isZoomWheel({ ctrlKey: false, metaKey: true })).toBe(true);
  });

  test('wheelPx：px はそのまま・行は 16px・ページは窓の大きさ', () => {
    expect(wheelPx(30, 0, 700)).toBe(30);
    expect(wheelPx(3, 1, 700)).toBe(48);
    expect(wheelPx(1, 2, 700)).toBe(700);
    expect(wheelPx(-2, 2, 500)).toBe(-1000);
  });

  test('zoomWheelFactor：上へ回すと拡大・下へで縮小。つまむ動き（小さな deltaY）も、強めに効く。大きな値は、拡大表示（wheelFactor）と同じ', () => {
    expect(zoomWheelFactor(-100, 0)).toBeGreaterThan(1);
    expect(zoomWheelFactor(100, 0)).toBeLessThan(1);
    expect(zoomWheelFactor(0, 0)).toBe(1);
    expect(zoomWheelFactor(-5, 0)).toBeGreaterThan(1.03); // つまむ：1 回が 5px でも、3% 以上
    expect(zoomWheelFactor(-5, 0)).toBeLessThan(zoomWheelFactor(-19, 0));
    expect(zoomWheelFactor(-100, 0)).toBeCloseTo(Math.exp(0.15), 6);
    expect(zoomWheelFactor(-3, 1)).toBeCloseTo(Math.exp(3 * 16 * 0.0015), 6); // 行
  });

  test('panByWheel：下へ回すと、図は上へ動く（読み進める）・移動の範囲を超えない・倍率は変えない・全体表示（動かす余地のない窓）は動かない', () => {
    const nat = natOf(BOUNDS);
    const pose: Pose = { scale: 1, x: 0, y: 0 };
    const down = panByWheel(pose, 0, 120, nat, VIEW);
    expect(down).toEqual({ scale: 1, x: 0, y: -120 });
    const right = panByWheel(pose, 80, 0, nat, VIEW);
    expect(right.x).toBe(-80);
    const far = panByWheel(pose, 0, 1e6, nat, VIEW);
    expect(far).toEqual(clampPan({ scale: 1, x: 0, y: -1e6 }, nat, VIEW));
    expect(far.y).toBeGreaterThan(-1e6);
    expect(far.scale).toBe(1);
    const fit = fitOf(nat, VIEW);
    expect(panByWheel(fitPose(fit), 0, 300, nat, VIEW)).toEqual(fitPose(fit)); // 全体が収まっている：動かない
  });
});
