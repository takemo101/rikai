// @vitest-environment jsdom
// `useDocFor`：いまのページ・版（`view`）の本文の model だけ。別のページ・版の古いもの・`view` がないときは null。
import { renderHook } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import type { View } from '../../../src/web/lib/view';
import { type DocModel, useDoc, useDocFor } from '../../../src/web/store/doc';

afterEach(() => useDoc.setState({ model: null }));

const viewOf = (key: string): View => ({ key }) as View;

test('useDocFor：いまの版の model だけ。別のページ・版・`view` なし・model なしは、null', () => {
  const model = { key: 'demo/root/v1' } as DocModel;
  useDoc.setState({ model });
  expect(renderHook(() => useDocFor(viewOf('demo/root/v1'))).result.current).toBe(model);
  expect(renderHook(() => useDocFor(viewOf('demo/root/v2'))).result.current).toBeNull();
  expect(renderHook(() => useDocFor(null)).result.current).toBeNull();
  useDoc.setState({ model: null });
  expect(renderHook(() => useDocFor(viewOf('demo/root/v1'))).result.current).toBeNull();
});
