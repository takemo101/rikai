// 詳細の上の帯（F85）：シーンの状態（確認中・作り直し・採用）・テイクの切り替え・固定中の帯。状態とテイクはサーバーに保存する（`frameState`：望む状態の全体）。
// 終了したトピック・過去の版では、押せない（表示だけ）。固定中は、テイクを切り替えられない。
import { Lock } from 'lucide-react';
import type { BoardFrame } from '../../../shared/board';
import { shownSlot, slotsOf } from '../../../shared/boardMedia';
import type { FrameState, FrameStatus } from '../../../shared/types';
import { useMutations } from '../../api/mutations';
import type { View } from '../../lib/view';
import { useBoardSel, verOf } from '../../store/boardSel';
import { picOf, picsOf } from '../compareMath';
import { STATUS_ICON } from '../FrameBadge';
import { takeText } from './playerText';
import { FRAME_STATUS_TEXT, STATUS_TEXT } from './statusText';

const STATUSES: readonly FrameStatus[] = ['review', 'redo', 'adopted'];

export interface StatusBarProps {
  view: View;
  frame: BoardFrame;
  /** 位置（1 から） */
  n: number;
  /** このフレームの、人の状態（なければ「確認中・1 つ目のテイク」） */
  state: FrameState | undefined;
}

export function StatusBar({ view, frame, state }: StatusBarProps) {
  const { frameState } = useMutations();
  const ver = useBoardSel((s) => verOf(s.ver, frame.id));
  const status = state?.status ?? 'review';
  const adopted = status === 'adopted';
  const editable = view.isLatest && !view.readOnly;
  const shown = shownSlot(frame, state);
  const takes = frame.takes ? slotsOf(frame) : [];
  const switchable = takes.length > 0 || (shown.asset?.hist.length ?? 0) > 0;

  const save = (next: FrameStatus, take: string | undefined, media?: string): void => {
    void frameState({
      topic: view.slug,
      page: view.page,
      version: view.version,
      frame: frame.id,
      status: next,
      ...(take === undefined ? {} : { take }),
      ...(media === undefined ? {} : { media }),
    });
  };

  return (
    <div className="vd-status">
      <div className="vd-status-row">
        {takes.length ? (
          // biome-ignore lint/a11y/useSemanticElements: ボタンの組（fieldset は、枠線・余白の、既定の見た目を持つ）
          <span className="bd-vseg" role="group" aria-label={STATUS_TEXT.takes}>
            {takes.map((t) => (
              <button
                type="button"
                key={t.take}
                data-take={t.take}
                aria-pressed={t.take === shown.take}
                disabled={!editable || adopted}
                onClick={() => {
                  if (t.take === shown.take) return;
                  useBoardSel.getState().setVer(frame.id, null); // 版の選びは、テイクごと
                  save(status, t.take);
                }}
              >
                {takeText(t.take as string)}
              </button>
            ))}
          </span>
        ) : null}
        {/* biome-ignore lint/a11y/useSemanticElements: ボタンの組（fieldset は、枠線・余白の、既定の見た目を持つ） */}
        <span className="bd-vseg vd-status-set" role="group" aria-label={STATUS_TEXT.group}>
          {STATUSES.map((s) => {
            const Icon = STATUS_ICON[s];
            return (
              <button
                type="button"
                key={s}
                data-status={s}
                aria-pressed={s === status}
                disabled={!editable}
                onClick={() => {
                  if (s === status) return;
                  // 採用は、見ている版（前の版を表示中なら、その素材）で固定する
                  const media = s === 'adopted' ? picOf(picsOf(frame, state), ver).image : undefined;
                  save(s, state?.take, media);
                }}
              >
                <Icon aria-hidden="true" focusable="false" />
                {FRAME_STATUS_TEXT[s]}
              </button>
            );
          })}
        </span>
      </div>
      {adopted ? (
        <p className="vd-lockbar">
          <Lock aria-hidden="true" focusable="false" />
          {switchable ? STATUS_TEXT.lockedNoSwitch : STATUS_TEXT.locked}
        </p>
      ) : null}
    </div>
  );
}
