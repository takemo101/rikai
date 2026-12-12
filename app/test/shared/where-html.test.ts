// 完全な HTML のページの `where`（`shared/where-html.ts`）：コメントの引用・要素が、コメントを付けた版の `vN.html` の何行目か。**嘘の位置を出さない**（見つからない・決められなければ null）。
import assert from 'node:assert/strict';
import { describe, expect, test } from 'vitest';
import { indexHtml, WHERE_HTML_MAX_CHARS } from '../../src/shared/html-index';
import { type HtmlWhereAnchor, whereOfHtml } from '../../src/shared/where-html';
import { casesOf } from './where-html-harness';
import { SAMPLES } from './where-html-samples';

const where = (html: string, a: HtmlWhereAnchor | null, hints: string[] = []) => {
  const idx = indexHtml(html);
  assert.ok(idx);
  return whereOfHtml(idx, a, 1, hints);
};

const PAGE = `<!doctype html>
<html lang="ja">
<head>
<title>題名の文字</title>
<style>.x { content: "スタイルの中の文"; }</style>
</head>
<body>
<h1>概要</h1>
<p>最初の段落です。</p>
<h2>詳細</h2>
<p>これは <b>太字</b>を含む
   二行の段落です。</p>
<script>const s = "スクリプトの中の文";</script>
<!-- コメントの中の文 -->
<p title="属性の中の文">属性を持つ段落です。</p>
<h2>補足</h2>
<h3>小さな節</h3>
<p>小さな節の本文です。</p>
</body>
</html>
`;

