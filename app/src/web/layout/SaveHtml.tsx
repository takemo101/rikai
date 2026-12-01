// 「HTML を保存」（上のバー `#top`。「Markdown を保存」の隣）：いま見ているページ・版を、1 つで完結する HTML ファイルとして保存する（rikai がなくても、ブラウザで開くだけで読める）。
// ブラウザの中で作る（`doc/export/`：新しい経路・API・`.rikai/` の変更はない）。含めるもの：本文・画像（`data:`）・図・数式・実行できる枠（隔離したまま）。含めないもの：コメント・番号・範囲の枠・強調・差分の印。
// 見た目・置き場は、`SaveMarkdown.tsx` と同じ（アイコンだけの `iconbtn`・並べて比べる画面では出さない）。押せない間は、`disabled`（理由は `title`）：本文が届くまで・本文の描画（図・数式）が終わるまで・作っている間。
// 成功のトーストは、出す（大きなファイルになりうる：大きさを知らせる）。画像・枠を書き出せなかったときは、同じトーストで、名前を知らせる（文書では、代わりの文字）。失敗は、エラーのトースト（成功に見せない）。
// **完全な HTML のページ**（`pages[page].kind` が `html`）：書き出しかたが 2 つあるので、ボタンは**小さなメニュー**（`SaveHtmlMenu`）になる（ボタンを増やさない：上のバーは狭い）。
//   - **隔離した枠で保存**（既定・安全）：ページ全体を、隔離した枠（`sandbox="allow-scripts"`・`srcdoc`・CSP の `<meta>`）のまま包んだ文書（`exportPageHtml`）。ファイル名は `…-export.html`。
//   - **ページそのものを保存**（共有向け）：枠なしの、ふつうのウェブページ（`exportStandaloneHtml`）。資料の JavaScript が、書き出した文書と同じ文書の中で動く（通信・外部の読み込みは、CSP が止める）。ファイル名は `…-page.html`。
//   どちらも、元のソースの保存（`SaveMarkdown.tsx` の「HTML のソースを保存」：`vN.html`・加工なし）と、名前が重ならない。本文の描画（図・数式）はないので、すぐ押せる。
// メニューの動き（`ViewMenu.tsx` と同じ流儀：開閉のボタン〔`aria-expanded`〕＋ポップオーバー）：開くと、最初の項目（既定の安全側）へ焦点・Esc で閉じて、ボタンへ焦点を戻す（変換中の Esc は、変換の取り消し）・外を押す／Tab で外へ出る、で閉じる・項目は、ふつうのボタン（Tab・Enter・Space）。
// 新しいキーボードショートカットは、作らない。
import { FileCode } from 'lucide-react';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { ExportError, exportHtml, exportPageHtml, exportStandaloneHtml, formatSize } from '../doc/export/exportPage';
import { htmlFileName, pageExportFileName, saveBlob, standaloneFileName } from '../lib/download';
import { isImeKey } from '../lib/keys';
import { HTML_SAVE_FAILED } from '../lib/messages';
import type { View } from '../lib/view';
import { useDoc } from '../store/doc';
import { toast, useUi } from '../store/ui';
import type { SaveSource } from './SaveMarkdown';

