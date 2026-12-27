// 右の欄の一番上のタブ：「コメント N ｜ AI に聞く」（画面の AI の機能があるときだけ出す）
import { useUi } from '../store/ui';

export function PanelTabs({ open }: { open: number }) {
  const tab = useUi((s) => s.panelTab);
  const setTab = useUi((s) => s.setPanelTab);
  return (
    <div className="ptabs" role="tablist" aria-label="右の欄">
      <button type="button" role="tab" aria-selected={tab === 'comments'} onClick={() => setTab('comments')}>
        コメント <span className="n">{open}</span>
      </button>
      <button type="button" role="tab" aria-selected={tab === 'chat'} onClick={() => setTab('chat')}>
        AI に聞く
      </button>
    </div>
  );
}
