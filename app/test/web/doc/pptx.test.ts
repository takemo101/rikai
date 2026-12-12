// @vitest-environment jsdom
// PowerPoint（.pptx）の組み立て（`doc/export/pptx.ts`：純粋関数）：部品の一覧・`[Content_Types]` が全部品を定義している・全ての関係（`rels`）の `Target` が存在して `Id` が重ならない・
// スライド数＝`sldIdLst`＝画像数＝ノートの数・XML が整形式（jsdom の `DOMParser`）・エスケープ・代替テキストの上限・EMU の値・zip が壊れていない（実際の `unzip -t`・Python の zipfile）。
// 実際に PowerPoint で開けることの確認ではない（外部の構造の検証は python-pptx：`docs/verification.md`）。
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { SLIDE_H, SLIDE_W } from '../../../src/shared/slide-stage';
import { SLIDES_MAX } from '../../../src/shared/slides';
import {
  ALT_MAX,
  altText,
  buildPptx,
  clip,
  NAME_MAX,
  type PptxSlide,
  pngSize,
  pptxEntries,
  SLIDE_CX,
  SLIDE_CY,
  xmlAttr,
  xmlText,
} from '../../../src/web/doc/export/pptx';
import { solidPng } from '../../support/png';

const PNG = solidPng(SLIDE_W, SLIDE_H);
const NOW = new Date('2026-12-12T01:02:03.456Z');
const META = { title: '資料の題', now: NOW };
const slide = (over: Partial<PptxSlide> = {}): PptxSlide => ({
  title: '題',
  note: '',
  body: '本文',
  png: PNG,
  runs: [],
  ...over,
});
const SLIDES: PptxSlide[] = [
  slide({ title: '表紙', note: '解説 1 行目\n2 行目\n\n4 行目', body: '表紙 はじめに' }),
  slide({ title: '二枚目', note: '' }),
  slide({ title: '三枚目', note: '三枚目の解説' }),
];

const text = (e: { data: Uint8Array }): string => new TextDecoder().decode(e.data);
const parse = (xml: string): Document => new DOMParser().parseFromString(xml, 'application/xml');
const files = (entries: ReturnType<typeof pptxEntries>): Map<string, { name: string; data: Uint8Array }> =>
  new Map(entries.map((e) => [e.name, e]));
