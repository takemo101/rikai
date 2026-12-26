// 全シーンの通し再生（F87）：シーンを順に流す。動画は見せている素材（`shownSlot`：採用テイク、なければ 1 つ目）、静止画は `sec` 秒。音楽はボードの `music`。進行は `playEngine.ts`。
// 下の帯はシーンの長さに比例し、押すと頭へ。いまのシーンは `boardSel.cur` にも書く（左の一覧の強調・戻ったときのフレーム）。一覧で選んだら、そのシーンの頭へ。
// Space などのキーは、この view では効かない（詳細と比較だけ）。
import { Maximize, Pause, Play, SkipBack, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Board } from '../../../shared/board';
import { shownSlot } from '../../../shared/boardMedia';
import { assetSrcOfRef } from '../../lib/assetUrl';
import type { View } from '../../lib/view';
import { useBoardSel } from '../../store/boardSel';
import { toast } from '../../store/ui';
import { useVideoSel } from '../../store/videoSel';
import { FrameImage } from '../FrameImage';
import { type PageStates, stateOf } from './frameStates';
import { createPlayEngine, type PlayParts, totalOf } from './playEngine';
import { durText, frameSeconds, noVideoText, PLAYER_TEXT, unreadableText } from './playerText';
import { musicText, noMusicText, nowText, PLAY_TEXT, segText } from './playText';

export interface PlayThroughProps {
  view: View;
  board: Board;
  /** ページの、人の状態：出す素材は `shownSlot(frame, stateOf(states, frame.id))` */
  states: PageStates;
}

