// コメントの位置（Anchor）の `slide`（F73：スライド全体を指す印 `{ id, n?, title? }`）：`normAnchor`・`normSlide` は、検査して持つだけ。
// **既存の保存形は、変わらない**：`slide` がなければ、出力にキーが現れない（threads.json のバイトが、同じ）。`slide` のために、`SCHEMA` は上げない（上がるのは、フローのページがあるトピックだけ：F77）。
import { expect, test } from 'vitest';
import { normAnchor, normSlide } from '../../src/server/anchor';
import { SLIDE_TITLE_MAX } from '../../src/shared/slides';
import type { Anchor } from '../../src/shared/types';
import { removeProject, tempProject } from './helpers';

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
const golden =
  '{"blockId":"b3","blockHash":"k9x","blockTag":"P","blockText":"段落の文字","quote":"選んだ文","prefix":"前","suffix":"後","label":""}';

test('normAnchor：slide がない既存の形は、1 バイトも変わらない（キーの順・slide のキーが現れない）', () => {
  expect(JSON.stringify(normAnchor(old))).toBe(golden);
  for (const slide of [undefined, null, '', 'a', 5, true, [], {}, { n: 3 }, { id: '' }, { id: '-x' }, { id: 5 }, []])
    expect(JSON.stringify(normAnchor({ ...old, slide })), JSON.stringify(slide)).toBe(golden);
  expect('slide' in (normAnchor(old) as Anchor)).toBe(false);
  // sel・rect と併せた既存の形（rect → sel の順）も、変わらない
  const rect = { x: 0.1, y: 0.2, w: 0.5, h: 0.5 };
  expect(JSON.stringify(normAnchor({ ...old, rect, sel: '#a' }))).toBe(
    `${golden.slice(0, -1)},"rect":{"x":0.1,"y":0.2,"w":0.5,"h":0.5},"sel":"#a"}`,
  );
});

test('normAnchor：slide は、検査して、最後のキーに持つ（rect・sel のあと）。ほかの項目は、変わらない', () => {
  const a = normAnchor({ ...old, slide: { id: 'token', n: 3, title: 'トークンとは' } }) as Anchor;
  expect(a.slide).toEqual({ id: 'token', n: 3, title: 'トークンとは' });
  expect(a.blockId).toBe('b3');
  expect(JSON.stringify(a)).toBe(`${golden.slice(0, -1)},"slide":{"id":"token","n":3,"title":"トークンとは"}}`);
  const all = normAnchor({ ...old, rect: { x: 0, y: 0, w: 1, h: 1 }, sel: '#a', slide: { id: 's1' } }) as Anchor;
  expect(Object.keys(all).slice(-3)).toEqual(['rect', 'sel', 'slide']);
  // AI の `threads[].anchor.slide` は、`{ id }` だけでよい（quote なしのスレッド）
  expect(normAnchor({ slide: { id: 's-expired' } })).toEqual({
    blockId: '',
    blockHash: '',
    blockTag: '',
    blockText: '',
    quote: '',
    prefix: '',
    suffix: '',
    label: '',
    slide: { id: 's-expired' },
  });
});

test('normSlide：id の形（SLIDE_ID）・なければ slide ごと持たない', () => {
  for (const ok of ['a', 'A9', 'a-b_c.d:e', `a${'b'.repeat(63)}`, '0'])
    expect(normSlide({ id: ok })).toEqual({ id: ok });
  for (const bad of [
    '',
    '-a',
    '.a',
    'a b',
    'a/b',
    'あ',
    `a${'b'.repeat(64)}`,
    'a\n',
    'a\u200b',
    5,
    null,
    undefined,
    {},
    [],
  ])
    expect(normSlide({ id: bad }), JSON.stringify(bad)).toBeNull();
  for (const bad of [null, undefined, 'a', 5, true, [], [{ id: 'a' }]]) expect(normSlide(bad)).toBeNull();
});

test('normSlide：n は 1〜999 の整数だけ（ほかは省く）・0 始まりの番号は受けない', () => {
  for (const ok of [1, 2, 999]) expect(normSlide({ id: 'a', n: ok })).toEqual({ id: 'a', n: ok });
  for (const bad of [0, -1, 1000, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '3', null, true, []])
    expect(normSlide({ id: 'a', n: bad }), String(bad)).toEqual({ id: 'a' });
});

test('normSlide：title は、見える形・空白を整える・120 字まで（長すぎるものは、切らず省く＝何度かけても同じ）', () => {
  expect(normSlide({ id: 'a', title: '  認可の  流れ\n' })?.title).toBe('認可の 流れ');
  expect(normSlide({ id: 'a', title: 'あ'.repeat(SLIDE_TITLE_MAX) })?.title).toBe('あ'.repeat(SLIDE_TITLE_MAX));
  expect(normSlide({ id: 'a', title: 'あ'.repeat(SLIDE_TITLE_MAX + 1) })).toEqual({ id: 'a' });
  expect(normSlide({ id: 'a', title: 'x\u200by\u{e0041}' })?.title).toBe('x\\u200By\\u{E0041}');
  for (const bad of ['', '   ', 5, null, {}, [], true])
    expect(normSlide({ id: 'a', title: bad }), String(bad)).toEqual({ id: 'a' });
  const shown = normSlide({ id: 'a', title: '\u200b'.repeat(100) })?.title as string;
  expect(normSlide({ id: 'a', title: shown })?.title).toBe(shown);
  expect(normSlide({ id: 'a', title: { toString: () => 'x' } })).toEqual({ id: 'a' });
});

test('normSlide：自分の持つキーだけを読む・余分なキーは持たない・新しいオブジェクト・__proto__', () => {
  const src = { id: 'a', n: 2, title: 't', extra: 1, __admin: true };
  const out = normSlide(src);
  expect(out).toEqual({ id: 'a', n: 2, title: 't' });
  expect(out).not.toBe(src);
  expect(normSlide(Object.create({ id: 'a' }))).toBeNull();
  expect(normSlide(Object.assign(Object.create({ n: 3, title: 'x' }), { id: 'a' }))).toEqual({ id: 'a' });
  const hostile = JSON.parse('{"id":"a","__proto__":{"n":3,"title":"x"},"constructor":{"x":1}}');
  expect(normSlide(hostile)).toEqual({ id: 'a' });
  expect(Object.keys(normSlide(hostile) as object)).toEqual(['id']);
});

test('slide は省略できる項目：HTML のページのトピックは、スライドのコメントを付けても、データの版は 2 のまま（版を上げるのは、フローのページだけ）', () => {
  const p = tempProject();
  try {
    p.store.newTopic(
      'deck',
      '題',
      '試験',
      '<!doctype html><section class="slide" data-slide-id="s1"><h1>題</h1></section>',
      'html',
    );
    p.actions.comment({
      topic: 'deck',
      page: 'root',
      version: 1,
      anchor: { slide: { id: 's1', n: 1 }, label: 'スライド 1' } as never,
      text: '質問',
    });
    expect(p.store.loadMeta('deck').schema).toBe(2);
  } finally {
    removeProject(p);
  }
});
