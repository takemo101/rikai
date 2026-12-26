// 通し再生（F87）。実際の Chrome で、時間と素材の切り替えを確かめる。素材は `test/support/video-fixtures.ts`（動画は 2 秒・上端の 8 ビットがコマ番号）と、無音の WAV。
// 確かめること：音楽を時計にして順に進む・静止画は `sec` 秒・帯で移動・音楽なし／曲が先に終わる場合も進む・`<video>` は 2 個・採用テイクを流す・再生中も API が応答する。
// 切り替わりの空白と音楽とのずれは、毎回測って出力する（`[play]`）。撮影は `RIKAI_SHOTS=<dir>`。
import type { Page } from '@playwright/test';
import { silentWav, VIDEO_FIXTURES as V } from '../test/support/video-fixtures';
import { openBoard, screenPng } from './board-ui';
import { expect, type RikaiApp, test } from './fixtures';
import { SHOTS, shot } from './ui';

const SLUG = 'bd';
const TITLE = '雨上がりの MV';

/** 0〜2 秒：drop・2〜3 秒：静止画・3〜5 秒：signal（テイク A/B）・5〜7 秒：tail */
const FRAMES = [
  { id: 'drop', video: 'drop.mp4', title: '雨どいの雫' },
  { id: 'stairs', image: 'stairs.png', sec: 1, title: '濡れた階段' },
  {
    id: 'signal',
    takes: [
      { id: 'A', video: 'signal-a.mp4' },
      { id: 'B', video: 'signal-b.mp4' },
    ],
    title: '水たまりの信号',
  },
  { id: 'tail', video: 'tail.mp4', title: '軒先' },
];
const ASSETS: Record<string, Buffer> = {
  'drop.mp4': V.cfr24A.data,
  'stairs.png': screenPng(2, { w: 640, h: 360 }),
  'signal-a.mp4': V.cfr24B.data,
  'signal-b.mp4': V.audio.data,
  'tail.mp4': V.moovEnd.data,
};

async function makeBoard(app: RikaiApp, music: number | null): Promise<void> {
  const board = { aspect: '16:9', ...(music === null ? {} : { music: 'song.wav' }), frames: FRAMES };
  const made = await app.cli(['new', SLUG, '--board', '--title', TITLE], JSON.stringify(board));
  expect(made.code, made.stdout.slice(0, 300)).toBe(0);
  for (const [name, data] of Object.entries(ASSETS)) app.writeAsset(name, data, SLUG);
  if (music !== null) app.writeAsset('song.wav', silentWav(music), SLUG);
  await app.apply({ revisions: [{ page: 'root', board }] }, { topic: SLUG });
}

async function openPlay(page: Page): Promise<void> {
  await openBoard(page, { slug: SLUG, title: TITLE });
  await page.locator('#article .bd-seg [data-view="play"]').click();
  await expect(page.locator('#article .vd-play-vp > video[data-shown]')).toHaveCount(1);
}

const btn = (page: Page, act: string) => page.locator(`#article .vd-controls [data-act="${act}"]`);
const seg = (page: Page, id: string) => page.locator(`#article [data-seg="${id}"]`);
const sceneOf = (page: Page) => page.locator('#article .vd-play-vp');
const shownSrc = (page: Page): Promise<string> =>
  page.locator('#article .vd-play-vp > video[data-shown]').evaluate((v: HTMLVideoElement) => v.src);

interface Sample {
  now: number;
  scene: string;
  /** 出ている絵：`v`＝描ける動画・`i`＝読めた静止画・null＝空白 */
  kind: 'v' | 'i' | null;
  src: string;
  media: number;
  music: number | null;
}

