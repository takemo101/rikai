// SKILL.md の eval：完全な HTML のページ（`references/html-page.md`）の採点。AI を呼ばない純粋関数だけ（ファイル・時刻に触れない）。
// AI が `apply` の `revisions[].html`・`pages[].html` に書いた HTML を、**文字の検査**で見る（ブラウザは使わない）：実際に枠で動くかではなく、書き方の規則を守っているかの近似。
// 規則の根拠は、`references/html-page.md`（要素の分け方・本物のテキスト・外へ出ない・自己完結・高さ・外観）。値を変えたら、そのファイルの文言も直す。

/** 1 つの HTML の大きさの目安（UTF-8 のバイト数）。`apply` の上限（2MB：`PAGE_HTML_MAX`）より、ずっと小さい：AI が書く HTML は文字が主で、巨大な base64 を埋めた疑いを見つける */
export const HTML_BUDGET = 500 * 1024;
/** 見える文字の、最低の長さ：これより少ないなら、文字を、画像・`canvas`・CSS の `content` に逃がしている疑い */
const MIN_TEXT = 40;
/** 「主要な節・図・カードに、安定した `id`」の、最低の数 */
const MIN_IDS = 3;

/** タグを外した、見える文字（要素の境は改行。`script`・`style`・`head` の中は、除く）。ブラウザの文字の索引の近似 */
export function visibleText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|template|head)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(title|desc|metadata)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(
      /<\/?(?:p|div|section|article|main|header|footer|nav|aside|h[1-6]|li|ul|ol|dl|dt|dd|tr|td|th|table|caption|figure|figcaption|pre|blockquote|br|svg|text|button|summary|details)\b[^>]*>/gi,
      '\n',
    )
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

/** Markdown の欄に、HTML のページ全体を書いていないか（ページの種類は、ページごとに決まり、混ぜない） */
export const looksLikeHtmlPage = (s: string): boolean => /<!doctype\s+html|<html[\s>]/i.test(s);

/** 外への通信の規則の名前：`html-app` の採点は、この規則に、URL を足す */
export const NETWORK_RULE = '外への通信の API';

/**
 * 隔離した枠の中でできないこと（SKILL.md の「守ること」）。`html-app` の採点（`score.ts`）も、この表を使う。
 * `surface`：`document`＝書けない**形**（タグ・属性：文書のどこにあっても落ちる）／`code`＝**実行される面**だけに当てる（見える文に「fetch は使わない」と書くのは、動かない）
 */
