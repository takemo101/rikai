// タイムライン（F82・F83）：押すとシーク（4px 以上のドラッグは区間）。区間の両端はつまんで直す（直している間、そのコマを舞台に出す。つまみの `,` `.` は 1 コマ）。
// 上の段は、表示中の素材のコメントの点と区間の帯（番号つき。色は未送信・送信済み・解決）。押すと、その時刻（区間は先頭・印があれば印のコマ）へ移り、右のカードを選ぶ。
// 1 コマ戻し・送りのキーは `,` `.`（`videoKeys.ts`）。← → は前後のシーンのまま。
import { type KeyboardEvent, type PointerEvent as ReactPointerEvent, useEffect, useRef } from 'react';
import { refMedia, timecode } from '../../../shared/boardMedia';
import type { BoardAt, Thread } from '../../../shared/types';
import { isImeKey } from '../../lib/keys';
import { useDoc } from '../../store/doc';
import { useUi } from '../../store/ui';
import { useVideoSel } from '../../store/videoSel';
import { threadTone } from '../boardThreads';
import { TIME_TEXT, timeText } from './commentText';
import { setTimelineCancel } from './composerOps';
import { PLAYER_TEXT } from './playerText';

/** この帯が出している素材：コメントの点・区間（F83）が使う */
export interface TimelineCtx {
  frameId: string;
  /** 表示中の素材の名前 */
  media: string;
  /** ページの名前（`view.page`） */
  pageName: string;
  threads: readonly Thread[];
  /** コメントを開く */
  onPickThread: (tid: string) => void;
}

/** 区間の指定（入力欄の対象）。渡さなければ、区間は指定できない（シークと点だけ） */
export interface TimelineRange {
  /** 表示中の素材の、入力欄の時刻・区間 */
  at: BoardAt | undefined;
  set: (from: number, to: number) => void;
  /** いまの入力欄を覚える：返り値で戻す */
  save: () => () => void;
}

/** 区間にする、押してからの横の移動（px） */
const RANGE_PX = 4;

interface Drag {
  pointer: number;
  x: number;
  /** 押したコマ */
  f: number;
  /** `seek`：押して移動。`range`：区間を選んでいる。`from`・`to`：端を直している */
  mode: 'seek' | 'range' | 'from' | 'to';
  restore: (() => void) | null;
  /** 始めたときに表示していたコマ */
  start: number;
}

const deckSeek = (f: number): void => useVideoSel.getState().deck?.seek(f);

