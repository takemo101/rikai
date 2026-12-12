// カードを押す → そのスライドへ移る（F73：設計書 §2.6）。**カードの位置が、隠れたスライドの文字にある**とき、先にスライドを移す（`goto`）：枠が `slide-state` で、移ったことを知らせてから、位置を測り直す
// （`pageComments.ts` が、現在のスライドの変化を見て `locate` を送る：矩形・番号の丸が、現れる。**強調の動き（`pulse`）はない**：場所は、コメントの印〔番号の丸・枠〕が示す）。順序：`goto` → `slide-state(cur === 目標)` → `locate`。
// 競合：続けて別のカードを押した（最後だけが勝つ：`seq`）・待つ間に ◀ ▶・一覧で別のスライドへ移った（利用者が、別の操作をした：何もしない）・枠が応えない（`SLIDE_GOTO_WAIT_MS` のあと、トースト）。
// `rev` の競合（`slides` が新しい `rev` で届いた）は、`pageSlides.ts` の `go` が、1 度、頼み直す。
import { SLIDE_GOTO_WAIT_MS } from '../../shared/slides';
import { SLIDE_GOTO_FAILED } from '../lib/messages';
import { useSlides } from '../store/slides';
import { toast } from '../store/ui';

let seq = 0;
/** 続けて頼んだ（まだ終わっていない）目標：枠は、頼んだ順に、途中のスライドも `slide-state` で知らせる（続けて押した分）。それは、別の操作とは数えない */
const asked = new Set<number>();

/** 目標のスライド（0 始まり）へ移る。すでにそこにいる・枠がない・範囲外なら、何もしない。戻り値：移れた（または、すでにそこ）か。別の操作が割り込んだら false（トーストは出さない） */
export function gotoSlide(target: number): Promise<boolean> {
  const st = useSlides.getState();
  if (!st.active || !st.ready || !st.go) return Promise.resolve(false);
  if (st.cur === target) {
    seq++; // 前の待ちは、取り消す（すでに、ここにいる）
    return Promise.resolve(true);
  }
  if (!Number.isInteger(target) || target < 0 || target >= st.items.length) return Promise.resolve(false);
  const mine = ++seq;
  const from = st.cur;
  asked.add(target);
  return new Promise<boolean>((resolve) => {
    const done = (ok: boolean, fail = false): void => {
      off();
      window.clearTimeout(timer);
      if (mine === seq) asked.clear(); // 最後の 1 つが終わった：続けて頼んだ分も、終わり
      if (fail) toast(SLIDE_GOTO_FAILED, true);
      resolve(ok);
    };
    const off = useSlides.subscribe((s) => {
      if (mine !== seq) return done(false); // 続けて、別のカードを押した：前の待ちは、取り消す
      if (s.cur === from) return; // まだ移っていない
      if (s.cur === target) return done(true);
      if (asked.has(s.cur)) return; // 続けて頼んだ、前の目標へ、先に移った（このあと、目標へ移る）
      done(false); // 頼んでいないスライドへ移った：別の操作（◀ ▶・一覧）が割り込んだ
    });
    const timer = window.setTimeout(() => done(false, mine === seq), SLIDE_GOTO_WAIT_MS);
    st.go?.(target);
  });
}