describe('引用（quote）', () => {
  test('引用の行と、見出しの階層（h1〜h3）を出す。block は出さない。保存しない位置の手がかりなので、version は、コメントを付けた版', () => {
    assert.deepEqual(where(PAGE, { quote: '最初の段落です。' }), { headings: ['概要'], lines: [9, 9], version: 1 });
    assert.deepEqual(where(PAGE, { quote: '小さな節の本文です。' }), {
      headings: ['概要', '補足', '小さな節'],
      lines: [18, 18],
      version: 1,
    });
    // 見出しそのもの：自分の見出しも、階層に入る
    assert.deepEqual(where(PAGE, { quote: '詳細' }), { headings: ['概要', '詳細'], lines: [10, 10], version: 1 });
  });

  test('タグをまたぐ・改行・字下げをまたぐ引用：最初の文字の行から、最後の文字の行まで（正確。approx ではない）', () => {
    assert.deepEqual(where(PAGE, { quote: 'これは 太字を含む 二行の段落です。' }), {
      headings: ['概要', '詳細'],
      lines: [11, 12],
      version: 1,
    });
    assert.deepEqual(where(PAGE, { quote: '太字' })?.lines, [11, 11]);
    assert.deepEqual(where(PAGE, { quote: '含む\n 二行' })?.lines, [11, 12]);
  });

  test('橋が入れる仮想の改行（ブロックの境）・空白の畳み方が違っても、引用が合う：空白を、すべて無視して比べる', () => {
    assert.deepEqual(where(PAGE, { quote: '概要\n最初の段落です。' })?.lines, [8, 9]);
    assert.deepEqual(where(PAGE, { quote: '最初の 段落 です。' })?.lines, [9, 9]);
  });

  test('実体参照：&amp; &lt; &nbsp; 数値参照（10・16 進）・名前つき。見える文字で探し、実体参照の元の位置を指す', () => {
    const html = `<p>A &amp; B</p>
<p>x &lt; y &gt; z</p>
<p>こんにちは&nbsp;世界</p>
<p>&#x3042;&#12356;&#x1F600;う</p>
<p>&copy; 2026 &mdash; &hellip;</p>
`;
    assert.deepEqual(where(html, { quote: 'A & B' })?.lines, [1, 1]);
    assert.deepEqual(where(html, { quote: 'x < y > z' })?.lines, [2, 2]);
    assert.deepEqual(where(html, { quote: 'こんにちは\u00a0世界' })?.lines, [3, 3]);
    assert.deepEqual(where(html, { quote: 'こんにちは 世界' })?.lines, [3, 3]);
    assert.deepEqual(where(html, { quote: 'あい😀う' })?.lines, [4, 4]);
    assert.deepEqual(where(html, { quote: '© 2026 — …' })?.lines, [5, 5]);
    // ソースの文字では見つからない（実体参照の文字そのものを書いた・知らない名前）
    assert.equal(where(html, { quote: '&amp;' }), null);
    assert.equal(
      where('<p>星は &bigstar; で書く</p>', { quote: '星は ★ で書く' }),
      null,
      '知らない名前の実体参照：出さない',
    );
    assert.deepEqual(
      where('<p>星は &bigstar; で書く</p>', { quote: '星は' })?.lines,
      [1, 1],
      '知らない文字を含まない引用は、探せる',
    );
  });

  test('script・style・コメント・属性・head の title・template・textarea の中の文字は、見える文字ではない：そこだけにある引用は、出さない', () => {
    for (const q of ['スタイルの中の文', 'スクリプトの中の文', 'コメントの中の文', '属性の中の文', '題名の文字'])
      assert.equal(where(PAGE, { quote: q }), null, q);
    const hidden =
      '<p>見える</p><template><p>鋳型の文</p></template><textarea>入力欄の文</textarea><noscript>無効の文</noscript><select><option>選択肢の文</option></select>';
    for (const q of ['鋳型の文', '入力欄の文', '無効の文', '選択肢の文'])
      assert.equal(where(hidden, { quote: q }), null, q);
    assert.ok(where(hidden, { quote: '見える' }));
  });

  test('コメントアウトされた HTML の中の文字・タグは、数えない。コメントの外の同じ文字だけを指す', () => {
    const html =
      '<!--\n<p>古い段落です。</p>\n-->\n<p>新しい段落です。</p>\n<!-- <h2>古い見出し</h2> -->\n<p>古い段落です。</p>\n';
    assert.deepEqual(where(html, { quote: '古い段落です。' })?.lines, [6, 6]);
    assert.equal(where(html, { quote: '古い見出し' }), null);
    assert.deepEqual(
      where(html, { quote: '新しい段落です。' })?.headings,
      [],
      'コメントの中の見出しは、階層に入らない',
    );
  });

  test('隠れた文字（hidden・display:none）は、数える（橋の text model と同じ）。スクリプトが後から足す文字は、ソースにない：出さない', () => {
    const html =
      '<p hidden>初めの隠れた文</p>\n<p style="display:none">もう一つの隠れた文</p>\n<div id="out"></div>\n<script>out.textContent = "足した文";</script>\n';
    assert.deepEqual(where(html, { quote: '初めの隠れた文' })?.lines, [1, 1]);
    assert.deepEqual(where(html, { quote: 'もう一つの隠れた文' })?.lines, [2, 2]);
    assert.equal(where(html, { quote: '足した文' }), null);
  });

  test('同じ文が複数：前後の文脈（空白を除いて比べる）で決める。決められない（同点・文脈なし・弱い一致）は出さない', () => {
    const html = `<h2>準備</h2>
<p>最初に、設定ファイルを開きます。</p>
<p>次に、値を確認します。</p>
<h2>実行</h2>
<p>最初に、設定ファイルを開きます。</p>
<p>最後に、閉じます。</p>
`;
    const q = '最初に、設定ファイルを開きます。';
    assert.equal(where(html, { quote: q }), null, '文脈がなければ、先頭を選ばない');
    assert.deepEqual(where(html, { quote: q, prefix: '実行\n', suffix: '\n最後に、閉' }), {
      headings: ['実行'],
      lines: [5, 5],
      version: 1,
    });
    assert.deepEqual(where(html, { quote: q, prefix: '準備\n' })?.lines, [2, 2]);
    assert.equal(
      where(html, { quote: q, prefix: '備' }),
      null,
      '文脈が 1 文字だけの一致（片方の見出しの末尾）は、弱い：同じ引用の中から選ばない',
    );
    assert.equal(where(html, { quote: q, prefix: '無関係な文脈', suffix: '別の文脈' }), null);
  });

  test('空の引用・空白だけの引用・位置なし：出さない。要素の手がかりもなければ null', () => {
    assert.equal(where(PAGE, { quote: '' }), null);
    assert.equal(where(PAGE, { quote: ' \n\t ' }), null);
    assert.equal(where(PAGE, null), null);
    assert.equal(where(PAGE, {}), null);
    assert.equal(where(PAGE, { quote: '存在しない文' }), null);
  });

  test('行は、\\n で数える（CRLF でも同じ行）。末尾の改行・BOM があっても、ずれない', () => {
    const lf = '\uFEFF<p>一行目</p>\n<p>二行目</p>\n<p>三行目</p>\n';
    assert.deepEqual(where(lf, { quote: '三行目' })?.lines, [3, 3]);
    assert.deepEqual(where(lf.replaceAll('\n', '\r\n'), { quote: '三行目' })?.lines, [3, 3]);
  });

  test('壊れた HTML でも、投げない：閉じていないタグ・引用符・コメント・script・属性に > ・< だけ', () => {
    const broken = [
      '<p>開いたまま',
      '<div class="a" id="b',
      '<!-- 閉じないコメント',
      '<script>閉じない',
      '<a title="x > y">属性に大なり</a> と < だけ <b',
      '</p></div></span> 余分な終了タグ',
      '<<<>>>&&&;;;&#;&#x;&#99999999999;',
    ];
    for (const html of broken) {
      const idx = indexHtml(html);
      assert.ok(idx, html);
      whereOfHtml(idx, { quote: '開いたまま' }, 1);
    }
    assert.deepEqual(where('<a title="x > y">属性に大なり</a>と', { quote: '属性に大なり' })?.lines, [1, 1]);
    assert.deepEqual(where('<p>a < b</p>', { quote: 'a < b' })?.lines, [1, 1]);
  });
});

