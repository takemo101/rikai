// スライドの概観（F73・SL5）：窓いっぱいのレイヤー（`z-index` 80）に、すべてのスライドを縮小図の格子で並べる。操作帯の「一覧」で開く。
// 1 枚ごとに：縮小図（枠に撮らせた PNG：撮れなければ番号のカード）・番号・題・コメントの丸・**理解の状態**（`slideStatus`：わからない＝琥珀・コメントあり＝青・解決済み＝緑。**色だけにせず、文字でも出す**：`aria-label` にも状態の語）。
// 押すと、そのスライドへ移って閉じる（`goto`：`jumpPos`）。閉じる手段：「閉じる」ボタン・Esc（`lib/escape.ts`）・外（格子の外の余白）を押す。開いている間、枠は動かさない：位置は変えず、枠の動きは止める（`pageSlides.ts` の `fx`）。
// 枠を覆う要素なので、隠す手段を持つ（F56：閉じる）。ダイアログ（`aria-modal`）：開いたら、いまのスライドへフォーカス・閉じたら、開いたボタンへ戻す・Tab は、レイヤーの中で回る。アニメーションは持たない。
// 本文は命令的な島（`PageFrame.tsx`）：操作帯（`DeckBar.tsx`）の中から `document.body` へ、ポータルで出す（枠・本文の `transform`・`overflow` の影響を受けない）。
import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { jumpPos } from '../../shared/slides';
import { isImeKey } from '../lib/keys';
import { useView } from '../lib/view';
import { useDoc } from '../store/doc';
import { useSlides } from '../store/slides';
import { useUi } from '../store/ui';
import { STATUS_TEXT, summaryOf } from './SlideList';
import { SlideThumb } from './SlideThumb';

const FOCUSABLE = 'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

export function SlideOverview() {
  const open = useUi((s) => s.overview);
  if (!open) return null;
  return createPortal(<Layer />, document.body);
}

function Layer() {
  const items = useSlides((s) => s.items);
  const cur = useSlides((s) => s.cur);
  const go = useSlides((s) => s.go);
  const view = useView();
  const model = useDoc((s) => s.model);
  const slideOf = view && model && model.key === view.key ? model.slideOf : undefined;
  const sums = summaryOf(view ? view.topic.threads.filter((t) => t.page === view.page) : [], slideOf, items.length);
  const root = useRef<HTMLDivElement>(null);

  // 開いたら、いまのスライドへフォーカス。閉じたら、開いたボタンへ戻す
  useEffect(() => {
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const here =
      root.current?.querySelector<HTMLElement>('[aria-current="true"]') ??
      root.current?.querySelector<HTMLElement>('.ov-close');
    here?.focus({ preventScroll: false });
    return () => {
      if (back?.isConnected) back.focus({ preventScroll: true });
    };
  }, []);

  const close = (): void => useUi.getState().closeOverview();
  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key !== 'Tab' || isImeKey(e.nativeEvent)) return;
    const els = Array.from(root.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    const first = els[0];
    const last = els[els.length - 1];
    if (!first || !last) return;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      id="slide-overview"
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label="スライドの一覧（概観）"
      onKeyDown={onKeyDown}
      onClick={(e) => {
        if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('ov-grid')) close();
      }}
    >
      <div className="ov-head">
        <strong>スライドの一覧</strong>
        <span className="ov-legend">
          状態は、色と文字で示します：<b className="ov-s confused">わからない</b>
          <b className="ov-s open">コメントあり</b>
          <b className="ov-s done">解決済み</b>
        </span>
        <button type="button" className="tbtn ov-close" onClick={close} aria-label="一覧を閉じる">
          <X aria-hidden="true" focusable="false" />
          閉じる（Esc）
        </button>
      </div>
      <ol className="ov-grid">
        {items.map((it, i) => {
          const sum = sums[i];
          const state = sum ? STATUS_TEXT[sum.status] : '';
          const note = [state, sum?.open ? `未解決 ${sum.open} 件` : '', sum?.quiz ? '確認問題あり' : '']
            .filter(Boolean)
            .join('、');
          return (
            <li key={it.id}>
              <button
                type="button"
                className="ov-cell"
                data-status={sum?.status ?? 'none'}
                aria-current={i === cur ? 'true' : undefined}
                aria-label={`${i + 1} 枚目 ${it.title}${note ? `（${note}）` : ''}`}
                title={it.title}
                onClick={() => {
                  const pos = jumpPos(items, i);
                  if (pos) go?.(pos);
                  close();
                }}
              >
                <span className="ov-pic">
                  <SlideThumb index={i} item={it} className="ov-thumb" />
                  <span className="ov-n" aria-hidden="true">
                    {i + 1}
                  </span>
                  {sum && sum.status !== 'none' ? (
                    <span className={`ov-c ${sum.status}`} aria-hidden="true">
                      {sum.status === 'done' ? '✓' : String(sum.open)}
                    </span>
                  ) : null}
                  {sum?.quiz ? (
                    <span className="ov-q" aria-hidden="true">
                      ？確認問題
                    </span>
                  ) : null}
                </span>
                <span className="ov-t">{it.title}</span>
                {sum && sum.status !== 'none' ? (
                  <span className={`ov-s ${sum.status}`} aria-hidden="true">
                    {state}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
