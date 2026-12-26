// ボード（F78・F79）のコメント・送る画像の、サーバー側の規則：印の上限・最新の素材だけに付ける・時刻と素材の照合（F83）・送る画像と印や時刻のあるコメントの対応・番号。
// 動画ボードの、シーンの状態（F85：`threads.json` の `frames`）の、変更の表・版の引き継ぎ・送る `states`／`locked`。
// `actions.ts`（画面からの操作）・`apply.ts` が使う。ほかの操作とは状態を共有しない（`store` から、ページの情報・版のファイルを引くだけ）。

import fs from 'node:fs';
import path from 'node:path';
import {
  BOARD_FRAMES_MAX,
  BOARD_ID,
  BOARD_VIDEO_MAX_FRAMES,
  type Board,
  type BoardFrame,
  boardImageName,
  boardLabelOfText,
  boardNo,
  boardRefOf,
  boardVideoName,
  isFrameWide,
  readBoard,
  sendsMarks,
} from '../shared/board';
import { hasMarks, MARKS_PER_FRAME } from '../shared/boardMarks';
import { type BoardSlot, isVideoBoard, refMedia, shownSlot, slotsOf, stateChanged } from '../shared/boardMedia';
import { int } from '../shared/frame-check';
import type {
  Anchor,
  BoardAt,
  BoardRef,
  FrameState,
  FrameStatus,
  Meta,
  RoundBoardRef,
  RoundLocked,
  RoundState,
  Thread,
  ThreadsFile,
} from '../shared/types';
import { IMG_NAME_RE } from './image';
import type { Store } from './store';
import { HttpError } from './util';

/** `t` は、このページに、人が作った、同じ文の、未送信・メッセージ 1 つ（画像なし）のスレッドか（ラベルの重複。スライド全体の `sameSlideComment` と共通の部分：解決の扱いと、付け先の比べ方は、呼ぶ側） */
export function loneUnsentNote(t: Thread, page: string, text: string): boolean {
  const m = t.messages[0];
  return (
    t.page === page &&
    t.origin === 'user' &&
    t.messages.length === 1 &&
    m?.author === 'user' &&
    !m.sent &&
    !m.images?.length &&
    m.text === text
  );
}

/**
 * `t` は、このページのこのフレーム（同じ画像）に、人が作った、同じ文の、未送信・メッセージ 1 つ（画像なし）のスレッドか（ラベルの重複）。
 * 未解決に限る。**ただし「わかった」は、作ってすぐ解決にする**ので、解決済みでも、同じものと見る
 */
export function sameFrameComment(t: Thread, page: string, a: Anchor, text: string): boolean {
  return (
    loneUnsentNote(t, page, text) &&
    (!t.resolved || boardLabelOfText(text) === 'ok') &&
    !!t.anchor &&
    isFrameWide(t.anchor) &&
    t.anchor.board?.frame.id === a.board?.frame.id &&
    !!a.board &&
    !!t.anchor.board &&
    refMedia(t.anchor.board.frame) === refMedia(a.board.frame)
  );
}

/** 印のコマ（`at.mark`、なければ `at.from`）。時刻がなければ（画像）undefined */
export const markFrameOf = (at: BoardAt | undefined): number | undefined => at && (at.mark ?? at.from);

/**
 * 時刻（`at`）と素材の照合：画像は時刻を持てない・動画への印は `at` が必須・コマ番号は素材のコマ数の中。誤りの文（なければ null）。`w`：文言の頭（`anchor.board`・`threads[0].anchor.board`）
 */
export function atProblem(
  slot: Pick<BoardSlot, 'kind' | 'asset'>,
  at: BoardAt | undefined,
  marked: boolean,
  w: string,
): string | null {
  if (!at) return slot.kind === 'video' && marked ? `${w}.at が必要です（動画への印は、コマを指定します）` : null;
  if (slot.kind === 'image') return `${w}.at は、動画のコメントにだけ指定できます`;
  const frames = slot.asset?.frames;
  if (frames === undefined) return `${w}.at は指定できません（この動画の素材が、まだありません）`;
  return Math.max(at.from, at.to ?? 0, at.mark ?? 0) < frames
    ? null
    : `${w}.at のコマ番号は、0 以上 ${frames} 未満にしてください`;
}

