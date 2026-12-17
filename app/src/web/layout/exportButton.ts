// 保存系のボタンの、共有の型とフック。「PowerPoint で保存」（`SavePptx.tsx`）・「PDF で保存」（`SavePdf.tsx`）は、上のバーと、狭い窓の「表示」のメニュー（`ViewMenu.tsx`）の 2 か所に出る：
// どちらも、ここで作った 1 つの `ExportButton` を、`TopBar.tsx` が 1 回だけ作って渡す（購読を 2 重にしない）。始め方・成功・失敗は `pptxSave.ts`・`pdfSave.ts`。

import { useRef, useState } from 'react';
import { exportFailureMessage } from '../doc/export/exportCommon';
import type { View } from '../lib/view';
import { usePdfSave } from '../store/pdfSave';
import { usePptxSave } from '../store/pptxSave';
import { useSlides } from '../store/slides';
import { toast, useUi } from '../store/ui';
import { startPdfSave } from './pdfSave';
import { canSavePptx, startPptxSave } from './pptxSave';

/** 「Markdown を保存」「HTML を保存」「フロー・ボード（JSON）を保存」が使う、いま見ているページ・版の本文 */
export interface SaveSource {
  /** いま見ているページ・版の本文：Markdown のページは Markdown、HTML のページは HTML のソース（届くまで undefined。空の本文は ''：空のファイルとして、保存できる） */
  text: string | undefined;
  /** 本文の取得に失敗している */
  failed: boolean;
}

/** 保存ボタン 1 つぶんの、出すか・押せるか・押したときの動作 */
export interface ExportButton {
  /** ボタンを出すか */
  show: boolean;
  /** 作っている最中（押せない） */
  running: boolean;
  /** 結果の画面が出るのを待っている（`aria-busy`）。なければ、`running` が `aria-busy` を決める */
  building?: boolean;
  title: string;
  start: () => void;
}

/**
 * 「HTML を保存」の実行（`SaveHtml`・`SaveDataPage`：フロー・ボード）：`busy`（描画に使う）と、押し直しを止める `running`（同じ描画の中で 2 度押されても、1 回だけ）。
 * `run`：`task` を作って保存し、失敗は `failedMessage` つきのエラーのトーストにする（成功のトーストは `task` が出す）。
 */
export function useSaveRun(): {
  busy: boolean;
  run: (task: () => Promise<void>, failedMessage: string) => Promise<void>;
} {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = async (task: () => Promise<void>, failedMessage: string): Promise<void> => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await task();
    } catch (e) {
      toast(exportFailureMessage(e, failedMessage), true);
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { busy, run };
}

/** `aria-busy` の値：待ち（`building`）を別に持つボタンはそれ・持たないボタンは `running` */
export const busyOf = (b: Pick<ExportButton, 'running' | 'building'>): true | undefined =>
  (b.building ?? b.running) || undefined;

const PPTX_READY_TITLE =
  'いま見ている版のスライドを、PowerPoint のファイルとして保存します（文字は編集できます（図は画像です）。書体が入っていない環境では、位置や折り返しがずれることがあります。解説は、発表者ノートに入ります。コメントは含みません）';

const PDF_READY_TITLE =
  'いま見ている版のスライドを、PDF として保存します。ブラウザの印刷の画面が開くので、送信先を「PDF に保存」にしてください（1 スライドが 1 ページ。文字は選べます。コメントは含みません）';

/** このページ・版で、「PowerPoint で保存」を出すか（`show`：枠が出ていて、一覧が届いている・比べる画面でない）・作っている最中か・押したときの動作 */
export function usePptxButton(view: View | null): ExportButton {
  const comparing = useUi((s) => s.compare !== null);
  const key = view?.key ?? null;
  const show = useSlides((s) => key !== null && s.key === key && s.ready && s.capture !== null && s.items.length > 0);
  const running = usePptxSave((s) => s.run !== null);
  return {
    show: show && !comparing,
    running,
    title: running ? 'PowerPoint のファイルを作成しています' : PPTX_READY_TITLE,
    start: () => {
      if (view && canSavePptx(view)) startPptxSave(view);
    },
  };
}

/** このページ・版で、「PDF で保存」を出すか（`show`：スライドのあるページ〔`deck`：`useDeckPage`〕で、比べる画面でない）・印刷の枠を作っている最中か・押したときの動作。`text`：いま見ている版の HTML のソース */
export function usePdfButton(view: View | null, text: string | undefined, deck: boolean): ExportButton {
  const comparing = useUi((s) => s.compare !== null);
  const phase = usePdfSave((s) => s.run?.phase ?? null);
  return {
    show: deck && !comparing,
    running: phase !== null,
    building: phase === 'building',
    title:
      phase === null
        ? PDF_READY_TITLE
        : phase === 'building'
          ? '印刷の画面を準備しています'
          : '印刷の画面を開いています',
    start: () => {
      if (view && text !== undefined) startPdfSave(view, text);
    },
  };
}
