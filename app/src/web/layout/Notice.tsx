import type { ReactNode } from 'react';

// 本文の場所に出す、案内（トピックがない・読めない形式・読み込み中）。Article がないときだけ、`#article` を、この部品が出す（本文の島ではないので、React が中身を持つ）。
export function Notice({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <article id="article" className="md">
      {text}
      {children}
    </article>
  );
}

/** 案内の文言 */
export const NOTICE = {
  noTopics: 'トピックがありません。/rikai で資料を作ってください。',
  /** 画面のエージェントが使えるサーバー：下に「新しい資料」のボタンを添える */
  noTopicsWithAgent: 'トピックがありません。「新しい資料」から作るか、ターミナルで /rikai を使ってください。',
  onlyUnsupported: '読めるトピックがありません（この rikai が開けない形式のトピックだけです）。',
  unsupported: (title: string): string =>
    `「${title}」は、この rikai が読めない新しい形式です。rikai を更新してください。`,
  removedVideo: (title: string): string =>
    `「${title}」は動画ボードを含みます。動画ボードは 0.9.0 で廃止したため、開けません。中を見るには rikai 0.8.2 を使ってください。`,
} as const;
