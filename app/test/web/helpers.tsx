// 画面のテストの道具：jsdom にない API の代用（`<dialog>`・ポインターの取り込み）・fetch の差し替え・描画・作り物のトピック・枠からのメッセージ。
import { QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import type { Board } from '../../src/shared/board';
import type { Flow } from '../../src/shared/flow';
import type { Message, Meta, Thread } from '../../src/shared/types';
import type { TopicState } from '../../src/web/api/queries';
import { queryClient } from '../../src/web/api/queryClient';
import { useDoc } from '../../src/web/store/doc';
import { initialUi, useUi } from '../../src/web/store/ui';

/**
 * jsdom にない `<dialog>` の showModal・close と、`<form method="dialog">` のボタン（submit の value が returnValue になって閉じる）を、ブラウザと同じに動かす。
 * close は、`close` イベントを出す（React の onClose）。
 */
export function installDialog(): void {
  const proto = HTMLDialogElement.prototype;
  proto.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.close = function close(this: HTMLDialogElement, returnValue?: string) {
    if (!this.hasAttribute('open')) return;
    if (returnValue !== undefined) this.returnValue = returnValue;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (!(form instanceof HTMLFormElement) || form.getAttribute('method') !== 'dialog') return;
    e.preventDefault();
    const dlg = form.closest('dialog');
    const submitter = (e as SubmitEvent).submitter;
    dlg?.close(submitter?.getAttribute('value') ?? undefined);
  });
}

/** jsdom にない setPointerCapture 系（ドラッグの取り込み）の代用 */
export function installPointerCapture(): void {
  const held = new WeakMap<Element, Set<number>>();
  Element.prototype.setPointerCapture = function setPointerCapture(this: Element, id: number) {
    held.set(this, (held.get(this) ?? new Set()).add(id));
  };
  Element.prototype.hasPointerCapture = function hasPointerCapture(this: Element, id: number) {
    return held.get(this)?.has(id) ?? false;
  };
  Element.prototype.releasePointerCapture = function releasePointerCapture(this: Element, id: number) {
    if (held.get(this)?.delete(id)) this.dispatchEvent(new Event('lostpointercapture', { bubbles: true }));
  };
}

export interface FakeRequest {
  method: string;
  /** クエリを除いたパス（`/api/topic/x`） */
  path: string;
  query: URLSearchParams;
  body: unknown;
}
export interface FakeResponse {
  status?: number;
  body: unknown;
}
export type FakeHandler = (req: FakeRequest) => FakeResponse | undefined | Promise<FakeResponse | undefined>;

/** fetch を差し替える。handler が undefined を返したら 404。例外（TypeError）を投げれば、接続できない扱い */
export function mockFetch(handler: FakeHandler) {
  const calls: FakeRequest[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input), 'http://127.0.0.1');
    const raw = typeof init?.body === 'string' ? init.body : '';
    const req: FakeRequest = {
      method: init?.method ?? 'GET',
      path: url.pathname,
      query: url.searchParams,
      body: raw ? (JSON.parse(raw) as unknown) : undefined,
    };
    calls.push(req);
    const r = await handler(req);
    if (!r) return new Response(JSON.stringify({ ok: false, error: 'not found' }), { status: 404 });
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  });
  vi.stubGlobal('fetch', fn);
  return { fn, calls };
}

export const meta = (over: Partial<Meta> = {}): Meta => ({
  slug: 'demo',
  title: 'デモの資料',
  source: 'test',
  createdAt: '2026-01-01T00:00:00Z',
  rev: 1,
  round: 0,
  closed: false,
  pending: [],
  pages: { root: { title: 'デモの資料', parent: null, versions: 1, createdAt: '2026-01-01T00:00:00Z' } },
  ...over,
});

export const msg = (over: Partial<Message> = {}): Message => ({
  id: 'm1',
  author: 'user',
  kind: 'comment',
  at: '2026-01-01T00:00:00Z',
  text: 'どういう意味？',
  sent: false,
  ...over,
});

