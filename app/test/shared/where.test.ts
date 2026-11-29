import assert from 'node:assert/strict';
import { expect, test } from 'vitest';
import { parseDoc, WHERE_MAX_CHARS, type WhereAnchor, whereOf } from '../../src/shared/where';

// 作り物の資料。行の番号を、実際の行の文字で確かめる（求めた行を、元の文書で切り出すと、引用・ブロックが出てくること）
const MD = [
  '---',
  'title: 作り物',
  '# front の見出し（数えない）',
  '---',
  '',
  '前置きの段落。',
  '',
  '# 認証',
  '',
  'ログインの説明。',
  '',
  '```sh',
  '# コードの中の # は見出しではない',
  'echo hello',
  '```',
  '',
  '## 再試行',
  '',
  '失敗したら、リトライの流れに従う。',
  '',
  '- 項目 A',
  '- 項目 B',
  '',
  '失敗したら、リトライの流れに従う。',
  '',
  '## **太字**の見出し',
  '',
  '**重要**な点です。',
  '',
  'Setext の見出し',
  '===============',
  '',
  '最後の段落。',
  '',
].join('\n');

const linesOf = (md: string, l: [number, number]): string =>
  md
    .replace(/\r\n/g, '\n')
    .split('\n')
    .slice(l[0] - 1, l[1])
    .join('\n');

const at = (md: string, a: WhereAnchor, version = 1) => {
  const doc = parseDoc(md);
  assert.ok(doc);
  return whereOf(doc, a, version);
};

test('見出しの階層・見出しの下の何番目のブロックか・行が、実際の行と合う（フロントマター・コードの # は、見出しにしない）', () => {
  const w = at(MD, { quote: 'ログインの説明' });
  assert.deepEqual(w, { headings: ['認証'], block: 1, lines: [10, 10], version: 1 });
  assert.equal(linesOf(MD, w?.lines as [number, number]), 'ログインの説明。');

  const code = at(MD, { quote: 'echo hello' });
  assert.deepEqual(code?.headings, ['認証']);
  assert.equal(code?.block, 2, 'コードブロックは、見出しの下の 2 番目');
  assert.deepEqual(code?.lines, [14, 14], '引用がある行だけ（ブロック全体ではない）');

  const sub = at(MD, { quote: '項目 B' });
  assert.deepEqual(sub, { headings: ['認証', '再試行'], block: 2, lines: [22, 22], version: 1 });
});

test('見出しより前（フロントマターの後）は headings が空。見出しそのものは block 0・記法を外した題・setext も見出し', () => {
  assert.deepEqual(at(MD, { quote: '前置きの段落' }), { headings: [], block: 1, lines: [6, 6], version: 1 });
  assert.deepEqual(at(MD, { quote: '再試行' }), {
    headings: ['認証', '再試行'],
    block: 0,
    lines: [17, 17],
    version: 1,
  });
  assert.deepEqual(at(MD, { quote: '最後の段落' })?.headings, ['Setext の見出し']);
  assert.deepEqual(at(MD, { quote: '重要' })?.headings, ['認証', '太字の見出し']);
});

