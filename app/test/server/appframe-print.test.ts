// 「PDF で保存」（F76）の、印刷用の枠の文書（`/appframe/print`：`server/appframe-print.ts`）：
//   - 経路：隔離する CSP（`sandbox allow-scripts allow-modals`・通信なし）つきで配る・合言葉・Host・Origin の検査を通る・資料を読まない（トピックがなくても同じ）・ほかの `/appframe/…` の CSP は変わらない
//   - 文書の中の実行部：画面から 1 回だけ HTML を受け取り（送り元は `parent` だけ・形を検査）、`document.write` で入れ、`print()` を呼ぶ。`alert`・`confirm`・`prompt`・`print` は、資料から呼べなくする。実際の Chrome は `e2e/slide-pdf.spec.ts`
import assert from 'node:assert/strict';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { PRINT_FRAME_DOC, PRINT_HOST_SCRIPT } from '../../src/server/appframe-print';
import { APP_CSP, PRINT_CSP } from '../../src/shared/htmlapp-csp';
import { PRINT_FRAME_PATH } from '../../src/shared/print-frame';
import { type Project, removeProject, tempProject } from './helpers';
import { request as rawRequest, startTestServer, type TestServer } from './http-helpers';

let p: Project;
let srv: TestServer;
beforeAll(async () => {
  p = tempProject();
  p.store.newTopic('demo', '題', '試験', '# 題\n');
  srv = await startTestServer(p);
});
afterAll(() => {
  srv.close();
  removeProject(p);
});
const request = (pth: string, headers: Record<string, string> = {}) => rawRequest(srv.port, 'GET', pth, { headers });
const authed = (extra: Record<string, string> = {}) => ({ 'x-rikai-token': srv.token, ...extra });

describe('経路 /appframe/print', () => {
  test('隔離する CSP（`allow-modals` つき・通信なし）で、定数の文書を配る。資料・トピックは読まない', async () => {
    const r = await request(PRINT_FRAME_PATH, authed());
    assert.equal(r.status, 200);
    assert.equal(r.headers['content-security-policy'], PRINT_CSP);
    assert.match(String(r.headers['content-type']), /^text\/html/);
    assert.equal(r.headers['referrer-policy'], 'no-referrer');
    assert.equal(r.headers['x-dns-prefetch-control'], 'off');
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.equal(r.body, PRINT_FRAME_DOC);
  });

  test('合言葉・Host・Origin の検査を通る（ほかの /appframe と同じ）', async () => {
    assert.equal((await request(PRINT_FRAME_PATH)).status, 403, '合言葉なし');
    assert.equal((await request(PRINT_FRAME_PATH, authed({ Host: 'evil.example' }))).status, 403, 'Host が違う');
    assert.equal(
      (await request(PRINT_FRAME_PATH, authed({ Origin: 'http://evil.example' }))).status,
      403,
      'Origin が違う',
    );
  });

  test('ほかの形は 404（`/appframe/print/…`・版つき）。ほかの枠の CSP は、`allow-modals` なしのまま', async () => {
    assert.equal((await request(`${PRINT_FRAME_PATH}/x`, authed())).status, 404);
    assert.equal((await request('/appframe/demo/root/1/print', authed())).status, 404);
    const other = await request('/appframe/demo/root/1/0', authed());
    assert.ok(other.status === 404 || other.headers['content-security-policy'] === APP_CSP);
    assert.ok(!String(other.headers['content-security-policy'] ?? '').includes('allow-modals'));
  });
});

