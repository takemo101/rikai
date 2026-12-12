// @vitest-environment jsdom
// 「PowerPoint で保存」（F75。上のバー `#top`・狭い窓の「表示」のメニュー・進み具合 `#pptx-progress`）：スライドのあるページ（deck）を見ているときだけ出る・押すと 1 枚ずつ撮らせて保存・
// 進み具合（`role="status"`・やめる）・失敗はエラーのトースト（番号と題）・同時に 1 つ・比べる画面では出ない。**撮る側（枠）は、スライドの置き場の `capture` を差し替える**（枠の仕組みは `slideThumbs.test.ts`・実際の Chrome は `e2e/slide-pptx.spec.ts`）。
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { CaptureResult } from '../../src/shared/slides';
import { App } from '../../src/web/App';
import { startPptxSave } from '../../src/web/layout/pptxSave';
import { ViewMenu } from '../../src/web/layout/ViewMenu';
import { saveBlob } from '../../src/web/lib/download';
import { getView } from '../../src/web/lib/view';
import { usePptxSave } from '../../src/web/store/pptxSave';
import { useSlides } from '../../src/web/store/slides';
import { useUi } from '../../src/web/store/ui';
import { deckFixture } from '../support/page-frame';
import { solidPng } from '../support/png';
import {
  installDialog,
  installPointerCapture,
  meta,
  mockFetch,
  renderWithClient,
  resetAll,
  summary,
  topicState,
} from './helpers';

vi.mock('../../src/web/lib/download', async (orig) => {
  const actual = await orig<typeof import('../../src/web/lib/download')>();
  return { ...actual, saveBlob: vi.fn() };
});

beforeAll(() => {
  installDialog();
  installPointerCapture();
});
beforeEach(() => {
  resetAll();
  Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
  vi.mocked(saveBlob).mockReset();
  usePptxSave.setState({ run: null });
});
afterEach(() => {
  act(() => useSlides.getState().clear('demo/root/3'));
  vi.unstubAllGlobals();
});

const byId = (id: string) => document.getElementById(id) as HTMLElement;
const btn = () => document.getElementById('btn-save-pptx') as HTMLButtonElement | null;
/** 「PowerPoint で保存」を押して、保存のしかた（`text`：文字を編集できる・画像のみ）を選ぶ */
function begin(mode: 'text' | 'image' = 'image'): void {
  fireEvent.click(btn() as HTMLButtonElement);
  fireEvent.click(byId(`pptx-mode-${mode}`));
}
const KEY = 'demo/root/3';
const fx = deckFixture([{ blocks: ['一枚目'] }, { blocks: ['二枚目'] }, { blocks: ['三枚目'] }]);
const OK_PNG = `data:image/png;base64,${Buffer.from(solidPng(1920, 1080)).toString('base64')}`;
const ok: CaptureResult = { ok: true, png: OK_PNG };

const SRC = '<!doctype html><title>図解</title><h1>題</h1>';
function server(src = SRC): void {
  mockFetch((req) => {
    if (req.path === '/api/topics') return { body: [summary('demo')] };
    if (/^\/api\/topic\/demo$/.test(req.path))
      return {
        body: topicState({
          meta: meta({ pages: { root: { title: '図解', parent: null, versions: 3, createdAt: '', kind: 'html' } } }),
        }),
      };
    if (/^\/api\/page\/demo\/root\/\d+$/.test(req.path)) return { body: { kind: 'html', html: src } };
    return undefined;
  });
}
async function openPage(src = SRC): Promise<void> {
  server(src);
  location.hash = '#/demo/root';
  renderWithClient(<App />);
  await waitFor(() => expect(byId('btn-save-html')).toBeEnabled());
}
/** 枠が出て、スライドの一覧が届いた状態にする（枠そのものは、jsdom では動かない：置き場に、直接入れる） */
function arriveDeck(
  capture: (i: number, id: string, signal?: AbortSignal, text?: boolean) => Promise<CaptureResult>,
): void {
  act(() => {
    useSlides.getState().begin(KEY, { go: () => {}, move: () => {}, capture });
    useSlides.getState().publish(fx.slides.rev, fx.slides.items, ['本文 1', '本文 2', '本文 3']);
  });
}

