// @vitest-environment jsdom
// 本文の見え方（F66）：保存値の項目ごとの検査・`<html data-view-*>`・保存と復帰・theme-init.js（描く前に付ける小さなスクリプト）が parseView と同じ規則であること。
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { loadUi, UI_KEY } from '../../../src/web/lib/storage';
import { applyViewPrefs, DEFAULT_VIEW, parseView, VIEW_CHOICES } from '../../../src/web/lib/viewPrefs';
import { useUi } from '../../../src/web/store/ui';
import { resetAll } from '../helpers';

const root = document.documentElement;
const attrs = () => ({
  width: root.getAttribute('data-view-width'),
  font: root.getAttribute('data-view-font'),
  size: root.getAttribute('data-view-size'),
});
const clearAttrs = () => {
  for (const k of ['width', 'font', 'size']) root.removeAttribute(`data-view-${k}`);
};

beforeEach(() => {
  resetAll();
  clearAttrs();
});
afterEach(() => {
  vi.unstubAllGlobals();
  clearAttrs();
});

test('parseView：項目ごとに検査する。知らない値・型違いの項目だけ既定に戻り、ほかの項目は保たれる', () => {
  expect(parseView({ width: 'wide', font: 'mincho', size: 'large' })).toEqual({
    width: 'wide',
    font: 'mincho',
    size: 'large',
  });
  expect(parseView({ width: 'wide', font: 'comic', size: 7 })).toEqual({ ...DEFAULT_VIEW, width: 'wide' });
  expect(parseView({ width: 'Wide', font: 'mincho' })).toEqual({ ...DEFAULT_VIEW, font: 'mincho' });
  for (const bad of [undefined, null, 'wide', 1, true, [], {}])
    expect(parseView(bad), String(bad)).toEqual(DEFAULT_VIEW);
  // 既定の値は、選べる値の中にある（表示の順の、真ん中・先頭）
  for (const key of ['width', 'font', 'size'] as const)
    expect(VIEW_CHOICES[key].map(([id]) => id as string)).toContain(DEFAULT_VIEW[key]);
});

test('applyViewPrefs：既定でない値だけ属性にする（既定は、属性なし＝従来の見た目）', () => {
  applyViewPrefs({ width: 'narrow', font: 'mincho', size: 'large' });
  expect(attrs()).toEqual({ width: 'narrow', font: 'mincho', size: 'large' });
  applyViewPrefs({ width: 'normal', font: 'mincho', size: 'small' });
  expect(attrs()).toEqual({ width: null, font: 'mincho', size: 'small' });
  applyViewPrefs(DEFAULT_VIEW);
  expect(attrs()).toEqual({ width: null, font: null, size: null });
});

test('ストア：選ぶと、属性と保存に反映する（ほかの設定・ほかの項目は保つ）。「既定に戻す」で、3 つとも既定', () => {
  useUi.getState().setTheme('dark');
  useUi.getState().setView({ width: 'wide' });
  useUi.getState().setView({ size: 'small' });
  expect(useUi.getState().ui.view).toEqual({ width: 'wide', font: 'gothic', size: 'small' });
  expect(attrs()).toEqual({ width: 'wide', font: null, size: 'small' });
  expect(JSON.parse(localStorage.getItem(UI_KEY) ?? '{}')).toMatchObject({
    theme: 'dark',
    view: { width: 'wide', font: 'gothic', size: 'small' },
  });
  expect(loadUi().view).toEqual({ width: 'wide', font: 'gothic', size: 'small' }); // リロード後

  useUi.getState().resetView();
  expect(useUi.getState().ui.view).toEqual(DEFAULT_VIEW);
  expect(attrs()).toEqual({ width: null, font: null, size: null });
  expect(loadUi()).toMatchObject({ theme: 'dark', view: DEFAULT_VIEW }); // 外観は、保たれる
});

test('loadUi：保存が壊れている・知らない値のとき、見え方は既定。ほかの設定は保たれる', () => {
  localStorage.setItem(UI_KEY, JSON.stringify({ sideOpen: false, theme: 'dark', view: 'wide' }));
  expect(loadUi()).toMatchObject({ sideOpen: false, theme: 'dark', view: DEFAULT_VIEW });
  localStorage.setItem(UI_KEY, JSON.stringify({ links: false, view: { width: 'huge', font: 'mincho', size: null } }));
  expect(loadUi()).toMatchObject({ links: false, view: { ...DEFAULT_VIEW, font: 'mincho' } });
  localStorage.setItem(UI_KEY, '{oops');
  expect(loadUi().view).toEqual(DEFAULT_VIEW);
  // 古い保存（view がない）：既定
  localStorage.setItem(UI_KEY, JSON.stringify({ sideOpen: true, panelW: 420 }));
  expect(loadUi().view).toEqual(DEFAULT_VIEW);
});

test('theme-init.js：見え方の読み方は parseView と同じ（既定でない既知の値だけ付ける。壊れた値・知らない値・例外は、付けない）', () => {
  const code = fs.readFileSync(path.resolve(__dirname, '../../../src/web/public/assets/theme-init.js'), 'utf8');
  const raws: (string | null)[] = [
    null,
    'not json',
    'null',
    '{}',
    '{"view":null}',
    '{"view":"wide"}',
    '{"view":{}}',
    '{"view":{"width":"wide","font":"mincho","size":"large"}}',
    '{"view":{"width":"narrow","font":"gothic","size":"small"}}',
    '{"view":{"width":"normal","font":"normal","size":"huge"}}',
    '{"view":{"width":"Wide","font":1,"size":null}}',
    '{"theme":"dark","view":{"width":"wide"}}',
  ];
  for (const raw of raws) {
    clearAttrs();
    localStorage.clear();
    if (raw !== null) localStorage.setItem('rikai-ui', raw);
    new Function(code)();
    let saved: unknown;
    try {
      saved = (JSON.parse(raw ?? '{}') as { view?: unknown } | null)?.view;
    } catch {
      saved = undefined;
    }
    const want = parseView(saved);
    expect(attrs(), String(raw)).toEqual({
      width: want.width === 'normal' ? null : want.width,
      font: want.font === 'gothic' ? null : want.font,
      size: want.size === 'normal' ? null : want.size,
    });
  }
  // localStorage が使えなくても、例外を出さない
  clearAttrs();
  vi.stubGlobal('localStorage', {
    getItem() {
      throw new Error('denied');
    },
  });
  expect(() => new Function(code)()).not.toThrow();
  expect(attrs()).toEqual({ width: null, font: null, size: null });
});
