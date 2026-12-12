// 左の一覧（`SideNav.tsx`）の「見出し」の位置に差し込む、スライドの一覧（F73）：1 枚 1 行の「題と番号のカード」。現在のスライドは枠（`aria-current="true"`）。押すと、そのスライドへ移る（`go`）。
// 理解の状態（`slideStatus`：わからない＞コメントあり＞解決済み）・未解決のコメントの数・「？確認問題」（AI の未回答の質問）を、カードの縁・丸・印で出す（色だけに頼らない：文字・`aria-label`）。コメントは、位置から導いたスライド（`DocModel.slideOf`）で数える。
// 題は、枠が送った `title`（検査済み・見える形・120 字まで）を、**文字として**出す。長い題は、1 行に省く（`title` 属性で全文）。縮小図（サムネイル）は、枠に撮らせた PNG（`SlideThumb.tsx`）：撮れるまで・撮れなかったときは、番号のカード。
// スライド表示の枠が出ていて、スライドが届いているときだけ描く（それ以外は、`SideNav.tsx` が、これまでどおり目次を出す）。
import type { View } from '../lib/view';
import { useSlides } from '../store/slides';
import { useUi } from '../store/ui';
import { SectionHead } from './SectionHead';
import { SlideThumb } from './SlideThumb';
import { summaryNote, useSlideSummaries } from './slideSummary';

export function SlideList({ view }: { view: View }) {
  const items = useSlides((s) => s.items);
  const cur = useSlides((s) => s.cur);
  const go = useSlides((s) => s.go);
  const folded = useUi((s) => s.ui.sideFold.tocFolded);
  const sums = useSlideSummaries(view);
  return (
    <nav className="slide-list" aria-label="スライドの一覧">
      <SectionHead foldKey="tocFolded" label="スライド" count={items.length} />
      <ol hidden={folded}>
        {items.map((it, i) => {
          const here = i === cur;
          const sum = sums[i];
          const note = summaryNote(sum);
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
                  go?.(i);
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
