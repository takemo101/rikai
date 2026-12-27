// AI 向け：Submit された round を読む（peek・poll）、状態を返す（status）、待ち続ける（watch）。返信・新版・子ページを反映する `cmdApply` は、検査と書き込みを `apply.ts` に任せる。標準出力には書かない：値を返す（出すのは cli/main.ts）。
// プロジェクトは、createAgent(store) の引数で渡す（モジュールの状態を持たない）。

import fs from 'node:fs';
import { type Board, type BoardFrame, readBoard } from '../shared/board';
import { feedbackMark } from '../shared/boardMarks';
import { refMedia, slotsOf, timecode } from '../shared/boardMedia';
import { type Flow, readFlow } from '../shared/flow';
import { type HtmlIndex, indexHtml } from '../shared/html-index';
import { type Progress, progressOf } from '../shared/progress'; // 画面と同じ数え方（理解の進み具合）
import { newBudget } from '../shared/reanchor';
import type {
  Anchor,
  BoardAt,
  FeedbackBoardRef,
  FeedbackItem,
  FollowOut,
  PageKind,
  Round,
  RoundItem,
  Thread,
  Where,
} from '../shared/types';
import { type DocIndex, parseDoc, whereOf } from '../shared/where';
import { whereOfBoard } from '../shared/where-board';
import { whereOfFlow } from '../shared/where-flow';
import { whereOfHtml } from '../shared/where-html';
import { type ApplyOptions, type ApplyResult, applyChanges } from './apply';
import { followOut, type PlainDoc, plainDocFrom } from './follow';
import { claimTerminal, markWaiting } from './handoff';
import { countUnsent, isSupported, kindEntry, type Store, schemaOf, topicTitle } from './store';
import { HttpError, readJSON, sleep } from './util';

/** peek の結果。status は、feedback（届いている）・closed（終了）・none（まだ）。round のレコードの status（pending / handled）とは別の語 */
export type PeekResult =
  | (Omit<Round, 'status' | 'items'> & { status: 'feedback'; items: FeedbackItem[]; nextStep: string })
  | { status: 'closed'; unsent: number }
  | { status: 'none'; message: string; unsent: number };

export type Feedback = Extract<PeekResult, { status: 'feedback' }>;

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
      pages: Record<
        string,
        { title: string; parent: string | null; versions: number; file: string; kind?: Exclude<PageKind, 'md'> }
      >;
    };

/** そのフレームの素材（現在か `hist`）の fps（素材の情報がなければ undefined） */
function fpsOf(frame: BoardFrame, media: string): number | undefined {
  for (const s of slotsOf(frame)) {
    if (s.name === media) return s.asset?.fps;
    const old = s.asset?.hist.find((h) => refMedia(h) === media);
    if (old) return old.fps;
  }
  return undefined;
}

/** 時刻（`at`）の表示（`mm:ss:ff`）と秒（小数 3 桁） */
function timeOf(at: BoardAt, fps: number): NonNullable<FeedbackBoardRef['time']> {
  const sec = (f: number) => Math.round((f / fps) * 1000) / 1000;
  return {
    from: timecode(at.from, fps),
    ...(at.to !== undefined ? { to: timecode(at.to, fps) } : {}),
    ...(at.mark !== undefined ? { mark: timecode(at.mark, fps) } : {}),
    fromSec: sec(at.from),
    ...(at.to !== undefined ? { toSec: sec(at.to) } : {}),
    fps,
  };
}

/** `(page, version)` ごとに 1 度だけ計算する（`null`＝なし、も覚える）。鍵の組み立ては、ここだけ */
function memo<T>(compute: (page: string, version: number) => T): (page: string, version: number) => T {
  const cache = new Map<string, T>();
  return (page, version) => {
    const key = `${page}@${version}`;
    if (!cache.has(key)) cache.set(key, compute(page, version));
    return cache.get(key) as T;
  };
}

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

/** AI 向けの操作（createAgent が返す） */
export interface Agent {
  listRounds(slug: string): Round[];
  /** `rikai pull`（`poll` の 1 回分）。round を出すときは、ターミナルへの引き渡しの印を置く（`handoff.ts`）。画面のエージェントが持つ round は、出さない（`none`） */
  peek(slug: string): PeekResult;
  /** 未処理の `round` を、出す形で返す（画面のエージェント向け：印は置かない。先に `claimScreen`）。未処理でなければ 409 */
  feedback(slug: string, round: number, nextStep: string): Feedback;
  cmdApply(slug: string, payload: unknown, options?: ApplyOptions): ApplyResult;
  /** 待つ最長の秒数（`timeoutSec`）まで、Submit を待つ。届いた・終了なら、すぐ返す */
  poll(slug: string, timeoutSec: number): Promise<PollResult>;
  /** 指定したトピック（なければ全トピック）の状態 */
  status(slug?: string): TopicStatus[];
  /** 存在しないトピックは、すぐ投げる（返す列を回し始める前に）。列は、closed か timeout で終わる */
  watch(slug: string, opts: WatchOptions): AsyncGenerator<WatchEvent>;
}

