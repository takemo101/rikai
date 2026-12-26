// 通し再生（F87）の、画面の言葉。
export const PLAY_TEXT = {
  head: '頭から',
  play: '再生',
  pause: '停止',
  line: 'シーン（押すと、その頭から）',
  musicFailed: '音楽を再生できません（音なしで進みます）',
} as const;

export const musicText = (name: string): string => `音楽：${name}`;
export const noMusicText = (name: string): string => `音楽がありません（assets/${name}）`;
export const nowText = (n: number, count: number, title: string): string => `${n} / ${count}　${title}`;
export const segText = (n: number, title: string): string => `${n}. ${title}`;
