// AI 向け：Submit された round を読む（peek・poll）、返信・新版・子ページを反映する（cmdApply）、状態を返す（status）、待ち続ける（watch）。標準出力には書かない：値を返す（出すのは cli/main.ts）。
// プロジェクトは、createAgent(store) の引数で渡す（モジュールの状態を持たない）。
import fs from 'node:fs';
import path from 'node:path';
import { PAGE_HTML_MAX } from '../shared/htmlpage-bridge'; // HTML のページの、1 版の大きさの上限（UTF-8 のバイト数）
import { type Progress, progressOf } from '../shared/progress'; // 画面と同じ数え方（理解の進み具合）
import type {
  Anchor,
  Ask,
  FeedbackItem,
  FollowOut,
  Message,
  Meta,
  PageKind,
  Round,
  RoundItem,
  Thread,
  ThreadsFile,
  Where,
} from '../shared/types';
import { type DocIndex, parseDoc, whereOf } from '../shared/where';
import { type HtmlIndex, hasSlideSection, indexHtml, whereOfHtml } from '../shared/where-html';
import { normAnchor, normSlide } from './anchor';
import { normAsk } from './ask';
import { followOut, newBudget, type PlainDoc, plainDocFrom, plainDocOf } from './follow';
import { countUnsent, isSupported, nextId, SLUG_RE, type Store, schemaOf, topicTitle } from './store';
import { HttpError, now, readJSON, sleep } from './util';
import type { Written } from './written';

/** peek の結果。status は、feedback（届いている）・closed（終了）・none（まだ）。round のレコードの status（pending / handled）とは別の語 */
export type PeekResult =
  | (Omit<Round, 'status' | 'items'> & { status: 'feedback'; items: FeedbackItem[]; nextStep: string })
  | { status: 'closed'; unsent: number }
  | { status: 'none'; message: string; unsent: number };

type Feedback = Extract<PeekResult, { status: 'feedback' }>;

/**
 * watch が、1 行ずつ出す出来事。`event` で分かれる（poll の `status` と同じ位置・同じ語）。
 * feedback・closed は、poll が出す形から `status` を除いて、`event` を足したもの。timeout は `event` だけ
 */
export type WatchEvent =
  | (Omit<Feedback, 'status'> & { event: 'feedback' })
  | { event: 'closed'; unsent: number }
  | { event: 'timeout' };

/** poll の結果：peek と同じ（届いた・終了・まだ）か、待ち切れた（timeout） */
export type PollResult = PeekResult | { status: 'timeout' };

/** status の 1 件（トピックごと）。読めない形のトピックは、題と版だけ */
export type TopicStatus =
  | { topic: string; title: string; unsupported: true; schema: unknown }
  | {
      topic: string;
      title: string;
      closed: boolean;
      pendingRounds: number[];
      unsentInBrowser: number;
      progress: Progress;
      pages: Record<string, { title: string; parent: string | null; versions: number; file: string; kind?: 'html' }>;
    };

/** poll・watch の、待つ最長の秒数の既定（12 時間） */
export const WAIT_TIMEOUT_SEC = 43200;

const POLL_NEXT_STEP =
  'コメントごとに返信し、rikai apply で反映する。Claude Code は、そのあと、もう一度 rikai poll をバックグラウンドで起動する';
// watch は、動いたまま、次の「AI に送る」を待つ。起動し直さない。未処理の round が複数あるときは、1 つずつ、round を指定して処理する
const WATCH_NEXT_STEP =
  'コメントごとに返信し、rikai apply で反映する（入力の round に、この round の番号を指定する）。rikai watch は動いたまま次を待つので、起動し直さない';

/** watch の引数 */
export interface WatchOptions {
  /** 起動から、この秒数がたつと、timeout を出して終わる */
  timeoutSec: number;
  /** 確認の間隔（ミリ秒。既定 500。poll と同じ。試験のために短くできる） */
  intervalMs?: number;
}

export interface ApplyResult {
  ok: true;
  handledRounds: number[];
  newPages: string[];
  revised: Record<string, number>;
  repliedThreads: string[];
  newThreads: string[];
  unansweredThreads?: string[];
  /** 資料を直したページの、位置が変わったコメント（F70）：そのまま見つからないもの（解決済みは除く）。`state`＝moved（自動で付け替わる）・review（要確認）・orphan（見つからない）。なければ省く */
  follow?: { thread: string; page: string; state: FollowOut['state']; reason: string; score: number }[];
  warning?: string;
}

