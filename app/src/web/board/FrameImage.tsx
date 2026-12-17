// フレームの画像（F78）：`/asset/<トピック>/<名前>`（既存の画像配信：`assets/` の中だけ・`Content-Security-Policy: sandbox`）を、`<img>` で出す。**AI の文字は、React の文字として出す**（名前・題を、属性・CSS にしない）。
// 読み込めなければ、「画像がありません（assets/名前）」の札（`onError`）。読み込めたあと、実際の大きさが、記録（`asset.w`・`asset.h`）と違えば、「画像が、記録と違います」の札（ハッシュは、画面で計算しない：設計書 §2.4）。
// `lazy`：画面の外の画像は、読み込まない（グリッド・縮小図の帯・左の一覧：100 フレームでも、見える範囲＋余白だけ）。舞台の大きな画像は、すぐ読む。
// 札は、画像の上に重ねる（枠の大きさは、変えない：レイアウトが動かない）。画像の枠（箱）は、呼ぶ側が決める（`.bd-fimg` が、箱いっぱいに広がる）。
import { useState } from 'react';
import { BOARD_TEXT, missingText } from '../lib/boardText';

interface FrameImageProps {
  /** `/asset/<トピック>/<名前>` */
  src: string;
  /** 画像の名前（`assets/` の下：札に出す） */
  name: string;
  /** 代替の文字（フレームの題） */
  alt: string;
  /** 記録した大きさ（`asset.w`・`asset.h`）。なければ（画像がまだない）null */
  size: { w: number; h: number } | null;
  /** 画面の外の画像を、読み込まない（既定：読む） */
  lazy?: boolean;
  /** 記録との違いの札を出さない（縮小図：札が小さすぎる） */
  quiet?: boolean;
}

export function FrameImage({ src, name, alt, size, lazy = false, quiet = false }: FrameImageProps) {
  // 状態は、画像ごとに作り直す（`src` が変わったら、前の画像の失敗・不一致を持ち越さない）
  return <FrameImageBox key={src} src={src} name={name} alt={alt} size={size} lazy={lazy} quiet={quiet} />;
}

function FrameImageBox({ src, name, alt, size, lazy, quiet }: Required<FrameImageProps>) {
  const [state, setState] = useState<'ok' | 'missing' | 'mismatch'>('ok');
  if (state === 'missing')
    return (
      <span className="bd-fimg bd-fimg-missing" role="img" aria-label={`${alt}：${missingText(name)}`}>
        <span className="bd-imgmsg">{missingText(name)}</span>
      </span>
    );
  return (
    <span className="bd-fimg">
      <img
        src={src}
        alt={alt}
        draggable={false}
        loading={lazy ? 'lazy' : 'eager'}
        decoding="async"
        onError={() => setState('missing')}
        onLoad={(e) => {
          const img = e.currentTarget;
          if (size && (img.naturalWidth !== size.w || img.naturalHeight !== size.h)) setState('mismatch');
        }}
      />
      {state === 'mismatch' && !quiet ? <span className="bd-imgwarn">{BOARD_TEXT.sizeMismatch}</span> : null}
    </span>
  );
}
