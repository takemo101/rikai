// 再生（F82・F86）：`<video>` 1 本、または同じ時刻で進める 2 本。**表示中のコマ番号（`store/videoSel.ts` の `frame`）が唯一の位置**。
// コマは 1 本目の fps で数える。長さは長いほうに合わせ、短いほうは最後のコマで止める。時計はいちばん長い 1 本で、ほかは時刻で追従する（0.08 秒超は飛ぶ・0.012 秒超は速度で合わせる）。2 本のときは、どちらも消音。
//   コマへ：`currentTime = (f+0.5)/fps`（コマの真ん中：境目でぶれない）。再生中の表示コマは `requestVideoFrameCallback` の `mediaTime`。停止は、表示していたコマへシークし直す。
//   区間（`range`）があれば、再生は区間のループ。末尾での再生は頭から（ループが切なら、最後のコマで止まる）。
// `<video>` の `src` は、部品（`VideoFrame`）が入れる。ここは、`clips` の `src` が変わるたびに作り直し、`store/videoSel.ts` の `deck` に登録する。
import { type RefObject, useEffect, useRef } from 'react';
import { toast } from '../../store/ui';
import { useVideoSel } from '../../store/videoSel';
import { PLAYER_TEXT } from './playerText';

export interface DeckClip {
  ref: RefObject<HTMLVideoElement | null>;
  src: string;
  fps: number;
  frames: number;
}

/** 区間（コマ番号。両端を含む） */
export interface DeckRange {
  from: number;
  to: number;
}

interface Options {
  /** 再生の位置を持つ単位（`videoScope`） */
  scope: string;
  /** 1 本か 2 本。空なら、何も登録しない */
  clips: readonly DeckClip[];
  range?: DeckRange | null;
  /** 1 本でも音を出さない（比較で、相手が静止画のとき） */
  silent?: boolean;
}

export function useDeck({ scope, clips, range = null, silent = false }: Options): void {
  const latest = useRef({ clips, range, silent });
  latest.current = { clips, range, silent };
  const key = clips.map((c) => `${c.src}@${c.fps}x${c.frames}`).join('|');
  useEffect(() => (key ? attach(scope, () => latest.current) : undefined), [scope, key]);
}

/**
 * 時刻 `t`（秒）に、その素材が映すコマの真ん中の時刻（短い素材は最後のコマ）。fps の違う素材に `t` をそのまま入れると、コマの境目に当たって、前のコマが出ることがある
 * （30fps の 12 コマ目＝24fps の 10 コマ目の頭）
 */
export const comaTime = (t: number, fps: number, frames: number): number =>
  (Math.min(frames - 1, Math.floor(t * fps + 1e-6)) + 0.5) / fps;

