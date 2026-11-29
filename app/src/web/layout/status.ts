// サーバーとの接続の状態（offline・error・stale）。取得の失敗から、導く。
// 接続できない（fetch の失敗。status がない）・サーバーが答えたエラー（status がある）・サーバーが起動し直された（403：stale）は、別の状態として見せる。
import { ApiError } from '../api/client';

export interface ServerStatus {
  offline: boolean;
  error: string | null;
  /** サーバーが起動し直されて、この画面の合言葉が古い（403。`error` にも、その文言が入る）。上のバーは、専用の札で、やることを言う */
  stale?: boolean;
}

/** 取得の失敗（なければ null）の一覧から。最初の失敗を見る。すべて成功していれば、通常 */
export function serverStatus(errors: readonly unknown[]): ServerStatus {
  const e = errors.find((x) => x != null);
  if (e == null) return { offline: false, error: null };
  if (e instanceof ApiError && e.status)
    return { offline: false, error: e.message, ...(e.status === 403 ? { stale: true } : {}) };
  return { offline: true, error: null };
}