describe('要素（sel）', () => {
  const html = `<!doctype html>
<html><body>
<main id="app">
  <section class="intro hero">
    <h1>題</h1>
    <p>導入の段落です。</p>
  </section>
  <section class="detail">
    <p>詳細の一つ目です。</p>
    <p>詳細の二つ目です。</p>
    <ul>
      <li>項目 A
      <li>項目 B
    </ul>
    <table>
      <tr><td>甲</td><td class="c-1">乙</td></tr>
    </table>
    <img src="data:," alt="図">
    <div class="a:b" id="1x">特殊な名前</div>
  </section>
</main>
</body></html>
`;

  test('id・class・nth-of-type・親子（>）の selector から、要素の開始タグから終了タグまでの行。見出しの階層も出す', () => {
    assert.deepEqual(where(html, { sel: 'main#app' }), { headings: [], lines: [3, 21], version: 1 });
    assert.deepEqual(where(html, { sel: 'section.intro.hero' }), { headings: [], lines: [4, 7], version: 1 });
    assert.deepEqual(where(html, { sel: 'section.intro > p' }), { headings: ['題'], lines: [6, 6], version: 1 });
    assert.deepEqual(where(html, { sel: 'section.detail > p:nth-of-type(2)' })?.lines, [10, 10]);
    assert.deepEqual(where(html, { sel: 'section:nth-of-type(2)' })?.lines, [8, 20]);
    assert.deepEqual(where(html, { sel: 'h1' })?.lines, [5, 5]);
  });

  test('省略された終了タグ（li）・暗黙の tbody・暗黙の body：ブラウザの木と同じ selector で探せる', () => {
    assert.deepEqual(where(html, { sel: 'ul > li:nth-of-type(2)' })?.lines, [13, 13]);
    assert.deepEqual(where(html, { sel: 'table > tbody > tr > td.c-1' })?.lines, [16, 16]);
    assert.deepEqual(where(html, { sel: 'body > main#app' })?.lines, [3, 21]);
    assert.deepEqual(where('<p>a</p><p>b</p>', { sel: 'body > p:nth-of-type(2)' })?.lines, [1, 1]);
  });

  test('CSS.escape が作る形（`\\:`・先頭の数字の `\\31 `）を戻す。大文字の要素名・属性', () => {
    assert.deepEqual(where(html, { sel: 'div.a\\:b' })?.lines, [19, 19]);
    assert.deepEqual(where(html, { sel: 'div#\\31 x' })?.lines, [19, 19]);
    assert.deepEqual(where('<DIV ID="X"><P CLASS="K">文</P></DIV>', { sel: 'div#X > p.K' })?.lines, [1, 1]);
  });

  test('1 つに決まらない（複数・見つからない・読めない selector）は出さない。複数でも、文字が合う 1 つだけに絞れれば、それ', () => {
    assert.equal(where(html, { sel: 'p' }), null, '複数');
    assert.equal(where(html, { sel: 'section.missing' }), null);
    assert.equal(where(html, { sel: 'p:nth-of-type(9)' }), null);
    assert.equal(where(html, { sel: 'section.detail >' }), null);
    assert.equal(where(html, { sel: '#app p' }), null, '橋が作らない形（子孫）');
    assert.equal(where(html, { sel: '' }), null);
    assert.deepEqual(
      where(html, { sel: 'p' }, ['詳細の二つ目です。'])?.lines,
      [10, 10],
      '複数でも、文字が合う 1 つに絞れる',
    );
    assert.equal(where(html, { sel: 'p' }, ['詳細の']), null, '文字が複数に合うなら、決めない');
  });

  test('要素の文字が、枠が申告した文字・描いたときのブロックの文字と合わなければ、出さない（ずれた selector を信じない）。文字のない要素は、selector だけを頼る', () => {
    assert.deepEqual(where(html, { sel: 'section.intro > p' }, ['導入の段落です。'])?.lines, [6, 6]);
    assert.deepEqual(where(html, { sel: 'section.intro > p', blockText: '導入の段落です。' })?.lines, [6, 6]);
    assert.equal(where(html, { sel: 'section.intro > p' }, ['まったく別の文章がここに入ります']), null);
    assert.equal(where(html, { sel: 'section.intro > p', blockText: 'まったく別の文章がここに入ります' }), null);
    // 親の要素の文字（申告が、子を含む）・子の文字（申告が、親の一部）：関係すると見なす
    assert.ok(where(html, { sel: 'section.intro > p' }, ['題 導入の段落です。']));
    assert.ok(where(html, { sel: 'section.intro' }, ['導入の段落です。']));
    assert.ok(where(html, { sel: 'img' }, ['図']), '文字のない要素（img）：selector だけを頼る');
  });

  test('引用と要素の両方：要素の中に絞って探す。要素の中でも決められない同じ文は、要素全体の行（approx）。要素の外の同じ文は、選ばない', () => {
    const dup = `<section id="a"><p>同じ文です。</p></section>
<section id="b">
<p>同じ文です。</p>
<p>同じ文です。</p>
<p>ほかの文です。</p>
</section>
`;
    assert.equal(where(dup, { quote: '同じ文です。' }), null);
    assert.deepEqual(where(dup, { quote: '同じ文です。', sel: 'section#a' })?.lines, [1, 1], '要素の中に 1 つだけ');
    assert.deepEqual(where(dup, { quote: '同じ文です。', sel: 'section#b' }), {
      headings: [],
      lines: [2, 6],
      version: 1,
      approx: true,
    });
    assert.deepEqual(
      where(dup, { quote: '存在しない', sel: 'section#b' }),
      null,
      '引用が見つからなければ、要素の行を出さない',
    );
  });
});