export function createAgent(store: Store): Agent {
  const { tfile, pageFileOf, readPageText, mutate, loadMeta, loadThreads, listTopics } = store;

  function listRounds(slug: string): Round[] {
    const dir = tfile(slug, 'rounds');
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => /^\d+\.json$/.test(f))
      .sort()
      .map((f) => readJSON<Round | null>(tfile(slug, 'rounds', f), null))
      .filter((r): r is Round => !!r);
  }

  // 出力にだけ付ける位置の手がかり（`where`）と、近い文の探し直しの結果（`follow`。F70）。保存した round・threads.json は、変えない。
  // `where`：コメントを付けた版の、ページの種類ごとの保存形（`pageFileOf`：Markdown は vN.md・HTML は vN.html〔`shared/where-html.ts`〕・フローは vN.flow.json の付け先〔カード・線〕の行〔`shared/where-flow.ts`〕・ボードは vN.board.json〔`shared/where-board.ts`〕）を読む（ページ・版ごとに 1 回だけ解析する）。blockId・blockTag は、保存した round にはないので、スレッドのアンカーから取る。
  // HTML のページ：引用（`quote`）か要素（`sel`）に当たる、`vN.html` の行。見つからない・決められなければ、出さない（嘘の位置を出さない）。`frameMeta.pick.text`（枠の自己申告）は、
  // `sel` が決めた要素を確かめる手がかりにだけ使う。**HTML のページには `follow` を出さない**（サーバーが読む文字は、ブラウザが描く文字と一致しない）。
  // `follow`：最新版の資料で、引用がそのままでは見つからないものだけ（見つかるものには、付けない）。コメントを付けた版が最新版なら、探さない（付けた版の本文には、必ずある）。
  // `reanchored`：利用者が、別の文に付け直したコメント（付け直す前の引用と版）。
  function withWhere(slug: string, items: RoundItem[], pages: Round['pages']): FeedbackItem[] {
    const meta = loadMeta(slug);
    // ID → スレッド（1 度だけ作る）。壊れたデータで ID が重複していれば、先頭を使う
    const threadById = new Map<string, Thread>();
    for (const t of loadThreads(slug).threads) if (!threadById.has(t.id)) threadById.set(t.id, t);
    const sourceOf = memo((page, version): string | null => readPageText(meta, page, version)); // 版のファイルがない：where を出さない
    const docOf = memo((page, version): DocIndex | null => {
      const md = sourceOf(page, version);
      return md === null ? null : parseDoc(md);
    });
    const htmlOf = memo((page, version): HtmlIndex | null => {
      const src = sourceOf(page, version);
      return src === null ? null : indexHtml(src);
    });
    const flowOf = memo((page, version): { text: string; flow: Flow } | null => {
      const text = sourceOf(page, version);
      const flow = text === null ? null : readFlow(text);
      return text !== null && flow ? { text, flow } : null;
    });
    const boardOf = memo((page, version): { text: string; board: Board } | null => {
      const text = sourceOf(page, version);
      const board = text === null ? null : readBoard(text);
      return text !== null && board ? { text, board } : null;
    });
    /** 出力の、ボードの位置：印に `bbox`・`at` を足し（ペンは要約）、時刻に `time` を足し、付けた素材が、いまの素材と違えば `olderImage`／`olderVideo`。保存した round は、変えない */
    const boardOut = (it: RoundItem): FeedbackBoardRef | undefined => {
      const ref = it.anchor?.board;
      if (!ref) return undefined;
      const latest = boardOf(it.page, it.latestVersion)?.board.frames.find((f) => f.id === ref.frame.id);
      const media = refMedia(ref.frame);
      const older = !!latest && !slotsOf(latest).some((s) => s.name === media);
      let time: FeedbackBoardRef['time'];
      if (ref.at) {
        const at = boardOf(it.page, it.createdOnVersion)?.board.frames.find((f) => f.id === ref.frame.id);
        const fps = at && fpsOf(at, media);
        if (fps) time = timeOf(ref.at, fps);
      }
      return {
        frame: ref.frame,
        ...(older
          ? ref.frame.video === undefined
            ? { olderImage: true as const }
            : { olderVideo: true as const }
          : {}),
        ...(ref.at ? { at: ref.at } : {}),
        ...(time ? { time } : {}),
        ...(ref.no !== undefined ? { no: ref.no } : {}),
        ...(ref.composite !== undefined ? { composite: ref.composite } : {}),
        ...(ref.still !== undefined ? { still: ref.still } : {}),
        ...(ref.marks?.length ? { marks: ref.marks.map(feedbackMark) } : {}),
      };
    };
    const plains = new Map<DocIndex, PlainDoc>();
    const budget = newBudget();
    return items.map((it): FeedbackItem => {
      if (!it.anchor) return { ...it, anchor: null };
      const thread = threadById.get(it.thread);
      const kind: PageKind = pages[it.page]?.kind ?? 'md';
      // 送ったあとに、付け直された（位置を付けた版が、round の記録と違う）：記録の位置は、いまの位置ではない。where・follow は、出さない（嘘の位置を出さない）
      const current = !thread || thread.version === it.createdOnVersion;
      const full: Partial<Anchor> = thread?.anchor ?? it.anchor;
      let where: Where | null = null;
      if (current) {
        // ページの種類ごとの、位置の手がかり（**種類の分岐は網羅**：足すと、ここが型エラーになる。フローのページを Markdown として読まない）
        switch (kind) {
          case 'html': {
            const idx = htmlOf(it.page, it.createdOnVersion);
            // 枠が申告した、選んだ要素の文字：`sel` が決めた要素の確かめにだけ使う
            const picks = [...it.history, ...it.new].flatMap((m) =>
              m.frameMeta?.pick && m.frameMeta.pick.selector === full.sel ? [m.frameMeta.pick.text] : [],
            );
            where = idx ? whereOfHtml(idx, full, it.createdOnVersion, picks) : null;
            break;
          }
          case 'flow': {
            const src = full.flow ? flowOf(it.page, it.createdOnVersion) : null;
            where = src && full.flow ? whereOfFlow(src.text, src.flow, full.flow, it.createdOnVersion) : null;
            break;
          }
          case 'board': {
            const src = full.board ? boardOf(it.page, it.createdOnVersion) : null;
            where =
              src && full.board ? whereOfBoard(src.text, src.board, full.board.frame.id, it.createdOnVersion) : null;
            break;
          }
          case 'md': {
            const doc = docOf(it.page, it.createdOnVersion);
            where = doc ? whereOf(doc, full, it.createdOnVersion) : null;
            break;
          }
          default: {
            const unknown: never = kind;
            throw new Error(`知らないページの種類です: ${String(unknown)}`);
          }
        }
      }
      let follow: FollowOut | null = null;
      if (current && kind === 'md' && full.quote && it.latestVersion > it.createdOnVersion) {
        const latest = docOf(it.page, it.latestVersion);
        if (latest) {
          if (!plains.has(latest)) plains.set(latest, plainDocFrom(latest));
          follow = followOut(plains.get(latest) as PlainDoc, full as Anchor, budget);
        }
      }
      const re = thread?.reanchor;
      const board = boardOut(it);
      const { board: _stored, ...base } = it.anchor; // 保存した `board`（`RoundBoardRef`）は、出力の形（`boardOut`）に置き換える
      return {
        ...it,
        anchor: {
          ...base,
          ...(board ? { board } : {}),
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
    if (pend) {
      if (claimTerminal(store, slug, pend.round)) return feedbackOf(slug, pend, POLL_NEXT_STEP);
      return {
        status: 'none',
        message: '画面のエージェントが処理中です（終わるまで、このコメントは渡しません）',
        unsent: countUnsent(loadThreads(slug)),
      };
    }
    if (meta.closed) return { status: 'closed', unsent: countUnsent(loadThreads(slug)) };
    return {
      status: 'none',
      message: 'まだ Submit されたコメントはありません',
      unsent: countUnsent(loadThreads(slug)),
    };
  }

  function feedback(slug: string, round: number, nextStep: string): Feedback {
    const r = listRounds(slug).find((x) => x.round === round && x.status === 'pending');
    if (!r) throw new HttpError(409, `round ${round} は未処理ではありません`);
    return feedbackOf(slug, r, nextStep);
  }

  // 書き込みは、mutate が渡す written を通す（保存の失敗も含め、失敗したら、mutate が、すべて戻す）
  function cmdApply(slug: string, payload: unknown, options?: ApplyOptions): ApplyResult {
    return mutate(slug, (meta, th, written) =>
      applyChanges({ tfile, pageFileOf, readPageText, listRounds }, slug, payload, meta, th, written, options),
    );
  }

  // ---------------------------------------------------------------- 待つ・状態を返す（CLI の poll / status が出す）

  async function poll(slug: string, timeoutSec: number): Promise<PollResult> {
    const deadline = Date.now() + timeoutSec * 1000;
    loadMeta(slug); // 存在しないトピックは、待っている印を置く前に断る
    const unmark = markWaiting(store, slug); // 引き渡しの印（peek の中）を置いてから消す：どちらもない隙間を作らない
    try {
      for (;;) {
        const r = peek(slug);
        if (r.status !== 'none') return r;
        if (Date.now() > deadline) return { status: 'timeout' };
        await sleep(500);
      }
    } finally {
      unmark();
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
    const unmark = markWaiting(store, slug);
    try {
      for (;;) {
        // meta を、round より先に読む：閉じているのを見てから round を読めば、終了の前に送られた round を取りこぼさない（終了のあとの Submit は、断られる）
        const meta = loadMeta(slug);
        const pending = listRounds(slug).filter((r) => r.status === 'pending');
        for (const r of pending) {
          if (emitted.has(r.round)) continue;
          if (!claimTerminal(store, slug, r.round)) break; // 画面のエージェントが処理中：古い順に渡すので、後の round も待つ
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
    } finally {
      unmark();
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
              ...kindEntry(p.kind ?? 'md'),
            },
          ]),
        ),
      };
    });
  }

  return { listRounds, peek, feedback, poll, cmdApply, status, watch };
}
