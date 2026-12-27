// ボード・動画の「範囲を選ぶ」：コマの上をドラッグして囲むと、その範囲を**元の解像度で切り抜いた画像**をコメントに添付し、場所が分かるように四角の印を付ける。
// 動画は、押した時点で一時停止し、そのコマから切り抜く。切り抜きと印は、同じ入力欄に付く（送ると、AI にはコマ全体の合成と切り抜きの両方が届く）。
import { SquareDashed } from 'lucide-react';
import { type PointerEvent, type RefObject, useEffect, useState } from 'react';
import { IMG_MAX_N, IMG_OUT_MAX_SIDE } from '../../shared/image';
import { type DragRect, dragRect, dragTooSmall } from '../interact/geometry';
import { canvas2d, canvasFile } from '../interact/regionImage';
import { useRegionDeps } from '../interact/useRegionDeps';
import { BOARD_TEXT } from '../lib/boardText';
import { checkImage, readBase64 } from '../lib/image';
import { RANGE_TOO_SMALL } from '../lib/messages';
import { getView } from '../lib/view';
import { addDraftMark, type FrameCtx, useBoardDraw } from '../store/boardDraw';
import { COMPOSER_IMG_KEY } from '../store/slices/composer';
import { toast, useUi } from '../store/ui';
import { useVideoSel } from '../store/videoSel';
import { toNorm } from './draw/tools';

/** 画像・動画の要素の、元の大きさ（まだ読めていなければ null） */
function naturalOf(el: HTMLImageElement | HTMLVideoElement): [number, number] | null {
  const [w, h] = el instanceof HTMLImageElement ? [el.naturalWidth, el.naturalHeight] : [el.videoWidth, el.videoHeight];
  return w && h ? [w, h] : null;
}

/** 正規化の 2 点の範囲を、元の解像度から切り抜く */
async function cropOf(
  el: HTMLImageElement | HTMLVideoElement,
  [x0, y0]: [number, number],
  [x1, y1]: [number, number],
): Promise<File | null> {
  const nat = naturalOf(el);
  if (!nat) return null;
  const [w, h] = nat;
  const sx = Math.round(x0 * w);
  const sy = Math.round(y0 * h);
  const sw = Math.max(1, Math.round((x1 - x0) * w));
  const sh = Math.max(1, Math.round((y1 - y0) * h));
  const k = Math.min(1, IMG_OUT_MAX_SIDE / Math.max(sw, sh));
  const { cv, ctx } = canvas2d(Math.round(sw * k), Math.round(sh * k));
  ctx.drawImage(el, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
  return canvasFile(cv);
}

interface Props {
  /** 画像・動画を置いた世界（`.bd-world`）：画面の箱が、そのまま画像の箱 */
  world: RefObject<HTMLDivElement | null>;
  ctx: FrameCtx;
  /** 動画の、この舞台の鍵（画像は null） */
  scope: string | null;
  /** 選び終えた・やめた */
  onDone: () => void;
}

/** 選んでいる間だけ出す、ドラッグの層 */
export function RegionShot({ world, ctx, scope, onDone }: Props) {
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [box, setBox] = useState<DragRect | null>(null);
  const deps = useRegionDeps();

  // 選んでいる間の Esc は、ここで止める（画面の Esc の段は、動かさない）
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onDone();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const finish = async (a: [number, number], b: [number, number]): Promise<void> => {
    const el = world.current?.querySelector<HTMLImageElement | HTMLVideoElement>('video, img');
    if (!el) return;
    // 画像にする作業は、印を置く前に始める（動画は、いま見えているコマ）
    const video = useVideoSel.getState();
    const coma = scope && video.scope === scope ? video.frame : undefined;
    const job = cropOf(el, a, b);
    const { color, width } = useBoardDraw.getState();
    const lim = addDraftMark({ ...ctx, coma }, { kind: 'rect', color, width, points: [a, b] });
    if (lim) {
      job.catch(() => {});
      if (lim !== 'blocked') toast('この入力欄には、これ以上の印を付けられません', true);
      return;
    }
    const composerId = useUi.getState().composer?.id;
    const slug = getView()?.slug;
    if (composerId === undefined || !slug) return;
    useUi.getState().beginUpload(COMPOSER_IMG_KEY);
    try {
      const file = await job;
      if (!file) throw new Error('crop');
      const imgs = useUi.getState().drafts.imgs[COMPOSER_IMG_KEY] ?? [];
      const bad = checkImage(file, imgs.length);
      if (bad) {
        toast(bad.message, true);
        return;
      }
      const r = await deps.attach(slug, await readBase64(file));
      const s = useUi.getState();
      // 終わるまでに、入力欄をやめた・送った・別のトピックへ移ったなら、付けない
      if (!r || getView()?.slug !== slug || s.composer?.id !== composerId) return;
      if ((s.drafts.imgs[COMPOSER_IMG_KEY] ?? []).length < IMG_MAX_N && s.addDraftImg(COMPOSER_IMG_KEY, r.name))
        s.addComposerCrop(composerId, r.name);
    } catch {
      toast('この範囲の画像を作れませんでした。四角の印は付いているので、そのままコメントできます', true);
    } finally {
      useUi.getState().endUpload(COMPOSER_IMG_KEY);
    }
  };

  const down = (e: PointerEvent<HTMLDivElement>): void => {
    e.stopPropagation(); // 画像の窓の移動・拡大にしない
    if (e.button !== 0) return;
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    setDrag({ x: e.clientX - r.left, y: e.clientY - r.top });
    setBox({ x: e.clientX - r.left, y: e.clientY - r.top, w: 0, h: 0 });
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e: PointerEvent<HTMLDivElement>): void => {
    e.stopPropagation();
    if (drag) setBox(dragRect(e.currentTarget.getBoundingClientRect(), drag, e.clientX, e.clientY));
  };
  const up = (e: PointerEvent<HTMLDivElement>): void => {
    e.stopPropagation();
    if (!drag) return;
    const r = e.currentTarget.getBoundingClientRect();
    const q = dragRect(r, drag, e.clientX, e.clientY);
    onDone();
    const pic = world.current?.getBoundingClientRect();
    if (!pic) return;
    const a = toNorm(r.left + q.x, r.top + q.y, pic);
    const b = toNorm(r.left + q.x + q.w, r.top + q.y + q.h, pic);
    // 画像の外は端に丸める：丸めたあとの大きさが、小さすぎないか
    if (dragTooSmall(q) || !a || !b || (b[0] - a[0]) * pic.width < 8 || (b[1] - a[1]) * pic.height < 8) {
      toast(RANGE_TOO_SMALL, true);
      return;
    }
    void finish(a, b);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: ドラッグで範囲を選ぶ層（キーボードでは、書き込みの道具か「コメント」を使う。Esc でやめる）
    <div
      className="bd-regsel"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={onDone}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div className="hint">{BOARD_TEXT.regionHint}</div>
      {box ? <div className="box" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} /> : null}
    </div>
  );
}

/** 「範囲を選ぶ」のボタン（書き込みの表示・動画は道具の帯、ストリップは下の操作帯） */
export function RegionButton({ selecting, onClick }: { selecting: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className="ghost small bd-regbtn"
      aria-pressed={selecting}
      aria-label={BOARD_TEXT.region}
      title={BOARD_TEXT.regionTitle}
      onClick={onClick}
    >
      <SquareDashed aria-hidden="true" focusable="false" />
      <span>{BOARD_TEXT.region}</span>
    </button>
  );
}
