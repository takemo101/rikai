import { useLayoutEffect, useRef } from 'react';
import { fillDiagrams, mdToFragment } from '../doc/render';

/** AI の返信の本体：Markdown → 無害化（PURIFY）した DOM。React は、中身を触らない（命令的な島）。Mermaid は、描き終わると、図に差し替わる */
export function ReplyBody({ text, slug }: { text: string | undefined; slug: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.replaceChildren(mdToFragment(text, { slug, kind: 'reply' }));
    void fillDiagrams(el);
  }, [text, slug]);
  return <div className="body md" ref={ref} />;
}
