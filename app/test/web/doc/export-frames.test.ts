// @vitest-environment jsdom
// 「HTML を保存」の、実行できる枠（F71）：隔離のまま入れる。CSP（`<meta>`）の取り込み・隔離を保てないときは入れない・高さの測り・枠の置き場。
import { afterEach, expect, test, vi } from 'vitest';
import { metaCsp } from '../../../src/web/doc/export/exportCommon';
import { fetchFrameDoc, frameBlock, frameSrcdoc, measureFrameHeight } from '../../../src/web/doc/export/exportFrames';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.replaceChildren();
});

const HEADER =
  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; connect-src 'none'; img-src data:; frame-ancestors 'self'";

test('metaCsp：`<meta>` で効かない指示（sandbox・frame-ancestors）を除き、通信を止める指示は残す', () => {
  const csp = metaCsp(HEADER);
  expect(csp).toBe("default-src 'none'; script-src 'unsafe-inline'; connect-src 'none'; img-src data:");
  expect(csp).not.toMatch(/sandbox|frame-ancestors/);
});

test('metaCsp：通信を止めていない（connect-src none がない）CSP は、拒む（隔離を保てないので、枠を入れない）', () => {
  expect(() => metaCsp("default-src 'none'")).toThrow();
  expect(() => metaCsp("connect-src 'self'")).toThrow();
  expect(() => metaCsp('')).toThrow();
});

test('frameSrcdoc：文字コードの直後（中身のスクリプトより前）に、CSP の <meta> を入れる。属性の文字は、エスケープする', () => {
  const doc = '<!doctype html>\n<meta charset="utf-8">\n<script>1</script><p>x</p>';
  const out = frameSrcdoc(doc, `a "b" & <c>`);
  expect(out).toBe(
    '<!doctype html>\n<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="a &quot;b&quot; &amp; &lt;c>">\n<script>1</script><p>x</p>',
  );
  expect(() => frameSrcdoc('<p>文字コードなし</p>', 'x')).toThrow();
});

test('fetchFrameDoc：CSP のヘッダが読めない・応答が失敗なら、投げる（枠を、隔離なしで入れない）', async () => {
  const ok = (headers: Record<string, string>) =>
    vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers(headers),
      text: async () => '<!doctype html>\n<meta charset="utf-8">',
    }));
  vi.stubGlobal('fetch', ok({ 'Content-Security-Policy': HEADER }));
  expect(await fetchFrameDoc('/appframe/a/root/1/0')).toContain("content=\"default-src 'none'");
  vi.stubGlobal('fetch', ok({}));
  await expect(fetchFrameDoc('/appframe/a/root/1/0')).rejects.toThrow();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: false, status: 413 })),
  );
  await expect(fetchFrameDoc('/appframe/a/root/1/0')).rejects.toThrow(/413/);
});

test('frameBlock：sandbox は allow-scripts だけ（allow-same-origin を付けない）・srcdoc・src なし・allow は空。従来の枠は、常にライト（data-mode）', () => {
  for (const follows of [false, true]) {
    const el = frameBlock(2, '<p>x</p>', 321, follows, true);
    const f = el.querySelector('iframe') as HTMLIFrameElement;
    expect(el.className).toBe('appview');
    expect(f.getAttribute('sandbox')).toBe('allow-scripts');
    expect(f.hasAttribute('src')).toBe(false);
    expect(f.getAttribute('srcdoc')).toBe('<p>x</p>');
    expect(f.getAttribute('allow')).toBe('');
    expect(f.getAttribute('height')).toBe('321');
    expect(f.getAttribute('title')).toBe('実行できる枠 3');
    expect(f.getAttribute('data-mode')).toBe(follows ? null : 'light');
    expect(f.hasAttribute('data-auto')).toBe(true);
  }
  // 固定の高さの枠は、自動の印を持たない（ホストのスクリプトが、高さを変えない）
  expect(frameBlock(0, 'x', 200, true, false).querySelector('iframe')?.hasAttribute('data-auto')).toBe(false);
});

test('measureFrameHeight：枠が知らせた高さ（橋の resize）を、静まるまで待って返す。ほかの窓のメッセージは受けない。知らせが来なければ null', async () => {
  vi.useFakeTimers();
  const p = measureFrameHeight('/appframe/a/root/1/0', 720);
  const f = document.querySelector('iframe') as HTMLIFrameElement;
  expect(f.getAttribute('sandbox')).toBe('allow-scripts');
  expect(f.getAttribute('src')).toBe('/appframe/a/root/1/0');
  expect(f.style.width).toBe('720px');
  const send = (source: MessageEventSource | null, data: unknown) =>
    window.dispatchEvent(new MessageEvent('message', { data, source }));
  send(window, { __rikai: 1, type: 'resize', height: 999 }); // 別の窓：受けない
  send(f.contentWindow, { __rikai: 1, type: 'resize', height: 300 });
  send(f.contentWindow, { __rikai: 1, type: 'resize', height: 410 });
  send(f.contentWindow, { __rikai: 1, type: 'state', height: 1 }); // 種類が違う：受けない
  await vi.advanceTimersByTimeAsync(700);
  expect(await p).toBe(410);
  expect(document.querySelector('iframe')).toBeNull(); // 測ったら、外す

  const q = measureFrameHeight('/appframe/a/root/1/1', 720);
  await vi.advanceTimersByTimeAsync(4100);
  expect(await q).toBeNull();
  expect(document.querySelector('iframe')).toBeNull();
});
