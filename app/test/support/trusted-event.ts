// 試験の道具：**信頼できる（`isTrusted` が真の）イベント**を、窓へ送る。実際のブラウザでは、利用者の操作だけが作る。jsdom は、`dispatchEvent` で送るイベントを、すべて `isTrusted: false` にする（仕様どおり）。
// 枠の橋（`server/appframe-page-bridge.ts`）は、**信頼できる pointerup・keyup の時点と同じ選択だけ**を、親へ送る：jsdom の試験が、利用者の操作を擬似するときに使う。
// jsdom の内部（`implForWrapper` で取る実体）の `isTrusted` を真にして、内部の `_dispatch` で送る：試験の道具であり、本物の窓・利用者の操作では、できない。jsdom の更新で内部が変わったら、ここで、はっきり失敗する。
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const idlUtils = require(
  path.join(path.dirname(require.resolve('jsdom/package.json')), 'lib/generated/idl/utils.js'),
) as { implForWrapper(wrapper: object): unknown };

interface TargetImpl {
  _dispatch(event: unknown): boolean;
}
interface EventImpl {
  isTrusted: boolean;
}

const MOUSE = new Set(['click', 'mouseover', 'mousemove', 'mouseout', 'mouseup', 'mousedown', 'pointerdown']);

/**
 * `win` に、信頼できる `type` のイベントを送る（捕捉・バブリングの両方のリスナーに届く）。マウスのイベント（`click`・`mouseover`・`mousemove`・`mouseout`…）は、`init`（`clientX`・`button`・`relatedTarget` など）を渡せる。
 * `props`：イベントに足す値（タッチの `touches`・`changedTouches` など。jsdom に `Touch` がないので、値を直接足す）
 */
export function dispatchTrusted(
  win: Window,
  type: string,
  init: MouseEventInit = {},
  props: Record<string, unknown> = {},
): void {
  const w = win as unknown as { Event: typeof Event; MouseEvent: typeof MouseEvent };
  const ev = MOUSE.has(type)
    ? new w.MouseEvent(type, { bubbles: true, cancelable: true, ...init })
    : new w.Event(type, { bubbles: true, cancelable: true });
  for (const [k, v] of Object.entries(props)) Object.defineProperty(ev, k, { value: v });
  const evImpl = idlUtils.implForWrapper(ev) as EventImpl | undefined;
  const target = idlUtils.implForWrapper(win) as TargetImpl | undefined;
  if (!evImpl || !target || typeof target._dispatch !== 'function')
    throw new Error('jsdom の内部（実体・_dispatch）が見つからない：信頼できるイベントを送れない');
  evImpl.isTrusted = true;
  target._dispatch(evImpl);
}
