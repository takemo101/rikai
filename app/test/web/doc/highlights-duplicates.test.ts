// @vitest-environment jsdom
// 同じ語句・同じ文が、本文に複数あるときの、コメントの位置（F12）：画面と同じ経路で、確かめる。
// 付ける：本文を描く → 選択（`Selection`）→ `anchorFromSelection`（画面がアンカーを作る関数）。
// 版が変わる：新しい本文を描く → `applyHighlights`（位置づけと強調）。強調（mark）が、どこの文字を囲むかを見る。
import { afterEach, expect, test } from 'vitest';
import { occurrences } from '../../../src/shared/anchor';
import type { Anchor, Thread } from '../../../src/shared/types';
import { markBlocks } from '../../../src/web/doc/render/blocks';
import { applyHighlights } from '../../../src/web/doc/render/highlights';
import { mdToFragment } from '../../../src/web/doc/render/markdown';
import { textIndex } from '../../../src/web/doc/render/textIndex';
import { anchorFromSelection } from '../../../src/web/interact/selection';
import { thread } from '../helpers';

afterEach(() => {
  getSelection()?.removeAllRanges();
  document.body.replaceChildren();
});

function render(md: string): HTMLElement {
  const art = document.createElement('article');
  const frag = mdToFragment(md, { slug: 'demo', kind: 'doc' });
  markBlocks(frag);
  art.append(frag);
  document.body.replaceChildren(art);
  return art;
}

/** 本文の文字（`textIndex`）の、n 番目（0 始まり）の quote を、マウスで選んだときのアンカー */
function pick(art: HTMLElement, quote: string, n: number): Anchor {
  const idx = textIndex(art);
  const s = occurrences(idx.text, quote)[n];
  if (s === undefined) throw new Error('その語句は、そこにない');
  const at = (off: number, end: boolean) => {
    const e = idx.nodes.find(
      (x) =>
        off >= x.start &&
        (end ? off <= x.start + (x.node.nodeValue ?? '').length : off < x.start + (x.node.nodeValue ?? '').length),
    );
    if (!e) throw new Error('位置が、文字のノードにない');
    return [e.node, off - e.start] as const;
  };
  const [sn, so] = at(s, false);
  const [en, eo] = at(s + quote.length, true);
  const r = document.createRange();
  r.setStart(sn, so);
  r.setEnd(en, eo);
  const sel = getSelection();
  sel?.removeAllRanges();
  sel?.addRange(r);
  const a = anchorFromSelection(art, sel ?? null);
  sel?.removeAllRanges();
  if (!a) throw new Error('アンカーを作れない');
  return a;
}

const on = (id: string, anchor: Anchor, over: Partial<Thread> = {}): Thread => thread({ id, anchor, ...over });

/** 強調（mark）が囲む文字の、本文の中の位置（最初の mark の始まり） */
function markStart(art: HTMLElement, id: string): number | null {
  const m = art.querySelector<HTMLElement>(`mark.hl[data-tid="${id}"]`);
  const node = m?.firstChild;
  if (!node) return null;
  return textIndex(art).nodes.find((x) => x.node === node)?.start ?? null;
}
/** 強調の囲む文字（全部の mark） */
const markText = (art: HTMLElement, id: string): string =>
  [...art.querySelectorAll(`mark.hl[data-tid="${id}"]`)].map((m) => m.textContent).join('');
/** 強調の、直前の文字（その位置が、どの節・段落か分かる） */
const before = (art: HTMLElement, id: string, n: number): string => {
  const s = markStart(art, id);
  if (s === null) throw new Error('強調がない');
  return textIndex(art).text.slice(Math.max(0, s - n), s);
};

const V1 = [
  '# 観察日記',
  '',
  '## 食事',
  '',
  '猫は一日に三回、ごはんを食べます。確認が必要です。',
  '',
  '## 睡眠',
  '',
  '猫は一日に十六時間ほど眠ります。確認が必要です。',
  '',
  '## 遊び',
  '',
  '猫は紐のおもちゃが好きです。確認が必要です。',
  '',
].join('\n');

