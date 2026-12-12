// スライド表示（F73・SL2）のコメントの e2e 用の、作り物の資料：規約（`<section class="slide">`）の 4 枚。**1920×1080 の px で書く**。`data-slide-id` を持つ（版 2 で、並べ替え・追加・削除・`id` の変更を試す）。内容は、作り物。
//   s-intro（認証の全体像）・s-token（トークンを検証する：カードの箱 `#card2` を持つ）・s-expired（期限が切れたら）・s-end（まとめ）。同じ文は、どのスライドにも重ならない。
import { deckDoc, deckMaker } from './deck-sample';

const HEAD = {
  title: '注文 API の認証（スライド）',
  slideCss: 'background: var(--color-bg); border-bottom: 4px solid var(--color-line);',
  css: `  h1 { font-size: 96px; line-height: 1.2; margin: 0; }
  h2 { font-size: 72px; line-height: 1.2; margin: 0; }
  p { margin: 0; color: var(--color-ink-2); }
  .card { padding: 32px 40px; border: 3px solid var(--color-line); border-radius: 16px; background: var(--color-surface); }
  aside.notes { font-size: 28px; }
`,
};

export const S_INTRO = `  <section class="slide" data-slide-id="s-intro" data-title="認証の全体像">
    <h1>認証の全体像</h1>
    <p>不正なトークンは、ミドルウェアで止まる。</p>
  </section>
`;
export const S_TOKEN = `  <section class="slide" data-slide-id="s-token" data-title="トークンを検証する">
    <h2>トークンを検証する</h2>
    <div class="card" id="card2"><p>署名と有効期限を確かめてから、通す。</p></div>
  </section>
`;
export const S_EXPIRED = `  <section class="slide" data-slide-id="s-expired" data-title="期限が切れたら">
    <h2>期限が切れたら</h2>
    <p>更新用の鍵で、取り直す。</p>
  </section>
`;
export const S_END = `  <section class="slide" data-slide-id="s-end" data-title="まとめ">
    <h2>まとめ</h2>
    <p>検証は、ハンドラーの手前で行う。</p>
  </section>
`;

/** 版 1：認証の全体像・トークンを検証する・期限が切れたら・まとめ */
export const CDECK = deckDoc({ ...HEAD, slides: S_INTRO + S_TOKEN + S_EXPIRED + S_END });

/** 版 2 の作り方：スライドの並びを自由に（`docs`：HTML 全体） */
export const deckOf = deckMaker(HEAD);

/** 同じスライドの、`id` だけを変えたもの */
export const withId = (slide: string, from: string, to: string): string =>
  slide.replace(`data-slide-id="${from}"`, `data-slide-id="${to}"`);