/** 画面の 1 コマごと（rAF）の、出ている絵と時刻を、`until` まで集める */
function record(page: Page, until: () => Promise<void>) {
  return (async () => {
    await page.evaluate(() => {
      const w = window as unknown as { __rec: { samples: unknown[]; on: boolean } };
      w.__rec = { samples: [], on: true };
      const vp = document.querySelector('#article .vd-play-vp') as HTMLElement;
      const tick = (now: number): void => {
        const el = vp.querySelector('[data-shown]');
        const v = el instanceof HTMLVideoElement ? el : null;
        const img = el?.querySelector('img');
        const audio = document.querySelector<HTMLAudioElement>('#article .vd-play audio');
        w.__rec.samples.push({
          now,
          scene: vp.dataset.scene,
          kind: v ? (v.readyState >= 2 ? 'v' : null) : img?.complete && img.naturalWidth ? 'i' : null,
          src: v?.src ?? '',
          media: v?.currentTime ?? 0,
          music: audio && !audio.paused && !audio.ended ? audio.currentTime : null,
        });
        if (w.__rec.on) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await until();
    return page.evaluate(() => {
      const w = window as unknown as {
        __rec: { samples: Sample[]; on: boolean };
      };
      w.__rec.on = false;
      return w.__rec.samples;
    });
  })();
}

test.beforeEach(async ({ page }) => {
  const ok = await page.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"'));
  test.skip(ok === '', 'このブラウザは H.264 を再生できません');
});

test('音楽つき：順に進み、静止画は sec 秒。空白なく切り替わり、動画は音楽に合う。video は 2 個。API は応答する', async ({
  app,
  page,
}) => {
  await makeBoard(app, 7);
  await openPlay(page);
  await expect(page.locator('#article .vd-play video')).toHaveCount(2);
  await expect(page.locator('#article .vd-play audio')).toHaveCount(1);
  await expect(page.locator('#article .vd-tc')).toHaveText('0:00 / 0:07');

  const samples = await record(page, async () => {
    await btn(page, 'play').click();
    await expect(sceneOf(page)).toHaveAttribute('data-scene', 'signal', { timeout: 8000 });
    const api = await page.evaluate(async () => {
      const from = performance.now();
      const res = await fetch('/api/topic/bd');
      await res.json();
      return { status: res.status, ms: performance.now() - from };
    });
    expect(api.status).toBe(200);
    expect(api.ms).toBeLessThan(1000);
    await expect(btn(page, 'play')).toHaveAttribute('aria-label', '再生', { timeout: 12_000 });
  });

  const start = samples.findIndex((s) => s.music !== null);
  const end = samples.findLastIndex((s) => s.music !== null);
  const playing = samples.slice(start, end + 1);
  expect(playing.filter((s) => s.kind === null)).toHaveLength(0);
  const order = playing.map((s) => s.scene).filter((s, i, a) => s !== a[i - 1]);
  expect(order).toEqual(['drop', 'stairs', 'signal', 'tail']);
  const still = playing.filter((s) => s.scene === 'stairs');
  const stillMs = (still.at(-1)?.now ?? 0) - (still[0]?.now ?? 0);
  expect(stillMs).toBeGreaterThan(850);
  expect(stillMs).toBeLessThan(1150);

  const starts: Record<string, number> = { drop: 0, stairs: 2, signal: 3, tail: 5 };
  // ずれ：動画の位置 −（音楽の位置 − シーンの始まり）
  const drift = playing
    .filter((s) => s.kind === 'v')
    .map((s) => Math.abs(s.media - ((s.music ?? 0) - (starts[s.scene] ?? 0))))
    .sort((a, b) => a - b);
  const q = (p: number): number => Math.round((drift[Math.floor((drift.length - 1) * p)] ?? 0) * 1000);
  // 切り替わり：境目からの遅れ（音楽の時刻）と、次の動画が 2 コマ目へ進むまで
  const switches = order.slice(1).map((id) => {
    const i = playing.findIndex((s) => s.scene === id);
    const first = playing[i] as Sample;
    const late = Math.round(((first.music ?? 0) - (starts[id] ?? 0)) * 1000);
    if (first.kind !== 'v') return `${id} 遅れ ${late}ms`;
    const moved = playing.slice(i).find((s) => s.media >= 1 / 24);
    return `${id} 遅れ ${late}ms・動き出し ${Math.round((moved?.now ?? 0) - first.now)}ms`;
  });
  const raf = Math.max(...playing.slice(1).map((s, k) => s.now - (playing[k] as Sample).now));
  console.log(
    `[play] 空白のコマ 0 / ${playing.length}・静止画 ${Math.round(stillMs)}ms・rAF の間隔の最大 ${Math.round(raf)}ms`,
  );
  console.log(`[play] 音楽とのずれ |ms| 中央 ${q(0.5)}・95% ${q(0.95)}・最大 ${q(1)}（n=${drift.length}）`);
  console.log(`[play] 切り替わり：${switches.join(' / ')}`);
  expect(q(0.95)).toBeLessThan(100);
  await expect(page.locator('#article .vd-tc')).toHaveText('0:07 / 0:07');
});

test('帯で移動・停止・頭から・一覧の選び。採用テイクを流す', async ({ app, page }) => {
  await makeBoard(app, 7);
  await openPlay(page);

  await seg(page, 'signal').click();
  await expect(sceneOf(page)).toHaveAttribute('data-scene', 'signal');
  await expect(seg(page, 'signal')).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('#article .vd-tc')).toHaveText('0:03 / 0:07');
  await expect.poll(() => shownSrc(page)).toContain('signal-a.mp4');
  await expect(page.locator('nav.bd-list [data-frame="signal"]')).toHaveAttribute('aria-current', 'true');

  await btn(page, 'play').click();
  await seg(page, 'stairs').click();
  await expect(btn(page, 'play')).toHaveAttribute('aria-label', '停止');
  await expect(page.locator('#article [data-still="stairs"][data-shown]')).toBeVisible();
  await expect(sceneOf(page)).toHaveAttribute('data-scene', 'signal', { timeout: 5000 });
  await btn(page, 'play').click();
  const tc = await page.locator('#article .vd-tc').textContent();
  const paused = await page
    .locator('#article .vd-play-vp > video')
    .evaluateAll((all) => (all as HTMLVideoElement[]).every((v) => v.paused));
  expect(paused).toBe(true);
  expect(tc).toBe('0:03 / 0:07');

  await page.locator('nav.bd-list [data-frame="tail"]').click();
  await expect(sceneOf(page)).toHaveAttribute('data-scene', 'tail');
  await expect.poll(() => shownSrc(page)).toContain('tail.mp4');
  await btn(page, 'head').click();
  await expect(sceneOf(page)).toHaveAttribute('data-scene', 'drop');
  await expect(page.locator('#article .vd-tc')).toHaveText('0:00 / 0:07');

  // テイク B を採用すると、流す素材が替わる
  const status = await page.evaluate(async () => {
    const res = await fetch('/api/frameState', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ topic: 'bd', page: 'root', version: 2, frame: 'signal', status: 'adopted', take: 'B' }),
    });
    return res.status;
  });
  expect(status).toBe(200);
  await seg(page, 'signal').click();
  await expect.poll(() => shownSrc(page)).toContain('signal-b.mp4');
});

