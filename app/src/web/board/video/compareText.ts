// 動画の比較（F86）の、画面の言葉。
import type { FrameStatus } from '../../../shared/types';

export const COMPARE_TEXT = {
  label: '2 つ並べて比較',
  statuses: { review: '確認中', redo: '作り直し', adopted: '採用（固定）' } satisfies Record<FrameStatus, string>,
  locked: '固定中：AI は変更できません（テイク・版の切り替えもできません）',
  inUse: 'いま使用中',
  adopted: '採用中',
  adoptTake: 'このテイクを採用',
  adoptVersion: 'この版を採用',
  still: '静止画',
  none: 'このシーンには、比べる相手がありません。',
} as const;

export const adoptedToast = (label: string): string => `${label} を採用して固定しました`;
export const gotoText = (n: number): string => `シーン ${n} を比較`;
