// フレームの縮小図（F82）：動画は、中央のコマを `frameGrab` で取り出す（AI にポスター画像を作らせない）。見えたものだけ。静止画は `FrameImage`。
// 見た目は `FrameImage` と同じ箱（`.bd-fimg`）。素材がまだない・読めないときは、札を出す。
import { useEffect, useRef, useState } from 'react';
import type { BoardSlot } from '../../../shared/boardMedia';
import { assetSrcOfRef } from '../../lib/assetUrl';
import { FrameImage } from '../FrameImage';
import { type FrameShot, frameGrab } from './frameGrab';
import { noVideoText, unreadableText } from './playerText';

/** サムネイルの長い辺（px） */
const THUMB_SIDE = 480;

interface Props {
  slug: string;
  slot: BoardSlot;
  alt: string;
}

/** そのフレームが、いま見せる素材の縮小図（静止画 → `FrameImage`・動画 → 中央のコマ） */
export function MediaThumb({ slug, slot, alt, sized = false }: Props & { sized?: boolean }) {
  if (slot.kind === 'video') return <VideoThumb key={`${slug}/${slot.name}`} slug={slug} slot={slot} alt={alt} />;
  const size = sized ? (slot.asset ?? null) : null;
  return <FrameImage src={assetSrcOfRef(slug, slot.name)} name={slot.name} alt={alt} size={size} lazy quiet />;
}

function VideoThumb({ slug, slot, alt }: Props) {
  const box = useRef<HTMLSpanElement>(null);
  const [shot, setShot] = useState<FrameShot | null>(null);
  const [failed, setFailed] = useState(false);
  const { name } = slot;
  const fps = slot.asset?.fps;
  const frames = slot.asset?.frames;

  useEffect(() => {
    const el = box.current;
    if (!el || !fps || !frames) return;
    let alive = true;
    const load = (): void => {
      frameGrab(slug, name, Math.floor(frames / 2), fps, THUMB_SIDE).then(
        (s) => alive && setShot(s),
        () => alive && setFailed(true),
      );
    };
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      load();
    });
    io.observe(el);
    return () => {
      alive = false;
      io.disconnect();
    };
  }, [slug, name, fps, frames]);

  const message = !fps || !frames ? noVideoText(name) : failed ? unreadableText(name) : null;
  if (message)
    return (
      <span className="bd-fimg bd-fimg-missing" role="img" aria-label={`${alt}：${message}`}>
        <span className="bd-imgmsg">{message}</span>
      </span>
    );
  return (
    <span ref={box} className="bd-fimg" data-vthumb={shot ? 'ready' : 'wait'}>
      {shot ? <img src={shot.url} alt={alt} draggable={false} /> : null}
    </span>
  );
}
