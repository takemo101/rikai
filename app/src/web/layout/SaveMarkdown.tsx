// 「Markdown を保存」（上のバー `#top`）：いま見ているページ・版の、元の Markdown を、ファイルとして保存する（ブラウザの中で完結：`lib/download.ts`）。
// 変更を重ねていても、差分の装飾は入らない・コメントは含まない・画像は `assets/…` の参照のまま。本文は、App が本文の描画のために取っているもの（`usePage`：同じキー・同じ写し。サーバーへ、新しく取りに行かない）を、受け取る（上のバーの部品が、TanStack Query に直接、依存しない）。
// **完全な HTML のページ**（`pages[page].kind` が `html`。**ただし、スライドのあるページ〔`hasDeck`〕では、`TopBar.tsx` が、このボタンを出さず、同じ場所に「PowerPoint で保存」を置く**：ソースの `vN.html` は、開くと 1920px 固定のスライドが縦に並んで崩れる）：「HTML のソースを保存」：`vN.html` を、AI が書いたまま（橋・土台は入らない）保存する（`<トピック>-<ページ>-v<版>.html`）。保存したファイルを、ブラウザで直接開くと、中のスクリプトは、隔離されずに動く（`title` で知らせる）。
// 本文が届くまで（取得に失敗しているあいだも）押せない（前の版を、新しい版の名前で保存しない）。並べて比べる画面では、左右のどちらか決まらないので、出さない。
// 見た目は、上のバーの、ほかのアイコンのボタン（ベル・外観・☰）と同じ（`iconbtn`：26px・枠なし・同じフォーカスの輪）。どの幅でも、アイコンだけ（利用者の判断：統一感）。名前は `aria-label`（読み上げ）と `title`（ホバー）。
// 置き場所が上のバー：本文の上のバー（`#docbar`）は、過去の版・件数・切り替えで、1360px・右のコメント 380 でも、もう 1 行に余白がない（ラベル付きの 140px が入らない）。
// 版が 1 つの、子でないページでは、`#docbar` は出さない（0.28.0）ので、そこでも使える場所が、必要だった。
import { Download } from 'lucide-react';
import { htmlFileName, markdownFileName, saveBlob, saveText } from '../lib/download';
import { saveFailed } from '../lib/messages';
import { isHtmlPage, type View } from '../lib/view';
import { toast, useUi } from '../store/ui';

export interface SaveSource {
  /** いま見ているページ・版の本文：Markdown のページは Markdown、HTML のページは HTML のソース（届くまで undefined。空の本文は ''：空のファイルとして、保存できる） */
  text: string | undefined;
  /** 本文の取得に失敗している */
  failed: boolean;
}

export function SaveMarkdown({ view, source }: { view: View; source: SaveSource }) {
  const comparing = useUi((s) => s.compare !== null);
  if (comparing) return null;
  const { slug, page, version } = view;
  const { text, failed } = source;
  const html = isHtmlPage(view);
  const name = html ? htmlFileName(slug, page, version) : markdownFileName(slug, page, version);
  const label = html ? 'HTML のソースを保存' : 'Markdown を保存';
  const title =
    text !== undefined
      ? html
        ? `${label}：このページの、いま見ている版（v${version}）を、${name} として保存します（コメントは含みません。スクリプトを含みます：ファイルを直接開くと、隔離されずに動きます）`
        : `${label}：このページの、いま見ている版（v${version}）を、${name} として保存します（コメントは含みません）`
      : failed
        ? '本文を取得できないため、保存できません'
        : '本文を読み込み中です';
  return (
    <button
      type="button"
      id="btn-save-md"
      className="iconbtn"
      title={title}
      aria-label={label}
      disabled={text === undefined}
      onClick={() => {
        if (text === undefined) return;
        try {
          if (html) saveBlob(name, new Blob([text], { type: 'text/html;charset=utf-8' }));
          else saveText(name, text);
        } catch {
          toast(saveFailed(label), true);
        }
      }}
    >
      <Download aria-hidden="true" focusable="false" />
    </button>
  );
}
