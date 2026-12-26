// `/asset/` の動画・音声の配信（`server/range.ts`・`server/app.ts`）：Range の表の全行・認証・シンボリックリンク・HEAD・中断でファイルを閉じること。画像の応答は変わらない。
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { parseRange, RANGE_CHUNK_BYTES } from '../../src/server/range';
import { pngOf, putAsset } from '../support/board';
import { makeTopic, type Project, removeProject, tempProject } from './helpers';
import { request, startTestServer, type TestServer } from './http-helpers';

const BIG = 20 * 1024 * 1024;

test.each<[string | undefined, number, ReturnType<typeof parseRange>]>([
  [undefined, 10, { status: 200 }],
  ['items=0-1', 10, { status: 200 }],
  ['bytes=0-1,3-4', 10, { status: 200 }],
  ['bytes=-', 10, { status: 200 }],
  ['bytes=a-1', 10, { status: 200 }],
  ['bytes=5-2', 10, { status: 200 }],
  ['bytes=2-5', 10, { status: 206, start: 2, end: 5 }],
  ['bytes=2-99', 10, { status: 206, start: 2, end: 9 }],
  ['bytes=0-99999999999999999999', 10, { status: 206, start: 0, end: 9 }],
  ['bytes=9-', 10, { status: 206, start: 9, end: 9 }],
  ['bytes=5-', BIG, { status: 206, start: 5, end: 5 + RANGE_CHUNK_BYTES - 1 }],
  [`bytes=0-${BIG - 1}`, BIG, { status: 206, start: 0, end: BIG - 1 }],
  ['bytes=-3', 10, { status: 206, start: 7, end: 9 }],
  ['bytes=-30', 10, { status: 206, start: 0, end: 9 }],
  ['bytes=10-', 10, { status: 416 }],
  ['bytes=10-12', 10, { status: 416 }],
  ['bytes=-0', 10, { status: 416 }],
  ['bytes=0-', 0, { status: 416 }],
  ['bytes=-1', 0, { status: 416 }],
])('parseRange(%s, %i)', (header, size, want) => {
  expect(parseRange(header, size)).toEqual(want);
});

let p: Project;
let server: TestServer;
const DATA = Buffer.from('0123456789');
const put = (name: string, data: Uint8Array): string => putAsset(p, 'demo', name, data);
const get = (name: string, headers: Record<string, string> = {}, method = 'GET') =>
  request(server.port, method, `/asset/demo/${name}`, { headers: { 'x-rikai-token': server.token, ...headers } });

beforeEach(async () => {
  p = tempProject();
  makeTopic(p);
  put('v.mp4', DATA);
  server = await startTestServer(p);
});
afterEach(() => {
  vi.restoreAllMocks();
  server.close();
  removeProject(p);
});

test.each([
  ['a.mp4', 'video/mp4'],
  ['a.MOV', 'video/quicktime'],
  ['a.mp3', 'audio/mpeg'],
  ['a.m4a', 'audio/mp4'],
  ['a.wav', 'audio/wav'],
])('%s：200 は全体で、Content-Type と Accept-Ranges が付く', async (name, type) => {
  put(name, DATA);
  const r = await get(name);
  expect(r.status).toBe(200);
  expect(r.headers).toMatchObject({
    'content-type': type,
    'content-length': '10',
    'accept-ranges': 'bytes',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-security-policy': 'sandbox',
  });
  expect(r.body).toBe('0123456789');
});

test('206：指定の範囲だけを返す。416：大きさを返す。壊れた指定は 200', async () => {
  const part = await get('v.mp4', { range: 'bytes=2-5' });
  expect(part.status).toBe(206);
  expect(part.body).toBe('2345');
  expect(part.headers).toMatchObject({
    'content-range': 'bytes 2-5/10',
    'content-length': '4',
    'accept-ranges': 'bytes',
    'content-type': 'video/mp4',
    'content-security-policy': 'sandbox',
  });
  expect((await get('v.mp4', { range: 'bytes=-4' })).body).toBe('6789');
  const out = await get('v.mp4', { range: 'bytes=10-' });
  expect(out.status).toBe(416);
  expect(out.headers['content-range']).toBe('bytes */10');
  const all = await get('v.mp4', { range: 'bytes=0-1,4-5' });
  expect([all.status, all.body]).toEqual([200, '0123456789']);
});