export function PlayThrough({ view, board, states }: PlayThroughProps) {
  const { slug } = view;
  const scenes = useMemo(() => {
    let start = 0;
    return board.frames.map((frame) => {
      const state = stateOf(states, frame.id);
      const slot = shownSlot(frame, state);
      const { asset, kind, name } = slot;
      const fps = kind === 'video' ? asset?.fps : undefined;
      const clip = fps && asset?.frames ? { src: assetSrcOfRef(slug, name), fps, frames: asset.frames } : null;
      const sec = frameSeconds(frame, state);
      const scene = { frame, slot, start, sec, clip };
      start += sec;
      return scene;
    });
  }, [board, states, slug]);
  const total = totalOf(scenes);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  /** 読めなかった動画の URL・音楽 */
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const [noMusic, setNoMusic] = useState(false);
  const muted = useVideoSel((s) => s.muted);
  const music = board.music === undefined ? null : assetSrcOfRef(slug, board.music);

  const screen = useRef<HTMLDivElement>(null);
  const videoA = useRef<HTMLVideoElement>(null);
  const videoB = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const message = useRef<HTMLSpanElement>(null);
  const stills = useRef(new Map<string, HTMLElement>());
  const line = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const latest = useRef(scenes);
  latest.current = scenes;

  const [engine] = useState(() => {
    const parts = (): PlayParts | null => {
      const a = videoA.current;
      const b = videoB.current;
      if (!a || !b) return null;
      return {
        videos: [a, b],
        audio: audio.current,
        still: (i) => {
          const s = latest.current[i];
          if (!s) return null;
          if (s.slot.kind === 'video') return message.current;
          const el = stills.current.get(s.frame.id);
          // 画像がまだ読めていなければ、前の絵のまま（失敗の札には `img` がない）
          return el && (el.querySelector('img')?.complete ?? true) ? el : null;
        },
      };
    };
    return createPlayEngine(parts, {
      onTime: (t, i) => {
        if (time.current) time.current.textContent = `${durText(Math.floor(t))} / ${durText(totalOf(latest.current))}`;
        line.current?.querySelectorAll<HTMLElement>('i').forEach((bar, k) => {
          const s = latest.current[k];
          if (!s) return;
          const width = k === i ? `${Math.min(100, ((t - s.start) / s.sec) * 100)}%` : k < i ? '100%' : '0%';
          if (bar.style.width !== width) bar.style.width = width;
        });
      },
      onScene: (i) => {
        setIndex(i);
        const id = latest.current[i]?.frame.id;
        if (id) useBoardSel.getState().select(id);
      },
      onPlaying: setPlaying,
      onMusicFailed: () => toast(PLAY_TEXT.musicFailed, true),
    });
  });

  useLayoutEffect(() => {
    engine.setScenes(scenes);
    engine.sync();
  }, [engine, scenes]);
  // 描き直しのあと（静止画・札が出た）に、表示を合わせる
  useLayoutEffect(() => {
    engine.sync();
  });
  useLayoutEffect(() => {
    const el = audio.current;
    if (!el || !music) return;
    setNoMusic(false);
    el.src = music;
    return () => {
      el.removeAttribute('src');
      el.load();
    };
  }, [music]);
  useLayoutEffect(() => () => engine.dispose(), [engine]);
  // 左の一覧などで選んだシーンの頭へ
  useEffect(
    () =>
      useBoardSel.subscribe((s, prev) => {
        if (s.cur === prev.cur) return;
        const to = latest.current.findIndex((x) => x.frame.id === s.cur);
        const target = latest.current[to];
        if (target && to !== engine.sceneIndex()) engine.seek(target.start);
      }),
    [engine],
  );

  const i = Math.min(index, scenes.length - 1);
  const scene = scenes[i] as (typeof scenes)[number];
  // 静止画は、前（出し続けるかもしれない）・今・次の分だけ置く
  const nextStill = scenes.findIndex((s, k) => k > i && s.slot.kind === 'image');
  const images = scenes.filter((s, k) => s.slot.kind === 'image' && (k === i - 1 || k === i || k === nextStill));
  const missing =
    scene.slot.kind !== 'video'
      ? ''
      : !scene.clip
        ? noVideoText(scene.slot.name)
        : failed.has(scene.clip.src)
          ? unreadableText(scene.slot.name)
          : '';
  const video = (ref: typeof videoA) => (
    <video
      ref={ref}
      muted
      playsInline
      preload="auto"
      tabIndex={-1}
      aria-label={scene.frame.title}
      onLoadedData={engine.sync}
      onSeeked={engine.sync}
      onError={(e) => {
        const src = e.currentTarget.getAttribute('src');
        if (src) setFailed((f) => new Set(f).add(src));
      }}
    />
  );
  const full = (): void => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void screen.current?.requestFullscreen();
  };

  return (
    <div ref={screen} className="vd-screen vd-play">
      <div className="vd-play-vp" data-scene={scene.frame.id}>
        {video(videoA)}
        {video(videoB)}
        {images.map((s) => (
          <span
            key={`${s.frame.id}|${s.slot.name}`}
            className="vd-play-still"
            data-still={s.frame.id}
            ref={(el) => {
              if (!el) return;
              stills.current.set(s.frame.id, el);
              return () => {
                stills.current.delete(s.frame.id);
              };
            }}
          >
            <FrameImage src={assetSrcOfRef(slug, s.slot.name)} name={s.slot.name} alt={s.frame.title} size={null} />
          </span>
        ))}
        <span ref={message} className="vd-play-still vd-play-msg">
          <span className="bd-imgmsg">{missing}</span>
        </span>
        {/* 読めない動画は、絵が出ないので、札を重ねる */}
        {scene.clip && missing ? <span className="bd-imgmsg vd-play-error">{missing}</span> : null}
        <span className="vd-now">{nowText(i + 1, scenes.length, scene.frame.title)}</span>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: シーンのボタンの組 */}
      <div ref={line} className="vd-line" role="group" aria-label={PLAY_TEXT.line}>
        {scenes.map((s, k) => (
          <button
            type="button"
            key={s.frame.id}
            className="vd-seg"
            data-seg={s.frame.id}
            style={{ flexGrow: s.sec }}
            aria-current={k === i ? 'true' : undefined}
            title={segText(k + 1, s.frame.title)}
            onClick={() => engine.seek(s.start)}
          >
            <i />
            <span>{segText(k + 1, s.frame.title)}</span>
            <span>{durText(s.start)}</span>
          </button>
        ))}
      </div>
      <div className="vd-controls" role="toolbar" aria-label={PLAYER_TEXT.controls}>
        <button
          type="button"
          className="iconbtn"
          data-act="head"
          title={PLAY_TEXT.head}
          aria-label={PLAY_TEXT.head}
          onClick={() => engine.seek(0)}
        >
          <SkipBack aria-hidden="true" focusable="false" />
        </button>
        <button
          type="button"
          className="iconbtn"
          data-act="play"
          title={playing ? PLAY_TEXT.pause : PLAY_TEXT.play}
          aria-label={playing ? PLAY_TEXT.pause : PLAY_TEXT.play}
          onClick={engine.toggle}
        >
          {playing ? <Pause aria-hidden="true" focusable="false" /> : <Play aria-hidden="true" focusable="false" />}
        </button>
        <span ref={time} className="vd-tc">
          {`0:00 / ${durText(total)}`}
        </span>
        {board.music === undefined ? null : (
          <span className="vd-music">{noMusic ? noMusicText(board.music) : musicText(board.music)}</span>
        )}
        <span className="vd-sp" />
        {music ? (
          <button
            type="button"
            className="iconbtn"
            data-act="mute"
            title={PLAYER_TEXT.mute}
            aria-label={PLAYER_TEXT.mute}
            aria-pressed={muted}
            onClick={() => useVideoSel.getState().toggleMuted()}
          >
            {muted ? (
              <VolumeX aria-hidden="true" focusable="false" />
            ) : (
              <Volume2 aria-hidden="true" focusable="false" />
            )}
          </button>
        ) : null}
        <button
          type="button"
          className="iconbtn"
          data-act="full"
          title={PLAYER_TEXT.full}
          aria-label={PLAYER_TEXT.full}
          onClick={full}
        >
          <Maximize aria-hidden="true" focusable="false" />
        </button>
      </div>
      {music ? <audio ref={audio} preload="auto" muted={muted} onError={() => setNoMusic(true)} /> : null}
    </div>
  );
}
