// スライス A：入力欄（コメントの新規）・下書き・添付した画像・対象を失った下書き。
// 入力欄の対象を、新しい版の本文で確かめる規則（`verify`：`moveComposer` が付け、本文を描いたあと `confirmComposer` が外す。見つからなければ `loseComposerDraft`）は、ここだけ。
// 他のスライスは、トースト（`showToast`。複数の項目を変える操作は、`toastState` を自分の 1 回の `set` に合成する）だけを使う。`drafts` の形・`imgGen` の世代の規則（遅れて終わるアップロードを捨てる）は、ここだけが持つ。
import type { StateCreator } from 'zustand';
import { FRAME_IMAGE_NOTE } from '../../../shared/htmlapp-bridge';
import type { Anchor, FrameMeta } from '../../../shared/types';
import {
  COMMENT_LATEST_ONLY,
  READ_ONLY_REASON,
  REANCHOR_COMPOSER_OPEN,
  REANCHOR_LATEST_ONLY,
} from '../../lib/messages';
import type { UiStore } from '../createUi';
import type { UiDeps } from '../deps';
import { commentsTab } from './chat';
import { toastState } from './settings';

/** 入力欄（コメントの新規）の対象。id は、入力欄ごとに増える（遅れて終わる非同期の処理が、「同じ入力欄か」を見分ける） */
export interface ComposerState {
  id: number;
  anchor: Anchor;
  /** 範囲の切り出し画像を、自動で付けたときの名前（対象を選び直したとき、この画像だけを外す） */
  regionImg?: string;
  /** ボード・動画で切り抜いて付けた画像（対象を選び直したとき・印がなくなったときに、外す） */
  cropImgs?: string[];
  /** 枠から取った情報（F45）で、検査済み。この入力欄の対象（錨）のもの。コメントを追加するとき、メッセージの `frameMeta` として送る（本文には、書かない） */
  frameMeta?: FrameMeta;
  /**
   * 同じページの、見ている版が、最新版へ変わった（新しい版が届いた。版を並べて比べている間〔F44〕を含む）：入力欄を残したが、対象が、新しい版の本文に**まだ見つかるか**を、本文を描いたあとに確かめる印
   * （見つかれば外す。見つからなければ、入力欄を閉じて、書きかけを「対象を失った下書き」にする：`loseComposerDraft`）
   */
  verify?: boolean;
  /** 開くときに、欄へフォーカスを移さない（動画の区間をドラッグで開いた：Space で区間を試聴できる。F83） */
  noFocus?: boolean;
}

/** 画像の鍵（`drafts.imgs`・`imgGen`・`uploadingBy` を結ぶ入力欄の名前）：新規コメントの入力欄 */
export const COMPOSER_IMG_KEY = 'composer';
/** 画像の鍵：スレッド `tid` の返信の入力欄 */
export const replyImgKey = (tid: string): string => `reply-${tid}`;

/** 対象を失った下書き：書きかけの文・添付の画像の名前。**次に開く入力欄には、自動で入れない**（別の対象のコメントに付いてしまうため）。パネルの上に出して、利用者が、コピー・破棄を選ぶ */
export interface LostDraft {
  text: string;
  imgs: string[];
  /** 対象が戻せなかった理由（パネルの説明に出す） */
  reason: string;
}

/** 送った分：保存できた文（送ったときの書きかけ。前後の空白を除く前の値）と、付けていた画像。保存できたとき、書きかけから、この分だけを取り除く（`settleComposerSend`・`settleReplySend`） */
export interface SentDraft {
  text: string;
  imgs: readonly string[];
}

/** 質問の、回答の下書き（選びかけ・書きかけ。保存した回答は、AskAnswer）。型ごとに、使う項目が違う */
export type AskDraft = Partial<{
  choice: string;
  other: string;
  choices: string[];
  value: boolean | number;
  text: string;
}>;

export interface Drafts {
  /** 新規コメントの書きかけ */
  composer: string;
  /** スレッド ID → 返信の書きかけ */
  reply: Record<string, string>;
  /** メッセージ ID → 編集の書きかけ */
  edit: Record<string, string>;
  /** 質問のメッセージ ID → 回答の下書き。キーがない＝まだ保存した回答から、作っていない・null＝回答なし */
  ask: Record<string, AskDraft | null>;
  /** 入力欄ごとの、添付した画像の名前（キー：`COMPOSER_IMG_KEY`・`replyImgKey`）。送るまで、画面だけが持つ */
  imgs: Record<string, string[]>;
}

