import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { queryClient } from './api/queryClient';
import { loadUi } from './lib/storage';
import { applyTheme } from './lib/theme';
import { getView } from './lib/view';
import { applyViewPrefs } from './lib/viewPrefs';
import { bindView } from './store/ui';
// 順序は意図：詳しさが同じ規則の勝ち負けが、読み込みの順で決まる。フローの 3 つとボードの 3 つ（部品が持っていたとき、`App` の部品として先に束ねられていた順）は、`app.css` より前。
// ボードの 3 つは、`.thread .no.unsent`・`.chip.bdchip-older`・`.follow-note.older` のように、`app.css` の既存のクラスへの上書きを持つ：`app.css` の後ろへ動かすと、勝ち負けが変わる
import './board/boardComments.css';
import './board/draw/draw.css';
import './panel/boardPanel.css';
import './flow/flow-comments.css';
import './flow/flow-modal.css';
import './flow/flowdiff.css';
import './styles/app.css';
import './htmlapp/htmlapp.css';
import './htmlpage/htmlpage.css';
import './layout/slide.css';
import './panel/slides.css';
import './layout/slideOverview.css';
import './compare/compare.css';
import './panel/lostdraft.css';
import './flow/flow.css';
import './board/board.css';
import './board/capResizer.css';
import './board/video/player.css';
import './board/video/comment.css';
import './board/video/status.css';
import './board/video/compare.css';
import './board/video/play.css';
import './focus/focus.css';
import './styles/connectors.css';
import './agent/agent.css';
import './chat/chat.css';

// 保存した外観・本文の見え方（F66）は、public/assets/theme-init.js が、<head> で、描く前に付ける（ちらつき〔FOUC〕・描いたあとの幅の跳ねを避ける）。ここで、もう一度付ける（ストアの初期値と一致させる。害はない）。system・既定は、付けない
const saved = loadUi();
applyTheme(saved.theme);
applyViewPrefs(saved.view);

// ストアは、上の層（`api`・`lib/view`）を import しない：見ている版を返す関数を、起動時に結ぶ（入力欄を開く・版を並べて比べるときに使う）
bindView(getView);

const root = document.getElementById('root');
if (!root) throw new Error('#root がありません');
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