test('スライドのあるページ（deck）だけで出る：枠が出ていない・一覧が届いていない・別の版のものでは、出ない。出れば、名前・説明・アイコンだけ・「HTML を保存」の左隣・24px 以上の押す場所', async () => {
  await openPage();
  expect(btn()).toBeNull();
  act(() => useSlides.getState().begin(KEY, { go: () => {}, move: () => {} })); // 一覧がまだ
  expect(btn()).toBeNull();
  act(() => useSlides.getState().publish(fx.slides.rev, fx.slides.items)); // 撮る口（capture）がない
  expect(btn()).toBeNull();
  act(() => useSlides.getState().clear(KEY));
  arriveDeck(async () => ok);
  expect(btn()).not.toBeNull();
  const b = btn() as HTMLButtonElement;
  expect(b).toHaveAttribute('aria-label', 'PowerPoint で保存');
  expect(b).toHaveClass('iconbtn');
  expect(b.textContent).toBe('');
  expect(b.getAttribute('title')).toBe(
    'いま見ている版のスライドを、PowerPoint のファイルとして保存します（押すと、「文字を編集できる」か「画像のみ」かを選べます。解説は、発表者ノートに入ります。コメントは含みません）',
  );
  expect(b.parentElement?.nextElementSibling).toBe(byId('btn-save-html')); // 「HTML を保存」の左隣（deck では、「HTML のソースを保存」の場所）
  // 別のページ・版の枠のスライド（`key` が違う）では、出ない
  act(() => useSlides.getState().begin('demo/root/2', { go: () => {}, move: () => {}, capture: async () => ok }));
  act(() => useSlides.getState().publish(fx.slides.rev, fx.slides.items));
  expect(btn()).toBeNull();
  act(() => useSlides.getState().clear('demo/root/2'));
});

test('版を並べて比べる画面では、出ない', async () => {
  await openPage();
  arriveDeck(async () => ok);
  expect(btn()).not.toBeNull();
  act(() =>
    useUi.setState({
      compare: {
        left: 1,
        right: 2,
        width: 'auto',
        mode: null,
        changesOnly: false,
        from: { key: KEY, scrollTop: 0 },
      } as never,
    }),
  );
  expect(btn()).toBeNull();
});

test('押すと、1 枚ずつ順に撮る。進み具合（`role="status"`・「n / N 枚を作成中…」・やめる）が出て、ボタンは押せない（同時に 1 つ）。終わると、`<トピック>-v<版>.pptx` で保存・トースト・進み具合は消える', async () => {
  const gates: Array<(r: CaptureResult) => void> = [];
  const calls: number[] = [];
  await openPage();
  arriveDeck((i) => {
    calls.push(i);
    return new Promise<CaptureResult>((res) => gates.push(res));
  });
  begin();
  const prog = byId('pptx-progress');
  expect(prog).toHaveAttribute('role', 'status');
  expect(prog.textContent).toContain('1 / 3 枚を作成中…');
  expect(btn()).toBeDisabled();
  expect(btn()?.getAttribute('title')).toBe('PowerPoint のファイルを作成しています');
  expect(prog.querySelector('[aria-hidden="true"]')?.textContent).toContain('1 / 3'); // 数の変化は、読み上げない（固定の文だけが、読まれる）
  expect(prog.querySelector('.turn-sr')?.textContent).toBe('PowerPoint のファイルを作成しています');
  expect(btn()).toBeDisabled(); // 2 回目は、始まらない（押せない）
  expect(calls).toEqual([0]);
  for (let i = 0; i < 3; i++) {
    await waitFor(() => expect(gates).toHaveLength(i + 1));
    expect(byId('pptx-progress').textContent).toContain(`${i + 1} / 3 枚を作成中…`);
    await act(async () => gates[i]?.(ok));
  }
  await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1));
  expect(calls).toEqual([0, 1, 2]); // 1 スライド 1 回
  const [name, blob] = vi.mocked(saveBlob).mock.calls[0] as [string, Blob];
  expect(name).toBe('demo-v3.pptx');
  expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.presentationml.presentation');
  await waitFor(() => expect(byId('toast')).toHaveTextContent('PowerPoint を保存しました（3 枚・'));
  expect(byId('toast')).not.toHaveClass('err');
  expect(document.getElementById('pptx-progress')).toBeNull();
  expect(btn()).toBeEnabled();
});

