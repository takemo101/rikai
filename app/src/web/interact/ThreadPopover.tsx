// 最大表示（F74）の、浮かぶスレッド：印（文の強調・ブロックの外枠・範囲の枠）・番号の丸・枠の中の印を押すと、**その場で**、`ThreadCard`（返信・解決・編集・削除ができる）を、印の近くに出す。
// 右のコメント欄を開かなくても、読んで・返信できる。開く操作は `stage.openPop(tid)`（押した部品が呼ぶ：`doc/Article.tsx`・`overlay/Overlays.tsx`・`htmlpage/pageComments.ts`）。
// 閉じる（Esc・外を押す・×）。置き場：`ThreadsPanel` の `PanelContext` の中（`ComposerPopover` と同じ：`afterComment` を引き継ぐ）。入力欄の浮かぶカードを出している間・拡大表示が開いている間は、出さない。
// スレッドごと削除した直後は、その場に「元に戻す」の帯を出す（右の欄が畳まれていて、帯が見えないため）。
import { X } from 'lucide-react';
import { useContext, useEffect, useMemo, useRef } from 'react';
import type { Thread } from '../../shared/types';
import type { View } from '../lib/view';
import { type PanelActions, PanelContext } from '../panel/panelContext';
import { ThreadCard } from '../panel/ThreadCard';
import { UndoStrip, useStripFor } from '../panel/UndoStrip';
import { useDoc } from '../store/doc';
import { composerPopoverOn } from '../store/slices/stage';
import { type UndoStrip as Strip, useUi } from '../store/ui';
import { threadSpot } from './popoverTarget';
import { useFloatPlace, useOutsideClose } from './useFloat';

export function ThreadPopover({ view }: { view: View }) {
  const pop = useUi((s) => s.pop);
  const shown = useUi((s) => s.max && s.lightbox === null);
  const composerOn = useUi((s) => composerPopoverOn(s));
  const thread = pop ? view.topic.threads.find((t) => t.id === pop && t.page === view.page) : undefined;
  const undo = useStripFor('panel');
  const deleted =
    pop !== null && !thread && undo?.thread === pop && undo.topic === view.slug && undo.page === view.page;
  const open = pop !== null && (!!thread || deleted);
  // 開いているスレッドが、なくなった（別のページ・版へ移った・削除の「元に戻す」の時間切れ）・浮かぶ入力カードが開いた（浮かぶカードは、1 つだけ）：状態も、閉じる
  useEffect(() => {
    if (pop !== null && (!open || composerOn)) useUi.getState().closePop();
  }, [pop, open, composerOn]);
  useOutsideClose(shown && open, () => useUi.getState().closePop());
  if (!shown || !open || pop === null) return null;
  return <Card view={view} tid={pop} thread={thread ?? null} strip={deleted ? undo : null} />;
}

function Card({ view, tid, thread, strip }: { view: View; tid: string; thread: Thread | null; strip: Strip | null }) {
  const model = useDoc((s) => s.model);
  const mine = model && model.key === view.key ? model : null;
  const editing = useUi((s) => s.editing);
  const parent = useContext(PanelContext);
  const ref = useRef<HTMLDivElement>(null);
  useFloatPlace(ref, () => threadSpot(mine?.locs.get(tid)));
  // 開いたとき、カードの中へフォーカス（キーボードで、返信・解決へ進める）。閉じたら、押した印へは戻さない（印は、本文の中の、マウスの入口）
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);

  // カードの見出しを押しても、本文（窓の後ろ）を動かさない：選ぶだけ。ここ（浮かぶカード）が、その場で読む場所
  const actions = useMemo<PanelActions>(
    () => ({
      focusThread: (id) => useUi.getState().setActive(id),
      afterComment: (id, composerId) => parent?.afterComment(id, composerId),
    }),
    [parent],
  );
  const seen = useUi.getState().seen; // 描き直すときの値（パネルと同じ）：読んだだけで、すぐ、たたまない

  return (
    // biome-ignore lint/a11y/useSemanticElements: 浮かぶカード（`fieldset` は、枠線・余白の、既定の見た目を持つ）。名前を持つ、カードの入れ物
    <div className="max-pop max-pop-thread" role="group" aria-label="コメント" tabIndex={-1} ref={ref}>
      <button
        type="button"
        className="iconbtn max-pop-x"
        aria-label="コメントを閉じる"
        title="コメントを閉じる"
        onClick={() => useUi.getState().closePop()}
      >
        <X aria-hidden="true" focusable="false" />
      </button>
      <div className="max-pop-body">
        <PanelContext.Provider value={actions}>
          {thread ? (
            <ThreadCard view={view} thread={thread} full model={mine} seen={seen} editing={editing} />
          ) : strip ? (
            <UndoStrip strip={strip} />
          ) : null}
        </PanelContext.Provider>
      </div>
    </div>
  );
}
