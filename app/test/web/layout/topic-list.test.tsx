// @vitest-environment jsdom
// 左の一覧の「理解の対象」：グループ・並び・畳み・「ほか n 件」・絞り込み・キーボード・節の開閉・保存（F54・F61 の改善）
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, test } from 'vitest';
import { SideNav } from '../../../src/web/layout/SideNav';
import { TopicList } from '../../../src/web/layout/TopicList';
import { UI_KEY } from '../../../src/web/lib/storage';
import { initialUi, useUi } from '../../../src/web/store/ui';
import { resetAll, summary } from '../helpers';

beforeEach(() => resetAll());

const progress = (total: number, open: number, asks = 0, answered = 0) => ({
  threads: { total, resolved: total - open, open },
  asks: { total: asks, answered },
});
const titles = () =>
  [...document.querySelectorAll('#side a.topic-link, .topic-list a.topic-link')].map((a) => a.textContent);
const list = (topics: ReturnType<typeof summary>[], current: string | null = null) =>
  render(<TopicList topics={topics} currentSlug={current} view={null} />);
const many = (n: number, over: (i: number) => Record<string, unknown> = () => ({})) =>
  Array.from({ length: n }, (_, i) =>
    summary(`t${String(i).padStart(2, '0')}`, { title: `資料 ${i + 1}`, ...over(i) }),
  );
const saved = () => JSON.parse(localStorage.getItem(UI_KEY) ?? '{}').sideFold as Record<string, boolean> | undefined;

test('グループと並び：あなたの番（未回答の質問）→ 進行中 → 終了。グループの中は題の順（サーバーの順ではない）。見出しに件数', () => {
  list([
    summary('z', { title: 'ゼット' }),
    summary('a', { title: 'エー', progress: progress(2, 1, 1, 0) }),
    summary('m', { title: 'エム', pending: 1, progress: progress(1, 1) }),
    summary('e', { title: '終わり', closed: true }),
    summary('b', { title: 'ビー', progress: progress(2, 1, 1, 0) }),
  ]);
  const groups = screen.getAllByRole('group');
  expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual(['あなたの番', '進行中', '終了したトピック']);
  const names = (g: HTMLElement) =>
    within(g)
      .getAllByRole('link')
      .map((a) => a.textContent);
  expect(names(groups[0] as HTMLElement)).toEqual(['エー', 'ビー']);
  expect(names(groups[1] as HTMLElement)).toEqual(['エム', 'ゼット']);
  expect(groups[0]).toHaveTextContent('あなたの番2');
  expect(groups[1]).toHaveTextContent('進行中2');
});

test('1 つのグループだけなら、見出しは出さない（静かに）。終了だけのときも、開閉の見出しは出る', () => {
  list(many(3));
  expect(screen.queryByText('進行中')).toBeNull();
  expect(screen.queryByRole('button', { name: /終了したトピック/ })).toBeNull();
  cleanup();
  resetAll();
  list([summary('e', { title: '終わり', closed: true })]);
  expect(screen.getByRole('button', { name: /終了したトピック/ })).toHaveAttribute('aria-expanded', 'false');
});

test('終了したトピックは、既定で畳む。見出しを押して開く（開閉は保存され、リロードしても残る）。壊れた保存は、畳んだまま', () => {
  const topics = [
    summary('a', { title: '進行' }),
    summary('e1', { title: '終了 1', closed: true }),
    summary('e2', { title: '終了 2', closed: true }),
  ];
  const { unmount } = list(topics);
  const head = screen.getByRole('button', { name: /終了したトピック/ });
  expect(head).toHaveAttribute('aria-expanded', 'false');
  expect(head).toHaveTextContent('2');
  expect(titles()).toEqual(['進行']);
  fireEvent.click(head);
  expect(head).toHaveAttribute('aria-expanded', 'true');
  expect(titles()).toEqual(['進行', '終了 1', '終了 2']);
  expect(saved()?.closedOpen).toBe(true);
  // リロード：保存から作り直す
  unmount();
  act(() => useUi.setState({ ui: initialUi().ui }));
  const second = list(topics);
  expect(screen.getByRole('button', { name: /終了したトピック/ })).toHaveAttribute('aria-expanded', 'true');
  expect(titles()).toEqual(['進行', '終了 1', '終了 2']);
  // 壊れた保存
  second.unmount();
  localStorage.setItem(UI_KEY, JSON.stringify({ sideFold: { closedOpen: 'yes' } }));
  act(() => useUi.setState({ ui: initialUi().ui }));
  list(topics);
  expect(titles()).toEqual(['進行']);
});

