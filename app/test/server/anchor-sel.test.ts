// コメントの位置（Anchor）の `sel`（完全な HTML のページの、要素の selector）：`normAnchor` は、受け入れて保持するだけ。
// **既存の保存形は、変わらない**：`sel` がなければ、出力にキーが現れない（threads.json のバイトが、同じ）。
import { expect, test } from 'vitest';
import { normAnchor } from '../../src/server/anchor';
import type { Anchor } from '../../src/shared/types';

const old = {
  blockId: 'b3',
  blockHash: 'k9x',
  blockTag: 'P',
  blockText: '段落の文字',
  quote: '選んだ文',
  prefix: '前',
  suffix: '後',
  label: '',
};

test('normAnchor：sel がない既存の形は、1 バイトも変わらない（キーの順・sel のキーが現れない）', () => {
  const golden =
    '{"blockId":"b3","blockHash":"k9x","blockTag":"P","blockText":"段落の文字","quote":"選んだ文","prefix":"前","suffix":"後","label":""}';
  expect(JSON.stringify(normAnchor(old))).toBe(golden);
  expect(JSON.stringify(normAnchor({ ...old, sel: undefined }))).toBe(golden);
  expect(JSON.stringify(normAnchor({ ...old, sel: '' }))).toBe(golden);
  expect(JSON.stringify(normAnchor({ ...old, sel: null }))).toBe(golden);
  expect(JSON.stringify(normAnchor({ ...old, sel: 5 }))).toBe(golden);
  expect('sel' in (normAnchor(old) as Anchor)).toBe(false);
  // 範囲（rect）のある既存の形も、同じ（rect のあとに sel）
  const rect = { x: 0.1, y: 0.2, w: 0.5, h: 0.5 };
  expect(JSON.stringify(normAnchor({ ...old, rect }))).toBe(
    `${golden.slice(0, -1)},"rect":{"x":0.1,"y":0.2,"w":0.5,"h":0.5}}`,
  );
});

test('normAnchor：sel は、検査して持つ（見える形・空白を整える・200 字まで。長すぎるものは、持たない）。ほかの項目は、変わらない', () => {
  const a = normAnchor({ ...old, blockId: 'f4', sel: ' #intro >  p:nth-of-type(2) ' }) as Anchor;
  expect(a.sel).toBe('#intro > p:nth-of-type(2)');
  expect(a.blockId).toBe('f4');
  expect(Object.keys(a).at(-1)).toBe('sel');
  expect(JSON.stringify(a).endsWith(',"sel":"#intro > p:nth-of-type(2)"}')).toBe(true);
  expect(normAnchor({ ...old, sel: 'a'.repeat(200) })?.sel).toBe('a'.repeat(200));
  expect(normAnchor({ ...old, sel: 'a'.repeat(201) })?.sel).toBeUndefined();
  expect(normAnchor({ ...old, sel: '#x\u200by\u{e0041}' })?.sel).toBe('#x\\u200By\\u{E0041}');
  // 画面が整えた形を、サーバーが、もう一度整えても、同じ（上限の内側の見える形を、途中で切らない）
  const shown = normAnchor({ ...old, sel: '\u200b'.repeat(150) })?.sel as string;
  expect(shown.length).toBe(900);
  expect(normAnchor({ ...old, sel: shown })?.sel).toBe(shown);
  expect(normAnchor({ ...old, sel: { toString: () => 'a' } })?.sel).toBeUndefined();
});
