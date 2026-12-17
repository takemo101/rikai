// 送る画像のプレビュー（F79）：右のパネル「送る画像のプレビュー」（いまのフレーム）と、「AI に送る」のダイアログ（フレームごと）に、**印と番号を重ねた画像**を見せる。
// **見せたものが、そのまま送られる**：どちらも、`composite.compositeFor`（同じ要求は、同じ PNG：キャッシュ）。送るときに、アップロードするのも、この PNG（`layout/SubmitDialog.tsx`）。**プレビューは、アップロードしない**（画面の中の `data:` URL だけ：`APP_CSP` の `img-src` は `'self' data:`〔`blob:` は許さない〕。印が変わるたび〔150ms の間をおいて〕作り直す）。
// **元の画像は、変えない**：その 1 行を、常に出す。失敗（画像を読めない・巨大・canvas が使えない）は、成功に見える代用品にせず、理由を出す。印のないフレームは、「画像は送りません（印がないため）」。
import { Image as ImageIcon, Send } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { frameName } from '../../lib/boardText';
import { readDataUrl } from '../../lib/image';
import type { View } from '../../lib/view';
import { useBoardSel } from '../../store/boardSel';
import { type CompositeRequest, compositeFor, compositeKey } from './composite';
import { DRAW_TEXT } from './drawText';
import { type SendGroup, type SendImage, sendKey, sendPlan } from './sendPlan';
import './draw.css';

/** 印が変わってから、作り直すまでの間（ms：描いている間・続けて直す間に、何度も合成しない） */
export const PREVIEW_DEBOUNCE_MS = 150;

export interface CompositeState {
  status: 'busy' | 'ok' | 'err';
  /** `data:` URL（`ok` のとき） */
  url: string | null;
  /** 失敗の理由（`err` のとき） */
  error: string | null;
}

const BUSY: CompositeState = { status: 'busy', url: null, error: null };
const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));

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
      compositeFor(req)
        .then(readDataUrl)
        .then(
          (url) => alive && setState({ status: 'ok', url, error: null }),
          (e) => alive && setState({ status: 'err', url: null, error: reason(e) }),
        );
    }, delay);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [key, delay]);
  return key ? state : BUSY;
}

function PreviewImage({ slug, img, alt }: { slug: string; img: SendImage; alt: string }) {
  const req = useMemo<CompositeRequest>(
    () => ({ slug, image: img.image, entries: img.entries }),
    [slug, img.image, img.entries],
  );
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

/** 右のパネルの「送る画像のプレビュー」：いま選んでいるフレームの、未送信の印を重ねた画像 */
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
  return (
    <section className="bd-prev" data-bd-prev="" aria-label={DRAW_TEXT.previewHead}>
      <h4 className="bd-prev-h">
        <ImageIcon aria-hidden="true" focusable="false" />
        {DRAW_TEXT.previewHead}
        {images.length ? (
          <span className="bd-prev-tone">
            <Send aria-hidden="true" focusable="false" /> {DRAW_TEXT.stateUnsent}
          </span>
        ) : null}
      </h4>
      {images.length ? (
        images.map((img) => (
          <PreviewImage key={sendKey(img)} slug={view.slug} img={img} alt={DRAW_TEXT.previewAlt(i + 1, title)} />
        ))
      ) : (
        <p className="bd-prev-note" data-bd-prev-none="">
          {DRAW_TEXT.previewNone}
        </p>
      )}
      <p className="bd-prev-note">{images.length ? DRAW_TEXT.previewNote : DRAW_TEXT.previewOrig}</p>
    </section>
  );
}

// ---- 送るダイアログ ----

