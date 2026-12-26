// SKILL.md の eval：ケースから、使い捨ての作り物のプロジェクト（/tmp）を組み立てる。
// 人のコメント・Submit は、本物の actions を通し、AI が受け取る出力（poll の feedback・status）も、本物の agent が出す形。
// apply の検査も、本物の cmdApply を使う（検査を作り直さない）。利用者の .rikai・ホーム・実際のリポジトリには、触れない。

import fs from 'node:fs';
import path from 'node:path';
import { createActions } from '../src/server/actions';
import { type Agent, createAgent, type PeekResult } from '../src/server/agent';
import { createStore } from '../src/server/store';
import { HttpError } from '../src/server/util';
import { type BOARD_LABELS, type Board, boardLabelOfText, readBoard } from '../src/shared/board';
import { markFrameOf, slotsOf } from '../src/shared/boardMedia';
import { type Flow, readFlow } from '../src/shared/flow';
import { MOCK_MEDIA_NAME, mediaNamesIn, mockMedia } from './board-assets';
import { visibleText } from './html-page';
import type { Applied, ScoreSpec } from './score';
import type { CommentSpec, EvalCase } from './types';

export const TOPIC = 'eval';
const TMP = '/tmp';
const CONTEXT = 64;

type Feedback = Extract<PeekResult, { status: 'feedback' }>;

export interface Fixture {
  /** プロジェクトのルート（AI の作業ディレクトリにしてよい。作り物だけが入っている） */
  dir: string;
  /** AI が見る、`rikai poll` の出力（最も古い未処理の round） */
  feedback: Feedback;
  /** AI が見る、`rikai status` の出力 */
  statusJson: string;
  /** 見せたページの、最新版のファイルと全文（Markdown のページは Markdown・HTML のページは HTML） */
  files: { id: string; file: string; kind: 'md' | 'html' | 'flow' | 'board'; body: string }[];
  spec: ScoreSpec;
  /** AI の apply の入力を、本物の cmdApply に流す（この fixture では、1 回だけ） */
  apply(payload: unknown): Applied;
  dispose(): void;
}

/** フローのコメントのラベル（`poll` の `anchor.label`：カードは「カード：題」・線は「線：端点の題 → 端点の題（label）」）。端点の題は、ルートのフローから引く */
function flowLabel(ref: NonNullable<NonNullable<CommentSpec['anchor']>['flow']>, flow: Flow | null): string {
  const titleOf = (id?: string): string => flow?.cards.find((x) => x.id === id)?.title ?? id ?? '';
  if (ref.kind === 'card') return `カード：${ref.title ?? titleOf(ref.id)}`;
  return `線：${titleOf(ref.from)} → ${titleOf(ref.to)}${ref.label ? `（${ref.label}）` : ''}`;
}

/** コメントの付いた素材の枠（テイクのフレームは `take`・なければ 1 つ目） */
function slotOf(board: Board | null, frameId: string, take?: string) {
  const frame = board?.frames.find((f) => f.id === frameId);
  return frame && slotsOf(frame).find((s) => take === undefined || s.take === take);
}

/** ボードのコメントのラベル（`poll` の `anchor.label`：「フレーム n：題」）と、付け先（`frame.id`・付けた時点の素材の名前）。ルートのボードから引く */
function boardAnchor(
  ref: NonNullable<NonNullable<CommentSpec['anchor']>['board']>,
  board: Board | null,
  caseId: string,
): { label: string; board: Record<string, unknown> } {
  const at = board?.frames.findIndex((f) => f.id === ref.frame) ?? -1;
  const frame = board?.frames[at];
  const slot = slotOf(board, ref.frame, ref.take);
  if (!frame || !slot) throw new Error(`${caseId}: ボードに、フレームがない: ${ref.frame}`);
  return {
    label: `フレーム ${at + 1}：${frame.title}`,
    board: {
      frame: { id: frame.id, [slot.kind]: slot.name, ...(slot.take ? { take: slot.take } : {}) },
      ...(ref.at ? { at: ref.at } : {}),
      ...(ref.marks ? { marks: ref.marks } : {}),
    },
  };
}