test('同じ文が 2 つ：描いたブロック（blockId）で選ぶ。前後の文脈でも選ぶ。決められなければ、先頭を選ばず、ブロック全体（approx）か null', () => {
  const quote = 'リトライの流れ';
  // MD の DOM の順：0 前置き 1 # 認証 … （前付けも DOM の要素）。ブロックの番号は、実際の DOM と同じ数え方（前付け：hr・段落・見出し・hr の 4 つ）
  const doc = parseDoc(MD);
  assert.ok(doc);
  const first = whereOf(doc, { quote, blockId: 'b9', blockTag: 'P' }, 1);
  const second = whereOf(doc, { quote, blockId: 'b12', blockTag: 'P' }, 1);
  assert.deepEqual(
    [first?.lines, second?.lines],
    [
      [19, 19],
      [24, 24],
    ],
  );
  assert.equal(first?.approx, undefined);

  // blockId がなくても、前後の文脈で選ぶ
  const ctx = whereOf(doc, { quote, prefix: '失敗したら、', suffix: 'に従う。\n' }, 1);
  assert.equal(ctx, null, '2 つとも同じ文脈で、同点：先頭を選ばない');
  const md2 = '# 題\n\nAAA 冪等 BBB。\n\nCCC 冪等 DDD。\n';
  assert.deepEqual(at(md2, { quote: '冪等', prefix: 'CCC ', suffix: ' DDD' })?.lines, [5, 5]);
  assert.deepEqual(at(md2, { quote: '冪等', prefix: 'AAA ', suffix: ' BBB' })?.lines, [3, 3]);

  // 同じブロックの中に 2 つ、文脈もない：そのブロック全体（approx）
  const md3 = '# 題\n\n冪等と冪等。\n';
  const w = at(md3, { quote: '冪等', blockId: 'b1', blockTag: 'P' });
  assert.deepEqual(w, { headings: ['題'], block: 1, lines: [3, 3], version: 1, approx: true });
  assert.equal(at(md3, { quote: '冪等' }), null, 'ブロックも決められない：where なし');
});

test('描画後の文字が、元の文字と違う引用（**強調**・リンク）は、ブロック全体の行（approx）。ブロックが分からなければ null', () => {
  const quote = '重要な点';
  const w = at(MD, { quote, blockId: 'b14', blockTag: 'P' });
  assert.deepEqual(w, { headings: ['認証', '太字の見出し'], block: 1, lines: [28, 28], version: 1, approx: true });
  assert.equal(at(MD, { quote }), null);
});

test('引用のない（画像・図・範囲）コメントは、ブロックの行。blockId が信じられないときは出さない', () => {
  const md = '# 題\n\n![図](assets/a.png)\n\n```mermaid\nflowchart LR\n  A-->B\n```\n\n- 項目 1\n- 項目 2\n';
  const doc = parseDoc(md);
  assert.ok(doc);
  assert.deepEqual(whereOf(doc, { quote: '', blockId: 'b1', blockTag: 'P' }, 3), {
    headings: ['題'],
    block: 1,
    lines: [3, 3],
    version: 3,
  });
  assert.deepEqual(whereOf(doc, { quote: '', blockId: 'b2', blockTag: 'DIV' }, 1)?.lines, [5, 8]);
  assert.deepEqual(
    whereOf(doc, { quote: '', blockId: 'b4', blockTag: 'LI' }, 1)?.lines,
    [11, 11],
    'リストは、項目ごと',
  );
  assert.equal(
    whereOf(doc, { quote: '', blockId: 'b4', blockTag: 'LI' }, 1)?.block,
    3,
    '…でも block は、リスト全体で 1 つ',
  );
  assert.equal(
    whereOf(doc, { quote: '', blockId: 'b1', blockTag: 'TABLE' }, 1),
    null,
    '種類が合わない：別のブロックかもしれない',
  );
  assert.equal(whereOf(doc, { quote: '', blockId: 'b99', blockTag: 'P' }, 1), null);
  assert.equal(whereOf(doc, { quote: '', blockId: '', blockTag: '' }, 1), null);
  assert.equal(whereOf(doc, null, 1), null);
});

test('HTML のブロックより後の blockId は、使わない（描いた要素の数が、トークンの数と合わない）', () => {
  const md = '# 題\n\n<div>a</div>\n<div>b</div>\n\n同じ文。\n\n別の段落。\n\n同じ文。\n';
  const doc = parseDoc(md);
  assert.ok(doc);
  assert.deepEqual(
    whereOf(doc, { quote: '', blockId: 'b0', blockTag: 'H1' }, 1)?.lines,
    [1, 1],
    'HTML より前は、使える',
  );
  assert.equal(whereOf(doc, { quote: '', blockId: 'b3', blockTag: 'P' }, 1), null);
  assert.equal(
    whereOf(doc, { quote: '同じ文', blockId: 'b4', blockTag: 'P' }, 1),
    null,
    '2 つあって、ブロックも分からない',
  );
  assert.deepEqual(whereOf(doc, { quote: '別の段落' }, 1)?.lines, [8, 8], '引用が 1 つなら、blockId なしで決まる');
});

