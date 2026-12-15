// 画面（test/web）だけを試す設定。globalSetup（サーバー・CLI のビルド）を使わない（並行して作業しても、ぶつからないように）
import { defineConfig } from 'vitest/config';
import { versionDefine } from './scripts/version';

export default defineConfig({
  define: versionDefine,
  test: {
    include: ['test/web/**/*.test.{ts,tsx}'],
    environment: 'node',
    setupFiles: ['test/setup/web.ts'],
    // フローの書き出しが、画面のフローの CSS を `?raw` で読む（`doc/export/exportFlowParts.ts`）：vitest の既定は、CSS を空にするので、この 2 つ（`flow.css`・`flow-modal.css`）だけ、本物を読む
    css: { include: [/flow(?:-modal)?\.css\?raw$/] },
  },
});
