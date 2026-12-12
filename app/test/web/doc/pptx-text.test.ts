// @vitest-environment jsdom
// PowerPoint の「文字を編集できる」方式（ハイブリッド：試験的）の組み立て（`doc/export/pptx.ts`）：背景の画像（全面）＋ 表示上の 1 行ごとのテキストボックス（`p:sp txBox="1"`）。
// 個数・EMU（1px＝6350）・文字の大きさ（`sz`＝fs×50）・揃え（`algn`）・太さ・斜体・下線・字間・色・書体（総称の置き換え）・エスケープ（XML に入れる前）・`rels` の整合・整形式・画像のみの方式が変わらないこと。
import { describe, expect, test } from 'vitest';
import type { SlideRun } from '../../../src/shared/slides';
import {
  buildPptx,
  IMAGE_H,
  IMAGE_W,
  type PptxSlide,
  pptxEntries,
  TEXT_FONTS,
  TEXT_TOP_EM,
} from '../../../src/web/doc/export/pptx';
import { solidPng } from '../../support/png';

const PNG = solidPng(IMAGE_W, IMAGE_H);
const META = { title: '資料の題', now: new Date('2026-12-12T01:02:03.456Z') };
const run = (over: Partial<SlideRun> = {}): SlideRun => ({
  t: 'こんにちは',
  x: 120,
  y: 72,
  w: 400,
  h: 60,
  fs: 48,
  fw: 400,
  it: false,
  c: '#1a2b3c',
  ff: 'Hiragino Sans',
  al: 'l',
  ul: false,
  ls: 0,
  ...over,
});
const slide = (over: Partial<PptxSlide> = {}): PptxSlide => ({
  title: '題',
  note: '',
  body: '本文',
  png: PNG,
  ...over,
});
const text = (e: { data: Uint8Array }): string => new TextDecoder().decode(e.data);
const parse = (xml: string): Document => new DOMParser().parseFromString(xml, 'application/xml');
const all = (doc: Document | Element, local: string): Element[] => Array.from(doc.getElementsByTagNameNS('*', local));
const slideDoc = (slides: PptxSlide[], n = 1): Document => {
  const e = pptxEntries(META, slides).find((x) => x.name === `ppt/slides/slide${n}.xml`);
  if (!e) throw new Error('slide xml がない');
  const d = parse(text(e));
  expect(d.getElementsByTagName('parsererror')).toHaveLength(0);
  return d;
};
const boxes = (d: Document): Element[] => all(d, 'sp');
const first = (e: Document | Element, local: string): Element => {
  const x = all(e, local)[0];
  if (!x) throw new Error(`${local} がない`);
  return x;
};

describe('テキストボックスの組み立て', () => {
  const runs = [
    run(),
    run({
      t: '太字の斜体',
      x: 100.4,
      y: 200.6,
      w: 300.25,
      h: 50,
      fs: 40,
      fw: 700,
      it: true,
      ul: true,
      c: '#ff0000',
      ls: 1.5,
    }),
    run({ t: '中央', x: 800, y: 300, w: 320, h: 90, fs: 72, al: 'c', ff: '' }),
    run({ t: '右', x: 1500, y: 900, w: 300, h: 60, al: 'r', ff: 'monospace' }),
    run({ t: 'serif', ff: 'serif', fs: 33.3 }),
  ];
  const d = slideDoc([slide({ runs })]);

  test('背景の画像が先頭（1 つ・id 2）・そのあとに、行ごとの `p:sp`（`txBox="1"`）。図形の id は重ならない', () => {
    const tree = first(d, 'spTree');
    const kids = Array.from(tree.children).map((c) => c.localName);
    expect(kids).toEqual(['nvGrpSpPr', 'grpSpPr', 'pic', 'sp', 'sp', 'sp', 'sp', 'sp']);
    expect(boxes(d)).toHaveLength(runs.length);
    for (const b of boxes(d)) expect(first(b, 'cNvSpPr').getAttribute('txBox')).toBe('1');
    const ids = all(d, 'cNvPr').map((e) => e.getAttribute('id'));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(first(first(d, 'pic'), 'cNvPr').getAttribute('descr')).toContain('題');
  });

  test('位置・大きさ（EMU：1px＝6350）：上端は `TEXT_TOP_EM` だけずらす・幅・高さは、行の矩形のまま', () => {
    const b = boxes(d)[1] as Element;
    const off = first(b, 'off');
    const ext = first(b, 'ext');
    expect(Number(off.getAttribute('x'))).toBe(Math.round(100.4 * 6350));
    expect(Number(off.getAttribute('y'))).toBe(Math.round((200.6 + 40 * TEXT_TOP_EM) * 6350));
    expect(Number(ext.getAttribute('cx'))).toBe(Math.round(300.25 * 6350));
    expect(Number(ext.getAttribute('cy'))).toBe(50 * 6350);
    const b0 = boxes(d)[0] as Element;
    expect(first(b0, 'off').getAttribute('x')).toBe(String(120 * 6350));
    expect(first(b0, 'ext').getAttribute('cx')).toBe(String(400 * 6350));
  });

  test('本文の箱：折り返さない（wrap="none"）・余白 0・上寄せ・自動調整なし（`spAutoFit` を付けない）・塗りなし', () => {
    for (const b of boxes(d)) {
      const bp = first(b, 'bodyPr');
      expect(bp.getAttribute('wrap')).toBe('none');
      for (const k of ['lIns', 'tIns', 'rIns', 'bIns']) expect(bp.getAttribute(k)).toBe('0');
      expect(bp.getAttribute('anchor')).toBe('t');
      expect(all(bp, 'spAutoFit')).toHaveLength(0);
      expect(all(b, 'noFill').length).toBeGreaterThan(0);
    }
  });

  test('文字：`sz`＝fs×50（1/100 pt）・太さ・斜体・下線・字間（spc＝ls×50）・色・揃え（algn）', () => {
    const r = (i: number): Element => first(boxes(d)[i] as Element, 'rPr');
    expect(r(0).getAttribute('sz')).toBe('2400');
    expect(r(0).getAttribute('b')).toBeNull();
    expect(r(0).getAttribute('i')).toBeNull();
    expect(r(0).getAttribute('u')).toBeNull();
    expect(r(0).getAttribute('spc')).toBeNull();
    expect(r(0).getAttribute('lang')).toBe('ja-JP');
    expect(r(1).getAttribute('sz')).toBe('2000');
    expect(r(1).getAttribute('b')).toBe('1');
    expect(r(1).getAttribute('i')).toBe('1');
    expect(r(1).getAttribute('u')).toBe('sng');
    expect(r(1).getAttribute('spc')).toBe('75');
    expect(first(first(r(1), 'solidFill'), 'srgbClr').getAttribute('val')).toBe('FF0000');
    expect(first(first(r(0), 'solidFill'), 'srgbClr').getAttribute('val')).toBe('1A2B3C');
    expect(r(4).getAttribute('sz')).toBe('1665');
    const algn = (i: number): string | null => first(boxes(d)[i] as Element, 'pPr').getAttribute('algn');
    expect([0, 1, 2, 3].map(algn)).toEqual(['l', 'l', 'ctr', 'r']);
  });

  test('書体：ff があれば、latin・ea・cs とも、それ。なければ（sans）・monospace・serif は、決めた置き換え', () => {
    const face = (i: number): string[] => {
      const rp = first(boxes(d)[i] as Element, 'rPr');
      return ['latin', 'ea', 'cs'].map((k) => first(rp, k).getAttribute('typeface') ?? '');
    };
    expect(face(0)).toEqual(['Hiragino Sans', 'Hiragino Sans', 'Hiragino Sans']);
    expect(face(2)).toEqual([...TEXT_FONTS.sans]);
    expect(face(3)).toEqual([...TEXT_FONTS.monospace]);
    expect(face(4)).toEqual([...TEXT_FONTS.serif]);
  });

  test('段落は 1 つ・実行は 1 つ・段落の前後の間隔は 0・文字はそのまま入る', () => {
    for (const [i, b] of boxes(d).entries()) {
      expect(all(b, 'p')).toHaveLength(1);
      expect(all(b, 'r')).toHaveLength(1);
      expect(first(b, 'spcBef').children[0]?.getAttribute('val')).toBe('0');
      expect(first(b, 't').textContent).toBe((runs[i] as SlideRun).t);
    }
  });
});

