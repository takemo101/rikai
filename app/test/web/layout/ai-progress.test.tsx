// @vitest-environment jsdom
// AI の進捗メッセージ（`rikai progress`）の表示：上のバーの `#top-ai`。文字として出す・読み上げの間隔・消えたとき。
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AiProgress, SPEAK_GAP_MS } from '../../../src/web/layout/AiProgress';
import { TopBar } from '../../../src/web/layout/TopBar';
import { parseHash } from '../../../src/web/lib/route';
import { buildView } from '../../../src/web/lib/view';
import { resetAll, topicState } from '../helpers';

beforeEach(() => {
  resetAll();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

const live = () => document.getElementById('top-ai-live') as HTMLElement;
const chip = () => document.getElementById('top-ai');

test('文字として出す：タグに見える文は、タグにならない。全文は title。見える部分は読み上げず、読み上げは別の role="status"', () => {
  const text = '<b>太字</b><img src=x onerror=alert(1)>';
  render(<AiProgress note={text} />);
  expect(chip()?.textContent).toBe(`AI：${text}`);
  expect(chip()?.querySelector('b, img')).toBeNull();
  expect(chip()).toHaveAttribute('title', `AI：${text}`);
  expect(chip()?.querySelector('.chip-t')).toHaveAttribute('aria-hidden', 'true');
  expect(live()).toHaveAttribute('role', 'status');
  expect(live()).toHaveAttribute('aria-live', 'polite');
  expect(live().querySelector('b, img')).toBeNull();
});

test('なければ、何も出さない（読み上げの領域は、空のまま置く）。消えたら、すぐ空にする', () => {
  const r = render(<AiProgress note={null} />);
  expect(chip()).toBeNull();
  expect(live().textContent).toBe('');
  r.rerender(<AiProgress note="直しています" />);
  expect(chip()).not.toBeNull();
  r.rerender(<AiProgress note={null} />);
  expect(chip()).toBeNull();
  expect(live().textContent).toBe('');
});

test('読み上げは、更新が続いても、間隔をあける（最新の文だけ）。同じ文は、変えない', () => {
  const r = render(<AiProgress note={null} />);
  r.rerender(<AiProgress note="1 つめ" />);
  expect(live().textContent).toBe('AI：1 つめ'); // 最初の文は、すぐ
  r.rerender(<AiProgress note="2 つめ" />);
  r.rerender(<AiProgress note="3 つめ" />);
  expect(chip()?.textContent).toBe('AI：3 つめ'); // 見える文は、すぐ変わる
  expect(live().textContent).toBe('AI：1 つめ'); // 読み上げは、まだ
  act(() => void vi.advanceTimersByTime(SPEAK_GAP_MS - 1));
  expect(live().textContent).toBe('AI：1 つめ');
  act(() => void vi.advanceTimersByTime(1));
  expect(live().textContent).toBe('AI：3 つめ'); // 2 つめは、読まない
  // 同じ文が、また届いても（サーバーが、同じ文を置き直した）、内容は変わらない：読み直さない
  const node = live().firstChild;
  r.rerender(<AiProgress note="3 つめ" />);
  expect(live().firstChild).toBe(node);
});

test('TopBar：見ているトピックの文だけ #top-status に出る（なければ、何も増えない）', () => {
  const view = buildView(parseHash('#/demo/root'), topicState());
  const OK = { offline: false, error: null };
  const r = render(<TopBar view={view} status={OK} />);
  expect(chip()).toBeNull();
  r.rerender(<TopBar view={view} status={OK} aiNote="節を書き直しています" />);
  expect(chip()?.closest('#top-status')).not.toBeNull();
  expect(chip()?.textContent).toBe('AI：節を書き直しています');
});
