// 左のカード一覧（F77）：フローのページで、「見出し」（`Outline`）の位置に出る（スライドの `SlideList` と同じ置き場）。1 枚 1 行：種類のアイコン・題・コメントの数（未解決）・子ページを開くリンク。押す（Enter）＝選んで、キャンバスの中央へ寄せる・選んでいるものをもう一度押す（Enter）＝詳細（モーダル）を開く。
// **キーボード**：Tab の止まりは 1 つ（`stopIndex`）・↑↓・Home・End でカードの間・←→で、行の中（項目 ↔ 子ページのリンク）。部品の中の移動で、グローバルなショートカットではない（Q8）。
// 順は、原本（AI が書いた順）。件数は、そのカードに付いた未解決のコメント（付け先は、`locateFlow` で探し直す：版をまたいで、付いてくる）。コメントの印を隠すモード（F56）でも、一覧の数は出す。
// 選んでいるもの・描いているフローは、`store/flowSel.ts`（本文の側と、このストアでつなぐ：互いに import しない）。
import { Check, CircleStop, Diamond, FileText, type LucideIcon, Play, Square } from 'lucide-react';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import type { FlowKind } from '../../shared/flow';
import { locateThreads, openCountsByCard } from '../flow/flowThreads';
import { KIND_LABEL } from '../lib/flowNames';
import { hrefOf } from '../lib/route';
import type { View } from '../lib/view';
import { useFlowSel } from '../store/flowSel';
import { useUi } from '../store/ui';
import { isNavKey, nextInRow, nextRow, stopIndex } from './cardNav';
import { SectionHead } from './SectionHead';

const KIND_ICON: Record<FlowKind, LucideIcon> = { start: Play, step: Square, decision: Diamond, end: CircleStop };

export function CardList({ view }: { view: View }) {
  const shown = useFlowSel((s) => s.key === view.key);
  const flow = useFlowSel((s) => s.flow);
  const sel = useFlowSel((s) => s.sel);
  const folded = useUi((s) => s.ui.sideFold.tocFolded);
  const nav = useRef<HTMLElement>(null);
  const [focused, setFocused] = useState<number | null>(null); // 一覧の中で、焦点のある項目（外にあるとき null）
  const threads = view.topic.threads;
  // カードごとの、未解決のコメントの数：付け先を、いまの版のフローから探し直した結果（`locateFlow`：`id` が変わっても、題が同じなら付いてくる）。カードに決まらないもの（線・要確認・位置なし）は、数えない
  const open = useMemo(() => {
    if (!flow || !shown) return new Map<string, number>();
    const here = threads.filter((t) => t.page === view.page);
    return openCountsByCard(locateThreads(here, view.page, view.version, flow), here);
  }, [threads, view.page, view.version, flow, shown]);

  // 図で選んだとき、その行が一覧の外にあれば、見える所へ（動きなし・足りない分だけ）。一覧から選んだときは、すでに見えている（何も動かない）
  const selId = sel?.kind === 'card' ? sel.id : null;
  useEffect(() => {
    if (!selId || !shown) return;
    for (const el of nav.current?.querySelectorAll<HTMLElement>('.fl-item') ?? [])
      if (el.dataset.card === selId) el.scrollIntoView?.({ block: 'nearest' });
  }, [selId, shown]);

  if (!shown || !flow || flow.cards.length === 0) return null;
  const cards = flow.cards;
  const selected = sel?.kind === 'card' ? cards.findIndex((c) => c.id === sel.id) : -1;
  const stop = stopIndex(focused, selected, cards.length);

  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    const kind = isNavKey(e.nativeEvent);
    if (!kind) return;
    const here = document.activeElement;
    const row = here instanceof HTMLElement && nav.current?.contains(here) ? here.closest('li') : null;
    const inRow = [...(row?.querySelectorAll<HTMLElement>('.fl-item, .fl-open') ?? [])]; // 行の中：項目・子ページのリンクの順
    if (kind === 'row') {
      const to = nextInRow(e.key, here instanceof HTMLElement ? inRow.indexOf(here) : -1, inRow.length);
      if (to === null) return;
      e.preventDefault();
      inRow[to]?.focus();
      return;
    }
    const items = [...(nav.current?.querySelectorAll<HTMLElement>('.fl-item') ?? [])];
    const i = inRow[0] ? items.indexOf(inRow[0]) : -1; // 子ページのリンクに焦点があるときも、その行の項目から動く
    const next = i < 0 ? null : nextRow(e.key, i, items.length);
    if (next === null) return;
    e.preventDefault();
    items[next]?.focus();
  };

  return (
    <nav
      ref={nav}
      className="toc fl-list"
      aria-label="フローのカードの一覧"
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(null); // 一覧の外へ出た
      }}
    >
      <SectionHead foldKey="tocFolded" label="カード" count={cards.length} />
      <ul hidden={folded}>
        {cards.map((c, i) => {
          const Icon = KIND_ICON[c.kind];
          const n = open.get(c.id) ?? 0;
          const child = c.page ? view.pages[c.page] : undefined;
          const here = i === selected;
          return (
            <li key={c.id} className={here ? 'toc-row cur' : 'toc-row'}>
              <button
                type="button"
                className="toc-item fl-item"
                data-lv="0"
                data-card={c.id}
                title={c.summary ? `${c.title}\n${c.summary}` : c.title}
                tabIndex={i === stop ? 0 : -1}
                aria-current={here ? 'true' : undefined}
                aria-label={`${KIND_LABEL[c.kind]}：${c.title}${n ? `（未解決のコメント ${n} 件）` : ''}`}
                onFocus={() => setFocused(i)}
                onClick={() => {
                  // 1 回目（Enter も同じ）：選んで、図の中央へ寄せる。選んでいるものを、もう一度：詳細（モーダル）を開く
                  const st = useFlowSel.getState();
                  if (here && st.sel?.kind === 'card' && st.sel.id === c.id) st.openDetail();
                  else st.select({ kind: 'card', id: c.id }, true);
                  useUi.getState().closeSideDrawer(); // 重ねて出している一覧（ドロワー）は、選んだら、しまう
                }}
              >
                <Icon className="fl-kind" aria-hidden="true" focusable="false" />
                <span className="t">{c.title}</span>
                {here ? (
                  <span className="fl-check" title="選択中" aria-hidden="true">
                    <Check focusable="false" />
                  </span>
                ) : null}
              </button>
              {n || child ? (
                <span className="toc-ns">
                  {n ? (
                    <span className="toc-n" title={`未解決のコメント ${n} 件`} aria-hidden="true">
                      {n}
                    </span>
                  ) : null}
                  {child ? (
                    <a
                      className="toc-nb fl-open"
                      href={hrefOf(view.slug, c.page)}
                      tabIndex={-1}
                      title={`子ページ「${child.title}」を開く`}
                      aria-label={`子ページ「${child.title}」を開く`}
                      onFocus={() => setFocused(i)}
                    >
                      <FileText aria-hidden="true" focusable="false" />
                    </a>
                  ) : null}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
