// @vitest-environment jsdom
// 見出しの目次の、純粋な部分：見出しの集め方（入れ子・コードブロックの `#`・同じ文字・空・除く置き場）・節ごとのコメントの数・読んでいる見出しの判定。
import { describe, expect, test } from 'vitest';
import { mdToFragment } from '../../src/web/doc/render/markdown';
import {
  activeHeading,
  collectHeadings,
  type Heading,
  indentOf,
  sectionCounts,
} from '../../src/web/layout/outlineHeadings';

/** 本物の描画（Markdown → 無害化）を通した本文。実際の `#article` と同じ形 */
function article(md: string): HTMLElement {
  const art = document.createElement('article');
  art.append(mdToFragment(md, { slug: 'demo', kind: 'doc' }));
  document.body.replaceChildren(art);
  return art;
}
const html = (s: string): HTMLElement => {
  const art = document.createElement('article');
  art.innerHTML = s;
  document.body.replaceChildren(art);
  return art;
};
const BT = '```';

describe('collectHeadings', () => {
  test('H1〜H3 を本文の順に集める（H4 以下は集めない）。文字・階層', () => {
    const art = article('# 題\n\n導入\n\n## 食事\n\n### 朝\n\n#### 細かい\n\n## 睡眠\n');
    expect(collectHeadings(art).map((h) => [h.level, h.text])).toEqual([
      [1, '題'],
      [2, '食事'],
      [3, '朝'],
      [2, '睡眠'],
    ]);
  });

  test('コードブロックの `#` は、見出しにしない（本物の Markdown を通す）', () => {
    const art = article(`# 題\n\n${BT}md\n# コードの中\n## これも\n${BT}\n\n## 本物\n`);
    expect(collectHeadings(art).map((h) => h.text)).toEqual(['題', '本物']);
  });

  test('入れ子（引用・リストの中）の見出しも拾う。順は、本文の順', () => {
    const art = article('# 先頭\n\n> ## 引用の中\n\n- ### リストの中\n\n## あと\n');
    expect(collectHeadings(art).map((h) => h.text)).toEqual(['先頭', '引用の中', 'リストの中', 'あと']);
  });

  test('同じ文字の見出しは、別の要素として、両方出る', () => {
    const art = article('## まとめ\n\n本文\n\n## まとめ\n');
    const hs = collectHeadings(art);
    expect(hs.map((h) => h.text)).toEqual(['まとめ', 'まとめ']);
    expect(hs[0]?.el).not.toBe(hs[1]?.el);
  });

  test('空の見出し（文字がない・空白だけ）は出さない。空白は 1 つにつめる', () => {
    const art = html('<h2></h2><h2>   </h2><h2><em></em></h2><h2>  前　 後\n改行 </h2><h3>残る</h3>');
    expect(collectHeadings(art).map((h) => h.text)).toEqual(['前 後 改行', '残る']);
  });

  test('図・実行できる枠・コードブロック・返信・差分の箱の中の見出しは除く', () => {
    const art = html(
      [
        '<h1>本物</h1>',
        '<div class="mermaid-block"><h2>図の中</h2></div>',
        '<div class="drawio-block"><h2>図の中</h2></div>',
        '<div class="math-block"><h2>数式の中</h2></div>',
        '<div class="htmlapp"><h2>枠の中</h2></div>',
        '<pre><h2>コードの中</h2></pre>',
        '<div class="msg"><div class="body md"><h2>返信の中</h2></div></div>',
        '<details class="diffbox"><h2>差分の中</h2></details>',
        '<h2>本物 2</h2>',
      ].join(''),
    );
    expect(collectHeadings(art).map((h) => h.text)).toEqual(['本物', '本物 2']);
  });

  test('文字は、文字として読む（HTML として解釈しない）。タグに見える文字は、そのまま', () => {
    const art = article('## <b>太字</b>と &lt;script&gt;\n');
    const [h] = collectHeadings(art);
    expect(h?.text).toBe('太字と <script>');
    expect(h?.el.querySelector('script')).toBeNull();
  });

  test('文中の数式は、元の文字（描いた HTML の文字を、重ねない）', () => {
    const art = html(
      '<h2>面積 <span class="math-inline"><span class="math-src">$x^2$</span><span class="math-out">x2x^2</span></span></h2>',
    );
    expect(collectHeadings(art).map((h) => h.text)).toEqual(['面積 $x^2$']);
  });
});