describe('文書', () => {
  test('スクリプトは、定数の 1 つだけ（属性なし）。外への参照・フォーム・リンクを持たない', () => {
    const scripts = [...PRINT_FRAME_DOC.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
    assert.equal(scripts.length, 1);
    assert.equal(scripts[0]?.[1], '');
    assert.equal(scripts[0]?.[2], PRINT_HOST_SCRIPT);
    assert.doesNotMatch(PRINT_FRAME_DOC, /<(?:link|img|iframe|form|a|base)\b|https?:|src=|href=/i);
  });
});

// ---- 実行部：偽の window で動かす（本物の Chrome は e2e） ----
interface Fake {
  win: Record<string, unknown>;
  posts: { msg: unknown; target: unknown }[];
  calls: string[];
  fire: (type: string, ev?: Record<string, unknown>) => void;
  listeners: (type: string) => number;
  doc: { readyState: string; documentElement: { getAttribute: (k: string) => string | null } };
}
function fakeWindow(opts: { readyState?: string; theme?: string } = {}): Fake {
  const calls: string[] = [];
  const posts: Fake['posts'] = [];
  const handlers = new Map<string, ((e: unknown) => void)[]>();
  const parent = { postMessage: (msg: unknown, target: unknown) => posts.push({ msg, target }) };
  const attrs = new Map<string, string>(opts.theme ? [['data-theme', opts.theme]] : []);
  const doc = {
    documentElement: {
      hasAttribute: (k: string) => attrs.has(k),
      getAttribute: (k: string) => attrs.get(k) ?? null,
      setAttribute: (k: string, v: string) => attrs.set(k, v),
    },
    readyState: opts.readyState ?? 'complete',
    open: () => {
      calls.push('open');
      handlers.clear(); // `document.open()` は、window の受け口を消す
    },
    write: (html: string) => calls.push(`write:${html}`),
    close: () => calls.push('close'),
    fonts: { ready: Promise.resolve() },
  };
  const win: Record<string, unknown> = {
    parent,
    document: doc,
    print: () => {
      calls.push('real-print');
      fire('beforeprint');
      fire('afterprint');
    },
    alert: () => calls.push('real-alert'),
    confirm: () => calls.push('real-confirm'),
    prompt: () => calls.push('real-prompt'),
    addEventListener: (t: string, f: (e: unknown) => void) => handlers.set(t, [...(handlers.get(t) ?? []), f]),
    removeEventListener: (t: string, f: (e: unknown) => void) =>
      handlers.set(
        t,
        (handlers.get(t) ?? []).filter((x) => x !== f),
      ),
  };
  function fire(type: string, ev: Record<string, unknown> = {}): void {
    for (const f of handlers.get(type) ?? []) f({ type, ...ev });
  }
  return { win, posts, calls, fire, listeners: (t) => handlers.get(t)?.length ?? 0, doc };
}
const run = (fake: Fake): void => {
  new Function('window', PRINT_HOST_SCRIPT)(fake.win);
};
const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};
const evt = (fake: Fake, type: string): number =>
  fake.posts.filter((x) => (x.msg as { type: string }).type === type).length;
const doc = (html: string, source: unknown = undefined) => ({
  source: source === undefined ? 'PARENT' : source,
  data: { __rikai: 1, type: 'print-doc', html },
});

