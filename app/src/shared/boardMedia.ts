// 動画ボード（F82〜F88）の、画面とサーバーが共有する純粋な関数：フレームの素材の枠（`slotsOf`）・いま見せる素材（`shownSlot`）・時刻の表示（`timecode`）・人の状態の変化（`stateChanged`）・固定の検査（`lockedErrors`）。
// **純粋・依存なし**（`board.ts` は、ここを読む。ここから `board.ts` は、型だけ読む：循環させない）。型・検査・保存の形は `board.ts`。
import type { Board, BoardAsset, BoardFrame } from './board';
import type { BoardAt, FrameState } from './types';

/** 静止画のフレーム（`sec` を持たない）の、通し再生の表示秒 */
export const STILL_SEC_DEFAULT = 3;

/** フレームの素材の枠：`take` は、テイクのフレームだけ。`asset` は、素材がまだないときはない */
export interface BoardSlot {
  take?: string;
  kind: 'image' | 'video';
  name: string;
  asset?: BoardAsset;
}

/** フレームの素材の枠：テイクは 2 つ・ほかは 1 つ */
export function slotsOf(frame: BoardFrame): BoardSlot[] {
  if (frame.takes)
    return frame.takes.map((t) => ({
      take: t.id,
      kind: 'video',
      name: t.video,
      ...(t.asset ? { asset: t.asset } : {}),
    }));
  const kind = frame.video === undefined ? 'image' : 'video';
  return [{ kind, name: refMedia(frame), ...(frame.asset ? { asset: frame.asset } : {}) }];
}

/** 素材の名前（画像か動画の、どちらか 1 つを持つもの：コメントの位置・`asset.hist` の 1 件・テイクのないフレーム） */
export const refMedia = (ref: { image?: string; video?: string }): string => (ref.video ?? ref.image) as string;

/**
 * いま見せる素材：選んだテイク（`state.take`。なければ・消えていれば 1 つ目）。**採用（固定）**なら、採用した素材（`state.media`。前の版のもの＝`hist` でもよい。そのときの `asset` は `hist` の値で、`hist` は空）
 */
export function shownSlot(frame: BoardFrame, state?: FrameState): BoardSlot {
  const slots = slotsOf(frame);
  const chosen = slots.find((s) => s.take === state?.take) ?? (slots[0] as BoardSlot);
  const media = state?.status === 'adopted' ? state.media : undefined;
  if (media === undefined || media === chosen.name) return chosen;
  for (const s of [chosen, ...slots]) {
    if (s.name === media) return s;
    const old = s.asset?.hist.find((h) => refMedia(h) === media);
    if (old) {
      const { image: _image, video: _video, ...asset } = old;
      return { ...s, kind: _video === undefined ? 'image' : 'video', name: media, asset: { ...asset, hist: [] } };
    }
  }
  return chosen;
}

/** 動画ボードか：`music` がある、または `video`・`takes`・`sec` を持つフレームがある（画像だけのボードは、いままでどおり） */
export const isVideoBoard = (board: Board): boolean =>
  board.music !== undefined ||
  board.frames.some((f) => f.video !== undefined || f.takes !== undefined || f.sec !== undefined);

const two = (n: number): string => String(n).padStart(2, '0');

/** コマ番号（0 始まり）の時刻 `mm:ss:ff`。`ff` は、その秒の最初のコマからの番号（29.97fps などの端数の fps でも、0 から） */
export function timecode(f: number, fps: number): string {
  const sec = Math.floor(f / fps + 1e-9);
  const ff = f - Math.ceil(sec * fps - 1e-6);
  return `${two(Math.floor(sec / 60))}:${two(sec % 60)}:${two(ff)}`;
}

/** 状態が、AI に送ったもの（`sent`。なければ「確認中・1 つ目のテイク」）と違うか（違えば、未送信が 1 つ） */
export function stateChanged(state: FrameState, frame?: Pick<BoardFrame, 'takes'>): boolean {
  const sent = state.sent ?? { status: 'review' };
  const first = frame?.takes?.[0]?.id;
  return state.status !== sent.status || (state.take ?? first) !== (sent.take ?? first) || state.media !== sent.media;
}

/** 固定中に変えられない項目（`change`・`asset`・順番は、自由） */
const LOCKED_FIELDS = ['image', 'video', 'takes', 'sec', 'title', 'caption', 'note'] as const;

const lockedValue = (f: BoardFrame, k: (typeof LOCKED_FIELDS)[number]): unknown =>
  k === 'takes' ? JSON.stringify(f.takes?.map((t) => [t.id, t.video])) : f[k];

/**
 * 固定（採用）の検査：`states`（そのページの `threads.json` の `frames`）で採用中のフレームは、次の版にも、同じ内容である。誤りの文（なければ空）。`where`：`revisions[0].board`
 */
export function lockedErrors(
  prev: Board,
  next: Board,
  states: Readonly<Record<string, FrameState>> | undefined,
  where: string,
): string[] {
  const errs: string[] = [];
  for (const before of prev.frames) {
    const id = before.id;
    if (!states || !Object.hasOwn(states, id) || states[id]?.status !== 'adopted') continue;
    const i = next.frames.findIndex((f) => f.id === id);
    const after = next.frames[i];
    if (!after) {
      errs.push(`${where}.frames: ${id} は、利用者が採用して固定しています。消せません（前の版のまま書いてください）`);
      continue;
    }
    for (const k of LOCKED_FIELDS)
      if (lockedValue(before, k) !== lockedValue(after, k))
        errs.push(
          `${where}.frames[${i}]（${id}）は、利用者が採用して固定しています。${k} を変えられません（前の版のまま書いてください）`,
        );
  }
  return errs;
}

/** 印・送る画像のコマ（`at.mark`、なければ `at.from`）。時刻がなければ（画像）undefined */
export const markFrameOf = (at: BoardAt | undefined): number | undefined => at && (at.mark ?? at.from);
