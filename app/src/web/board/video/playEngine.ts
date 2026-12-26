// 通し再生（F87）の進行：**時計は音楽**（音楽がない・終わった後は `performance.now`）。画面の部品は、ここが直接動かす（毎コマ、React を描き直さない）。
// `<video>` は 2 個：「今」と「次（先読み）」を入れ替える。どちらも消音。次の素材が描けるようになるまで、前の絵を出し続ける（切り替わりを空けない）。
// 静止画・札の表示の切り替えも、ここ（`data-shown`）：React の描き直しを待つと、1 コマ空く。

export interface PlayScene {
  /** 始まりの時刻（秒）・長さ（秒） */
  start: number;
  sec: number;
  /** 動画を流すシーンだけ（静止画・素材がまだないシーンは null） */
  clip: { src: string; fps: number; frames: number } | null;
}

export interface PlayParts {
  videos: readonly [HTMLVideoElement, HTMLVideoElement];
  audio: HTMLAudioElement | null;
  /** 動画でないシーンの、出すもの（静止画の箱・札）。まだ描けなければ null */
  still: (i: number) => HTMLElement | null;
}

export interface PlayHandlers {
  /** 毎コマ：時刻とシーン（時刻の表示・進み具合） */
  onTime: (t: number, i: number) => void;
  onScene: (i: number) => void;
  onPlaying: (playing: boolean) => void;
  onMusicFailed: () => void;
}

export const sceneAt = (scenes: readonly PlayScene[], t: number): number => {
  const i = scenes.findIndex((s) => t < s.start + s.sec - 1e-4);
  return i < 0 ? scenes.length - 1 : i;
};
export const totalOf = (scenes: readonly PlayScene[]): number => {
  const last = scenes.at(-1);
  return last ? last.start + last.sec : 0;
};

function load(video: HTMLVideoElement, src: string): void {
  if (video.getAttribute('src') === src) return;
  delete video.dataset.scene;
  video.src = src;
}
function unload(el: HTMLMediaElement): void {
  el.pause();
  el.removeAttribute('src');
  el.load();
}

