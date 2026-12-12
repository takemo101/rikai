// 実際のブラウザ（システムの Chrome）での e2e。ブラウザのダウンロードはしない（RIKAI_CHROME か、一般的な場所の Chrome を使う）。
// 1 つのテストにつき 1 つの使い捨てプロジェクト・サーバー（fixtures.ts。一時ディレクトリは `mkdtemp`・ポートは、ルートのパスから決まる番号〔使われていれば、次の番号・最後は空きポート〕）：worker 間で、状態を共有しない。
import fs from 'node:fs';
import { defineConfig } from '@playwright/test';
import { CHROME } from './e2e/env';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.ts',
  workers: 4, // ファイル単位で並列（1 つのファイルの中は、順に流す）。`--workers=1` で、順に流せる
  fullyParallel: false,
  retries: 0,
  timeout: 60_000, // 1 件の既定。20 秒を超える長い試験は、spec の中の `test.setTimeout(…)` で、自分の値を書く（既定のままだと、負荷で 60 秒を超えたときに、気づきにくい）
  expect: { timeout: 10_000 },
  reporter: [['list']],
  outputDir: 'test-results',
  use: {
    viewport: { width: 1360, height: 900 },
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    launchOptions: fs.existsSync(CHROME) ? { executablePath: CHROME, args: ['--no-sandbox'] } : {},
  },
});