/** `submit` の `boards[]` の 1 件（検査済み）：ボードの、送る画像。`media`＝素材の名前・`at`＝動画だけ：画像にしたコマ（印のコマ） */
export interface BoardSend {
  page: string;
  frame: string;
  media: string;
  at?: number;
  composite: string;
}

// ---- シーンの状態（F85） ----

/** ある時点の状態（`take` は、1 つ目のテイクなら持たない） */
type FrameSnapshot = NonNullable<FrameState['sent']>;

const FRAME_STATUSES: readonly FrameStatus[] = ['review', 'redo', 'adopted'];

const snapshot = (status: FrameStatus, take: string | undefined, media: string | undefined): FrameSnapshot => ({
  status,
  ...(take !== undefined ? { take } : {}),
  ...(media !== undefined ? { media } : {}),
});

const isDefault = (s: FrameSnapshot): boolean => s.status === 'review' && s.take === undefined && s.media === undefined;

/** 保存する形：送った状態が「確認中・1 つ目のテイク」なら `sent` を持たない。状態も送った状態もそうなら、null（持たない） */
function storedState(current: FrameSnapshot, sent: FrameSnapshot | undefined): FrameState | null {
  const last = sent && !isDefault(sent) ? sent : undefined;
  return isDefault(current) && !last ? null : { ...current, ...(last ? { sent: last } : {}) };
}

/** ページの、フレームの状態の表（なければ undefined。ページ名・`id` は `constructor` も通るので、自分のキーだけを読む） */
export const framesOf = (th: ThreadsFile, page: string): Record<string, FrameState> | undefined =>
  th.frames && Object.hasOwn(th.frames, page) ? th.frames[page] : undefined;

/** フレームの状態（なければ undefined） */
export const stateOf = (th: ThreadsFile, page: string, id: string): FrameState | undefined => {
  const states = framesOf(th, page);
  return states && Object.hasOwn(states, id) ? states[id] : undefined;
};

/** 状態を置く（null は消す）。空になった表は持たない（状態のないトピックの `threads.json` は、いままでどおり） */
export function putFrameState(th: ThreadsFile, page: string, id: string, state: FrameState | null): void {
  const states: Record<string, FrameState> = framesOf(th, page) ?? {};
  if (state) states[id] = state;
  else delete states[id];
  if (Object.keys(states).length) {
    th.frames ??= {};
    th.frames[page] = states;
    return;
  }
  if (!th.frames) return;
  delete th.frames[page];
  if (!Object.keys(th.frames).length) delete th.frames;
}

/**
 * 画面の「シーンの状態」の操作の表（`frameState`）：いまの状態（`current`）と、望む状態（`req`）から、保存する状態（null は持たない）。
 * `take` はそのフレームのテイクだけ（400）。`adopted` の `media` は、省略なら選んだ枠の現在の素材・指定はその枠の現在か `hist` の名前（400）。
 * 固定中に、テイク・素材だけを変えるのは 409。固定を外す（`review`・`redo`）と `media` は消える
 */
export function nextFrameState(
  frame: BoardFrame,
  current: FrameState | undefined,
  req: { status: unknown; take?: unknown; media?: unknown },
): FrameState | null {
  const status = FRAME_STATUSES.find((s) => s === req.status);
  if (!status) throw new HttpError(400, `status は ${FRAME_STATUSES.join('・')} のどれかです`);
  const slots = slotsOf(frame);
  const i = req.take == null ? 0 : slots.findIndex((s) => s.take === req.take);
  const slot = slots[i];
  if (!slot) throw new HttpError(400, 'このフレームに、そのテイクはありません');
  const take = i > 0 ? slot.take : undefined;
  let media: string | undefined;
  if (status === 'adopted') {
    const wanted = req.media ?? slot.name;
    media = [slot.name, ...(slot.asset?.hist.map(refMedia) ?? [])].find((m) => m === wanted);
    if (media === undefined)
      throw new HttpError(400, 'このフレームに、その素材はありません（現在の素材か、前の版の素材）');
    if (current?.status === 'adopted' && (current.take !== take || current.media !== media))
      throw new HttpError(409, '固定中はテイク・版を切り替えられません');
  }
  return storedState(snapshot(status, take, media), current?.sent);
}

