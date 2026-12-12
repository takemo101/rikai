// 「表示」ボタン（上のバー `#btn-view`。外観のボタンの隣）と、小さなポップオーバー（F66）：本文の幅・書体・文字サイズを選ぶ。選んだ値は、すぐ本文に効き、`rikai-ui` に保存する（`ui.view`）。
// 3 つの項目は、ラジオのグループ（`<fieldset>`＋`<input type="radio">`：矢印キーで選べる。選んでいるものは、色だけでなく、太い枠・✓ で言う）。「既定に戻す」で、3 つとも既定へ。
// 開く：ボタンを押す（焦点は、選んでいる幅のラジオへ）。閉じる：Esc（焦点は、ボタンへ戻る）・外を押す・Tab で外へ出る・もう一度ボタンを押す。
// 位置は、窓に固定（上のバーのすぐ下・右寄せ）：ボタンが、狭い窓で、左寄りでも、はみ出さない。非モーダル（本文は、開いたままでも、触れる：幅を変えながら、本文を見られる）。
import { FileDown, Maximize2, Presentation, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { isImeKey } from '../lib/keys';
import { VIEW_CHOICES, VIEW_LABEL, type ViewPrefs } from '../lib/viewPrefs';
import { useUi } from '../store/ui';
import { PPTX_MODES } from './pptxSave';

const KEYS = ['width', 'font', 'size'] as const satisfies readonly (keyof ViewPrefs)[];

/**
 * `canMax`：「最大表示」を出せるか（トピックを開いている・比べていない）。狭い窓（≤ 560px）では、上のバーに置かず、ここへ入れる（上のバーは、1 行・はみ出さない）。
 * `pptx`：「PowerPoint で保存」（スライドのあるページを見ているときだけ：`SavePptx.tsx` の `usePptxButton`）。「最大表示」と同じ流儀で、狭い窓だけ、ここに出る
 * `pdf`：「PDF で保存」（スライドのあるページを見ているときだけ：`SavePdf.tsx` の `usePdfButton`）。同じ流儀
 */
export function ViewMenu({
  canMax = false,
  pptx = null,
  pdf = null,
}: {
  canMax?: boolean;
  pptx?: { running: boolean; title: string; start: (text: boolean) => void } | null;
  pdf?: { running: boolean; building: boolean; title: string; start: () => void } | null;
}) {
  const view = useUi((s) => s.ui.view);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const id = useId();

  // 開いたら、選んでいる幅のラジオへ（Tab・矢印で、ほかの項目へ）。閉じるときは、呼ぶ側が焦点を戻す
  useEffect(() => {
    if (open) pop.current?.querySelector<HTMLInputElement>('input:checked')?.focus();
  }, [open]);

  // 外を押したら閉じる（焦点は、押した先のまま）
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent): void => {
      if (e.target instanceof Node && !wrap.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [open]);

  const close = (refocus: boolean): void => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLSpanElement>): void => {
    if (!open || e.key !== 'Escape' || isImeKey(e.nativeEvent)) return; // 変換中の Esc は、変換の取り消し
    e.stopPropagation(); // 画面の、ほかの Esc（選択・入力欄の取り消し）へ、渡さない
    close(true);
  };

  const label = '表示：本文の幅・書体・文字サイズ';
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc・Tab で外へ出たときに閉じる、ポップオーバー全体の受け皿（操作の部品は、中のボタン・ラジオ）
    <span
      id="view-menu"
      ref={wrap}
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (open && e.relatedTarget instanceof Node && !wrap.current?.contains(e.relatedTarget)) setOpen(false); // Tab で外へ
      }}
    >
      <button
        id="btn-view"
        ref={button}
        type="button"
        className="iconbtn"
        title={label}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`${id}-pop`}
        onClick={() => setOpen((o) => !o)}
      >
        <SlidersHorizontal aria-hidden="true" focusable="false" />
      </button>
      {open ? (
        <div id={`${id}-pop`} ref={pop} className="viewpop" role="dialog" aria-label="本文の表示" tabIndex={-1}>
          {KEYS.map((key) => (
            <fieldset key={key} className="viewgrp" data-key={key}>
              <legend>{VIEW_LABEL[key]}</legend>
              <div className="viewopts">
                {VIEW_CHOICES[key].map(([value, text]) => (
                  <label key={value} className="viewopt">
                    <input
                      type="radio"
                      name={`${id}-${key}`}
                      value={value}
                      checked={view[key] === value}
                      onChange={() => useUi.getState().setView({ [key]: value })}
                    />
                    <span>{text}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <button
            type="button"
            className="ghost small viewreset"
            title="幅・書体・文字サイズを、すべて、既定（ふつう・ゴシック・ふつう）に戻す"
            onClick={() => useUi.getState().resetView()}
          >
            <RotateCcw aria-hidden="true" focusable="false" />
            既定に戻す
          </button>
          {pptx
            ? PPTX_MODES.map((m) => (
                <button
                  key={m.id}
                  id={`btn-pptx-menu-${m.id}`}
                  type="button"
                  className="ghost small viewpptx"
                  title={`${m.note}。${pptx.title}`}
                  aria-busy={pptx.running || undefined}
                  disabled={pptx.running}
                  onClick={() => {
                    setOpen(false);
                    pptx.start(m.text);
                  }}
                >
                  <Presentation aria-hidden="true" focusable="false" />
                  PowerPoint で保存：{m.label}
                </button>
              ))
            : null}
          {pdf ? (
            <button
              id="btn-pdf-menu"
              type="button"
              className="ghost small viewpdf"
              title={pdf.title}
              aria-busy={pdf.building || undefined}
              disabled={pdf.running}
              onClick={() => {
                setOpen(false);
                pdf.start();
              }}
            >
              <FileDown aria-hidden="true" focusable="false" />
              PDF で保存
            </button>
          ) : null}
          {canMax ? (
            <button
              id="btn-max-menu"
              type="button"
              className="ghost small viewmax"
              title="左の一覧・右のコメント欄・上のバーを畳んで、本文を窓いっぱいに広げます"
              onClick={() => {
                setOpen(false);
                useUi.getState().enterMax();
              }}
            >
              <Maximize2 aria-hidden="true" focusable="false" />
              最大表示
            </button>
          ) : null}
        </div>
      ) : null}
    </span>
  );
}
