// 「変更を重ねる」のコマの印：追加・変更の札と、前の値の行（題・説明は AI の文字：React の文字で出す）。
import type { FrameChange } from './boardChanges';

export function FrameChangeNote({ change }: { change: FrameChange }) {
  return (
    <span className="bd-diff">
      <span className={`bd-diff-k ${change.kind}`}>{change.kind === 'added' ? '追加' : '変更'}</span>
      {change.lines.map((line) => (
        <span className="bd-diff-l" key={line}>
          {line}
        </span>
      ))}
    </span>
  );
}
