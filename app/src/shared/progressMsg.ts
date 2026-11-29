// AI の進捗メッセージ（`rikai progress`）の検査。DOM にも、ストアにも触れない純粋な関数（CLI・サーバーが共有する）。
// AI が資料を直している間、上のバーに 1 行だけ出す、一時の表示。保存しない（サーバーのメモリだけ）。
// 書式：1 行・60 字以内（コードポイントで数える。全角も 1 字）・制御文字なし・空は断る。**超えたら、切り詰めて通さず、断る**（AI が書き直す）。

/** 進捗メッセージの上限（字。コードポイント） */
export const PROGRESS_MAX = 60;

// 改行・タブ・DEL・C1 などの制御文字（\p{Cc}）と、行を変える U+2028・U+2029、見た目の向きを偽装できる双方向制御（U+200E・200F・202A〜202E・2066〜2069・061C）
const FORBIDDEN = /[\p{Cc}\u2028\u2029\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;

export type NormProgress = { ok: true; text: string } | { ok: false; error: string };

/** 外から来た値を、境界で 1 度だけ検査して、表示する文字にする。前後の空白だけは、落とす（標準入力の末尾の改行など） */
export function normProgress(raw: unknown): NormProgress {
  if (typeof raw !== 'string') return { ok: false, error: '進捗メッセージは、文字で渡してください' };
  const text = raw.trim();
  if (!text) return { ok: false, error: '進捗メッセージが空です' };
  if (FORBIDDEN.test(text))
    return { ok: false, error: '進捗メッセージは、改行・制御文字を含まない 1 行にしてください' };
  const n = [...text].length;
  if (n > PROGRESS_MAX) {
    return { ok: false, error: `進捗メッセージは ${PROGRESS_MAX} 字以内にしてください（いま ${n} 字）` };
  }
  return { ok: true, text };
}
