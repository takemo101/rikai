// 画面（ブラウザ）からの操作：画像の添付（attach）・コメント・返信・回答・編集・削除・削除の取り消し・位置の付け直し（reanchor）とその取り消し（unreanchor）・解決・Submit・終了。HTTP の POST /api/<名前> と同じ名前。
// ストアと、フック（全トピックが閉じたときの動き）は、createActions の引数で渡す（モジュールの状態を持たない）。
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AnswerBody,
  AttachBody,
  CommentBody,
  DeleteBody,
  EditBody,
  EndBody,
  MarksBody,
  ReanchorBody,
  ReplyBody,
  ResolveBody,
  RestoreBody,
  SubmitBody,
  UnreanchorBody,
} from '../shared/api';
import {
  BOARD_FRAMES_MAX,
  BOARD_ID,
  BOARD_LABELS,
  type Board,
  boardImageName,
  boardNo,
  boardRefOf,
  readBoard,
  sendsMarks,
} from '../shared/board';
import { hasMarks, MARKS_PER_FRAME, normMarks } from '../shared/boardMarks';
import { parseFrameMeta } from '../shared/htmlapp-bridge';
import { IMG_MAX_N } from '../shared/image';
import type {
  Anchor,
  BoardRef,
  FrameMeta,
  Message,
  Meta,
  Round,
  RoundBoardRef,
  RoundItem,
  RoundMessage,
  RoundPage,
  Thread,
  ThreadsFile,
} from '../shared/types';
import { UNDO_GRACE_MS, UNDO_WINDOW_MS } from '../shared/undo';
import { normAnchor } from './anchor';
import { normAnswer } from './ask';
import { decodeImage, IMG_NAME_RE } from './image';
import { allTopicsClosed, kindEntry, nextId, type Store } from './store';
import { HttpError, now, str } from './util';

/** 全トピックが閉じたときの動き。既定は何もしない。サーバーのプロセス（rikai serve）が、「いつ終わるか」の待ちを始める処理を入れる（すぐには終わらない：閲覧が続く）。テストでも差し替える */
export interface ActionHooks {
  allClosed?: () => void;
}

/** 終了したトピックは、閲覧専用（F54）：書き込みの操作は、すべてここで断る。ロックの下（mutate の中）で読んだ meta で決める（終了と、書き込みが、すれ違わない） */
function assertOpen(meta: Meta): void {
  if (meta.closed)
    throw new HttpError(
      409,
      'このトピックはレビューを終了しています（閲覧専用）。書き込むには、rikai open で開き直してください',
    );
}

/**
 * 削除の記録（F60）：`delete` が覚え、`restore` が、同じ ID・同じ位置に戻す。サーバーのメモリだけに持つ（`createActions` ごと。ファイルには書かない）：
 * 戻せるのは、数秒だけ・戻す中身は、画面から受けず、削除したときに、サーバーが取っておいたものだけ（画面を信用しない・検査の二重化をしない）。サーバーが再起動したら、戻せない（正しく断る）
 */
type UndoWhat =
  | { kind: 'thread'; thread: Thread; index: number }
  | { kind: 'message'; threadId: string; msg: Message; index: number };
interface UndoEntry {
  topic: string;
  /** 削除の時刻（ms） */
  at: number;
  /** 削除したときの round。AI に送ったあと（round が進んだあと）は、戻さない */
  round: number;
  what: UndoWhat;
}

function findThread(th: ThreadsFile, id: string): Thread {
  const t = th.threads.find((x) => x.id === id);
  if (!t) throw new HttpError(404, `スレッドがありません: ${id}`);
  return t;
}
function findUnsentUserMsg(t: Thread, id: string): Message {
  const m = t.messages.find((x) => x.id === id);
  if (m?.author !== 'user') throw new HttpError(404, 'メッセージがありません');
  if (m.sent) throw new HttpError(400, '送信済みのメッセージは変更できません');
  return m;
}