describe('indentOf', () => {
  test('いちばん上の階層が 0 段（H1 のない資料では、H2 が 0 段）', () => {
    const lv = (...l: (1 | 2 | 3)[]) => l.map((level) => ({ level }));
    expect(indentOf(lv(1, 2, 3, 2))).toEqual([0, 1, 2, 1]);
    expect(indentOf(lv(2, 3, 2))).toEqual([0, 1, 0]);
    expect(indentOf(lv(3, 3))).toEqual([0, 0]);
  });
});

describe('sectionCounts', () => {
  // 本文：H1 題 / 導入 / H2 食事 / 食事の文 / H3 朝 / 朝の文 / H3 夜 / 夜の文 / H2 睡眠 / 睡眠の文
  const doc = (): { h: Heading[]; at: (text: string) => HTMLElement } => {
    const art = html(
      '<p id="pre">前書き</p><h1>題</h1><p id="intro">導入</p><h2>食事</h2><p id="meal">食事の文</p><h3>朝</h3><p id="am">朝の文</p><h3>夜</h3><p id="pm">夜の文</p><h2>睡眠</h2><p id="sleep">睡眠の文</p>',
    );
    return { h: collectHeadings(art), at: (id) => art.querySelector<HTMLElement>(`#${id}`) as HTMLElement };
  };
  const total = (c: { total: number; yours: number }[]) => c.map((x) => x.total);

  test('節は、次の同じ階層以上の見出しまで：下の階層の節の分は、上の階層に含める', () => {
    const { h, at } = doc();
    const c = sectionCounts(h, [
      { el: at('am'), yours: false },
      { el: at('pm'), yours: false },
      { el: at('meal'), yours: false },
      { el: at('sleep'), yours: false },
    ]);
    // 題・食事・朝・夜・睡眠
    expect(total(c)).toEqual([4, 3, 1, 1, 1]);
  });

  test('最初の見出しより前のコメントは、どの節にも入らない。見出しそのものへのコメントは、その節に入る', () => {
    const { h, at } = doc();
    const heading = (t: string) => h.find((x) => x.text === t)?.el as HTMLElement;
    expect(total(sectionCounts(h, [{ el: at('pre'), yours: false }]))).toEqual([0, 0, 0, 0, 0]);
    expect(total(sectionCounts(h, [{ el: heading('夜'), yours: false }]))).toEqual([1, 1, 0, 1, 0]);
    // 見出しの中の文字（強調の mark）も、その見出しの節
    const mark = document.createElement('mark');
    heading('睡眠').append(mark);
    expect(total(sectionCounts(h, [{ el: mark, yours: false }]))).toEqual([1, 0, 0, 0, 1]);
  });

  test('「あなたの番」は、含む節ぜんぶで数える（総数の内数）', () => {
    const { h, at } = doc();
    const c = sectionCounts(h, [
      { el: at('am'), yours: true },
      { el: at('sleep'), yours: false },
    ]);
    expect(c.map((x) => x.yours)).toEqual([1, 1, 1, 0, 0]);
    expect(total(c)).toEqual([2, 1, 1, 0, 1]);
  });

  test('H1 のない資料：H2 が最上位。見出しがなければ、空', () => {
    const art = html('<h2>a</h2><p id="x">x</p><h3>b</h3><p id="y">y</p><h2>c</h2><p id="z">z</p>');
    const hs = collectHeadings(art);
    const el = (id: string) => art.querySelector(`#${id}`) as HTMLElement;
    expect(
      total(
        sectionCounts(hs, [
          { el: el('x'), yours: false },
          { el: el('y'), yours: false },
          { el: el('z'), yours: false },
        ]),
      ),
    ).toEqual([2, 1, 1]);
    expect(sectionCounts([], [{ el: el('x'), yours: false }])).toEqual([]);
  });
});

describe('activeHeading', () => {
  const tops = [-400, -50, 30, 300, 900];
  test('線より上にある、最後の見出し。まだ、最初の見出しに着いていなければ -1', () => {
    expect(activeHeading(tops, 100, null)).toBe(2);
    expect(activeHeading(tops, -60, null)).toBe(0);
    expect(activeHeading(tops, -500, null)).toBe(-1);
    expect(activeHeading([], 100, null)).toBe(-1);
  });

  test('いちばん下までスクロールしたとき：見えている最後の見出し（短い最後の節が、線まで上がれない）', () => {
    expect(activeHeading([-300, 200, 500], 100, 800)).toBe(2);
    // 最後の見出しが、画面の下端より下なら、そこまでは、選ばない
    expect(activeHeading([-300, 200, 900], 100, 800)).toBe(1);
  });
});
