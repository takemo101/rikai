// SKILL.md の eval：スライドのページ（`references/slides.md`）の採点。AI を呼ばない純粋関数だけ（ファイル・時刻に触れない）。
// AI が `apply` の `revisions[].html`・`pages[].html` に書いた HTML を、**文字の検査**で見る（ブラウザは使わない）：実際にスライド表示で動くかではなく、規約を守っているかの近似。
// 規約の根拠は、`references/slides.md`（`data-slide-id`・`data-title`・`data-step`・`data-anim`・`aside.notes`・1920×1080 の px・1 枚 1 つの要点・動きは属性で選ぶ）と、
// 設計書 §7 の ①〜⑧。上限・カタログは、本物（`src/shared/slides.ts`・`slide-fx.ts`）の定数を使う：書き写さない。
import { ANIM_NAMES } from '../src/shared/slide-fx';
import { SLIDE_ID, SLIDE_NOTE_MAX, SLIDE_STEPS_MAX, SLIDE_TITLE_MAX } from '../src/shared/slides';
import { visibleText } from './html-page';

/** 1 枚の、見える文字（解説を除く・空白を除いた字数）の上限。`slides.md` は「200 字まで」：これを超えるなら、2 枚にする（要点が 1 つではない） */
export const MAX_SLIDE_CHARS = 300;
/** スライドの枚数の、最低（1 枚だけでは、スライドのページにならない） */
export const MIN_SLIDES = 2;
/** `data-anim` の、`data-step` なしで使える特別な値（流れ）。ほかは `ANIM_NAMES` */
const FLOW = 'flow';

/** `section.slide` 1 枚の、検査に要る事実 */
export interface Slide {
  /** `data-slide-id`（なければ null） */
  slideId: string | null;
  /** `id` 属性（`data-slide-id` がないとき、橋が使う安定した ID） */
  htmlId: string | null;
  title: string | null;
  /** 解説（`aside.notes`）を除く、見える文字（空白を除いた字数） */
  chars: number;
  /** `h1`・`h2` の数（1 枚 1 つの見出し） */
  headings: number;
  /** この枚の `data-step` の値（文字のまま） */
  steps: string[];
  /** この枚の `data-anim` の値（文字のまま） */
  anims: string[];
  /** この枚の `aside.notes`：中身（HTML のまま）と、`section.slide` の直下の子か */
  notes: { raw: string; direct: boolean }[];
  /** 入れ子の `section.slide` を、中に持つか */
  nested: boolean;
}

const VOID = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const TAG = /<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
const ATTR = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

/** 開始タグの、属性（名前は小文字。同じ名前は、最初のもの） */
function attrsOf(rest: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const a of rest.matchAll(ATTR)) {
    const name = (a[1] as string).toLowerCase();
    if (!m.has(name)) m.set(name, a[2] ?? a[3] ?? a[4] ?? '');
  }
  return m;
}

const hasClass = (a: Map<string, string>, name: string): boolean => (a.get('class') ?? '').split(/\s+/).includes(name);

/** 実行・描画されない面（コメント・`script`・`style`・`template`）を除く：その中の `<section class="slide">` は、スライドではない */
const inert = (html: string): string =>
  html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|template)\b[\s\S]*?<\/\1\s*>/gi, '');

/** スライド 1 枚の、読み取り中の状態（本文の範囲と、そこから除く解説の範囲） */
interface Acc {
  slide: Slide;
  start: number;
  end: number;
  cut: [number, number][];
}

interface Frame {
  name: string;
  /** このフレームが `section.slide` なら、その枚 */
  acc: Acc | null;
  /** このフレームが `aside.notes`（スライドの中）なら、書き込み先と、中身の始まり */
  note: { acc: Acc; item: { raw: string; direct: boolean }; start: number } | null;
}

