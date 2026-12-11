// 左の一覧（`SideNav.tsx`）の「見出し」の位置に差し込む、スライドの一覧（F73）：1 枚 1 行の「題と番号のカード」。現在のスライドは枠（`aria-current="true"`）。押すと、そのスライドへ移る（`go`：`jumpPos`＝出し終えた状態）。
// 理解の状態（`slideStatus`：わからない＞コメントあり＞解決済み）・未解決のコメントの数・「？確認問題」（AI の未回答の質問）を、カードの縁・丸・印で出す（色だけに頼らない：文字・`aria-label`）。コメントは、位置から導いたスライド（`DocModel.slideOf`）で数える。
// 題は、枠が送った `title`（検査済み・見える形・120 字まで）を、**文字として**出す。長い題は、1 行に省く（`title` 属性で全文）。縮小図（サムネイル）は、枠に撮らせた PNG（`SlideThumb.tsx`）：撮れるまで・撮れなかったときは、番号のカード。
// スライド表示の枠が出ていて、スライドが届いているときだけ描く（それ以外は、`SideNav.tsx` が、これまでどおり目次を出す）。
import { jumpPos, type SlideStatus, slideStatus } from '../../shared/slides';
import type { Thread } from '../../shared/types';
import type { View } from '../lib/view';
import { isQuizThread } from '../panel/logic';
import { useDoc } from '../store/doc';
import { useSlides } from '../store/slides';
import { useUi } from '../store/ui';
import { SectionHead } from './SectionHead';
import { SlideThumb } from './SlideThumb';

/** 左の一覧に、スライドの一覧を出すか：このページ（`key`）の枠が、スライド表示で、スライドが 1 枚以上届いている */
export function useShowSlideList(key: string): boolean {
  return useSlides((s) => s.active && s.key === key && s.items.length > 0);
}

export const STATUS_TEXT: Record<SlideStatus, string> = {
  confused: 'わからない',
  open: 'コメントあり',
  done: '解決済み',
  none: '',
};

/** スライドごとの、コメント（位置から導いたスライドで分ける）：状態・未解決の数・確認問題の有無 */
export function summaryOf(
  threads: readonly Thread[],
  slideOf: ReadonlyMap<string, number> | undefined,
  count: number,
): { status: SlideStatus; open: number; quiz: boolean }[] {
  const by: Thread[][] = Array.from({ length: count }, () => []);
  for (const t of threads) {
    const i = slideOf?.get(t.id);
    if (i !== undefined) by[i]?.push(t);
  }
  return by.map((ts) => ({
    status: slideStatus(ts),
    open: ts.filter((t) => !t.resolved).length,
    quiz: ts.some(isQuizThread),
  }));
}

export function SlideList({ view }: { view: View }) {
  const items = useSlides((s) => s.items);
  const cur = useSlides((s) => s.cur);
  const go = useSlides((s) => s.go);
  const folded = useUi((s) => s.ui.sideFold.tocFolded);
  const model = useDoc((s) => s.model);
  const slideOf = model && model.key === view.key ? model.slideOf : undefined;
  const sums = summaryOf(
    view.topic.threads.filter((t) => t.page === view.page),
    slideOf,
    items.length,
  );
  return (
    <nav className="slide-list" aria-label="スライドの一覧">
      <SectionHead foldKey="tocFolded" label="スライド" count={items.length} />
      <ol hidden={folded}>
        {items.map((it, i) => {
          const here = i === cur;
          const sum = sums[i];
          const state = sum ? STATUS_TEXT[sum.status] : '';
          const note = [state, sum?.open ? `未解決 ${sum.open} 件` : '', sum?.quiz ? '確認問題あり' : '']
            .filter(Boolean)
            .join('、');
          return (
            <li key={it.id}>
              <button
                type="button"
                className="sl-card"
                data-status={sum?.status ?? 'none'}
                aria-current={here ? 'true' : undefined}
                aria-label={`${i + 1} 枚目 ${it.title}${note ? `（${note}）` : ''}`}
                title={it.title}
                onClick={() => {
                  const pos = jumpPos(items, i);
                  if (pos) go?.(pos);
                  useUi.getState().closeSideDrawer(); // 重ねて出している一覧（ドロワー）は、移ったら、しまう
                }}
              >
                <span className="sl-n" aria-hidden="true">
                  {i + 1}
                </span>
                <SlideThumb index={i} item={it} />
                <span className="sl-t">{it.title}</span>
                {sum?.quiz ? (
                  <span className="sl-q" title="確認問題（AI の質問）があります" aria-hidden="true">
                    ？
                  </span>
                ) : null}
                {sum && sum.status !== 'none' ? (
                  <span className={`sl-c ${sum.status}`} title={note} aria-hidden="true">
                    {sum.status === 'done' ? '✓' : String(sum.open)}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
