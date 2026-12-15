// 「変更を重ねる」の、変えた項目の一覧（F77・FL3）：図の上の帯。追加 n・変更 n・削除 n（カード・線の合計）と、項目（カード・線の題）。押すと、そのカードへ移る（線は、線を選んで、元のカードへ寄せる）。
// **色だけにしない**：印の名前（追加・変更・削除）と、変えた項目の名前（題・色…）を、文字で出す。文字は、React の文字として出す（`innerHTML` を使わない）。
// 図に重ねる印は、`FlowCanvas` が、`marks`（`diff.ts` が作る）で描く。ここは、一覧だけ。
import { useFlowSel } from '../store/flowSel';
import type { FlowChange, FlowMark, FlowOverlay } from './diff';
import './flowdiff.css';

const MARK_LABEL: Record<FlowMark, string> = { add: '追加', chg: '変更', del: '削除' };
const TARGET_LABEL = { card: 'カード', edge: '線' } as const;

/** 項目を押した：カードは、選んで中央へ。線は、線を選び、元のカードを中央へ（`reveal` は、カードのためのもの） */
function go(c: FlowChange): void {
  const flowSel = useFlowSel.getState();
  if (c.target === 'card') {
    flowSel.select({ kind: 'card', id: c.id }, true);
    return;
  }
  flowSel.select({ kind: 'edge', id: c.id });
  useFlowSel.setState((s) => ({ reveal: { kind: 'card' as const, id: c.go, n: (s.reveal?.n ?? 0) + 1 } }));
}

export function FlowChanges({ overlay }: { overlay: FlowOverlay }) {
  const { total, counts, changes, directionChanged } = overlay;
  const breakdown = (m: 'added' | 'changed' | 'removed'): string => `カード ${counts.cards[m]}・線 ${counts.edges[m]}`;
  return (
    <section className="flowchg" aria-label="前の版からの変更">
      <div className="fch-head">
        <strong className="fch-title">前の版からの変更</strong>
        <span className="fch-n fch-add" title={breakdown('added')}>
          追加 {total.add}
        </span>
        <span className="fch-n fch-chg" title={breakdown('changed')}>
          変更 {total.chg}
        </span>
        <span className="fch-n fch-del" title={breakdown('removed')}>
          削除 {total.del}
        </span>
        {directionChanged ? <span className="fch-dir">向きが変わりました（図の向きは、今の版）</span> : null}
        {changes.length === 0 ? <span className="fch-none">変わった所はありません</span> : null}
      </div>
      {changes.length ? (
        <ul className="fch-list" aria-label="変えた項目">
          {changes.map((c) => (
            <li key={`${c.target}:${c.id}`}>
              <button
                type="button"
                className={`fch-item fch-${c.mark}`}
                data-change={c.mark}
                data-target={c.target}
                data-id={c.id}
                title={`${MARK_LABEL[c.mark]}：${TARGET_LABEL[c.target]}「${c.text}」${c.fields.length ? `（${c.fields.join('・')}）` : ''}`}
                onClick={() => go(c)}
              >
                <span className="fch-mark">{MARK_LABEL[c.mark]}</span>
                <span className="fch-kind">{TARGET_LABEL[c.target]}</span>
                <span className="fch-text">{c.text}</span>
                {c.fields.length ? <span className="fch-fields">{c.fields.join('・')}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
