// AI 向け：Submit された round を読む（peek・cmdPoll・cmdPull）、返信・新版・子ページを反映する（cmdApply）、状態を出す（cmdStatus）。
// プロジェクトは、createAgent(store) の引数で渡す（モジュールの状態を持たない）。
import fs from 'node:fs';
import path from 'node:path';
import { progressOf } from '../shared/progress'; // 画面と同じ数え方（理解の進み具合）
import type { Anchor, Ask, FeedbackItem, FollowOut, Message, Round, RoundItem, Thread } from '../shared/types';
import { type DocIndex, parseDoc, whereOf } from '../shared/where';
import { normAnchor } from './anchor';
import { normAsk } from './ask';
import { followOut, newBudget, type PlainDoc, plainDocFrom, plainDocOf } from './follow';
import { isSupported, SLUG_RE, type Store, schemaOf, topicTitle } from './store';
import { HttpError, now, out, readJSON, sleep, writeJSON } from './util';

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

/** poll の引数（CLI の --timeout 秒） */
export interface PollFlags {
  timeout?: unknown;
}

// apply の入力は、AI が書く JSON。形は検査してから使うので、ここでは緩く持つ
type Loose = Record<string, unknown>;
// 検査したあとの ask（normAsk の結果）を持つ、入力の 1 件
type WithAsk = Loose & { ask: Ask | null };
const asArr = (v: unknown): Loose[] => (Array.isArray(v) ? (v as Loose[]) : []);

/** AI 向けの操作（createAgent が返す） */
export interface Agent {
  listRounds(slug: string): Round[];
  peek(slug: string): PeekResult;
  cmdApply(slug: string, payload: unknown): ApplyResult;
  cmdPoll(slug: string, flags: PollFlags): Promise<void>;
  cmdPull(slug: string): void;
  cmdStatus(slug?: string): void;
  /** 存在しないトピックは、すぐ投げる（返す列を回し始める前に）。列は、closed か timeout で終わる */
  watch(slug: string, opts: WatchOptions): AsyncGenerator<WatchEvent>;
}