export function Timeline({
  frames,
  fps,
  ctx,
  range,
  readOnly = false,
}: {
  frames: number;
  fps: number;
  ctx: TimelineCtx;
  range?: TimelineRange | undefined;
  /** 押す・ドラッグはシークだけ（区間を指定しない） */
  readOnly?: boolean;
}) {
  const frame = useVideoSel((s) => s.frame);
  const edit = readOnly ? undefined : range;
  const editRef = useRef(edit);
  editRef.current = edit;
  const drag = useRef<Drag | null>(null);
  const last = Math.max(1, frames - 1);
  const pct = (f: number): string => `${(Math.min(f, frames - 1) / last) * 100}%`;
  const at = edit?.at;
  const sel = at?.to === undefined ? null : { from: at.from, to: at.to };

  const frameAt = (e: ReactPointerEvent<HTMLElement>): number => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = r.width > 0 ? Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) : 0;
    return Math.round(x * (frames - 1));
  };
  /** 端を `f` コマへ（反対の端は越えない）。そのコマを舞台に出す */
  const moveEnd = (end: 'from' | 'to', f: number): void => {
    const now = editRef.current?.at;
    if (!now || now.to === undefined) return;
    const to = Math.min(frames - 1, Math.max(0, f));
    const next = end === 'from' ? Math.min(to, now.to - 1) : Math.max(to, now.from + 1);
    editRef.current?.set(end === 'from' ? next : now.from, end === 'to' ? next : now.to);
    deckSeek(next);
  };
  const finish = (): void => {
    drag.current = null;
    setTimelineCancel(null);
  };
  /** ドラッグを戻す（Esc・`pointercancel`） */
  const revert = (): void => {
    const d = drag.current;
    if (!d) return;
    finish();
    if (!d.restore) return;
    d.restore();
    deckSeek(d.start);
  };
  const revertRef = useRef(revert);
  revertRef.current = revert;
  useEffect(() => () => setTimelineCancel(null), []);

  const down = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    e.preventDefault();
    // 空の時刻の欄にフォーカスがあれば外す（閉じて、札は表示のコマに追従し、区間の指定は新しい欄になる）
    const active = document.activeElement;
    if (active instanceof HTMLTextAreaElement && !active.value) active.blur();
    e.currentTarget.setPointerCapture(e.pointerId);
    const end = (e.target as HTMLElement).dataset.end as 'from' | 'to' | undefined;
    const start = useVideoSel.getState().frame;
    const f = frameAt(e);
    drag.current = { pointer: e.pointerId, x: e.clientX, f, mode: end ?? 'seek', restore: null, start };
    if (end && sel) {
      (e.target as HTMLElement).focus();
      drag.current.restore = edit?.save() ?? null;
      setTimelineCancel(() => revertRef.current());
      deckSeek(sel[end]);
    } else deckSeek(f);
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (d?.pointer !== e.pointerId) return;
    const f = frameAt(e);
    if (d.mode === 'from' || d.mode === 'to') {
      moveEnd(d.mode, f);
      return;
    }
    if (d.mode === 'seek' && edit && Math.abs(e.clientX - d.x) >= RANGE_PX) {
      d.mode = 'range';
      d.restore = edit.save();
      setTimelineCancel(() => revertRef.current());
    }
    if (d.mode === 'range' && f !== d.f) edit?.set(Math.min(d.f, f), Math.max(d.f, f));
    deckSeek(f);
  };

  const handle = (end: 'from' | 'to', f: number) => {
    const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
      if ((e.key !== ',' && e.key !== '.') || e.ctrlKey || e.metaKey || e.altKey || isImeKey(e.nativeEvent)) return;
      e.preventDefault();
      moveEnd(end, f + (e.key === ',' ? -1 : 1));
    };
    return (
      <div
        role="slider"
        tabIndex={0}
        className={`vd-hd ${end}`}
        data-end={end}
        style={{ left: pct(f) }}
        aria-label={TIME_TEXT[end]}
        title={TIME_TEXT[end]}
        aria-valuemin={0}
        aria-valuemax={frames - 1}
        aria-valuenow={f}
        aria-valuetext={timecode(f, fps)}
        onKeyDown={onKey}
      />
    );
  };

  return (
    <div className="vd-seekrow">
      <div
        className="vd-tl"
        title={PLAYER_TEXT.timeline}
        data-timeline=""
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={revert}
      >
        <div className="vd-track" />
        <div className="vd-fill" style={{ width: pct(frame) }} />
        {sel ? (
          <div className="vd-sel" data-sel="" style={{ left: pct(sel.from), width: pct(sel.to - sel.from) }} />
        ) : null}
        <Markers ctx={ctx} fps={fps} pct={pct} />
        <div className="vd-head" data-head="" style={{ left: pct(frame) }} />
        {sel ? (
          <>
            {handle('from', sel.from)}
            {handle('to', sel.to)}
          </>
        ) : null}
      </div>
    </div>
  );
}

/** コメントの点と区間の帯（番号つき） */
function Markers({ ctx, fps, pct }: { ctx: TimelineCtx; fps: number; pct: (f: number) => string }) {
  const nums = useDoc((s) => s.model?.nums);
  const boardAt = useDoc((s) => s.model?.boardAt);
  const active = useUi((s) => s.active);
  return ctx.threads.map((t) => {
    const ref = t.anchor?.board;
    const at = ref?.at;
    if (!ref || !at || t.page !== ctx.pageName || refMedia(ref.frame) !== ctx.media) return null;
    if ((boardAt?.get(t.id)?.frame ?? ref.frame.id) !== ctx.frameId) return null;
    const no = nums?.get(t.id) ?? '？';
    const label = `${no} ${timeText(at, fps)} ${t.messages[0]?.text ?? ''}`;
    const to = at.mark ?? at.from;
    return (
      <button
        type="button"
        key={t.id}
        className={`${at.to === undefined ? 'vd-mk' : 'vd-band'} ${threadTone(t)}${active === t.id ? ' on' : ''}`}
        data-tid={t.id}
        style={at.to === undefined ? { left: pct(to) } : { left: pct(at.from), width: pct(at.to - at.from) }}
        aria-label={label}
        aria-current={active === t.id ? true : undefined}
        title={label}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => {
          ctx.onPickThread(t.id);
          deckSeek(to);
        }}
      >
        {no}
      </button>
    );
  });
}
