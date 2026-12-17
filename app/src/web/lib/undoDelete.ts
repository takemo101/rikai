// スレッドごと削除して、削除した場所に「元に戻す」の帯（F60）を出す手続き：右のパネルのラベル（スライド・ボード）と、ボードの消しゴム。
// 発言だけを消す削除（`panel/Message.tsx`：ドック・発言の場所・フォーカス）は、条件が違うので、ここを通さない。
import type { Mutations } from '../api/mutations';
import { useUi } from '../store/ui';
import { deletedMessage } from './messages';

/** カード（またはカードを包む行）の、次にあるカードのスレッド ID。なければ null（末尾）。入力欄・案内は、飛ばす */
export function nextCardTid(card: HTMLElement): string | null {
  const host = card.parentElement?.classList.contains('rowopen') ? card.parentElement : card;
  for (let el = host.nextElementSibling; el; el = el.nextElementSibling) {
    const tid = (el as HTMLElement).dataset.tid ?? el.querySelector<HTMLElement>('.thread[data-tid]')?.dataset.tid;
    if (tid) return tid;
  }
  return null;
}

/**
 * スレッド `thread`（最初の発言 `msg`）を削除し、カードのあった場所に帯を出す。場所と高さは、押した時点で測る（応答のあとでは、画面の更新で、もう消えているかもしれない）。
 * 失敗したら null（理由は、エラーのトーストが言う）
 */
export function deleteThreadWithUndo(a: {
  remove: Mutations['delete'];
  slug: string;
  page: string;
  thread: string;
  msg: string;
}): ReturnType<Mutations['delete']> {
  const card = document.querySelector<HTMLElement>(`#threads .thread[data-tid="${CSS.escape(a.thread)}"]`);
  const place = {
    where: 'panel' as const,
    before: card ? nextCardTid(card) : null,
    beforeMsg: null,
    height: card?.getBoundingClientRect().height ?? 0,
  };
  return a.remove(
    { topic: a.slug, thread: a.thread, msg: a.msg },
    {
      onOk: (r) => {
        const s = useUi.getState();
        s.showUndo(deletedMessage('comment', s.undoStrip !== null), {
          topic: a.slug,
          page: a.page,
          undo: r.undo,
          round: r.round,
          thread: a.thread,
          msg: a.msg,
          ...place,
          focus: false,
        });
      },
    },
  );
}