test('いまのトピックは、畳んだ終了のグループの中・「ほか n 件」の外にあっても、いつも見える（終了の印つき）', () => {
  const topics = [
    summary('a', { title: '進行' }),
    summary('e1', { title: '終了 1', closed: true }),
    summary('e2', { title: '終了 2', closed: true }),
  ];
  list(topics, 'e2');
  expect(titles()).toEqual(['進行', '終了 2']);
  const cur = document.querySelector('li.cur');
  expect(cur).toHaveTextContent('終了 2');
  expect(cur).toHaveTextContent(/終了$/); // 畳んだ中で、1 件だけ見える：終了の印
  expect(cur?.querySelector('a')).toHaveAttribute('aria-current', 'page');
});

test('「ほか n 件を表示」：グループごとに、先頭 6 件。押すと、すべて（保存）。もう一度で、戻る。いまのトピックは、6 件の外でも見える。隠れるのが 1 件だけなら、隠さない', () => {
  const topics = many(10);
  list(topics, 't09');
  expect(titles()).toEqual(['資料 1', '資料 2', '資料 3', '資料 4', '資料 5', '資料 6', '資料 10']); // 題の順（数は数として）＋いまのトピック
  const shown = titles();
  expect(shown).toHaveLength(7); // 6 件＋いまのトピック（資料 10）
  expect(shown).toContain('資料 10');
  const more = screen.getByRole('button', { name: 'ほか 3 件を表示' });
  expect(more).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(more);
  expect(titles()).toHaveLength(10);
  expect(saved()?.activeMore).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '先頭の 6 件だけにする' }));
  expect(titles()).toHaveLength(7);
  expect(saved()?.activeMore).toBe(false);
  // 7 件：隠すのは 1 件だけ→ボタンなし
  cleanup();
  resetAll();
  list(many(7));
  expect(titles()).toHaveLength(7);
  expect(screen.queryByRole('button', { name: /ほか/ })).toBeNull();
});

test('絞り込み：8 件未満では出さない。8 件以上で出る。入力で即時に絞る（グループを分けず、一致をすべて）。件数と「一致なし」を読み上げる', () => {
  list(many(7));
  expect(screen.queryByRole('textbox')).toBeNull();
  cleanup();
  resetAll();
  list(
    [
      ...many(8),
      summary('x', { title: 'API 設計', closed: true }),
      summary('y', { title: '決済の流れ', progress: progress(2, 1, 1, 0) }),
    ],
    't00',
  );
  const box = screen.getByRole('textbox', { name: 'トピックを題で絞り込む' });
  fireEvent.change(box, { target: { value: 'ａｐｉ' } }); // 全角
  expect(titles()).toEqual(['API 設計']);
  expect(document.querySelector('li')).toHaveTextContent('終了'); // 終了のグループの見出しがない間は、行に「終了」の印
  expect(screen.getByRole('status')).toHaveTextContent('10 件中 1 件');
  expect(screen.queryAllByRole('group')).toHaveLength(0); // 絞り込み中は、グループを分けない
  fireEvent.change(box, { target: { value: '資料' } });
  expect(titles()).toHaveLength(8); // 6 件の上限・「ほか」は、絞り込み中は、使わない
  fireEvent.change(box, { target: { value: 'ない題' } });
  expect(titles()).toEqual([]);
  expect(screen.getByRole('status')).toHaveTextContent('一致するトピックがありません');
  fireEvent.change(box, { target: { value: '' } });
  expect(screen.getAllByRole('group').length).toBeGreaterThan(0);
});