describe('実行部（偽の window）', () => {
  test('読み込んだら、`print-ready` を、親へだけ知らせる（内容なし・送り先 `*`）', () => {
    const f = fakeWindow();
    f.win.parent = { postMessage: (msg: unknown, target: unknown) => f.posts.push({ msg, target }) };
    run(f);
    assert.deepEqual(f.posts, [{ msg: { __rikai: 1, type: 'print-ready' }, target: '*' }]);
    assert.equal(f.listeners('message'), 1);
  });

  test('親から来た `print-doc` の HTML を、`document.open → write → close` で入れ、読み込みが終わったあとで、`print()` を 1 回だけ呼ぶ', async () => {
    const f = fakeWindow();
    run(f);
    f.fire('message', doc('<p>本文</p>', f.win.parent));
    await flush();
    assert.deepEqual(f.calls.slice(0, 3), ['open', 'write:<p>本文</p>', 'close']);
    assert.equal(f.calls.filter((c) => c === 'real-print').length, 1);
    assert.equal(evt(f, 'print-begin'), 1, '`beforeprint`');
    assert.equal(evt(f, 'print-end'), 1, '`afterprint`');
    assert.equal(evt(f, 'print-returned'), 1, '`print()` が返った');
    const order = f.posts.map((x) => (x.msg as { type: string }).type);
    assert.deepEqual(order, ['print-ready', 'print-call', 'print-begin', 'print-end', 'print-returned']);
    f.fire('message', doc('<p>2 回目</p>', f.win.parent));
    await flush();
    assert.equal(f.calls.filter((c) => c.startsWith('write:')).length, 1, '1 回だけ受ける');
    assert.equal(f.calls.filter((c) => c === 'real-print').length, 1);
  });

  test('読み込み（`load`）が終わるまで、印刷しない', async () => {
    const f = fakeWindow({ readyState: 'loading' });
    run(f);
    f.fire('message', doc('<p>x</p>', f.win.parent));
    await flush();
    assert.ok(!f.calls.includes('real-print'));
    f.doc.readyState = 'complete';
    f.fire('load');
    await flush();
    assert.equal(f.calls.filter((c) => c === 'real-print').length, 1);
  });

  test('受けないもの：親以外からの送り元・形が違う・HTML が文字でない・別の型。受けたあと、受け口を外す', async () => {
    const f = fakeWindow();
    run(f);
    f.fire('message', doc('<p>x</p>', { postMessage() {} })); // 親ではない（枠の中の子の窓など）
    f.fire('message', doc('<p>x</p>', null));
    f.fire('message', { source: f.win.parent, data: { __rikai: 1, type: 'print-doc', html: 1 } });
    f.fire('message', { source: f.win.parent, data: { __rikai: 1, type: 'print-doc' } });
    f.fire('message', { source: f.win.parent, data: { __rikai: 2, type: 'print-doc', html: 'x' } });
    f.fire('message', { source: f.win.parent, data: { __rikai: 1, type: 'other', html: 'x' } });
    f.fire('message', { source: f.win.parent, data: 'print-doc' });
    f.fire('message', { source: f.win.parent, data: null });
    await flush();
    assert.equal(f.calls.length, 0, '何も起きない');
    f.fire('message', doc('<p>ok</p>', f.win.parent));
    await flush();
    assert.equal(f.listeners('message'), 0, 'もう受けない');
    assert.ok(f.calls.includes('write:<p>ok</p>'));
  });

  test('資料から、`alert`・`confirm`・`prompt`・`print` を呼べなくする（呼んでも何も起きない・消せない）。本物の `print` は、実行部だけが持つ', async () => {
    const f = fakeWindow();
    run(f);
    f.fire('message', doc('<p>x</p>', f.win.parent));
    await flush();
    for (const k of ['alert', 'confirm', 'prompt', 'print'] as const) {
      const before = f.calls.length;
      (f.win[k] as () => void)();
      assert.equal(f.calls.length, before, `${k} は、何も起こさない`);
      assert.throws(
        () => {
          delete f.win[k];
        },
        TypeError,
        `${k} は、消せない`,
      );
      assert.throws(
        () => {
          f.win[k] = () => {};
        },
        TypeError,
        `${k} は、書き換えられない`,
      );
    }
    assert.equal(f.calls.filter((c) => c === 'real-print').length, 1);
  });

  test('印刷の間は、外観を、ライトにする（OS がダークでも、PDF は、白地）：外観を持つ文書（`data-theme`）だけ。持たない文書には、足さない', async () => {
    const dark = fakeWindow({ theme: 'dark' });
    run(dark);
    dark.fire('message', doc('<p>x</p>', dark.win.parent));
    await flush();
    assert.equal(dark.doc.documentElement.getAttribute('data-theme'), 'light');
    const plain = fakeWindow();
    run(plain);
    plain.fire('message', doc('<p>x</p>', plain.win.parent));
    await flush();
    assert.equal(plain.doc.documentElement.getAttribute('data-theme'), null);
  });

  test('`print()` が何もしなければ（ブラウザが止めた）、`print-begin`・`print-end` は出ず、`print-returned` だけ。例外が出ても、親に知らせる', async () => {
    const f = fakeWindow();
    f.win.print = () => f.calls.push('ignored-print');
    run(f);
    f.fire('message', doc('<p>x</p>', f.win.parent));
    await flush();
    assert.deepEqual(
      f.posts.map((x) => (x.msg as { type: string }).type),
      ['print-ready', 'print-call', 'print-returned'],
    );
    const g = fakeWindow();
    g.win.print = () => {
      throw new Error('blocked');
    };
    run(g);
    g.fire('message', doc('<p>x</p>', g.win.parent));
    await flush();
    expect(g.posts.map((x) => (x.msg as { type: string }).type)).toEqual([
      'print-ready',
      'print-call',
      'print-returned',
    ]);
  });
});
