// apply（AI の返信・新しい版・子ページを反映する）：入力の検査と、書き込み。入力の形は SKILL.md の「apply」の節と 1 対 1（`agent.ts` は、届いた round の出力・待ち方で、変わる理由が違う）。
// 標準出力には書かない：値を返す（出すのは cli/main.ts）。ロックの下（`store.mutate` の中）で呼ぶ。

import { type Board, boardRefOf, diffBoards, normBoard, readBoard, serializeBoard } from '../shared/board';
import { lockedErrors, refMedia, slotsOf } from '../shared/boardMedia';
import {
  diffFlows,
  type Flow,
  type FlowDiffCounts,
  flowHas,
  flowPageErrors,
  flowRefOf,
  normFlow,
  readFlow,
  serializeFlow,
} from '../shared/flow';
import { type HtmlIndex, indexHtml } from '../shared/html-index';
import { newBudget } from '../shared/reanchor';
import {
  type Anchor,
  type Ask,
  type BoardRef,
  type FollowOut,
  type Message,
  type Meta,
  PAGE_ID,
  type PageKind,
  type Round,
  type Thread,
  type ThreadsFile,
} from '../shared/types';
import { hasSlideSection } from '../shared/where-html';
import { boardConflict, normAnchor, normBoardAnchor, normFlowRef, normSlide, setBoardRef } from './anchor';
import { normAsk } from './ask';
import { deriveBoard } from './boardImages';
import { atProblem, carryFrameStates, framesOf, stateOf } from './boardRules';
import { followOut, plainDocOf } from './follow';
import { htmlTooBigMessage, kindEntry, markVideoSchema, nextId, type Store } from './store';
import { HttpError, now } from './util';
import type { Written } from './written';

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
  /** フローのページを直したときだけ（F77。出力にだけ・保存しない）：前の版との突き合わせ（`diffFlows`）の要約と、コメントのあるカード・線が、新しい版に残ったか。コメントのあるカード・線が消えたら（`state: removed`）、AI は、返信で理由を書く */
  flow?: FlowSummary[];
  /** ボードのページを直したときだけ（F78。出力にだけ・保存しない）：前の版との突き合わせ（`diffBoards`）の要約と、未解決のコメントの付け先のフレームが、新しい版でどうなったか（`removed`＝消えた・`imageChanged`＝画像が新しくなった：印は、前の画像のもの）。AI は、返信で、理由・直したことを書く */
  board?: BoardSummary[];
  warning?: string;
}

/** `ApplyResult.board[]` の 1 件：`frames`＝前の版と比べた数（`kept`＝変わったものを含む）・`commented`＝未解決のスレッドの付け先（`locked`＝利用者が採用して固定しているシーン） */
export interface BoardSummary {
  page: string;
  version: number;
  frames: { kept: number; added: number; removed: number; imageChanged: number; reordered: boolean };
  commented: { thread: string; frame: string; state: 'kept' | 'imageChanged' | 'removed' | 'locked' }[];
}

/** `ApplyResult.flow[]` の 1 件：`cards`・`edges`＝前の版と比べた数（`kept`＝変わったものを含む）・`commented`＝未解決のスレッドの付け先 */
export interface FlowSummary {
  page: string;
  version: number;
  cards: { kept: number; added: number; removed: number };
  edges: { kept: number; added: number; removed: number };
  commented: { thread: string; kind: 'card' | 'edge'; id: string; state: 'kept' | 'removed' }[];
}

