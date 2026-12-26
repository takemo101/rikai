// 時刻と区間のコメント（F83）の、画面の言葉。
import { timecode } from '../../../shared/boardMedia';
import type { BoardAt } from '../../../shared/types';

export const TIME_TEXT = {
  still: '静止画',
  noMedia: '時刻なし（素材がまだありません）',
  timeless: '時刻なし',
  clearRange: '区間を解除',
  unsetWhole: '× 外す',
  rebind: 'いまのコマに付け直す',
  other: '表示中の素材が違います',
  from: '区間の始まり（, . で 1 コマ）',
  to: '区間の終わり（, . で 1 コマ）',
  looping: '区間をループ',
  comment: 'コメント',
  commentTitle: 'コメントの欄を開きます（いまのコマに付きます）',
  closed: '過去の版の表示中は、コメントできません。いまの版に切り替えてください。',
  locked: '固定中なので、テイク・版を切り替えられません。',
  noSwitch: 'この画面では、テイクを切り替えられません。',
  gone: 'このコメントの動画は、もう表示できません。',
  time: '時刻',
  range: '区間',
  badge: 'タイムラインの、同じ番号のコメントです',
} as const;

export const shownFrameText = (f: number): string => `表示はコマ ${f}`;
export const takePrefix = (take: string): string => `テイク ${take}`;
export const wholeText = (n: number): string => `フレーム ${n} 全体`;

/**
 * 時刻の札の文：点は `00:02:12・コマ 60`・区間は `00:02:00 – 00:03:00（1.0 秒）`。印のコマが区間の始まりと違えば `・印 00:02:12`。
 * `fps` がわからない（素材が残っていない）ときは、コマ番号だけ
 */
export function timeText(at: BoardAt, fps: number | undefined): string {
  if (!fps) return at.to === undefined ? `コマ ${at.from}` : `コマ ${at.from} – ${at.to}`;
  if (at.to === undefined) return `${timecode(at.from, fps)}・コマ ${at.from}`;
  const mark = at.mark === undefined ? '' : `・印 ${timecode(at.mark, fps)}`;
  return `${timecode(at.from, fps)} – ${timecode(at.to, fps)}（${((at.to - at.from) / fps).toFixed(1)} 秒）${mark}`;
}
