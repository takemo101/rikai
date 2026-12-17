// 「AI に送る」で、ダイアログが見せた画像（印と番号を重ねた PNG）を、アップロードして、`submit` の `boards[]` を作る（`layout/SubmitDialog.tsx` が呼ぶ）。
import type { Mutations } from '../../api/mutations';
import { readBase64 } from '../../lib/image';
import { toast } from '../../store/ui';
import { compositeFor } from './composite';
import { DRAW_TEXT } from './drawText';
import { type SendImage, sendKey } from './sendPlan';

/** `submit` の `boards[]` の 1 件：どのフレームの、どの画像に、どの合成画像（`assets/` の名前）を付けるか */
export interface SubmitBoard {
  page: string;
  frame: string;
  image: string;
  composite: string;
}

/**
 * `images` のうち、`skipped` でないものを、合成して、アップロードする。失敗（理由はトースト）なら null：呼ぶ側は、ダイアログを開いたまま、送らない。
 * 成功した分は `assets/` に残る（参照されないだけ）。
 */
export async function uploadSendImages({
  slug,
  images,
  skipped,
  attach,
}: {
  slug: string;
  images: readonly SendImage[];
  skipped: ReadonlySet<string>;
  attach: Mutations['attach'];
}): Promise<SubmitBoard[] | null> {
  const boards: SubmitBoard[] = [];
  for (const img of images) {
    if (skipped.has(sendKey(img))) continue;
    try {
      const blob = await compositeFor({ slug, image: img.image, entries: img.entries });
      const r = await attach({ topic: slug, data: await readBase64(blob) });
      if (!r) return null;
      boards.push({ page: img.page, frame: img.frame, image: img.image, composite: r.name });
    } catch (e) {
      toast(DRAW_TEXT.imageFail(e instanceof Error ? e.message : String(e)), true);
      return null;
    }
  }
  return boards;
}
