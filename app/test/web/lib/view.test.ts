import { describe, expect, it } from 'vitest';
import type { TopicState } from '../../../src/web/api/queries';
import { buildView } from '../../../src/web/lib/view';

const topic = {
  rev: 1,
  meta: { slug: 'demo', title: 't', pages: { root: { title: 'r', versions: 2 } } },
  threads: [],
} as unknown as TopicState;

describe('buildView：ページの解決', () => {
  it('ない名前（Object のプロトタイプの名前を含む）は、古いリンクとして root に落ちる', () => {
    for (const page of ['nope', 'constructor', 'toString', '__proto__']) {
      const v = buildView({ slug: 'demo', page, version: 1 }, topic);
      expect(v?.page, page).toBe('root');
      expect(v?.version, page).toBe(2);
      expect(v?.key, page).toBe('demo/root/2');
    }
  });

  it('あるページは、そのまま（版の指定も生きる）', () => {
    const v = buildView({ slug: 'demo', page: 'root', version: 1 }, topic);
    expect(v?.key).toBe('demo/root/1');
  });
});