describe('見出しの階層', () => {
  test('h1〜h3 と role=heading。上位の見出しを引き継ぐ。見出しの文字は、タグ・実体参照・空白を整え、100 字で切る。h4 以下は、階層に入れない', () => {
    const html = `<h1>全体 &amp; <i>部分</i></h1>
<p>一</p>
<h2 id="s2">章</h2>
<h4>無視</h4>
<p>二</p>
<div role="heading" aria-level="3">role の
見出し</div>
<p>三</p>
<h2>${'あ'.repeat(120)}</h2>
<p>四</p>
<h1>次の全体</h1>
<p>五</p>
`;
    assert.deepEqual(where(html, { quote: '一' })?.headings, ['全体 & 部分']);
    assert.deepEqual(where(html, { quote: '二' })?.headings, ['全体 & 部分', '章']);
    assert.deepEqual(where(html, { quote: '三' })?.headings, ['全体 & 部分', '章', 'role の 見出し']);
    const long = where(html, { quote: '四' })?.headings;
    assert.equal(long?.length, 2);
    assert.equal([...(long?.[1] ?? '')].length, 100);
    assert.ok(long?.[1]?.endsWith('…'));
    assert.deepEqual(where(html, { quote: '五' })?.headings, ['次の全体']);
  });
});

describe('大きさと性能', () => {
  const unit = SAMPLES.map((s) =>
    s.html.replace(/<!doctype html>/i, '').replace(/<\/?(html|head|body)[^>]*>/gi, ''),
  ).join('\n');
  const big = (min: number): string => {
    let s = '<!doctype html><html><head><title>t</title></head><body>';
    while (s.length < min) s += unit;
    return `${s}<p>末尾の目印の文です。</p></body></html>`;
  };

  test('1MB の HTML：解析と where で 1 秒以内（線形：二乗なら、桁が違う。実測は 20〜35ms で、負荷のある並列実行の余裕を見る）', () => {
    const html = big(1024 * 1024);
    assert.ok(html.length >= 1024 * 1024);
    const t0 = performance.now();
    const idx = indexHtml(html);
    assert.ok(idx);
    const w = whereOfHtml(idx, { quote: '末尾の目印の文です。' }, 1);
    const e = whereOfHtml(idx, { sel: 'p:nth-of-type(3)' }, 1);
    const ms = performance.now() - t0;
    assert.ok(w && w.lines[0] > 40000, '末尾に近い行');
    assert.ok(e === null || e.lines[0] > 0);
    assert.ok(ms < 1000, `${ms.toFixed(1)}ms`);
  });

  test('上限（1 版の上限と同じ）を超える HTML は、解析しない（null）。深い入れ子・長い繰り返しでも、線形の時間で終わる', () => {
    assert.equal(indexHtml('x'.repeat(WHERE_HTML_MAX_CHARS + 1)), null);
    const t0 = performance.now();
    for (const html of [
      `${'<div>'.repeat(60000)}深い${'</div>'.repeat(60000)}`,
      `${'<b>x'.repeat(100000)}${'</i>'.repeat(100000)}`,
      `${'<ul><li>x'.repeat(50000)}`,
      `<table>${'<tr><td>x'.repeat(40000)}`,
      '<p>'.repeat(100000),
      `<p>${'a'.repeat(900000)}</p>`,
    ]) {
      const idx = indexHtml(html);
      assert.ok(idx);
      whereOfHtml(idx, { quote: `${'a'.repeat(1500)}b` }, 1);
      whereOfHtml(idx, { quote: 'aaaa' }, 1);
    }
    assert.ok(performance.now() - t0 < 2000);
  });

  test('出現が多すぎる引用（決められない）は、出さない', () => {
    const idx = indexHtml(`<p>${'ab'.repeat(5000)}</p>`);
    assert.ok(idx);
    assert.equal(whereOfHtml(idx, { quote: 'ab' }, 1), null);
  });
});

