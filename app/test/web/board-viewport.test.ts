// @vitest-environment jsdom
// ボードの純粋な計算（F78・`web/board/viewport.ts`・`compareMath.ts`・`boardNav.ts`・`boardEsc.ts`・`layout/frameNav.ts`）：舞台の拡大縮小・移動・ホイール・画像の版の選び・仕切り・← → の効く／効かない・Esc で戻る先・一覧の矢印キー。
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { BoardFrame } from '../../src/shared/board';
import { backView } from '../../src/web/board/boardEsc';
import { boardKeyDir, boardKeysBlocked, keyTargetBlocked } from '../../src/web/board/boardNav';
import {
  clipOf,
  compareNat,
  DIVIDER_DEFAULT,
  dividerAt,
  jumpIndex,
  pairOf,
  picOf,
  picsOf,
  SIDE_GAP,
} from '../../src/web/board/compareMath';
import { fitOf, natOfFrame, pctOf, refitted, resizedPose, transformOf, wheelPose } from '../../src/web/board/viewport';
import { nextFrameIndex } from '../../src/web/layout/frameNav';
import { clampPan, fitPose, ZOOM_MAX } from '../../src/web/lib/zoom';
import { resetBoardSel, useBoardSel } from '../../src/web/store/boardSel';
import { initialUi, useUi } from '../../src/web/store/ui';

const VIEW = { w: 1000, h: 800 };
const NAT = { w: 1600, h: 1200 };
const RECT = { left: 0, top: 0, width: 1000, height: 800 };
const wheel = (over: Partial<Parameters<typeof wheelPose>[1]> = {}) => ({
  deltaX: 0,
  deltaY: 100,
  deltaMode: 0,
  ctrlKey: false,
  metaKey: false,
  clientX: 500,
  clientY: 400,
  ...over,
});

describe('舞台の大きさ・全体表示', () => {
  test('中身の大きさ：画像の大きさ（asset）。画像がまだない（asset なし）ときは、枠の縦横比で、長い辺が 1200 の仮の大きさ', () => {
    expect(natOfFrame({ asset: { w: 640, h: 480, sha: '0123456789abcdef', rev: 1, hist: [] } }, '16:9')).toEqual({
      w: 640,
      h: 480,
    });
    expect(natOfFrame({}, '4:3')).toEqual({ w: 1200, h: 900 });
    expect(natOfFrame({}, '16:9')).toEqual({ w: 1200, h: 675 });
    expect(natOfFrame({}, '9:16')).toEqual({ w: 675, h: 1200 });
    expect(natOfFrame({}, '1:1')).toEqual({ w: 1200, h: 1200 });
  });

  test('全体表示：窓の 92%・90% に収まる最大。小さな画像は、2 倍まで（窓いっぱいに引き伸ばさない）', () => {
    expect(fitOf(NAT, VIEW)).toBeCloseTo(0.575); // 920 / 1600
    expect(fitOf({ w: 40, h: 30 }, VIEW)).toBe(2);
    expect(fitOf({ w: 0, h: 0 }, VIEW)).toBe(1); // 大きさが分からない
  });

  test('transform：中身の中心が、窓の中心から、pose の分だけ離れる（全体表示は、窓の中央）', () => {
    const fit = fitOf(NAT, VIEW);
    expect(transformOf(fitPose(fit), NAT, VIEW)).toBe(`translate(40px, 55px) scale(${fit})`); // (1000 − 1600 × 0.575) / 2・(800 − 1200 × 0.575) / 2
    expect(transformOf({ scale: 1, x: 100, y: -50 }, NAT, VIEW)).toBe('translate(-200px, -250px) scale(1)');
  });

  test('倍率の表示（％）は、丸める', () => {
    expect(pctOf(0.5749)).toBe(57);
    expect(pctOf(1)).toBe(100);
    expect(pctOf(8)).toBe(800);
  });

  test('窓の大きさが変わった：全体表示のままなら、新しい窓に合わせ直す。拡大していれば、倍率・位置を保つ（範囲に収める）。0 の窓は、動かさない', () => {
    const prev = { w: 1000, h: 800 };
    const next = { w: 600, h: 500 };
    expect(resizedPose(fitPose(fitOf(NAT, prev)), NAT, prev, next)).toEqual(fitPose(fitOf(NAT, next)));
    const zoomed = { scale: 2, x: 300, y: 0 };
    expect(resizedPose(zoomed, NAT, prev, next)).toEqual(clampPan(zoomed, NAT, next));
    expect(resizedPose(zoomed, NAT, prev, { w: 0, h: 0 })).toBe(zoomed); // 隠れている間
    // 前の大きさが 0（隠れていた）：全体表示だったとは見ない（動かした位置を戻さない）
    expect(resizedPose(zoomed, NAT, { w: 0, h: 0 }, next)).toEqual(clampPan(zoomed, NAT, next));
  });

  test('refitted：中身が変わったら、全体表示', () => {
    expect(refitted({ w: 800, h: 600 }, VIEW)).toEqual(fitPose(fitOf({ w: 800, h: 600 }, VIEW)));
  });
});