test('やめる：撮っている最中の 1 枚も、すぐ解く。保存しない・トースト・ボタンは戻る', async () => {
  const seen: Array<AbortSignal | undefined> = [];
  await openPage();
  arriveDeck(
    (_i, _id, signal) =>
      new Promise<CaptureResult>((res) => {
        seen.push(signal);
        signal?.addEventListener('abort', () => res({ ok: false, reason: 'aborted' }));
      }),
  );
  begin();
  const cancel = byId('pptx-progress').querySelector('button') as HTMLButtonElement;
  expect(cancel).toHaveAttribute('aria-label', 'PowerPoint の作成をやめる');
  fireEvent.click(cancel);
  await waitFor(() => expect(byId('toast')).toHaveTextContent('PowerPoint の保存を、やめました'));
  expect(byId('toast')).not.toHaveClass('err');
  expect(seen[0]?.aborted).toBe(true);
  expect(saveBlob).not.toHaveBeenCalled();
  expect(document.getElementById('pptx-progress')).toBeNull();
  expect(btn()).toBeEnabled();
});

test('撮れないスライドがある：保存しない・エラーのトースト（番号と題）。それ以外の失敗は、一般の文言（内部の詳細を出さない）', async () => {
  await openPage();
  arriveDeck(async (i) => (i === 1 ? { ok: false, reason: 'unavailable' } : ok));
  begin();
  await waitFor(() => expect(byId('toast')).toHaveTextContent('PowerPoint を保存できませんでした'));
  expect(byId('toast')).toHaveClass('err');
  expect(byId('toast').textContent).toContain(`2「${fx.slides.items[1]?.title}」`);
  expect(saveBlob).not.toHaveBeenCalled();
  expect(btn()).toBeEnabled();
  // 一般の失敗（ファイルを作れない）
  vi.mocked(saveBlob).mockImplementationOnce(() => {
    throw new Error('内部の詳細：作り物');
  });
  act(() => useSlides.getState().clear(KEY));
  arriveDeck(async () => ok);
  begin();
  await waitFor(() => expect(byId('toast')).toHaveTextContent('PowerPoint を保存できませんでした。もう一度'));
  expect(byId('toast')).not.toHaveTextContent('内部の詳細');
  await waitFor(() => expect(btn()).toBeEnabled());
});

test('狭い窓の「表示」のメニュー：`pptx` があれば、保存のしかたの 2 つ（文字を編集できる・画像のみ）のボタン（広い窓では CSS で隠れる）。押すと、メニューを閉じて、そのしかたで始める。進行中は押せない。`pptx` がなければ、ない', () => {
  const start = vi.fn();
  const { unmount } = render(<ViewMenu pptx={{ running: false, title: '説明', start }} />);
  fireEvent.click(byId('btn-view'));
  const text = byId('btn-pptx-menu-text') as HTMLButtonElement;
  const image = byId('btn-pptx-menu-image') as HTMLButtonElement;
  expect(text.textContent).toBe('PowerPoint で保存：文字を編集できる（試験的）');
  expect(image.textContent).toBe('PowerPoint で保存：画像のみ（見た目をそのまま）');
  expect(text).toHaveClass('viewpptx');
  expect(image).toHaveClass('viewpptx');
  expect(text.getAttribute('title')).toContain('書体が入っていない環境では、位置や折り返しがずれることがあります');
  fireEvent.click(text);
  expect(start).toHaveBeenLastCalledWith(true);
  expect(document.querySelector('.viewpop')).toBeNull();
  fireEvent.click(byId('btn-view'));
  fireEvent.click(byId('btn-pptx-menu-image'));
  expect(start).toHaveBeenLastCalledWith(false);
  expect(start).toHaveBeenCalledTimes(2);
  unmount();
  const busy = render(<ViewMenu pptx={{ running: true, title: '作成中', start }} />);
  fireEvent.click(byId('btn-view'));
  expect(byId('btn-pptx-menu-text')).toBeDisabled();
  expect(byId('btn-pptx-menu-image')).toBeDisabled();
  busy.unmount();
  render(<ViewMenu />);
  fireEvent.click(byId('btn-view'));
  expect(document.getElementById('btn-pptx-menu-text')).toBeNull();
  expect(document.getElementById('btn-pptx-menu-image')).toBeNull();
});