describe('エスケープ・注入・整形式', () => {
  test('`& < > " \'` と制御文字・対のないサロゲートは、XML に入れる前に、安全にする。書体・色も属性に入るので、実体参照にする', () => {
    const evil = run({ t: `a&b<c>d"e'f\u0000\u0001g\ud800h`, ff: `Arial"/><a:evil x="1`, c: '#aabbcc' });
    const d = slideDoc([slide({ runs: [evil] })]);
    expect(first(boxes(d)[0] as Element, 't').textContent).toBe(`a&b<c>d"e'fgh`);
    expect(all(d, 'evil')).toHaveLength(0);
    const lat = first(boxes(d)[0] as Element, 'latin').getAttribute('typeface');
    expect(lat).toBe(`Arial"/><a:evil x="1`);
  });

  test('行は 800 行でも、整形式・id は重ならない（ZIP 全体も組める）', () => {
    const runs = Array.from({ length: 800 }, (_, i) => run({ t: `行 ${i}`, y: i }));
    const d = slideDoc([slide({ runs })]);
    expect(boxes(d)).toHaveLength(800);
    const ids = all(d, 'cNvPr').map((e) => e.getAttribute('id'));
    expect(new Set(ids).size).toBe(ids.length);
    expect(buildPptx(META, [slide({ runs })]).length).toBeGreaterThan(1000);
  });
});

describe('画像のみの方式は、変わらない・関係（rels）の整合', () => {
  test('`runs` がなければ、いままでと同じスライド（`p:sp` なし・画像 1 つ）。`runs: []` は、文字なし（画像だけ）', () => {
    for (const s of [slide(), slide({ runs: [] })]) {
      const d = slideDoc([s]);
      expect(all(d, 'pic')).toHaveLength(1);
      expect(boxes(d)).toHaveLength(0);
    }
    const a = pptxEntries(META, [slide()]);
    const b = pptxEntries(META, [slide({ runs: undefined })]);
    expect(a.map((e) => [e.name, text(e).length])).toEqual(b.map((e) => [e.name, text(e).length]));
  });

  test('`rels` は、画像のみの方式と同じ（テキストボックスは、関係を増やさない）・スライド・画像・ノートの数が同じ', () => {
    const slides = [slide({ runs: [run(), run()], note: '解説' }), slide({ runs: [run()] })];
    const withText = pptxEntries(META, slides);
    const plain = pptxEntries(
      META,
      slides.map((s) => ({ ...s, runs: undefined })),
    );
    expect(withText.map((e) => e.name)).toEqual(plain.map((e) => e.name));
    for (const e of withText) {
      if (!e.name.endsWith('.rels') && e.name !== '[Content_Types].xml') continue;
      expect(text(e), e.name).toBe(text(plain.find((p) => p.name === e.name) as { data: Uint8Array }));
    }
  });
});