/** 再生を作って `videoSel` に登録する。返り値は、後始末 */
function attach(
  scope: string,
  read: () => { clips: readonly DeckClip[]; range: DeckRange | null; silent: boolean },
): () => void {
  const { clips, silent } = read();
  const videos = clips.map((c) => c.ref.current).filter((v): v is HTMLVideoElement => v !== null);
  if (videos.length !== clips.length) return () => {};
  const fps = (clips[0] as DeckClip).fps;
  const seconds = clips.map((c) => c.frames / c.fps);
  const lead = seconds.indexOf(Math.max(...seconds));
  const master = videos[lead] as HTMLVideoElement;
  const total = Math.max(...seconds.map((s) => Math.round(s * fps)));
  const clampFrame = (f: number): number => Math.min(total - 1, Math.max(0, Math.round(f)));
  const get = useVideoSel.getState;
  const set = useVideoSel.setState;
  let shown = 0;
  let playing = false;
  let raf = 0;
  let callback = 0;

  const show = (f: number): void => {
    if (get().frame !== f) set({ frame: f });
  };
  /** 全部の動画を、`f` コマの時刻へ（短い動画は、最後のコマまで） */
  const place = (f: number): void => {
    shown = f;
    const t = (f + 0.5) / fps;
    for (const [i, v] of videos.entries()) {
      const c = clips[i] as DeckClip;
      v.currentTime = comaTime(t, c.fps, c.frames);
    }
  };
  const stop = (): void => {
    playing = false;
    cancelAnimationFrame(raf);
    for (const v of videos) v.pause();
    if (get().playing) set({ playing: false });
  };
  const seek = (f: number): void => {
    stop();
    const to = clampFrame(f);
    place(to);
    show(to);
  };
  const run = (v: HTMLVideoElement): void => {
    v.play().catch((e: Error) => {
      if (e.name === 'AbortError') return;
      stop();
      toast(`${PLAYER_TEXT.playFailed}：${e.message}`, true);
    });
  };
  const sound = (): void => {
    const { speed, muted } = get();
    for (const v of videos) {
      v.playbackRate = speed;
      v.muted = silent || videos.length > 1 || muted;
    }
  };
  const start = (): void => {
    sound();
    const t = (shown + 0.5) / fps;
    for (const [i, v] of videos.entries()) if (t < (seconds[i] as number)) run(v);
  };
  const watch = (_: number, meta: VideoFrameCallbackMetadata): void => {
    if (playing) shown = clampFrame(meta.mediaTime * fps);
    callback = master.requestVideoFrameCallback(watch);
  };
  if (master.requestVideoFrameCallback) callback = master.requestVideoFrameCallback(watch);

  const tick = (): void => {
    if (!playing) return;
    const { range } = read();
    const { speed, loop } = get();
    const end = (seconds[lead] as number) - 0.005;
    if ((range && master.currentTime >= (range.to + 1) / fps - 0.012) || master.ended || master.currentTime >= end) {
      if (!range && !loop) {
        seek(total - 1);
        return;
      }
      place(clampFrame(range?.from ?? 0));
      start();
    } else {
      if (!master.requestVideoFrameCallback) shown = clampFrame(Math.floor(master.currentTime * fps));
      for (const [i, v] of videos.entries()) {
        if (v === master) continue;
        const c = clips[i] as DeckClip;
        if (master.currentTime >= (seconds[i] as number) - 0.005) {
          if (!v.paused) v.pause();
          if (v.currentTime < (c.frames - 1) / c.fps) v.currentTime = (c.frames - 0.5) / c.fps;
          continue;
        }
        // シーク中に入れ直すと、前のシークが打ち切られて、いつまでも絵が出ない
        if (v.seeking) continue;
        const d = v.currentTime - master.currentTime;
        if (Math.abs(d) > 0.08) v.currentTime = master.currentTime;
        v.playbackRate =
          Math.abs(d) > 0.012 && Math.abs(d) <= 0.08 ? speed * (1 - Math.max(-0.1, Math.min(0.1, d * 3))) : speed;
        if (v.paused && !v.ended) run(v);
      }
    }
    show(range ? Math.min(range.to, Math.max(range.from, shown)) : shown);
    raf = requestAnimationFrame(tick);
  };

  const play = (): void => {
    if (playing) return;
    const { range } = read();
    const at = get().frame;
    if (range && (at < range.from || at >= range.to)) place(clampFrame(range.from));
    else if (!range && at >= total - 1) place(0);
    else shown = at;
    playing = true;
    set({ playing: true });
    start();
    raf = requestAnimationFrame(tick);
  };
  const pause = (): void => {
    if (!playing) return;
    const { range } = read();
    seek(range ? Math.min(range.to, Math.max(range.from, shown)) : shown);
  };

  const deck = {
    scope,
    seek,
    play,
    pause,
    toggle: () => (playing ? pause() : play()),
    step: (delta: number) => {
      pause();
      seek(get().frame + delta);
    },
  };
  const frame = get().scope === scope ? clampFrame(get().frame) : 0;
  set({ deck, scope, frame, playing: false });
  sound();
  place(frame);
  const unsubscribe = useVideoSel.subscribe((s, prev) => {
    if (s.speed !== prev.speed || s.muted !== prev.muted) sound();
  });

  return () => {
    unsubscribe();
    stop();
    if (callback) master.cancelVideoFrameCallback(callback);
    if (get().deck === deck) set({ deck: null });
  };
}
