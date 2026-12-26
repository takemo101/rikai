// 「表示」ボタン（上のバー `#btn-view`。外観のボタンの隣）と、小さなポップオーバー（F66）：本文の幅・書体・文字サイズを選ぶ。選んだ値は、すぐ本文に効き、`rikai-ui` に保存する（`ui.view`）。
// 3 つの項目は、ラジオのグループ（`<fieldset>`＋`<input type="radio">`：矢印キーで選べる。選んでいるものは、色だけでなく、太い枠・✓ で言う）。「既定に戻す」で、3 つとも既定へ。
// スライドのあるページでは、「PowerPoint の書体」（`ページのまま`｜`Google スライド向け`：F75。`ui.pptxFont`）の項目を足す：本文の見え方ではないので、「既定に戻す」の下に置く（戻す対象ではない）。「PowerPoint で保存」のボタンと同じ条件〔`pptx` が渡されたとき〕で、窓の幅によらず出す。
// 開く：ボタンを押す（焦点は、選んでいる幅のラジオへ）。閉じる：Esc（焦点は、ボタンへ戻る）・外を押す・Tab で外へ出る・もう一度ボタンを押す。
// 位置は、窓に固定（上のバーのすぐ下・右寄せ）：ボタンが、狭い窓で、左寄りでも、はみ出さない。非モーダル（本文は、開いたままでも、触れる：幅を変えながら、本文を見られる）。
import { Bot, FileDown, Maximize2, Presentation, RotateCcw, SlidersHorizontal, SunMoon } from 'lucide-react';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { isImeKey } from '../lib/keys';
import { useOutsideClose } from '../lib/outside';
import { PPTX_FONT_CHOICES, PPTX_FONT_LABEL } from '../lib/pptxFont';
import { nextTheme, THEME_LABEL } from '../lib/theme';
import { VIEW_CHOICES, VIEW_LABEL, type ViewPrefs } from '../lib/viewPrefs';
import { useUi } from '../store/ui';
import { busyOf, type ExportButton } from './exportButton';

const KEYS = ['width', 'font', 'size'] as const satisfies readonly (keyof ViewPrefs)[];

/**
 * `canMax`：「最大表示」を出せるか（トピックを開いている・比べていない）。狭い窓（≤ 560px）では、上のバーに置かず、ここへ入れる（上のバーは、1 行・はみ出さない）。
 * `pptx`：「PowerPoint で保存」（スライドのあるページを見ているときだけ：`exportButton.ts` の `usePptxButton`）。「最大表示」と同じ流儀で、狭い窓だけ、ここに出る
 * `pdf`：「PDF で保存」（スライドのあるページを見ているときだけ：`exportButton.ts` の `usePdfButton`）。同じ流儀
 * `agent`：画面のエージェントが使える。狭い窓では、待機中の札を上のバーに置かず、ここから欄を開く
 */
export function ViewMenu({
  canMax = false,
  pptx = null,
  pdf = null,
  agent = false,
}: {
  agent?: boolean;
  canMax?: boolean;
  pptx?: ExportButton | null;
  pdf?: ExportButton | null;
}) {
  const view = useUi((s) => s.ui.view);
  const pptxFont = useUi((s) => s.ui.pptxFont);
  const theme = useUi((s) => s.ui.theme);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const id = useId();
  const exportItems = [
    { btn: pptx, buttonId: 'btn-pptx-menu', className: 'viewpptx', Icon: Presentation, label: 'PowerPoint で保存' },
    { btn: pdf, buttonId: 'btn-pdf-menu', className: 'viewpdf', Icon: FileDown, label: 'PDF で保存' },
  ];

  // 開いたら、選んでいる幅のラジオへ（Tab・矢印で、ほかの項目へ）。閉じるときは、呼ぶ側が焦点を戻す
  useEffect(() => {
    if (open) pop.current?.querySelector<HTMLInputElement>('input:checked')?.focus();
  }, [open]);

  useOutsideClose(
    open,
    () => setOpen(false),
    (t) => !!wrap.current?.contains(t),
  );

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
          {pptx ? (
            <fieldset className="viewgrp" data-key="pptxFont">
              <legend>{PPTX_FONT_LABEL}</legend>
              <div className="viewopts">
                {PPTX_FONT_CHOICES.map(([value, text, hint]) => (
                  <label key={value} className="viewopt" title={hint}>
                    <input
                      type="radio"
                      name={`${id}-pptxFont`}
                      value={value}
                      checked={pptxFont === value}
                      onChange={() => useUi.getState().setPptxFont(value)}
                    />
                    <span>{text}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          {exportItems.map(({ btn, buttonId, className, Icon, label }) =>
            btn ? (
              <button
                key={buttonId}
                id={buttonId}
                type="button"
                className={`ghost small ${className}`}
                title={btn.title}
                aria-busy={busyOf(btn)}
                disabled={btn.running}
                onClick={() => {
                  setOpen(false);
                  btn.start();
                }}
              >
                <Icon aria-hidden="true" focusable="false" />
                {label}
              </button>
            ) : null,
          )}
          {agent ? (
            <button
              id="btn-agent-menu"
              type="button"
              className="ghost small viewagent"
              onClick={() => {
                setOpen(false);
                useUi.getState().setAgentPanel(true);
              }}
            >
              <Bot aria-hidden="true" focusable="false" />
              画面の AI
            </button>
          ) : null}
          {agent ? (
            // 狭い窓で AI が動いている間は、上のバーの外観のボタンの場所を、札が使う（`agent.css`）。その間の切り替えは、ここから
            <button
              type="button"
              className="ghost small viewtheme"
              onClick={() => useUi.getState().setTheme(nextTheme(theme))}
            >
              <SunMoon aria-hidden="true" focusable="false" />
              外観：{THEME_LABEL[theme]}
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