// apply の入力は、AI が書く JSON。境界（applyChanges の検査）で、一度だけ型を確かめる：以降は、検査済みの形（下の 4 つ）だけを使う
type Loose = Record<string, unknown>;
interface NewPage {
  id: string;
  title: string;
  /** ページの種類（`html` を渡したときだけ `html`。`markdown` と排他） */
  kind: PageKind;
  /** 資料の本文：`kind` が `md` なら Markdown・`html` なら HTML */
  body: string;
  parent: string;
}
interface Revision {
  page: string;
  /** 資料の新しい版の全文：ページの種類（`meta.pages[page].kind`）に合う形（Markdown か HTML） */
  body: string;
  title: string | null;
}
interface Reply {
  thread: string;
  body: string;
  page: string | null;
  ask: Ask | null;
}
interface NewThread {
  page: string;
  body: string;
  link: string | null;
  anchor: Anchor | null;
  ask: Ask | null;
}

const isObj = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 配列の項目（pages など）。null・省略は「なし」。配列でないもの・オブジェクトでない項目は、断る（黙って空にすると、返信が失われる）。断った項目は null（添字を保つ） */
function itemsOf(v: unknown, key: string, errs: string[]): (Loose | null)[] {
  if (v == null) return [];
  if (!Array.isArray(v)) {
    errs.push(`${key} は配列で指定してください`);
    return [];
  }
  return v.map((x, i) => {
    if (isObj(x)) return x;
    errs.push(`${key}[${i}] はオブジェクトで指定してください`);
    return null;
  });
}

/** 文字列の項目。省略（null）は ''（空かどうかは、呼ぶ側が断る）。文字列でない値は、断って undefined */
function textOf(o: Loose, key: string, w: string, errs: string[]): string | undefined {
  const v = o[key];
  if (v == null) return '';
  if (typeof v === 'string') return v;
  errs.push(`${w}.${key} は文字列で指定してください`);
  return undefined;
}

/**
 * 資料の本文の項目：`markdown`（Markdown）か `html`（完全な HTML のページ）の、**どちらか 1 つ**（両方は断る）。
 * `want`：渡す先のページの種類（既存のページの新しい版。種類は、作ったときに決まり、変えない：合わないものは断る）。新しいページ（null）は、渡した項目で決まる（どちらもなければ Markdown：従来の「markdown が空」）。
 * HTML は、1 版 `PAGE_HTML_MAX`（UTF-8 のバイト数）まで。誤りは `errs` に集める（呼ぶ側が、まとめて 400）
 */
function bodyOf(o: Loose, w: string, want: PageKind | null, errs: string[]): { kind: PageKind; body: string } {
  const hasMd = o.markdown != null;
  const hasHtml = o.html != null;
  const kind: PageKind = want ?? (hasHtml ? 'html' : 'md');
  if (hasMd && hasHtml) {
    errs.push(`${w} は、markdown と html の、どちらか 1 つだけ指定してください`);
    return { kind, body: '' };
  }
  const key = kind === 'html' ? 'html' : 'markdown';
  const wrong = kind === 'html' ? 'markdown' : 'html';
  if (o[wrong] != null) {
    errs.push(
      `${w}.${wrong} は渡せません。このページは ${kind === 'html' ? 'HTML' : 'Markdown'} のページです。${key} で渡してください`,
    );
    return { kind, body: '' };
  }
  const body = textOf(o, key, w, errs);
  if (body !== undefined && !body.trim()) errs.push(`${w}.${key} が空`);
  else if (kind === 'html' && body !== undefined && Buffer.byteLength(body, 'utf8') > PAGE_HTML_MAX)
    errs.push(`${w}.html が大きすぎます（1 つの版は ${PAGE_HTML_MAX / 1024 / 1024}MB まで）`);
  return { kind, body: body ?? '' };
}