for (const [name, music] of [
  ['音楽なし', null],
  ['曲が途中で終わる', 1],
] as const) {
  test(`${name}：時計が進み、最後まで行く`, async ({ app, page }) => {
    await makeBoard(app, music);
    await openPlay(page);
    const from = Date.now();
    await btn(page, 'play').click();
    await expect(sceneOf(page)).toHaveAttribute('data-scene', 'stairs', { timeout: 5000 });
    await expect(sceneOf(page)).toHaveAttribute('data-scene', 'tail', { timeout: 6000 });
    await expect(btn(page, 'play')).toHaveAttribute('aria-label', '再生', { timeout: 6000 });
    expect(Date.now() - from).toBeGreaterThan(6500);
    await expect(page.locator('#article .vd-tc')).toHaveText('0:07 / 0:07');
  });
}

test('撮影：通し再生 × ライト／ダーク × 窓 1360／900／390', async ({ app, page }) => {
  test.skip(!SHOTS, 'RIKAI_SHOTS を指定したときだけ');
  await makeBoard(app, 7);
  await openPlay(page);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const width of [1360, 900, 390]) {
      await page.setViewportSize({ width, height: 860 });
      await seg(page, 'signal').click();
      await expect.poll(() => shownSrc(page)).toContain('signal-a.mp4');
      await shot(page, `play-${scheme}-${width}`);
    }
  }
  await seg(page, 'stairs').click();
  await shot(page, 'play-still');
});
