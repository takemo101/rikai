// 完全な HTML のページ（枠）の、文字列のコメントの土台：**枠 1 つぶんの、親の側の状態と、枠とのやり取り**（命令的。React の外：`usePageComments.ts` が、枠を作る・入力を渡す・後始末する）。
// 状態の置き場（`docs/architecture.md`〔状態の所有〕）：
//   ・枠の文字の索引（`PageDoc`）・測った矩形・送った `hl` の印…**この枠の寿命と同じ**で、枠の外は読まない：この関数の閉じ込め（クロージャ）に持つ。ストアに置かない
//     （置くと、枠を作り直す・別のページへ移るたびに、古い値の始末が要る。読む側は、下の 2 つのストアだけ）。
//   ・**位置（`DocModel.locs` の `'frame'`）**：画面の部品（番号の丸・線・密度ストリップ・右のパネル）が読む：`useDoc`（`store/doc.ts`。本文の島と同じ窓口）に、ここが書く。
//   ・**選んだ文**：入口のバー（`ActionBar`）が読む：`store/pageSel.ts`（Zustand）に、ここが書く。
// 枠 → 画面（`onMessage`。非信頼：`shared/htmlpage-bridge.ts` が検査してから使う。頻度の上限つき）：`page-doc`・`selection`・`hit`・`over`・`located`・`moved`・`probed`（範囲の基準のブロック：`pageRegion.ts` が受ける）。
// 画面 → 枠：`hl`（強調：100ms でまとめる。`rev` つき）・`zones`（押せる矩形：要素の外枠・範囲の枠。測れた矩形から、`paint` のたびに、変わったときだけ送る）・`locate`（矩形：100ms でまとめる。**1 回に 1 つだけ**待つ：応答は、出した `id` の、1 回だけ）・`probe`（範囲の基準を問う：`pageRegion.ts`）。
// **枠の中のホバー・クリック**：親は、枠の中のマウスを見られない（親の層を、枠の上に重ねると、枠の中の選択・クリックを塞ぐ：`pointer-events: auto` にしない）。そこで、親が、押せる矩形（`zones`）を枠へ教え、
// 枠の橋が、ポインターの位置と照らして、`over`・`hit` に `tid` を載せて返す（観察だけ）。`tid` は、親が教えたもの（`hl` と `zones`）に限る。印を隠している間（F56）は、`zones` を空にする。
// 競合：枠が `rev` を進めた（文字が変わった・再読み込み〔`rev` が 1 に戻る〕）あとの、古い `hl`・`selection`・`located` は、捨てる（`rev` が、いまの `PageDoc.rev` と同じものだけ受ける）。
// **偽の選択を、利用者の操作なしに出さない**：枠の橋は、信頼できる（`isTrusted`）pointerup・keyup の時点と同じ選択だけを送る（`server/appframe-page-bridge.ts`）。それでも、資料の JS が、橋を使わず、
// `selection` を偽造できる：ここでも、**枠にフォーカスがある（利用者が、枠の中を押した・Tab で入った）ときだけ**、バーを出す。残る余地（資料の JS が、利用者の操作のあとに、偽の選択を送る）は、既知の制約：
// コメントになるのは、利用者が「コメント」を押し、文を書いて送ったときだけで、入力欄には、引用が見える（`reveal` 済み）。
import { parseBare } from '../../shared/frame-check';
import {
  locateId,
  PAGE_DOC_RATE,
  PAGE_HIT_RATE,
  PAGE_LOCATE_MAX,
  PAGE_OVER_RATE,
  PAGE_SELECTION_RATE,
  type PageDoc,
  parseHit,
  parseLocated,
  parseOver,
  parsePageDoc,
  parsePageSel,
} from '../../shared/htmlpage-bridge';
import { fxWaitMs } from '../../shared/slide-fx';
import type { Anchor, Rect, Thread } from '../../shared/types';
import { selBarSpot } from '../interact/geometry';
import { linkThread } from '../interact/hoverLink';
import { prefersReduced, resolveMotion } from '../lib/motion';
import { type DocModel, nextEpoch, useDoc } from '../store/doc';
import { usePageSel } from '../store/pageSel';
import { useSlides } from '../store/slides';
import { useUi } from '../store/ui';
import { createPageAids, verifyComposer } from './pageAids';
import { type FrameMessage, makeFrameRef, postToFrame } from './pageFrameRef';
import { clearPageMarks, type MarkItem, paintPageMarks } from './pageMarks';
import {
  type FrameLayout,
  type FrameSpot,
  hlMarksOf,
  hlStateOf,
  layoutFrameThreads,
  locateTargetsOf,
  locSigOf,
  locsOf,
  PENDING_TID,
  pendingSpot,
  zonesOf,
} from './pageModel';
import { createPageRegion } from './pageRegion';
import { registerSlideStamp, slideRefOf } from './slideRef';

