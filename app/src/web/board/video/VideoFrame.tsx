// 舞台の動画（F82）：`.bd-world` の中身（画像の `FrameImage` の代わり）。再生は `useDeck`（この `<video>` の `ref` を渡す）。
// `src` は `ref` 経由で入れ、離れるときに外して `load()`（接続を放す）。`<video>` は操作を受けない（ドラッグは窓の移動・← → は前後のシーン）。
// 読めなければ札。実際の大きさ・尺が、記録（`asset`）と違えば「記録と違います」。
import { type RefObject, useLayoutEffect, useState } from 'react';
import { noVideoText, PLAYER_TEXT } from './playerText';

interface Props {
  videoRef: RefObject<HTMLVideoElement | null>;
  src: string;
  /** 動画の名前（`assets/` の下：札に出す） */
  name: string;
  alt: string;
  /** 記録（`asset`）：素材がまだなければ、ない */
  expect: { w: number; h: number; fps: number; frames: number } | null;
}

export function VideoFrame(props: Props) {
  // 状態は、動画ごとに作り直す
  return <VideoFrameBox key={props.src} {...props} />;
}

function VideoFrameBox({ videoRef, src, name, alt, expect }: Props) {
  const [state, setState] = useState<'ok' | 'missing' | 'mismatch'>('ok');
  useLayoutEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.src = src;
    return () => {
      el.removeAttribute('src');
      el.load();
    };
  }, [videoRef, src]);
  return (
    <span className="bd-fimg">
      {/* biome-ignore lint/a11y/useMediaCaption: 利用者の素材（字幕はない） */}
      <video
        ref={videoRef}
        playsInline
        preload="auto"
        tabIndex={-1}
        aria-label={alt}
        hidden={state === 'missing'}
        onError={() => setState('missing')}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (!expect) return;
          if (
            v.videoWidth !== expect.w ||
            v.videoHeight !== expect.h ||
            Math.abs(v.duration - expect.frames / expect.fps) > 1.5 / expect.fps
          )
            setState('mismatch');
        }}
      />
      {state === 'missing' ? <span className="bd-imgmsg vd-msg">{noVideoText(name)}</span> : null}
      {state === 'mismatch' ? <span className="bd-imgwarn">{PLAYER_TEXT.mismatch}</span> : null}
    </span>
  );
}
