// 再生の操作帯（F82）：1 コマ戻し・再生／停止・1 コマ送り・時刻とコマ番号・速度・ループ・ミュート（比較は「音なし」の札）・拡大縮小（詳細）・全画面（⛶）。操作は `store/videoSel.ts` の `deck`。
import { Maximize, MessageSquare, Pause, Play, Repeat, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import type { ReactNode, RefObject } from 'react';
import { timecode } from '../../../shared/boardMedia';
import { useUi } from '../../store/ui';
import { SPEEDS, useVideoSel } from '../../store/videoSel';
import { ZoomGroup, type ZoomProps } from '../ZoomGroup';
import { TIME_TEXT } from './commentText';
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

function Time({ frames, fps, looping }: { frames: number; fps: number; looping: boolean }) {
  const frame = useVideoSel((s) => s.frame);
  const f = Math.min(frame, frames - 1);
  return (
    <span className="vd-tc" data-frame-no={f}>
      {timecode(f, fps)}
      <small>{frameNoText(f, frames)}</small>
      {looping ? <small>{TIME_TEXT.looping}</small> : null}
    </span>
  );
}

export function Transport({
  frames,
  fps,
  screen,
  silent = false,
  lead,
  extra,
  looping = false,
  onComment,
  zoom,
}: {
  /** 映像の拡大縮小（詳細だけ。画像ボードの操作帯と同じ組） */
  zoom?: ZoomProps | undefined;
  frames: number;
  fps: number;
  /** 全画面にする入れ物（映像・タイムライン・操作帯） */
  screen: RefObject<HTMLElement | null>;
  /** 音を出さない（比較） */
  silent?: boolean;
  /** 帯の先頭・時刻の右に足す部品（詳細：前後のシーン・版） */
  lead?: ReactNode;
  extra?: ReactNode;
  /** 区間をループしている */
  looping?: boolean;
  /** コメントの欄を開く（右の欄が畳まれる最大表示のときだけ、ボタンを出す） */
  onComment?: () => void;
}) {
  const max = useUi((s) => s.max);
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
      {lead}
      <Btn act="back" label={PLAYER_TEXT.back} onClick={() => deck()?.step(-1)}>
        <SkipBack aria-hidden="true" focusable="false" />
      </Btn>
      <Btn act="play" label={playing ? PLAYER_TEXT.pause : PLAYER_TEXT.play} onClick={() => deck()?.toggle()}>
        {playing ? <Pause aria-hidden="true" focusable="false" /> : <Play aria-hidden="true" focusable="false" />}
      </Btn>
      <Btn act="forward" label={PLAYER_TEXT.forward} onClick={() => deck()?.step(1)}>
        <SkipForward aria-hidden="true" focusable="false" />
      </Btn>
      <Time frames={frames} fps={fps} looping={looping} />
      {extra}
      <span className="vd-sp" />
      {/* 右の組は、まとめて折り返す（全画面のボタンだけが次の行に残らない） */}
      <span className="vd-right">
        {max && onComment ? (
          <button
            type="button"
            className="ghost small vd-comment"
            data-act="comment"
            title={TIME_TEXT.commentTitle}
            onClick={onComment}
          >
            <MessageSquare aria-hidden="true" focusable="false" />
            {TIME_TEXT.comment}
          </button>
        ) : null}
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
            {muted ? (
              <VolumeX aria-hidden="true" focusable="false" />
            ) : (
              <Volume2 aria-hidden="true" focusable="false" />
            )}
          </Btn>
        )}
        {zoom ? <ZoomGroup {...zoom} /> : null}
        <Btn act="full" label={PLAYER_TEXT.full} onClick={full}>
          <Maximize aria-hidden="true" focusable="false" />
        </Btn>
      </span>
    </div>
  );
}