test('押すと、保存のしかたの選択（ポップオーバー）：「文字を編集できる（試験的）」「画像のみ（見た目をそのまま）」と説明。開くと焦点は最初へ・Esc で閉じて焦点はボタンへ・外を押すと閉じる。選ぶまでは、撮り始めない', async () => {
  const calls: number[] = [];
  await openPage();
  arriveDeck(async (i) => {
    calls.push(i);
    return ok;
  });
  const b = btn() as HTMLButtonElement;
  expect(b).toHaveAttribute('aria-haspopup', 'dialog');
  expect(b).toHaveAttribute('aria-expanded', 'false');
  expect(document.querySelector('.pptxpop')).toBeNull();
  fireEvent.click(b);
  expect(b).toHaveAttribute('aria-expanded', 'true');
  const pop = document.querySelector('.pptxpop') as HTMLElement;
  expect(pop).toHaveAttribute('role', 'dialog');
  const opts = [...pop.querySelectorAll('button')];
  expect(opts.map((o) => o.id)).toEqual(['pptx-mode-text', 'pptx-mode-image']);
  expect(opts[0]?.querySelector('strong')?.textContent).toBe('文字を編集できる（試験的）');
  expect(opts[0]?.textContent).toContain(
    '図は画像、文字は編集できます。書体が入っていない環境では、位置や折り返しがずれることがあります',
  );
  expect(opts[1]?.querySelector('strong')?.textContent).toBe('画像のみ（見た目をそのまま）');
  expect(document.activeElement).toBe(opts[0]);
  expect(calls).toEqual([]);
  expect(usePptxSave.getState().run).toBeNull();
  // Esc：閉じて、焦点はボタンへ
  fireEvent.keyDown(opts[0] as HTMLElement, { key: 'Escape' });
  expect(document.querySelector('.pptxpop')).toBeNull();
  expect(document.activeElement).toBe(b);
  // 外を押す：閉じる
  fireEvent.click(b);
  expect(document.querySelector('.pptxpop')).not.toBeNull();
  fireEvent.pointerDown(document.body);
  expect(document.querySelector('.pptxpop')).toBeNull();
  // もう一度ボタン：閉じる
  fireEvent.click(b);
  fireEvent.click(b);
  expect(document.querySelector('.pptxpop')).toBeNull();
  expect(calls).toEqual([]);
});

test('「文字を編集できる」を選ぶと、撮る口に `text: true`（文字の実行つき）・「画像のみ」は `text` なし。文字の行数が、トーストに出る', async () => {
  const texts: Array<boolean | undefined> = [];
  const run = {
    t: '一枚目',
    x: 10,
    y: 20,
    w: 100,
    h: 40,
    fs: 40,
    fw: 400 as const,
    it: false,
    c: '#112233',
    ff: '',
    al: 'l' as const,
    ul: false,
    ls: 0,
  };
  await openPage();
  arriveDeck(async (_i, _id, _s, text) => {
    texts.push(text);
    return text ? { ok: true, png: OK_PNG, runs: [run, run] } : ok;
  });
  begin('image');
  await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1));
  expect(texts.every((t) => !t)).toBe(true);
  await waitFor(() => expect(btn()).toBeEnabled());
  texts.length = 0;
  begin('text');
  await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(2));
  expect(texts).toEqual([true, true, true]);
  await waitFor(() => expect(byId('toast')).toHaveTextContent('文字 6 行を編集できます'));
  expect(byId('toast')).not.toHaveClass('err');
  // 保存したファイルの中に、テキストボックスが入っている
  const [, blob] = vi.mocked(saveBlob).mock.calls[1] as [string, Blob];
  const zip = new TextDecoder('latin1').decode(new Uint8Array(await blob.arrayBuffer()));
  expect(zip).toContain('ppt/slides/slide1.xml');
  expect(zip.match(/txBox="1"/g)?.length).toBe(6);
});

