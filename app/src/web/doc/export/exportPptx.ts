// 「PowerPoint で保存」（F75）の本体：いま見ている版のスライドを、**1 枚ずつ順に**（同時に 1 つ）枠に撮らせて（1920×1080 の PNG）、`pptx.ts` で .pptx にする。`text: true`（「文字を編集できる」：試験的）のときは、文字を透明にして撮らせ、文字の実行（`runs`：表示上の 1 行ごと）も受けて、テキストボックスにする。ブラウザの中で完結する（新しい経路・API・`.rikai/` の変更はない）。
// 撮り方は、`htmlpage/slideThumbs.ts` の `capture`（`SlideCapture` として、呼ぶ側が渡す：この関数は、枠・ストアを知らない）。1 枚は 10 秒で時間切れ・結果の検査（形・上限・別のスライド・寸法）は、そちら。
// **撮れなかったスライドが 1 枚でもあれば、ファイルを作らず、`ExportError`**（番号と題を言う：部分的なファイルを、成功に見せない）。要素が多すぎる・撮影に失敗・読めない PNG は、速く失敗するので、残りも撮って、**撮れなかったものを、すべて**言う。
// 時間切れ・撮っている間の資料の変更・枠が閉じた（作り直された）は、枠の側の問題なので、そこで止める。中止（`signal`）は、`ExportCancelled`（利用者の操作：エラーのトーストにしない）。
// 上限：スライド数 `PPTX_SLIDES_MAX`（200）・全体のファイルの大きさ `MAX_BYTES`（HTML の書き出しと同じ 50 MB：画像を足すたびに見て、超えたら、撮るのをやめる）。進み具合は `onProgress(いま撮っている番号〔1 始まり〕, 全体)`。
import {
  type CaptureResult,
  SLIDE_RUNS_CHARS,
  SLIDE_RUNS_MAX,
  SLIDE_THUMB_NODES,
  type SlideItem,
  type SlideThumbSize,
} from '../../../shared/slides';
import { pptxFileName } from '../../lib/download';
import type { View } from '../../lib/view';
import { ExportError, formatSize, MAX_BYTES } from './exportPage';
import { buildPptx, PPTX_MIME, PPTX_SLIDES_MAX, type PptxSlide } from './pptx';

/** 利用者が、やめた（`AbortSignal`）：エラーではない */
export class ExportCancelled extends Error {
  constructor() {
    super('PowerPoint の保存を、やめました');
    this.name = 'ExportCancelled';
  }
}

/** 1 枚を撮る（`createSlideThumbs().capture` と同じ形） */
/** `text`：文字の実行（`runs`）も撮る（「文字を編集できる」方式。画像は、文字を透明にして撮る） */
export type SlideCapture = (index: number, id: string, signal?: AbortSignal, text?: boolean) => Promise<CaptureResult>;

export interface PptxSource {
  /** いまの一覧（`store/slides.ts` の `items`：検査済み） */
  items: readonly SlideItem[];
  /** 各スライドの本文の文字（`items` と同じ並び：代替テキスト） */
  bodies: readonly string[];
  capture: SlideCapture;
}

export interface PptxOptions {
  /** 「文字を編集できる」方式（ハイブリッド：試験的）：文字は、画像でなく、テキストボックスにする（既定：画像のみ） */
  text?: boolean;
  signal?: AbortSignal;
  /** いま撮っているスライドの番号（1 始まり）と、全体の枚数 */
  onProgress?: (current: number, total: number) => void;
  /** 保存時刻（試験用。既定：いま） */
  now?: () => Date;
}

type Reason = Extract<CaptureResult, { ok: false }>['reason'];
interface Miss {
  n: number;
  title: string;
  reason: Reason;
}

/** 撮れなかった理由を、1 文にする（同じ理由は、1 回だけ） */
const HINT: Record<Reason, string> = {
  unavailable: `要素の数が多すぎる（${SLIDE_THUMB_NODES} 個を超える）・文字が多すぎる（「文字を編集できる」のとき：${SLIDE_RUNS_MAX} 行・${SLIDE_RUNS_CHARS.toLocaleString('en-US')} 字を超える）などで、画像にできませんでした`,
  timeout: '時間内に撮れませんでした（1 枚 10 秒まで）',
  invalid: '撮った画像を、受け取れませんでした',
  changed: '撮っている間に、資料の内容が変わりました',
  closed: 'スライドの表示が、閉じられました',
  aborted: '',
};
/** 止めて、利用者に、もう一度を勧める理由（資料・枠の側の変化：続けても、意味がない） */
const STOP: Record<Reason, boolean> = {
  unavailable: false,
  timeout: true,
  invalid: false,
  changed: true,
  closed: true,
  aborted: false,
};