describe('ホイール：ふつうのホイール＝移動・Ctrl／⌘ ＋ ホイール＝拡大縮小', () => {
  const fit = fitOf(NAT, VIEW);

  test('拡大していない（全体表示）とき、ふつうのホイールは、何もしない（null：preventDefault もしない）', () => {
    expect(wheelPose(fitPose(fit), wheel(), RECT, NAT, VIEW, fit)).toBeNull();
    expect(wheelPose(fitPose(fit), wheel({ deltaX: 40, deltaY: 0 }), RECT, NAT, VIEW, fit)).toBeNull();
  });

  test('拡大していれば、ふつうのホイールは移動（下へ回すと、図は上へ）。範囲を越えない', () => {
    const z = { scale: 2, x: 0, y: 0 };
    expect(wheelPose(z, wheel({ deltaY: 120 }), RECT, NAT, VIEW, fit)).toEqual({ scale: 2, x: 0, y: -120 });
    expect(wheelPose(z, wheel({ deltaX: 60, deltaY: 0 }), RECT, NAT, VIEW, fit)).toEqual({ scale: 2, x: -60, y: 0 });
    const far = wheelPose(z, wheel({ deltaY: 99999, deltaMode: 0 }), RECT, NAT, VIEW, fit);
    expect(far).toEqual(clampPan({ scale: 2, x: 0, y: -99999 }, NAT, VIEW)); // 範囲の端で止まる
    expect(far?.y).toBeGreaterThan(-99999);
  });

  test('Ctrl／⌘ ＋ ホイール：拡大縮小（上へ回すと拡大）。全体表示より小さくしない・800% を超えない', () => {
    const up = wheelPose(fitPose(fit), wheel({ ctrlKey: true, deltaY: -300 }), RECT, NAT, VIEW, fit);
    expect(up?.scale).toBeGreaterThan(fit);
    const meta = wheelPose(fitPose(fit), wheel({ metaKey: true, deltaY: -300 }), RECT, NAT, VIEW, fit);
    expect(meta?.scale).toBeGreaterThan(fit);
    const down = wheelPose(fitPose(fit), wheel({ ctrlKey: true, deltaY: 300 }), RECT, NAT, VIEW, fit);
    expect(down).toEqual(fitPose(fit)); // 下限は、全体に合わせる。それでも null にしない（ブラウザのページ拡大にしない）
    let p = fitPose(fit);
    for (let i = 0; i < 40; i++) p = wheelPose(p, wheel({ ctrlKey: true, deltaY: -300 }), RECT, NAT, VIEW, fit) ?? p;
    expect(p.scale).toBe(ZOOM_MAX);
  });

  test('拡大の中心は、カーソルの下の点（動かない）', () => {
    const cursor = { x: 700, y: 300 }; // 窓の中心 (500, 400) から (+200, −100)
    const before = fitPose(fit);
    const after = wheelPose(
      before,
      wheel({ ctrlKey: true, deltaY: -300, clientX: cursor.x, clientY: cursor.y }),
      RECT,
      NAT,
      VIEW,
      fit,
    );
    expect(after).not.toBeNull();
    const k = (after?.scale ?? 1) / before.scale;
    // 点 c = (p − t) / s が、拡大の前後で同じ（範囲の制限に当たらないだけ拡大が小さいとき）
    expect((200 - (after?.x ?? 0)) / k).toBeCloseTo(200 - before.x, 1);
  });
});