test('終端のない Range は、8MiB で切る', async () => {
  put('big.mp4', Buffer.alloc(0));
  fs.truncateSync(path.join(p.dir, '.rikai', 'demo', 'assets', 'big.mp4'), BIG);
  const r = await get('big.mp4', { range: 'bytes=0-' });
  expect(r.status).toBe(206);
  expect(r.headers['content-range']).toBe(`bytes 0-${RANGE_CHUNK_BYTES - 1}/${BIG}`);
  expect(r.raw.length).toBe(RANGE_CHUNK_BYTES);
});

test('合言葉がなければ 403（Range つきも）。HEAD は 404', async () => {
  for (const headers of [{}, { range: 'bytes=0-1' }] as Record<string, string>[]) {
    const r = await request(server.port, 'GET', '/asset/demo/v.mp4', { headers });
    expect(r.status).toBe(403);
    expect(r.body).not.toContain('0123');
  }
  expect((await get('v.mp4', {}, 'HEAD')).status).toBe(404);
});

test('動画・音声は、assets の直下のふつうのファイルだけ（シンボリックリンク・サブフォルダ・フォルダは 404、外は 403）', async () => {
  const assets = path.join(p.dir, '.rikai', 'demo', 'assets');
  fs.symlinkSync(path.join(assets, 'v.mp4'), path.join(assets, 'link.mp4'));
  fs.mkdirSync(path.join(assets, 'sub'));
  fs.writeFileSync(path.join(assets, 'sub', 'in.mp4'), DATA);
  fs.mkdirSync(path.join(assets, 'dir.mp4'));
  for (const name of ['link.mp4', 'sub%2Fin.mp4', 'sub/in.mp4', 'sub%2F..%2Fv.mp4', 'v.mp4%2F', 'dir.mp4', 'no.mp4'])
    expect((await get(name)).status, name).toBe(404);
  expect((await get('..%2Fmeta.wav')).status).toBe(403);
});

test('画像の応答は、Range を付けても変わらない（200・全体・Accept-Ranges なし）', async () => {
  const png = pngOf(8, 8);
  put('i.png', png);
  const r = await get('i.png', { range: 'bytes=0-1' });
  expect(r.status).toBe(200);
  expect(r.raw).toEqual(png);
  const { date: _date, connection: _connection, ...headers } = r.headers;
  expect(headers).toEqual({
    'cache-control': 'no-store',
    'content-length': String(png.length),
    'content-security-policy': 'sandbox',
    'content-type': 'image/png',
    'x-content-type-options': 'nosniff',
  });
});

test.each([{}, { range: `bytes=-${200 * 1024 * 1024}` }] as Record<string, string>[])(
  '読み途中で切断すると、ファイルのストリームが閉じる %j',
  async (headers) => {
    put('huge.mp4', Buffer.alloc(0));
    fs.truncateSync(path.join(p.dir, '.rikai', 'demo', 'assets', 'huge.mp4'), 200 * 1024 * 1024);
    const spy = vi.spyOn(fs, 'createReadStream');
    const closed = Promise.withResolvers<number>();
    const req = http.get(
      {
        host: '127.0.0.1',
        port: server.port,
        path: '/asset/demo/huge.mp4',
        headers: { 'x-rikai-token': server.token, ...headers },
      },
      (res) => {
        res.once('data', () => {
          const stream = spy.mock.results[0]?.value as fs.ReadStream;
          stream.once('close', () => closed.resolve(stream.bytesRead));
          req.destroy();
        });
      },
    );
    req.on('error', () => {});
    expect(await closed.promise).toBeLessThan(200 * 1024 * 1024);
  },
);