describe('精度（本物の橋の text model で選んだ範囲・要素を、jsdom のソースの位置と比べる）', () => {
  test('見本の HTML 20 種類：引用・要素が指す行が、ソースの位置と合う。誤った行は 0 件（見つからないのは、出さない）。成功率の下限', async () => {
    const total = { text: 0, element: 0, ok: { text: 0, element: 0 } };
    const wrong: string[] = [];
    for (const s of SAMPLES) {
      const idx = indexHtml(s.html);
      assert.ok(idx, s.name);
      for (const c of await casesOf(s.html)) {
        total[c.kind]++;
        const hints = c.pick ? [c.pick] : [];
        // 文脈（prefix・suffix）あり（成功率に数える）と、なし（同じ文が複数あれば、決められない：null が正しい。違う行を出したら、誤り）
        for (const bare of [false, true]) {
          const w = whereOfHtml(
            idx,
            { quote: c.quote, prefix: bare ? '' : c.prefix, suffix: bare ? '' : c.suffix, sel: c.sel },
            1,
            hints,
          );
          if (!w) continue;
          const ok =
            w.lines[0] >= c.start[0] && w.lines[0] <= c.start[1] && w.lines[1] >= c.end[0] && w.lines[1] <= c.end[1];
          if (ok) total.ok[c.kind] += bare ? 0 : 1;
          else
            wrong.push(
              `${s.name} / ${c.desc}${bare ? '（文脈なし）' : ''} / ${JSON.stringify(c.quote ?? c.sel)} → ${w.lines} (正: ${c.start}〜${c.end})`,
            );
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(total.text).toBeGreaterThan(600);
    expect(total.element).toBeGreaterThan(120);
    expect(total.ok.text / total.text).toBeGreaterThanOrEqual(0.97);
    expect(total.ok.element / total.element).toBeGreaterThanOrEqual(0.97);
  }, 120_000);
});

// ---- スライド全体（F73：ラベル・確認問題の `anchor.slide`）：`section.slide` の行 ----

describe('スライド全体（anchor.slide）', () => {
  const DECK = `<!doctype html>
<html><body>
<section class="slide" data-slide-id="intro">
  <h1>導入</h1>
</section>
<section class="slide" id="token" data-title="トークン">
  <h2>トークン</h2>
  <p>本文です。</p>
</section>
<section class="slide" data-slide-id="dup"><p>1</p></section>
<section class="slide" data-slide-id="dup"><p>2</p></section>
<section class="box" id="not-slide"><p>スライドではない</p></section>
<section class="slide" data-slide-id="a b"><p>形が不正な id</p></section>
<section class="slide" data-slide-id="bad id" id="by-id"><p>data-slide-id が不正なら id</p></section>
</body></html>
`;
  const slide = (id: string, over: Partial<HtmlWhereAnchor> = {}) => where(DECK, { slide: { id }, ...over });

  test('data-slide-id の section.slide：開始タグから終了タグまでの行（approx なし）。id 属性だけのスライドも同じ', () => {
    expect(slide('intro')).toEqual({ headings: [], lines: [3, 5], version: 1 });
    expect(slide('token')).toEqual({ headings: ['導入'], lines: [6, 9], version: 1 });
  });

  test('data-slide-id が不正なら、id 属性を使う（橋と同じ規則）。どちらも不正なら、出さない', () => {
    expect(slide('by-id')?.lines).toEqual([14, 14]);
    expect(slide('a b')).toBeNull();
  });

  test('嘘の位置を出さない：ソースにない id（自動の ID・消えたスライド）・同じ id が複数・class="slide" でない section は、null', () => {
    expect(slide('a-1x2y3z')).toBeNull();
    expect(slide('gone')).toBeNull();
    expect(slide('dup')).toBeNull();
    expect(slide('not-slide')).toBeNull();
  });

  test('引用・要素（sel）があれば、そちらが優先（slide は手がかりにとどまる）', () => {
    expect(slide('intro', { quote: '本文です。' })?.lines).toEqual([8, 8]);
    expect(slide('intro', { sel: 'section#token' })?.lines).toEqual([6, 9]);
  });
});
