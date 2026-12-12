// スライド全体を指すスレッド（ラベル・確認問題：`anchor.slide`）の、位置の知らせ（F73：設計書 §4.5）。版を進めて、スライドが並べ替わった・追加・削除された・`id` を変えたとき、
// `locateSlide`（`id` → 題 → 近い題）で探し直した結果：`moved`（題が同じ 1 枚に、自動で付け替えた）・`review`（近い題のスライドがある：付け替えない。候補を見せる）・`orphan`（見つからない）。
// **保存しない**（表示のたびに求め直す：F70 の規則）。色だけに頼らず、文字で言う。候補を押すと、そのスライドへ移る（見るだけ）。
import { PencilLine, ScanSearch, TriangleAlert } from 'lucide-react';
import { gotoSlide } from '../htmlpage/slideGoto';
import { trunc } from '../lib/dom';
import type { SlideFollowView } from '../store/doc';

export function SlideFollowNote({ follow }: { follow: SlideFollowView }) {
  const was = follow.title ? `スライド「${trunc(follow.title, 30)}」` : 'このスライド';
  if (follow.state === 'moved') {
    const to = follow.candidates[0];
    return (
      <div className="follow-note moved" role="note">
        <PencilLine aria-hidden="true" focusable="false" />
        <span className="fn-msg">
          {was}は、題が同じ {to ? `${to.index + 1} 枚目` : '別の位置'}に付け替えました（スライドの id
          が変わった・並べ替えられた）
        </span>
      </div>
    );
  }
  if (follow.state === 'review') {
    return (
      <div className="follow-note review" role="note">
        <ScanSearch aria-hidden="true" focusable="false" />
        <span className="fn-msg">{was}は見つかりません。題が近いスライドがあります（確かめてください）：</span>
        <ul>
          {follow.candidates.map((c) => (
            <li key={c.index}>
              <button type="button" className="link" onClick={() => void gotoSlide(c.index)}>
                {c.index + 1} 枚目「{trunc(c.title, 30)}」を見る
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div className="follow-note orphan" role="note">
      <TriangleAlert aria-hidden="true" focusable="false" />
      <span className="fn-msg">
        {was}は、見つかりません（削除されたか、題が変わりました）。「すべて」のコメントとして残っています
      </span>
    </div>
  );
}