// apply の入力は、AI が書く JSON。境界（applyChanges の検査）で、一度だけ型を確かめる：以降は、検査済みの形（下の 4 つ）だけを使う
type Loose = Record<string, unknown>;
interface NewPage {
  id: string;
  title: string;
  /** ページの種類：本文の項目（`KEY_OF`：markdown・html・flow・board）のどれを渡したかで決まる（どれもなければ `md`）。本文の項目は、どれか 1 つ（`bodyOf`） */
  kind: PageKind;
  /** 資料の本文：`kind` に合う、保存する形の文字（Markdown・HTML・`serializeFlow`／`serializeBoard` の JSON） */
  body: string;
  /** `kind` が `flow` のときだけ：検査済みのフロー（`body` の元） */
  flow: Flow | null;
  /** `kind` が `board` のときだけ：検査済みのボード（`body` の元。画像を検査して `asset` を付けたあと：`deriveBoard`） */
  board: Board | null;
  parent: string;
}
interface Revision {
  page: string;
  /** 資料の新しい版の全文：ページの種類（`meta.pages[page].kind`）に合う、保存する形の文字 */
  body: string;
  /** フローのページのときだけ：検査済みのフロー（`body` の元） */
  flow: Flow | null;
  /** ボードのページのときだけ：検査済みのボード（`body` の元。画像を検査して `asset` を付けたあと） */
  board: Board | null;
  /** ボードのページのときだけ：`validate` が読んだ、前の版のボード（読めなければ null）。`commit` の要約が、もう一度読まずに使う */
  prev: Board | null;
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

const KEY_OF: Record<PageKind, string> = { md: 'markdown', html: 'html', flow: 'flow', board: 'board' };
const NAME_OF: Record<PageKind, string> = { md: 'Markdown', html: 'HTML', flow: 'フロー', board: 'ボード' };
/** 「…のページ」：Markdown・HTML（英字）は、空白を挟む */
const pageNameOf = (kind: PageKind): string => `${NAME_OF[kind]}${kind === 'md' || kind === 'html' ? ' ' : ''}のページ`;

/**
 * 資料の本文の項目：`markdown`（Markdown）・`html`（完全な HTML のページ）・`flow`（フロー）・`board`（ボード）の、**どれか 1 つ**（複数は断る）。`flow`・`board` は、JSON の**オブジェクト**（文字にしたものは断る）。
 * `want`：渡す先のページの種類（既存のページの新しい版。種類は、作ったときに決まり、変えない：合わないものは断る）。新しいページ（null）は、渡した項目で決まる（どれもなければ Markdown：従来の「markdown が空」）。
 * HTML は、1 版 `PAGE_HTML_MAX`（UTF-8 のバイト数）まで。フローは、`normFlow` が検査する（`cards[].page` の存在は、呼ぶ側が、全部のページがそろってから見る）。
 * ボードは、`normBoard` が検査する（名前の規則まで。**画像のファイルは、呼ぶ側が、`deriveBoard` で検査して、`asset` を付ける**：この関数は、ファイルに触れない）。誤りは `errs` に集める（呼ぶ側が、まとめて 400）
 */
function bodyOf(
  o: Loose,
  w: string,
  want: PageKind | null,
  errs: string[],
): { kind: PageKind; body: string; flow: Flow | null; board: Board | null } {
  const given = (['md', 'html', 'flow', 'board'] as const).filter((k) => o[KEY_OF[k]] != null);
  const kind: PageKind = want ?? given[0] ?? 'md';
  if (given.length > 1) {
    errs.push(
      given.includes('board')
        ? `${w} は、markdown・html・flow・board の、どれか 1 つだけ指定してください`
        : given.includes('flow')
          ? `${w} は、markdown・html・flow の、どれか 1 つだけ指定してください`
          : `${w} は、markdown と html の、どちらか 1 つだけ指定してください`,
    );
    return { kind, body: '', flow: null, board: null };
  }
  const key = KEY_OF[kind];
  const wrong = given.filter((k) => k !== kind);
  if (wrong.length) {
    for (const k of wrong)
      errs.push(`${w}.${KEY_OF[k]} は渡せません。このページは ${NAME_OF[kind]} のページです。${key} で渡してください`);
    return { kind, body: '', flow: null, board: null };
  }
  if (kind === 'flow') {
    if (o.flow == null) {
      errs.push(`${w}.flow が空`);
      return { kind, body: '', flow: null, board: null };
    }
    const flow = normFlow(o.flow, `${w}.flow`, errs);
    return { kind, body: flow ? serializeFlow(flow) : '', flow, board: null };
  }
  if (kind === 'board') {
    if (o.board == null) {
      errs.push(`${w}.board が空`);
      return { kind, body: '', flow: null, board: null };
    }
    const board = normBoard(o.board, `${w}.board`, errs);
    return { kind, body: board ? serializeBoard(board) : '', flow: null, board };
  }
  const body = textOf(o, key, w, errs);
  if (body !== undefined && !body.trim()) errs.push(`${w}.${key} が空`);
  else if (kind === 'html' && body !== undefined) {
    const tooBig = htmlTooBigMessage(body, `${w}.html`);
    if (tooBig) errs.push(tooBig);
  }
  return { kind, body: body ?? '', flow: null, board: null };
}

/** 保存した版を `read` で解釈したもの（版のファイルがない・壊れていれば null）。前の版との突き合わせ・最新版の検査が使う */
function parsedAt<T>(
  readPageText: ApplyDeps['readPageText'],
  read: (text: string) => T | null,
  meta: Meta,
  page: string,
  v: number,
): T | null {
  const text = readPageText(meta, page, v);
  return text === null ? null : read(text);
}

/**
 * このトピックのボードのページすべての、すべての版で使った画像の名前 → 中身の `sha`（フレームの `asset.sha` と `hist[].sha`）。同じ名前で中身が変わるのを断る（`deriveBoard`）のに使う：
 * 印は画像の名前に付くので、いったん消して戻した名前・`hist` から落ちた名前・別のページが使う名前も、中身は変えない。新しい版のほうを先に見る（古い版と食い違うデータでも、新しい版が勝つ）
 */
function knownImages(readPageText: ApplyDeps['readPageText'], meta: Meta): Map<string, string> {
  const known = new Map<string, string>();
  const add = (image: string, sha: string): void => {
    if (!known.has(image)) known.set(image, sha);
  };
  for (const [page, pg] of Object.entries(meta.pages)) {
    if (pg.kind !== 'board') continue;
    for (let v = pg.versions; v >= 1; v--) {
      for (const f of parsedAt(readPageText, readBoard, meta, page, v)?.frames ?? []) {
        for (const s of slotsOf(f)) {
          if (s.asset) add(s.name, s.asset.sha);
          for (const h of s.asset?.hist ?? []) add(refMedia(h), h.sha);
        }
      }
    }
  }
  return known;
}

/** ボードのページの新しい版の要約（前の版が読めなければ null）：前の版との突き合わせの数と、未解決のスレッドの付け先（`anchor.board`）が、新しい版でどうなったか */
function boardSummaryOf(
  next: Board,
  page: string,
  version: number,
  prev: Board | null,
  th: ThreadsFile,
): BoardSummary | null {
  if (!prev) return null;
  const d = diffBoards(prev, next);
  const commented: BoardSummary['commented'] = [];
  for (const t of th.threads) {
    const ref = t.anchor?.board;
    if (t.page !== page || t.resolved || !ref) continue;
    const id = ref.frame.id;
    const now = next.frames.find((f) => f.id === id);
    commented.push({
      thread: t.id,
      frame: id,
      state: !now
        ? 'removed'
        : stateOf(th, page, id)?.status === 'adopted'
          ? 'locked'
          : !slotsOf(now).some((s) => s.name === refMedia(ref.frame))
            ? 'imageChanged'
            : 'kept',
    });
  }
  return { page, version, frames: { ...d.counts, reordered: d.reordered }, commented };
}

/** フローのページの新しい版の要約（前の版が読めなければ null）：前の版との突き合わせの数と、未解決のスレッドの付け先（`anchor.flow`）が、新しい版に残ったか */
function flowSummaryOf(
  next: Flow,
  page: string,
  version: number,
  prev: Flow | null,
  th: ThreadsFile,
): FlowSummary | null {
  if (!prev) return null;
  const d = diffFlows(prev, next);
  const part = (c: FlowDiffCounts) => ({ kept: c.same + c.changed, added: c.added, removed: c.removed });
  const commented: FlowSummary['commented'] = [];
  for (const t of th.threads) {
    const ref = t.anchor?.flow;
    if (t.page !== page || t.resolved || !ref) continue;
    commented.push({ thread: t.id, kind: ref.kind, id: ref.id, state: flowHas(next, ref) ? 'kept' : 'removed' });
  }
  return { page, version, cards: part(d.counts.cards), edges: part(d.counts.edges), commented };
}

/** applyChanges が、ストアから使うもの。`listRounds` は、agent が peek・watch と共有する */
export type ApplyDeps = Pick<Store, 'tfile' | 'pageFileOf' | 'readPageText'> & { listRounds(slug: string): Round[] };

/** 検査を終えた入力：`commit` が書き込むものだけ（検査のあとに、入力の元の形には戻らない） */
interface Plan {
  newPages: NewPage[];
  revisions: Revision[];
  /** 直すページ → 新しい版の番号 */
  revised: Map<string, number>;
  replies: Reply[];
  newThreads: NewThread[];
  /** 処理済みにする round */
  handle: Round[];
}

/**
 * アンカーの付け先（`anchor.slide`・`anchor.flow`）の検査。相手は、**この apply のあとの最新の版**（`revisions`・`newPages` の本文。なければ、保存した最新版）なので、`pages`・`revisions` を集めたあとに作る。
 * 誤りは `errs` に積む。`page` の存在（`hasPage`）は、呼ぶ側が別に見る：ここは、存在しないページには何も言わない
 */
function anchorTargets(env: {
  meta: Meta;
  readPageText: ApplyDeps['readPageText'];
  newPages: NewPage[];
  revisions: Revision[];
  hasPage: (id: string) => boolean;
  errs: string[];
}) {
  const { meta, readPageText, newPages, revisions, hasPage, errs } = env;
  const pageKind = (page: string): PageKind =>
    newPages.find((x) => x.id === page)?.kind ?? meta.pages[page]?.kind ?? 'md';
  /** ページの、この apply のあとの最新の版の本文（読めなければ null） */
  const latestSource = (page: string): string | null => {
    const rev = revisions.find((x) => x.page === page);
    if (rev) return rev.body;
    const created = newPages.find((x) => x.id === page);
    if (created) return created.body;
    return readPageText(meta, page, meta.pages[page]?.versions ?? 1);
  };
  /** この apply で作る・直すページの検査済みのもの（`pick`）。なければ、保存した最新版（`latestSource`）を `read` で解釈する。ページごとに 1 度だけ */
  const latestOf = <T>(pick: (x: NewPage | Revision) => T | null, read: (src: string) => T | null) => {
    const memo = new Map<string, T | null>();
    return (page: string): T | null => {
      if (!memo.has(page)) {
        const rev = revisions.find((x) => x.page === page);
        const created = newPages.find((x) => x.id === page);
        const next = (rev && pick(rev)) ?? (created && pick(created)) ?? null;
        const src = next ? null : latestSource(page);
        memo.set(page, next ?? (src === null ? null : read(src)));
      }
      return memo.get(page) ?? null;
    };
  };
  /** 付け先（`anchor.slide`・`.flow`・`.board`）のページが、その付け先を持てる種類か。違えば、そのページの実際の種類を示して `errs` に積む */
  const kindOk = (w: string, page: string, want: PageKind): boolean => {
    const kind = pageKind(page);
    if (kind === want) return true;
    errs.push(`${w} は、${pageNameOf(want)}にだけ付けられます（${page} は ${pageNameOf(kind)}です）`);
    return false;
  };
  // スライド全体を指す位置（確認問題：F73）：`{ id }`。HTML のページの、この apply のあとの最新の版にある `section.slide` の `id` だけ（自動の ID `a-…` は、ソースにないので、確かめられない：通す）
  const slideIndex = new Map<string, HtmlIndex | null>();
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
    if (!hasPage(page)) return; // page の誤りは、別に出す
    if (!kindOk(w, page, 'html')) return;
    if (slide.id.startsWith('a-')) return;
    if (!slideIndex.has(page)) {
      const src = latestSource(page);
      slideIndex.set(page, src === null ? null : indexHtml(src));
    }
    const idx = slideIndex.get(page);
    if (idx && !hasSlideSection(idx, slide.id))
      errs.push(`${w}.id が存在しない: ${slide.id}（このページの section.slide の data-slide-id か id）`);
  };
  // フローのカード・線を指す位置（確認問題：F77）：`{ kind, id }`。フローのページの、この apply のあとの最新の版にある `id` だけ（導いた線の ID `a>b`・`a>b#2` を含む）。手がかり（題・端点）は、その版から付ける
  const latestFlow = latestOf((x) => x.flow, readFlow);
  const flowErrors = (raw: unknown, page: string, w: string): void => {
    if (!isObj(raw)) {
      errs.push(`${w} はオブジェクトで指定してください`);
      return;
    }
    const ref = normFlowRef(raw);
    if (!ref) {
      errs.push(
        `${w} が不正です（{ "kind": "card" か "edge", "id" }。id は、カードの id・線の id か、導いた ID の \`from>to\`・\`from>to#2\`）`,
      );
      return;
    }
    if (!hasPage(page)) return; // page の誤りは、別に出す
    if (!kindOk(w, page, 'flow')) return;
    const flow = latestFlow(page);
    if (flow && !flowHas(flow, ref))
      errs.push(
        `${w}.id が存在しない: ${ref.id}（このページの最新版の ${ref.kind === 'card' ? 'cards[].id' : 'edges[].id か、導いた ID'}）`,
      );
  };
  // ボードのフレームを指す位置（確認問題：F78）：`{ frame: { id, take? }, at?, marks? }`。ボードのページの、この apply のあとの最新の版にある `id` だけ。素材・手がかり（位置・題・素材の版）は、その版から付ける（AI の印は、4 つまで・ペンなし：`normBoardAnchor`。動画の時刻は、素材のコマ数の中：`atProblem`）
  const latestBoard = latestOf((x) => x.board, readBoard); // この apply で作る・直すボードは、検査済み（画像も検査して、`asset` を付けたもの）
  const boardRefFor = (raw: unknown, page: string, w: string): BoardRef | null => {
    const ai = normBoardAnchor(raw, w, errs);
    if (!ai || !hasPage(page)) return null; // page の誤りは、別に出す
    if (!kindOk(w, page, 'board')) return null;
    const board = latestBoard(page);
    if (!board) return null;
    const frame = board.frames.find((f) => f.id === ai.id);
    if (!frame) {
      errs.push(`${w}.frame.id が存在しない: ${ai.id}（このページの最新版の frames[].id）`);
      return null;
    }
    const slots = slotsOf(frame);
    const slot = ai.take === undefined ? slots[0] : slots.find((s) => s.take === ai.take);
    if (!slot) {
      errs.push(`${w}.frame.take が存在しない: ${ai.take}（このフレームの takes[].id）`);
      return null;
    }
    const bad = atProblem(slot, ai.at, !!ai.marks.length, w);
    if (bad) {
      errs.push(bad);
      return null;
    }
    return boardRefOf(board, { frame: { id: ai.id, take: slot.take }, at: ai.at, marks: ai.marks });
  };
  return { slideErrors, flowErrors, latestFlow, boardRefFor };
}