describe('画像の版（compareMath）', () => {
  const frame = (rev: number, hist: Array<[string, number]> = []): BoardFrame => ({
    id: 'f',
    image: `v${rev}.png`,
    title: 'F',
    asset: {
      w: 800,
      h: 600,
      sha: '0123456789abcdef',
      rev,
      hist: hist.map(([image, r]) => ({ image, w: 700, h: 500, sha: '0000000000000001', rev: r })),
    },
  });

  test('picsOf：新しい順（いまの画像 → hist）。asset がなければ、いまの画像だけ（rev・大きさは null）', () => {
    expect(
      picsOf(
        frame(3, [
          ['v2.png', 2],
          ['v1.png', 1],
        ]),
      ).map((p) => [p.image, p.rev, p.current]),
    ).toEqual([
      ['v3.png', 3, true],
      ['v2.png', 2, false],
      ['v1.png', 1, false],
    ]);
    expect(picsOf({ id: 'f', image: 'x.png', title: 'F' })).toEqual([
      { image: 'x.png', rev: null, w: null, h: null, current: true },
    ]);
  });

  test('picOf：rev の版。null・消えた版は、いまの画像', () => {
    const pics = picsOf(frame(2, [['v1.png', 1]]));
    expect(picOf(pics, 1).image).toBe('v1.png');
    expect(picOf(pics, null).image).toBe('v2.png');
    expect(picOf(pics, 99).image).toBe('v2.png');
  });

  test('pairOf：画像の版が 1 つなら null（比べられない）。既定は、左＝1 つ前・右＝いまの画像。選びがあれば、それ', () => {
    expect(pairOf(picsOf(frame(1)))).toBeNull();
    const pics = picsOf(
      frame(3, [
        ['v2.png', 2],
        ['v1.png', 1],
      ]),
    );
    const d = pairOf(pics);
    expect([d?.left.image, d?.right.image]).toEqual(['v2.png', 'v3.png']);
    const s = pairOf(pics, { left: 1, right: 2 });
    expect([s?.left.image, s?.right.image]).toEqual(['v1.png', 'v2.png']);
    // 消えた版の選びは、いまの画像になり、右と同じになるので、1 つ前へ（既定と同じ）
    const gone = pairOf(pics, { left: 99 });
    expect([gone?.left.image, gone?.right.image]).toEqual(['v2.png', 'v3.png']);
  });

  test('pairOf：左右が同じ版になったら、左は、右の 1 つ前に動かす（同じ画像を、2 回見比べない）', () => {
    const pics = picsOf(
      frame(3, [
        ['v2.png', 2],
        ['v1.png', 1],
      ]),
    );
    const same = pairOf(pics, { left: 3, right: 3 });
    expect(same?.right.image).toBe('v3.png');
    expect(same?.left.image).not.toBe('v3.png');
    const mid = pairOf(pics, { left: 2, right: 2 });
    expect([mid?.left.image, mid?.right.image]).toEqual(['v1.png', 'v2.png']);
  });

  test('進み具合の線：位置（0〜1）が指すフレームの添字。切り捨て・両端は、0 と最後に収める', () => {
    expect([0, 0.24, 0.25, 0.5, 0.999].map((f) => jumpIndex(f, 4))).toEqual([0, 0, 1, 2, 3]);
    expect([jumpIndex(1, 4), jumpIndex(-0.2, 4), jumpIndex(7, 4)]).toEqual([3, 0, 3]);
    expect(jumpIndex(0.5, 1)).toBe(0);
  });

  test('仕切り：画面の x → 0〜1（箱の外は端・幅 0 は既定）。0〜1 に収める・丸める。clip-path は、左の版を、仕切りまで見せる', () => {
    expect(dividerAt(250, { left: 0, width: 1000 })).toBe(0.25);
    expect(dividerAt(-40, { left: 0, width: 1000 })).toBe(0);
    expect(dividerAt(5000, { left: 0, width: 1000 })).toBe(1);
    expect(dividerAt(300, { left: 100, width: 400 })).toBe(0.5);
    expect(dividerAt(300, { left: 100, width: 0 })).toBe(DIVIDER_DEFAULT);
    expect(dividerAt(Number.NaN, { left: 0, width: 100 })).toBe(DIVIDER_DEFAULT);
    expect(clipOf(0.5)).toBe('inset(0 50% 0 0)');
    expect(clipOf(0)).toBe('inset(0 100% 0 0)');
    expect(clipOf(1)).toBe('inset(0 0% 0 0)');
    expect(clipOf(2)).toBe('inset(0 0% 0 0)'); // 範囲の外は、端
  });

  test('並べるときの全体の大きさ：広い窓は左右・狭い窓は上下。重ねるは、1 枚ぶん', () => {
    const one = { w: 800, h: 600 };
    expect(compareNat(one, 'slider', false)).toEqual(one);
    expect(compareNat(one, 'side', false)).toEqual({ w: 1600 + SIDE_GAP, h: 600 });
    expect(compareNat(one, 'side', true)).toEqual({ w: 800, h: 1200 + SIDE_GAP });
  });
});

