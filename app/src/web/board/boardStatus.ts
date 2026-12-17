// フレームの状態（F78・BD2）：グリッドのカード・左の一覧の札に出す（`slideStatus` と同じ位置づけの、純粋な判定）。
// 優先：`confused`（未解決の「わからない」がある）＞ `open`（未解決のコメント・未回答の AI の質問がある）＞ `ok`（「わかった」がある・未解決なし）＞ `done`（コメントがあり、すべて解決）＞ `none`。
// **色だけにしない**：札には、文字・アイコン・`aria-label` を添える（`FrameBadge.tsx`・`commentText.ts`）。「あなたの番」（`yours`）は、別の印（青の縁）。
import type { BoardFrameMark } from '../store/doc';

export type FrameStatus = 'confused' | 'open' | 'ok' | 'done' | 'none';

export function frameStatus(m: BoardFrameMark | undefined): FrameStatus {
  if (!m) return 'none';
  if (m.confused) return 'confused';
  if (m.open > 0 || m.ask) return 'open';
  if (m.ok) return 'ok';
  return m.done > 0 ? 'done' : 'none';
}
