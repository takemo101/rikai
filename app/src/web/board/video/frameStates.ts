// 人の状態（`GET /api/topic` の `frames`：ページ → フレームの id）の読み取り。`id` は `constructor` も通るので、自分のキーだけを読む。
import type { FrameState, ThreadsFile } from '../../../shared/types';

export type PageStates = Readonly<Record<string, FrameState>> | undefined;

const own = <T>(rec: Readonly<Record<string, T>> | undefined, key: string): T | undefined =>
  rec && Object.hasOwn(rec, key) ? rec[key] : undefined;

export const pageStates = (frames: ThreadsFile['frames'], page: string): PageStates => own(frames, page);
export const stateOf = (states: PageStates, frameId: string): FrameState | undefined => own(states, frameId);