/** `hl`・`locate` を、まとめて送る間隔（ms） */
const BATCH_MS = 100;

/** この枠のコメントの入力（画面が、毎回、最新を渡す） */
export interface PageCommentsView {
  /** `View.key`（`DocModel.key` の元） */
  key: string;
  version: number;
  /** このページのスレッド */
  threads: readonly Thread[];
}

export interface PageComments {
  /** 枠から届いたメッセージ（`registerFrame` の `onOther`。送り元の窓が、この枠のものであることは、受け口が確かめ済み）。知らない `type` は、捨てる */
  onMessage(data: object): void;
  /** 枠の高さの知らせが届いた（`registerFrame` の `onResize`）：矩形を、取り直す */
  onResize(): void;
  /** いまの文字の索引（枠の `page-doc` を検査したもの。まだ届いていなければ null）。要素を選んだ `pick` の `block` を照らす（`pagePick.ts`） */
  model(): PageDoc | null;
  setView(view: PageCommentsView): void;
  dispose(): void;
}

/** 1 秒あたり `perSec` 回までを通す（超えた分は、捨てる）。`retryIn`：次に通るまでの時間（ms） */
interface Limiter {
  allow(): boolean;
  retryIn(): number;
}
function limiter(perSec: number): Limiter {
  let times: number[] = [];
  return {
    allow() {
      const now = Date.now();
      times = times.filter((t) => now - t < 1000);
      if (times.length >= perSec) return false;
      times.push(now);
      return true;
    },
    retryIn: () => Math.max(0, (times[0] ?? 0) + 1000 - Date.now()),
  };
}

const sameRects = (a: readonly Rect[] | undefined, b: readonly Rect[] | undefined): boolean =>
  (a?.length ?? 0) === (b?.length ?? 0) &&
  (a ?? []).every((r, i) => r.x === b?.[i]?.x && r.y === b?.[i]?.y && r.w === b?.[i]?.w && r.h === b?.[i]?.h);

/** スライドを切り替えたあと、矩形を測り直す、もう 1 度の遅れ（ms）：切り替えの動きが終わったあとの位置を使う（動きの途中の矩形は、ずれている）。動きなしは 0（測り直さない） */
const settleMs = (): number => {
  const ui = useUi.getState().ui;
  return fxWaitMs(resolveMotion(ui.motion, prefersReduced()), ui.transition, 'transition');
};

/**
 * `opts.deck`：スライド表示（F73：`?deck=1` の枠）。`page-doc` を、`slide` つきのブロックで検査する・スライドの一覧（`store/slides.ts`）が届いてから位置づける・
 * スライドを切り替えたら矩形を測り直す（隠れたスライドの文字は、矩形が空：現在のスライドのコメントだけが、舞台に印として出る）
 */