/** 名前空間つきで、要素を取る */
const all = (doc: Document | Element, local: string): Element[] => Array.from(doc.getElementsByTagNameNS('*', local));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-pptx-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('部品の一覧と関係', () => {
  const entries = pptxEntries(META, SLIDES);
  const byName = files(entries);

  test('部品の一覧：標準の構成（`[Content_Types].xml` が先頭）。ノートは、解説のあるスライド（1・3）だけ。画像は、スライドごとに 1 つ', () => {
    expect(entries.map((e) => e.name)).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'docProps/core.xml',
      'docProps/app.xml',
      'ppt/presentation.xml',
      'ppt/_rels/presentation.xml.rels',
      'ppt/presProps.xml',
      'ppt/viewProps.xml',
      'ppt/tableStyles.xml',
      'ppt/theme/theme1.xml',
      'ppt/slideMasters/slideMaster1.xml',
      'ppt/slideMasters/_rels/slideMaster1.xml.rels',
      'ppt/slideLayouts/slideLayout1.xml',
      'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
      'ppt/theme/theme2.xml',
      'ppt/notesMasters/notesMaster1.xml',
      'ppt/notesMasters/_rels/notesMaster1.xml.rels',
      'ppt/slides/slide1.xml',
      'ppt/slides/_rels/slide1.xml.rels',
      'ppt/notesSlides/notesSlide1.xml',
      'ppt/notesSlides/_rels/notesSlide1.xml.rels',
      'ppt/slides/slide2.xml',
      'ppt/slides/_rels/slide2.xml.rels',
      'ppt/slides/slide3.xml',
      'ppt/slides/_rels/slide3.xml.rels',
      'ppt/notesSlides/notesSlide3.xml',
      'ppt/notesSlides/_rels/notesSlide3.xml.rels',
      'ppt/media/image1.png',
      'ppt/media/image2.png',
      'ppt/media/image3.png',
    ]);
    expect(new Set(entries.map((e) => e.name)).size).toBe(entries.length);
  });

  test('すべての XML の部品が、整形式（`parsererror` がない）・名前空間が正しい', () => {
    for (const e of entries) {
      if (!/\.(xml|rels)$/.test(e.name)) continue;
      const doc = parse(text(e));
      expect(doc.getElementsByTagName('parsererror').length, e.name).toBe(0);
      expect(text(e).startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'), e.name).toBe(true);
    }
    const slide1 = parse(text(byName.get('ppt/slides/slide1.xml') as { data: Uint8Array }));
    expect(slide1.documentElement.namespaceURI).toBe('http://schemas.openxmlformats.org/presentationml/2006/main');
    expect(slide1.documentElement.localName).toBe('sld');
  });

  test('`[Content_Types].xml`：すべての部品が定義されている（`.xml` は、必ず Override：既定の `application/xml` に頼らない）・Override の先は、すべて存在する', () => {
    const ct = parse(text(byName.get('[Content_Types].xml') as { data: Uint8Array }));
    const defaults = new Map(
      all(ct, 'Default').map((d) => [d.getAttribute('Extension'), d.getAttribute('ContentType')]),
    );
    const overrides = new Map(
      all(ct, 'Override').map((o) => [o.getAttribute('PartName'), o.getAttribute('ContentType')]),
    );
    expect(defaults.get('png')).toBe('image/png');
    expect(defaults.get('rels')).toBe('application/vnd.openxmlformats-package.relationships+xml');
    for (const e of entries) {
      if (e.name === '[Content_Types].xml') continue;
      const ext = e.name.split('.').pop() as string;
      if (ext === 'xml') expect(overrides.has(`/${e.name}`), `Override がない：${e.name}`).toBe(true);
      else expect(defaults.has(ext), `Default がない：${e.name}`).toBe(true);
    }
    for (const part of overrides.keys())
      expect(byName.has((part as string).slice(1)), `Override の先がない：${part}`).toBe(true);
    expect(overrides.get('/ppt/presentation.xml')).toBe(
      'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml',
    );
    expect(overrides.get('/ppt/slides/slide2.xml')).toBe(
      'application/vnd.openxmlformats-officedocument.presentationml.slide+xml',
    );
    expect(overrides.get('/ppt/notesSlides/notesSlide3.xml')).toBe(
      'application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml',
    );
    expect(overrides.has('/ppt/notesSlides/notesSlide2.xml')).toBe(false); // 解説のないスライドに、ノートはない
  });

  test('すべての `rels`：`Target` が存在する・`Id` が重ならない・`Type` がある。部品どうしの参照（関係の `r:id`）が、その `rels` にある', () => {
    for (const e of entries) {
      if (!e.name.endsWith('.rels')) continue;
      const doc = parse(text(e));
      const ids = all(doc, 'Relationship').map((r) => r.getAttribute('Id'));
      expect(new Set(ids).size, `${e.name} の Id が重なる`).toBe(ids.length);
      // `x/_rels/y.xml.rels` の基準は `x/`・`_rels/.rels` の基準は、ルート
      const base = e.name === '_rels/.rels' ? '' : e.name.replace(/_rels\/[^/]+$/, '');
      for (const r of all(doc, 'Relationship')) {
        expect(r.getAttribute('Type'), e.name).toMatch(/^http:\/\/schemas\.openxmlformats\.org\//);
        const target = path.posix.normalize(path.posix.join(base, r.getAttribute('Target') as string));
        expect(byName.has(target), `${e.name}：${r.getAttribute('Target')} → ${target}`).toBe(true);
      }
    }
    // presentation.xml の `r:id`（マスター・ノートのマスター・スライド）が、`rels` で、正しい型を指す
    const pres = parse(text(byName.get('ppt/presentation.xml') as { data: Uint8Array }));
    const prels = parse(text(byName.get('ppt/_rels/presentation.xml.rels') as { data: Uint8Array }));
    const typeOf = new Map(all(prels, 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Type')]));
    const targetOf = new Map(all(prels, 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]));
    const rid = (el: Element): string =>
      el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') as string;
    const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    for (const el of all(pres, 'sldMasterId')) expect(typeOf.get(rid(el))).toBe(`${R}/slideMaster`);
    for (const el of all(pres, 'notesMasterId')) expect(typeOf.get(rid(el))).toBe(`${R}/notesMaster`);
    expect(all(pres, 'sldId').map((el) => targetOf.get(rid(el)))).toEqual([
      'slides/slide1.xml',
      'slides/slide2.xml',
      'slides/slide3.xml',
    ]);
    for (const el of all(pres, 'sldId')) expect(typeOf.get(rid(el))).toBe(`${R}/slide`);
  });

  test('枚数：`sldIdLst`＝スライドの部品＝画像＝3・ノートは 2・`sldId` の `id` は 256 以上で重ならない・`app.xml` の枚数', () => {
    const pres = parse(text(byName.get('ppt/presentation.xml') as { data: Uint8Array }));
    const ids = all(pres, 'sldId').map((e) => Number(e.getAttribute('id')));
    expect(ids).toEqual([256, 257, 258]);
    expect(entries.filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.name))).toHaveLength(3);
    expect(entries.filter((e) => /^ppt\/media\/image\d+\.png$/.test(e.name))).toHaveLength(3);
    expect(entries.filter((e) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(e.name))).toHaveLength(2);
    const app = text(byName.get('docProps/app.xml') as { data: Uint8Array });
    expect(app).toContain('<Slides>3</Slides>');
    expect(app).toContain('<Notes>2</Notes>');
    // マスターとレイアウトの `id` は、スライドの `id` と別の範囲（2^31 以上）で、重ならない
    expect(text(byName.get('ppt/presentation.xml') as { data: Uint8Array })).toContain(
      '<p:sldMasterId id="2147483648"',
    );
    expect(text(byName.get('ppt/slideMasters/slideMaster1.xml') as { data: Uint8Array })).toContain(
      '<p:sldLayoutId id="2147483649"',
    );
  });

  test('EMU：`sldSz` は 12192000×6858000（16:9）・各スライドの画像は、(0,0)〜(12192000,6858000) の全面・1920×1080 の画像（6350 EMU/px）と一致する', () => {
    expect(SLIDE_CX).toBe(12192000);
    expect(SLIDE_CY).toBe(6858000);
    expect(SLIDE_CX / SLIDE_W).toBe(6350);
    expect(SLIDE_CY / SLIDE_H).toBe(6350);
    const pres = parse(text(byName.get('ppt/presentation.xml') as { data: Uint8Array }));
    const sz = all(pres, 'sldSz')[0] as Element;
    expect([sz.getAttribute('cx'), sz.getAttribute('cy')]).toEqual(['12192000', '6858000']);
    expect(sz.hasAttribute('type')).toBe(false); // 4:3 の `screen4x3` などの印を、付けない
    for (let n = 1; n <= 3; n++) {
      const s = parse(text(byName.get(`ppt/slides/slide${n}.xml`) as { data: Uint8Array }));
      expect(all(s, 'pic')).toHaveLength(1); // 図形は、画像 1 つだけ
      expect(all(s, 'sp')).toHaveLength(0);
      const off = all(s, 'off')[1] as Element; // 0 番は、グループの
      const ext = all(s, 'ext')[1] as Element;
      expect([off.getAttribute('x'), off.getAttribute('y'), ext.getAttribute('cx'), ext.getAttribute('cy')]).toEqual([
        '0',
        '0',
        '12192000',
        '6858000',
      ]);
      const rels = parse(text(byName.get(`ppt/slides/_rels/slide${n}.xml.rels`) as { data: Uint8Array }));
      const embed = (all(s, 'blip')[0] as Element).getAttributeNS(
        'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
        'embed',
      );
      const target = all(rels, 'Relationship')
        .find((r) => r.getAttribute('Id') === embed)
        ?.getAttribute('Target');
      expect(target).toBe(`../media/image${n}.png`);
    }
  });

  test('スライドの名前（`n. 題`）と代替テキスト（題＋本文）・ノートの文：段落（空行も）に分かれる・ノートの `rels` は、マスターと、そのスライドを指す', () => {
    const s1 = parse(text(byName.get('ppt/slides/slide1.xml') as { data: Uint8Array }));
    expect((all(s1, 'cSld')[0] as Element).getAttribute('name')).toBe('1. 表紙');
    expect((all(s1, 'cNvPr')[1] as Element).getAttribute('descr')).toBe('表紙：はじめに'); // 本文が題で始まるとき、題を重ねない
    const s2 = parse(text(byName.get('ppt/slides/slide2.xml') as { data: Uint8Array }));
    expect((all(s2, 'cNvPr')[1] as Element).getAttribute('descr')).toBe('二枚目：本文');
    const n1 = parse(text(byName.get('ppt/notesSlides/notesSlide1.xml') as { data: Uint8Array }));
    const paras = all(n1, 'p').map((p) =>
      all(p, 't')
        .map((t) => t.textContent)
        .join(''),
    );
    expect(paras).toEqual(['解説 1 行目', '2 行目', '', '4 行目']);
    expect(all(n1, 'ph').map((p) => p.getAttribute('type'))).toEqual(['sldImg', 'body']);
    const nr = parse(text(byName.get('ppt/notesSlides/_rels/notesSlide3.xml.rels') as { data: Uint8Array }));
    expect(all(nr, 'Relationship').map((r) => r.getAttribute('Target'))).toEqual([
      '../notesMasters/notesMaster1.xml',
      '../slides/slide3.xml',
    ]);
    const sr = parse(text(byName.get('ppt/slides/_rels/slide3.xml.rels') as { data: Uint8Array }));
    expect(all(sr, 'Relationship').map((r) => r.getAttribute('Target'))).toEqual([
      '../slideLayouts/slideLayout1.xml',
      '../media/image3.png',
      '../notesSlides/notesSlide3.xml',
    ]);
  });

  test('メタデータ：題（`dc:title`）・作成者なし・作成日時は保存時刻（UTC・秒まで）。画像のバイト列は、そのまま', () => {
    const core = text(byName.get('docProps/core.xml') as { data: Uint8Array });
    expect(core).toContain('<dc:title>資料の題</dc:title>');
    expect(core).toContain('<dcterms:created xsi:type="dcterms:W3CDTF">2026-12-12T01:02:03Z</dcterms:created>');
    expect(core).not.toMatch(/creator|lastModifiedBy/);
    expect(
      Buffer.from((byName.get('ppt/media/image2.png') as { data: Uint8Array }).data).equals(Buffer.from(PNG)),
    ).toBe(true);
  });
});