export interface DraftState {
  /** 入力欄の対象。なければ null */
  composer: ComposerState | null;
  /** 対象を失った下書き（なければ null）。1 件だけ持つ（続けて失ったときは、つなぐ） */
  lostDraft: LostDraft | null;
  drafts: Drafts;
  /** 入力欄のキー → 世代（やめる・送る・移るで進める。終わりが遅れたアップロードを、捨てるため） */
  imgGen: Record<string, number>;
  /** アップロード（と、範囲の画像化）の、実行中の数 */
  uploading: number;
  /** 入力欄のキー → その入力欄に付けている最中のアップロードの数（「アップロード中」を、その入力欄だけに出す。範囲の画像化は `composer`） */
  uploadingBy: Record<string, number>;
  /** 編集中のメッセージ ID */
  editing: string | null;
  /** 付け直す先を、本文で選んでいるスレッドの ID（F70）。なければ null。入力欄（`composer`）とは、同時に持たない */
  reanchor: string | null;
}

export interface DraftActions {
  // ---- 入力欄（コメントの新規） ----
  /** 最新版でなければ、トーストを出して、false。入力欄を開いた（対象を選び直した）ら、true。前の入力欄の切り出し画像は、外す。書きかけの文は、残す */
  /** `frameMeta`：枠から取った情報（html-app の枠。F45。検査済み）。**本文には書かない**（入力欄は、書きかけのまま）。前の入力欄の情報は、持ち越さない（置き換え・外れたときは、トーストで知らせる）。`noFocus`：欄へフォーカスを移さない */
  startComposer: (anchor: Anchor, frameMeta?: FrameMeta, noFocus?: boolean) => boolean;
  /** 手動の付け直し（F70）：本文で、付け直す先を選ぶ状態に入る。最新版でない・終了したトピック・入力欄を開いているときは、トーストを出して false */
  startReanchor: (tid: string) => boolean;
  /** 付け直す先を選ぶ状態をやめる（付け直した・やめた・ページ／版を移った・終了した） */
  cancelReanchor: () => void;
  /** 入力欄（`id`）の対象を、置き換える（ボードの書き込み：描いた印を足す・消す・付箋の文を入れる）。入力欄の `id`・書きかけの文・添付は、そのまま。入力欄が、同じもの（`id`）のときだけ */
  setComposerAnchor: (composerId: number, anchor: Anchor) => void;
  /** 範囲の画像に、枠自身が作った画像が入った：錨のラベルに注記・`frameMeta.imageFromFrame`（F42・F45）。その入力欄が、まだ開いているときだけ */
  noteFrameImage: (composerId: number) => void;
  /** 入力欄の、枠から取った情報だけを外す（錨・本文は残る。元に戻せない。トーストで知らせる） */
  removeFrameMeta: () => void;
  /** 入力欄を閉じる（やめる・送った・別のページへ移った）：対象・書きかけの文・画像を消し、画像の世代を進める */
  closeComposer: () => void;
  /** 追加したカードが届いた：入力欄を閉じる。ただし、送っている間・届くまでに、続けて書いた分（文・画像・アップロード中）が残っていれば、閉じない（黙って消さない） */
  closeDrainedComposer: () => void;
  /** 対象だけを、閉じる（書きかけの文・画像は、残す。ページ内のリンクを押したとき） */
  dropComposerTarget: () => void;
  /** 範囲の切り出し画像を、付けた。入力欄が、同じもの（id）のときだけ */
  setComposerRegionImg: (composerId: number, name: string) => void;
  /** ボードの切り抜きを足した。入力欄が、同じもの（id）のときだけ */
  addComposerCrop: (composerId: number, name: string) => void;
  // ---- 下書き ----
  setComposerDraft: (text: string) => void;
  setReplyDraft: (tid: string, text: string) => void;
  /**
   * コメントを保存できた：書きかけから、**送った分だけ**を取り除く。送っている間に足した分（続けて打った文・付けた画像・付け始めたアップロード）は、残す（利用者の入力を、黙って消さない）。
   * 文は、先頭が送った文のままなら、その続きだけを残す（送った文を、もう一度送らせない）。足していなければ、文・画像を空にして、画像の世代を進める。
   * 入力欄が、送ったもの（`composerId`）でなくなっていれば（やめた・別の対象で開き直した）、何もしない
   */
  settleComposerSend: (composerId: number, sent: SentDraft) => void;
  /** 返信を保存できた：`settleComposerSend` と同じ（返信欄 `tid` の分） */
  settleReplySend: (tid: string, sent: SentDraft) => void;
  setEditDraft: (mid: string, text: string) => void;
  clearEditDraft: (mid: string) => void;
  setAskDraft: (mid: string, draft: AskDraft | null) => void;
  clearAskDraft: (mid: string) => void;
  setEditing: (mid: string | null) => void;
  // ---- 画像 ----
  /** 付けた画像を足す（同じ名前は、足さない）。足したら true */
  addDraftImg: (key: string, name: string) => boolean;
  removeDraftImg: (key: string, name: string) => void;
  /** `key`：付けている入力欄（なければ、全体の数だけ） */
  beginUpload: (key?: string) => void;
  endUpload: (key?: string) => void;
  /** 別のトピックへ移った：添付した画像は、そのトピックの assets/ にあるので、持ち越さない。付けている最中のアップロードも捨てる（その入力欄の世代を進める：終わる前に戻ってきても、あとから付かない） */
  leaveTopic: () => void;
  // ---- 対象を失った下書き・確かめ ----
  /**
   * 入力欄の対象を戻せなかった：入力欄を閉じ、書きかけの文・添付の画像を、`lostDraft` へ移す（`drafts` は空にする：**次に開く別の対象の入力欄に、入らない**）。
   * 利用者に、トーストで知らせる。文も画像もなければ、ただ閉じる。`reason`：「対象が、〜」に続く文
   */
  loseComposerDraft: (reason: string) => void;
  /** 戻した入力欄の対象が、新しい版の本文に見つかった：確かめの印（`verify`）を外す */
  confirmComposer: (id: number) => void;
  discardLostDraft: () => void;
  /**
   * 同じページの、見ている版が変わった：書きかけの入力欄を、黙って閉じない。**最新版へ**（新しい版が届いた）：入力欄を残し、対象が新しい本文に見つかるかを、描いたあとに確かめる（`verify`。F44 と同じ）。
   * **最新版でない版へ**（コメントは最新版にだけ付けられる）：対象を、「対象を失った下書き」へ移す（トーストで知らせる）。入力欄がなければ、何もしない
   */
  moveComposer: (toLatest: boolean) => void;
}