export function createPageComments(
  iframe: HTMLIFrameElement,
  art: HTMLElement,
  opts: { deck?: boolean } = {},
): PageComments {
  const deck = !!opts.deck;
  const frame = makeFrameRef(iframe); // 枠の座標 ⇄ 画面の座標・固定中か・スクロール（`pageFrameRef.ts`）

  let view: PageCommentsView | null = null;
  let layoutSig = '';
  let resolvedSig = '';
  let doc: PageDoc | null = null;
  let layout: FrameLayout | null = null;
  let pending: FrameSpot | null = null;
  /** 枠の座標の矩形（スレッド ID → 矩形。`PENDING_TID`：入力中の対象）。**最後に測れたもの**（文字が変わったあとも、測り直しが届くまで、残す：丸が、一瞬、消えない） */
  let rects = new Map<string, Rect[]>();
  /** 送った `hl` の印（同じ内容を、もう一度、送らない）と、その `tid`（`hit` の検査） */
  let sentHl = '';
  let hlTids: ReadonlySet<string> = new Set();
  /** 送った `zones` の印（同じ内容を、もう一度、送らない）と、その `tid`（`hit`・`over` の検査） */
  let sentZones = '';
  let zoneTids: ReadonlySet<string> = new Set();
  /** 出して、まだ応答のない `locate`（1 つだけ待つ） */
  let waiting: { id: string; tids: ReadonlySet<string> } | null = null;
  let locateSeq = 0;
  let lastModel = '';
  let timer = 0;
  const due = { hl: false, locate: false };
  let disposed = false;
  /** 版の追従（要確認の候補）・目次の見出し：`pageAids.ts` */
  const aids = createPageAids({ frame, key: () => view?.key ?? null, schedule: (what) => schedule(what) });

  const allowDoc = limiter(PAGE_DOC_RATE);
  const allowSel = limiter(PAGE_SELECTION_RATE);
  const allowHit = limiter(PAGE_HIT_RATE);
  // `moved`（位置の測り直し）と `over` は、別々に数える：枠の中のスクロール中は、どちらも続けて届き、合わせると上限を超える。1 つで数えると、止まる直前の `moved` が落ち、位置が古いまま残る
  const allowMoved = limiter(PAGE_SELECTION_RATE);
  const allowOver = limiter(PAGE_OVER_RATE);

  const post = (msg: FrameMessage): void => postToFrame(iframe, msg);
  const region = createPageRegion(frame, () => doc, post); // 範囲のコメントの、基準のブロックの問い合わせ（`probe`）

  // ---- 強調（hl） ----

  const litSet = (): Set<string> => {
    const ui = useUi.getState();
    const s = new Set<string>();
    if (ui.active) s.add(ui.active);
    if (ui.linkedTid) s.add(ui.linkedTid);
    return s;
  };
  const resolvedSet = (): Set<string> => new Set((view?.threads ?? []).filter((t) => t.resolved).map((t) => t.id));

  const sendHl = (): void => {
    if (!doc || !layout) return;
    const marks = [
      ...hlMarksOf(
        doc,
        layout,
        { resolved: resolvedSet(), lit: litSet(), marks: useUi.getState().ui.marks, pending },
        PAGE_LOCATE_MAX - 1,
      ),
      ...aids.marks(),
    ];
    const sig = `${doc.rev}:${JSON.stringify(marks)}`;
    hlTids = new Set(marks.filter((m) => m.tid !== PENDING_TID).map((m) => m.tid));
    if (sig === sentHl) return;
    sentHl = sig;
    post({ type: 'hl', rev: doc.rev, marks });
  };

  /** 枠が、ポインターと照らす矩形（要素の外枠・範囲の枠）。測れた矩形が変わったとき・印を隠した／戻したとき・文字の索引が進んだときに、送る。印を隠している間は、空 */
  const sendZones = (): void => {
    if (!doc || !layout) return;
    const items = useUi.getState().ui.marks ? zonesOf(layout, rects, PAGE_LOCATE_MAX) : [];
    zoneTids = new Set(items.map((z) => z.tid));
    const sig = `${doc.rev}:${JSON.stringify(items)}`;
    if (sig === sentZones) return;
    sentZones = sig;
    post({ type: 'zones', rev: doc.rev, items });
  };

  // ---- 矩形（locate） ----

  const sendLocate = (): void => {
    if (!doc || !layout) return;
    const extra = aids.targets(); // 目次の見出し・要確認の候補
    const targets = [...extra, ...locateTargetsOf(doc, layout, pending, PAGE_LOCATE_MAX - extra.length)];
    if (!targets.length) {
      if (rects.size) {
        rects = new Map();
        emit();
      }
      waiting = null;
      return;
    }
    const id = locateId(++locateSeq);
    waiting = { id, tids: new Set(targets.map((t) => t.tid)) };
    post({ type: 'locate', id, rev: doc.rev, targets });
  };

  const flush = (): void => {
    timer = 0;
    if (disposed) return;
    const { hl, locate } = due;
    due.hl = due.locate = false;
    if (hl) sendHl();
    if (locate) sendLocate();
    paint();
  };
  /** `hl`・`locate` を、100ms でまとめて送る（続けて呼んでも、1 回） */
  const schedule = (what: 'hl' | 'locate' | 'both'): void => {
    if (what !== 'locate') due.hl = true;
    if (what !== 'hl') due.locate = true;
    if (!timer) timer = window.setTimeout(flush, BATCH_MS);
  };

  // ---- 位置（DocModel）・印の層 ----

  const emit = (): void => {
    if (!doc || !layout || !view || disposed) return;
    const { slideOf, slideFollow } = layout;
    const { locs, nums } = locsOf(layout, view.threads, rects, frame);
    const pendingAt = pending ? pending.s : null;
    // 入力中の対象の基準の矩形（枠の座標）：範囲は、その基準のブロックの箱（入力中の範囲の枠は、基準の箱 × 入力欄の比率で置く：`overlay/place.ts`）。文・要素は、その行・箱（最大表示の、浮かぶ入力カードを置く：`interact/popoverTarget.ts`）
    const pendingFrame = pending ? { frame, rects: rects.get(PENDING_TID) ?? [] } : null;
    const sig = JSON.stringify([
      view.key,
      doc.rev,
      [...locs].map(([tid, l]) => [tid, locSigOf(l)]),
      [...nums],
      pendingAt,
      pendingFrame?.rects,
      [...slideOf],
      [...slideFollow],
    ]);
    if (sig === lastModel && useDoc.getState().model?.key === view.key) {
      paint();
      return;
    }
    lastModel = sig;
    const model: DocModel = {
      epoch: nextEpoch(),
      key: view.key,
      blocks: [],
      locs,
      nums,
      approx: layout.approx,
      follow: layout.follow,
      pending: null,
      pendingAt,
      pendingFrame,
      diff: null,
      ...(deck ? { slideOf, slideFollow } : {}),
    };
    useDoc.getState().setModel(model);
    paint();
  };

  /** 枠の上に重ねる矩形：CSS Custom Highlight API がない枠の、文の強調・ブロック（要素）の外枠 */
  const paint = (): void => {
    if (!doc || !layout || disposed) return;
    const sets = { lit: litSet(), resolved: resolvedSet() };
    const items: MarkItem[] = [];
    for (const [tid, spot] of layout.spots) {
      const rs = rects.get(tid);
      if (!spot || !rs?.length) continue;
      if (spot.shape === 'text') {
        if (!doc.caps.highlight) items.push({ rects: rs, cls: hlStateOf(tid, sets) });
      } else if (spot.shape === 'block') items.push({ rects: rs, cls: `pgblk ${hlStateOf(tid, sets)}` }); // 範囲の枠は、番号の層（`overlay/place.ts`）が描く
    }
    const prs = rects.get(PENDING_TID);
    if (pending && pending.shape !== 'region' && prs?.length && (pending.shape === 'block' || !doc.caps.highlight))
      items.push({ rects: prs, cls: pending.shape === 'block' ? 'pgblk pending' : 'pending' });
    paintPageMarks(art, frame, items);
    sendZones();
  };

  // ---- 位置づけ ----

  const refreshPending = (): void => {
    pending = doc ? pendingSpot(doc, useUi.getState().composer?.anchor ?? null) : null;
  };
  /** スライド表示：スライドの一覧が、この版のものとして届いているとき、その一覧（届くまでは、位置づけない：「見つからない」と、一瞬、見せない）。スライド表示でなければ undefined（`ready` は、常に真） */
  const slidesNow = (): { ready: boolean; items: ReturnType<typeof useSlides.getState>['items'] | undefined } => {
    if (!deck) return { ready: true, items: undefined };
    const st = useSlides.getState();
    return { ready: st.ready && st.key === view?.key, items: st.items };
  };
  const relayout = (): void => {
    if (!doc || !view) return;
    const sl = slidesNow();
    if (!sl.ready) return;
    layout = layoutFrameThreads(doc, view.threads, view.version, sl.items);
    refreshPending();
    verifyComposer(!!pending); // 新しい版へ移った入力欄の対象が、この版に見つかるか（Markdown の本文と同じ）
    emit();
    schedule('both');
  };

  // ---- 枠 → 画面 ----

  /** 上限を超えて届いた `page-doc`：最後の 1 つだけ覚えて、窓が空いたあとで処理する（捨てると、親が古い `rev` のまま止まり、選択・強調・矩形が、次の変更まで効かなくなる） */
  let heldDoc: object | null = null;
  let docTimer = 0;
  const releaseDoc = (): void => {
    docTimer = 0;
    const held = heldDoc;
    heldDoc = null;
    if (held && !disposed) onDoc(held);
  };
  const onDoc = (data: object): void => {
    if (!allowDoc.allow()) {
      heldDoc = data;
      if (!docTimer) docTimer = window.setTimeout(releaseDoc, allowDoc.retryIn());
      return;
    }
    heldDoc = null; // より新しいものが、いま通った：覚えていたものは、古い
    window.clearTimeout(docTimer);
    docTimer = 0;
    const next = parsePageDoc(data, { deck });
    if (!next) return;
    // 再読み込み（`rev` が、前より大きくならない）：測った矩形・待っている応答は、古い文書のもの
    if (doc && next.rev <= doc.rev) {
      rects = new Map();
      usePageSel.getState().clear(); // 選んでいた文は、古い文書のもの
    }
    doc = next;
    aids.doc(next);
    waiting = null;
    sentHl = '';
    relayout();
  };

  const onSelection = (data: object): void => {
    if (!doc || !allowSel.allow()) return;
    const sel = parsePageSel(data, doc);
    if (!sel) return; // 検査に通らない（古い `rev`・引用が文字の索引と合わない・形の誤り）：捨てる。いまのバーは、そのまま
    if ('none' in sel) {
      usePageSel.getState().clear();
      return;
    }
    // 利用者が、枠の中を操作している間（フォーカスが枠にある）だけ。資料の JS が、利用者の操作なしに、偽の選択を送っても、バーを出さない
    if (!iframe.isConnected || document.activeElement !== iframe) return;
    const anchor: Anchor = {
      blockId: sel.blockId,
      blockHash: sel.blockHash,
      // 文の選択は、ブロックの種類・文字を持たない（探し直しは、引用と前後の文脈。Markdown の本文の文の選択と同じ）
      blockTag: '',
      blockText: '',
      quote: sel.quote,
      prefix: sel.prefix,
      suffix: sel.suffix,
      label: '',
    };
    const box = frame.toScreen(sel.rect);
    const spot = selBarSpot(box);
    // 入口のバーは、選んだ文の上。そこが、上端の固定のバー（`.pagebar`）の下に潜るとき（選んだ文が、バーのすぐ下）は、文の下に出す：バーに重ならない・隠れない
    const pagebar = art.querySelector(':scope > .pagebar')?.getBoundingClientRect().bottom ?? 0;
    usePageSel.getState().show({ anchor, right: spot.right, top: spot.top >= pagebar ? spot.top : box.bottom + 8 });
  };

  /** 枠が `tid` を載せてよいもの：強調（`hl`）と、押せる矩形（`zones`）に送った `tid` */
  const knownTids = (): ReadonlySet<string> => new Set([...hlTids, ...zoneTids]);

  const onHit = (data: object): void => {
    if (!allowHit.allow()) return;
    const tid = parseHit(data, knownTids());
    const thread = tid ? view?.threads.find((t) => t.id === tid) : undefined;
    if (!thread) return;
    const ui = useUi.getState();
    if (ui.solo) ui.closeSolo();
    ui.focusThread(thread);
    ui.openPop(thread.id); // 最大表示：その場で（浮かぶカード）。通常の表示では、何もしない
  };

  /** 利用者のポインターが、枠の中の要素に入った・強調／範囲の枠／要素の外枠の上へ動いた・外へ出た：その `tid` のカードを光らせる（`tid` なしは、光らせていたカードを戻す：枠へ入るとき、この画面には、mouseout が届かない） */
  const onOver = (data: object): void => {
    const over = parseOver(data, knownTids());
    if (!over || !allowOver.allow()) return;
    const known = over.tid !== null && view?.threads.some((t) => t.id === over.tid);
    linkThread(known ? over.tid : null, false); // カードは、動かさない（`linkThread` の説明）
  };

  const onLocated = (data: object): void => {
    if (!waiting || !doc) return;
    const r = parseLocated(data, waiting.id, waiting.tids);
    if (!r) return; // 出した要求の応答でない・形の誤り：待ち続ける（次の要求で置き換わる）
    waiting = null; // 1 回だけ
    if (r.rev !== doc.rev) {
      schedule('locate'); // 文字の索引が進んだ：古い矩形は、使わない。測り直す
      return;
    }
    const next = new Map<string, Rect[]>();
    let same = rects.size === r.items.length;
    for (const it of r.items) {
      next.set(it.tid, it.rects);
      if (same && !sameRects(rects.get(it.tid), it.rects)) same = false;
    }
    if (same) {
      aids.rects(rects); // 矩形が前と同じでも、候補へ動かす頼み（「本文で見る」の押し直し）は、1 回、消費する
      return;
    }
    rects = next;
    aids.rects(rects);
    emit();
  };

  const onMessage = (data: object): void => {
    if (disposed) return;
    const type = 'type' in data ? data.type : undefined;
    if (type === 'page-doc') onDoc(data);
    else if (type === 'selection') onSelection(data);
    else if (type === 'hit') onHit(data);
    else if (type === 'located') onLocated(data);
    else if (type === 'probed') region.onProbed(data);
    else if (parseBare(data, 'moved')) {
      if (allowMoved.allow()) schedule('locate'); // 枠の中の、スクロール・transition・animation の終わり・見え方の変化（タブ・折りたたみ）
    } else if (type === 'over') onOver(data);
  };

  // ---- 画面の状態 ----

  // 選んでいる・マウスを置いているスレッド・入力欄・印を出すか：強調だけ、送り直す（位置づけは、変わらない）
  const unsubUi = useUi.subscribe((s, prev) => {
    if (s.composer?.id !== prev.composer?.id) {
      refreshPending();
      if (doc) {
        emit();
        schedule('both'); // 入力中の対象の矩形（枠の上に重ねるとき）
        return;
      }
    }
    if (s.active !== prev.active || s.linkedTid !== prev.linkedTid || s.ui.marks !== prev.ui.marks) schedule('hl');
  });

  // スライド表示：スライドの一覧が届いた・変わった（版を進めた）：位置づけ直す。現在のスライドが変わった：矩形を測り直す（隠れたスライドは空・現れたスライドは、いま測れる）。
  // 切り替えの動きが終わったあとにも、もう 1 度（動きの途中の矩形は、ずれている）。動きの長さは、枠の側（`moved`：`animationend`）も知らせる
  let settleTimer = 0;
  const unstamp = deck
    ? registerSlideStamp((blockId) => {
        const st = useSlides.getState();
        return doc && st.ready && st.key === view?.key ? slideRefOf(doc, st.items, blockId) : undefined;
      })
    : () => {};
  const unsubSlides = deck
    ? useSlides.subscribe((s, prev) => {
        if (s.items !== prev.items || s.ready !== prev.ready || s.key !== prev.key) relayout();
        if (s.cur !== prev.cur) {
          schedule('locate');
          window.clearTimeout(settleTimer);
          const wait = settleMs();
          if (wait > 0) settleTimer = window.setTimeout(() => schedule('locate'), wait + 50);
        }
      })
    : () => {};

  // 枠・本文の大きさが変わった：枠の中のレイアウトが変わる（幅）／枠の位置・縮小が変わる（画面の座標）。100ms でまとめて、測り直す
  let firstObserve = true;
  const ro = new ResizeObserver(() => {
    if (firstObserve) {
      firstObserve = false;
      return;
    }
    schedule('locate');
  });
  ro.observe(iframe);
  ro.observe(art);
  const onWindowResize = (): void => schedule('locate');
  window.addEventListener('resize', onWindowResize);
  iframe.addEventListener('load', onWindowResize);

  return {
    onMessage,
    model: () => doc,
    onResize: () => {
      if (doc) schedule('locate');
    },
    setView(next) {
      view = next;
      const ls = JSON.stringify([next.key, next.version, next.threads.map((t) => [t.id, t.version, t.anchor])]);
      const rs = JSON.stringify(next.threads.filter((t) => t.resolved).map((t) => t.id));
      if (ls !== layoutSig) {
        layoutSig = ls;
        resolvedSig = rs;
        relayout();
      } else if (rs !== resolvedSig) {
        resolvedSig = rs;
        if (doc) {
          emit();
          schedule('hl');
        }
      } else emit();
    },
    dispose() {
      disposed = true;
      aids.dispose();
      window.clearTimeout(timer);
      window.clearTimeout(docTimer);
      heldDoc = null;
      unsubUi();
      unsubSlides();
      unstamp();
      window.clearTimeout(settleTimer);
      ro.disconnect();
      window.removeEventListener('resize', onWindowResize);
      iframe.removeEventListener('load', onWindowResize);
      clearPageMarks(art);
      usePageSel.getState().clear();
      if (view && useDoc.getState().model?.key === view.key) useDoc.getState().setModel(null);
      region.dispose();
    },
  };
}