/** AI 向けの操作（createAgent が返す） */
export interface Agent {
  listRounds(slug: string): Round[];
  peek(slug: string): PeekResult;
  cmdApply(slug: string, payload: unknown): ApplyResult;
  /** 待つ最長の秒数（`timeoutSec`）まで、Submit を待つ。届いた・終了なら、すぐ返す */
  poll(slug: string, timeoutSec: number): Promise<PollResult>;
  /** 指定したトピック（なければ全トピック）の状態 */
  status(slug?: string): TopicStatus[];
  /** 存在しないトピックは、すぐ投げる（返す列を回し始める前に）。列は、closed か timeout で終わる */
  watch(slug: string, opts: WatchOptions): AsyncGenerator<WatchEvent>;
}

export function createAgent(store: Store): Agent {
  const { tdir, pageFileOf, mutate, loadMeta, loadThreads, listTopics } = store;

  function listRounds(slug: string): Round[] {
    const dir = path.join(tdir(slug), 'rounds');
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => /^\d+\.json$/.test(f))
      .sort()
      .map((f) => readJSON<Round | null>(path.join(dir, f), null))
      .filter((r): r is Round => !!r);
  }

  // 出力にだけ付ける位置の手がかり（`where`）と、近い文の探し直しの結果（`follow`。F70）。保存した round・threads.json は、変えない。
  // `where`：コメントを付けた版の vN.md（HTML のページは vN.html。`shared/where-html.ts`）を読む（ページ・版ごとに 1 回だけ解析する）。blockId・blockTag は、保存した round にはないので、スレッドのアンカーから取る。
  // HTML のページ：引用（`quote`）か要素（`sel`）に当たる、`vN.html` の行。見つからない・決められなければ、出さない（嘘の位置を出さない）。`frameMeta.pick.text`（枠の自己申告）は、
  // `sel` が決めた要素を確かめる手がかりにだけ使う。**HTML のページには `follow` を出さない**（サーバーが読む文字は、ブラウザが描く文字と一致しない）。
  // `follow`：最新版の資料で、引用がそのままでは見つからないものだけ（見つかるものには、付けない）。コメントを付けた版が最新版なら、探さない（付けた版の本文には、必ずある）。
  // `reanchored`：利用者が、別の文に付け直したコメント（付け直す前の引用と版）。
  function withWhere(slug: string, items: RoundItem[], pages: Round['pages']): FeedbackItem[] {
    const meta = loadMeta(slug);
    // ID → スレッド（1 度だけ作る）。壊れたデータで ID が重複していれば、先頭を使う
    const threadById = new Map<string, Thread>();
    for (const t of loadThreads(slug).threads) if (!threadById.has(t.id)) threadById.set(t.id, t);
    const sources = new Map<string, string | null>();
    const sourceOf = (page: string, version: number): string | null => {
      const key = `${page}@${version}`;
      if (!sources.has(key)) {
        let text: string | null = null;
        try {
          text = fs.readFileSync(pageFileOf(meta, page, version), 'utf8');
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; // 版のファイルがない：where を出さない（ほかの失敗は、握り潰さない）
        }
        sources.set(key, text);
      }
      return sources.get(key) ?? null;
    };
    const docs = new Map<string, DocIndex | null>();
    const docOf = (page: string, version: number): DocIndex | null => {
      const key = `${page}@${version}`;
      if (!docs.has(key)) {
        const md = sourceOf(page, version);
        docs.set(key, md === null ? null : parseDoc(md));
      }
      return docs.get(key) ?? null;
    };
    const htmls = new Map<string, HtmlIndex | null>();
    const htmlOf = (page: string, version: number): HtmlIndex | null => {
      const key = `${page}@${version}`;
      if (!htmls.has(key)) {
        const src = sourceOf(page, version);
        htmls.set(key, src === null ? null : indexHtml(src));
      }
      return htmls.get(key) ?? null;
    };
    const plains = new Map<DocIndex, PlainDoc>();
    const budget = newBudget();
    return items.map((it): FeedbackItem => {
      if (!it.anchor) return { ...it, anchor: null };
      const thread = threadById.get(it.thread);
      const html = pages[it.page]?.kind === 'html';
      // 送ったあとに、付け直された（位置を付けた版が、round の記録と違う）：記録の位置は、いまの位置ではない。where・follow は、出さない（嘘の位置を出さない）
      const current = !thread || thread.version === it.createdOnVersion;
      const full: Partial<Anchor> = thread?.anchor ?? it.anchor;
      let where: Where | null = null;
      if (current && html) {
        const idx = htmlOf(it.page, it.createdOnVersion);
        // 枠が申告した、選んだ要素の文字：`sel` が決めた要素の確かめにだけ使う
        const picks = [...it.history, ...it.new].flatMap((m) =>
          m.frameMeta?.pick && m.frameMeta.pick.selector === full.sel ? [m.frameMeta.pick.text] : [],
        );
        where = idx ? whereOfHtml(idx, full, it.createdOnVersion, picks) : null;
      } else if (current) {
        const doc = docOf(it.page, it.createdOnVersion);
        where = doc ? whereOf(doc, full, it.createdOnVersion) : null;
      }
      let follow: FollowOut | null = null;
      if (current && !html && full.quote && it.latestVersion > it.createdOnVersion) {
        const latest = docOf(it.page, it.latestVersion);
        if (latest) {
          if (!plains.has(latest)) plains.set(latest, plainDocFrom(latest));
          follow = followOut(plains.get(latest) as PlainDoc, full as Anchor, budget);
        }
      }
      const re = thread?.reanchor;
      return {
        ...it,
        anchor: {
          ...it.anchor,
          ...(where ? { where } : {}),
          ...(follow ? { follow } : {}),
          ...(re ? { reanchored: { fromVersion: re.fromVersion, quote: re.from.quote } } : {}),
        },
      };
    });
  }

  // 届いた round を、出す形にする。poll・pull・watch が共有する（nextStep だけ、待ち方で違う）
  function feedbackOf(slug: string, r: Round, nextStep: string): Feedback {
    return { ...r, items: withWhere(slug, r.items, r.pages), status: 'feedback', nextStep };
  }

  // Submit されたものがあるか。poll（待つ）と pull（待たない）が共有する。
  // 出力の status（feedback / closed / none）は、round のレコードの status（pending / handled）とは別の語なので、必ずレコードの後に置く
  function peek(slug: string): PeekResult {
    const meta = loadMeta(slug);
    const pend = listRounds(slug).find((r) => r.status === 'pending');
    if (pend) return feedbackOf(slug, pend, POLL_NEXT_STEP);
    if (meta.closed) return { status: 'closed', unsent: countUnsent(loadThreads(slug)) };
    return {
      status: 'none',
      message: 'まだ Submit されたコメントはありません',
      unsent: countUnsent(loadThreads(slug)),
    };
  }

  // 書き込みは、mutate が渡す written を通す（保存の失敗も含め、失敗したら、mutate が、すべて戻す）
  function cmdApply(slug: string, payload: unknown): ApplyResult {
    return mutate(slug, (meta, th, written) => applyChanges(slug, payload, meta, th, written));
  }

  // 検査（すべての誤りを集めて、あれば、何も書かずに 400）→ 書き込み。書き込みは、written を通す。ロックの下（mutate の中）で呼ぶ
  function applyChanges(slug: string, payload: unknown, meta: Meta, th: ThreadsFile, written: Written): ApplyResult {
    if (payload != null && !isObj(payload)) throw new HttpError(400, '入力は JSON のオブジェクトで指定してください');
    const P: Loose = payload ?? {};
    const errs: string[] = [];
    const known = new Set(Object.keys(meta.pages));
    const created = new Set<string>();
    const hasPage = (id: string) => known.has(id) || created.has(id);

    const newPages: NewPage[] = [];
    itemsOf(P.pages, 'pages', errs).forEach((p, i) => {
      if (!p) return;
      const w = `pages[${i}]`;
      const id = typeof p.id === 'string' ? p.id : '';
      if (!SLUG_RE.test(id)) errs.push(`${w}.id は英小文字・数字・ハイフン`);
      else if (hasPage(id)) errs.push(`${w}.id が既存: ${id}`);
      const title = textOf(p, 'title', w, errs);
      if (title !== undefined && !title.trim()) errs.push(`${w}.title が空`);
      const { kind, body } = bodyOf(p, w, null, errs);
      const rawParent = p.parent || 'root';
      const parent = typeof rawParent === 'string' ? rawParent : null;
      if (parent === null || !hasPage(parent)) errs.push(`${w}.parent が存在しない: ${rawParent}`);
      if (SLUG_RE.test(id)) created.add(id);
      newPages.push({ id, title: (title ?? '').trim(), kind, body, parent: parent ?? 'root' });
    });

    const revised: Record<string, number> = {};
    const revisions: Revision[] = [];
    itemsOf(P.revisions, 'revisions', errs).forEach((r, i) => {
      if (!r) return;
      const w = `revisions[${i}]`;
      const page = typeof r.page === 'string' ? r.page : '';
      if (!known.has(page)) errs.push(`${w}.page が既存ページではない: ${r.page}`);
      else if (revised[page]) errs.push(`${w}.page を1回の apply で2回直せない: ${r.page}`);
      else revised[page] = (meta.pages[page]?.versions ?? 0) + 1;
      const { body } = bodyOf(r, w, known.has(page) ? (meta.pages[page]?.kind ?? 'md') : null, errs);
      const title = textOf(r, 'title', w, errs);
      revisions.push({ page, body, title: title ? title.trim() : null });
    });

    const replies: Reply[] = [];
    itemsOf(P.replies, 'replies', errs).forEach((r, i) => {
      if (!r) return;
      const w = `replies[${i}]`;
      const thread = typeof r.thread === 'string' ? r.thread : '';
      if (!th.threads.some((t) => t.id === thread)) errs.push(`${w}.thread が存在しない: ${r.thread}`);
      const body = textOf(r, 'body', w, errs);
      if (body !== undefined && !body.trim()) errs.push(`${w}.body が空`);
      if (r.page != null && !(typeof r.page === 'string' && hasPage(r.page)))
        errs.push(`${w}.page が存在しない: ${r.page}`);
      replies.push({
        thread,
        body: body ?? '',
        page: typeof r.page === 'string' && r.page ? r.page : null,
        ask: normAsk(r.ask, w, errs),
      });
    });
    // スライド全体を指す位置（確認問題：F73）：`{ id }`。HTML のページの、この apply のあとの最新の版にある `section.slide` の `id` だけ（自動の ID `a-…` は、ソースにないので、確かめられない：通す）
    const slideIndex = new Map<string, HtmlIndex | null>();
    const slideSource = (page: string): string | null => {
      const rev = revisions.find((x) => x.page === page);
      if (rev) return rev.body;
      const created = newPages.find((x) => x.id === page);
      if (created) return created.body;
      try {
        return fs.readFileSync(pageFileOf(meta, page, meta.pages[page]?.versions ?? 1), 'utf8');
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
        return null;
      }
    };
    const slideErrors = (raw: unknown, page: string, w: string): void => {
      if (!isObj(raw)) {
        errs.push(`${w} はオブジェクトで指定してください`);
        return;
      }
      const slide = normSlide(raw);
      if (!slide) {
        errs.push(`${w}.id が不正です（英数字で始まる、64 字までの識別子。スライドの data-slide-id か id）`);
        return;
      }
      const kind = newPages.find((x) => x.id === page)?.kind ?? meta.pages[page]?.kind ?? 'md';
      if (!hasPage(page)) return; // page の誤りは、別に出す
      if (kind !== 'html') {
        errs.push(`${w} は、HTML のページにだけ付けられます（${page} は Markdown のページです）`);
        return;
      }
      if (slide.id.startsWith('a-')) return;
      if (!slideIndex.has(page)) {
        const src = slideSource(page);
        slideIndex.set(page, src === null ? null : indexHtml(src));
      }
      const idx = slideIndex.get(page);
      if (idx && !hasSlideSection(idx, slide.id))
        errs.push(`${w}.id が存在しない: ${slide.id}（このページの section.slide の data-slide-id か id）`);
    };
    const newThreads: NewThread[] = [];
    itemsOf(P.threads, 'threads', errs).forEach((r, i) => {
      if (!r) return;
      const w = `threads[${i}]`;
      const page = typeof r.page === 'string' ? r.page : '';
      if (!hasPage(page)) errs.push(`${w}.page が存在しない: ${r.page}`);
      const body = textOf(r, 'body', w, errs);
      if (body !== undefined && !body.trim()) errs.push(`${w}.body が空`);
      if (r.link != null && !(typeof r.link === 'string' && hasPage(r.link)))
        errs.push(`${w}.link が存在しない: ${r.link}`);
      if (r.anchor != null && !isObj(r.anchor)) errs.push(`${w}.anchor はオブジェクトで指定してください`);
      else if (r.anchor?.slide != null) slideErrors(r.anchor.slide, page, `${w}.anchor.slide`);
      newThreads.push({
        page,
        body: body ?? '',
        link: typeof r.link === 'string' && r.link ? r.link : null,
        anchor: normAnchor(r.anchor),
        ask: normAsk(r.ask, w, errs),
      });
    });

    const pendingRounds = listRounds(slug).filter((r) => r.status === 'pending');
    let handle = pendingRounds;
    if (P.round != null) {
      handle = pendingRounds.filter((r) => r.round === Number(P.round));
      if (!handle.length) errs.push(`round ${P.round} は未処理ではありません`);
    } else if (pendingRounds.length > 1) {
      // poll・pull が出すのは、いちばん古い round だけ。省略して全部を処理済みにすると、読んでいない round の発言に、返信せずに済ませてしまう
      errs.push(
        `未処理の round が複数あります（${pendingRounds.map((r) => r.round).join('・')}）。poll・pull が出すのは、いちばん古い round だけです。読んだ round を、round に指定して、1 つずつ処理してください`,
      );
    }
    if (errs.length) throw new HttpError(400, errs.join('\n'));

    // ここから書き込み
    for (const p of newPages) {
      written.makeDir(path.join(tdir(slug), 'pages', p.id));
      meta.pages[p.id] = {
        title: p.title,
        parent: p.parent,
        versions: 1,
        createdAt: now(),
        ...(p.kind === 'html' ? { kind: 'html' as const } : {}),
      };
      written.save(pageFileOf(meta, p.id, 1), p.body);
    }
    for (const r of revisions) {
      const pg = meta.pages[r.page];
      if (!pg) continue; // 検証済み（known にある）ので、ここには来ない
      pg.versions += 1;
      if (r.title) pg.title = r.title;
      written.save(pageFileOf(meta, r.page, pg.versions), r.body);
    }
    const replied: string[] = [];
    for (const r of replies) {
      const t = th.threads.find((x) => x.id === r.thread);
      if (!t) continue; // 検証済み
      const msg: Message = {
        id: nextId(th, 'm'),
        author: 'ai',
        kind: 'reply',
        at: now(),
        text: r.body,
        sent: true,
        ...(r.ask ? { ask: r.ask } : {}),
        ...(r.page ? { page: r.page } : {}),
        ...(revised[t.page] ? { revision: revised[t.page] } : {}),
      };
      t.messages.push(msg);
      replied.push(t.id);
    }
    const started: string[] = [];
    for (const r of newThreads) {
      const pg = meta.pages[r.page] || { versions: 1 };
      const t: Thread = {
        id: nextId(th, 't'),
        page: r.page,
        version: pg.versions,
        anchor: r.anchor,
        resolved: false,
        resolveSent: true,
        createdAt: now(),
        origin: 'ai',
        messages: [
          {
            id: nextId(th, 'm'),
            author: 'ai',
            kind: 'reply',
            at: now(),
            text: r.body,
            sent: true,
            ...(r.ask ? { ask: r.ask } : {}),
            ...(r.link ? { page: r.link } : {}),
          },
        ],
      };
      th.threads.push(t);
      started.push(t.id);
    }
    const handledNos = handle.map((r) => r.round);
    const unanswered: string[] = [];
    for (const r of handle) {
      r.status = 'handled';
      r.handledAt = now();
      written.saveJson(path.join(tdir(slug), 'rounds', `${String(r.round).padStart(3, '0')}.json`), r);
      // 返信が要るのは、新しい発言があるとき、または再開されたとき（「解決」だけの通知には、返信しなくてよい）
      for (const it of r.items)
        if (!replied.includes(it.thread) && (it.new.length || it.userMarked === 'reopened')) unanswered.push(it.thread);
    }
    meta.pending = (meta.pending || []).filter((n) => !handledNos.includes(n));
    // 資料を直したページの、位置が変わったコメント（F70）：新しい版の本文で、引用がそのままでは見つからないもの（解決済みは除く）。AI が、次の返信で、位置を確かめられるように
    const followed: NonNullable<ApplyResult['follow']> = [];
    const budget = newBudget();
    for (const r of revisions) {
      const pg = meta.pages[r.page];
      const doc = pg && pg.kind !== 'html' ? plainDocOf(r.body) : null; // HTML のページの `follow` は、出さない（サーバーの文字は、ブラウザが描く文字と一致しない。画面で見る）
      if (!pg || !doc) continue;
      for (const t of th.threads) {
        if (t.page !== r.page || t.resolved || !t.anchor?.quote || t.version >= pg.versions) continue;
        const f = followOut(doc, t.anchor, budget);
        if (f) followed.push({ thread: t.id, page: r.page, state: f.state, reason: f.reason, score: f.score });
      }
    }
    return {
      ok: true,
      handledRounds: handledNos,
      newPages: [...created],
      revised,
      repliedThreads: replied,
      newThreads: started,
      ...(followed.length ? { follow: followed } : {}),
      ...(unanswered.length ? { unansweredThreads: unanswered, warning: '返信していないスレッドがあります' } : {}),
    };
  }

  // ---------------------------------------------------------------- 待つ・状態を返す（CLI の poll / status が出す）

  async function poll(slug: string, timeoutSec: number): Promise<PollResult> {
    const deadline = Date.now() + timeoutSec * 1000;
    for (;;) {
      const r = peek(slug);
      if (r.status !== 'none') return r;
      if (Date.now() > deadline) return { status: 'timeout' };
      await sleep(500);
    }
  }

  // 連続して待つ版（`rikai watch`）。「AI に送る」が押されるたびに、feedback を 1 件ずつ出し続ける。
  // round は、apply が済むまで pending のまま残る（poll し直しても、同じものが出る）：この列は、同じ round を、2 回出さない（出したものを覚える）。
  // 起動の時点で、すでに pending の round があれば、最初に出す（古い順。取りこぼさない：列を作り直せば、apply 前の round は、また出る）。
  // closed は、poll と同じく、未処理の round がないときだけ（返信が済んでから）出す
  function watch(slug: string, opts: WatchOptions): AsyncGenerator<WatchEvent> {
    loadMeta(slug);
    return watchEvents(slug, opts);
  }

  async function* watchEvents(slug: string, opts: WatchOptions): AsyncGenerator<WatchEvent> {
    const deadline = Date.now() + opts.timeoutSec * 1000;
    const emitted = new Set<number>();
    for (;;) {
      // meta を、round より先に読む：閉じているのを見てから round を読めば、終了の前に送られた round を取りこぼさない（終了のあとの Submit は、断られる）
      const meta = loadMeta(slug);
      const pending = listRounds(slug).filter((r) => r.status === 'pending');
      for (const r of pending) {
        if (emitted.has(r.round)) continue;
        emitted.add(r.round);
        const { status: _status, ...rest } = feedbackOf(slug, r, WATCH_NEXT_STEP);
        yield { event: 'feedback', ...rest };
      }
      if (!pending.length && meta.closed) {
        yield { event: 'closed', unsent: countUnsent(loadThreads(slug)) };
        return;
      }
      if (Date.now() > deadline) {
        yield { event: 'timeout' };
        return;
      }
      await sleep(opts.intervalMs ?? 500);
    }
  }

  function status(slug?: string): TopicStatus[] {
    const topics = slug ? [loadMeta(slug)] : listTopics();
    return topics.map((m): TopicStatus => {
      if (!isSupported(m)) return { topic: m.slug, title: topicTitle(m), unsupported: true, schema: schemaOf(m) };
      const th = loadThreads(m.slug);
      return {
        topic: m.slug,
        title: m.title,
        closed: !!m.closed,
        pendingRounds: m.pending || [],
        unsentInBrowser: countUnsent(th),
        progress: progressOf(th.threads),
        pages: Object.fromEntries(
          Object.entries(m.pages).map(([id, p]) => [
            id,
            {
              title: p.title,
              parent: p.parent,
              versions: p.versions,
              file: pageFileOf(m, id, p.versions),
              ...(p.kind === 'html' ? { kind: 'html' as const } : {}),
            },
          ]),
        ),
      };
    });
  }

  return { listRounds, peek, poll, cmdApply, status, watch };
}
