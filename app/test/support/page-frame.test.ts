// 擬似の枠（`test/support/page-frame.ts`）：S1B・S3 の試験が頼る、最小の枠組みの確認。
import { expect, test } from 'vitest';
import { parsePageDoc, parsePageSel } from '../../src/shared/htmlpage-bridge';
import { type FakeMessageEvent, makeFakePageFrame, pageDoc, pageDocMessage, selectionMessage } from './page-frame';

test('擬似の枠：枠 → 画面は、受け口を直接呼ぶ（source は、その枠の contentWindow。別の窓・null も作れる）。画面 → 枠は、記録するだけ', () => {
  const got: FakeMessageEvent[] = [];
  const frame = makeFakePageFrame((e) => void got.push(e));
  frame.fromFrame({ a: 1 });
  frame.fromElsewhere({ b: 2 });
  frame.fromNowhere({ c: 3 });
  expect(got.map((e) => e.data)).toEqual([{ a: 1 }, { b: 2 }, { c: 3 }]);
  expect(got[0]?.source).toBe(frame.contentWindow);
  expect(got[1]?.source).not.toBe(frame.contentWindow);
  expect(got[1]?.source).not.toBeNull();
  expect(got[2]?.source).toBeNull();
  expect(got.every((e) => e.origin === 'null')).toBe(true); // 枠は、オリジンのない文書
  frame.contentWindow.postMessage({ __rikai: 1, type: 'hl', rev: 1, marks: [] }, '*');
  frame.contentWindow.postMessage({ __rikai: 1, type: 'probe', id: 'p1' }, '*');
  expect(frame.sent.map((m) => m.targetOrigin)).toEqual(['*', '*']);
  expect(frame.sentOf('hl')).toEqual([{ __rikai: 1, type: 'hl', rev: 1, marks: [] }]);
  frame.clear();
  expect(frame.sent).toEqual([]);
});

test('メッセージの作り手：正しい形（page-doc・selection）は、検査を通る。上書きで外したキー（undefined）は、なくなる', () => {
  const msg = pageDocMessage(['見出し', { text: '本文です。', heading: 2 }]);
  expect(msg).toMatchObject({ __rikai: 1, type: 'page-doc', rev: 1, text: '見出し\n本文です。' });
  expect(parsePageDoc(msg)).not.toBeNull();
  expect('truncated' in pageDocMessage(['a'], { truncated: undefined })).toBe(false);
  expect(parsePageDoc(pageDocMessage(['a'], { truncated: undefined }))).toBeNull();
  const doc = pageDoc(['見出し', '本文です。']);
  expect(parsePageSel(selectionMessage(doc, 4, 7), doc)).toMatchObject({ quote: '本文で', blockId: 'f1' });
  expect(() => pageDoc(['a'], { rev: -1 })).toThrow();
});
