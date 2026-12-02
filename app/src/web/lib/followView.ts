// 近い文の探し直し（`shared/reanchor.ts` の `Follow`）の結果を、カードに出す形（`FollowView`：`store/doc.ts`）にする。**本文（Markdown：`doc/render/highlights.ts`）と、完全な HTML のページ（`htmlpage/pageModel.ts`）の、同じ規則**：
// 「付け替えられなければ、孤児」「抜粋は 200 字」を、ここ 1 か所に置く（F70）。
import type { Follow } from '../../shared/reanchor';
import type { FollowView } from '../store/doc';

/** 候補・付け替えた先の文の長さの上限（カードに出す抜粋） */
const NOW_MAX = 200;

/** `text` の [start, end) の文字を、1 行にまとめて切る */
const excerptOf = (text: string, start: number, end: number): string => {
  const flat = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return flat.length > NOW_MAX ? `${flat.slice(0, NOW_MAX - 1)}…` : flat;
};

/**
 * `r`：そのままは見つからなかった引用の、探し直しの結果（`locateQuote` の、`exact` でないもの）・`text`：位置づけに使った本文の文字・
 * `moved`：付け替えた先に、実際に付けられたか（`r.state` が `moved` でも、付けられなければ、孤児と同じ：位置なし。付けられるかは、呼ぶ側の基板〔DOM・文字の索引〕で決まる）
 */
export function followViewOf(r: Follow, text: string, moved: boolean): FollowView {
  return {
    state: moved ? 'moved' : r.state === 'moved' ? 'orphan' : r.state,
    reason: r.reason,
    score: r.score,
    now: moved && r.hit ? excerptOf(text, r.hit.start, r.hit.end) : null,
    candidates:
      r.state === 'review'
        ? r.candidates.map((c) => ({
            start: c.start,
            end: c.end,
            score: c.score,
            text: excerptOf(text, c.start, c.end),
          }))
        : [],
  };
}