export const thread = (over: Partial<Thread> = {}): Thread => ({
  id: 't1',
  page: 'root',
  version: 1,
  anchor: null,
  resolved: false,
  resolveSent: true,
  createdAt: '2026-01-01T00:00:00Z',
  origin: 'user',
  messages: [msg()],
  ...over,
});

export function topicState(over: Partial<TopicState> & { meta?: Partial<Meta> } = {}): TopicState {
  const { meta: m, ...rest } = over;
  return { rev: 1, meta: meta({ rev: over.rev ?? 1, ...m }), threads: [], unsent: 0, ...rest };
}

/** 一覧の 1 件（読める形式） */
export const summary = (slug: string, over: Record<string, unknown> = {}) => ({
  slug,
  title: `題 ${slug}`,
  closed: false,
  pending: 0,
  rev: 1,
  progress: null,
  unsupported: false as const,
  ...over,
});

/** 全部の状態を、初期に戻す（テストの間で、持ち越さない） */
export function resetAll(): void {
  localStorage.clear();
  queryClient.clear();
  useUi.setState(initialUi());
  useDoc.setState({ model: null });
  location.hash = '';
}

export function renderWithClient(ui: ReactElement) {
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

export const byId = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;

/** 本文の枠（`#article` の中の html-app の `iframe`）。なければ null */
export const articleFrame = (): HTMLIFrameElement | null =>
  document.querySelector<HTMLIFrameElement>('#article iframe.appframe');

/** 枠 → 画面：`data` を、その枠から来た `message` として、そのまま届ける（`source` は枠の `contentWindow`。`__rikai` は足さない：橋の形は、呼び手が作る）。`act` に包む */
export function fromFrame(frame: HTMLIFrameElement | null, data: unknown): void {
  const source = frame?.contentWindow ?? null;
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data, source }));
  });
}

/** `serveTopic` の、ページ 1 つの版ごとの答え（`undefined` は 404）。HTML のページ */
export const htmlPage = (html: string): FakeResponse => ({ body: { kind: 'html', html } });
/** `serveTopic` の、ページ 1 つの版ごとの答え（`/api/page` の、フローのページ：F77）。`flow` は、検査済みの `Flow` */
export const flowPage = (flow: Flow): FakeResponse => ({ body: { kind: 'flow', flow } });
/** `serveTopic` の、ページ 1 つの版ごとの答え（`/api/page` の、ボードのページ：F78）。`board` は、検査済みの `Board` */
export const boardPage = (board: Board): FakeResponse => ({ body: { kind: 'board', board } });
/** `serveTopic` の、ページ 1 つの版ごとの答え。Markdown のページ */
export const mdPage = (markdown: string): FakeResponse => ({ body: { markdown } });

/**
 * トピック `demo` を答える fetch の差し替え：`/api/topics`（`demo` 1 件）・`/api/topic/demo`（`state`）・`/api/page/demo/<ページ>/<版>`（`pages[ページ](版)`）。
 * どれにも当たらない要求は `extra` へ（`/api/comment` など。それも `undefined` なら 404）。`state` は、要求のたびに作る（試験の途中で変わる値を、読めるように）
 */
export function serveTopic(opts: {
  state: TopicState | (() => TopicState);
  pages: Record<string, (version: number) => FakeResponse | undefined | Promise<FakeResponse | undefined>>;
  extra?: FakeHandler;
}) {
  return mockFetch((req) => {
    if (req.path === '/api/topics') return { body: [summary('demo')] };
    if (req.path === '/api/topic/demo') return { body: typeof opts.state === 'function' ? opts.state() : opts.state };
    const p = /^\/api\/page\/demo\/([^/]+)\/(\d+)$/.exec(req.path);
    if (p) return Object.hasOwn(opts.pages, p[1] as string) ? opts.pages[p[1] as string]?.(Number(p[2])) : undefined;
    return opts.extra?.(req);
  });
}