test('CRLF の資料でも、行は、実際の行（\\n の数）と合う', () => {
  const crlf = MD.replace(/\n/g, '\r\n');
  const w = at(crlf, { quote: 'ログインの説明' });
  assert.deepEqual(w?.lines, [10, 10]);
  assert.deepEqual(at(crlf, { quote: '項目 B' })?.lines, [22, 22]);
});

test('版が違えば、その版の資料の行・版の番号を出す（呼ぶ側が、createdOnVersion の資料を渡す）', () => {
  const v1 = '# 題\n\n結論。\n';
  const v2 = '# 題\n\n前書きを足した。\n\n結論。\n';
  assert.deepEqual(at(v1, { quote: '結論' }, 1), { headings: ['題'], block: 1, lines: [3, 3], version: 1 });
  assert.deepEqual(at(v2, { quote: '結論' }, 2), { headings: ['題'], block: 2, lines: [5, 5], version: 2 });
});

test('見出しがない資料・複数行の段落・折り返しで変わった空白', () => {
  const md = '最初の段落の\n続きの行です。\n\n次の段落。\n';
  assert.deepEqual(at(md, { quote: '続きの行' }), { headings: [], block: 1, lines: [2, 2], version: 1 });
  assert.deepEqual(at(md, { quote: '段落の 続き' })?.lines, [1, 2], '空白（改行）だけが違う引用は、元の範囲');
  assert.deepEqual(at(md, { quote: '次の段落' })?.block, 2);
});

test('数式ブロックの中の # は、見出しにしない（画面と同じ字句解析）。大きすぎる資料は、解析しない', () => {
  const md = '# 題\n\n$$\n# x\n$$\n\n後ろの段落。\n';
  assert.deepEqual(at(md, { quote: '後ろの段落' })?.headings, ['題']);
  assert.equal(parseDoc('a'.repeat(WHERE_MAX_CHARS + 1)), null);
  expect(parseDoc('')).not.toBeNull();
});

test('見出しの題：記号（& < >）・コード・リンクは、読める文字にする。長い題は切る。入れ子の深すぎる資料でも、例外にしない', () => {
  const md = '## A & B < C `code` [リンク](https://example.com)\n\n本文。\n';
  assert.deepEqual(at(md, { quote: '本文' })?.headings, ['A & B < C code リンク']);
  const long = `## ${'あ'.repeat(300)}\n\n本文。\n`;
  assert.equal(at(long, { quote: '本文' })?.headings[0]?.length, 100);
  const deep = `${'>'.repeat(20000)} 深い\n`;
  expect(() => parseDoc(deep)).not.toThrow();
});

test('blockId の番号がずれているとき（描いた文字が、そのブロックの文字と違う・引用を含まない）は、別の場所を出さず、where なし', () => {
  // b6 は「ログインの説明。」の段落。画面が付けた blockText が、別の文章なら、番号がずれている
  assert.deepEqual(at(MD, { quote: '', blockId: 'b6', blockTag: 'P', blockText: 'ログインの説明。' })?.lines, [10, 10]);
  assert.equal(at(MD, { quote: '', blockId: 'b6', blockTag: 'P', blockText: 'まったく別の文章です' }), null);
  // 引用が、元の文字では見つからず、blockId のブロックにも含まれない：ブロック全体を出さない
  assert.equal(at(MD, { quote: '重要な点', blockId: 'b6', blockTag: 'P' }), null);
  // 描いた文字に近い（記法を外した）文字で照合する：**強調**・リンク・表のセル
  const md = '# 題\n\n**重要**な[点](https://example.com)です。\n\n| 項目 | 値 |\n| --- | --- |\n| 有効期限 | 15分 |\n';
  assert.deepEqual(
    at(md, { quote: '重要な点です', blockId: 'b1', blockTag: 'P', blockText: '重要な点です。' })?.approx,
    true,
  );
  assert.deepEqual(
    at(md, { quote: '', blockId: 'b2', blockTag: 'TABLE', blockText: '項目値有効期限15分' })?.lines,
    [5, 7],
  );
});