/**
 * 版が進んだとき（`apply`）の、状態の引き継ぎ：フレームが消えたら状態も消す。「作り直し」のフレームの素材が変わったら「確認中」に戻す（送った状態も）。
 * 選んでいたテイクが消えたら外す（テイクは 1 つ目を省いて持つので、順番が変わっても、同じテイクを指すように持ち直す）
 */
export function carryFrameStates(th: ThreadsFile, page: string, prev: Board, next: Board): void {
  for (const [id, state] of Object.entries(framesOf(th, page) ?? {})) {
    const after = next.frames.find((f) => f.id === id);
    if (!after) {
      putFrameState(th, page, id, null);
      continue;
    }
    const before = prev.frames.find((f) => f.id === id);
    const retake = (take: string | undefined): string | undefined => {
      const chosen = take ?? before?.takes?.[0]?.id;
      return after.takes?.some((t, i) => i > 0 && t.id === chosen) ? chosen : undefined;
    };
    // 素材の差し替え・追加：前の版になかった名前の素材がある
    const names = new Set(before && slotsOf(before).map((s) => s.name));
    const redone = state.status === 'redo' && !!before && slotsOf(after).some((s) => !names.has(s.name));
    const sent = state.sent ?? { status: 'review' };
    putFrameState(
      th,
      page,
      id,
      storedState(
        snapshot(redone ? 'review' : state.status, retake(state.take), state.media),
        snapshot(redone ? 'review' : sent.status, retake(sent.take), sent.media),
      ),
    );
  }
}

/** 送る round の、状態の部分（`submit`） */
export interface FrameReport {
  states: RoundState[];
  locked: RoundLocked[];
  /** `states`・`locked` に出たページ（round の `pages` に載せる） */
  pages: string[];
}

