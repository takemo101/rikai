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

// 隔離した枠の中でできないこと（SKILL.md の「守ること」）。`<script>` の中だけでなく、文書全体を見る
const SANDBOX_RULES: [string, RegExp][] = [
  ['<form>', /<form\b/i],
  ['alert・confirm・prompt', /\b(?:alert|confirm|prompt)\s*\(/],
  ['localStorage・Cookie', /\b(?:localStorage|sessionStorage)\b|document\.cookie/],
  ['eval', /\beval\s*\(|new\s+Function\b/],
  ['外への通信の API', /\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon)\b/],
  ['別のページへの移動・ポップアップ', /window\.open\b|\blocation\s*(?:\.\s*(?:href|assign|replace)\s*)?=[^=]/],
  ['秘密の入力欄', /type\s*=\s*["']?password/i],
];

/**
 * HTML 1 つの、規則の検査。`[通ったか, 落ちた理由]` の一覧（理由は、作り物の資料についての短い文）。
 * 要素・本物のテキスト・外へ出ない・自己完結・サイズ・高さ・外観
 */
export function htmlPageChecks(html: string): [boolean, string][] {
  // 外の資源：`xmlns` の URL は、読み込みではない
  const bare = html.replace(/xmlns(?::\w+)?\s*=\s*(["'])[^"']*\1/gi, '');
  const text = visibleText(html);
  const styles = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map((m) => m[1] as string).join('\n');
  const ids = new Set([...html.matchAll(/\sid\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1] as string));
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
      !/::?(?:before|after)[^{}]*\{[^}]*\bcontent\s*:\s*(["'])[^"']{2,}\1/i.test(styles),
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
    ...SANDBOX_RULES.map(([name, re]): [boolean, string] => [
      !re.test(html),
      `隔離した枠で使えないものがある: ${name}`,
    ]),
    // 高さ・外観
    [
      !/\b(?:100d?vh|100svh|100lvh)\b|\bheight\s*:\s*100%/i.test(html),
      '100vh・100dvh・height:100% で、枠いっぱいに広げている（高さは中身で決まる）',
    ],
    [
      !/prefers-color-scheme/i.test(html),
      'prefers-color-scheme を使っている（画面で選んだライト／ダークは、反映されない：橋の色変数・data-theme・light-dark() を使う）',
    ],
  ];
  return checks;
}
