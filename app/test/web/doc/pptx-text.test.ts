// @vitest-environment jsdom
// PowerPoint の書き出し（ハイブリッド）の、文字の組み立て（`doc/export/pptx.ts`）：背景の画像（全面）＋ 表示上の 1 行ごとのテキストボックス（`p:sp txBox="1"`）。
// 個数・EMU（1px＝6350）・文字の大きさ（`sz`＝fs×50）・揃え（`algn`）・太さ・斜体・下線・字間・色・書体（総称の置き換え）・エスケープ（XML に入れる前）・`rels` の整合・整形式。
import { describe, expect, test } from 'vitest';
import { SLIDE_H, SLIDE_W } from '../../../src/shared/slide-stage';
import type { SlideRun } from '../../../src/shared/slides';
import {
  buildPptx,
  GOOGLE_FONTS,
  type PptxSlide,
  pptxEntries,
  SLACK_EM,
  SLACK_MIN_EM,
  SLACK_MIN_RATIO,
  SLACK_RATIO,
  slackBox,
  slackBoxes,
  TEXT_FONTS,
  TEXT_TOP_EM,
} from '../../../src/web/doc/export/pptx';
import { solidPng } from '../../support/png';

const PNG = solidPng(SLIDE_W, SLIDE_H);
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
  runs: [],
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
    run({ t: 'serif', ff: 'serif', fs: 33.3, y: 700 }),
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

  test('位置・大きさ（EMU：1px＝6350）：上端は `TEXT_TOP_EM` だけずらす・高さは行の矩形のまま・左揃えの左端は動かず、幅は余裕ぶんだけ広い（余裕は書体の選びと関係なく、`ページのまま`にも）', () => {
    const b = boxes(d)[1] as Element;
    const off = first(b, 'off');
    const ext = first(b, 'ext');
    expect(Number(off.getAttribute('x'))).toBe(Math.round(100.4 * 6350));
    expect(Number(off.getAttribute('y'))).toBe(Math.round((200.6 + 40 * TEXT_TOP_EM) * 6350));
    expect(Number(ext.getAttribute('cx'))).toBe(Math.round((300.25 + 40 * SLACK_EM + 300.25 * SLACK_RATIO) * 6350));
    expect(Number(ext.getAttribute('cy'))).toBe(50 * 6350);
    const b0 = boxes(d)[0] as Element;
    expect(first(b0, 'off').getAttribute('x')).toBe(String(120 * 6350));
    expect(first(b0, 'ext').getAttribute('cx')).toBe(String((400 + 48 * SLACK_EM + 400 * SLACK_RATIO) * 6350));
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

describe('文字のないスライド・関係（rels）の整合', () => {
  test('`runs: []` は、文字なし（画像だけ：`p:pic` 1 つ・`p:sp` なし）', () => {
    const d = slideDoc([slide({ runs: [] })]);
    expect(all(d, 'pic')).toHaveLength(1);
    expect(boxes(d)).toHaveLength(0);
  });

  test('`rels`・`[Content_Types]` は、テキストボックスの数に関係しない（関係を増やさない）・スライド・画像・ノートの数が同じ', () => {
    const one = pptxEntries(META, [slide({ runs: [run(), run()], note: '解説' }), slide({ runs: [run()] })]);
    const none = pptxEntries(META, [slide({ runs: [], note: '解説' }), slide({ runs: [] })]);
    expect(one.map((e) => e.name)).toEqual(none.map((e) => e.name));
    for (const e of one) {
      if (!e.name.endsWith('.rels') && e.name !== '[Content_Types].xml') continue;
      expect(text(e), e.name).toBe(text(none.find((p) => p.name === e.name) as { data: Uint8Array }));
    }
  });
});

// 「PowerPoint の書体」＝`Google スライド向け`（F75）：書体は、ページの `ff` が何でも、Google スライドにある名前に置き換える。箱は、揃えの反対側に余裕を足す（文字の基準は動かさない）。`ページのまま`は、上の describe がそのまま守る
describe('Google スライド向け', () => {
  const google = (runs: SlideRun[]): Document => {
    const e = pptxEntries(META, [slide({ runs })], { font: 'google' }).find((x) => x.name === 'ppt/slides/slide1.xml');
    return parse(text(e as { data: Uint8Array }));
  };
  const faceOf = (b: Element): string[] =>
    ['latin', 'ea', 'cs'].map((k) => first(first(b, 'rPr'), k).getAttribute('typeface') ?? '');
  const xfrm = (b: Element): { x: number; w: number } => ({
    x: Number(first(b, 'off').getAttribute('x')) / 6350,
    w: Number(first(b, 'ext').getAttribute('cx')) / 6350,
  });

  test('書体：sans・ページ任意の書体（Hiragino Sans など）は Noto Sans JP・monospace は latin・cs が Roboto Mono で ea が Noto Sans JP・serif は Noto Serif JP', () => {
    const d = google([
      run({ ff: '' }),
      run({ ff: 'Hiragino Sans' }),
      run({ ff: 'Menlo' }),
      run({ ff: 'monospace' }),
      run({ ff: 'serif' }),
    ]);
    const faces = boxes(d).map(faceOf);
    expect(faces[0]).toEqual(['Noto Sans JP', 'Noto Sans JP', 'Noto Sans JP']);
    expect(faces[1]).toEqual(['Noto Sans JP', 'Noto Sans JP', 'Noto Sans JP']);
    expect(faces[2]).toEqual(['Noto Sans JP', 'Noto Sans JP', 'Noto Sans JP']);
    expect(faces[3]).toEqual(['Roboto Mono', 'Noto Sans JP', 'Roboto Mono']);
    expect(faces[4]).toEqual(['Noto Serif JP', 'Noto Serif JP', 'Noto Serif JP']);
    expect(faces[0]).toEqual([...GOOGLE_FONTS.sans]);
  });

  test('箱は、書体の選び（`ページのまま`・省略・`Google スライド向け`）と関係なく、同じ：左揃えは右へ・右揃えは左へ・中央は両側に等しく、同じ余裕（fs の倍数＋幅の割合）を足す。文字の基準（左端・右端・中心）は動かない。高さ・上端は同じ', () => {
    const base = { x: 600, w: 400, fs: 40, h: 50, y: 200 };
    const extra = base.fs * SLACK_EM + base.w * SLACK_RATIO;
    // 3 つの行は、縦に離す（隣の箱として数えない）
    const runs = (['l', 'c', 'r'] as const).map((al, i) => run({ ...base, al, y: 200 + i * 200 }));
    for (const opts of [{ font: 'page' as const }, undefined, { font: 'google' as const }]) {
      const e = pptxEntries(META, [slide({ runs })], opts).find((x) => x.name === 'ppt/slides/slide1.xml');
      const d = parse(text(e as { data: Uint8Array }));
      const [l, c, r] = boxes(d).map(xfrm) as { x: number; w: number }[];
      expect(l).toEqual({ x: 600, w: 400 + extra });
      expect(r?.x).toBeCloseTo(600 - extra, 3);
      expect((r?.x ?? 0) + (r?.w ?? 0)).toBeCloseTo(1000, 3);
      expect((c?.x ?? 0) + (c?.w ?? 0) / 2).toBeCloseTo(800, 3);
      expect(c?.w).toBeCloseTo(400 + extra, 3);
      boxes(d).forEach((b, i) => {
        expect(first(b, 'off').getAttribute('y')).toBe(String(Math.round((200 + i * 200 + 40 * TEXT_TOP_EM) * 6350)));
        expect(first(b, 'ext').getAttribute('cy')).toBe(String(50 * 6350));
      });
    }
  });

  test('同じ行の隣の箱へは食い込まない：左の「項目」と右の「A 現状」の間では、広げた箱が、隣の元の箱の手前で止まる', () => {
    const left = run({ t: '項目', x: 100, w: 96, fs: 48, y: 300, h: 48, al: 'l' });
    const right = run({ t: 'A', x: 260, w: 40, fs: 48, y: 300, h: 48, al: 'l' });
    const d = google([left, right]);
    const [l, r] = boxes(d).map(xfrm) as { x: number; w: number }[];
    expect((l?.x ?? 0) + (l?.w ?? 0)).toBeLessThanOrEqual(260); // 左の箱は、右の元の箱の手前まで（右は左へ広がらないので、すき間を全部使える）
    expect((l?.x ?? 0) + (l?.w ?? 0)).toBeCloseTo(260, 3);
    expect(r?.x).toBe(260);
  });
});

describe('slackBox（箱の余裕）：スライドの外へは広げない', () => {
  const extra = (r: { fs: number; w: number }): number => r.fs * SLACK_EM + r.w * SLACK_RATIO;

  test('左揃えは右の余白、右揃えは左の余白、中央は狭いほうの側に合わせて左右を等しく、収める（0〜1920）', () => {
    const r = { fs: 48, w: 400 };
    const e = extra(r);
    // 右端の近く：左揃えは、ある分（20px）だけ。左端は動かない
    expect(slackBox({ ...r, x: 1520 - 20, al: 'l' })).toEqual({ x: 1500, w: 420 });
    // 左端の近く：右揃えは、ある分（30px）だけ。右端は動かない
    expect(slackBox({ ...r, x: 30, al: 'r' })).toEqual({ x: 0, w: 430 });
    // 中央：左が 10px・右が 500px → 左右とも 10px（中心が動かない）
    const c = slackBox({ ...r, x: 10, al: 'c' });
    expect(c).toEqual({ x: 0, w: 420 });
    expect(c.x + c.w / 2).toBe(10 + 200);
    // 余白が十分なら、全部（中央は、片側に e/2）
    expect(slackBox({ ...r, x: 700, al: 'c' })).toEqual({ x: 700 - e / 2, w: 400 + e });
    // どの揃えでも、0〜1920 の中に収まる
    for (const al of ['l', 'c', 'r'] as const)
      for (const x of [0, 5, 700, 1500, 1519, 1520]) {
        const b = slackBox({ ...r, x, al });
        expect(b.x, `${al}@${x}`).toBeGreaterThanOrEqual(0);
        expect(b.x + b.w, `${al}@${x}`).toBeLessThanOrEqual(1920);
      }
  });

  test('すでに、スライドの外にある箱は、そのまま（縮めない・動かさない）。余白 0 の箱も、そのまま', () => {
    expect(slackBox({ x: -20, w: 100, fs: 30, al: 'r' })).toEqual({ x: -20, w: 100 });
    expect(slackBox({ x: 1900, w: 100, fs: 30, al: 'l' })).toEqual({ x: 1900, w: 100 });
    expect(slackBox({ x: 0, w: 1920, fs: 30, al: 'c' })).toEqual({ x: 0, w: 1920 });
  });
});

describe('slackBoxes（箱の余裕）：同じ行の隣の箱の手前で止まる', () => {
  type R = Parameters<typeof slackBoxes>[0][number];
  const r = (over: Partial<R>): R => ({ x: 400, w: 200, y: 300, h: 50, fs: 50, al: 'l', ...over });
  const edge = (b: { x: number; w: number }): number => b.x + b.w;

  test('左揃えは、右隣の左端まで：右隣が左揃え（左へ広がらない）なら、すき間を全部・右隣が中央・右揃え（左へ広がる）なら、すき間の真ん中まで', () => {
    const [a1] = slackBoxes([r({}), r({ x: 700, w: 100, al: 'l' })]);
    expect(edge(a1 as { x: number; w: number })).toBe(700);
    expect(a1?.x).toBe(400);
    for (const al of ['c', 'r'] as const) {
      const [a] = slackBoxes([r({}), r({ x: 700, w: 100, al })]);
      expect(edge(a as { x: number; w: number })).toBe(650); // 600 と 700 の真ん中
    }
  });

  test('右揃えは、左隣の右端まで（左隣が右揃えなら全部・そうでなければ真ん中）。右端は動かない', () => {
    const [, b1] = slackBoxes([r({ x: 200, w: 100, al: 'r' }), r({ x: 400, al: 'r' })]);
    expect(b1?.x).toBe(300);
    expect(edge(b1 as { x: number; w: number })).toBe(600);
    const [, b2] = slackBoxes([r({ x: 200, w: 100, al: 'l' }), r({ x: 400, al: 'r' })]);
    expect(b2?.x).toBe(350); // 300 と 400 の真ん中
    expect(edge(b2 as { x: number; w: number })).toBe(600);
  });

  test('向かい合って広がる 2 つの箱（左は左揃え・右は右揃え）は、広げたあとも重ならない', () => {
    const [a, b] = slackBoxes([r({ x: 200, w: 300, al: 'l' }), r({ x: 700, w: 300, al: 'r' })]) as {
      x: number;
      w: number;
    }[];
    expect(edge(a as { x: number; w: number })).toBeLessThanOrEqual((b as { x: number }).x);
    expect(a?.x).toBe(200);
    expect(edge(b as { x: number; w: number })).toBe(1000);
  });

  test('中央は、狭いほうの側に合わせて左右を等しく：中心は動かない', () => {
    const [, c] = slackBoxes([
      r({ x: 100, w: 100, al: 'l' }),
      r({ x: 300, w: 200, al: 'c' }),
      r({ x: 900, w: 100, al: 'l' }),
    ]);
    // 左隣の右端 200 まで：左に 100 しか広げられない（左隣は右へ広がるので真ん中の 250 まで：50）
    expect(c?.x).toBe(250);
    expect((c?.x ?? 0) + (c?.w ?? 0) / 2).toBe(400);
  });

  test('縦に離れた行（重なりが低いほうの高さの半分以下）は、隣と数えない。半分を超えて重なれば、同じ行', () => {
    const near = slackBoxes([r({}), r({ x: 650, y: 360, al: 'l' })]); // 縦の重なりなし
    expect(edge(near[0] as { x: number; w: number })).toBeGreaterThan(650);
    const touch = slackBoxes([r({}), r({ x: 650, y: 325, al: 'l' })]); // 重なり 25（高さ 50 の半分ちょうど）：同じ行ではない
    expect(edge(touch[0] as { x: number; w: number })).toBeGreaterThan(650);
    const same = slackBoxes([r({}), r({ x: 650, y: 320, al: 'l' })]); // 重なり 30
    expect(edge(same[0] as { x: number; w: number })).toBe(650);
  });

  test('接している・重なっている隣（すき間 0・同じ矩形・食い込んだ矩形）がいる箱も、最小の余裕（`SLACK_MIN_EM`・`SLACK_MIN_RATIO`）までは足す：それ以上は、食い込まない', () => {
    const min = 50 * SLACK_MIN_EM + 200 * SLACK_MIN_RATIO;
    expect(min).toBeGreaterThan(0);
    expect(min).toBeLessThan(50 * SLACK_EM + 200 * SLACK_RATIO);
    const [abut] = slackBoxes([r({}), r({ x: 600, w: 100 })]); // 600 で接している（すき間 0）
    expect(abut).toEqual({ x: 400, w: 200 + min });
    const [a, b] = slackBoxes([r({}), r({})]); // 同じ矩形
    expect(a).toEqual({ x: 400, w: 200 + min });
    expect(b).toEqual(a);
    const [over] = slackBoxes([r({}), r({ x: 550, w: 200 })]); // 食い込んでいる
    expect(over).toEqual({ x: 400, w: 200 + min });
    // 右揃え・中央も、同じ最小（中央は両側に半分ずつ：中心は動かない）
    const [, left] = slackBoxes([r({ x: 200, w: 200 }), r({ x: 400, al: 'r' })]);
    expect(left).toEqual({ x: 400 - min, w: 200 + min });
    const [, mid] = slackBoxes([r({ x: 200, w: 200 }), r({ x: 400, al: 'c' }), r({ x: 600, w: 200 })]);
    expect(mid).toEqual({ x: 400 - min / 2, w: 200 + min });
  });

  test('最小の余裕も、スライドの外へは出ない：右端に接した左揃えは、ある分（0）だけ', () => {
    expect(slackBoxes([r({ x: 1720, w: 200, al: 'l' }), r({ x: 1000, w: 100 })])[0]).toEqual({ x: 1720, w: 200 });
    expect(slackBoxes([r({ x: 1700, w: 200, al: 'l' }), r({ x: 1900, w: 20 })])[0]).toEqual({ x: 1700, w: 220 });
  });

  test('隣がいなければ、`slackBox` と同じ（スライドの外へは出ない）', () => {
    const only = r({ x: 1700, w: 200, al: 'l' });
    expect(slackBoxes([only])).toEqual([slackBox(only)]);
    expect(edge(slackBoxes([only])[0] as { x: number; w: number })).toBe(1920);
  });
});
