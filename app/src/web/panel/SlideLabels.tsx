// ワンクリックのラベル（F73）：「わからない」「例がほしい」「もっと詳しく」「飛ばしてよい」。スライド表示の右のパネルの上（と、最大表示の小さな帯）に並ぶ。
// 押すと、**そのスライド全体を指す普通のコメント**（`Anchor.slide`・文は `LABELS` の定数・未送信）が、1 クリックで作られる（入力欄を開かない）。もう一度押すと、未送信なら削除（F60 の「元に戻す」つき）・
// 送信済み・AI が返信したあとは、押せない（`aria-disabled`・理由は `title`）。同じスライドの同じラベルは、2 つ作らない：画面は、押した状態（`labelThreadOf`）と、押している間（in-flight）で防ぎ、サーバーも防ぐ（`comment` の冪等：Q7）。
// F62 の「よく使う問い」（入力欄の下のチップ）とは別の部品：あちらは、欄に文を入れるだけ（送らない・状態は欄の文）。こちらは、スレッドを作る。
// 押した状態は、色だけに頼らない：`aria-pressed`・枠・チェックの印。ラベル名は保存しない（文が本文）。
import { Check } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { LABELS, type LabelId } from '../../shared/slides';
import { useMutations } from '../api/mutations';
import { deletedMessage, SLIDE_LABEL_SENT, slideLabelAdded } from '../lib/messages';
import { useView, type View } from '../lib/view';
import { useDoc } from '../store/doc';
import { useSlides } from '../store/slides';
import { toast, useUi } from '../store/ui';
import { labelThreadOf, labelUndoable, slideLabelAnchor } from './slideLogic';
import { nextCardTid } from './UndoStrip';

/** 押したあと、結果（取り直したスレッド）が届くまで、同じラベルを押せなくする最長の時間（ms） */
const BUSY_MAX_MS = 3000;

/**
 * 舞台の下の、ラベルの帯（最大表示のあいだだけ見える：右のパネルが畳まれていて、ラベルが見えない）。命令的な島（`PageFrame.tsx`）に、別の根で載る（呼ぶ側が、`QueryClientProvider` で包む）ので、`useView` でいまの版を読む。
 * 通常の表示では、CSS で隠す（右のパネルに、同じものがある：同じ操作を、2 か所に出さない）
 */
export function DeckLabels() {
  const view = useView();
  if (!view || view.readOnly) return null;
  return <SlideLabels view={view} />;
}

export function SlideLabels({ view }: { view: View }) {
  const items = useSlides((s) => s.items);
  const cur = useSlides((s) => s.cur);
  const model = useDoc((s) => s.model);
  const { comment, delete: remove } = useMutations();
  const [busy, setBusy] = useState<ReadonlySet<LabelId>>(new Set());
  const busyRef = useRef<Map<LabelId, number>>(new Map());
  const slide = items[cur];
  const can = view.isLatest && !view.readOnly && !!slide;

  const release = (id: LabelId): void => {
    busyRef.current.delete(id);
    setBusy(new Set(busyRef.current.keys()));
  };
  // このスライドの、スレッド：位置から導いたスライド（`DocModel.slideOf`）。版を進めて、スライドの `id` が変わっても、付いてくる。要確認（近いだけ）のものは、数えない
  const slideOf = model && model.key === view.key ? model.slideOf : undefined;
  const threads = view.topic.threads.filter(
    (t) =>
      t.page === view.page &&
      (slideOf
        ? slideOf.get(t.id) === cur && model?.slideFollow?.get(t.id)?.state !== 'review'
        : t.anchor?.slide?.id === slide?.id),
  );
  const sig = LABELS.map((l) => (slide ? (labelThreadOf(threads, l.id)?.id ?? '') : '')).join('|');
  // 結果が届いた（押した状態が変わった）：押せるようにする
  // biome-ignore lint/correctness/useExhaustiveDependencies: sig が、押した状態の変化
  useEffect(() => {
    if (busyRef.current.size) {
      busyRef.current.clear();
      setBusy(new Set());
    }
  }, [sig, cur]);

  if (!slide) return null;

  const press = (id: LabelId): void => {
    if (!can || busyRef.current.has(id)) return;
    const label = LABELS.find((l) => l.id === id);
    if (!label) return;
    const pressed = labelThreadOf(threads, id);
    if (pressed && !labelUndoable(pressed)) return; // 送信済み・返信あり：取り消さない
    const hold = window.setTimeout(() => release(id), BUSY_MAX_MS);
    busyRef.current.set(id, hold);
    setBusy(new Set(busyRef.current.keys()));
    const settle = (): void => window.clearTimeout(hold);
    if (pressed) {
      // もう一度押した：未送信なら、スレッドごと削除（F60：削除した場所に、「元に戻す」の帯）
      const card = document.querySelector<HTMLElement>(`#threads .thread[data-tid="${CSS.escape(pressed.id)}"]`);
      const place = {
        where: 'panel' as const,
        before: card ? nextCardTid(card) : null,
        beforeMsg: null,
        height: card?.getBoundingClientRect().height ?? 0,
      };
      const msg = pressed.messages[0];
      if (!msg) {
        settle();
        return;
      }
      void remove(
        { topic: view.slug, thread: pressed.id, msg: msg.id },
        {
          onOk: (r) => {
            const s = useUi.getState();
            s.showUndo(deletedMessage('comment', s.undoStrip !== null), {
              topic: view.slug,
              page: view.page,
              undo: r.undo,
              round: r.round,
              thread: pressed.id,
              msg: msg.id,
              ...place,
              focus: false,
            });
          },
        },
      ).then((r) => {
        if (!r) {
          settle();
          release(id);
        }
      });
      return;
    }
    void comment(
      {
        topic: view.slug,
        page: view.page,
        version: view.version,
        anchor: slideLabelAnchor({ id: slide.id, n: cur + 1, title: slide.title }),
        text: label.text,
      },
      { onOk: () => toast(slideLabelAdded(label.label)) },
    ).then((r) => {
      if (!r) {
        settle();
        release(id);
      }
    });
  };

  return (
    <fieldset className="slabels" aria-label={`このスライド（${cur + 1} 枚目）への、ワンクリックのコメント`}>
      <legend>このスライドは？</legend>
      {LABELS.map((l) => {
        const t = labelThreadOf(threads, l.id);
        const locked = !!t && !labelUndoable(t);
        const on = !!t;
        const title = locked
          ? SLIDE_LABEL_SENT
          : on
            ? `「${l.text}」（もう一度押すと、取り消します）`
            : `「${l.text}」というコメントを、1 クリックで作ります（まだ AI には送られません）`;
        return (
          <button
            key={l.id}
            type="button"
            className={`slabel${on ? ' on' : ''}`}
            data-label={l.id}
            aria-pressed={on}
            aria-disabled={locked || busy.has(l.id) || !can ? true : undefined}
            title={title}
            onClick={() => press(l.id)}
          >
            {on ? <Check aria-hidden="true" focusable="false" /> : null}
            {l.label}
          </button>
        );
      })}
    </fieldset>
  );
}
