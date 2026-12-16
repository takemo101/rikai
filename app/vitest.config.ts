import { defineConfig } from 'vitest/config';
import { versionDefine } from './scripts/version';

export default defineConfig({
  define: versionDefine,
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
    environment: 'node',
    globalSetup: ['test/setup/htmlapp-worker.ts', 'test/setup/cli.ts'],
    // 画面（test/web）は、ファイルごとに `// @vitest-environment jsdom`。その環境でだけ、DOM の掃除・jest-dom を入れる
    setupFiles: ['test/setup/web.ts'],
    // フロー・ボードの書き出しが、画面の CSS を `?raw` で読む（`doc/export/exportFlowStyle.ts`・`exportBoardStyle.ts`）：vitest の既定は、CSS を空にするので、この 3 つ（`flow.css`・`flow-modal.css`・`board.css`）だけ、本物を読む
    css: { include: [/(?:flow(?:-modal)?|board)\.css\?raw$/] },
  },
});
