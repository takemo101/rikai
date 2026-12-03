// @vitest-environment jsdom
// 枠の中の要素へ Tab で移ったとき、固定のバーの下に隠れない（`htmlpage/pageFocus.ts`）：枠にフォーカスがある間だけ、容器の上端の余白にバーの高さを付ける。
// 実際のブラウザの、スクロールの量は、e2e（`page-frame-hit.spec.ts`）で確かめる。ここは、付ける・外す契機だけ。
import { beforeEach, expect, test } from 'vitest';
import { padWhileFramed } from '../../../src/web/htmlpage/pageFocus';

let scroller: HTMLElement;
let iframe: HTMLIFrameElement;
let button: HTMLButtonElement;

beforeEach(() => {
  document.body.innerHTML =
    '<div id="docscroll"><article id="article"><div class="pagebar"><button id="b">要素を選ぶ</button></div><iframe></iframe></article></div>';
  scroller = document.getElementById('docscroll') as HTMLElement;
  iframe = document.querySelector('iframe') as HTMLIFrameElement;
  button = document.getElementById('b') as HTMLButtonElement;
  Object.defineProperty(document.querySelector('.pagebar'), 'offsetHeight', { value: 31 });
});

const padding = (): string => scroller.style.getPropertyValue('scroll-padding-top');
/** 利用者が、枠の中へ Tab で移った：この画面の窓に `blur` が届き、フォーカスは枠にある */
const enterFrame = (): void => {
  iframe.focus();
  window.dispatchEvent(new Event('blur'));
};

test('枠にフォーカスが移ると、バーの高さを余白にする。この画面の要素へ戻ると、外す', () => {
  padWhileFramed(iframe, scroller);
  expect(padding()).toBe('');
  enterFrame();
  expect(padding()).toBe('31px');
  button.focus(); // バーのボタンへ戻る：余白が残ると、ボタンが「余白の中」で、本文が跳ねる
  expect(padding()).toBe('');
});

test('窓が、枠以外にフォーカスがあるまま blur しても（別のアプリへ移った）、付けない', () => {
  padWhileFramed(iframe, scroller);
  button.focus();
  window.dispatchEvent(new Event('blur'));
  expect(padding()).toBe('');
});

test('外す関数：リスナーを外し、付けていた余白も戻す（枠を作り直すとき）', () => {
  const off = padWhileFramed(iframe, scroller);
  enterFrame();
  expect(padding()).toBe('31px');
  off();
  expect(padding()).toBe('');
  enterFrame();
  expect(padding()).toBe('');
});
