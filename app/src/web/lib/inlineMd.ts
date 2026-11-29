// 人（利用者）のコメント本文の、inline だけの Markdown（F67）：`**太字**`・`*斜体*`・`` `code` ``・`~~取り消し~~`・`[リンク](https://…)`・裸の URL。
// **ブロック構文（見出し・箇条書き・コードブロック・引用・表）は、描かない**（文字のまま）。HTML は、解釈しない（SPEC N3）：
// 文字列から HTML は作らない。ここは、**木（`Inline[]`）を返すだけの純粋関数**で、描く側（`panel/InlineText.tsx`）が、決まった要素
// （`strong`・`em`・`del`・`code`・`a`）と、**文字（React が、エスケープして出す）**だけを作る。`innerHTML`・`dangerouslySetInnerHTML` は、使わない。
// - リンクは、`http:`・`https:`・`mailto:` だけ（それ以外は、リンクにせず、文字のまま）。
// - 暴走しない：本文が `INLINE_MD_MAX` 字を超えるときは、全体を文字のまま。入れ子は `MAX_DEPTH` まで（それより深いものは、文字のまま）。
//   印は 1 行の中だけ（改行をまたがない）。閉じていない印は、文字のまま。保存する本文・AI に届く本文は、元の文字のまま（これは、表示だけ）。

export type Inline =
  | string
  | { t: 'strong' | 'em' | 'del'; kids: Inline[] }
  | { t: 'code'; text: string }
  | { t: 'a'; href: string; kids: Inline[] };

/** これより長い本文は、変換しない（計算量の上限） */
export const INLINE_MD_MAX = 5000;
/** 太字・斜体・取り消し・リンクの、入れ子の深さの上限 */
const MAX_DEPTH = 3;

/** 許す URL の形：先頭が `http://`・`https://`・`mailto:`。空白・制御文字・`<>()`・バッククォートを含まない */
const SAFE_URL = /^(?:https?:\/\/|mailto:)[^\s<>()`]+$/i;
/** 裸の URL：ASCII の URL の文字だけ（全角の文字・空白・`<>"` で止まる） */
const BARE_URL = /^https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/i;
/** 次の、印の候補（`` ` ``・`*`・`~`・`[`・URL の始まり） */
const NEXT_MARK = /[`*~[]|https?:\/\//gi;

const isSpace = (c: string | undefined): boolean => c === undefined || /\s/.test(c);
const isAlnum = (c: string | undefined): boolean => c !== undefined && /[A-Za-z0-9]/.test(c);

/** URL として使えるか（スキームの検査。リンクにする前に、必ず通す） */
export function safeHref(raw: string): boolean {
  if (!SAFE_URL.test(raw) || [...raw].some((ch) => ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f)) return false;
  try {
    const p = new URL(raw).protocol;
    return p === 'http:' || p === 'https:' || p === 'mailto:';
  } catch {
    return false;
  }
}

/** コード（`` `…` ``）の範囲：同じ長さのバッククォートで、同じ行の中で閉じるもの。印（`*` など）を探すときに、その中は飛ばす */
function codeSpans(s: string): { mask: Uint8Array; spans: Map<number, number> } {
  const mask = new Uint8Array(s.length);
  const spans = new Map<number, number>(); // 開始 → 終わり（含まない）
  let i = 0;
  while (i < s.length) {
    if (s[i] !== '`') {
      i++;
      continue;
    }
    let n = 1;
    while (s[i + n] === '`') n++;
    let j = i + n;
    let end = -1;
    while (j < s.length && s[j] !== '\n') {
      if (s[j] === '`') {
        let m = 1;
        while (s[j + m] === '`') m++;
        if (m === n) {
          end = j + m;
          break;
        }
        j += m;
      } else j++;
    }
    // 中身が空（`` `` ``）・空白だけのものは、コードにしない
    if (end < 0 || s.slice(i + n, end - n).trim() === '') {
      i += n;
      continue;
    }
    spans.set(i, end);
    mask.fill(1, i, end);
    i = end;
  }
  return { mask, spans };
}

/** 本文を、inline の木にする。変換できない・危ういものは、文字のまま */
export function parseInline(src: string): Inline[] {
  if (src.length > INLINE_MD_MAX) return [src];
  const { mask, spans } = codeSpans(src);
  return parse(src, mask, spans, 0, src.length, 0, false);
}

/**
 * 区間 [from, to) の中で、`marker` の閉じを探す（コードの中・改行の先は、探さない）。`isClose` で、前後の文字の条件を足す。
 * 見つからなかったときは、探した終わりの位置を `fails` に覚える：それより前の、同じ印の開きは、探さず断る（閉じていない印が並んでも、全体で 1 度の走査）。
 * `fails` は、同じ `to` の呼び出しの中だけで共有する（`to` が違うと、閉じの有無が変わる）。
 */
