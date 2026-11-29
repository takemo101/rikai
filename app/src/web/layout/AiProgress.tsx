// AI の進捗メッセージ（`rikai progress`）：上のバー（`#top-status`）に、「AI：<文>」を 1 行出す（長ければ、省略。全文は `title`）。見ているトピックのものだけ（呼ぶ側が、そのトピックの文を渡す）。
// 文は、サーバーが検査した 1 行の文字。**React の文字（`textContent`）で出す**：`<b>` などは、タグにならない。保存しない・サーバーが、消えるときに、渡さなくする。
// 読み上げ：見える部分は `aria-hidden`。読み上げ用の `role="status"`（`aria-live="polite"`・常に置く）は、同じ文を、再び読まない・更新が続いても、`SPEAK_GAP_MS` 以上あけて読む（最新の文だけ）。消えたときは、空にする（読み上げない）。
import { Bot } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

/** 読み上げの最小の間隔（ミリ秒）：進捗が、続けて更新されても、読み上げが連発しない */
export const SPEAK_GAP_MS = 6000;

/** 読み上げる文：変わったら、前から `gapMs` 以上あけて、最新の文に変える。null（消えた）は、すぐ空にする。同じ文は、変わらない（読み直さない） */
export function useSpoken(text: string | null, gapMs: number): string | null {
  const [spoken, setSpoken] = useState<string | null>(text);
  const last = useRef(0);
  useEffect(() => {
    if (text === null) {
      setSpoken(null);
      return;
    }
    const set = (): void => {
      last.current = Date.now();
      setSpoken(text);
    };
    const wait = last.current + gapMs - Date.now();
    if (wait <= 0) {
      set();
      return;
    }
    const id = window.setTimeout(set, wait);
    return () => window.clearTimeout(id);
  }, [text, gapMs]);
  return spoken;
}

export function AiProgress({ note }: { note: string | null }) {
  const spoken = useSpoken(note, SPEAK_GAP_MS);
  return (
    <>
      {note ? (
        <span id="top-ai" className="chip" title={`AI：${note}`}>
          <Bot aria-hidden="true" focusable="false" />
          <span className="chip-t" aria-hidden="true">
            AI：{note}
          </span>
        </span>
      ) : null}
      <span id="top-ai-live" className="turn-sr" role="status" aria-live="polite" aria-atomic="true">
        {spoken ? `AI：${spoken}` : ''}
      </span>
    </>
  );
}
