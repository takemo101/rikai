// 書き込みの道具の帯（F79）：選択・ペン・矢印・四角・丸・付箋ピン・消しゴム／色 4／太さ 3／元に戻す・やり直す・全部消す／いまの道具の一言。書き込みの view（フォーカス）の、窓の上。
// ボタンは、アプリ共通の `iconbtn`（押している道具・色・太さは `aria-pressed`）。名前は `aria-label`・`title`（アイコンだけ）。狭い窓では、横にスクロールする（折り返さない：押せる場所 24px 以上を保つ）。
// 描けないとき（過去の画像を選んでいる・終了したトピック・最新版でない）は、道具を無効にして、理由を出す。
// 「元に戻す／やり直す」は、コメントにする前の組だけ（`store/boardDraw.ts`）。「全部消す」は、このフレーム・この画像の、**未送信**の印すべて（入力欄の組・未送信のコメントの印）。
import {
  ArrowUpRight,
  Circle,
  Eraser,
  type LucideIcon,
  MousePointer2,
  Pen,
  Redo2,
  Square,
  StickyNote,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { MARK_COLOR_VALUE, MARK_COLORS, MARK_WIDTHS } from '../../../shared/boardMarks';
import { useMutations } from '../../api/mutations';
import { canRedo, canUndo, type FrameCtx, frameKeyOf, redoDraft, undoDraft, useBoardDraw } from '../../store/boardDraw';
import { toast, useUi } from '../../store/ui';
import type { MarkEntry } from '../boardThreads';
import { DRAW_TEXT } from './drawText';
import { erasable, eraseMarks } from './eraser';
import { DRAW_TOOLS, type DrawTool, groupOf } from './tools';

const TOOL_ICON: Record<DrawTool, LucideIcon> = {
  select: MousePointer2,
  pen: Pen,
  arrow: ArrowUpRight,
  rect: Square,
  ellipse: Circle,
  pin: StickyNote,
  eraser: Eraser,
};

interface Props {
  slug: string;
  ctx: FrameCtx;
  entries: readonly MarkEntry[] | undefined;
  /** 描けない理由（なければ null）。あれば、道具を無効にして、理由を出す */
  blocked: string | null;
  /** 道具の右の「範囲を選ぶ」（描けないときは、なし） */
  region?: ReactNode;
}

export function BoardToolbar({ slug, ctx, entries, blocked, region }: Props) {
  const tool = useBoardDraw((s) => s.tool);
  const color = useBoardDraw((s) => s.color);
  const width = useBoardDraw((s) => s.width);
  const hist = useBoardDraw((s) => s.hist);
  const cid = useUi((s) => s.composer?.id ?? null);
  const group = useUi((s) => groupOf(s.composer?.anchor, ctx.frame.id, ctx.image, ctx.coma));
  const { marks, delete: remove } = useMutations();
  const key = frameKeyOf(ctx);
  const off = blocked !== null;
  // 動画の再生中は、どのコマの印か決まらない：元に戻す・やり直す・全部消すは、止めてから
  const playing = !!ctx.video && ctx.coma === undefined;

  const clearAll = (): void => {
    const hits = new Map<string, Set<number>>();
    for (const e of entries ?? [])
      if (e.image === ctx.image && e.coma === ctx.coma && erasable(ctx.threads.find((t) => t.id === e.tid)))
        hits.set(e.tid, new Set(e.marks.map((_, i) => i)));
    const draft = group?.length ?? 0;
    if (!draft && !hits.size) {
      toast(DRAW_TEXT.eraseNone);
      return;
    }
    void eraseMarks({
      ctx,
      draft: draft ? new Set(group?.map((_, i) => i)) : undefined,
      hits,
      threads: ctx.threads,
      slug,
      page: ctx.page,
      actions: { marks, delete: remove },
    });
  };

  return (
    <div className="bd-tools" role="toolbar" aria-label={DRAW_TEXT.toolbarLabel} data-bd-tools="">
      {/* biome-ignore lint/a11y/useSemanticElements: ボタンを連ねた切り替え（fieldset は、枠線・余白の、既定の見た目を持つ） */}
      <div className="bd-tgroup" role="group" aria-label={DRAW_TEXT.toolsLabel}>
        {DRAW_TOOLS.map((t) => {
          const Icon = TOOL_ICON[t];
          return (
            <button
              type="button"
              key={t}
              className="iconbtn"
              data-tool={t}
              aria-pressed={tool === t}
              aria-label={DRAW_TEXT.tools[t].label}
              title={`${DRAW_TEXT.tools[t].label}：${DRAW_TEXT.tools[t].hint}`}
              disabled={off}
              onClick={() => useBoardDraw.getState().setTool(t)}
            >
              <Icon aria-hidden="true" focusable="false" />
            </button>
          );
        })}
      </div>
      {region}
      <span className="bd-tsep" aria-hidden="true" />
      {/* biome-ignore lint/a11y/useSemanticElements: 色の切り替え（fieldset は、枠線・余白の、既定の見た目を持つ） */}
      <div className="bd-tgroup" role="group" aria-label={DRAW_TEXT.colorsLabel}>
        {MARK_COLORS.map((c) => (
          <button
            type="button"
            key={c}
            className="bd-swatch"
            data-color={c}
            aria-pressed={color === c}
            aria-label={DRAW_TEXT.colors[c]}
            title={DRAW_TEXT.colors[c]}
            disabled={off}
            style={{ background: MARK_COLOR_VALUE[c] }}
            onClick={() => useBoardDraw.getState().setColor(c)}
          />
        ))}
      </div>
      <span className="bd-tsep" aria-hidden="true" />
      {/* biome-ignore lint/a11y/useSemanticElements: 太さの切り替え（fieldset は、枠線・余白の、既定の見た目を持つ） */}
      <div className="bd-tgroup" role="group" aria-label={DRAW_TEXT.widthsLabel}>
        {MARK_WIDTHS.map((w) => (
          <button
            type="button"
            key={w}
            className="iconbtn bd-wbtn"
            data-width={w}
            aria-pressed={width === w}
            aria-label={DRAW_TEXT.widths[w]}
            title={DRAW_TEXT.widths[w]}
            disabled={off}
            onClick={() => useBoardDraw.getState().setWidth(w)}
          >
            <i style={{ height: `${w * 1.5 + 1}px` }} />
          </button>
        ))}
      </div>
      <span className="bd-tsep" aria-hidden="true" />
      <div className="bd-tgroup">
        <button
          type="button"
          className="iconbtn"
          data-act="undo"
          aria-label={DRAW_TEXT.undo}
          title={DRAW_TEXT.undoTitle}
          disabled={off || playing || !canUndo(hist, cid, key)}
          onClick={() => undoDraft(ctx)}
        >
          <Undo2 aria-hidden="true" focusable="false" />
        </button>
        <button
          type="button"
          className="iconbtn"
          data-act="redo"
          aria-label={DRAW_TEXT.redo}
          title={DRAW_TEXT.redo}
          disabled={off || playing || !canRedo(hist, cid, key)}
          onClick={() => redoDraft(ctx)}
        >
          <Redo2 aria-hidden="true" focusable="false" />
        </button>
        <button
          type="button"
          className="iconbtn"
          data-act="clear"
          aria-label={DRAW_TEXT.clear}
          title={DRAW_TEXT.clearTitle}
          disabled={off || playing}
          onClick={clearAll}
        >
          <Trash2 aria-hidden="true" focusable="false" />
        </button>
      </div>
      <span className="bd-thint" data-bd-hint="">
        {blocked ?? DRAW_TEXT.tools[tool].hint}
      </span>
    </div>
  );
}