function findClose(
  s: string,
  mask: Uint8Array,
  fails: Map<string, number>,
  marker: string,
  from: number,
  to: number,
  isClose: (j: number) => boolean,
): number {
  if (from < (fails.get(marker) ?? 0)) return -1;
  let j = from;
  for (; j + marker.length <= to; j++) {
    if (s[j] === '\n') break;
    if (mask[j]) continue;
    if (s.startsWith(marker, j) && isClose(j)) return j;
  }
  fails.set(marker, j);
  return -1;
}

function pushText(out: Inline[], text: string): void {
  if (!text) return;
  const last = out[out.length - 1];
  if (typeof last === 'string') out[out.length - 1] = last + text;
  else out.push(text);
}

function parse(
  s: string,
  mask: Uint8Array,
  spans: Map<number, number>,
  from: number,
  to: number,
  depth: number,
  inLink: boolean,
): Inline[] {
  const out: Inline[] = [];
  const fails = new Map<string, number>();
  if (depth > MAX_DEPTH) return [s.slice(from, to)];
  let i = from;
  const re = new RegExp(NEXT_MARK.source, 'gi');
  while (i < to) {
    re.lastIndex = i;
    const m = re.exec(s);
    if (!m || m.index >= to) {
      pushText(out, s.slice(i, to));
      break;
    }
    const k = m.index;
    pushText(out, s.slice(i, k));
    i = k;
    const c = s[k];

    // コード
    if (c === '`') {
      const end = spans.get(k);
      if (end !== undefined && end <= to) {
        let n = 1;
        while (s[k + n] === '`') n++;
        let body = s.slice(k + n, end - n);
        if (body.startsWith(' ') && body.endsWith(' ') && body.trim() !== '') body = body.slice(1, -1); // 前後に 1 つずつ空白があるときだけ、取り除く（CommonMark と同じ）
        out.push({ t: 'code', text: body });
        i = end;
        continue;
      }
      // 閉じていないバッククォートの列：そのまま文字（列の全体を 1 度で飛ばす）
      let n = 1;
      while (s[k + n] === '`') n++;
      pushText(out, s.slice(k, k + n));
      i = k + n;
      continue;
    }

    // 裸の URL（単語の途中からは、始めない）
    if (c === 'h' || c === 'H') {
      if (!inLink && !isAlnum(s[k - 1]) && !mask[k]) {
        const um = BARE_URL.exec(s.slice(k, to));
        if (um) {
          let url = um[0];
          // 文末の句読点・対応のない閉じ括弧は、URL に含めない
          for (;;) {
            const last = url[url.length - 1];
            if (last && /[.,;:!?'*]/.test(last)) url = url.slice(0, -1);
            else if (last === ')' && (url.match(/\(/g)?.length ?? 0) < (url.match(/\)/g)?.length ?? 0))
              url = url.slice(0, -1);
            else break;
          }
          if (/^https?:\/\/[^/?#]+/i.test(url) && safeHref(url)) {
            out.push({ t: 'a', href: url, kids: [url] });
            i = k + url.length;
            continue;
          }
        }
      }
      pushText(out, s.slice(k, k + 'http'.length));
      i = k + 4;
      continue;
    }

    // 太字・取り消し
    if ((c === '*' && s[k + 1] === '*') || (c === '~' && s[k + 1] === '~')) {
      const marker = c + c;
      const j = isSpace(s[k + 2])
        ? -1
        : findClose(s, mask, fails, marker, k + 2, to, (x) => x > k + 2 && !isSpace(s[x - 1]) && s[x + 2] !== c);
      if (j > k + 2) {
        out.push({
          t: c === '*' ? 'strong' : 'del',
          kids: parse(s, mask, spans, k + 2, j, depth + 1, inLink),
        });
        i = j + 2;
        continue;
      }
      pushText(out, marker);
      i = k + 2;
      continue;
    }

    // 斜体
    if (c === '*') {
      const j = isSpace(s[k + 1])
        ? -1
        : findClose(
            s,
            mask,
            fails,
            '*',
            k + 1,
            to,
            (x) => x > k + 1 && !isSpace(s[x - 1]) && s[x - 1] !== '*' && s[x + 1] !== '*',
          );
      if (j > k + 1) {
        out.push({ t: 'em', kids: parse(s, mask, spans, k + 1, j, depth + 1, inLink) });
        i = j + 1;
        continue;
      }
      pushText(out, '*');
      i = k + 1;
      continue;
    }

    // リンク：[文字](URL)。ラベルの中に、リンクは作らない
    if (c === '[') {
      const close = inLink ? -1 : findClose(s, mask, fails, ']', k + 1, to, () => true);
      if (close > k + 1 && s[close + 1] === '(') {
        const end = s.indexOf(')', close + 2);
        if (end > 0 && end < to) {
          const href = s.slice(close + 2, end);
          if (safeHref(href)) {
            out.push({ t: 'a', href, kids: parse(s, mask, spans, k + 1, close, depth + 1, true) });
            i = end + 1;
            continue;
          }
        }
      }
      pushText(out, '[');
      i = k + 1;
      continue;
    }

    // 片方だけの `~`・手がかりのない候補：1 文字を文字として進める
    pushText(out, c ?? '');
    i = k + 1;
  }
  return out;
}