test('「文字を編集できる」で、撮った応答に `runs` がない（枠が付けなかった）スライドは、失敗（保存しない）', async () => {
  await openPage();
  arriveDeck(async (i) => (i === 1 ? ok : { ok: true, png: OK_PNG, runs: [] }));
  begin('text');
  await waitFor(() => expect(byId('toast')).toHaveTextContent('PowerPoint を保存できませんでした'));
  expect(byId('toast')).toHaveClass('err');
  expect(byId('toast').textContent).toContain('2「');
  expect(saveBlob).not.toHaveBeenCalled();
});

test('`startPptxSave` を続けて呼んでも（メニューのボタンと上のバーのボタンなど）、実行は 1 つだけ。枠がないときは、始めずに、理由をトーストで言う', async () => {
  await openPage();
  const view = getView();
  expect(view).not.toBeNull();
  startPptxSave(view as NonNullable<typeof view>); // 枠がない
  await waitFor(() => expect(byId('toast')).toHaveTextContent('スライドの表示の準備ができていません'));
  expect(byId('toast')).toHaveClass('err');
  expect(usePptxSave.getState().run).toBeNull();
  const calls: number[] = [];
  arriveDeck(
    (i, _id, signal) =>
      new Promise<CaptureResult>((res) => {
        calls.push(i); // 撮り終わらない（中止だけで、解ける：本物の `capture` と同じ）
        signal?.addEventListener('abort', () => res({ ok: false, reason: 'aborted' }));
      }),
  );
  startPptxSave(view as NonNullable<typeof view>);
  startPptxSave(view as NonNullable<typeof view>);
  startPptxSave(view as NonNullable<typeof view>);
  expect(calls).toEqual([0]);
  act(() => usePptxSave.getState().run?.cancel());
  await waitFor(() => expect(usePptxSave.getState().run).toBeNull());
});

// ---- スライドのあるページでは、「HTML のソースを保存」（`#btn-save-md`）の場所が、「PowerPoint で保存」になる ----
const DECK_SRC = `<!doctype html><title>デッキ</title><main><section class="slide"><h1>一</h1></section><section class="slide"><h1>二</h1></section></main>`;
const mdBtn = () => document.getElementById('btn-save-md');

test('deck のページ：本文が届いた時点から、「HTML のソースを保存」は出ない（枠が届く前も）。枠が届けば、その左に「PowerPoint で保存」・「HTML を保存」の隣。上のバーのボタンの順は、PowerPoint・HTML', async () => {
  await openPage(DECK_SRC);
  expect(mdBtn()).toBeNull();
  expect(btn()).toBeNull(); // 枠が、まだ
  arriveDeck(async () => ok);
  expect(mdBtn()).toBeNull();
  expect(btn()?.parentElement?.nextElementSibling).toBe(byId('btn-save-html'));
  const ids = [...byId('top').querySelectorAll('button.iconbtn')].map((b) => b.id);
  expect(ids.indexOf('btn-save-pptx')).toBe(ids.indexOf('btn-save-html') - 1);
  expect(document.getElementById('btn-save-md')).toBeNull();
});

test('deck でない HTML のページ：これまでどおり「HTML のソースを保存」。「PowerPoint で保存」はない', async () => {
  await openPage();
  expect(mdBtn()).toHaveAttribute('aria-label', 'HTML のソースを保存');
  expect(btn()).toBeNull();
  expect(mdBtn()?.nextElementSibling).toBe(byId('btn-save-html'));
});

test('並べて比べる画面では、deck のページでも、どちらも出ない', async () => {
  await openPage(DECK_SRC);
  arriveDeck(async () => ok);
  act(() =>
    useUi.setState({
      compare: {
        left: 1,
        right: 2,
        width: 'auto',
        mode: null,
        changesOnly: false,
        from: { key: KEY, scrollTop: 0 },
      } as never,
    }),
  );
  expect(mdBtn()).toBeNull();
  expect(btn()).toBeNull();
});