/** 撮れなかったスライドの案内（番号と題。5 つまで：多いときは「ほか n 枚」）。ファイルは、作っていない */
function missMessage(misses: readonly Miss[]): string {
  const list = misses
    .slice(0, 5)
    .map((m) => `${m.n}「${m.title}」`)
    .join('、');
  const more = misses.length > 5 ? `、ほか ${misses.length - 5} 枚` : '';
  const hints = [...new Set(misses.map((m) => HINT[m.reason]))].join('。');
  const stopped = misses.some((m) => STOP[m.reason]);
  const after = stopped ? '。もう一度、押してください' : '';
  return `PowerPoint を保存できませんでした。画像にできなかったスライド：${list}${more}。${hints}${after}`;
}

/** `data:image/png;base64,…` の本体を、バイト列にする（`capture` が、形を検査済み） */
function pngBytes(dataUrl: string): Uint8Array {
  const bin = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** 資料の題：トピックの題（Markdown でないページは、ページの題を足す）。`docProps/core.xml` の `dc:title` */
export function deckTitle(view: Pick<View, 'topic' | 'page' | 'pages' | 'slug'>): string {
  const topic = view.topic.meta.title || view.slug;
  const page = view.page === 'root' ? '' : (view.pages[view.page]?.title ?? '');
  return page ? `${topic} / ${page}` : topic;
}

export interface PptxResult {
  blob: Blob;
  /** ダウンロードの名前（`<トピック>-<ページ>-v<版>.pptx`） */
  name: string;
  /** 入れたスライドの枚数・解説（ノート）の数 */
  slides: number;
  notes: number;
  /** 文字を編集できる方式か・入れたテキストボックス（行）の数（画像のみは 0） */
  text: boolean;
  lines: number;
}

/** 撮る大きさ：フルサイズ（1920×1080）。`slideThumbs.ts` が、この大きさで検査する */
export const PPTX_CAPTURE_SIZE: SlideThumbSize = 'full';

/**
 * いま見ている版（`view`）のスライド（`src`）を、PowerPoint のファイルにする。
 * 失敗（撮れない・上限・検査）は `ExportError`（そのまま見せてよい文言）・中止は `ExportCancelled`。それ以外の失敗（`RangeError` など）は、そのまま投げる（呼ぶ側が、一般の文言にする）
 */
export async function exportPptx(view: View, src: PptxSource, opts: PptxOptions = {}): Promise<PptxResult> {
  const { items, bodies, capture } = src;
  const total = items.length;
  if (total === 0) throw new ExportError('スライドがありません');
  if (total > PPTX_SLIDES_MAX) throw new ExportError(`スライドが多すぎます（${PPTX_SLIDES_MAX} 枚まで）`);
  const text = opts.text === true;
  const done: PptxSlide[] = [];
  const misses: Miss[] = [];
  let bytes = 0;
  for (let i = 0; i < total; i++) {
    if (opts.signal?.aborted) throw new ExportCancelled();
    const item = items[i] as SlideItem;
    opts.onProgress?.(i + 1, total);
    const r = await capture(i, item.id, opts.signal, text);
    if (!r.ok && r.reason === 'aborted') throw new ExportCancelled();
    if (!r.ok) {
      misses.push({ n: i + 1, title: item.title || `スライド ${i + 1}`, reason: r.reason });
      if (STOP[r.reason]) break;
      continue;
    }
    if (text && !r.runs) {
      misses.push({ n: i + 1, title: item.title || `スライド ${i + 1}`, reason: 'invalid' }); // 文字の実行が付いていない：受け取らない
      continue;
    }
    const png = pngBytes(r.png);
    bytes += png.length;
    if (bytes > MAX_BYTES)
      throw new ExportError(
        `PowerPoint のファイルが大きすぎます（${MAX_BYTES / 1024 / 1024} MB の上限）。スライドの画像（${formatSize(bytes)} まで撮りました）を、減らしてください`,
      );
    done.push({ title: item.title, note: item.note, body: bodies[i] ?? '', png, ...(text ? { runs: r.runs } : {}) });
  }
  if (opts.signal?.aborted) throw new ExportCancelled();
  if (misses.length) throw new ExportError(missMessage(misses));
  const file = buildPptx({ title: deckTitle(view), now: (opts.now ?? (() => new Date()))() }, done);
  const blob = new Blob([file], { type: PPTX_MIME });
  if (blob.size > MAX_BYTES)
    throw new ExportError(
      `PowerPoint のファイルが大きすぎます（${MAX_BYTES / 1024 / 1024} MB の上限）。スライドの画像を減らしてください`,
    );
  return {
    blob,
    name: pptxFileName(view.slug, view.page, view.version),
    slides: done.length,
    notes: done.filter((s) => s.note.trim()).length,
    text,
    lines: done.reduce((n, s) => n + (s.runs?.length ?? 0), 0),
  };
}