/** HTML のページの、書き出しかた：`frame`＝隔離した枠で包む（既定）・`page`＝ページそのもの（枠なし） */
type PageExport = 'frame' | 'page';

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
  const name = isPage ? pageExportFileName(slug, page, version) : htmlFileName(slug, page, version);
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

  const save = async (md: string, how: PageExport): Promise<void> => {
    running.current = true;
    setBusy(true);
    try {
      const fileName = how === 'page' ? standaloneFileName(slug, page, version) : name;
      const { blob, failed: lost } = !isPage
        ? await exportHtml(view, md)
        : how === 'page'
          ? exportStandaloneHtml(view, md)
          : await exportPageHtml(view, md);
      saveBlob(fileName, blob);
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
  const run = (how: PageExport): void => {
    if (markdown === undefined || running.current) return;
    void save(markdown, how);
  };

  if (isPage)
    return (
      <SaveHtmlMenu
        slug={slug}
        page={page}
        version={version}
        disabled={disabled}
        busy={busy}
        title={
          wait ??
          `HTML を保存：書き出しかたを選びます（隔離した枠＝既定・安全／ページそのもの＝共有向け）。いま見ている版（v${version}）を保存します（コメントは含みません）`
        }
        onPick={run}
      />
    );
  const title =
    wait ??
    `HTML を保存：このページの、いま見ている版（v${version}）を、${name} として保存します（1 つで完結する HTML。コメントは含みません）`;
  return (
    <button
      type="button"
      id="btn-save-html"
      className="iconbtn"
      title={title}
      aria-label="HTML を保存"
      aria-busy={busy || undefined}
      disabled={disabled}
      onClick={() => run('frame')}
    >
      <FileCode aria-hidden="true" focusable="false" />
    </button>
  );
}

/**
 * HTML のページの「HTML を保存」：開閉のボタン（`#btn-save-html`：名前は「HTML を保存」のまま）と、2 つの項目のポップオーバー。項目は、**名前と説明で区別**する
 * （「HTML のソースを保存」〔元の HTML〕・「隔離した枠で保存」・「ページそのものを保存」の 3 つが、並んで混乱しないように）。説明に、できること・できないことを書く（共有する人が、知って選べるように）
 */
function SaveHtmlMenu(p: {
  slug: string;
  page: string;
  version: number;
  disabled: boolean;
  busy: boolean;
  title: string;
  onPick(how: PageExport): void;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLFieldSetElement>(null);
  const id = useId();

  // 作っている間・押せなくなったら、閉じる
  useEffect(() => {
    if (p.disabled) setOpen(false);
  }, [p.disabled]);
  // 開いたら、最初の項目（既定の、安全な書き出し）へ
  useEffect(() => {
    if (open) pop.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, [open]);
  // 外を押したら閉じる（焦点は、押した先のまま）
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent): void => {
      if (e.target instanceof Node && !wrap.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [open]);

  const close = (refocus: boolean): void => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLSpanElement>): void => {
    if (!open || e.key !== 'Escape' || isImeKey(e.nativeEvent)) return; // 変換中の Esc は、変換の取り消し
    e.stopPropagation(); // 画面の、ほかの Esc（選択・入力欄の取り消し）へ、渡さない
    close(true);
  };
  const pick = (how: PageExport): void => {
    close(true);
    p.onPick(how);
  };

  const frameName = pageExportFileName(p.slug, p.page, p.version);
  const pageName = standaloneFileName(p.slug, p.page, p.version);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc・Tab で外へ出たときに閉じる、ポップオーバー全体の受け皿（操作の部品は、中のボタン）
    <span
      id="save-html-menu"
      ref={wrap}
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (open && e.relatedTarget instanceof Node && !wrap.current?.contains(e.relatedTarget)) setOpen(false); // Tab で外へ
      }}
    >
      <button
        id="btn-save-html"
        ref={button}
        type="button"
        className="iconbtn"
        title={p.title}
        aria-label="HTML を保存"
        aria-expanded={open}
        aria-controls={`${id}-pop`}
        aria-busy={p.busy || undefined}
        disabled={p.disabled}
        onClick={() => setOpen((o) => !o)}
      >
        <FileCode aria-hidden="true" focusable="false" />
      </button>
      {open ? (
        <fieldset id={`${id}-pop`} ref={pop} className="savepop" aria-label="書き出しかた">
          <button
            type="button"
            id="btn-save-html-frame"
            className="saveopt"
            title={`${frameName} として保存します（資料のスクリプトは、隔離した枠の中で動きます）`}
            onClick={() => pick('frame')}
          >
            <span className="saveopt-t">
              隔離した枠で保存<span className="saveopt-tag">既定・安全</span>
            </span>
            <span className="saveopt-d">
              ページを、隔離した枠に入れて保存します。資料のスクリプトは、書き出した文書の外に出られません。枠の中に収まるので、ページ自身の全画面のレイアウト（画面いっぱいのスライドなど）は、崩れることがあります。
            </span>
          </button>
          <button
            type="button"
            id="btn-save-html-page"
            className="saveopt"
            title={`${pageName} として保存します（枠なし：資料のスクリプトは、この文書の中で、隔離されずに動きます）`}
            onClick={() => pick('page')}
          >
            <span className="saveopt-t">
              ページそのものを保存<span className="saveopt-tag">共有向け</span>
            </span>
            <span className="saveopt-d">
              枠なしの、ふつうのウェブページとして保存します。全画面・ページ自身のレイアウトで開きます。資料のスクリプトは、その文書の中で動きます（外への通信・外部の読み込みは止めますが、ページの移動・ポップアップ・先読みの一部・ブラウザの保存領域は、止められません）。
            </span>
          </button>
        </fieldset>
      ) : null}
    </span>
  );
}