// 解決の状態を変える（「解決」・「再開」・返信による再開で共通）。AI が最後に知っている状態と比べて、AI に送る変更かを決める。
// 知っている状態は、変更が未送信（resolveSent が false）ならいまの逆、送信済みならいまと同じ。
// 「解決」→「再開」のように元に戻したときは、送る変更にしない（何も変わっていないのに通知になるため）
function setResolved(t: Thread, want: boolean): void {
  const known = t.resolveSent ? t.resolved : !t.resolved;
  t.resolved = want;
  t.resolveSent = want === known;
}

/** AI に渡す、メッセージの要約。値のあるものだけ（null・undefined は省く）を、型の付いたまま写す。添付の画像は、AI が読めるよう、ファイルの絶対パスで渡す */
function compactMessage(m: Message, assetsDir: string): RoundMessage {
  const { text, frameMeta, ask, answer, to, page, revision, images } = m;
  return {
    id: m.id,
    author: m.author,
    kind: m.kind,
    ...(text != null ? { text } : {}),
    ...(frameMeta != null ? { frameMeta } : {}),
    ...(ask != null ? { ask } : {}),
    ...(answer != null ? { answer } : {}),
    ...(to != null ? { to } : {}),
    ...(page != null ? { page } : {}),
    ...(revision != null ? { revision } : {}),
    ...(images?.length ? { images: images.map((n) => path.join(assetsDir, n)) } : {}),
  };
}

/** スライド全体を指す位置（ラベル・確認問題）：`slide` だけで、文・要素・範囲を持たない */
const isSlideWide = (a: Anchor): boolean => !!a.slide && !a.quote && !a.sel && !a.rect;

/** ボードのフレーム全体を指す位置（ラベル・全体へのコメント）：`board` があり、印（`marks`）がなく、文・要素・範囲を持たない */
const isFrameWide = (a: Anchor): boolean => !!a.board && !a.board.marks?.length && !a.quote && !a.sel && !a.rect;

/**
 * `t` は、このページのこのフレーム（同じ画像）に、人が作った、同じ文の、未送信・メッセージ 1 つ（画像なし）のスレッドか（ラベルの重複）。
 * 未解決に限る。**ただし「わかった」は、作ってすぐ解決にする**ので、解決済みでも、同じものと見る
 */
function sameFrameComment(t: Thread, page: string, a: Anchor, text: string): boolean {
  const m = t.messages[0];
  const ok = BOARD_LABELS.find((l) => l.id === 'ok')?.text;
  return (
    t.page === page &&
    t.origin === 'user' &&
    (!t.resolved || text === ok) &&
    !!t.anchor &&
    isFrameWide(t.anchor) &&
    t.anchor.board?.frame.id === a.board?.frame.id &&
    t.anchor.board?.frame.image === a.board?.frame.image &&
    t.messages.length === 1 &&
    m?.author === 'user' &&
    !m.sent &&
    !m.images?.length &&
    m.text === text
  );
}

/** `t` は、このページのこのスライドに、人が作った、同じ文の、未解決・未送信・メッセージ 1 つ（画像なし）のスレッドか（ラベルの重複：Q7） */
function sameSlideComment(t: Thread, page: string, a: Anchor, text: string): boolean {
  const m = t.messages[0];
  return (
    t.page === page &&
    t.origin === 'user' &&
    !t.resolved &&
    !!t.anchor &&
    isSlideWide(t.anchor) &&
    t.anchor.slide?.id === a.slide?.id &&
    t.messages.length === 1 &&
    m?.author === 'user' &&
    !m.sent &&
    !m.images?.length &&
    m.text === text
  );
}

/** `submit` の `boards[]` の 1 件（検査済み）：ボードの、送る画像 */
interface BoardSend {
  page: string;
  frame: string;
  image: string;
  composite: string;
}