export type DraftSlice = DraftState & DraftActions;

export function initialDraft(): DraftState {
  return {
    composer: null,
    lostDraft: null,
    drafts: { composer: '', reply: {}, edit: {}, ask: {}, imgs: {} },
    imgGen: {},
    uploading: 0,
    uploadingBy: {},
    editing: null,
    reanchor: null,
  };
}

const without = <T>(rec: Record<string, T>, key: string): Record<string, T> => {
  if (!(key in rec)) return rec;
  const { [key]: _drop, ...rest } = rec;
  return rest;
};

/** 入力欄 `key` の画像を空にして、世代を進める（次の状態だけを返す。`texts`：同じ 1 回の `set` で変える書きかけの文）。やめる・送る・別の対象へ移る */
const imgsReset = (s: DraftState, key: string, texts: Partial<Drafts> = {}): Pick<DraftState, 'drafts' | 'imgGen'> => ({
  drafts: { ...s.drafts, ...texts, imgs: { ...s.drafts.imgs, [key]: [] } },
  imgGen: { ...s.imgGen, [key]: (s.imgGen[key] ?? 0) + 1 },
});

/**
 * 送ったあとに残る書きかけ：送っている間に足した文（先頭が送った文のままなら、その続き。そうでなければ、いまの文のまま）・付けた画像・付け始めたアップロード。足していなければ null。
 * 空白だけの続きは、足したことにしない（送れない文：`useSendGuard`）
 */
function addedSince(
  text: string,
  imgs: readonly string[],
  uploading: boolean,
  sent: SentDraft,
): { text: string; imgs: string[] } | null {
  const rest = text.startsWith(sent.text) ? text.slice(sent.text.length) : text;
  const left = { text: rest.trim() ? rest : '', imgs: imgs.filter((n) => !sent.imgs.includes(n)) };
  return left.text || left.imgs.length || uploading ? left : null;
}

let composerSeq = 0;

