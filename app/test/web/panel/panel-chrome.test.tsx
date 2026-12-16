// @vitest-environment jsdom
// 右のパネルの小さな表示（RIK-055。UX の分析 P8・P10）：空の説明・関連の線・コメントの印・位置の名前・「まだ AI には送られません」の手がかり・状態の言葉。
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useUi } from '../../../src/web/store/ui';
import { resetAll } from '../helpers';
import { ai, anchor, renderPanel, stubScroll, thread, user } from './fixtures';

beforeEach(() => {
  resetAll();
  stubScroll();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

// ---- トースト ----

test('コメントがない最初の状態の説明：要点は 2 行。ほかの付け方（範囲）は、畳んである', () => {
  renderPanel([]);
  const empty = document.querySelector('#threads .empty') as HTMLElement;
  expect(empty.querySelectorAll(':scope > p')).toHaveLength(2);
  expect(empty).toHaveTextContent('本文の文を選ぶと「コメント」が出ます。');
  const more = empty.querySelector('details.empty-more') as HTMLDetailsElement;
  expect(more.open).toBe(false);
  expect(more).toHaveTextContent('範囲を選ぶ');
  // 見える部分（畳んだ中を除く）は、短い（旧は、1 段落 100 字ほど）
  const visible = [...empty.querySelectorAll(':scope > p')].map((p) => p.textContent).join('');
  expect(visible.length).toBeLessThan(60);
});

// ---- 関連の線 ----
test('関連の線のボタン：名前は、状態に関係なく「関連の線」。状態は aria-pressed と title（いま：オン／オフ）。押すと切り替わる', async () => {
  renderPanel([thread({ id: 't1', anchor: anchor('文'), messages: [user('質問')] })]);
  const b = screen.getByRole('button', { name: '関連の線' });
  expect(b).toHaveAttribute('aria-pressed', 'true');
  expect(b).toHaveAttribute('title', expect.stringContaining('いま：オン'));
  expect(b).toHaveAttribute('title', expect.stringContaining('押すと、隠します'));
  await userEvent.click(b);
  expect(screen.getByRole('button', { name: '関連の線' })).toHaveAttribute('aria-pressed', 'false');
  expect(b).toHaveAttribute('title', expect.stringContaining('いま：オフ'));
  expect(b).toHaveAttribute('title', expect.stringContaining('押すと、出します'));
});

// ---- コメントの印を隠す ----
test('コメントの印のボタン：名前は「コメントの印を隠す」（状態に関係なく）。押している（aria-pressed）＝隠している。title に、いまの状態。押すと切り替わり、保存される。右のパネルの見出しに、関連の線のボタンと並ぶ', async () => {
  renderPanel([thread({ id: 't1', anchor: anchor('文'), messages: [user('質問')] })]);
  const b = screen.getByRole('button', { name: 'コメントの印を隠す' });
  expect(b.id).toBe('marks-toggle');
  expect(b.parentElement).toBe(screen.getByRole('button', { name: '関連の線' }).parentElement); // 同じ組（見出しの右端）
  expect(b).toHaveAttribute('aria-pressed', 'false'); // 既定は、表示
  expect(b).toHaveAttribute('title', expect.stringContaining('いま：表示'));
  await userEvent.click(b);
  expect(screen.getByRole('button', { name: 'コメントの印を隠す' })).toHaveAttribute('aria-pressed', 'true');
  expect(b).toHaveAttribute('title', expect.stringContaining('いま：非表示'));
  expect(JSON.parse(localStorage.getItem('rikai-ui') ?? '{}').marks).toBe(false);
  await userEvent.click(b);
  expect(b).toHaveAttribute('aria-pressed', 'false');
});

// ---- 位置の名前は 1 行 ----
test('対象の行：位置の名前（label）は、1 行に収め（qlabel）、全文を title に。選んだ文（quote）は、そのまま（複数行でよい）', () => {
  const long = `範囲：実行できる枠 1（枠の幅 980px で選択）（枠の画像は、枠自身が作ったもの）`;
  renderPanel([
    thread({ id: 't1', anchor: anchor('', { label: long }), messages: [user('A')] }),
    thread({ id: 't2', anchor: anchor('選んだ文です'), messages: [user('B')] }),
  ]);
  const q = [...document.querySelectorAll<HTMLElement>('#threads .thread[data-tid] .quote')];
  expect(q).toHaveLength(2);
  const byTid = (id: string) => document.querySelector(`#threads .thread[data-tid="${id}"] .quote`) as HTMLElement;
  expect(byTid('t1')).toHaveClass('qlabel');
  expect(byTid('t1')).toHaveAttribute('title', long); // 全文（保存されたラベルのまま）
  expect(byTid('t2')).not.toHaveClass('qlabel');
  expect(byTid('t2')).not.toHaveAttribute('title');
});

// ---- 範囲を選ぶ と 要素を選ぶ は、同時に ON にしない ----

test('「まだ AI には送られません」の手がかり：新しいコメントの入力欄（見える 1 行）・追加ボタンの title・カードの返信の追加ボタンの title。保存した回答は「保存済み（未送信）」', async () => {
  renderPanel([thread({ id: 't1', anchor: anchor('文'), messages: [user('先のコメント', { sent: true })] })]);
  await userEvent.click(document.querySelector('.thread[data-tid="t1"] .th-head') as HTMLElement); // 選ぶと、返信欄が開く（P5）
  act(() => {
    useUi.getState().startComposer(anchor('別の文'));
  });
  const c = document.querySelector('.thread.composer') as HTMLElement;
  expect(c.querySelector('.composer-note')).toHaveClass('hint');
  expect(c.querySelector('.composer-note')).toHaveTextContent(
    '追加しても、まだ AI には送られません（「AI に送る」で送ります）',
  );
  const add = [...c.querySelectorAll('button')].find((b) =>
    b.textContent?.includes('コメントを追加'),
  ) as HTMLButtonElement;
  expect(add).toHaveAttribute('title', expect.stringContaining('まだ AI には送られません'));
  expect(add.querySelector('svg')?.getAttribute('class')).toContain('lucide-plus'); // 紙飛行機（送る）の絵は、「AI に送る」だけ
  const reply = [...document.querySelectorAll('.thread:not(.composer) .th-foot button')].find(
    (b) => b.textContent?.trim() === '追加',
  ) as HTMLButtonElement;
  expect(reply).toHaveAttribute('title', expect.stringContaining('まだ AI には送られません'));
  expect(reply.querySelector('svg')?.getAttribute('class')).toContain('lucide-plus');
});

// ---- 状態の言葉（C4）：同じ状態には、画面のどこでも同じ言葉 ----
test('状態の言葉：カードの札・上の札・タブ・左の一覧が、同じ言葉（AI の返信待ち／未回答の質問／AI の返信／未解決／解決済み／未送信）', async () => {
  const { threadStatus } = await import('../../../src/web/panel/logic');
  const { turnLabel, turnOfTopic } = await import('../../../src/web/lib/turn');
  const base = { threads: [], unsent: 0, pending: 0, closed: false, seen: new Set<string>() };
  expect(turnLabel(turnOfTopic({ ...base, pending: 1 }))).toBe('AI の返信待ち'); // 上の札
  expect(threadStatus(thread({ id: 't', messages: [user('a', { round: 1, sent: true })] }), [1])[0]).toBe(
    'AI の返信待ち',
  ); // カードの札：同じ言葉
  expect(
    threadStatus(thread({ id: 't', messages: [ai('質問です', { ask: { type: 'yes_no', question: '？' } })] }))[0],
  ).toBe('未回答の質問'); // カードの札：上の札の内訳と同じ言葉
  expect(threadStatus(thread({ id: 't', messages: [ai('返信です')] }))[0]).toBe('AI の返信');
  expect(threadStatus(thread({ id: 't', resolved: true, messages: [] }))[0]).toBe('解決済み');
  expect(threadStatus(thread({ id: 't', messages: [user('a', { sent: false })] }))[0]).toBe('未送信');
  // 旧い言葉は、ない
  const all = [
    turnLabel(turnOfTopic({ ...base, pending: 1 })),
    threadStatus(thread({ id: 't', messages: [user('a', { round: 1, sent: true })] }), [1])[0],
    threadStatus(thread({ id: 't', messages: [user('a', { sent: true })] }))[0],
  ].join(' ');
  expect(all).not.toMatch(/AIの|確認待ち|回答待ち/);
});