/** quote の前後の文脈（画面が付けるものと同じ考え方：資料の本文での、前後 64 字） */
function anchorOf(
  root: string,
  c: CommentSpec,
  caseId: string,
  flow: Flow | null,
  board: Board | null,
): Record<string, unknown> | null {
  const a = c.anchor;
  if (!a) return null;
  const quote = a.quote ?? '';
  let prefix = '';
  let suffix = '';
  if (quote) {
    const at = root.indexOf(quote);
    if (at < 0) throw new Error(`${caseId}: quote が資料の本文にない: ${quote}`);
    prefix = root.slice(Math.max(0, at - CONTEXT), at);
    suffix = root.slice(at + quote.length, at + quote.length + CONTEXT);
  }
  // スライド全体へのコメント（ワンクリックのラベル）：画面が付けるものと同じ形（`label`＝「スライド n：題」）
  const onBoard = a.board ? boardAnchor(a.board, board, caseId) : null;
  const label =
    a.label ??
    onBoard?.label ??
    (a.slide && !quote
      ? `スライド ${a.slide.n ?? ''}：${a.slide.title ?? a.slide.id}`
      : a.flow
        ? flowLabel(a.flow, flow)
        : '');
  return {
    quote,
    prefix,
    suffix,
    label,
    ...(onBoard ? { board: onBoard.board } : {}),
    ...(a.rect ? { rect: a.rect } : {}),
    ...(a.slide ? { slide: a.slide } : {}),
    ...(a.flow ? { flow: a.flow } : {}),
  };
}

/** ワンクリックのラベル（「わからない」「わかった」）のコメントのフレームの `id`：本文が、ラベルの定数と同じ（`BOARD_LABELS`） */
const labelled = (items: Feedback['items'], id: (typeof BOARD_LABELS)[number]['id']): string[] =>
  items.flatMap((i) =>
    i.anchor?.board && !i.anchor.board.marks && boardLabelOfText(i.new[0]?.text) === id
      ? [i.anchor.board.frame.id]
      : [],
  );

/** 作り物の素材を、`assets/` に置く（まだないものだけ。`apply` が受ける名前の形のものだけ：ほかは、本物の `cmdApply` が断る） */
function putMockMedia(dir: string, names: string[]): void {
  const assets = path.join(dir, '.rikai', TOPIC, 'assets');
  fs.mkdirSync(assets, { recursive: true });
  for (const name of new Set(names))
    if (MOCK_MEDIA_NAME.test(name) && !fs.existsSync(path.join(assets, name)))
      fs.writeFileSync(path.join(assets, name), mockMedia(name));
}

