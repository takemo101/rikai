// 左の一覧（`#side`）：理解の対象（トピック：`TopicList.tsx`）と、開いているトピックのページの木・見ているページの見出しの目次（`Outline.tsx`）。
// **左の一覧全体が、1 つのスクロール**（トピックの一覧の中で、別にスクロールしない）：トピックが多くても、グループ・「ほか n 件を表示」・絞り込みで収める。3 つの節は、見出しを押して、畳める（`SectionHead.tsx`）。
import { CornerDownRight, FileText, LayoutGrid, Plus, Workflow } from 'lucide-react';
import { VERSION } from '../../shared/version';
import type { TopicSummary } from '../api/queries';
import { hrefOf } from '../lib/route';
import { isBoardPage, isFlowPage, type View } from '../lib/view';
import { useUi } from '../store/ui';
import { CardList } from './CardList';
import { FrameList } from './FrameList';
import { Outline } from './Outline';
import { SectionHead } from './SectionHead';
import { SlideList } from './SlideList';
import { TopicList } from './TopicList';
import { PAGES_LIMIT, pagesToShow } from './topicGroups';
import { useShowSlideList } from './useShowSlideList';

export interface SideNavProps {
  topics: readonly TopicSummary[];
  /** 開いているトピック（ルートの slug。読めない形式のトピックを選んでいる間は null） */
  currentSlug: string | null;
  /** 取得済みのトピックと、見ているページ（なければ null：ページの木は、出さない） */
  view: View | null;
  /** 画面のエージェントが使える：一覧の上に「新しい資料」を出す */
  canCreate?: boolean;
}

export function SideNav({ topics, currentSlug, view, canCreate = false }: SideNavProps) {
  const slideList = useShowSlideList(view?.key ?? ''); // スライド表示のとき：「見出し」の位置に、スライドの一覧（F73）
  const flowList = !!view && isFlowPage(view); // フローのページ：「見出し」の位置に、カードの一覧（F77）
  const boardList = !!view && isBoardPage(view); // ボードのページ：「見出し」の位置に、フレームの一覧（F78）
  return (
    <aside id="side" aria-label="左の一覧（トピック・ページ・見出し）">
      {canCreate ? <NewDocButton /> : null}
      <TopicList topics={topics} currentSlug={currentSlug} view={view} />
      {view ? <PageTree view={view} /> : null}
      {view ? (
        flowList ? (
          <CardList view={view} />
        ) : boardList ? (
          <FrameList view={view} />
        ) : slideList ? (
          <SlideList view={view} />
        ) : (
          <Outline view={view} />
        )
      ) : null}
      {/* 版：一覧の下端に、小さく（上のバーは混ませない）。コピーできる文字。ドロワー・空・終了のあとの一覧でも、ここで見える */}
      <div className="side-ver" title={`rikai v${VERSION}`}>
        {`v${VERSION}`}
      </div>
    </aside>
  );
}

/** 「新しい資料」のダイアログを開く（左の一覧の上・トピックがないときの案内） */
export function NewDocButton() {
  return (
    <button type="button" className="ghost ag-newbtn" onClick={() => useUi.getState().openDialog('new')}>
      <Plus aria-hidden="true" focusable="false" />
      新しい資料
    </button>
  );
}

function PageTree({ view }: { view: View }) {
  const folded = useUi((s) => s.ui.sideFold.pagesFolded);
  const more = useUi((s) => s.ui.sideFold.pagesMore);
  const all = view.pages;
  const openCount = (id: string): number => view.topic.threads.filter((t) => t.page === id && !t.resolved).length;
  const children = (parent: string | null): string[] =>
    Object.keys(all).filter((id) => (all[id]?.parent ?? null) === parent);
  // 深さ優先（木の上から下）の順。多いときは、先頭の数ページと、いまのページ（とその親）だけ見せて、残りは「ほか n ページを表示」
  const order: string[] = [];
  const walk = (parent: string | null): void => {
    for (const id of children(parent)) {
      order.push(id);
      walk(id);
    }
  };
  walk(null);
  const show = pagesToShow(order, (id) => all[id]?.parent ?? null, view.page, PAGES_LIMIT, more);
  const tree = (parent: string | null, depth: number) => {
    const kids = children(parent).filter((id) => show.has(id));
    if (!kids.length) return null;
    return (
      <ul className="tree">
        {kids.map((id) => {
          const n = openCount(id);
          return (
            <li key={id}>
              <a href={hrefOf(view.slug, id)} className={id === view.page ? 'cur' : undefined} title={all[id]?.title}>
                {all[id]?.kind === 'flow' ? (
                  <Workflow aria-hidden="true" focusable="false" />
                ) : all[id]?.kind === 'board' ? (
                  <LayoutGrid aria-hidden="true" focusable="false" />
                ) : depth ? (
                  <CornerDownRight aria-hidden="true" focusable="false" />
                ) : (
                  <FileText aria-hidden="true" focusable="false" />
                )}
                <span className="t">{all[id]?.title}</span>
                <span className="ver"> v{all[id]?.versions}</span>
                {n ? <span className="badge">{n}</span> : null}
              </a>
              {tree(id, depth + 1)}
            </li>
          );
        })}
      </ul>
    );
  };
  const hidden = order.length - show.size;
  return (
    <>
      <SectionHead foldKey="pagesFolded" label="ページ" count={order.length} />
      {folded ? null : tree(null, 0)}
      {!folded && (hidden > 0 || (more && order.length > PAGES_LIMIT + 1)) ? (
        <button
          type="button"
          className="more"
          aria-expanded={more}
          onClick={() => useUi.getState().toggleFold('pagesMore')}
        >
          {more ? `先頭の ${PAGES_LIMIT} ページだけにする` : `ほか ${hidden} ページを表示`}
        </button>
      ) : null}
    </>
  );
}
