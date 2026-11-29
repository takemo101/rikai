// 人（利用者）のコメント本文：inline の Markdown を、決まった要素と文字だけで描く（F67。変換は `lib/inlineMd.ts`）。
// 要素は、React が作る（`strong`・`em`・`del`・`code`・`a`）。文字は、React がエスケープする：HTML は、どこにも入らない（SPEC N3）。
// 子は、可変長の引数で渡す（配列の添字を key にしない：木は、描くたびに作り直す、読み取り専用のもの）。
import { createElement, Fragment, type ReactNode } from 'react';
import { type Inline, parseInline } from '../lib/inlineMd';

function node(n: Inline): ReactNode {
  if (typeof n === 'string') return n;
  if (n.t === 'code') return createElement('code', null, n.text);
  if (n.t === 'a') {
    return createElement('a', { href: n.href, target: '_blank', rel: 'noopener noreferrer' }, ...n.kids.map(node));
  }
  return createElement(n.t, null, ...n.kids.map(node));
}

export function InlineText({ text }: { text: string }) {
  return createElement(Fragment, null, ...parseInline(text).map(node));
}
