// 「データのページ」（フロー・ボード）の保存ボタンの組：「…（JSON）を保存」（`jsonId`）と「HTML を保存」（`btn-save-html`）。`SaveFlow.tsx`・`SaveBoard.tsx` が、種類ごとの定数（`SaveDataSpec`）を渡す。
// 見た目・置き場は `SaveMarkdown.tsx`・`SaveHtml.tsx` と同じ（アイコンだけの `iconbtn`・並べて比べる画面では出さない）。本文が届くまで・作っている間は、押せない（理由は `title`）。成功のトーストは、HTML だけ（大きさを知らせる）。失敗は、エラーのトースト。
import { Download, FileCode } from 'lucide-react';
import { htmlFileName, saveBlob } from '../lib/download';
import { saveFailed, saveSourceWait } from '../lib/messages';
import type { View } from '../lib/view';
import { toast, useUi } from '../store/ui';
import { type SaveSource, useSaveRun } from './exportButton';

/** 種類（フロー・ボード）ごとに違うもの：ID・文言・ファイル名・書き出し */
export interface SaveDataSpec {
  /** 原本（JSON）のボタンの ID */
  jsonId: 'btn-save-flow' | 'btn-save-board';
  jsonLabel: string;
  jsonTitle: (version: number, name: string) => string;
  jsonFileName: (slug: string, page: string, version: number) => string;
  htmlLabel: string;
  htmlTitle: (version: number, name: string) => string;
  /** 作れなかったときのエラーのトーストの頭 */
  htmlFailed: string;
  /** 動く 1 枚の HTML を作る。`saved`：成功のトースト（大きさ・含めなかったものの知らせ） */
  exportHtml: (
    src: string,
    meta: { title: string; version: number },
    view: View,
  ) => Promise<{ blob: Blob; saved: { text: string; warn: boolean } }>;
}

export function SaveDataPage({ spec, view, source }: { spec: SaveDataSpec; view: View; source: SaveSource }) {
  const comparing = useUi((s) => s.compare !== null);
  const { busy, run } = useSaveRun();
  if (comparing) return null;
  const { slug, page, version } = view;
  const { text, failed } = source;
  const jsonName = spec.jsonFileName(slug, page, version);
  const htmlName = htmlFileName(slug, page, version);
  const wait = text === undefined ? saveSourceWait(failed) : null;

  const saveHtml = (src: string): Promise<void> =>
    run(async () => {
      const { blob, saved } = await spec.exportHtml(src, { title: view.pages[page]?.title ?? slug, version }, view);
      saveBlob(htmlName, blob);
      toast(saved.text, saved.warn);
    }, spec.htmlFailed);

  return (
    <>
      <button
        type="button"
        id={spec.jsonId}
        className="iconbtn"
        title={wait ?? spec.jsonTitle(version, jsonName)}
        aria-label={spec.jsonLabel}
        disabled={text === undefined}
        onClick={() => {
          if (text === undefined) return;
          try {
            saveBlob(jsonName, new Blob([text], { type: 'application/json;charset=utf-8' }));
          } catch {
            toast(saveFailed(spec.jsonLabel), true);
          }
        }}
      >
        <Download aria-hidden="true" focusable="false" />
      </button>
      <button
        type="button"
        id="btn-save-html"
        className="iconbtn"
        title={busy ? 'HTML を作成しています' : (wait ?? spec.htmlTitle(version, htmlName))}
        aria-label={spec.htmlLabel}
        aria-busy={busy || undefined}
        disabled={text === undefined || busy}
        onClick={() => {
          if (text === undefined) return;
          void saveHtml(text);
        }}
      >
        <FileCode aria-hidden="true" focusable="false" />
      </button>
    </>
  );
}
