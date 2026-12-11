// 完全な HTML のページの上の、細いバー（`.pagebar`）：幅の切り替え（375・768・1280・1920・自動）・枠だけのライト／ダーク・「要素を選ぶ」。
// **固定**：スクロールしても、本文の容器（`#docscroll`）の上端に張りつく（`htmlapp/htmlapp.css` の `.htmlpage .pagebar`。高さは `--pagebar-h` の 1 か所）。本文を動かす処理・「見える範囲」は、バーの高さを `lib/docCover.ts` から読む。
// html-app の枠の見出しのツールバー（`htmlapp/AppToolbar.tsx`）を、**そのまま**置く：状態・選択モード・幅の縮小は、橋（`htmlapp/frameBridge.ts`）が持つ（枠の `style.width`・`data-mode`）。
// 枠の中は、別の文書なので、枠の上では、入口のバーが出ない（マウスの動きが、画面に届かない）：要素のコメントの入口は、このバーの「要素を選ぶ」。
// 本文（`PageFrame.tsx`）は命令的な島：バーの要素は、`PageFrame` が作って本文に置き、中身（React の根）は、ここが載せる（`mountToolbar` と同じ流儀。枠を外す〔`releaseApps`〕と、根も外れる）。
import { createRoot } from 'react-dom/client';
import { AppToolbar } from '../htmlapp/AppToolbar';
import type { AppFrame } from '../htmlapp/frameRegistry';

/** バーの名前（読み上げ）：幅・外観・要素を選ぶ、の組 */
const PAGEBAR_LABEL = 'ページの表示（幅・外観・要素を選ぶ）';

/** 載せたバー。`setCanPick`：「要素を選ぶ」を出すか、あとから変える（枠は、作り直さない：枠の中の状態を失わない） */
export interface PageBarHandle {
  setCanPick(canPick: boolean): void;
}

/** `host`（`.pagebar`：空の要素）に、ツールバーを載せる。`canPick`：「要素を選ぶ」を出すか（コメントを付けられないとき〔終了したトピック：F54〕は出さない）。`stage`：スライド表示（幅の切り替えを出さない） */
export function mountPageBar(host: HTMLElement, frame: AppFrame, canPick: boolean, stage = false): PageBarHandle {
  host.setAttribute('role', 'group');
  host.setAttribute('aria-label', PAGEBAR_LABEL);
  const root = createRoot(host);
  let mounted = true;
  const render = (can: boolean): void => root.render(<AppToolbar frame={frame} canPick={can} stage={stage} />);
  render(canPick);
  frame.onRelease(() =>
    queueMicrotask(() => {
      mounted = false;
      root.unmount();
    }),
  ); // React の描画の最中に、外さないよう、あとで
  return {
    setCanPick(can) {
      if (mounted) render(can);
    },
  };
}
