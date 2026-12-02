// 「HTML を保存」（上のバー `#top`。「Markdown を保存」の隣）：いま見ているページ・版を、1 つで完結する HTML ファイルとして保存する（rikai がなくても、ブラウザで開くだけで読める）。
// ブラウザの中で作る（`doc/export/`：新しい経路・API・`.rikai/` の変更はない）。含めないもの：コメント・番号・範囲の枠・強調・差分の印。
// 見た目・置き場は、`SaveMarkdown.tsx` と同じ（アイコンだけの `iconbtn`・並べて比べる画面では出さない）。押せない間は、`disabled`（理由は `title`）：本文が届くまで・本文の描画（図・数式）が終わるまで・作っている間。
// 成功のトーストは、出す（大きなファイルになりうる：大きさを知らせる）。画像・枠を書き出せなかったときは、同じトーストで、名前を知らせる（文書では、代わりの文字）。失敗は、エラーのトースト（成功に見せない）。
// - Markdown のページ：本文・画像（`data:`）・図・数式・実行できる枠（隔離したまま）を入れた文書（`exportHtml`）。ファイル名は `…-v<版>.html`。
// - **完全な HTML のページ**（`pages[page].kind` が `html`）：**ページそのもの**（枠なしの、ふつうのウェブページ：`exportStandaloneHtml`）。押すと、すぐ、保存する（書き出しかたの選択はない）。ファイル名は `…-page.html`
//   （元のソースの保存〔`SaveMarkdown.tsx` の「HTML のソースを保存」：`vN.html`・加工なし〕と、名前が重ならない）。本文の描画（図・数式）はないので、すぐ押せる。
import { FileCode } from 'lucide-react';
import { useRef, useState } from 'react';
import { ExportError, exportHtml, exportStandaloneHtml, formatSize } from '../doc/export/exportPage';
import { htmlFileName, saveBlob, standaloneFileName } from '../lib/download';
import { HTML_SAVE_FAILED } from '../lib/messages';
import type { View } from '../lib/view';
import { useDoc } from '../store/doc';
import { toast, useUi } from '../store/ui';
import type { SaveSource } from './SaveMarkdown';

export function SaveHtml({ view, source }: { view: View; source: SaveSource }) {
  const comparing = useUi((s) => s.compare !== null);
  // 本文の描画（図・数式）が終わった：描き終えた DocModel が、いまのページ・版のもの（完全な HTML のページは、描く図・数式がない：いつも true）
  const isPage = view.pages[view.page]?.kind === 'html';
  const rendered = useDoc((s) => isPage || s.model?.key === view.key);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  if (comparing) return null;
  const { slug, page, version } = view;
  const { markdown, failed } = source;
  const name = isPage ? standaloneFileName(slug, page, version) : htmlFileName(slug, page, version);
  const wait = busy
    ? 'HTML を作成しています'
    : markdown === undefined
      ? failed
        ? '本文を取得できないため、保存できません'
        : '本文を読み込み中です'
      : !rendered
        ? '本文を描画中です。終わると、押せます'
        : null;
  const disabled = markdown === undefined || !rendered || busy;
  const title =
    wait ??
    (isPage
      ? `HTML を保存：ページそのものを、ふつうのウェブページとして保存します。資料のスクリプトは、その文書の中で動きます（外への通信・外部の読み込みは止めますが、ページの移動・ポップアップ・ブラウザの保存領域は、止められません）。いま見ている版（v${version}）を保存します（コメントは含みません）`
      : `HTML を保存：このページの、いま見ている版（v${version}）を、${name} として保存します（1 つで完結する HTML。コメントは含みません）`);

  const save = async (md: string): Promise<void> => {
    running.current = true;
    setBusy(true);
    try {
      const { blob, failed: lost } = isPage ? exportStandaloneHtml(view, md) : await exportHtml(view, md);
      saveBlob(name, blob);
      const lostAny = [...lost.images, ...lost.frames];
      toast(
        lostAny.length
          ? `HTML を保存しました（${formatSize(blob.size)}）。読み込めなかったものは、文字に置き換えました：${lostAny.join('、')}`
          : `HTML を保存しました（${formatSize(blob.size)}）`,
        lostAny.length > 0,
      );
    } catch (e) {
      toast(e instanceof ExportError ? e.message : HTML_SAVE_FAILED, true);
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      id="btn-save-html"
      className="iconbtn"
      title={title}
      aria-label="HTML を保存"
      aria-busy={busy || undefined}
      disabled={disabled}
      onClick={() => {
        if (markdown === undefined || running.current) return;
        void save(markdown);
      }}
    >
      <FileCode aria-hidden="true" focusable="false" />
    </button>
  );
}