export function buildFixture(c: EvalCase): Fixture {
  const dir = fs.mkdtempSync(path.join(TMP, 'rikai-eval-'));
  try {
    const store = createStore(dir);
    const actions = createActions(store, {});
    const agent: Agent = createAgent(store);
    // 題は、資料の見出し（ケースの題・id は、AI に見せない：何を試しているかの手がかりになる）
    const kind = c.kind ?? 'md';
    const html = kind === 'html';
    const title =
      kind === 'flow' || kind === 'board'
        ? '資料'
        : ((html ? /<h1[^>]*>([^<]+)<\/h1>/ : /^# (.+)$/m).exec(c.root)?.[1] ?? '資料');
    // コメントの quote は、ページに見える文字（HTML のページは、タグを除いた文字。画面が付けるものと同じ考え方）。フローのコメントは、文を指さない（カード・線の `id`）
    const shown = html ? visibleText(c.root) : c.root;
    const rootFlow = kind === 'flow' ? readFlow(c.root) : null;
    const rootBoard = kind === 'board' ? readBoard(c.root) : null;
    store.newTopic(TOPIC, title, '作り物の資料', c.root, kind);
    // ボード：`new` の版 1 は、画像がない（枠組み）。AI が置いたことにする作り物の画像を置いて、`apply` で版 2（画像の情報が付く）にしてから、コメントを付ける
    if (rootBoard) {
      putMockMedia(dir, [
        ...rootBoard.frames.flatMap((f) => slotsOf(f).map((s) => s.name)),
        ...(rootBoard.music ? [rootBoard.music] : []),
      ]);
      agent.cmdApply(TOPIC, { revisions: [{ page: 'root', board: rootBoard }] });
    }
    for (const round of c.rounds) {
      for (const st of round.states ?? []) actions.frameState({ topic: TOPIC, page: 'root', version: 2, ...st });
      // 送る画像：（フレーム・素材・コマ）ごとに 1 枚。動画は、時刻のあるコメントに、いつも付く（印がなければ、そのコマの静止画）
      const boards = new Map<string, Record<string, unknown>>();
      for (const cm of round.comments) {
        const thread = actions.comment({
          topic: TOPIC,
          page: 'root',
          version: rootBoard ? 2 : 1,
          anchor: anchorOf(shown, cm, c.id, rootFlow, rootBoard),
          text: cm.text,
          ...(cm.frameMeta !== undefined ? { frameMeta: cm.frameMeta } : {}),
        }).thread;
        if (cm.resolved) actions.resolve({ topic: TOPIC, thread, resolved: true });
        const b = cm.anchor?.board;
        if (!b) continue;
        const slot = slotOf(rootBoard, b.frame, b.take);
        const coma = slot?.kind === 'video' ? markFrameOf(b.at) : undefined;
        if (!slot || (slot.kind === 'video' ? coma === undefined : !b.composite)) continue;
        const key = `${b.frame}\0${slot.name}\0${coma ?? ''}`;
        if (boards.has(key)) continue;
        const composite = actions.attach({
          topic: TOPIC,
          data: mockMedia(`composite-${b.frame}-${coma ?? 0}.png`).toString('base64'),
        }).name;
        boards.set(key, {
          page: 'root',
          frame: b.frame,
          [slot.kind]: slot.name,
          ...(coma === undefined ? {} : { at: coma }),
          composite,
        });
      }
      actions.submit({
        topic: TOPIC,
        note: round.note,
        ...(boards.size ? { boards: [...boards.values()] } : {}),
      } as never);
    }
    const feedback = agent.peek(TOPIC);
    if (feedback.status !== 'feedback') throw new Error(`${c.id}: 未処理の round がない`);
    const statusJson = JSON.stringify(agent.status(TOPIC), null, 2);
    const files = Object.entries(feedback.pages).map(([id, p]) => ({
      id,
      file: p.file,
      kind:
        p.kind === 'html' || p.kind === 'flow' || p.kind === 'board'
          ? (p.kind as 'html' | 'flow' | 'board')
          : ('md' as const),
      body: fs.readFileSync(p.file, 'utf8'),
    }));
    const spec: ScoreSpec = {
      expect: c.expect,
      shownThreads: feedback.items.map((i) => i.thread),
      requiredThreads: feedback.items
        .filter((i) => i.new.length > 0 || i.userMarked === 'reopened')
        .map((i) => i.thread),
      quotes: feedback.items.flatMap((i) => (i.anchor?.quote ? [{ page: i.page, quote: i.anchor.quote }] : [])),
      commentedSlides: feedback.items.flatMap((i) => (i.anchor?.slide ? [i.anchor.slide.id] : [])),
      commentedFlow: {
        cards: feedback.items.flatMap((i) => (i.anchor?.flow?.kind === 'card' ? [i.anchor.flow.id] : [])),
        edges: feedback.items.flatMap((i) => (i.anchor?.flow?.kind === 'edge' ? [i.anchor.flow.id] : [])),
      },
      commentedBoard: {
        frames: feedback.items.flatMap((i) => (i.anchor?.board ? [i.anchor.board.frame.id] : [])),
        confused: labelled(feedback.items, 'confused'),
        ok: labelled(feedback.items, 'ok'),
      },
      pages: Object.fromEntries(files.map((f) => [f.id, f.body])),
    };
    return {
      dir,
      feedback,
      statusJson,
      files,
      spec,
      apply(payload) {
        if (c.expect.board) putMockMedia(dir, mediaNamesIn(payload)); // AI が `assets/` に置いたことにする（ボードのケース）
        try {
          return { ok: true, result: agent.cmdApply(TOPIC, payload) };
        } catch (e) {
          if (e instanceof HttpError) return { ok: false, errors: e.message.split('\n') };
          throw e;
        }
      },
      dispose: () => fs.rmSync(dir, { recursive: true, force: true }),
    };
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}
