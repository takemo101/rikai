// 送る画像のプレビュー（F79）：右のパネル「送る画像のプレビュー」（いまのフレーム）と、「AI に送る」のダイアログ（フレームごと）に、**印と番号を重ねた画像**を見せる。
// **見せたものが、そのまま送られる**：どちらも、`composite.compositeFor`（同じ要求は、同じ PNG：キャッシュ）。送るときに、アップロードするのも、この PNG（`layout/SubmitDialog.tsx`）。**プレビューは、アップロードしない**（画面の中の `data:` URL だけ：`APP_CSP` の `img-src` は `'self' data:`〔`blob:` は許さない〕。印が変わるたび〔150ms の間をおいて〕作り直す）。
// **元の画像は、変えない**：その 1 行を、常に出す。失敗（画像を読めない・巨大・canvas が使えない）は、成功に見える代用品にせず、理由を出す。印のないフレームは、「画像は送りません（印がないため）」。
import { Image as ImageIcon, Send } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { isVideoBoard } from '../../../shared/boardMedia';
import { readDataUrl } from '../../lib/image';
import type { View } from '../../lib/view';
import { useBoardSel } from '../../store/boardSel';
import { type CompositeRequest, compositeFor, compositeKey } from './composite';
import { DRAW_TEXT } from './drawText';
import { compositeReq, type SendImage, sendKey, sendPlan } from './sendPlan';

/** 印が変わってから、作り直すまでの間（ms：描いている間・続けて直す間に、何度も合成しない） */
const PREVIEW_DEBOUNCE_MS = 150;

export interface CompositeState {
  status: 'busy' | 'ok' | 'err';
  /** `data:` URL（`ok` のとき） */
  url: string | null;
  /** 失敗の理由（`err` のとき） */
  error: string | null;
}

export const BUSY: CompositeState = { status: 'busy', url: null, error: null };
const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** 要求の PNG を作り、`data:` URL にして、結果の状態にする（失敗は、理由つきの `err`：成功に見える代用品にしない） */
export const settle = (req: CompositeRequest): Promise<CompositeState> =>
  compositeFor(req)
    .then(readDataUrl)
    .then(
      (url): CompositeState => ({ status: 'ok', url, error: null }),
      (e): CompositeState => ({ status: 'err', url: null, error: reason(e) }),
    );

/** 要求の PNG を作り、`data:` URL にする。要求が変わる・外れたら、前の結果を捨てる。`delay`：作り始めるまでの間（ms） */
export function useCompositeUrl(req: CompositeRequest | null, delay: number): CompositeState {
  const key = req ? compositeKey(req) : null;
  const [state, setState] = useState<CompositeState>(BUSY);
  // biome-ignore lint/correctness/useExhaustiveDependencies: 要求は、キー（トピック・画像・印・番号）が変わったときだけ作り直す
  useEffect(() => {
    if (!req) return;
    setState(BUSY);
    let alive = true;
    const timer = setTimeout(() => {
      void settle(req).then((s) => alive && setState(s));
    }, delay);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [key, delay]);
  return key ? state : BUSY;
}

function PreviewImage({ slug, img, alt }: { slug: string; img: SendImage; alt: string }) {
  // `img` は、`sendPlan` の結果（スレッドが変わるまで同じもの）
  const req = useMemo<CompositeRequest>(() => compositeReq(slug, img), [slug, img]);
  const st = useCompositeUrl(req, PREVIEW_DEBOUNCE_MS);
  if (st.status === 'err')
    return (
      <p className="bd-prev-err" role="alert">
        {DRAW_TEXT.previewFail}：{st.error}
      </p>
    );
  if (st.status === 'busy' || !st.url) return <p className="bd-prev-note">{DRAW_TEXT.previewBusy}</p>;
  return <img className="bd-prev-img" data-bd-prev-img="" src={st.url} alt={alt} />;
}

/**
 * 右のパネルの「送る画像のプレビュー」：いま選んでいるフレームの、未送信の印を重ねた画像。
 * 動画のあるボードは、時刻の入力欄を下へ押し出さないように、**送る画像がなければ出さず、あるときは畳んで置く**。
 */
export function SendPreview({ view }: { view: View }) {
  const cur = useBoardSel((s) => (s.key === view.key ? s.cur : null));
  const board = useBoardSel((s) => (s.key === view.key ? s.board : null));
  const { threads } = view.topic;
  const group = useMemo(
    () => sendPlan(threads).find((g) => g.page === view.page && g.frame === cur),
    [threads, view.page, cur],
  );
  const i = board && cur ? board.frames.findIndex((f) => f.id === cur) : -1;
  const title = board?.frames[i]?.title ?? '';
  const images = group?.images ?? [];
  const video = board !== null && isVideoBoard(board);
  if (video && !images.length) return null;
  const head = (
    <>
      <ImageIcon aria-hidden="true" focusable="false" />
      {DRAW_TEXT.previewHead}
      {images.length ? (
        <span className="bd-prev-tone">
          <Send aria-hidden="true" focusable="false" /> {DRAW_TEXT.stateUnsent}
        </span>
      ) : null}
    </>
  );
  const body = (
    <>
      {images.length ? (
        images.map((img) => (
          <PreviewImage
            key={sendKey(img)}
            slug={view.slug}
            img={img}
            alt={
              img.coma === undefined
                ? DRAW_TEXT.previewAlt(i + 1, title)
                : DRAW_TEXT.previewFrameAlt(i + 1, title, img.coma)
            }
          />
        ))
      ) : (
        <p className="bd-prev-note" data-bd-prev-none="">
          {DRAW_TEXT.previewNone}
        </p>
      )}
      <p className="bd-prev-note">
        {!images.length
          ? DRAW_TEXT.previewOrig
          : images.every((img) => !img.entries.length)
            ? DRAW_TEXT.previewStillNote
            : DRAW_TEXT.previewNote}
      </p>
    </>
  );
  return video ? (
    <details className="bd-prev" data-bd-prev="">
      <summary className="bd-prev-h">{head}</summary>
      {body}
    </details>
  ) : (
    <section className="bd-prev" data-bd-prev="" aria-label={DRAW_TEXT.previewHead}>
      <h4 className="bd-prev-h">{head}</h4>
      {body}
    </section>
  );
}