export function createBoardRules(store: Pick<Store, 'pageOf' | 'pageFileOf' | 'tdir'>) {
  const { tdir, pageFileOf } = store;

  /** ボードのページの、最新版のボード（読めなければ 500：壊れたファイル） */
  function latestBoard(meta: Meta, page: string): Board {
    const pg = store.pageOf(meta, page);
    if (!pg) throw new HttpError(400, 'ページがありません');
    const board = readBoard(fs.readFileSync(pageFileOf(meta, page, pg.versions), 'utf8'));
    if (!board) throw new HttpError(500, 'ボードの版のファイルを読めません（壊れています）');
    return board;
  }

  /** 同じ `(page, frame, 素材, 印のコマ)` の、人の印（全コメントの合計。`except` のスレッドは数えない）に、`add` 個を足しても、`MARKS_PER_FRAME` 以内か。超えるなら 400。`comment`・`marks`・`restore` が、同じ数え方を使う */
  function assertMarksRoom(
    th: ThreadsFile,
    page: string,
    frameId: string,
    media: string,
    coma: number | undefined,
    add: number,
    except?: string,
  ): void {
    const used = th.threads
      .filter(
        (t) =>
          t.id !== except &&
          t.page === page &&
          t.origin === 'user' &&
          t.anchor?.board?.frame.id === frameId &&
          refMedia(t.anchor.board.frame) === media &&
          markFrameOf(t.anchor.board.at) === coma,
      )
      .reduce((n, t) => n + (t.anchor?.board?.marks?.length ?? 0), 0);
    if (used + add > MARKS_PER_FRAME)
      throw new HttpError(
        400,
        `${coma === undefined ? 'このフレームの、この画像' : 'この動画の、このコマ'}への印は、${MARKS_PER_FRAME} 個までです（いま ${used} 個）`,
      );
  }

  /**
   * ボードのフレームへのコメント（`anchor.board`）の検査：ボードのページで・フレームが最新版にあり・素材が現在の素材と同じ（最新の素材にだけ付けられる）・時刻が素材と合い（`atProblem`）・同じ `(page, frame, 素材, 印のコマ)` の人の印が、合計 60 まで
   * （`except`：その数から除く、いまのスレッド。**ロックの下で数える**：同時の 2 つのコメントが、上限を競って越えない）。手がかり（`n`・`title`・`rev`）は、最新のボードの値で付け直した印を返す
   */
  function boardAnchorOf(meta: Meta, th: ThreadsFile, page: string, ref: BoardRef, except?: string): BoardRef {
    if (store.pageOf(meta, page)?.kind !== 'board')
      throw new HttpError(
        400,
        `${page} は、ボードのページではありません（フレームへのコメントは、ボードのページにだけ付けられます）`,
      );
    const board = latestBoard(meta, page);
    const frame = board.frames.find((f) => f.id === ref.frame.id);
    if (!frame) throw new HttpError(400, 'フレームが、最新版のボードにありません');
    const media = refMedia(ref.frame);
    const slot = slotsOf(frame).find(
      (s) => s.name === media && (ref.frame.take === undefined || s.take === ref.frame.take),
    );
    if (!slot) {
      const what = ref.frame.video === undefined ? '画像' : '動画';
      throw new HttpError(400, `このフレームの${what}は、新しくなっています。最新の${what}に付けてください`);
    }
    const bad = atProblem(slot, ref.at, !!ref.marks?.length, 'anchor.board');
    if (bad) throw new HttpError(400, bad);
    if (ref.marks?.length) assertMarksRoom(th, page, frame.id, media, markFrameOf(ref.at), ref.marks.length, except);
    return boardRefOf(board, ref) as BoardRef; // フレームは、上で見つかっている
  }

  /** 画面の「シーンの状態」の相手：動画ボードの、最新版のフレーム（ほかは 400） */
  function stateFrameOf(meta: Meta, page: string, version: unknown, frameId: unknown): BoardFrame {
    const pg = store.pageOf(meta, page);
    if (!pg) throw new HttpError(400, 'ページがありません');
    if (Number(version) !== pg.versions) throw new HttpError(400, '最新版でだけ、状態を変えられます');
    const board = pg.kind === 'board' ? latestBoard(meta, page) : null;
    if (!board || !isVideoBoard(board)) throw new HttpError(400, `${page} は、動画ボードのページではありません`);
    const frame = board.frames.find((f) => f.id === frameId);
    if (!frame) throw new HttpError(400, 'フレームが、最新版のボードにありません');
    return frame;
  }

  /** 送る round の `states`（送った状態から変わったシーン）と `locked`（固定中のすべてのシーン）を作り、変わったシーンの `sent` を、いまの状態にする（`submit`。ロックの下） */
  function reportFrames(meta: Meta, th: ThreadsFile): FrameReport {
    const report: FrameReport = { states: [], locked: [], pages: [] };
    for (const page of Object.keys(meta.pages)) {
      if (!framesOf(th, page)) continue;
      const before = report.states.length + report.locked.length;
      latestBoard(meta, page).frames.forEach((f, i) => {
        const state = stateOf(th, page, f.id);
        if (!state) return;
        const slot = shownSlot(f, state);
        const scene = { page, frame: f.id, n: i + 1, title: f.title };
        const media = slot.kind === 'video' ? { video: slot.name } : { image: slot.name };
        if (state.status === 'adopted')
          report.locked.push({ ...scene, ...(slot.take !== undefined ? { take: slot.take } : {}), ...media });
        if (!stateChanged(state, f)) return;
        const first = f.takes?.[0]?.id;
        const from = state.sent?.take ?? first;
        const to = state.take ?? first;
        report.states.push({
          ...scene,
          status: { from: state.sent?.status ?? 'review', to: state.status },
          ...(from !== undefined && to !== undefined && from !== to ? { take: { from, to } } : {}),
          ...media,
        });
        const current = snapshot(state.status, state.take, state.media);
        putFrameState(th, page, f.id, storedState(current, current));
      });
      if (report.states.length + report.locked.length > before) report.pages.push(page);
    }
    return report;
  }

  /** `submit` の `boards[]` の検査（形・名前・`assets/` にあること・同じ `(page, frame, image)` が 1 枚）。送るコメントとの対応は、呼ぶ側が見る */
  function normBoardSends(slug: string, list: unknown): BoardSend[] {
    if (list == null) return [];
    if (!Array.isArray(list) || list.length > BOARD_FRAMES_MAX)
      throw new HttpError(400, `送る画像は、配列で、${BOARD_FRAMES_MAX} 件までです`);
    const seen = new Set<string>();
    return list.map((x, i) => {
      const w = `boards[${i}]`;
      if (!x || typeof x !== 'object' || Array.isArray(x))
        throw new HttpError(400, `${w} はオブジェクトで指定してください`);
      const o = x as Record<string, unknown>;
      const page = Object.hasOwn(o, 'page') ? o.page : undefined;
      const frame = Object.hasOwn(o, 'frame') ? o.frame : undefined;
      // 画像は `image`・動画は `video` と `at`（画像にしたコマ）
      const video = Object.hasOwn(o, 'video');
      const media = video
        ? Object.hasOwn(o, 'image')
          ? null
          : boardVideoName(o.video)
        : Object.hasOwn(o, 'image')
          ? boardImageName(o.image)
          : null;
      const rawAt = Object.hasOwn(o, 'at') ? o.at : undefined;
      const at = video ? int(rawAt, 0, BOARD_VIDEO_MAX_FRAMES - 1) : rawAt === undefined ? undefined : null;
      const composite = Object.hasOwn(o, 'composite') ? o.composite : undefined;
      if (
        typeof page !== 'string' ||
        typeof frame !== 'string' ||
        !BOARD_ID.test(frame) ||
        media === null ||
        at === null
      )
        throw new HttpError(
          400,
          `${w} は ${video ? '{ page, frame, video, at, composite }' : '{ page, frame, image, composite }'} で指定してください`,
        );
      if (typeof composite !== 'string' || !IMG_NAME_RE.test(composite))
        throw new HttpError(400, `${w}.composite の画像の名前が不正です`);
      if (!fs.existsSync(path.join(tdir(slug), 'assets', composite)))
        throw new HttpError(400, `${w}.composite の画像がありません`);
      const key = `${page}\0${frame}\0${media}\0${at}`;
      if (seen.has(key))
        throw new HttpError(
          400,
          `${w}: 同じフレーム・同じ${video ? '動画・同じコマ' : '画像'}の、送る画像が、2 枚あります`,
        );
      seen.add(key);
      return { page, frame, media, ...(at !== undefined ? { at } : {}), composite };
    });
  }

  return { assertMarksRoom, boardAnchorOf, normBoardSends, stateFrameOf, reportFrames };
}

