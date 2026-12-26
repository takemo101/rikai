// 送るダイアログ（`layout/SubmitDialog.tsx`）の中身：送る画像のすべてを作る（`useSendImages`）・フレームごとの内容（`SendSummary`）。右のパネルのプレビューは `SendPreview.tsx`（同じ合成：`composite.compositeFor`・同じ `settle`）。
import { useEffect, useMemo, useState } from 'react';
import { frameName } from '../../lib/boardText';
import { compositeKey } from './composite';
import { DRAW_TEXT } from './drawText';
import { BUSY, type CompositeState, settle } from './SendPreview';
import { compositeReq, type SendGroup, sendKey } from './sendPlan';

/** ダイアログを開いている間、送る画像のすべてを作り、状態（`sendKey` → `CompositeState`）を返す。閉じる・内容が変わると、結果を捨てる */
export function useSendImages(
  slug: string,
  groups: readonly SendGroup[],
  on: boolean,
): ReadonlyMap<string, CompositeState> {
  const images = useMemo(() => groups.flatMap((g) => g.images), [groups]);
  const sig = images.map((i) => compositeKey(compositeReq(slug, i))).join('\n');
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
      void settle(compositeReq(slug, img)).then((s) => alive && setStates((m) => new Map(m).set(k, s)));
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
                    {skip
                      ? DRAW_TEXT.skipImageOn
                      : img.coma === undefined
                        ? DRAW_TEXT.sendsImage
                        : img.entries.length
                          ? DRAW_TEXT.sendsFrame(img.coma)
                          : DRAW_TEXT.sendsStill(img.coma)}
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