describe('ノートのないデッキ・上限・不正な入力', () => {
  test('解説が 1 つもない：ノートのマスター・テーマ 2・ノートのスライド・`notesMasterIdLst` を、作らない', () => {
    const entries = pptxEntries(META, [slide(), slide({ note: '   \n ' })]); // 空白だけの解説は、解説なし
    const names = entries.map((e) => e.name);
    expect(names.filter((n) => /notes|theme2/.test(n))).toEqual([]);
    const pres = text(entries.find((e) => e.name === 'ppt/presentation.xml') as { data: Uint8Array });
    expect(pres).not.toContain('notesMasterIdLst');
    expect(
      text(entries.find((e) => e.name === 'ppt/_rels/presentation.xml.rels') as { data: Uint8Array }),
    ).not.toContain('notesMaster');
    expect(text(entries[0] as { data: Uint8Array })).not.toContain('notes');
  });

  test('スライドが 0 枚・上限（200 枚）超え：投げる。200 枚ちょうどは、作れる', () => {
    expect(() => pptxEntries(META, [])).toThrow(RangeError);
    expect(SLIDES_MAX).toBe(200);
    expect(() =>
      pptxEntries(
        META,
        Array.from({ length: 201 }, () => slide()),
      ),
    ).toThrow(RangeError);
    const ok = pptxEntries(
      META,
      Array.from({ length: 200 }, () => slide()),
    );
    expect(ok.filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.name))).toHaveLength(200);
  });

  test('画像が、1920×1080 の PNG でない（寸法が違う・PNG でない・空・短い・JPEG）：投げる（部分的なファイルを作らない）', () => {
    for (const png of [
      solidPng(480, 270),
      solidPng(1920, 1081),
      new Uint8Array(0),
      new Uint8Array(30),
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...new Array(40).fill(0)]),
    ])
      expect(() => pptxEntries(META, [slide(), slide({ png })])).toThrow(/スライド 2 の画像/);
    expect(pngSize(PNG)).toEqual({ w: 1920, h: 1080 });
  });
});