export const createDraftSlice =
  ({ getView }: UiDeps): StateCreator<UiStore, [], [], DraftSlice> =>
  (set, get) => {
    const patchDrafts = (p: Partial<Drafts>): void => set((s) => ({ drafts: { ...s.drafts, ...p } }));

    return {
      ...initialDraft(),

      startComposer: (anchor, frameMeta, noFocus) => {
        const v = getView();
        if (v?.readOnly) {
          get().showToast(READ_ONLY_REASON, true);
          return false;
        }
        if (!v?.isLatest) {
          get().showToast(COMMENT_LATEST_ONLY, true);
          return false;
        }
        const { composer, drafts } = get();
        const crops = [composer?.regionImg, ...(composer?.cropImgs ?? [])].filter(Boolean);
        const imgs = crops.length
          ? { ...drafts.imgs, composer: (drafts.imgs.composer ?? []).filter((n) => !crops.includes(n)) }
          : drafts.imgs;
        // 本文（書きかけ）は、そのまま残す（枠から取った情報は、本文に書かない：F45）。枠から取った情報は、対象（錨）のもの：新しい対象に、前の対象の情報は持ち越さない。
        // 1 つの下書きに、持てるのは 1 組：置き換えた・外れたときは、トーストで知らせる
        const prevMeta = composer?.frameMeta;
        set({
          composer: { id: ++composerSeq, anchor, ...(frameMeta ? { frameMeta } : {}), ...(noFocus ? { noFocus } : {}) },
          ...commentsTab(),
          drafts: { ...drafts, imgs },
          reanchor: null, // 付け直す先を選ぶ状態と、入力欄は、同時に持たない（入口のバーの「コメント」が、どちらの操作か分からなくなる）
        });
        if (prevMeta && (prevMeta.pick || prevMeta.state !== undefined) && prevMeta !== frameMeta)
          get().showToast(
            frameMeta
              ? '枠から取った情報を、新しいものに置き換えました'
              : '前の対象の、枠から取った情報は、外しました（対象が変わったため）',
          );
        return true;
      },
      startReanchor: (tid) => {
        const v = getView();
        if (v?.readOnly) {
          get().showToast(READ_ONLY_REASON, true);
          return false;
        }
        if (!v?.isLatest) {
          get().showToast(REANCHOR_LATEST_ONLY, true);
          return false;
        }
        if (get().composer) {
          get().showToast(REANCHOR_COMPOSER_OPEN, true);
          return false;
        }
        set({ reanchor: tid, ...commentsTab() });
        return true;
      },
      cancelReanchor: () => {
        if (get().reanchor !== null) set({ reanchor: null });
      },
      setComposerAnchor: (composerId, anchor) =>
        set((s) => (s.composer?.id === composerId ? { composer: { ...s.composer, anchor } } : s)),
      noteFrameImage: (composerId) =>
        set((s) => {
          const c = s.composer;
          if (!c || c.id !== composerId || c.frameMeta?.imageFromFrame) return s;
          const noted = c.anchor.label.includes(FRAME_IMAGE_NOTE);
          const label = noted
            ? c.anchor.label
            : `${c.anchor.label.slice(0, 120 - FRAME_IMAGE_NOTE.length)}${FRAME_IMAGE_NOTE}`;
          return {
            composer: {
              ...c,
              anchor: { ...c.anchor, label },
              frameMeta: { ...c.frameMeta, imageFromFrame: true as const },
            },
          };
        }),
      removeFrameMeta: () => {
        const c = get().composer;
        if (!c?.frameMeta) return;
        const { frameMeta: _drop, ...rest } = c;
        set({ composer: rest });
        get().showToast('枠から取った情報を外しました（元には戻せません）。コメントの対象と本文は、そのままです');
      },
      closeComposer: () => set((s) => ({ composer: null, ...imgsReset(s, COMPOSER_IMG_KEY, { composer: '' }) })),
      dropComposerTarget: () => set({ composer: null }),
      closeDrainedComposer: () =>
        set((s) => {
          const drained =
            !s.drafts.composer.trim() && !(s.drafts.imgs.composer ?? []).length && !s.uploadingBy.composer;
          return drained ? { composer: null, ...imgsReset(s, COMPOSER_IMG_KEY, { composer: '' }) } : s;
        }),
      setComposerRegionImg: (composerId, name) =>
        set((s) => (s.composer?.id === composerId ? { composer: { ...s.composer, regionImg: name } } : s)),
      addComposerCrop: (composerId, name) =>
        set((s) =>
          s.composer?.id === composerId
            ? { composer: { ...s.composer, cropImgs: [...(s.composer.cropImgs ?? []), name] } }
            : s,
        ),

      setComposerDraft: (text) => patchDrafts({ composer: text }),
      setReplyDraft: (tid, text) =>
        set((s) => ({ drafts: { ...s.drafts, reply: { ...s.drafts.reply, [tid]: text } } })),
      settleComposerSend: (composerId, sent) =>
        set((s) => {
          if (s.composer?.id !== composerId) return s;
          const left = addedSince(s.drafts.composer, s.drafts.imgs.composer ?? [], !!s.uploadingBy.composer, sent);
          return left
            ? { drafts: { ...s.drafts, composer: left.text, imgs: { ...s.drafts.imgs, composer: left.imgs } } }
            : imgsReset(s, COMPOSER_IMG_KEY, { composer: '' });
        }),
      settleReplySend: (tid, sent) =>
        set((s) => {
          const key = replyImgKey(tid);
          const left = addedSince(s.drafts.reply[tid] ?? '', s.drafts.imgs[key] ?? [], !!s.uploadingBy[key], sent);
          const reply = (text: string): Record<string, string> => ({ ...s.drafts.reply, [tid]: text });
          return left
            ? { drafts: { ...s.drafts, reply: reply(left.text), imgs: { ...s.drafts.imgs, [key]: left.imgs } } }
            : imgsReset(s, key, { reply: reply('') });
        }),
      setEditDraft: (mid, text) => set((s) => ({ drafts: { ...s.drafts, edit: { ...s.drafts.edit, [mid]: text } } })),
      clearEditDraft: (mid) => set((s) => ({ drafts: { ...s.drafts, edit: without(s.drafts.edit, mid) } })),
      setAskDraft: (mid, draft) => set((s) => ({ drafts: { ...s.drafts, ask: { ...s.drafts.ask, [mid]: draft } } })),
      clearAskDraft: (mid) => set((s) => ({ drafts: { ...s.drafts, ask: without(s.drafts.ask, mid) } })),
      setEditing: (editing) => set({ editing }),

      addDraftImg: (key, name) => {
        const cur = get().drafts.imgs[key] ?? [];
        if (cur.includes(name)) return false;
        set((s) => ({ drafts: { ...s.drafts, imgs: { ...s.drafts.imgs, [key]: [...cur, name] } } }));
        return true;
      },
      removeDraftImg: (key, name) =>
        set((s) => ({
          drafts: {
            ...s.drafts,
            imgs: { ...s.drafts.imgs, [key]: (s.drafts.imgs[key] ?? []).filter((n) => n !== name) },
          },
        })),
      beginUpload: (key) =>
        set((s) => ({
          uploading: s.uploading + 1,
          uploadingBy: key ? { ...s.uploadingBy, [key]: (s.uploadingBy[key] ?? 0) + 1 } : s.uploadingBy,
        })),
      endUpload: (key) =>
        set((s) => {
          const by = { ...s.uploadingBy };
          if (key) {
            const n = (by[key] ?? 0) - 1;
            if (n > 0) by[key] = n;
            else delete by[key];
          }
          return { uploading: Math.max(0, s.uploading - 1), uploadingBy: by };
        }),
      leaveTopic: () =>
        set((s) => {
          // 付けている最中のアップロードも、捨てる（出ていって、終わる前に戻ってきても、離れたときに外した画像が、あとから現れない）
          const imgGen = { ...s.imgGen };
          for (const key of Object.keys(s.uploadingBy)) imgGen[key] = (imgGen[key] ?? 0) + 1;
          return {
            drafts: { ...s.drafts, imgs: {} },
            lostDraft: s.lostDraft ? { ...s.lostDraft, imgs: [] } : null, // 添付の画像は、そのトピックの assets/ にある
            imgGen,
          };
        }),

      loseComposerDraft: (reason) =>
        set((s) => {
          const text = s.drafts.composer;
          const imgs = s.drafts.imgs.composer ?? [];
          const closed = { composer: null, ...imgsReset(s, COMPOSER_IMG_KEY, { composer: '' }) }; // 文・画像は、ここで空になる（次の入力欄に、残らない）
          if (!text.trim() && !imgs.length) return closed;
          const prev = s.lostDraft;
          return {
            ...closed,
            lostDraft: {
              text: prev ? `${prev.text}\n\n${text}`.trim() : text,
              imgs: [...(prev?.imgs ?? []), ...imgs.filter((n) => !prev?.imgs.includes(n))],
              reason,
            },
            ...toastState(`書きかけのコメントの対象が、${reason}。文は、下書きとして残しています`),
          };
        }),
      confirmComposer: (id) =>
        set((s) =>
          s.composer?.id === id && s.composer.verify ? { composer: { ...s.composer, verify: undefined } } : s,
        ),
      discardLostDraft: () => set({ lostDraft: null }),
      moveComposer: (toLatest) => {
        const c = get().composer;
        if (!c) return;
        if (toLatest) set({ composer: { ...c, verify: true } });
        else get().loseComposerDraft('過去の版にあります');
      },
    };
  };