export function createAgent(store: Store): Agent {
  const { tdir, pageFile, mutate, nextId, loadMeta, loadThreads, listTopics, countUnsent } = store;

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
  // `where`：コメントを付けた版の vN.md を読む（ページ・版ごとに 1 回だけ解析する）。blockId・blockTag は、保存した round にはないので、スレッドのアンカーから取る。
  // `follow`：最新版の資料で、引用がそのままでは見つからないものだけ（見つかるものには、付けない）。コメントを付けた版が最新版なら、探さない（付けた版の本文には、必ずある）。
  // `reanchored`：利用者が、別の文に付け直したコメント（付け直す前の引用と版）。
  function withWhere(slug: string, items: RoundItem[]): FeedbackItem[] {
    const threads = loadThreads(slug).threads;
    const docs = new Map<string, DocIndex | null>();
    const docOf = (page: string, version: number): DocIndex | null => {
      const key = `${page}@${version}`;
      if (!docs.has(key)) {
        let md: string | null = null;
        try {
          md = fs.readFileSync(pageFile(slug, page, version), 'utf8');
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; // 版のファイルがない：where を出さない（ほかの失敗は、握り潰さない）
        }
        docs.set(key, md === null ? null : parseDoc(md));
      }
      return docs.get(key) ?? null;
    };
    const plains = new Map<DocIndex, PlainDoc>();
    const budget = newBudget();
    return items.map((it): FeedbackItem => {
      if (!it.anchor) return { ...it, anchor: null };
      const thread = threads.find((t) => t.id === it.thread);
      // 送ったあとに、付け直された（位置を付けた版が、round の記録と違う）：記録の位置は、いまの位置ではない。where・follow は、出さない（嘘の位置を出さない）
      const current = !thread || thread.version === it.createdOnVersion;
      const full: Partial<Anchor> = thread?.anchor ?? it.anchor;
      const doc = current ? docOf(it.page, it.createdOnVersion) : null;
      const where = doc ? whereOf(doc, full, it.createdOnVersion) : null;
      let follow: FollowOut | null = null;
      if (current && full.quote && it.latestVersion > it.createdOnVersion) {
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
    return { ...r, items: withWhere(slug, r.items), status: 'feedback', nextStep };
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

  function cmdApply(slug: string, payload: unknown): ApplyResult {
    const P = (payload || {}) as Loose;
    return mutate(slug, (meta, th): ApplyResult => {
      const errs: string[] = [];
      const newPages = asArr(P.pages);
      const revisions = asArr(P.revisions);
      const replies = asArr(P.replies);
      const newThreads = asArr(P.threads);
      const known = new Set(Object.keys(meta.pages));
      const created = new Set<string>();
      const hasPage = (id: unknown) => known.has(id as string) || created.has(id as string);

      newPages.forEach((p, i) => {
        const w = `pages[${i}]`;
        if (!SLUG_RE.test(String(p.id || ''))) errs.push(`${w}.id は英小文字・数字・ハイフン`);
        else if (hasPage(p.id)) errs.push(`${w}.id が既存: ${p.id}`);
        if (!String(p.title || '').trim()) errs.push(`${w}.title が空`);
        if (!String(p.markdown || '').trim()) errs.push(`${w}.markdown が空`);
        const parent = p.parent || 'root';
        if (!hasPage(parent)) errs.push(`${w}.parent が存在しない: ${parent}`);
        if (SLUG_RE.test(String(p.id || ''))) created.add(p.id as string);
      });

      const revised: Record<string, number> = {};
      revisions.forEach((r, i) => {
        const w = `revisions[${i}]`;
        const page = r.page as string;
        if (!known.has(page)) errs.push(`${w}.page が既存ページではない: ${r.page}`);
        else if (revised[page]) errs.push(`${w}.page を1回の apply で2回直せない: ${r.page}`);
        else revised[page] = (meta.pages[page]?.versions as number) + 1;
        if (!String(r.markdown || '').trim()) errs.push(`${w}.markdown が空`);
      });

      const normReplies = replies.map((r, i): WithAsk => {
        const w = `replies[${i}]`;
        if (!th.threads.some((t) => t.id === r.thread)) errs.push(`${w}.thread が存在しない: ${r.thread}`);
        if (!String(r.body || '').trim()) errs.push(`${w}.body が空`);
        if (r.page != null && !hasPage(r.page)) errs.push(`${w}.page が存在しない: ${r.page}`);
        return { ...r, ask: normAsk(r.ask, w, errs) };
      });
      const normNew = newThreads.map((r, i): WithAsk => {
        const w = `threads[${i}]`;
        if (!hasPage(r.page)) errs.push(`${w}.page が存在しない: ${r.page}`);
        if (!String(r.body || '').trim()) errs.push(`${w}.body が空`);
        if (r.link != null && !hasPage(r.link)) errs.push(`${w}.link が存在しない: ${r.link}`);
        return { ...r, ask: normAsk(r.ask, w, errs) };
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
        const id = p.id as string;
        fs.mkdirSync(path.join(tdir(slug), 'pages', id), { recursive: true });
        fs.writeFileSync(pageFile(slug, id, 1), p.markdown as string);
        meta.pages[id] = {
          title: String(p.title).trim(),
          parent: (p.parent as string) || 'root',
          versions: 1,
          createdAt: now(),
        };
      }
      for (const r of revisions) {
        const pg = meta.pages[r.page as string];
        if (!pg) continue; // 検証済み（known にある）ので、ここには来ない
        pg.versions += 1;
        if (r.title) pg.title = String(r.title).trim();
        fs.writeFileSync(pageFile(slug, r.page as string, pg.versions), r.markdown as string);
      }
      const replied: string[] = [];
      for (const r of normReplies) {
        const t = th.threads.find((x) => x.id === r.thread) as Thread;
        const msg: Message = {
          id: nextId(th, 'm'),
          author: 'ai',
          kind: 'reply',
          at: now(),
          text: String(r.body),
          sent: true,
          ...(r.ask ? { ask: r.ask as Ask } : {}),
          ...(r.page ? { page: r.page as string } : {}),
          ...(revised[t.page] ? { revision: revised[t.page] } : {}),
        };
        t.messages.push(msg);
        replied.push(t.id);
      }
      const started: string[] = [];
      for (const r of normNew) {
        const pg = meta.pages[r.page as string] || { versions: 1 };
        const t: Thread = {
          id: nextId(th, 't'),
          page: r.page as string,
          version: pg.versions,
          anchor: normAnchor(r.anchor),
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
              text: String(r.body),
              sent: true,
              ...(r.ask ? { ask: r.ask as Ask } : {}),
              ...(r.link ? { page: r.link as string } : {}),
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
        writeJSON(path.join(tdir(slug), 'rounds', `${String(r.round).padStart(3, '0')}.json`), r);
        // 返信が要るのは、新しい発言があるとき、または再開されたとき（「解決」だけの通知には、返信しなくてよい）
        for (const it of r.items)
          if (!replied.includes(it.thread) && (it.new.length || it.userMarked === 'reopened'))
            unanswered.push(it.thread);
      }
      meta.pending = (meta.pending || []).filter((n) => !handledNos.includes(n));
      // 資料を直したページの、位置が変わったコメント（F70）：新しい版の本文で、引用がそのままでは見つからないもの（解決済みは除く）。AI が、次の返信で、位置を確かめられるように
      const followed: NonNullable<ApplyResult['follow']> = [];
      const budget = newBudget();
      for (const r of revisions) {
        const page = r.page as string;
        const pg = meta.pages[page];
        const doc = pg ? plainDocOf(r.markdown as string) : null;
        if (!pg || !doc) continue;
        for (const t of th.threads) {
          if (t.page !== page || t.resolved || !t.anchor?.quote || t.version >= pg.versions) continue;
          const f = followOut(doc, t.anchor, budget);
          if (f) followed.push({ thread: t.id, page, state: f.state, reason: f.reason, score: f.score });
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
    });
  }

  // ---------------------------------------------------------------- 出力するコマンド（CLI の poll / pull / status）

  async function cmdPoll(slug: string, flags: PollFlags): Promise<void> {
    // `--timeout`：0・数でない値・値なし（`Number()` が 0・NaN）は、エラーにせず、既定（12 時間）に戻る。`watch` は、逆に、拒む（`cli/watch.ts` の `timeoutSec`）。意図した差：poll は、昔からの寛容な入力
    const deadline = Date.now() + (Number(flags.timeout) || WAIT_TIMEOUT_SEC) * 1000;
    for (;;) {
      const r = peek(slug);
      if (r.status !== 'none') return out(r);
      if (Date.now() > deadline) return out({ status: 'timeout' });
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

  // 待機しない版。poll を使えないエージェントが、ユーザーに「送った」と言われたあとに読みに行く
  function cmdPull(slug: string): void {
    out(peek(slug));
  }

  function cmdStatus(slug?: string): void {
    const topics = slug ? [loadMeta(slug)] : listTopics();
    out(
      topics.map((m) => {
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
              { title: p.title, parent: p.parent, versions: p.versions, file: pageFile(m.slug, id, p.versions) },
            ]),
          ),
        };
      }),
    );
  }

  return { listRounds, peek, cmdPoll, cmdPull, cmdApply, cmdStatus, watch };
}
