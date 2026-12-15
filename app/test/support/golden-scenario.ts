// 保存形の golden の場面：Markdown・HTML のトピックを、決まった時刻・決まった操作で作り、保存したファイルの文字を、そのまま返す。
// **フローモード（F77）を足す前の実装が出した文字**を、`test/server/flow-golden.test.ts` が、1 バイトも変わらないことの基準にする（基準の文字は、足す前の実装で、この関数を動かして得た）。
// 資料・コメントは、作り物。時刻は、呼ぶ側が固定する（`vi.setSystemTime`）。
import fs from 'node:fs';
import path from 'node:path';
import { createActions } from '../../src/server/actions';
import { createAgent } from '../../src/server/agent';
import { createStore } from '../../src/server/store';

const DECK =
  '<!doctype html><html><head><title>図解</title></head><body>\n<section class="slide" data-slide-id="s1"><h1>題</h1><p>本文です。</p></section>\n</body></html>\n';

const anchor = (over: Record<string, unknown> = {}) => ({
  blockId: 'b1',
  blockHash: 'h1',
  blockTag: 'P',
  blockText: '本文です。',
  quote: '本文',
  prefix: '',
  suffix: '',
  label: '',
  ...over,
});

/** 保存したファイルの、相対パス → 文字（一時のプロジェクトの場所は `<ROOT>` に置き換える：round に、絶対パスが入るため） */
export function goldenFiles(root: string, slug: string): Record<string, string> {
  const out: Record<string, string> = {};
  const base = path.join(root, '.rikai', slug);
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else out[path.relative(base, p)] = fs.readFileSync(p, 'utf8').split(root).join('<ROOT>');
    }
  };
  walk(base);
  return out;
}

/** Markdown のトピックと、HTML のトピック（スライドのコメント・要素のコメント）を作り、操作する。`root` の下の `.rikai/` に書く */
export function runGoldenScenario(root: string): { md: Record<string, string>; html: Record<string, string> } {
  const store = createStore(root);
  const actions = createActions(store, {});
  const agent = createAgent(store);

  store.newTopic('plain', '題', '試験', '# 題\n\n本文です。\n');
  const t1 = actions.comment({ topic: 'plain', page: 'root', version: 1, anchor: anchor(), text: '質問です' }).thread;
  actions.submit({ topic: 'plain', note: '全体の伝言' });
  agent.cmdApply('plain', {
    replies: [{ thread: t1, body: '返信です' }],
    revisions: [{ page: 'root', markdown: '# 直した\n\n本文です。\n' }],
    pages: [{ id: 'sub', title: '子', markdown: '# 子\n' }],
    threads: [{ page: 'root', body: '確認です', anchor: anchor({ quote: '直した' }) }],
  });

  store.newTopic('deck', '図解', '試験', DECK, 'html');
  actions.comment({
    topic: 'deck',
    page: 'root',
    version: 1,
    anchor: anchor({
      blockId: '',
      blockHash: '',
      blockTag: 'section',
      quote: '',
      slide: { id: 's1', n: 1, title: '題' },
    }),
    text: 'わからない',
  });
  actions.comment({
    topic: 'deck',
    page: 'root',
    version: 1,
    anchor: anchor({ sel: 'section.slide > p', quote: '本文です。' }),
    text: '要素へ',
  });
  actions.submit({ topic: 'deck' });
  agent.cmdApply('deck', {
    revisions: [{ page: 'root', html: DECK.replace('本文です。', '直しました。') }],
    pages: [{ id: 'extra', title: '追加', html: DECK }],
  });
  return { md: goldenFiles(root, 'plain'), html: goldenFiles(root, 'deck') };
}
