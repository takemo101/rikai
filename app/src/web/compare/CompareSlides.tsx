// 版を並べて比べる画面（F44）の、スライドの一覧（F73・SL5）：**両方の版がスライドのあるページのときだけ**。左右のスライドを、`id` で対応づけ（`diffSlides`：追加＝右にだけ・削除＝左にだけ・変更＝`hash` が違う・移動＝`id`・`hash` が同じで並びの順が違う）、
// 縮小図（枠に撮らせた PNG：撮れなければ番号のカード）を左右に並べて、**変わったスライドに印**（色＋文字：追加・削除・変更・移動。同じものは、印なし）。押すと、**左右の枠が、同じ `id` のスライドへ**（`onPick`：`goto` の連動は、呼ぶ側）。
// `hash` は、枠の橋が出した値をそのまま比べる（親は、再計算しない）。読み取り専用：コメントの入口はない。

import type { StoreApi } from 'zustand';
import { useStore } from 'zustand';
import { diffSlides, type SlideDiffRow, type SlideItem } from '../../shared/slides';
import { SlideThumb } from '../layout/SlideThumb';
import type { SlidesStore } from '../store/slides';

type Store = StoreApi<SlidesStore>;

const KIND_TEXT: Record<SlideDiffRow['kind'], string> = {
  same: '',
  changed: '変更',
  moved: '移動',
  added: '追加',
  removed: '削除',
};

export interface CompareSlidesProps {
  left: { version: number; store: Store };
  right: { version: number; store: Store };
  /** 押した行（`id`）：左右の枠を、その `id` のスライドへ出す */
  onPick: (id: string) => void;
}

function Cell({
  side,
  version,
  index,
  item,
  store,
  row,
  onPick,
}: {
  side: '左' | '右';
  version: number;
  index: number | null;
  item: SlideItem | undefined;
  store: Store;
  row: SlideDiffRow;
  onPick: (id: string) => void;
}) {
  const here = useStore(store, (s) => s.cur === index && s.ready);
  if (index === null || !item) return <span className="cs-gap" aria-hidden="true" />;
  const kind = KIND_TEXT[row.kind];
  const note = [kind, row.kind === 'changed' && row.moved ? '移動' : ''].filter(Boolean).join('、');
  return (
    <button
      type="button"
      className="cs-cell"
      aria-current={here ? 'true' : undefined}
      aria-label={`${side}（v${version}）の ${index + 1} 枚目 ${item.title}${note ? `（${note}）` : ''}`}
      title={item.title}
      onClick={() => onPick(row.id)}
    >
      <SlideThumb index={index} item={item} store={store} className="cs-thumb" />
      <span className="cs-n" aria-hidden="true">
        {index + 1}
      </span>
      <span className="cs-t">{item.title}</span>
    </button>
  );
}

export function CompareSlides({ left, right, onPick }: CompareSlidesProps) {
  const li = useStore(left.store, (s) => s.items);
  const ri = useStore(right.store, (s) => s.items);
  const lReady = useStore(left.store, (s) => s.ready);
  const rReady = useStore(right.store, (s) => s.ready);
  if (!lReady || !rReady) {
    return (
      <p className="cmpnote cs-wait" role="status">
        スライドの一覧を読み込み中…
      </p>
    );
  }
  const diff = diffSlides(li, ri);
  const c = diff.counts;
  return (
    <section className="cmpslides" aria-label="スライドの一覧（左右の版）">
      <h3 className="cs-title">スライドの一覧</h3>
      <p className="cs-sum" role="status" aria-live="polite">
        変更 {c.changed}・追加 {c.added}・削除 {c.removed}・移動 {c.moved}・同じ {c.same}
        <span className="cs-hint">（押すと、左右の枠が、同じスライドを出します）</span>
      </p>
      <ol className="cs-rows">
        {diff.rows.map((row) => (
          <li
            key={row.id}
            className="cs-row"
            data-id={row.id}
            data-kind={row.kind}
            data-moved={row.moved ? 'true' : undefined}
          >
            <Cell
              side="左"
              version={left.version}
              index={row.l}
              item={row.l === null ? undefined : li[row.l]}
              store={left.store}
              row={row}
              onPick={onPick}
            />
            <span className="cs-mark" data-kind={row.kind}>
              {KIND_TEXT[row.kind] || '同じ'}
              {row.kind === 'changed' && row.moved ? '・移動' : ''}
            </span>
            <Cell
              side="右"
              version={right.version}
              index={row.r}
              item={row.r === null ? undefined : ri[row.r]}
              store={right.store}
              row={row}
              onPick={onPick}
            />
          </li>
        ))}
      </ol>
    </section>
  );
}