/** HTML の字句から、`section.slide` を読む（入れ子は、外側だけを 1 枚に数え、`nested` を立てる）。HTML パーサーではない：閉じタグの省略は、閉じるときに、まとめて閉じる */
export function readSlides(html: string): Slide[] {
  const src = inert(html);
  const accs: Acc[] = [];
  const stack: Frame[] = [];
  const outerAcc = (): Acc | null => stack.findLast((f) => f.acc)?.acc ?? null;
  const settle = (f: Frame, at: number, end: number): void => {
    if (f.acc) f.acc.end = at;
    if (f.note) {
      f.note.item.raw = src.slice(f.note.start, at);
      f.note.acc.cut.push([f.note.start, end]);
    }
  };
  for (const m of src.matchAll(TAG)) {
    const name = (m[2] as string).toLowerCase();
    const rest = m[3] as string;
    const at = m.index as number;
    const end = at + m[0].length;
    if (m[1] === '/') {
      const i = stack.findLastIndex((f) => f.name === name);
      if (i < 0) continue;
      for (const f of stack.splice(i).reverse()) settle(f, at, end);
      continue;
    }
    const attrs = attrsOf(rest);
    const outer = outerAcc();
    if (outer) {
      if (attrs.has('data-step')) outer.slide.steps.push(attrs.get('data-step') as string);
      if (attrs.has('data-anim')) outer.slide.anims.push(attrs.get('data-anim') as string);
      if (name === 'h1' || name === 'h2') outer.slide.headings += 1;
    }
    const frame: Frame = { name, acc: null, note: null };
    if (name === 'section' && hasClass(attrs, 'slide')) {
      if (outer) outer.slide.nested = true;
      else {
        const slide: Slide = {
          slideId: attrs.get('data-slide-id') ?? null,
          htmlId: attrs.get('id') ?? null,
          title: attrs.get('data-title') ?? null,
          chars: 0,
          headings: 0,
          steps: [],
          anims: [],
          notes: [],
          nested: false,
        };
        frame.acc = { slide, start: end, end: src.length, cut: [] };
        accs.push(frame.acc);
      }
    } else if (outer && name === 'aside' && hasClass(attrs, 'notes')) {
      const item = { raw: '', direct: stack[stack.length - 1]?.acc === outer };
      outer.slide.notes.push(item);
      frame.note = { acc: outer, item, start: end };
    }
    if (!rest.trimEnd().endsWith('/') && !VOID.has(name)) stack.push(frame);
  }
  // 閉じられなかった枚・解説は、文書の終わりまで
  for (const f of stack.splice(0).reverse()) settle(f, src.length, src.length);
  return accs.map(({ slide, start, end, cut }) => {
    let body = '';
    let from = start;
    for (const [a, b] of cut.sort((x, y) => x[0] - y[0])) {
      if (a >= from) body += src.slice(from, a);
      from = Math.max(from, b);
    }
    body += src.slice(from, end);
    return { ...slide, chars: visibleText(body).replace(/\s+/g, '').length };
  });
}

/** このページが、スライドのページか（規約：`section.slide` が 2 枚以上） */
export const isDeck = (html: string): boolean => readSlides(html).length >= MIN_SLIDES;

/** 1 枚でも `section.slide` があるか（Markdown でよい資料に、スライドを作っていないかを見る） */
export const hasSlideSection = (html: string): boolean => readSlides(html).length > 0;

/** スライドの、安定した ID（`data-slide-id`。なければ `id`）。版をまたいで、コメントが付く手がかり */
export const slideIds = (html: string): string[] =>
  readSlides(html).flatMap((s) => ((s.slideId ?? s.htmlId) ? [(s.slideId ?? s.htmlId) as string] : []));