test('同じ文が各節にある：2 番目の節に付けたコメントは、新しい版で、前後に同じ文が増えても、その節に付く', () => {
  const a = pick(render(V1), '確認が必要です。', 1);
  const first = pick(render(V1), '確認が必要です。', 0);
  const third = pick(render(V1), '確認が必要です。', 2);
  // 新しい版：先頭に、新しい節（同じ文を含む）・睡眠の節の中に、同じ文が 1 つ増え・末尾にも
  const edited = V1.replace('## 食事', '## 準備\n\n道具は、そろっています。確認が必要です。\n\n## 食事').replace(
    '眠ります。確認が必要です。',
    '眠ります。確認が必要です。念のため、確認が必要です。',
  );
  const v2 = `${edited}\n## 付録\n\n最後に、確認が必要です。\n`;
  const art = render(v2);
  const r = applyHighlights(art, [on('mid', a), on('top', first), on('last', third)], 1);
  for (const id of ['mid', 'top', 'last']) expect(r.locs.get(id)?.kind).toBe('text');
  expect(art.querySelectorAll('mark.hl[data-tid="mid"]')).toHaveLength(1); // 1 か所だけ
  expect(markText(art, 'mid')).toBe('確認が必要です。');
  expect(before(art, 'mid', 16)).toContain('眠ります。'); // 睡眠の節
  expect(before(art, 'top', 16)).toContain('食べます。'); // 食事の節（新しい節の同じ文ではない）
  expect(before(art, 'last', 16)).toContain('好きです。'); // 遊びの節
  expect(art.querySelectorAll('mark.hl')).toHaveLength(3); // 新しい同じ文には、印が付かない
});

test('表の中の、同じ語句（セルが続く）：真ん中のセルに付けたコメントは、行が足されても、同じセル', () => {
  const table = (rows: string[]) => ['| 項目 | 結果 | 備考 |', '| --- | --- | --- |', ...rows, ''].join('\n');
  const v1 = table(['| 甲 | はい | はい |', '| 乙 | いいえ | はい |']);
  const a = pick(render(v1), 'はい', 2); // 乙の行の備考（セルが、区切りなしで続く：「…いいえはい」）
  const v2 = table(['| 丙 | はい | はい |', '| 甲 | はい | はい |', '| 乙 | いいえ | はい |']);
  const art = render(v2);
  applyHighlights(art, [on('c', a)], 1);
  const cells = [...art.querySelectorAll('tbody tr')].map((tr) => tr.textContent?.replace(/\s+/g, ''));
  expect(cells).toEqual(['丙はいはい', '甲はいはい', '乙いいえはい']);
  expect(art.querySelectorAll('mark.hl[data-tid="c"]')).toHaveLength(1);
  expect(art.querySelector('mark.hl[data-tid="c"]')?.closest('tr')?.textContent?.replace(/\s+/g, '')).toBe(
    '乙いいえはい',
  );
  expect(art.querySelector('mark.hl[data-tid="c"]')?.closest('td')?.textContent).toBe('はい');
});

test('箇条書きの同じ項目：別の箇条書きに同じ項目が足されても、付けた項目のまま', () => {
  const v1 = ['## 朝', '', '- 水をあげる', '- 窓を開ける', '', '## 夜', '', '- 水をあげる', '- 窓を閉める', ''].join(
    '\n',
  );
  const a = pick(render(v1), '水をあげる', 1); // 夜の項目
  const v2 = ['## 昼', '', '- 水をあげる', '', v1].join('\n');
  const art = render(v2);
  applyHighlights(art, [on('t', a)], 1);
  const li = art.querySelector('mark.hl[data-tid="t"]')?.closest('li');
  expect(li?.nextElementSibling?.textContent).toBe('窓を閉める'); // 夜の箇条書き
  expect(art.querySelectorAll('mark.hl[data-tid="t"]')).toHaveLength(1);
});

