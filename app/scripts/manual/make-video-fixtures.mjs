// 動画ボードの試験の素材（`test/support/video-fixtures.ts`）を作り直す（手動。ffmpeg と libx264・libx265 が要る）：
//   node scripts/manual/make-video-fixtures.mjs
// どれも 128×72・48 コマ。**上端の 16px に、コマ番号を 8 ビット**（16px 角の白＝1・黒＝0。左が上位）。下の色は、素材ごとに違う。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const FRAMES = 48;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rikai-video-fixtures-'));
const out = path.resolve(import.meta.dirname, '..', '..', 'test', 'support', 'video-fixtures.ts');
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);

/** コマ番号を焼き込んだ映像の入力（`cb`・`cr`：下の色） */
const source = (rate, cb, cr) => [
  '-f',
  'lavfi',
  '-i',
  `color=c=black:s=128x72:r=${rate},format=yuv420p,geq=lum='if(lt(Y,16),if(mod(floor(N/pow(2,7-floor(X/16))),2),235,16),110)':cb='if(lt(Y,8),128,${cb})':cr='if(lt(Y,8),128,${cr})'`,
];
const x264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryslow', '-crf', '32', '-g', '12'];
const bframes = [...x264, '-bf', '2', '-x264-params', 'b-adapt=0'];
const meta = ['-frames:v', String(FRAMES), '-map_metadata', '-1', '-fflags', '+bitexact'];
const fast = ['-movflags', '+faststart'];

const list = [];
/** `expect`：受ける素材は `{ w, h, fps, frames }`、断る素材は null */
function make(name, ext, expect, note, args) {
  const file = path.join(dir, `${name}.${ext}`);
  ffmpeg(...args, ...meta, file);
  list.push({ name, ext, expect, note, b64: fs.readFileSync(file).toString('base64') });
  return file;
}
const ok = (fps, w = 128, h = 72) => ({ w, h, fps, frames: FRAMES });

const a = make('cfr24A', 'mp4', ok(24), '24fps・B フレーム＋edit list・moov が先頭・青', [
  ...source(24, 200, 110),
  ...bframes,
  ...fast,
]);
make('cfr24B', 'mp4', ok(24), '同じ形の、色違い（赤）', [...source(24, 100, 200), ...bframes, ...fast]);
make(
  'ntsc600',
  'mp4',
  ok(29.968119),
  '29.97fps・timescale 600（長さが丸めで揺れる。fps は、端のコマの時刻から求めた値）',
  [...source('30000/1001', 90, 90), ...bframes, '-video_track_timescale', '600', ...fast],
);
make('moovEnd', 'mp4', ok(24), 'moov が末尾', [...source(24, 160, 90), ...bframes]);
make('rotated', 'mp4', ok(24, 72, 128), '回転（tkhd の行列が 90 度：見た目は 72×128）', [
  '-display_rotation',
  '90',
  '-i',
  a,
  '-c',
  'copy',
  ...fast,
]);
make('audio', 'mp4', ok(24), 'AAC の音声つき', [
  ...source(24, 110, 140),
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=440:sample_rate=22050:duration=2',
  ...bframes,
  '-c:a',
  'aac',
  '-b:a',
  '24k',
  ...fast,
]);
make('movFile', 'mov', ok(24), 'MOV', [...source(24, 140, 110), ...bframes, ...fast]);
make('noEditList', 'mp4', null, 'B フレームで、edit list がない（先頭がずれる）', [
  ...source(24, 200, 110),
  ...bframes,
  '-use_editlist',
  '0',
  ...fast,
]);
make('vfr', 'mp4', null, 'コマの間隔が一定でない（VFR）', [
  ...source(24, 200, 110),
  '-vf',
  "setpts='if(lt(N,24),N,24+(N-24)*3)/24/TB'",
  '-fps_mode',
  'vfr',
  ...x264,
  '-bf',
  '0',
  ...fast,
]);
make('fragmented', 'mp4', null, 'fragmented MP4', [
  ...source(24, 200, 110),
  ...x264,
  '-movflags',
  '+frag_keyframe+empty_moov',
]);
make('hevc', 'mp4', null, 'コーデックが HEVC', [
  ...source(24, 200, 110),
  '-c:v',
  'libx265',
  '-x265-params',
  'log-level=error',
  '-tag:v',
  'hvc1',
  '-crf',
  '32',
  ...fast,
]);

const entry = (f) => `  /** ${f.note} */
  ${f.name}: {
    file: '${f.name}.${f.ext}',
    expect: ${f.expect ? `{ w: ${f.expect.w}, h: ${f.expect.h}, fps: ${f.expect.fps}, frames: ${f.expect.frames} }` : 'null'},
    data: Buffer.from(
      '${f.b64}',
      'base64',
    ),
  },`;
fs.writeFileSync(
  out,
  `// 動画ボードの試験の素材（単体・e2e・eval で共有。ffmpeg に依存しない）。**生成物**：作り直しは \`node scripts/manual/make-video-fixtures.mjs\`。
// どれも 128×72・48 コマ。上端の 16px に、コマ番号を 8 ビット（16px 角の白＝1・黒＝0。左が上位：\`i\` 番目のビットの中心は x = 16i+8・y = 8）。
// \`expect\`：受ける素材は \`{ w, h, fps, frames }\`（\`w\`・\`h\` は回転後・\`fps\` は小数 6 桁）。断る素材は null。

export interface VideoFixture {
  file: string;
  expect: { w: number; h: number; fps: number; frames: number } | null;
  data: Buffer;
}

export const VIDEO_FIXTURES = {
${list.map(entry).join('\n')}
} satisfies Record<string, VideoFixture>;

/** 無音の WAV（8kHz・16 ビット・モノラル）：通し再生の音楽の素材 */
export function silentWav(seconds: number): Buffer {
  const rate = 8000;
  const bytes = Math.round(seconds * rate) * 2;
  const b = Buffer.alloc(44 + bytes);
  b.write('RIFF', 0, 'latin1');
  b.writeUInt32LE(36 + bytes, 4);
  b.write('WAVEfmt ', 8, 'latin1');
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36, 'latin1');
  b.writeUInt32LE(bytes, 40);
  return b;
}
`,
);
for (const f of list) console.log(f.name, Buffer.from(f.b64, 'base64').length);
fs.rmSync(dir, { recursive: true, force: true });
