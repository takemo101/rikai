// AI の進捗メッセージの置き場（`rikai progress`）：トピックごとに、最新の 1 行だけを、**メモリに**持つ。`.rikai/` には書かない（保存しない・N4 の対象外）。
// サーバーの再起動で消える。消える条件：置き換え（次の `progress`）・`clear`（`apply` が済んだ・トピックの終了）・`ttlMs` がたった（`.unref()` のタイマー）。
// 変わったら `onChange` を呼ぶ（`createApp` が、変更の通知〔SSE〕へつなぐ）。状態は `createProgressBoard` ごと（グローバルを持たない）。

/** 置いてから消えるまでの上限（ミリ秒）：5 分。`apply` が来ないまま（AI が止まった・失敗した）でも、古い一行を出し続けない */
export const PROGRESS_TTL_MS = 5 * 60 * 1000;

export interface ProgressBoard {
  /** 置く（検査済みの文字）。前のものは、置き換わり、期限も数え直す */
  set(slug: string, text: string): void;
  /** 消す。置いていなければ、何もしない（通知もしない） */
  clear(slug: string): void;
  /** いまの 1 行（なければ null） */
  get(slug: string): string | null;
}

export function createProgressBoard(onChange: () => void, ttlMs: number = PROGRESS_TTL_MS): ProgressBoard {
  const notes = new Map<string, { text: string; timer: ReturnType<typeof setTimeout> }>();

  function clear(slug: string): void {
    const cur = notes.get(slug);
    if (!cur) return;
    clearTimeout(cur.timer);
    notes.delete(slug);
    onChange();
  }

  return {
    set(slug, text) {
      const prev = notes.get(slug);
      if (prev) clearTimeout(prev.timer);
      const timer = setTimeout(() => clear(slug), ttlMs);
      timer.unref();
      notes.set(slug, { text, timer });
      onChange();
    },
    clear,
    get: (slug) => notes.get(slug)?.text ?? null,
  };
}