/**
 * 送る画像（`s`）は、このスレッドの位置（`board`）の、フレーム・素材・コマか：**送る画像に入る印か時刻を持つコメントだけ**（`sendsMarks`：人が作った・印か時刻のある・最初の発言が未送信・未解決。画面の合成と、同じ条件。
 * AI が付けた印・送信済みへの続報だけ・解決の変更だけのコメントには、付かない）
 */
export const matchesSend = (t: Thread, s: BoardSend): boolean => {
  const ref = t.anchor?.board;
  return (
    sendsMarks(t) &&
    t.page === s.page &&
    ref?.frame.id === s.frame &&
    refMedia(ref.frame) === s.media &&
    markFrameOf(ref.at) === s.at
  );
};

/**
 * 送った round に残る、ボードの位置：`frame`・`at`・`marks`（保存したとおり）・`no`（`boardNo`：印か時刻のあるコメントだけ）・送る画像の絶対パス（同じフレーム・素材・コマのコメントすべてに、同じもの。
 * そのコマに印があれば `composite`、なければ `still`）。キーの順は `frame,at,marks,no,composite|still`
 */
export function roundBoardOf(t: Thread, th: ThreadsFile, sends: readonly BoardSend[], assets: string): RoundBoardRef {
  const ref = t.anchor?.board as BoardRef; // 呼ぶ側が、`anchor.board` を見ている
  // 番号・送る画像は、送る画像に入る印だけ（`sendsMarks`：画面の合成と同じ条件）。続報だけ・解決の変更だけのコメントの `marks` は、保存したとおり付くが、番号・画像は付かない
  const no = sendsMarks(t) ? boardNo(th.threads, t.page, ref.frame.id, t.id) : null;
  const send = sends.find((s) => matchesSend(t, s));
  const marked = !!send && th.threads.some((x) => matchesSend(x, send) && hasMarks(x.anchor));
  return {
    frame: ref.frame,
    ...(ref.at ? { at: ref.at } : {}),
    ...(ref.marks?.length ? { marks: ref.marks } : {}),
    ...(no !== null ? { no } : {}),
    ...(send ? { [marked ? 'composite' : 'still']: path.join(assets, send.composite) } : {}),
  };
}