export interface ApplyOptions {
  /** 未処理の round を、処理済みにしない（チャットでの直し：コメントには、まだ返信していない） */
  readonly keepRounds?: boolean;
}

/** 入力を検査して、書き込む内容（`Plan`）にする。誤りは、すべて集めて、あれば 400（何も書かない：書くのは `commit`）。誤りの並びは、入力の節の順（pages・revisions・replies・threads・round） */
function validate(
  { tfile, readPageText, listRounds }: ApplyDeps,
  slug: string,
  payload: unknown,
  meta: Meta,
  th: ThreadsFile,
  { keepRounds }: ApplyOptions,
): Plan {
  const assetsDir = tfile(slug, 'assets');
  if (payload != null && !isObj(payload)) throw new HttpError(400, '入力は JSON のオブジェクトで指定してください');
  const P: Loose = payload ?? {};
  const errs: string[] = [];
  const known = new Set(Object.keys(meta.pages));
  const created = new Set<string>();
  const hasPage = (id: string) => known.has(id) || created.has(id);

  const newPages: NewPage[] = [];
  const flows: { w: string; flow: Flow; self: string }[] = []; // 子ページ（`cards[].page`）の存在は、新しいページも含めて、全部そろってから見る
  const boards: { w: string; item: NewPage | Revision; prev: Board | null }[] = []; // 画像の検査（ファイルに触れる）は、名前の検査のあと・ロックの下で
  itemsOf(P.pages, 'pages', errs).forEach((p, i) => {
    if (!p) return;
    const w = `pages[${i}]`;
    const id = typeof p.id === 'string' ? p.id : '';
    if (!PAGE_ID.test(id)) errs.push(`${w}.id は英小文字・数字・ハイフン`);
    else if (hasPage(id)) errs.push(`${w}.id が既存: ${id}`);
    const title = textOf(p, 'title', w, errs);
    if (title !== undefined && !title.trim()) errs.push(`${w}.title が空`);
    const { kind, body, flow, board } = bodyOf(p, w, null, errs);
    if (flow && PAGE_ID.test(id)) flows.push({ w: `${w}.flow`, flow, self: id });
    const rawParent = p.parent || 'root';
    const parent = typeof rawParent === 'string' ? rawParent : null;
    if (parent === null || !hasPage(parent)) errs.push(`${w}.parent が存在しない: ${rawParent}`);
    if (PAGE_ID.test(id)) created.add(id);
    const item: NewPage = { id, title: (title ?? '').trim(), kind, body, flow, board, parent: parent ?? 'root' };
    newPages.push(item);
    if (board) boards.push({ w: `${w}.board`, item, prev: null });
  });

  // ページ ID は、`constructor` でもよい：`{}` に引くと、継承の名前が「直した」に見える（`Map`）
  const revised = new Map<string, number>();
  const revisions: Revision[] = [];
  itemsOf(P.revisions, 'revisions', errs).forEach((r, i) => {
    if (!r) return;
    const w = `revisions[${i}]`;
    const page = typeof r.page === 'string' ? r.page : '';
    if (!known.has(page)) errs.push(`${w}.page が既存ページではない: ${r.page}`);
    else if (revised.has(page)) errs.push(`${w}.page を1回の apply で2回直せない: ${r.page}`);
    else revised.set(page, (meta.pages[page]?.versions ?? 0) + 1);
    const { body, flow, board } = bodyOf(r, w, known.has(page) ? (meta.pages[page]?.kind ?? 'md') : null, errs);
    if (flow) flows.push({ w: `${w}.flow`, flow, self: page });
    const title = textOf(r, 'title', w, errs);
    const prev = board ? parsedAt(readPageText, readBoard, meta, page, meta.pages[page]?.versions ?? 1) : null;
    // 利用者が採用して固定したシーンは、次の版でも同じ内容（未送信の固定も、直ちに効く）
    if (board && prev) errs.push(...lockedErrors(prev, board, framesOf(th, page), `${w}.board`));
    const item: Revision = { page, body, flow, board, prev, title: title ? title.trim() : null };
    revisions.push(item);
    if (board) boards.push({ w: `${w}.board`, item, prev });
  });
  for (const f of flows) errs.push(...flowPageErrors(f.flow, f.w, hasPage, f.self));
  // ボードの画像：存在・形式・大きさ・画素数・上書きを検査して、`asset`（サーバーが付ける）を付ける。以降（スレッドの付け先）は、この検査済みのボードを見る
  const knownShas = boards.length ? knownImages(readPageText, meta) : new Map<string, string>();
  for (const b of boards) {
    if (!b.item.board) continue;
    const derived = deriveBoard(b.item.board, b.prev, knownShas, assetsDir, b.w, errs);
    if (derived) {
      b.item.board = derived;
      b.item.body = serializeBoard(derived);
    }
  }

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

  const { slideErrors, flowErrors, latestFlow, boardRefFor } = anchorTargets({
    meta,
    readPageText,
    newPages,
    revisions,
    hasPage,
    errs,
  });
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
    else {
      if (r.anchor?.slide != null) slideErrors(r.anchor.slide, page, `${w}.anchor.slide`);
      if (r.anchor?.flow != null) flowErrors(r.anchor.flow, page, `${w}.anchor.flow`);
    }
    // ボードの位置は、`normAnchor` に渡さない（`boardRefFor` が、AI 向けの規則〔印は 4 つまで・ペンなし・画像は最新のもの〕で検査して、最新のボードから、手がかりを付ける）
    let boardRef: BoardRef | null = null;
    let rawAnchor: unknown = r.anchor;
    if (isObj(r.anchor) && r.anchor.board != null) {
      const conflict = boardConflict(r.anchor);
      if (conflict) errs.push(`${w}.anchor.board と anchor.${conflict} は、同時に指定できません`);
      else boardRef = boardRefFor(r.anchor.board, page, `${w}.anchor.board`);
      const { board: _board, ...rest } = r.anchor;
      rawAnchor = rest;
    }
    const anchor = normAnchor(rawAnchor);
    if (anchor && boardRef) setBoardRef(anchor, boardRef);
    const flow = anchor?.flow && hasPage(page) && latestFlow(page); // 手がかり（題・端点）を、最新の版から付ける：版が進んで `id` が変わっても、探し直せる。検査していない `page`（外から来る文字）では、版のファイルを開かない
    if (anchor?.flow && flow) anchor.flow = flowRefOf(flow, anchor.flow);
    newThreads.push({
      page,
      body: body ?? '',
      link: typeof r.link === 'string' && r.link ? r.link : null,
      anchor,
      ask: normAsk(r.ask, w, errs),
    });
  });

  const pendingRounds = keepRounds ? [] : listRounds(slug).filter((r) => r.status === 'pending');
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
  return { newPages, revisions, revised, replies, newThreads, handle };
}