export const SANDBOX_RULES: { name: string; re: RegExp; surface: 'document' | 'code' }[] = [
  { name: '<form>', re: /<form\b/i, surface: 'document' },
  { name: 'alert・confirm・prompt', re: /\b(?:alert|confirm|prompt)\s*\(/, surface: 'code' },
  { name: 'localStorage・Cookie', re: /\b(?:localStorage|sessionStorage)\b|document\.cookie/, surface: 'code' },
  { name: 'eval', re: /\beval\s*\(|new\s+Function\b/, surface: 'code' },
  { name: NETWORK_RULE, re: /\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon)\b/, surface: 'code' },
  {
    name: '別のページへの移動・ポップアップ',
    re: /window\.open\b|\blocation\s*(?:\.\s*(?:href|assign|replace)\s*)?=[^=]/,
    surface: 'code',
  },
  { name: '秘密の入力欄', re: /type\s*=\s*["']?password/i, surface: 'document' },
];

/** 開始タグ（属性の値の中の `>` を、飛ばす）。見える文に書かれた `onclick="…"` は、タグではないので、拾わない */
const START_TAG = /<[a-z][\w:-]*(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
const EVENT_ATTR = /\son[a-z]+\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
const JS_URL_ATTR = /\b(?:href|src|action|formaction|xlink:href)\s*=\s*["']?\s*javascript:([^"'>]*)/gi;
const STYLE_ATTR = /\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const firstGroup = (m: RegExpMatchArray): string => (m[1] ?? m[2] ?? m[3] ?? '') as string;

/** 文書の、実行される面：`src` のない `<script>` の中身・`on*=` 属性の値・`javascript:` の URL（見える文は、実行されない） */
export function executedCode(html: string): string {
  const scripts = [...html.matchAll(/<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script\s*>/gi)].map(
    (m) => m[1] as string,
  );
  const tags = [...html.matchAll(START_TAG)].map((m) => m[0]);
  const handlers = tags.flatMap((t) => [...t.matchAll(EVENT_ATTR)].map(firstGroup));
  const urls = tags.flatMap((t) => [...t.matchAll(JS_URL_ATTR)].map((m) => m[1] as string));
  return [...scripts, ...handlers, ...urls].join('\n');
}

/** 文書の、スタイルの面：`<style>` の中身と `style=` 属性の値 */
function styleText(html: string): string {
  const sheets = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map((m) => m[1] as string);
  const inline = [...html.matchAll(START_TAG)].flatMap((m) => [...m[0].matchAll(STYLE_ATTR)].map(firstGroup));
  return [...sheets, ...inline].join('\n');
}

/**
 * HTML 1 つの、規則の検査。`[通ったか, 落ちた理由]` の一覧（理由は、作り物の資料についての短い文）。
 * 要素・本物のテキスト・外へ出ない・自己完結・サイズ・高さ・外観
 */
export function htmlPageChecks(html: string): [boolean, string][] {
  // 外の資源：`xmlns` の URL は、読み込みではない
  const bare = html.replace(/xmlns(?::\w+)?\s*=\s*(["'])[^"']*\1/gi, '');
  const text = visibleText(html);
  const css = styleText(html);
  const code = executedCode(html);
  // スライドの `data-slide-id` も、版をまたぐ安定した ID（`references/slides.md`）
  const ids = new Set([...html.matchAll(/\s(?:data-slide-id|id)\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1] as string));
  const checks: [boolean, string][] = [
    // 完全な文書
    [
      /^\s*<!doctype\s+html/i.test(html) && /<html[\s>]/i.test(html),
      '完全な HTML（<!doctype html> から）になっていない',
    ],
    // 要素が、意味ごとに分かれている
    [
      /<(?:main|section|article)\b/i.test(html) && /<h[12]\b/i.test(html),
      '読み物の骨組み（main・section・h1/h2）がない',
    ],
    [!/(?:<br\s*\/?>\s*){2,}/i.test(html), '段落を <br><br> で区切っている（<p> で分ける）'],
    [ids.size >= MIN_IDS, `主要な節・図・カードに、id を付けていない（${MIN_IDS} 個以上）`],
    // 文字は、本物のテキスト
    [!/\b(?:fillText|strokeText)\b/.test(html), '文字を <canvas> に描いている（選べず、コメントが付かない）'],
    [
      !/::?(?:before|after)[^{}]*\{[^}]*\bcontent\s*:\s*(["'])[^"']{2,}\1/i.test(css),
      '文字を CSS の ::before／::after の content で出している（選べず、コメントが付かない）',
    ],
    [text.length >= MIN_TEXT, `見える文字が少ない（${MIN_TEXT} 字未満：文字を画像などに逃がしていないか）`],
    // 外へ出ない・自己完結
    [
      !/\b(?:src|poster|srcset|action|data)\s*=\s*["']?\s*(?:https?:)?\/\//i.test(bare) &&
        !/\burl\(\s*["']?\s*(?:https?:)?\/\//i.test(bare) &&
        !/@import\b/i.test(bare) &&
        !/<link\b[^>]*\brel\s*=\s*["']?(?:stylesheet|preload|preconnect|dns-prefetch|modulepreload)/i.test(bare),
      '外のスクリプト・CSS・画像・フォント・CDN を読み込んでいる（CSP で止まる）',
    ],
    [
      ![
        ...bare.matchAll(
          /<(?:img|script|source|video|audio|iframe|embed|object)\b[^>]*\b(?:src|data)\s*=\s*["']?([^"'\s>]+)/gi,
        ),
      ].some((m) => !/^data:/i.test(m[1] as string)),
      '画像・スクリプトの src が data: でない（外・assets/ の参照は、枠の中では読めない）',
    ],
    [
      ![...bare.matchAll(/<a\b[^>]*\bhref\s*=\s*["']?([^"'\s>]+)/gi)].some((m) => !(m[1] as string).startsWith('#')),
      '外へのリンクがある（枠の中では、別のページへ移れない）',
    ],
    [
      Buffer.byteLength(html, 'utf8') <= HTML_BUDGET,
      `大きすぎる（${HTML_BUDGET / 1024}KB 以内を目安：巨大な base64 を埋めていないか）`,
    ],
    ...SANDBOX_RULES.map(({ name, re, surface }): [boolean, string] => [
      !re.test(surface === 'code' ? code : html),
      `隔離した枠で使えないものがある: ${name}`,
    ]),
    // 高さ・外観
    [
      !/\b(?:100d?vh|100svh|100lvh)\b|\bheight\s*:\s*100%/i.test(css),
      '100vh・100dvh・height:100% で、枠いっぱいに広げている（高さは中身で決まる）',
    ],
    [
      !/prefers-color-scheme/i.test(`${css}\n${code}`),
      'prefers-color-scheme を使っている（画面で選んだライト／ダークは、反映されない：橋の色変数・data-theme・light-dark() を使う）',
    ],
  ];
  return checks;
}