export function createPlayEngine(parts: () => PlayParts | null, handlers: PlayHandlers) {
  let scenes: readonly PlayScene[] = [];
  let t = 0;
  let scene = -1;
  let playing = false;
  /** 時計が動いている（音楽の `play()` を待つ間は、false） */
  let running = false;
  /** 時計が音楽でないとき、`base` 秒が `since`（`performance.now`） */
  let byAudio = false;
  let base = 0;
  let since = 0;
  let raf = 0;
  let generation = 0;
  let front: HTMLElement | null = null;

  const show = (el: HTMLElement): void => {
    if (front !== el) delete front?.dataset.shown;
    el.dataset.shown = '';
    front = el;
  };

  const follow = (video: HTMLVideoElement, fps: number, frames: number, local: number): void => {
    const end = (frames - 0.5) / fps;
    if (!running || local >= end) {
      if (!video.paused) video.pause();
      const at = (Math.min(frames - 1, Math.floor(local * fps + 1e-6)) + 0.5) / fps;
      if (Math.abs(video.currentTime - at) > 0.5 / fps) video.currentTime = at;
      return;
    }
    // 比較と同じ：大きなずれは飛び、小さなずれは速さで合わせる
    const d = video.currentTime - local;
    if (Math.abs(d) > 0.08 && !video.seeking) video.currentTime = local;
    const rate = Math.abs(d) > 0.012 && Math.abs(d) <= 0.08 ? 1 - Math.max(-0.1, Math.min(0.1, d * 3)) : 1;
    if (video.playbackRate !== rate) video.playbackRate = rate;
    if (video.paused)
      video.play().catch(() => {
        // 読めない素材は、要素の `error` が知らせる。止めた直後の中断は、何もしない
      });
  };

  /** いまの `t` に、画面を合わせる */
  const sync = (): void => {
    const p = parts();
    if (!p || scenes.length === 0) return;
    const i = sceneAt(scenes, t);
    const { start, clip } = scenes[i] as PlayScene;
    let current: HTMLVideoElement | undefined;
    if (clip) {
      const [a, b] = p.videos;
      const holds = (v: HTMLVideoElement): boolean => v.getAttribute('src') === clip.src;
      current =
        p.videos.find((v) => holds(v) && v.dataset.scene === String(i)) ??
        p.videos.find(holds) ??
        (a === front ? b : a);
      load(current, clip.src);
      current.dataset.scene = String(i);
      for (const v of p.videos) if (v !== current && !v.paused) v.pause();
      follow(current, clip.fps, clip.frames, t - start);
      if (current.readyState >= 2 && !current.seeking) show(current);
    } else {
      for (const v of p.videos) if (!v.paused) v.pause();
      const el = p.still(i);
      if (el) show(el);
    }
    // 次の動画を、空いている要素で先読みする
    const j = scenes.findIndex((s, k) => k > i && s.clip);
    const next = scenes[j]?.clip;
    const ready = p.videos.some((v) => v.dataset.scene === String(j) && v.getAttribute('src') === next?.src);
    const spare = p.videos.find((v) => v !== current && v !== front);
    if (next && !ready && spare) {
      load(spare, next.src);
      spare.dataset.scene = String(j);
      spare.currentTime = 0.5 / next.fps;
    }
    if (scene !== i) {
      scene = i;
      handlers.onScene(i);
    }
    handlers.onTime(t, i);
  };

  const clockFromNow = (): void => {
    byAudio = false;
    base = t;
    since = performance.now();
  };

  const stop = (): void => {
    generation++;
    cancelAnimationFrame(raf);
    playing = false;
    running = false;
    const p = parts();
    p?.audio?.pause();
    for (const v of p?.videos ?? []) v.pause();
    handlers.onPlaying(false);
  };

  const tick = (): void => {
    const audio = parts()?.audio;
    if (byAudio) {
      if (!audio || audio.error || audio.ended) clockFromNow();
      else t = audio.currentTime;
    }
    if (!byAudio) t = base + (performance.now() - since) / 1000;
    const total = totalOf(scenes);
    if (t >= total) {
      t = total;
      stop();
      sync();
      return;
    }
    sync();
    raf = requestAnimationFrame(tick);
  };

  const run = (): void => {
    running = true;
    tick();
  };

  const play = (): void => {
    if (playing) return;
    if (t >= totalOf(scenes) - 0.05) t = 0;
    playing = true;
    handlers.onPlaying(true);
    const audio = parts()?.audio;
    clockFromNow();
    // 曲の終わりより後は、音楽なしで進む（`duration` が分かる前は NaN：鳴らしてみる）
    if (!audio || t >= audio.duration - 0.05) {
      run();
      return;
    }
    const mine = ++generation;
    audio.currentTime = t;
    audio.play().then(
      () => {
        if (mine !== generation) return;
        byAudio = true;
        run();
      },
      () => {
        if (mine !== generation) return;
        handlers.onMusicFailed();
        clockFromNow();
        run();
      },
    );
  };

  return {
    play,
    stop,
    sync,
    toggle: (): void => (playing ? stop() : play()),
    seek: (to: number): void => {
      const was = playing;
      if (was) stop();
      t = Math.min(totalOf(scenes), Math.max(0, to));
      sync();
      if (was) play();
    },
    /** 版の差し替え・状態の変化：時刻は保つ */
    setScenes: (next: readonly PlayScene[]): void => {
      scenes = next;
      t = Math.min(t, totalOf(scenes));
      scene = -1;
    },
    sceneIndex: (): number => sceneAt(scenes, t),
    /** 接続を放す */
    dispose: (): void => {
      stop();
      const p = parts();
      for (const v of p?.videos ?? []) unload(v);
      if (p?.audio) unload(p.audio);
      front = null;
    },
  };
}

export type PlayEngine = ReturnType<typeof createPlayEngine>;