describe('← →（boardNav）', () => {
  const key = (k: string, over: Record<string, unknown> = {}) => ({
    key: k,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    isComposing: false,
    keyCode: 0,
    defaultPrevented: false,
    ...over,
  });

  test('← ＝ 前・→ ＝ 次。修飾キーつき・変換中・ほかが preventDefault 済みは、効かない。他のキーも', () => {
    expect(boardKeyDir(key('ArrowLeft'))).toBe('prev');
    expect(boardKeyDir(key('ArrowRight'))).toBe('next');
    for (const m of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'])
      expect(boardKeyDir(key('ArrowRight', { [m]: true }))).toBeNull();
    expect(boardKeyDir(key('ArrowRight', { isComposing: true }))).toBeNull();
    expect(boardKeyDir(key('ArrowRight', { keyCode: 229 }))).toBeNull();
    expect(boardKeyDir(key('ArrowRight', { defaultPrevented: true }))).toBeNull();
    for (const k of ['ArrowUp', 'ArrowDown', 'Home', 'End', 'PageDown', ' ', 'Enter', 'Escape'])
      expect(boardKeyDir(key(k))).toBeNull();
  });

  test('フォーカスのある要素が ← → を自分で使うとき（入力欄・select・スライダー〔比較の仕切り：range〕・role・編集できる要素・浮かぶカードの中）は、効かない', () => {
    const el = (html: string): Element => {
      const d = document.createElement('div');
      d.innerHTML = html;
      document.body.append(d);
      return d.firstElementChild as Element;
    };
    expect(keyTargetBlocked(el('<input type="range">'))).toBe(true);
    expect(keyTargetBlocked(el('<input type="text">'))).toBe(true);
    expect(keyTargetBlocked(el('<textarea></textarea>'))).toBe(true);
    expect(keyTargetBlocked(el('<select></select>'))).toBe(true);
    expect(keyTargetBlocked(el('<div role="slider" tabindex="0"></div>'))).toBe(true);
    expect(keyTargetBlocked(el('<div contenteditable="true"></div>'))).toBe(true);
    expect(keyTargetBlocked(el('<div class="max-pop"><button>x</button></div>').querySelector('button'))).toBe(true);
    expect(keyTargetBlocked(el('<button>x</button>'))).toBe(false);
    expect(keyTargetBlocked(document.body)).toBe(false);
    expect(keyTargetBlocked(null)).toBe(false);
  });

  describe('画面の状態', () => {
    beforeEach(() => {
      resetBoardSel();
      useUi.setState(initialUi());
      useBoardSel
        .getState()
        .publish('d/root', 'd/root/1', { aspect: '4:3', frames: [{ id: 'a', image: 'a.png', title: 'A' }] });
    });
    afterEach(() => {
      resetBoardSel();
      document.body.innerHTML = '';
    });

    test('グリッドでは効かない。ストリップ・フォーカス・比較では効く', () => {
      expect(boardKeysBlocked()).toBe(true); // 既定は、グリッド
      for (const v of ['strip', 'draw', 'compare'] as const) {
        useBoardSel.getState().setView(v);
        expect(boardKeysBlocked(), v).toBe(false);
      }
      useBoardSel.getState().setView('grid');
      expect(boardKeysBlocked()).toBe(true);
    });

    test('ボードを描いていないとき・ダイアログ・拡大表示・概観・開いている層が出ているときは、効かない', () => {
      useBoardSel.getState().setView('strip');
      expect(boardKeysBlocked()).toBe(false);
      useUi.setState({ dialog: 'submit' });
      expect(boardKeysBlocked()).toBe(true);
      useUi.setState({ dialog: null });
      document.body.innerHTML = '<dialog open></dialog>';
      expect(boardKeysBlocked()).toBe(true);
      document.body.innerHTML = '';
      expect(boardKeysBlocked()).toBe(false);
      useBoardSel.getState().retract('d/root');
      expect(boardKeysBlocked()).toBe(true);
    });
  });
});

describe('Esc で戻る先（boardEsc）', () => {
  test('ストリップ → グリッド・フォーカス／比較 → 入る前の view・グリッド → なし', () => {
    expect(backView('grid', 'grid')).toBeNull();
    expect(backView('strip', 'grid')).toBe('grid');
    expect(backView('strip', 'strip')).toBe('grid'); // フォーカス → ストリップ（prev はストリップのまま）→ Esc：グリッドへ（動かないままにしない）
    expect(backView('draw', 'strip')).toBe('strip');
    expect(backView('draw', 'grid')).toBe('grid');
    expect(backView('compare', 'strip')).toBe('strip');
  });
});

describe('左の一覧の矢印キー（frameNav）', () => {
  const nav = (key: string, over: Record<string, unknown> = {}) => ({
    key,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    isComposing: false,
    keyCode: 0,
    ...over,
  });

  test('↑↓・Home・End で、フレームの間を動く（端は動かない・範囲の外へ出ない）。← →・他のキー・修飾キー・変換中は、処理しない', () => {
    expect(nextFrameIndex(nav('ArrowDown'), 1, 5)).toBe(2);
    expect(nextFrameIndex(nav('ArrowUp'), 1, 5)).toBe(0);
    expect(nextFrameIndex(nav('ArrowUp'), 0, 5)).toBe(0);
    expect(nextFrameIndex(nav('ArrowDown'), 4, 5)).toBe(4);
    expect(nextFrameIndex(nav('Home'), 3, 5)).toBe(0);
    expect(nextFrameIndex(nav('End'), 1, 5)).toBe(4);
    for (const k of ['ArrowLeft', 'ArrowRight', 'Enter', 'a']) expect(nextFrameIndex(nav(k), 1, 5)).toBeNull();
    expect(nextFrameIndex(nav('ArrowDown', { shiftKey: true }), 1, 5)).toBeNull();
    expect(nextFrameIndex(nav('ArrowDown', { isComposing: true }), 1, 5)).toBeNull();
    expect(nextFrameIndex(nav('ArrowDown'), 0, 0)).toBeNull();
  });
});