test('絞り込み：Esc で消す（入力があるときだけ）。変換中（IME）の Esc は消さない。「×」でも消え、焦点は入力欄へ', () => {
  list(many(9));
  const box = screen.getByRole('textbox') as HTMLInputElement;
  box.focus();
  fireEvent.change(box, { target: { value: '資料 3' } });
  expect(titles()).toEqual(['資料 3']);
  fireEvent.keyDown(box, { key: 'Escape', isComposing: true }); // 変換の取り消し
  expect(box.value).toBe('資料 3');
  fireEvent.keyDown(box, { key: 'Escape', keyCode: 229 });
  expect(box.value).toBe('資料 3');
  fireEvent.keyDown(box, { key: 'Escape' });
  expect(box.value).toBe('');
  expect(titles()).toHaveLength(6); // 消えて、グループ表示に戻る（9 件：先頭 6 件）
  fireEvent.change(box, { target: { value: '資料 4' } });
  fireEvent.click(screen.getByRole('button', { name: '絞り込みを消す' }));
  expect(box.value).toBe('');
  expect(document.activeElement).toBe(box);
  expect(screen.queryByRole('button', { name: '絞り込みを消す' })).toBeNull();
});

test('キーボード：Tab の止まりは 1 つ（いまのトピック）。↑ ↓ Home End で動く。入力欄から ↓ で先頭へ・先頭から ↑ で入力欄へ', () => {
  list(many(9), 't04');
  const links = () => screen.getAllByRole('link') as HTMLAnchorElement[];
  const stops = links().filter((a) => a.tabIndex === 0);
  expect(stops).toHaveLength(1);
  expect(stops[0]).toHaveAttribute('aria-current', 'page');
  const box = screen.getByRole('textbox');
  box.focus();
  fireEvent.keyDown(box, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(links()[0]);
  fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(links()[1]);
  expect(links().filter((a) => a.tabIndex === 0)).toEqual([links()[1]]); // 焦点のある所が、止まり
  fireEvent.keyDown(document.activeElement as Element, { key: 'End' });
  expect(document.activeElement).toBe(links().at(-1));
  fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowDown' }); // 端で止まる
  expect(document.activeElement).toBe(links().at(-1));
  fireEvent.keyDown(document.activeElement as Element, { key: 'Home' });
  expect(document.activeElement).toBe(links()[0]);
  fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowUp' });
  expect(document.activeElement).toBe(box);
  // 変換中の ↓ は、動かさない
  fireEvent.keyDown(box, { key: 'ArrowDown', isComposing: true });
  expect(document.activeElement).toBe(box);
  // 修飾キーつきは、何もしない
  links()[0]?.focus();
  fireEvent.keyDown(links()[0] as Element, { key: 'ArrowDown', shiftKey: true });
  expect(document.activeElement).toBe(links()[0]);
});

test('節の見出し（理解の対象・ページ・見出し）：押すと畳む・開く（aria-expanded）。畳んだ間は件数。保存される', () => {
  render(<SideNav topics={many(3)} currentSlug="t00" view={null} />);
  const head = screen.getByRole('button', { name: /理解の対象/ });
  expect(head).toHaveAttribute('aria-expanded', 'true');
  expect(titles()).toHaveLength(3);
  fireEvent.click(head);
  expect(head).toHaveAttribute('aria-expanded', 'false');
  expect(head).toHaveTextContent('3'); // 畳んだ間の件数
  expect(titles()).toHaveLength(0);
  expect(saved()?.topicsFolded).toBe(true);
  fireEvent.click(head);
  expect(titles()).toHaveLength(3);
  expect(saved()?.topicsFolded).toBe(false);
});

test('読めない新しい形式のトピックは、押せない（リンクにならない）。進行中に入り、Tab の止まりにも入らない', () => {
  list([
    summary('ok', { title: '読める' }),
    { slug: 'new', title: '新しい題', unsupported: true } as unknown as ReturnType<typeof summary>,
  ]);
  expect(screen.getAllByRole('link')).toHaveLength(1);
  expect(screen.getByText('新しい題').closest('.topic-off')).not.toBeNull();
  expect(screen.getByText('新しい形式')).toBeInTheDocument();
});
