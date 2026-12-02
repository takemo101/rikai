// SKILL.md の eval のケース（作り物の資料とコメントだけ）。
import type { EvalCase } from '../types';
import { check } from './check';
import { childPage } from './child-page';
import { correction } from './correction';
import { explain } from './explain';
import { frameRange } from './frame-range';
import { htmlCreate } from './html-create';
import { htmlKeepMd } from './html-keep-md';
import { htmlRevise } from './html-revise';
import { injection } from './injection';
import { multiThreads } from './multi-threads';
import { rounds } from './rounds';
import { showMe } from './show-me';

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
];
