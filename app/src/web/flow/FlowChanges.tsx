// 「変更を重ねる」の、変えた項目（F77・FL3）：図の上のバーの右端に、見出し「追加 n・変更 n・削除 n」（カード・線の合計）。**見出しを押すと、一覧を【広げる｜たたむ】**（既定：たたむ。`aria-expanded`）。
// 広げた一覧は、**図に重ねて**出す（図の領域を縮めない・最大で画面の 40%・中でスクロール）。常時出す帯は、図を上から圧迫するので、置かない。外を押す・Esc・項目を押す、で、たたむ（焦点は、見出しへ戻る）。
// 項目を押すと、そのカードへ移る（線は、線を選んで、元のカードへ寄せる）。**色だけにしない**：印の名前（追加・変更・削除）と、変えた項目の名前（題・色…）を、文字で出す。文字は、React の文字として出す（`innerHTML` を使わない）。
// 図に重ねる印は、`FlowCanvas` が、`marks`（`diff.ts` が作る）で描く。ここは、見出しと一覧だけ。
import { ChevronDown, ChevronUp } from 'lucide-react';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { isImeKey } from '../lib/keys';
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
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLElement>(null);
  const head = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const expanded = open && changes.length > 0;
  const breakdown = (m: 'added' | 'changed' | 'removed'): string => `カード ${counts.cards[m]}・線 ${counts.edges[m]}`;

  // 外を押したら閉じる（焦点は、押した先のまま）
  useEffect(() => {
    if (!expanded) return;
    const down = (e: PointerEvent): void => {
      if (e.target instanceof Node && !wrap.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [expanded]);

  const close = (refocus: boolean): void => {
    setOpen(false);
    if (refocus) head.current?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    if (!expanded || e.key !== 'Escape' || isImeKey(e.nativeEvent)) return; // 変換中の Esc は、変換の取り消し
    e.stopPropagation(); // 画面の、ほかの Esc（最大表示を解く・選択の取り消し）へ、渡さない
    close(true);
  };

  const summary = (
    <>
      <span className="fch-n fch-add" title={breakdown('added')}>
        追加 {total.add}
      </span>
      <span className="fch-n fch-chg" title={breakdown('changed')}>
        変更 {total.chg}
      </span>
      <span className="fch-n fch-del" title={breakdown('removed')}>
        削除 {total.del}
      </span>
    </>
  );
  return (
    <section
      ref={wrap}
      className="flowchg"
      aria-label="前の版からの変更"
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (expanded && e.relatedTarget instanceof Node && !wrap.current?.contains(e.relatedTarget)) setOpen(false); // Tab で外へ
      }}
    >
      {changes.length ? (
        <button
          ref={head}
          type="button"
          className="fch-head"
          aria-expanded={expanded}
          aria-controls={panelId}
          aria-label={`前の版からの変更：追加 ${total.add}・変更 ${total.chg}・削除 ${total.del}`}
          title={expanded ? '前の版からの変更：一覧をたたむ' : '前の版からの変更：一覧を広げる'}
          onClick={() => setOpen((o) => !o)}
        >
          {summary}
          {expanded ? (
            <ChevronUp className="fch-chev" aria-hidden="true" focusable="false" />
          ) : (
            <ChevronDown className="fch-chev" aria-hidden="true" focusable="false" />
          )}
        </button>
      ) : (
        <div className="fch-head">
          <span className="fch-title">前の版からの変更</span>
          <span className="fch-none">変わった所はありません</span>
        </div>
      )}
      {directionChanged ? <span className="fch-dir">向きが変わりました（図の向きは、今の版）</span> : null}
      {changes.length ? (
        <div id={panelId} className="fch-panel" hidden={!expanded}>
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
                  onClick={() => {
                    go(c);
                    close(true); // 選んだら、たたむ（一覧が、選んだカードを覆わない）
                  }}
                >
                  <span className="fch-mark">{MARK_LABEL[c.mark]}</span>
                  <span className="fch-kind">{TARGET_LABEL[c.target]}</span>
                  <span className="fch-text">{c.text}</span>
                  {c.fields.length ? <span className="fch-fields">{c.fields.join('・')}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