describe('エスケープ・代替テキストの上限', () => {
  const NASTY = `A&B <script>alert("x")</script> 'q' \u0000\u0001\u0008\u000B\u000C\u000E\u001F\uFFFE\uFFFF 孤立\uD83D 孤立\uDE00 😀`;

  test('`xmlText`：`& < > " \'` を実体参照に。制御文字・U+FFFE/FFFF・対になっていないサロゲートを除く（絵文字の対は残す・タブ・改行は残す）', () => {
    expect(xmlText(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&apos;');
    const out = xmlText(NASTY);
    expect(out).toBe('A&amp;B &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &apos;q&apos;  孤立 孤立 😀');
    expect(xmlText('a\tb\nc')).toBe('a\tb\nc');
    expect(xmlAttr('  a \n\t b  ')).toBe('a b');
  });

  test('題・解説・代替テキスト・資料の題に、危険な文字：XML が整形式のまま・文字は、元のまま（制御文字だけ除く）・要素・属性が増えない', () => {
    const entries = pptxEntries({ title: NASTY, now: NOW }, [slide({ title: NASTY, note: NASTY, body: NASTY })]);
    for (const e of entries) {
      if (!/\.(xml|rels)$/.test(e.name)) continue;
      expect(parse(text(e)).getElementsByTagName('parsererror').length, e.name).toBe(0);
    }
    const s = parse(text(entries.find((e) => e.name === 'ppt/slides/slide1.xml') as { data: Uint8Array }));
    expect(all(s, 'script')).toHaveLength(0);
    expect((all(s, 'cNvPr')[1] as Element).getAttribute('descr')).toContain('A&B <script>alert("x")</script> \'q\'');
    expect(all(s, 'pic')).toHaveLength(1);
    const n = parse(text(entries.find((e) => e.name === 'ppt/notesSlides/notesSlide1.xml') as { data: Uint8Array }));
    expect(all(n, 't').map((t) => t.textContent)).toEqual([expect.stringContaining('A&B <script>')]);
    const core = parse(text(entries.find((e) => e.name === 'docProps/core.xml') as { data: Uint8Array }));
    expect(all(core, 'title')[0]?.textContent).toContain('A&B <script>');
  });

  test('代替テキスト：300 字（`ALT_MAX`）まで。切るときは `…`・サロゲートの対を割らない。題だけ・本文だけ・どちらもなし', () => {
    expect(ALT_MAX).toBe(300);
    const long = altText(1, '題', 'あ'.repeat(1000));
    expect(long.length).toBe(ALT_MAX);
    expect(long.endsWith('…')).toBe(true);
    expect(long.startsWith('題：あああ')).toBe(true);
    // 切れ目が絵文字の途中：対を割らない
    const emoji = altText(1, '', `${'a'.repeat(298)}😀😀`);
    expect([...emoji].every((c) => (c !== '\uFFFD' && !/[\uD800-\uDFFF]/.test(c)) || c.length === 2)).toBe(true);
    expect(emoji).toBe(`${'a'.repeat(298)}…`);
    expect(altText(1, '題', '')).toBe('題');
    expect(altText(2, '', '本文だけ')).toBe('本文だけ');
    expect(altText(3, '', '  ')).toBe('スライド 3');
    expect(altText(4, '題', '題 続き')).toBe('題：続き');
    expect(altText(5, 'まとめ：', '小さく始める')).toBe('まとめ： 小さく始める'); // 題が「：」で終わるとき、「：：」にしない
    expect(altText(6, '何を？', '答え')).toBe('何を？ 答え');
    expect(altText(1, '題', 'a'.repeat(ALT_MAX)).length).toBe(ALT_MAX);
    expect(clip('abc', 2)).toBe('ab');
    expect(clip('a😀', 2)).toBe('a'); // 高位サロゲートで終わる切れ目は、落とす
  });

  test('スライドの名前：題を 120 字に切る。題が空なら「スライド n」', () => {
    const e = pptxEntries(META, [slide({ title: 'あ'.repeat(500) }), slide({ title: '  ' })]);
    const name = (n: number): string | null =>
      (
        all(
          parse(text(e.find((x) => x.name === `ppt/slides/slide${n}.xml`) as { data: Uint8Array })),
          'cSld',
        )[0] as Element
      ).getAttribute('name');
    expect(name(1)).toBe(`1. ${'あ'.repeat(NAME_MAX)}`);
    expect(name(2)).toBe('2. スライド 2');
  });
});

describe('zip として', () => {
  test('実際の `unzip -t`：壊れていない。展開した画像は、元とバイト単位で一致・`[Content_Types].xml` が先頭', () => {
    const bytes = buildPptx(META, SLIDES);
    const file = path.join(tmp, 'a.pptx');
    fs.writeFileSync(file, bytes);
    const t = spawnSync('/usr/bin/unzip', ['-t', file], { encoding: 'utf8' });
    expect(t.status, t.stdout + t.stderr).toBe(0);
    expect(t.stdout).toContain('No errors detected');
    const list = execFileSync('/usr/bin/unzip', ['-Z1', file], { encoding: 'utf8' }).trim().split('\n');
    expect(list[0]).toBe('[Content_Types].xml');
    const out = path.join(tmp, 'out');
    spawnSync('/usr/bin/unzip', ['-o', '-q', file, '-d', out]);
    expect(fs.readFileSync(path.join(out, 'ppt/media/image3.png')).equals(Buffer.from(PNG))).toBe(true);
  });

  test('Python の zipfile：testzip が None・UTF-8 の名前', () => {
    const file = path.join(tmp, 'b.pptx');
    fs.writeFileSync(file, buildPptx(META, SLIDES));
    const j = JSON.parse(
      execFileSync(
        'python3',
        [
          '-c',
          'import zipfile,sys,json\nz=zipfile.ZipFile(sys.argv[1])\nprint(json.dumps({"bad":z.testzip(),"n":len(z.namelist())}))',
          file,
        ],
        { encoding: 'utf8' },
      ),
    ) as { bad: string | null; n: number };
    expect(j.bad).toBeNull();
    expect(j.n).toBe(pptxEntries(META, SLIDES).length);
  });
});