export function createActions(store: Store, hooks: ActionHooks = {}) {
  const { tdir, pageFileOf, mutate } = store;

  /** ボードのページの、最新版のボード（読めなければ 500：壊れたファイル） */
  function latestBoard(meta: Meta, page: string): Board {
    const pg = store.pageOf(meta, page);
    if (!pg) throw new HttpError(400, 'ページがありません');
    const board = readBoard(fs.readFileSync(pageFileOf(meta, page, pg.versions), 'utf8'));
    if (!board) throw new HttpError(500, 'ボードの版のファイルを読めません（壊れています）');
    return board;
  }

  /** 同じ `(page, frame, image)` の、人の印（全コメントの合計。`except` のスレッドは数えない）に、`add` 個を足しても、`MARKS_PER_FRAME` 以内か。超えるなら 400。`comment`・`marks`・`restore` が、同じ数え方を使う */
  function assertMarksRoom(
    th: ThreadsFile,
    page: string,
    frame: { id: string; image: string },
    add: number,
    except?: string,
  ): void {
    const used = th.threads
      .filter(
        (t) =>
          t.id !== except &&
          t.page === page &&
          t.origin === 'user' &&
          t.anchor?.board?.frame.id === frame.id &&
          t.anchor.board.frame.image === frame.image,
      )
      .reduce((n, t) => n + (t.anchor?.board?.marks?.length ?? 0), 0);
    if (used + add > MARKS_PER_FRAME)
      throw new HttpError(400, `このフレームの、この画像への印は、${MARKS_PER_FRAME} 個までです（いま ${used} 個）`);
  }

  /**
   * ボードのフレームへのコメント（`anchor.board`）の検査：ボードのページで・フレームが最新版にあり・画像が現在の画像と同じ（最新の画像にだけ付けられる）・同じ `(page, frame, image)` の人の印が、合計 60 まで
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
    if (frame.image !== ref.frame.image)
      throw new HttpError(400, 'このフレームの画像は、新しくなっています。最新の画像に付けてください');
    if (ref.marks?.length) assertMarksRoom(th, page, frame, ref.marks.length, except);
    return boardRefOf(board, ref) as BoardRef; // フレームは、上で見つかっている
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
      const image = Object.hasOwn(o, 'image') ? boardImageName(o.image) : null;
      const composite = Object.hasOwn(o, 'composite') ? o.composite : undefined;
      if (typeof page !== 'string' || typeof frame !== 'string' || !BOARD_ID.test(frame) || image === null)
        throw new HttpError(400, `${w} は { page, frame, image, composite } で指定してください`);
      if (typeof composite !== 'string' || !IMG_NAME_RE.test(composite))
        throw new HttpError(400, `${w}.composite の画像の名前が不正です`);
      if (!fs.existsSync(path.join(tdir(slug), 'assets', composite)))
        throw new HttpError(400, `${w}.composite の画像がありません`);
      const key = `${page}\0${frame}\0${image}`;
      if (seen.has(key)) throw new HttpError(400, `${w}: 同じフレーム・同じ画像の、送る画像が、2 枚あります`);
      seen.add(key);
      return { page, frame, image, composite };
    });
  }

  // 添付の画像の名前の一覧を検査する（形式・枚数・assets/ にあること）。名前は、サーバーが決めたもの（attach の返り値）だけを受ける
  function normImages(slug: string, list: unknown): string[] {
    if (list == null) return [];
    if (!Array.isArray(list) || list.length > IMG_MAX_N) throw new HttpError(400, `画像は ${IMG_MAX_N} 枚までです`);
    const names: unknown[] = [...new Set<unknown>(list)];
    for (const n of names) {
      if (typeof n !== 'string' || !IMG_NAME_RE.test(n)) throw new HttpError(400, '画像の名前が不正です');
      if (!fs.existsSync(path.join(tdir(slug), 'assets', n))) throw new HttpError(400, '画像がありません');
    }
    return names as string[];
  }

  // 枠から取った情報（F45）：画面を信用せず、受けたときに 1 度だけ検査する（`parseFrameMeta`。見えない文字は見える形にして、新しいオブジェクトで保存する）。ない（null・省略）なら、なし
  function normFrameMeta(v: unknown): FrameMeta | undefined {
    if (v == null) return undefined;
    const r = parseFrameMeta(v);
    if (!r.ok) throw new HttpError(r.tooBig ? 413 : 400, r.reason);
    return r.meta;
  }

  // 削除の記録。時間切れのものは、削除・取り消しのたびに掃く（残り続けない）
  const journal = new Map<string, UndoEntry>();
  const expired = (e: UndoEntry, t: number): boolean => t - e.at > UNDO_WINDOW_MS + UNDO_GRACE_MS;
  function sweep(t: number): void {
    for (const [id, e] of journal) if (expired(e, t)) journal.delete(id);
  }

  return {
    // 画像を assets/ に保存し、名前を返す。名前は、中身から決める（同じ画像は、同じ名前＝重ならない）。ロックの下で書く。
    // `written` を通さない（失敗しても、戻さない）：名前が中身のハッシュなので、書けたファイルが残っても、どのトピックのデータからも参照されず、同じ画像を送り直せば、そのまま使われる（無害）
    attach(b: AttachBody): { name: string } {
      const { buf, name } = decodeImage(b.data);
      return mutate(b.topic, (meta) => {
        assertOpen(meta);
        const file = path.join(tdir(meta.slug), 'assets', name);
        if (!fs.existsSync(file)) {
          fs.mkdirSync(path.dirname(file), { recursive: true }); // 空のフォルダは、git が持たない・手で消えることがある（submit の rounds/ と同じ）
          const tmp = `${file}.${process.pid}.tmp`;
          fs.writeFileSync(tmp, buf);
          fs.renameSync(tmp, file);
        }
        return { name };
      });
    },
    comment(b: CommentBody): { thread: string } {
      return mutate(b.topic, (meta, th) => {
        assertOpen(meta);
        const pg = store.pageOf(meta, b.page);
        if (!pg) throw new HttpError(400, 'ページがありません');
        if (Number(b.version) !== pg.versions) throw new HttpError(400, '最新版にだけコメントできます');
        const text = str(b.text).trim();
        const images = normImages(meta.slug, b.images);
        const boardErrs: string[] = [];
        const anchor = normAnchor(b.anchor, { errs: boardErrs, w: 'anchor.board' });
        if (boardErrs.length) throw new HttpError(400, boardErrs.join('\n'));
        if (!text && !images.length && !hasMarks(anchor)) throw new HttpError(400, 'コメントが空です');
        const frameMeta = normFrameMeta(b.frameMeta);
        if (anchor?.board) anchor.board = boardAnchorOf(meta, th, b.page, anchor.board);
        // スライド全体を指すコメント（ラベル：F73）の重複（Q7）：同じスライド・同じ文の、人が作った・未解決・未送信のスレッドがあれば、新しく作らず、その ID を返す（冪等：連打・2 つのタブで、画面の判断が間に合わないときの保険）
        // ボードのフレーム全体を指すコメント（ラベル：F78）も、同じ（同じフレーム・同じ画像）
        const same =
          anchor && !images.length
            ? th.threads.find((x) =>
                isSlideWide(anchor)
                  ? sameSlideComment(x, b.page, anchor, text)
                  : isFrameWide(anchor) && sameFrameComment(x, b.page, anchor, text),
              )
            : undefined;
        if (same) return { thread: same.id };
        const t: Thread = {
          id: nextId(th, 't'),
          page: b.page,
          version: pg.versions,
          anchor,
          resolved: false,
          resolveSent: true,
          createdAt: now(),
          origin: 'user',
          messages: [
            {
              id: nextId(th, 'm'),
              author: 'user',
              kind: 'comment',
              at: now(),
              text,
              ...(frameMeta ? { frameMeta } : {}),
              ...(images.length ? { images } : {}),
              sent: false,
            },
          ],
        };
        th.threads.push(t);
        return { thread: t.id };
      });
    },
    reply(b: ReplyBody): Record<string, never> {
      return mutate(b.topic, (meta, th) => {
        assertOpen(meta);
        const t = findThread(th, b.thread);
        const text = str(b.text).trim();
        const images = normImages(meta.slug, b.images);
        if (!text && !images.length) throw new HttpError(400, '返信が空です');
        if (t.resolved) setResolved(t, false);
        t.messages.push({
          id: nextId(th, 'm'),
          author: 'user',
          kind: 'followup',
          at: now(),
          text,
          ...(images.length ? { images } : {}),
          sent: false,
        });
        return {};
      });
    },
    answer(b: AnswerBody): Record<string, never> {
      return mutate(b.topic, (meta, th) => {
        assertOpen(meta);
        const t = findThread(th, b.thread);
        const q = t.messages.find((m) => m.id === b.msg && m.author === 'ai' && m.ask);
        if (!q?.ask) throw new HttpError(404, '質問がありません');
        if (t.messages.some((m) => m.kind === 'answer' && m.to === q.id && m.sent))
          throw new HttpError(400, '送信済みの回答は変えられません');
        const old = t.messages.find((m) => m.kind === 'answer' && m.to === q.id && !m.sent);
        if (b.answer == null) {
          if (old) t.messages.splice(t.messages.indexOf(old), 1);
          return {};
        }
        const answer = normAnswer(q.ask, b.answer);
        if (old) {
          old.answer = answer;
          old.at = now();
        } else
          t.messages.push({
            id: nextId(th, 'm'),
            author: 'user',
            kind: 'answer',
            at: now(),
            to: q.id,
            answer,
            sent: false,
          });
        return {};
      });
    },
    edit(b: EditBody): Record<string, never> {
      return mutate(b.topic, (meta, th) => {
        assertOpen(meta);
        const t = findThread(th, b.thread);
        const m = findUnsentUserMsg(t, b.msg);
        if (m.kind === 'answer') throw new HttpError(400, '回答は選び直してください');
        const text = str(b.text).trim();
        // 印のあるコメントは、印だけでも、コメントになる（最初の発言の本文を、空にできる）
        if (!text && !m.images?.length && !(m === t.messages[0] && hasMarks(t.anchor)))
          throw new HttpError(400, '空にはできません');
        m.text = text;
        return {};
      });
    },
    // 未送信のコメントの、書き込みの印（F79）を置き換える：まとめる（前のコメントの印に足す）・消しゴム（残す印だけを渡す）・全部消す（空の配列）。
    // 人が作った・すべての発言が未送信・ボードのフレームに付いたコメントだけ（**送信済みの印は、消せない**：履歴）。最新版のボードの、同じ画像のフレームにだけ。印は、`normMarks` が検査し、同じ `(page, frame, image)` の合計 60 まで（いまのスレッドの分は、置き換える）
    marks(b: MarksBody): { thread: string } {
      return mutate(b.topic, (meta, th) => {
        assertOpen(meta);
        const t = findThread(th, b.thread);
        const ref = t.anchor?.board;
        if (t.origin !== 'user' || !t.anchor || !ref)
          throw new HttpError(
            400,
            'このコメントには、書き込みの印を付けられません（人が作った、ボードのフレームへのコメントだけ）',
          );
        if (!t.messages.every((m) => m.author === 'user' && !m.sent))
          throw new HttpError(400, '送信済みのコメントの印は、変えられません');
        if (!Array.isArray(b.marks))
          throw new HttpError(400, 'marks は配列で指定してください（印を消すときは、空の配列）');
        const errs: string[] = [];
        const marks = normMarks(b.marks, 'marks', errs);
        if (errs.length || !marks) throw new HttpError(400, errs.join('\n'));
        boardAnchorOf(meta, th, t.page, { frame: ref.frame, marks }, t.id);
        if (!marks.length && t.messages.every((m) => !m.text && !m.images?.length))
          throw new HttpError(400, '印を消すと、コメントが空になります。コメントごと、削除してください');
        t.anchor = { ...t.anchor, board: { frame: ref.frame, ...(marks.length ? { marks } : {}) } };
        return { thread: t.id };
      });
    },
    // 未送信の自分の発言を消す。最後の発言なら、スレッドごと。**戻せるように、消したものを、サーバーが覚える**（`restore`）。画像のファイル（assets/）は、消さない（どの操作も、消さない）
    delete(b: DeleteBody): { undo: string; round: number } {
      const { what, round } = mutate(b.topic, (meta, th): { what: UndoWhat; round: number } => {
        assertOpen(meta);
        const t = findThread(th, b.thread);
        const m = findUnsentUserMsg(t, b.msg);
        const index = t.messages.indexOf(m);
        t.messages.splice(index, 1);
        if (t.messages.length) return { what: { kind: 'message', threadId: t.id, msg: m, index }, round: meta.round };
        const tIndex = th.threads.indexOf(t);
        th.threads.splice(tIndex, 1);
        return { what: { kind: 'thread', thread: { ...t, messages: [m] }, index: tIndex }, round: meta.round };
      });
      const at = Date.now();
      sweep(at);
      const undo = randomUUID();
      journal.set(undo, { topic: b.topic, at, round, what });
      return { undo, round };
    },
    // 削除を取り消す：同じ ID・同じ位置（スレッドの並び・スレッドの中の並び）に戻す。ロックの下で、すべて確かめてから戻す（mutate：どれかが違えば、何も書かない）。
    // 戻さないもの：終了したトピック・時間切れ・AI に送ったあと（round が進んだ）・同じ ID が、すでにあるもの（二重に戻さない）・戻す先のスレッド／ページがないもの
    restore(b: RestoreBody): { thread: string } {
      const e = journal.get(b.undo);
      const r = mutate(b.topic, (meta, th) => {
        assertOpen(meta);
        if (!e || e.topic !== meta.slug)
          throw new HttpError(404, '元に戻せる削除がありません（時間が過ぎたか、すでに戻しました）');
        if (expired(e, Date.now()))
          throw new HttpError(410, `元に戻せる時間（${UNDO_WINDOW_MS / 1000} 秒）が過ぎました`);
        if (meta.round !== e.round) throw new HttpError(409, 'AI に送ったあとは、元に戻せません');
        const w = e.what;
        if (w.kind === 'thread') {
          if (!meta.pages[w.thread.page]) throw new HttpError(400, 'ページがありません');
          if (th.threads.some((t) => t.id === w.thread.id)) throw new HttpError(409, 'このコメントは、すでにあります');
          // 削除のあとに、別のコメントが、空いた分を使っていれば、戻すと上限（1 フレーム・1 画像で 60 個）を超える：戻さない
          const ref = w.thread.origin === 'user' ? w.thread.anchor?.board : undefined;
          if (ref?.marks?.length) assertMarksRoom(th, w.thread.page, ref.frame, ref.marks.length);
          th.threads.splice(Math.min(w.index, th.threads.length), 0, w.thread);
          return { thread: w.thread.id };
        }
        const t = th.threads.find((x) => x.id === w.threadId);
        if (!t) throw new HttpError(404, 'コメントのスレッドがなくなっているので、戻せません');
        if (t.messages.some((m) => m.id === w.msg.id)) throw new HttpError(409, 'このコメントは、すでにあります');
        t.messages.splice(Math.min(w.index, t.messages.length), 0, w.msg);
        return { thread: t.id };
      });
      journal.delete(b.undo); // 1 回だけ（書き込みが済んだあと：失敗したら、記録は残す）
      sweep(Date.now());
      return r;
    },
    // 手動の付け直し（F70）：位置（`anchor`）を、最新版の本文の、別の位置に付け直す。**スレッド・発言は、そのまま**。付け直す前の位置は、`reanchor.from` に残す（「元に戻す」と、元の引用）。
    // 位置を付けた版（`version`）は、付け直した版（最新版）になる（コメントの位置を求める版・`where`・差分と、そろえる。元の版は `reanchor.fromVersion`）。画面を信用しない：版（最新版だけ）・位置の形（`normAnchor`）を、ロックの下で確かめる
    reanchor(b: ReanchorBody): { thread: string } {
      return mutate(b.topic, (meta, th) => {
        assertOpen(meta);
        const t = findThread(th, b.thread);
        if (!t.anchor) throw new HttpError(400, 'このコメントには、付け直す位置がありません');
        if (t.anchor.board) throw new HttpError(400, 'ボードのフレームへのコメントは、付け直せません');
        const pg = meta.pages[t.page];
        if (!pg) throw new HttpError(400, 'ページがありません');
        if (Number(b.version) !== pg.versions) throw new HttpError(400, '最新版にだけ付け直せます');
        const anchor = normAnchor(b.anchor);
        if (!anchor || !(anchor.quote || anchor.blockHash || anchor.blockId) || anchor.board)
          throw new HttpError(400, '付け直す位置が不正です');
        t.reanchor = { from: t.anchor, fromVersion: t.version, at: now() };
        t.anchor = anchor;
        t.version = pg.versions;
        return { thread: t.id };
      });
    },
    // 付け直しを元に戻す（F70）：記録の `from` と、元の版に戻し、記録を消す
    unreanchor(b: UnreanchorBody): { thread: string } {
      return mutate(b.topic, (meta, th) => {
        assertOpen(meta);
        const t = findThread(th, b.thread);
        if (!t.reanchor) throw new HttpError(409, 'このコメントは、付け直していません');
        t.anchor = t.reanchor.from;
        t.version = t.reanchor.fromVersion;
        delete t.reanchor;
        return { thread: t.id };
      });
    },
    resolve(b: ResolveBody): Record<string, never> {
      return mutate(b.topic, (meta, th) => {
        assertOpen(meta);
        const t = findThread(th, b.thread);
        setResolved(t, !!b.resolved);
        return {};
      });
    },
    submit(b: SubmitBody): { round: number } {
      return mutate(b.topic, (meta, th, written) => {
        assertOpen(meta);
        const assets = path.join(tdir(meta.slug), 'assets');
        const compact = (m: Message): RoundMessage => compactMessage(m, assets);
        const sends = normBoardSends(meta.slug, b.boards);
        const items: RoundItem[] = [];
        const sending: Thread[] = []; // 今回送るスレッド（`items` の元）
        const files: Record<string, RoundPage> = {};
        for (const t of th.threads) {
          const fresh = t.messages.filter((m) => m.author === 'user' && !m.sent);
          const resolveChange = t.resolveSent === false;
          if (!fresh.length && !resolveChange) continue;
          const pg = meta.pages[t.page];
          files[t.page] = {
            title: pg.title,
            version: pg.versions,
            file: pageFileOf(meta, t.page, pg.versions),
            ...kindEntry(pg.kind ?? 'md'),
          };
          sending.push(t);
          items.push({
            thread: t.id,
            page: t.page,
            createdOnVersion: t.version,
            latestVersion: pg.versions,
            anchor: t.anchor
              ? {
                  quote: t.anchor.quote,
                  label: t.anchor.label,
                  prefix: t.anchor.prefix,
                  suffix: t.anchor.suffix,
                  ...(t.anchor.rect ? { region: t.anchor.rect } : {}),
                  ...(t.anchor.sel ? { sel: t.anchor.sel } : {}),
                  ...(t.anchor.slide ? { slide: t.anchor.slide } : {}),
                  ...(t.anchor.flow ? { flow: t.anchor.flow } : {}),
                  ...(t.anchor.board ? { board: roundBoardOf(t, th, sends, assets) } : {}),
                }
              : null,
            ...(resolveChange ? { userMarked: t.resolved ? ('resolved' as const) : ('reopened' as const) } : {}),
            history: t.messages.filter((m) => !fresh.includes(m)).map(compact),
            new: fresh.map(compact),
          });
        }
        // 送る画像は、送るコメント（印のあるもの）の、フレーム・画像と、そろうものだけ（画面の不具合・無関係な画像を、別のフレームの `composite` にしない）
        for (const s of sends)
          if (!sending.some((t) => matchesSend(t, s)))
            throw new HttpError(400, `送る画像が、送るコメントと合いません（${s.page}・${s.frame}）`);
        const note = str(b.note, 5000).trim();
        if (!items.length && !note) throw new HttpError(400, '送るコメントがありません');
        const round = ++meta.round;
        for (const t of th.threads) {
          for (const m of t.messages)
            if (m.author === 'user' && !m.sent) {
              m.sent = true;
              m.round = round;
            }
          t.resolveSent = true;
        }
        meta.pending = [...(meta.pending || []), round];
        const rec: Round = {
          round,
          status: 'pending',
          submittedAt: now(),
          topic: meta.slug,
          ...(note ? { overallNote: note } : {}),
          pages: files,
          items,
        };
        const rounds = path.join(tdir(meta.slug), 'rounds');
        written.makeDir(rounds); // 失敗したら、mutate が、作ったフォルダ・記録を消す
        written.saveJson(path.join(rounds, `${String(round).padStart(3, '0')}.json`), rec);
        return { round };
      });
    },
    end(b: EndBody): Record<string, never> {
      const r = mutate(b.topic, (meta) => {
        meta.closed = true;
        return {} as Record<string, never>;
      });
      if (allTopicsClosed(store)) hooks.allClosed?.();
      return r;
    },
  };
}

/**
 * 送る画像（`s`）は、このスレッドの位置（`board`）の、フレーム・画像か：**送る画像に入る印を持つコメントだけ**（`sendsMarks`：人が作った・印のある・最初の発言が未送信・未解決。画面の合成と、同じ条件。
 * AI が付けた印・送信済みへの続報だけ・解決の変更だけのコメントには、付かない）
 */
const matchesSend = (t: Thread, s: BoardSend): boolean =>
  sendsMarks(t) && t.page === s.page && t.anchor?.board?.frame.id === s.frame && t.anchor.board.frame.image === s.image;

/**
 * 送った round に残る、ボードの位置：`frame`・`marks`（保存したとおり）・`no`（`boardNo`：印のあるコメントだけ）・`composite`（送る画像の絶対パス：同じフレーム・同じ画像の、印のあるコメントすべてに、同じもの）。
 * キーの順は `frame,marks,no,composite`
 */
function roundBoardOf(t: Thread, th: ThreadsFile, sends: readonly BoardSend[], assets: string): RoundBoardRef {
  const ref = t.anchor?.board as BoardRef; // 呼ぶ側が、`anchor.board` を見ている
  // 番号・送る画像は、送る画像に入る印だけ（`sendsMarks`：画面の合成と同じ条件）。続報だけ・解決の変更だけのコメントの `marks` は、保存したとおり付くが、番号・画像は付かない
  const no = sendsMarks(t) ? boardNo(th.threads, t.page, ref.frame.id, t.id) : null;
  const send = sends.find((s) => matchesSend(t, s));
  return {
    frame: ref.frame,
    ...(ref.marks?.length ? { marks: ref.marks } : {}),
    ...(no !== null ? { no } : {}),
    ...(send ? { composite: path.join(assets, send.composite) } : {}),
  };
}

export type Actions = ReturnType<typeof createActions>;
