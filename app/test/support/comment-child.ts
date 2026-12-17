// 試験の子プロセス：別のプロセスから、同じプロジェクトに、ボードのコメントを 1 件付ける（ロックの競合を、実際に起こす）。使い方：`tsx comment-child.ts <root> <印の数>`。標準出力に `ok <スレッド ID>` か `ng <理由>` を出す
import { createActions } from '../../src/server/actions';
import { createStore } from '../../src/server/store';

const [root, count] = process.argv.slice(2) as [string, string];
const rect = {
  kind: 'rect',
  color: 'red',
  width: 2,
  points: [
    [0.1, 0.1],
    [0.5, 0.5],
  ],
};
const store = createStore(root);
try {
  const r = createActions(store).comment({
    topic: 'demo',
    page: 'root',
    version: store.loadMeta('demo').pages.root?.versions ?? 1,
    anchor: {
      blockId: '',
      blockHash: '',
      blockTag: '',
      blockText: '',
      quote: '',
      prefix: '',
      suffix: '',
      label: '',
      board: { frame: { id: 'splash', image: 's1.png' }, marks: Array.from({ length: Number(count) }, () => rect) },
    },
    text: '',
  } as never);
  process.stdout.write(`ok ${r.thread}`);
} catch (e) {
  process.stdout.write(`ng ${(e as Error).message}`);
}
