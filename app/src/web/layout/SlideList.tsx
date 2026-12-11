// 左の一覧（`SideNav.tsx`）の「見出し」の位置に差し込む、スライドの一覧（F73）：1 枚 1 行の「題と番号のカード」。現在のスライドは枠（`aria-current="true"`）。押すと、そのスライドへ移る（`go`：`jumpPos`＝出し終えた状態）。
// 題は、枠が送った `title`（検査済み・見える形・120 字まで）を、**文字として**出す。長い題は、1 行に省く（`title` 属性で全文）。縮小図（サムネイル）は、SL5（枠に撮らせる方式の可否は、SL1 の実測で報告）。コメントの数・確認問題の印は、SL2。
// スライド表示の枠が出ていて、スライドが届いているときだけ描く（それ以外は、`SideNav.tsx` が、これまでどおり目次を出す）。
import { jumpPos } from '../../shared/slides';
import { useSlides } from '../store/slides';
import { useUi } from '../store/ui';
import { SectionHead } from './SectionHead';

/** 左の一覧に、スライドの一覧を出すか：このページ（`key`）の枠が、スライド表示で、スライドが 1 枚以上届いている */
export function useShowSlideList(key: string): boolean {
  return useSlides((s) => s.active && s.key === key && s.items.length > 0);
}

export function SlideList() {
  const items = useSlides((s) => s.items);
  const cur = useSlides((s) => s.cur);
  const go = useSlides((s) => s.go);
  const folded = useUi((s) => s.ui.sideFold.tocFolded);
  return (
    <nav className="slide-list" aria-label="スライドの一覧">
      <SectionHead foldKey="tocFolded" label="スライド" count={items.length} />
      <ol hidden={folded}>
        {items.map((it, i) => {
          const here = i === cur;
          return (
            <li key={it.id}>
              <button
                type="button"
                className="sl-card"
                aria-current={here ? 'true' : undefined}
                aria-label={`${i + 1} 枚目 ${it.title}`}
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
                <span className="sl-t">{it.title}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
