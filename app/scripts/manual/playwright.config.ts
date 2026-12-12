// 開発者の手作業の確認の道具（通常の `playwright test` には入らない）：実物の資料・目で見る撮影のように、環境が要り、結果が環境で変わるもの。
//   app/ で：`RIKAI_SHOTS=<dir> RICH_DECK=<資料の .html> ./node_modules/.bin/playwright test --config scripts/manual/playwright.config.ts`
// 設定は e2e と同じ（システムの Chrome・使い捨てのプロジェクトとサーバー）。環境変数がなければ、その試験は skip になる。
import { defineConfig } from '@playwright/test';
import base from '../../playwright.config';

export default defineConfig({
  ...base,
  testDir: '.',
  timeout: 300_000,
  workers: 1,
  outputDir: '../../test-results',
});