test('入れ子の語句（「猫」と「黒猫」）：重なる 2 つのコメントが、どちらも付く（強調が重なっても、壊れない）', () => {
  const v1 = '黒猫が鳴きます。そのあと猫が来ます。黒猫は、また鳴きます。';
  const art1 = render(v1);
  const cat = pick(art1, '猫', 0); // 最初の「黒猫」の「猫」
  const black = pick(art1, '黒猫', 0);
  const same = pick(art1, '黒猫', 1);
  const art = render(`白猫も、いました。${v1}`);
  const plain = textIndex(art).text;
  const r = applyHighlights(art, [on('cat', cat), on('black', black), on('same', same)], 1);
  for (const id of ['cat', 'black', 'same']) expect(r.locs.get(id)?.kind).toBe('text');
  expect(markText(art, 'cat')).toBe('猫');
  expect(markText(art, 'black')).toBe('黒猫');
  expect(markText(art, 'same')).toBe('黒猫');
  // 「猫」は、最初の「黒猫」の中（白猫ではない）
  expect(before(art, 'cat', 3)).toBe('た。黒');
  expect(before(art, 'black', 5)).toBe('いました。');
  expect(textIndex(art).text).toBe(plain); // 強調で、本文の文字は、変わらない
});

test('段落をまたぐ語句：同じ並びが 2 つあっても、前に段落が足された版で、付けた並びのまま', () => {
  const v1 = [
    '手順は以上です。',
    '',
    '次は確認です。',
    '',
    '補足があります。',
    '',
    '手順は以上です。',
    '',
    '次は確認です。',
    '',
  ].join('\n');
  const art1 = render(v1);
  const a = pick(art1, '以上です。\n次は確認', 1);
  // 前に、導入が足される
  const art = render(`導入です。\n\n${v1}`);
  const r = applyHighlights(art, [on('x', a)], 1);
  expect(r.locs.get('x')?.kind).toBe('text');
  expect(markText(art, 'x').replace(/\s+/g, '')).toBe('以上です。次は確認');
  expect(art.querySelectorAll('mark.hl[data-tid="x"]').length).toBeGreaterThanOrEqual(2); // 2 つの段落にまたがる
  const startAt = markStart(art, 'x') ?? 0;
  expect(textIndex(art).text.slice(startAt - 9, startAt)).toBe('あります。\n手順は'); // 後ろの組
});

// 以前の不具合（F70 で直した）：`findQuote` は、前後の文脈の点が低くても、残っている所を返していた（文脈の点に、下限がなかった）。
// いまは、短い引用で文脈が合わなければ、付けない（近い文の探し直しで、要確認）。
test('付けた箇所の文がなくなり、同じ語句が別の所に残る版：別の所を塗らない（付けた箇所か、見つからない）', () => {
  const v1 = [
    '手順は以上です。',
    '',
    '次は確認です。',
    '',
    '補足があります。',
    '',
    '手順は以上です。',
    '',
    '次は確認です。',
    '',
  ].join('\n');
  const a = pick(render(v1), '以上です。\n次は確認', 1);
  const gone = render(
    v1.replace(/\n\n手順は以上です。\n\n次は確認です。\n$/, '\n\n手順は以上です。\n\n間の段落。\n\n次は確認です。\n'),
  );
  const r = applyHighlights(gone, [on('x', a)], 1);
  // 付けた箇所は、なくなった。前の組（本文の先頭近く）に付いてはいけない：「見つからない」になる
  expect(r.locs.get('x')).toEqual({ kind: 'none' });
});

test('同じ語句に付いた 2 つのコメント：それぞれ別の箇所。番号は、本文の順（付けた順ではない）', () => {
  const art1 = render(V1);
  const later = pick(art1, '猫は', 2); // 遊び
  const earlier = pick(art1, '猫は', 0); // 食事
  const art = render(V1.replace('## 食事', '## 前書き\n\n猫は、とても猫は好きです。\n\n## 食事'));
  const r = applyHighlights(art, [on('later', later), on('earlier', earlier)], 1);
  expect(before(art, 'earlier', 8)).toContain('食事');
  expect(before(art, 'later', 8)).toContain('遊び');
  expect(r.nums.get('earlier')).toBe(1);
  expect(r.nums.get('later')).toBe(2);
});