/** ダイアログを開いている間、送る画像のすべてを作り、状態（`sendKey` → `CompositeState`）を返す。閉じる・内容が変わると、結果を捨てる */
export function useSendImages(
  slug: string,
  groups: readonly SendGroup[],
  on: boolean,
): ReadonlyMap<string, CompositeState> {
  const images = useMemo(() => groups.flatMap((g) => g.images), [groups]);
  const sig = images.map((i) => compositeKey({ slug, image: i.image, entries: i.entries })).join('\n');
  const [states, setStates] = useState<ReadonlyMap<string, CompositeState>>(new Map());
  // biome-ignore lint/correctness/useExhaustiveDependencies: 内容（署名）が変わったときだけ作り直す
  useEffect(() => {
    if (!on || !images.length) {
      setStates(new Map());
      return;
    }
    let alive = true;
    setStates(new Map(images.map((i) => [sendKey(i), BUSY])));
    for (const img of images) {
      const k = sendKey(img);
      compositeFor({ slug, image: img.image, entries: img.entries })
        .then(readDataUrl)
        .then(
          (url) => alive && setStates((m) => new Map(m).set(k, { status: 'ok', url, error: null })),
          (e) => alive && setStates((m) => new Map(m).set(k, { status: 'err', url: null, error: reason(e) })),
        );
    }
    return () => {
      alive = false;
    };
  }, [on, sig]);
  return states;
}

interface SummaryProps {
  slug: string;
  groups: readonly SendGroup[];
  states: ReadonlyMap<string, CompositeState>;
  /** 「この画像なしで送る」を選んだ画像（`sendKey`） */
  skipped: ReadonlySet<string>;
  onSkip: (key: string, skip: boolean) => void;
}

/** 送るダイアログの、フレームごとの内容：送る画像（押すと、大きくなる）・コメントの一覧・画像を送る／送らない。作れなかった画像は、理由と「この画像なしで送る」 */
export function SendSummary({ groups, states, skipped, onSkip }: SummaryProps) {
  const [big, setBig] = useState<string | null>(null);
  return (
    <div className="bd-sendlist" data-bd-sendlist="">
      {groups.map((g) => (
        <div
          className={`bd-sendframe${g.images.some((i) => sendKey(i) === big) ? ' big' : ''}`}
          key={`${g.page}\0${g.frame}`}
          data-bd-sendframe={g.frame}
        >
          <div className="bd-sendthumb">
            {g.images.length === 0 ? (
              <div className="bd-sendbusy">{DRAW_TEXT.noImage}</div>
            ) : (
              g.images.map((img) => {
                const k = sendKey(img);
                const st = states.get(k);
                if (!st || st.status === 'busy')
                  return (
                    <div className="bd-sendbusy" key={k}>
                      {DRAW_TEXT.imageBusy}
                    </div>
                  );
                if (st.status === 'err')
                  return (
                    <div className="bd-sendbusy bd-prev-err" key={k} role="alert">
                      {DRAW_TEXT.imageFail(st.error ?? '')}
                    </div>
                  );
                return (
                  <button
                    type="button"
                    className="bd-prev-zoom"
                    key={k}
                    aria-label={DRAW_TEXT.zoomImage}
                    title={DRAW_TEXT.zoomImage}
                    aria-pressed={big === k}
                    onClick={() => setBig(big === k ? null : k)}
                  >
                    <img data-bd-send-img={g.frame} src={st.url ?? ''} alt={frameName(g.n ?? 0, g.title)} />
                  </button>
                );
              })
            )}
          </div>
          <div>
            <h4>{DRAW_TEXT.frameHead(g.n, g.title)}</h4>
            <ul>
              {g.comments.map((c) => (
                <li key={c.tid}>
                  {c.ai ? `${DRAW_TEXT.aiAnswer}` : c.marks ? `${DRAW_TEXT.marksCount(c.marks)} ＋ ` : ''}
                  {c.ai ? '' : c.text || (c.marks ? DRAW_TEXT.onlyMarks : DRAW_TEXT.elementsOnly)}
                </li>
              ))}
            </ul>
            {g.images.length ? (
              g.images.map((img) => {
                const k = sendKey(img);
                const st = states.get(k);
                const skip = skipped.has(k);
                return (
                  <div className="bd-sendchip" key={k}>
                    {skip ? DRAW_TEXT.skipImageOn : DRAW_TEXT.sendsImage}
                    {st?.status === 'err' || skip ? (
                      <button
                        type="button"
                        className="ghost small"
                        data-act="skip-image"
                        aria-pressed={skip}
                        onClick={() => onSkip(k, !skip)}
                      >
                        {DRAW_TEXT.skipImage}
                      </button>
                    ) : null}
                  </div>
                );
              })
            ) : (
              <div className="bd-sendchip">{DRAW_TEXT.noImage}</div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
