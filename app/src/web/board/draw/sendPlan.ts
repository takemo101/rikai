// 「AI に送る」で、何が送られるか（F79）の、純粋な計算：ボードのコメント（`anchor.board`）の、未送信のものを、フレームごとにまとめ、**送る画像（合成）の要求**を決める。DOM・React・ストアに触れない。
// **動画**：時刻つきの、未送信の人のコメントは、印がなくても、そのコマの静止画を送る（素材・コマごとに 1 枚）。
// **送る画像に入る印**：人が作った・印のある・**最初の発言が未送信**（印は、最初の発言と同時に作られる：送信済みの印は、入れない）・未解決のコメント。番号は `boardNo`（サーバー・画面の丸・`poll` の `no` と同じ関数）。
//   画像ボードの印のないコメント（全体・ラベル）・AI の質問への答えだけのフレームは、画像を作らない（「印がないため、画像は送りません」）。
// サーバー（`actions.submit`）は、`boards[]` が、送るコメントの `(page, フレーム, 画像)` と合うものだけを受ける：ここで作る要求は、その条件を満たす（送るコメントの部分集合）。

import { boardNo, sendsMarks, threadSeq } from '../../../shared/board';
import { hasMarks } from '../../../shared/boardMarks';
import { markFrameOf, refMedia } from '../../../shared/boardMedia';
import type { Thread } from '../../../shared/types';
import type { CompositeEntry } from './compositePlan';

/** 送るコメント 1 件（ダイアログの 1 行） */
interface SendComment {
  tid: string;
  /** 番号（印のある、人のコメントだけ） */
  no: number | null;
  marks: number;
  /** 今回送る本文（最初の未送信の発言。なければ空） */
  text: string;
  /** AI の質問への答え（AI 起点のスレッド） */
  ai: boolean;
}

/** 送る画像 1 枚の要求（フレーム・画像ごと） */
export interface SendImage {
  page: string;
  frame: string;
  /** 素材の名前（画像か動画） */
  image: string;
  /** 動画だけ：画像にするコマ（印のコマ） */
  coma?: number;
  /** 重ねる印。動画で空なら、そのコマの静止画 */
  entries: CompositeEntry[];
}

/** ダイアログの、フレームごとのまとまり */
export interface SendGroup {
  page: string;
  frame: string;
  /** 位置（1 から。手がかり：保存したときの値） */
  n: number | null;
  title: string;
  comments: SendComment[];
  /** 送る画像（印のあるコメントと、動画の時刻つきコメントの分。素材・コマごと） */
  images: SendImage[];
}

const seqOf = (id: string): number => threadSeq(id) ?? 0;
const fresh = (t: Pick<Thread, 'messages'>): boolean => t.messages.some((m) => m.author === 'user' && !m.sent);
const firstFresh = (t: Pick<Thread, 'messages'>): string =>
  t.messages.find((m) => m.author === 'user' && !m.sent)?.text ?? '';

/** 未送信のボードのコメントを、フレームごとにまとめる（ページの順・フレームの位置の順・コメントは作った順）。なければ空 */
export function sendPlan(threads: readonly Thread[]): SendGroup[] {
  const groups = new Map<string, SendGroup>();
  const sorted = [...threads].sort((a, b) => seqOf(a.id) - seqOf(b.id));
  for (const t of sorted) {
    const ref = t.anchor?.board;
    if (!ref || !fresh(t)) continue;
    const key = `${t.page}\0${ref.frame.id}`;
    const g = groups.get(key) ?? {
      page: t.page,
      frame: ref.frame.id,
      n: ref.frame.n ?? null,
      title: ref.frame.title ?? ref.frame.id,
      comments: [],
      images: [],
    };
    groups.set(key, g);
    const marked = t.origin === 'user' && hasMarks(t.anchor);
    g.comments.push({
      tid: t.id,
      no: marked ? boardNo(threads, t.page, ref.frame.id, t.id) : null,
      marks: ref.marks?.length ?? 0,
      text: firstFresh(t),
      ai: t.origin === 'ai',
    });
    if (!sendsMarks(t)) continue;
    const no = boardNo(threads, t.page, ref.frame.id, t.id);
    const media = refMedia(ref.frame);
    const coma = markFrameOf(ref.at);
    let img = g.images.find((i) => i.image === media && i.coma === coma);
    if (!img) {
      img = { page: t.page, frame: ref.frame.id, image: media, ...(coma === undefined ? {} : { coma }), entries: [] };
      g.images.push(img);
    }
    if (no !== null && ref.marks?.length) img.entries.push({ no, marks: ref.marks });
  }
  const pageOrder = [...new Set(sorted.map((t) => t.page))];
  return [...groups.values()].sort(
    (a, b) => pageOrder.indexOf(a.page) - pageOrder.indexOf(b.page) || (a.n ?? 9999) - (b.n ?? 9999),
  );
}

/** 送る画像の、ページ・フレーム・素材・コマの鍵（ダイアログの状態の鍵） */
export const sendKey = (i: Pick<SendImage, 'page' | 'frame' | 'image' | 'coma'>): string =>
  `${i.page}\0${i.frame}\0${i.image}\0${i.coma ?? ''}`;

/** 合成の要求（プレビュー・ダイアログ・送る画像が、同じもの） */
export const compositeReq = (slug: string, i: SendImage) => ({
  slug,
  image: i.image,
  entries: i.entries,
  ...(i.coma === undefined ? {} : { video: { page: i.page, coma: i.coma } }),
});
