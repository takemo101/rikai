// @vitest-environment jsdom
// 上のバーの「AI に送る」（RIK-055。UX の分析 P8・P10）：押せない理由・状態ごとの理由・送信後の案内（初回だけ）。
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { TopBar } from '../../../src/web/layout/TopBar';
import { parseHash } from '../../../src/web/lib/route';
import { buildView } from '../../../src/web/lib/view';
import { meta, resetAll, topicState } from '../helpers';
import { stubScroll, thread } from '../panel/fixtures';

beforeEach(() => {
  resetAll();
  stubScroll();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const OK = { offline: false, error: null };
const viewOf = (over: Parameters<typeof topicState>[0] = {}) => {
  const v = buildView(parseHash('#/demo/root'), topicState(over));
  if (!v) throw new Error('view');
  return v;
};
const $id = (id: string) => document.getElementById(id) as HTMLElement;

// ---- トースト ----

test('AI に送る が押せないとき：理由を title（無効のボタンを包む span にも）と、読み上げの説明（aria-describedby）で言う。コメントがなければ「コメントを書くと、送れます」', () => {
  render(<TopBar view={viewOf()} status={OK} />);
  const b = $id('btn-submit');
  expect(b).toBeDisabled();
  expect(b).toHaveAttribute('title', expect.stringContaining('コメントを書くと、送れます'));
  expect($id('submit-wrap')).toHaveAttribute('title', b.getAttribute('title') as string);
  expect(b).toHaveAccessibleDescription(expect.stringContaining('コメントを書くと、送れます'));
  expect(b).toHaveTextContent('AI に送る'); // 名前（見える文字）。0 件のときは、数を出さない
});

test('AI に送る：状態ごとに理由が違う（AI の返信待ち・あなたの番）。未送信があれば、押せて、理由も説明もない', () => {
  const t = thread({ id: 't1', messages: [] });
  const { rerender } = render(<TopBar view={viewOf({ threads: [t], meta: meta({ pending: [1] }) })} status={OK} />);
  expect($id('btn-submit')).toHaveAttribute('title', expect.stringContaining('AI の返信を待っています'));
  rerender(<TopBar view={viewOf({ threads: [t] })} status={OK} />);
  expect($id('btn-submit')).toHaveAttribute('title', expect.stringContaining('未送信のものがありません'));
  rerender(<TopBar view={viewOf({ threads: [t], unsent: 2 })} status={OK} />);
  expect($id('btn-submit')).toBeEnabled();
  expect($id('btn-submit')).not.toHaveAttribute('title');
  expect($id('btn-submit')).not.toHaveAttribute('aria-describedby');
  expect($id('submit-why')).toBeNull();
  expect($id('submit-wrap')).not.toHaveAttribute('title');
});

// ---- 送信後の案内（Claude Code 以外）：初回だけ ----
test('「Claude Code 以外は…」：初めての「AI の返信待ち」だけ、見える文字。次からは、出さない（コピーのボタンの title に、同じ案内）', () => {
  const waiting = viewOf({ threads: [thread({ id: 't1', messages: [] })], meta: meta({ pending: [1] }) });
  const first = render(<TopBar view={waiting} status={OK} />);
  expect($id('top-status')).toHaveTextContent('Claude Code 以外は「rikai に送りました」と伝えてください');
  expect(localStorage.getItem('rikai-send-hint')).toBe('1');
  first.unmount();

  // 2 回目（新しく開いた画面）：見える文字はなし。ボタンの title に、案内
  render(<TopBar view={waiting} status={OK} />);
  expect($id('top-status')).not.toHaveTextContent('Claude Code 以外は');
  const copy = screen.getByRole('button', { name: 'コピー' });
  expect(copy).toHaveAttribute(
    'title',
    expect.stringContaining('Claude Code 以外は「rikai に送りました」と伝えてください'),
  );
});

// ---- 空の説明 ----
