// @vitest-environment jsdom
// ← → の「標準を優先して、効かせない」規則（`lib/arrowKeys.ts`：スライド表示・ボードの共通）：向き・フォーカスのある要素・開いている層。
import { afterEach, describe, expect, test } from 'vitest';
import { arrowDir, keyTargetBlocked, openLayerPresent } from '../../../src/web/lib/arrowKeys';

afterEach(() => {
  document.body.innerHTML = '';
});

const kd = (init: KeyboardEventInit & { keyCode?: number } = {}): KeyboardEvent => {
  const { keyCode, ...rest } = init;
  const e = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true, ...rest });
  if (keyCode !== undefined) Object.defineProperty(e, 'keyCode', { value: keyCode });
  return e;
};

describe('arrowDir：← → だけ。修飾キー・変換中・抑止済みは、向きなし', () => {
  test('← ＝ prev・→ ＝ next', () => {
    expect(arrowDir(kd({ key: 'ArrowLeft' }))).toBe('prev');
    expect(arrowDir(kd({ key: 'ArrowRight' }))).toBe('next');
  });
  test.each([
    'ArrowUp',
    'ArrowDown',
    'Home',
    'End',
    'PageUp',
    'PageDown',
    ' ',
    'Enter',
    'Escape',
    'Tab',
    'h',
    'l',
    'Left',
  ])('%s：向きなし（足さない）', (key) => expect(arrowDir(kd({ key }))).toBeNull());
  test.each([
    { shiftKey: true },
    { ctrlKey: true },
    { altKey: true },
    { metaKey: true },
    { isComposing: true },
    { keyCode: 229 },
  ])('%j：向きなし', (extra) => expect(arrowDir(kd(extra))).toBeNull());
  test('ほかの処理が `preventDefault` 済み：向きなし', () => {
    const e = kd();
    e.preventDefault();
    expect(arrowDir(e)).toBeNull();
  });
});

describe('keyTargetBlocked：← → を自分で使う要素', () => {
  const mk = (html: string): Element => {
    const host = document.createElement('div');
    host.innerHTML = html;
    document.body.append(host);
    return host.firstElementChild as Element;
  };
  test.each([
    '<input>',
    '<input type="range">',
    '<textarea></textarea>',
    '<select><option>a</option></select>',
    '<div contenteditable="true">x</div>',
    '<div contenteditable>x</div>',
    '<div contenteditable="plaintext-only">x</div>',
    '<video controls></video>',
    '<audio controls></audio>',
    ...[
      'slider',
      'tab',
      'tablist',
      'radio',
      'radiogroup',
      'menu',
      'menuitem',
      'listbox',
      'option',
      'combobox',
      'spinbutton',
      'textbox',
      'scrollbar',
      'separator',
    ].map((r) => `<div role="${r}" tabindex="0"></div>`),
    '<div role="SLIDER" tabindex="0"></div>',
    '<div role="slider presentation" tabindex="0"></div>',
    '<div class="max-pop"><button type="button">添付</button></div>',
  ])('%s：使う', (html) => {
    const root = mk(html);
    const target = root.querySelector('button') ?? root;
    expect(keyTargetBlocked(target)).toBe(true);
  });
  test.each([
    '<button type="button">b</button>',
    '<a href="#x">a</a>',
    '<p>本文</p>',
    '<div contenteditable="false">x</div>',
    '<div role="group" aria-label="スライドの操作"></div>',
    '<div role="progressbar"></div>',
    '<div role="toolbar"><span>最大表示の操作</span></div>',
  ])('%s：使わない（動かす）', (html) => {
    expect(keyTargetBlocked(mk(html))).toBe(false);
  });
  test('要素でないもの（窓・文書・null）：使わない', () => {
    expect(keyTargetBlocked(null)).toBe(false);
    expect(keyTargetBlocked(document)).toBe(false);
    expect(keyTargetBlocked(window)).toBe(false);
  });
});

describe('openLayerPresent：開いている層', () => {
  const put = (html: string): void => {
    document.body.innerHTML = html;
  };
  test.each([
    '<dialog open></dialog>',
    '<div role="dialog"></div>',
    '<div role="alertdialog"></div>',
    '<div aria-modal="true"></div>',
  ])('%s：ある', (html) => {
    put(html);
    expect(openLayerPresent()).toBe(true);
  });
  test.each([
    '',
    '<dialog></dialog>',
    '<div role="dialog" hidden></div>',
    '<div id="lightbox" aria-modal="true" hidden></div>',
    '<div role="group"></div>',
  ])('%j：ない（閉じた・`hidden` のまま置いてある枠は、数えない）', (html) => {
    put(html);
    expect(openLayerPresent()).toBe(false);
  });
});
