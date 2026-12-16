// @vitest-environment jsdom
// Esc の順序（`lib/escape.ts`）のうち、最大表示（F74）の段：①浮かぶ入力カード（下書きは残す）→ ②浮かぶスレッド → 解説のシート → 重ねて開いた欄 → ③最大表示を解く。
// 拡大表示（最大表示の上に開く）が先・ダイアログが開いている間は閉じない・変換中（IME）の Esc は処理しない・1 回の押下は、1 段だけ（受け口〔`useEscapeKey`〕は 1 つ）。
import { fireEvent, renderHook } from '@testing-library/react';
import { beforeEach, expect, test } from 'vitest';
import type { Anchor } from '../../../src/shared/types';
import { escapeStep, useEscapeKey } from '../../../src/web/lib/escape';
import { bindView, initialUi, useUi } from '../../../src/web/store/ui';

const anchor: Anchor = {
  blockId: 'b1',
  blockHash: 'h',
  blockTag: 'p',
  blockText: 'テキスト',
  quote: 'テキスト',
  prefix: '',
  suffix: '',
  label: 'テキスト',
};

beforeEach(() => {
  localStorage.clear();
  bindView(() => ({ key: 'demo/root/1', version: 1, latest: 1, isLatest: true, readOnly: false }));
  useUi.setState(initialUi());
});

const s = () => useUi.getState();
const esc = () => escapeStep();

test('最大表示の Esc：浮かぶ入力カード → 重ねて開いた欄 → 最大表示。1 回の押下で、1 段（下書きは、残る）', () => {
  s().enterMax();
  expect(s().startComposer(anchor)).toBe(true);
  s().setComposerDraft('書きかけ');
  s().toggleDrawer('panel');

  expect(esc()).toBe(true); // ①入力カード（入力欄・下書きは残る）
  expect(s()).toMatchObject({ max: true, drawer: 'panel' });
  expect(s().composerHidden).toBe(s().composer?.id);
  expect(s().composer).not.toBeNull();
  expect(s().drafts.composer).toBe('書きかけ');

  expect(esc()).toBe(true); // ②欄
  expect(s()).toMatchObject({ max: true, drawer: null });

  expect(esc()).toBe(true); // ③最大表示
  expect(s().max).toBe(false);
  expect(s().composer).not.toBeNull(); // 通常の表示へ戻ると、右の欄に出る
  expect(s().drafts.composer).toBe('書きかけ');

  expect(esc()).toBe(false); // もう、閉じるものがない
});

test('最大表示の Esc：浮かぶスレッド → 解説のシート → 欄 → 最大表示（それぞれ別の押下）', () => {
  s().enterMax();
  s().setNotes(true);
  s().openPop('t1');
  expect(esc()).toBe(true);
  expect(s()).toMatchObject({ pop: null, notes: true, max: true });
  expect(esc()).toBe(true);
  expect(s()).toMatchObject({ notes: false, max: true });
  s().toggleDrawer('side');
  expect(esc()).toBe(true);
  expect(s()).toMatchObject({ drawer: null, max: true });
  expect(esc()).toBe(true);
  expect(s().max).toBe(false);
});

test('拡大表示は、最大表示の上：先に閉じる（最大表示・欄は、残る）。範囲選択・付け直しは、さらに先', () => {
  s().enterMax();
  s().toggleDrawer('side');
  s().openZoom({ kind: 'img', src: '/asset/x.png', alt: 'x' });
  s().setRegMode('selecting');
  expect(esc()).toBe(true);
  expect(s().regMode).toBe('idle');
  expect(s().lightbox).not.toBeNull();
  expect(esc()).toBe(true);
  expect(s().lightbox).toBeNull();
  expect(s()).toMatchObject({ max: true, drawer: 'side' });
  expect(esc()).toBe(true);
  expect(s()).toMatchObject({ max: true, drawer: null });
});

test('ダイアログが開いている間は、最大表示を閉じない（ダイアログの Esc が先）', () => {
  s().enterMax();
  s().openDialog('submit');
  expect(esc()).toBe(false);
  expect(s().max).toBe(true);
  s().closeDialog();
  expect(esc()).toBe(true);
  expect(s().max).toBe(false);
});

test('useEscapeKey：変換中（IME）の Esc は、処理しない。Esc 以外のキーも。1 回の押下で、1 段だけ。外したら、受けない', () => {
  s().enterMax();
  s().toggleDrawer('side');
  const hook = renderHook(() => useEscapeKey());
  fireEvent.keyDown(document, { key: 'Escape', isComposing: true });
  fireEvent.keyDown(document, { key: 'Escape', keyCode: 229 });
  fireEvent.keyDown(document, { key: 'Enter' });
  expect(s()).toMatchObject({ max: true, drawer: 'side' });
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(s()).toMatchObject({ max: true, drawer: null }); // 欄だけ（最大表示は、残る）
  hook.unmount();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(s().max).toBe(true);
});

test('最大表示でなければ、最大表示の段は、何もしない', () => {
  s().startComposer(anchor);
  expect(esc()).toBe(false);
  expect(s().composerHidden).toBeNull();
});
