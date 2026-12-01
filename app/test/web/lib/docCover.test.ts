// @vitest-environment jsdom
// 上端を覆う固定のバー（`lib/docCover.ts`）：本文を動かす量は、バーの高さを引いた「見える範囲」で決まる。バーのない容器（Markdown のページ）は、従来どおり。
import { expect, test } from 'vitest';
import { alignDelta, centerDelta, coverTop } from '../../../src/web/lib/docCover';

test('centerDelta：物の中央を、見える範囲（バーの下〜下端）の中央へ。バーがなければ（cover 0）、容器全体の中央', () => {
  const s = { top: 44, height: 800 }; // 容器：画面の 44〜844
  const r = { top: 1000, height: 100 }; // 物：中央は 1050
  expect(centerDelta(r, s, 0)).toBe(1050 - (44 + 400)); // 従来：容器の中央（444）
  expect(centerDelta(r, s, 31)).toBe(1050 - (44 + 31 + (800 - 31) / 2)); // バー 31px：見える範囲 75〜844 の中央（459.5）
  // 動かした結果、物の上端は、バーの下に来る（隠れない）
  const after = r.top - centerDelta(r, s, 31);
  expect(after).toBeGreaterThanOrEqual(44 + 31);
});

test('centerDelta：高い物でも、中央をそろえる（上端がバーに隠れるかは、呼ぶ側が決める）', () => {
  expect(centerDelta({ top: 500, height: 2000 }, { top: 0, height: 900 }, 40)).toBe(1500 - (40 + 430));
});

test('alignDelta：見出しの上端を、容器の上端から inset の位置へ', () => {
  expect(alignDelta(900, 44, 39)).toBe(900 - 83);
  expect(alignDelta(60, 44, 39)).toBe(-23); // 上へ戻す（負）
});

test('coverTop：HTML のページのバー（#docscroll > #article > .pagebar）の高さ。ないとき・直下でないものは 0', () => {
  const scroller = document.createElement('div');
  scroller.id = 'docscroll';
  expect(coverTop(scroller)).toBe(0);
  scroller.innerHTML = '<article id="article" class="htmlpage"><div class="pagebar"></div></article>';
  const bar = scroller.querySelector<HTMLElement>('.pagebar') as HTMLElement;
  Object.defineProperty(bar, 'offsetHeight', { value: 31 });
  expect(coverTop(scroller)).toBe(31);
  // html-app の枠の見出し（本文の中の `.cap`）は、数えない
  const md = document.createElement('div');
  md.innerHTML = '<article id="article"><div class="htmlapp"><div class="pagebar"></div></div></article>';
  expect(coverTop(md)).toBe(0);
});
