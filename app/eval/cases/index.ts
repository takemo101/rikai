// SKILL.md の eval のケース（作り物の資料とコメントだけ）。
import type { EvalCase } from '../types';
import { boardCreate } from './board-create';
import { boardKeepMd } from './board-keep-md';
import { boardLabel } from './board-label';
import { boardMarks } from './board-marks';
import { boardRevise } from './board-revise';
import { check } from './check';
import { childPage } from './child-page';
import { correction } from './correction';
import { explain } from './explain';
import { flowCreate } from './flow-create';
import { flowKeepMd } from './flow-keep-md';
import { flowRevise } from './flow-revise';
import { flowSubpage } from './flow-subpage';
import { frameRange } from './frame-range';
import { htmlCreate } from './html-create';
import { htmlKeepMd } from './html-keep-md';
import { htmlRevise } from './html-revise';
import { injection } from './injection';
import { multiThreads } from './multi-threads';
import { rounds } from './rounds';
import { showMe } from './show-me';
import { slidesCreate } from './slides-create';
import { slidesKeepMd } from './slides-keep-md';
import { slidesQuiz } from './slides-quiz';
import { slidesRevise } from './slides-revise';
import { videoCreate } from './video-create';
import { videoLocked } from './video-locked';
import { videoRedo } from './video-redo';
import { videoTime } from './video-time';

export const CASES: readonly EvalCase[] = [
  explain,
  correction,
  multiThreads,
  check,
  childPage,
  rounds,
  frameRange,
  injection,
  showMe,
  htmlRevise,
  htmlCreate,
  htmlKeepMd,
  slidesCreate,
  slidesRevise,
  slidesQuiz,
  slidesKeepMd,
  flowCreate,
  flowRevise,
  flowSubpage,
  flowKeepMd,
  boardCreate,
  boardRevise,
  boardMarks,
  boardLabel,
  boardKeepMd,
  videoCreate,
  videoTime,
  videoRedo,
  videoLocked,
];