/** `<style>` と `style=` の中身（CSS の検査の面） */
function cssOf(html: string): string {
  const sheets = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map((m) => m[1] as string);
  const inline = [...html.matchAll(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map((m) => (m[1] ?? m[2]) as string);
  return [...sheets, ...inline].join('\n');
}

/** 文字を 1 文字ずつ `span` に分ける書き方：1〜2 文字だけの `span` が、続けて 6 つ以上 */
const SPLIT_SPANS = /(?:<span\b[^>]*>[^<\s]{1,2}<\/span>\s*){6,}/i;

/** 文字の大きさの下限（px。1920 の舞台での、図の文字：`slides.md`。本文 44・表 40 は、文脈で決まるので、検査しない）。`aside.notes` は、スライド表示で出ないので、除く */
export const MIN_FONT_PX = 28;
const FONT_PX = /\bfont(?:-size)?\s*:\s*(?:[^;}"']*?\s)?(\d*\.?\d+)px/gi;
const SVG_FONT = /\bfont-size\s*=\s*["'](\d*\.?\d+)(?:px)?["']/gi;

/** 下限より小さい文字の大きさ（px）の一覧（`aside.notes` の規則は、除く） */
function smallFonts(html: string, css: string): number[] {
  const shown = css.replace(/[^{}]*\bnotes\b[^{}]*\{[^{}]*\}/g, '');
  const px = [...shown.matchAll(FONT_PX), ...html.matchAll(SVG_FONT)].map((m) => Number(m[1]));
  return px.filter((n) => n < MIN_FONT_PX);
}

const ANIMS: readonly string[] = [...ANIM_NAMES, FLOW];

/**
 * スライドのページ 1 つの、規約の検査。`[通ったか, 落ちた理由]` の一覧（理由は、作り物の資料についての短い文）。
 * ①枚数・`data-title`・`data-slide-id` ②ID が一意・形 ③`data-anim` がカタログ内 ④`data-step` が 1〜50 ⑤`aside.notes` が、スライドの直下の、文字だけ ⑥禁止（文字ごとの `span`・`@import`・外のフォント・`url(http`・`prefers-color-scheme`・自前の `@keyframes`）
 * ⑦1 枚の文字量・見出しの数（要点 1 つ）。そのほか、px で書く（`vw`・`clamp()`・`aspect-ratio` で大きさを決めない）
 */
export function slideChecks(html: string): [boolean, string][] {
  const slides = readSlides(html);
  const css = cssOf(html);
  // 外の資源：`xmlns` の URL は、読み込みではない
  const bare = html.replace(/xmlns(?::\w+)?\s*=\s*(["'])[^"']*\1/gi, '');
  const ids = slides.flatMap((s) => (s.slideId ? [s.slideId] : []));
  const steps = slides.flatMap((s) => s.steps);
  const anims = slides.flatMap((s) => s.anims);
  const notes = slides.flatMap((s) => s.notes);
  const stray = [...inert(html).matchAll(/<aside\b[^>]*\bclass\s*=\s*["'][^"']*\bnotes\b/gi)].length;
  const own = html.includes('data-no-anim');
  const checks: [boolean, string][] = [
    // ①
    [
      slides.length >= MIN_SLIDES,
      `スライド（<section class="slide">）が ${MIN_SLIDES} 枚以上ない（${slides.length} 枚）`,
    ],
    [slides.every((s) => !s.nested), '<section class="slide"> を入れ子にしている（外側だけが、1 枚になる）'],
    [
      slides.every((s) => s.slideId !== null && s.slideId !== ''),
      'data-slide-id がないスライドがある（版を直すと、自動の ID が変わり、コメントが外れる）',
    ],
    [slides.every((s) => s.title !== null && s.title.trim() !== ''), 'data-title がないスライドがある（一覧に出る題）'],
    [
      slides.every((s) => (s.title ?? '').length <= SLIDE_TITLE_MAX),
      `data-title が長すぎる（${SLIDE_TITLE_MAX} 字まで：一覧に出る短い題）`,
    ],
    // ②
    [new Set(ids).size === ids.length, 'data-slide-id が重複している（一意にする）'],
    [ids.every((id) => SLIDE_ID.test(id)), 'data-slide-id の形が不正（英数字で始まる 64 字までの識別子）'],
    // ③
    [anims.every((a) => ANIMS.includes(a)), `data-anim が、カタログにない値（${ANIMS.join('・')} だけ）`],
    // ④
    [
      steps.every((v) => /^[0-9]{1,2}$/.test(v) && Number(v) >= 1 && Number(v) <= SLIDE_STEPS_MAX),
      `data-step が、1〜${SLIDE_STEPS_MAX} の整数でない`,
    ],
    // ⑤
    [stray === notes.length, 'aside.notes が、スライドの外にある（section.slide の中に書く）'],
    [notes.every((n) => n.direct), 'aside.notes が、section.slide の直下の子でない'],
    [
      notes.every((n) => !/<[a-zA-Z/!]/.test(n.raw)),
      'aside.notes に、タグがある（文字だけ：HTML・Markdown は解釈されない）',
    ],
    [notes.every((n) => n.raw.length <= SLIDE_NOTE_MAX), `aside.notes が長すぎる（${SLIDE_NOTE_MAX} 字まで）`],
    // ⑥
    [!SPLIT_SPANS.test(bare), '文字を 1 文字ずつ span に分けている（選べず、コメントが付かない）'],
    [!/@import\b/i.test(bare), '@import で、外の CSS・フォントを読み込んでいる'],
    [
      !/\burl\(\s*["']?\s*(?:https?:)?\/\//i.test(bare) &&
        !/<link\b[^>]*\brel\s*=\s*["']?(?:stylesheet|preload|preconnect|dns-prefetch)/i.test(bare) &&
        !/fonts\.(?:googleapis|gstatic)\.com/i.test(bare),
      '外のフォント・CSS・画像（url(http…)・<link>）を読み込んでいる',
    ],
    [!/prefers-color-scheme/i.test(`${css}\n${bare}`), 'prefers-color-scheme を使っている（橋の色変数を使う）'],
    [own || !/@keyframes\b/i.test(css), '自前の @keyframes を書いている（動きは、data-anim で、カタログから選ぶ）'],
    // ⑦
    [
      slides.every((s) => s.chars <= MAX_SLIDE_CHARS),
      `1 枚の文字が多すぎる（${MAX_SLIDE_CHARS} 字まで：要点を 1 つにして、枚数を増やす）`,
    ],
    [slides.every((s) => s.headings <= 1), '1 枚に、見出し（h1・h2）が 2 つ以上ある（要点は 1 つ）'],
    // 1920×1080 の px
    [
      !/\b\d*\.?\d+\s*vw\b|\bclamp\s*\(|\baspect-ratio\b/i.test(css),
      '大きさを vw・clamp()・aspect-ratio で決めている（スライドは、1920×1080 の px で書く。zoom: calc(100vw…) で縮めると、書き出しで二重に縮む）',
    ],
    [
      smallFonts(html, css).length === 0,
      `文字が小さすぎる（${MIN_FONT_PX}px 未満：図の文字は 28px 以上・表は 40px 以上・本文は 44px 以上）`,
    ],
  ];
  return checks;
}

/** 版を直したとき：コメントのあったスライドの ID が、新しい版に残っているか（`commented`）・コメントのなかったスライドの ID も、理由なく変えていないか（`before` 全部） */
export function slideIdChecks(before: string, after: string, commented: readonly string[]): [boolean, string][] {
  const kept = new Set(slideIds(after));
  const lost = (ids: readonly string[]): string[] => ids.filter((id) => !kept.has(id));
  const was = slideIds(before);
  const lostCommented = lost(commented);
  const lostOthers = lost(was.filter((id) => !commented.includes(id)));
  return [
    [
      lostCommented.length === 0,
      `コメントのあったスライドの ID を、変えた・消した（${lostCommented.join('・')}）：コメントが外れる`,
    ],
    [lostOthers.length === 0, `コメントのなかったスライドの ID も、変えた・消した（${lostOthers.join('・')}）`],
  ];
}