/** 検査済みの `Plan` を書き込む（書き込みは、written を通す）。ここでは、もう誤りで止まらない。最後に、資料を直したページの `follow` を計算して、結果を返す */
function commit(
  { tfile, pageFileOf, readPageText }: ApplyDeps,
  slug: string,
  { newPages, revisions, revised, replies, newThreads, handle }: Plan,
  meta: Meta,
  th: ThreadsFile,
  written: Written,
): ApplyResult {
  for (const p of newPages) {
    written.makeDir(tfile(slug, 'pages', p.id));
    meta.pages[p.id] = {
      title: p.title,
      parent: p.parent,
      versions: 1,
      createdAt: now(),
      ...kindEntry(p.kind),
    };
    if (p.board) markVideoSchema(meta, p.board);
    written.save(pageFileOf(meta, p.id, 1), p.body);
  }
  const flowSummaries: FlowSummary[] = [];
  const boardSummaries: BoardSummary[] = [];
  for (const r of revisions) {
    const pg = meta.pages[r.page];
    if (!pg) continue; // 検証済み（known にある）ので、ここには来ない
    if (r.flow) {
      const summary = flowSummaryOf(
        r.flow,
        r.page,
        pg.versions + 1,
        parsedAt(readPageText, readFlow, meta, r.page, pg.versions), // 前の版のファイルがない：要約を出さない
        th,
      );
      if (summary) flowSummaries.push(summary);
    }
    if (r.board) {
      const summary = boardSummaryOf(r.board, r.page, pg.versions + 1, r.prev, th);
      if (summary) boardSummaries.push(summary);
      if (r.prev) carryFrameStates(th, r.page, r.prev, r.board);
      markVideoSchema(meta, r.board);
    }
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
      ...(revised.has(t.page) ? { revision: revised.get(t.page) } : {}),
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
    written.saveJson(tfile(slug, 'rounds', `${String(r.round).padStart(3, '0')}.json`), r);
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
    // HTML のページの `follow` は、出さない（サーバーの文字は、ブラウザが描く文字と一致しない。画面で見る）。フローのページは、文字の位置を持たない（付け先は `id`：`flow[]` が知らせる）
    const doc = pg && (pg.kind ?? 'md') === 'md' ? plainDocOf(r.body) : null;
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
    newPages: newPages.map((p) => p.id),
    revised: Object.fromEntries(revised),
    repliedThreads: replied,
    newThreads: started,
    ...(followed.length ? { follow: followed } : {}),
    ...(flowSummaries.length ? { flow: flowSummaries } : {}),
    ...(boardSummaries.length ? { board: boardSummaries } : {}),
    ...(unanswered.length ? { unansweredThreads: unanswered, warning: '返信していないスレッドがあります' } : {}),
  };
}

/** 検査（すべての誤りを集めて、あれば、何も書かずに 400）→ 書き込み。書き込みは、written を通す。ロックの下（mutate の中）で呼ぶ */
export function applyChanges(
  deps: ApplyDeps,
  slug: string,
  payload: unknown,
  meta: Meta,
  th: ThreadsFile,
  written: Written,
  options: ApplyOptions = {},
): ApplyResult {
  return commit(deps, slug, validate(deps, slug, payload, meta, th, options), meta, th, written);
}
