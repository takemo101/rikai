// フローのページ（F77）の、画面の状態の置き場（Zustand）：描いているフロー（検査済み）・選んでいるカード／線・左の一覧から「中央へ寄せて」と頼まれたカード・ページごとの覚え（メモリ：保存しない）。
// 置き場の理由（`docs/architecture.md`〔状態の所有〕）：**書き込みは、このファイルの関数（`select`・`press`・`revealCard`・`openDetail`・`publish`…）だけ**（外から `setState` で書かない：`reveal` の連番を、1 か所で保つ）。読むのは、キャンバス・左の一覧・詳細・右のパネル（`filter`）。
// 左の一覧（`layout/CardList`）・右のパネル（`panel/ThreadsPanel`）は、本文（`flow/`）の純粋な計算（`flow/flowThreads`）を読む：向きは 1 方向（`flow/` は `layout/`・`panel/` を import しない）。このストアが、状態をつなぐ（`slides.ts` と同じ）。
// **詳細（`detail`）**：選んだカード・線の詳細を、モーダルで見ているか（`flow/FlowModal.tsx`）。選ぶ（1 回押す）だけでは開かない：選んでいるものを、もう一度押す・「詳細を見る」・ダブルクリックで開く。Esc は `lib/escape.ts` の 1 段（`closeDetail`）。
// **覚え**（`slug/page` ごと・メモリ）：子ページを開いて、戻ったとき、選んでいたカードと、拡大縮小・移動の姿勢を、戻す（設計書 §2.6・§7.2）。保存しない（リロードで消える）。
import { create } from 'zustand';
import type { Flow } from '../../shared/flow';

/** 選んでいるもの：カード・線（`id` は、フローの中で一意：検査済み） */
export interface FlowTarget {
  kind: 'card' | 'edge';
  id: string;
}

/** 拡大縮小・移動の姿勢（`focus/zoom.ts` の `Pose`）と、そのときの全体の中心（世界の座標：版が変わって、配置の外接が動いても、同じ所を見せる） */
export interface FlowViewMemory {
  scale: number;
  x: number;
  y: number;
  cx: number;
  cy: number;
}

export interface PageMemory {
  sel: FlowTarget | null;
  view: FlowViewMemory | null;
}

/** 右のパネルの絞り込み（フローのページ）：`sel`＝選んでいるカード・線のコメントだけ（選んでいなければ、すべて）・`all`＝すべて。未解決・解決済み・すべて（`tab`）とは、直交する。タブの間だけ覚える（保存しない） */
export type FlowFilter = 'sel' | 'all';

/** ページごとの覚え（`slug/page`。メモリだけ）。ストアの外：変えても、画面を描き直さない */
const memory = new Map<string, PageMemory>();

export const recallFlow = (page: string): PageMemory => memory.get(page) ?? { sel: null, view: null };
export function rememberFlow(page: string, patch: Partial<PageMemory>): void {
  memory.set(page, { ...recallFlow(page), ...patch });
}

interface FlowStore {
  /** 描いているフローの、ページ（`slug/page`）と版（`View.key`）・検査済みのフロー。描いている間だけ値がある（アンマウントで空に） */
  page: string | null;
  key: string | null;
  flow: Flow | null;
  /** 選んでいるカード・線（なければ null） */
  sel: FlowTarget | null;
  /** 左の一覧・右のコメントから選んだ：キャンバスが、そのカード・線を中央へ寄せる。`n` は連番（同じものを続けて選んでも、動く） */
  reveal: { kind: FlowTarget['kind']; id: string; n: number } | null;
  /** 詳細（モーダル）を開いているか：開いている間の中身は、いま選んでいるカード・線（`sel`）。モーダルの中で、つながる線から移るときは、選びを移す（`select`）。選びが外れたら、閉じる */
  detail: boolean;
  openDetail: () => void;
  closeDetail: () => void;
  /** 右のパネルの絞り込み（`FlowFilter`）。既定は、選んだもの */
  filter: FlowFilter;
  setFilter: (filter: FlowFilter) => void;
  /** フローを描き始めた・版が変わった（ページが同じなら、選びは保つ。違えば、そのページの覚えから） */
  publish: (page: string, key: string, flow: Flow) => void;
  /** 描くのをやめた（アンマウント）。**まだ、自分（`page`）のものが入っているときだけ**空にする：フローからフローへ移るとき、新しい方の `publish` が先で、古い方の片づけ（`useEffect` の戻り）が後に走る。その片づけが、新しい方を消さない */
  retract: (page: string) => void;
  /** 選ぶ（null で外す）。`reveal`：左の一覧から（キャンバスが、中央へ寄せる）。覚えにも入れる */
  select: (target: FlowTarget | null, reveal?: boolean) => void;
  /** 押した：選んでいるものなら、詳細（モーダル）を開く。そうでなければ、選ぶ（`reveal`：中央へ寄せる） */
  press: (target: FlowTarget, opts?: { reveal?: boolean }) => void;
  /** 選びは変えずに、そのカードを中央へ寄せる（変更の一覧の、線の項目：選ぶのは線・寄せるのは、元のカード） */
  revealCard: (id: string) => void;
}

/** `reveal` の連番：選びが `reveal` を null に戻しても、進み続ける。戻ると、キャンバスが「処理済みの連番」と取り違えて、寄せない（図の上で選んだあと、一覧から選んでも動かなかった） */
let revealSeq = 0;
const revealOf = (target: FlowTarget): NonNullable<FlowStore['reveal']> => ({
  kind: target.kind,
  id: target.id,
  n: ++revealSeq,
});

export const useFlowSel = create<FlowStore>()((set, get) => ({
  page: null,
  key: null,
  flow: null,
  sel: null,
  reveal: null,
  detail: false,
  openDetail: () => set((s) => (s.sel && !s.detail ? { detail: true } : s)),
  closeDetail: () => set((s) => (s.detail ? { detail: false } : s)),
  filter: 'sel',
  setFilter: (filter) => set((s) => (s.filter === filter ? s : { filter })),
  publish: (page, key, flow) =>
    set((s) => ({
      page,
      key,
      flow,
      sel: s.page === page ? s.sel : recallFlow(page).sel,
      reveal: null,
      detail: s.page === page ? s.detail : false,
    })),
  retract: (page) =>
    set((s) => (s.page === page ? { page: null, key: null, flow: null, sel: null, reveal: null, detail: false } : s)),
  select: (target, reveal = false) => {
    const { page } = get();
    if (page) rememberFlow(page, { sel: target });
    set((s) => ({
      sel: target,
      reveal: reveal && target ? revealOf(target) : null,
      detail: target ? s.detail : false,
    }));
  },
  press: (target, { reveal = false } = {}) => {
    const { sel, openDetail, select } = get();
    if (sel?.kind === target.kind && sel.id === target.id) openDetail();
    else select(target, reveal);
  },
  revealCard: (id) => set({ reveal: revealOf({ kind: 'card', id }) }),
}));

/** 試験用：ストアを空にする */
export const resetFlowSel = (): void => {
  memory.clear();
  revealSeq = 0;
  useFlowSel.setState({ page: null, key: null, flow: null, sel: null, reveal: null, detail: false, filter: 'sel' });
};
