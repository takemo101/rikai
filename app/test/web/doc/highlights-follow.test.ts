// @vitest-environment jsdom
// 近い文の探し直し（F70）を、描いた本文で：moved は、本文の文に強調・番号が付く（位置は text）／review・orphan は、付けない（位置なし・番号なし・印なし）。そのまま見つかるものは、今までどおり。
// 同じ文が複数あるときは、付けたときと同じブロック（番号・ハッシュ）で決める。保存したアンカー・スレッドは、書き換えない。
import { expect, test } from 'vitest';
import type { Anchor, Thread } from '../../../src/shared/types';
import { markBlocks } from '../../../src/web/doc/render/blocks';
import { applyHighlights } from '../../../src/web/doc/render/highlights';
import { mdToFragment } from '../../../src/web/doc/render/markdown';
import { textIndex } from '../../../src/web/doc/render/textIndex';
import { anchorFromOffsets } from '../../../src/web/interact/selection';
import { thread } from '../helpers';

function article(md: string): HTMLElement {
  const art = document.createElement('article');
  const frag = mdToFragment(md, { slug: 'demo', kind: 'doc' });
  markBlocks(frag);
  art.append(frag);
  document.body.replaceChildren(art);
  return art;
}
const qa = (quote: string, over: Partial<Anchor> = {}): Anchor => ({
  blockId: '',
  blockHash: '',
  blockTag: '',
  blockText: '',
  quote,
  prefix: '',
  suffix: '',
  label: '',
  ...over,
});
const on = (id: string, anchor: Anchor): Thread => thread({ id, anchor });

const V2 = [
  '# 認証',
  '',
  'トークンの有効期間は 15 分で、期限が切れると再ログインが必要です。',
  '',
  '再試行は最大 5 回までです。',
  '',
  '古いトークンは、更新後は使用できません。',
  '',
  '閲覧者は、ドキュメントを読むことだけができます。',
  '',
].join('\n');

test('moved は付く・review と orphan は付けない・exact は今までどおり。follow に、状態・理由・候補（本文の範囲つき）', () => {
  const art = article(V2);
  const threads = [
    on('moved', qa('トークンの有効期限は 15 分で、期限が切れると再ログインが必要です。')),
    on('num', qa('再試行は最大 3 回までです。')),
    on('neg', qa('古いトークンは、更新後も使用できます。')),
    on('gone', qa('この段落は、あとで消える予定の、見本の一文です。')),
    on('same', qa('閲覧者は、ドキュメントを読むことだけができます。')),
  ];
  const snapshot = JSON.stringify(threads);
  const r = applyHighlights(art, threads, 2);
  expect(JSON.stringify(threads)).toBe(snapshot); // 保存するもの（スレッド・アンカー）は、書き換えない
  expect([...r.follow].map(([id, f]) => [id, f.state, f.reason])).toEqual([
    ['moved', 'moved', 'similar'],
    ['num', 'review', 'number'],
    ['neg', 'review', 'negation'],
    ['gone', 'orphan', 'none'],
  ]);
  expect(r.follow.get('moved')?.now).toBe('トークンの有効期間は 15 分で、期限が切れると再ログインが必要です。');
  expect(r.locs.get('moved')?.kind).toBe('text');
  expect(r.locs.get('same')?.kind).toBe('text');
  for (const id of ['num', 'neg', 'gone']) expect(r.locs.get(id), id).toEqual({ kind: 'none' });
  expect(r.nums.size).toBe(2); // 位置のあるものだけ
  expect(art.querySelectorAll('mark.hl[data-tid]')).toHaveLength(2);
  const text = textIndex(art).text;
  const cand = r.follow.get('num')?.candidates[0];
  expect(text.slice(cand?.start, cand?.end)).toBe('再試行は最大 5 回までです。');
  // 候補の範囲から、付け直しのアンカー（画面が作る形）：引用・前後の文脈・始まりのブロック
  const a = anchorFromOffsets(art, cand?.start ?? 0, cand?.end ?? 0);
  expect(a).toMatchObject({ quote: '再試行は最大 5 回までです。', blockId: 'b2', blockTag: '', label: '' });
  expect(a?.prefix.length).toBeGreaterThan(0);
  expect(textIndex(art).text).toBe(text); // 強調で、本文の文字は変わらない
});

test('同じ文が 2 つ（前後の文脈も同じ）：付けた版では、付けたときと同じブロックのほう。版が違えば（番号がずれる）、どちらにも付けない（要確認）', () => {
  const F = '前の文脈をそろえるための、同じ長さの、同じ文字の並びです。ここは、三十二文字より長く続きます。';
  const T = '後ろの文脈をそろえるための、同じ長さの、同じ文字の並びです。ここも、三十二文字より長く続きます。';
  const block = `${F}承認が必要です。${T}`;
  const twin = `# 一\n\n${block}\n\n# 二\n\n${block}\n`;
  const art1 = article(twin);
  const at = textIndex(art1).text.lastIndexOf('承認が必要です。');
  const second = anchorFromOffsets(art1, at, at + 8) as Anchor;
  expect(second.blockId).toBe('b3');
  const first = anchorFromOffsets(
    art1,
    textIndex(art1).text.indexOf('承認が必要です。'),
    textIndex(art1).text.indexOf('承認が必要です。') + 8,
  ) as Anchor;
  expect(second.prefix).toBe(first.prefix);
  expect(second.suffix).toBe(first.suffix);
  const same = applyHighlights(art1, [on('t', second)], 1);
  expect(same.locs.get('t')?.kind).toBe('text');
  expect(art1.querySelector('mark.hl[data-tid="t"]')?.closest('[data-bid]')?.getAttribute('data-bid')).toBe('b3');
  // 前に節が足されて、番号がずれた版（b3 は、1 番目の同じ文のブロックになる）：番号を決め手にしない。どちらにも付けない
  const art2 = article(`# 序\n\n導入です。\n\n${twin}`);
  expect(art2.querySelector('[data-bid="b3"]')?.textContent).toContain('承認が必要です。');
  const r = applyHighlights(art2, [on('t', second)], 2);
  expect(r.locs.get('t')).toEqual({ kind: 'none' });
  expect(art2.querySelector('mark')).toBeNull();
  expect([r.follow.get('t')?.state, r.follow.get('t')?.reason]).toEqual(['review', 'ambiguous']);
});
