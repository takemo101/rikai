// @vitest-environment jsdom
// アラート（`> [!NOTE]`）の中の数式：カードの見出し（`blockLabel`）は、描く前も後も同じ（描いた数式〔KaTeX の HTML・MathML〕の文字を、見出しに混ぜない）。実際に `mdToFragment`＋`fillMath` で作った DOM で試す
import { expect, test } from 'vitest';
import { blockEls, blockLabel, markBlocks } from '../../../src/web/doc/render/blocks';
import { mdToFragment } from '../../../src/web/doc/render/markdown';
import { fillMath } from '../../../src/web/doc/render/math';

const page = (md: string): HTMLElement => {
  const box = document.createElement('div');
  box.id = 'article';
  box.append(mdToFragment(md, { slug: 'demo', kind: 'doc' }));
  markBlocks(box);
  document.body.replaceChildren(box);
  return box;
};

test('アラートの中の文中の数式：見出しの文字は、描く前と後で同じ（`メモ: 式 $x^2$ を見る`）', async () => {
  const art = page('> [!NOTE]\n> 式 $x^2$ を見る\n');
  const block = blockEls(art)[0];
  if (!block) throw new Error('ブロックがない');
  const before = blockLabel(block);
  expect(before).toBe('メモ: 式 $x^2$ を見る');
  await fillMath(art);
  expect(art.querySelector('.math-out')).not.toBeNull(); // 描けている（描いた数式の文字が、本文に入っている）
  expect(blockLabel(block)).toBe(before);
});
