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
    // フローの書き出しが、画面のフローの CSS を `?raw` で読む（`doc/export/exportFlowStyle.ts`）：vitest の既定は、CSS を空にするので、この 2 つ（`flow.css`・`flow-modal.css`）だけ、本物を読む
    css: { include: [/flow(?:-modal)?\.css\?raw$/] },
  },
});
