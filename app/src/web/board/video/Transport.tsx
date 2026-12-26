// 再生の操作帯（F82）：1 コマ戻し・再生／停止・1 コマ送り・時刻とコマ番号・速度・ループ・ミュート（比較は「音なし」の札）・全画面。操作は `store/videoSel.ts` の `deck`。
import { Maximize, Pause, Play, Repeat, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import type { ReactNode, RefObject } from 'react';
import { timecode } from '../../../shared/boardMedia';
import { SPEEDS, useVideoSel } from '../../store/videoSel';
import { frameNoText, PLAYER_TEXT } from './playerText';

function Btn({
  label,
  pressed,
  onClick,
  children,
  act,
}: {
  label: string;
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
  act: string;
}) {
  return (
    <button
      type="button"
      className="iconbtn"
      data-act={act}
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Time({ frames, fps }: { frames: number; fps: number }) {
  const frame = useVideoSel((s) => s.frame);
  const f = Math.min(frame, frames - 1);
  return (
    <span className="vd-tc" data-frame-no={f}>
      {timecode(f, fps)}
      <small>{frameNoText(f, frames)}</small>
    </span>
  );
}

export function Transport({
  frames,
  fps,
  screen,
  silent = false,
}: {
  frames: number;
  fps: number;
  /** 全画面にする入れ物（映像・タイムライン・操作帯） */
  screen: RefObject<HTMLElement | null>;
  /** 音を出さない（比較） */
  silent?: boolean;
}) {
  const playing = useVideoSel((s) => s.playing);
  const speed = useVideoSel((s) => s.speed);
  const loop = useVideoSel((s) => s.loop);
  const muted = useVideoSel((s) => s.muted);
  const deck = () => useVideoSel.getState().deck;
  const full = (): void => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void screen.current?.requestFullscreen();
  };
  return (
    <div className="vd-controls" role="toolbar" aria-label={PLAYER_TEXT.controls}>
      <Btn act="back" label={PLAYER_TEXT.back} onClick={() => deck()?.step(-1)}>
        <SkipBack aria-hidden="true" focusable="false" />
      </Btn>
      <Btn act="play" label={playing ? PLAYER_TEXT.pause : PLAYER_TEXT.play} onClick={() => deck()?.toggle()}>
        {playing ? <Pause aria-hidden="true" focusable="false" /> : <Play aria-hidden="true" focusable="false" />}
      </Btn>
      <Btn act="forward" label={PLAYER_TEXT.forward} onClick={() => deck()?.step(1)}>
        <SkipForward aria-hidden="true" focusable="false" />
      </Btn>
      <Time frames={frames} fps={fps} />
      <span className="vd-sp" />
      {/* biome-ignore lint/a11y/useSemanticElements: 操作帯の中の、ボタンの組 */}
      <span className="bd-vseg" role="group" aria-label={PLAYER_TEXT.speed}>
        {SPEEDS.map((v) => (
          <button type="button" key={v} aria-pressed={speed === v} onClick={() => useVideoSel.getState().setSpeed(v)}>
            {v}×
          </button>
        ))}
      </span>
      <Btn act="loop" label={PLAYER_TEXT.loop} pressed={loop} onClick={() => useVideoSel.getState().toggleLoop()}>
        <Repeat aria-hidden="true" focusable="false" />
      </Btn>
      {silent ? (
        <span className="bd-chip">{PLAYER_TEXT.noSound}</span>
      ) : (
        <Btn act="mute" label={PLAYER_TEXT.mute} pressed={muted} onClick={() => useVideoSel.getState().toggleMuted()}>
          {muted ? <VolumeX aria-hidden="true" focusable="false" /> : <Volume2 aria-hidden="true" focusable="false" />}
        </Btn>
      )}
      <Btn act="full" label={PLAYER_TEXT.full} onClick={full}>
        <Maximize aria-hidden="true" focusable="false" />
      </Btn>
    </div>
  );
}
