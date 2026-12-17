// ボードのコメントの付け先（F78・BD2：`web/board/boardThreads.ts`）：スレッドの付け先を、いまの版のボードから探し直す（`locateThreads`：`same`・`older`〔「v1 への印」〕・`moved`・`review`・`orphan`）／
// フレームごとの札（未解決・未送信・解決済み・あなたの番・「わからない」「わかった」・AI の質問）／画像の上に描く印の一覧（画像の名前ごと）／「このフレーム」の絞り込み／ワンクリックのラベルの押した状態／コメントの対象（`Anchor`）／状態の色。
import { describe, expect, test } from 'vitest';
import type { Board, BoardFrame, BoardHistItem } from '../../src/shared/board';
import type { Anchor, Ask, BoardMark, Message, Thread } from '../../src/shared/types';
import { frameStatus } from '../../src/web/board/boardStatus';
import {
  entriesOf,
  frameAnchor,
  frameTone,
  isAsking,
  isFrameWide,
  labelOf,
  labelThreadOf,
  labelUndoable,
  locateThreads,
  marksOf,
  ORDER_STEP,
  orderOf,
  refLabel,
  scopeToFrame,
  threadTone,
} from '../../src/web/board/boardThreads';
import type { BoardFrameMark } from '../../src/web/store/doc';

const hist = (image: string, rev: number): BoardHistItem => ({ image, w: 800, h: 600, sha: '0000000000000001', rev });
const frame = (id: string, title: string, image: string, rev?: number, old: BoardHistItem[] = []): BoardFrame => ({
  id,
  image,
  title,
  ...(rev ? { asset: { w: 800, h: 600, sha: '0123456789abcdef', rev, hist: old } } : {}),
});
const BOARD: Board = {
  aspect: '4:3',
  frames: [
    frame('splash', 'スプラッシュ', 'a.png', 1),
    frame('notify', '通知の許可', 'n2.png', 2, [hist('n1.png', 1)]),
    frame('home', '空のホーム', 'h.png', 1),
  ],
};

const rect: BoardMark = {
  kind: 'rect',
  color: 'red',
  width: 2,
  points: [
    [0.2, 0.2],
    [0.5, 0.4],
  ],
};
const pin: BoardMark = { kind: 'pin', color: 'blue', width: 2, points: [[0.7, 0.7]], text: 'ここ' };

const anchor = (
  id: string,
  image: string,
  over: { title?: string; marks?: BoardMark[]; label?: string } = {},
): Anchor => ({
  blockId: '',
  blockHash: '',
  blockTag: 'figure',
  blockText: '',
  quote: '',
  prefix: '',
  suffix: '',
  label: over.label ?? '',
  board: {
    frame: { id, image, ...(over.title ? { title: over.title } : {}) },
    ...(over.marks ? { marks: over.marks } : {}),
  },
});
const msg = (text: string, over: Partial<Message> = {}): Message => ({
  id: `m-${text}`,
  author: 'user',
  kind: 'comment',
  at: '2026-01-01T00:00:00Z',
  text,
  sent: false,
  ...over,
});
const thread = (id: string, a: Anchor | null, over: Partial<Thread> = {}): Thread => ({
  id,
  page: 'root',
  version: 2,
  anchor: a,
  resolved: false,
  resolveSent: true,
  createdAt: '2026-01-01T00:00:00Z',
  origin: 'user',
  messages: [msg('コメント')],
  ...over,
});

describe('locateThreads：付け先の探し直し（保存しない）', () => {
  test('id が一致：同じ画像は same・新しい画像（older）は、hist にあれば rev（「v1 への印」）、なければ null', () => {
    const out = locateThreads(
      [
        thread('t1', anchor('splash', 'a.png')),
        thread('t2', anchor('notify', 'n2.png')),
        thread('t3', anchor('notify', 'n1.png', { marks: [rect] })),
        thread('t4', anchor('notify', 'gone.png')),
      ],
      'root',
      2,
      BOARD,
    );
    expect(out.get('t1')?.at).toEqual({ frame: 'splash', index: 0, image: 'same', rev: null });
    expect(out.get('t2')?.at).toEqual({ frame: 'notify', index: 1, image: 'same', rev: null });
    expect(out.get('t3')?.at).toEqual({ frame: 'notify', index: 1, image: 'older', rev: 1 }); // v1 への印
    expect(out.get('t4')?.at).toEqual({ frame: 'notify', index: 1, image: 'older', rev: null }); // 前の画像への印（比較はない）
    for (const k of ['t1', 't2', 't3', 't4']) expect(out.get(k)?.follow).toBeNull();
  });

  test('id がない：題がちょうど 1 つ一致なら moved（自動で付け替える）・近い題は review（候補は近い順に 3 つまで・付け替えない）・なければ orphan', () => {
    const out = locateThreads(
      [
        thread('t1', anchor('old-id', 'a.png', { title: '空のホーム' })),
        thread('t2', anchor('old-id2', 'a.png', { title: '通知の許可について' })),
        thread('t3', anchor('old-id3', 'a.png', { title: '全然ちがう題' })),
        thread('t4', anchor('old-id4', 'a.png')), // 手がかりなし
      ],
      'root',
      2,
      BOARD,
    );
    expect(out.get('t1')?.at?.frame).toBe('home');
    expect(out.get('t1')?.follow).toEqual({
      state: 'moved',
      was: '空のホーム',
      candidates: [{ id: 'home', n: 3, title: '空のホーム' }],
    });
    expect(out.get('t2')?.at).toBeNull();
    expect(out.get('t2')?.follow?.state).toBe('review');
    expect(out.get('t2')?.follow?.candidates[0]).toEqual({ id: 'notify', n: 2, title: '通知の許可' });
    expect(out.get('t2')?.order).toBeNull();
    expect(out.get('t3')?.follow).toMatchObject({ state: 'orphan', candidates: [] });
    expect(out.get('t4')?.follow?.state).toBe('orphan');
  });

  test('対象は、anchor.board を持つ、このページの、この版までのスレッドだけ（後の版・別のページ・位置なし・文のコメントは、入れない）', () => {
    const out = locateThreads(
      [
        thread('t1', anchor('splash', 'a.png'), { version: 3 }), // 後の版
        thread('t2', anchor('splash', 'a.png'), { page: 'other' }),
        thread('t3', null),
        thread('t4', { ...anchor('splash', 'a.png'), board: undefined }),
        thread('t5', anchor('splash', 'a.png')),
      ],
      'root',
      2,
      BOARD,
    );
    expect([...out.keys()]).toEqual(['t5']);
  });

  test('order：フレームの位置 × 10 万＋スレッドの作った順（右のパネルが、フレームの順・作った順に並ぶ）', () => {
    const out = locateThreads(
      [
        thread('t10', anchor('home', 'h.png')),
        thread('t2', anchor('home', 'h.png')),
        thread('t1', anchor('splash', 'a.png')),
      ],
      'root',
      2,
      BOARD,
    );
    expect(out.get('t1')?.order).toBe(0 * ORDER_STEP + 1);
    expect(out.get('t2')?.order).toBe(2 * ORDER_STEP + 2);
    expect(out.get('t10')?.order).toBe(2 * ORDER_STEP + 10);
    expect(orderOf(1, 'weird')).toBeLessThan(2 * ORDER_STEP); // t<数> でない ID でも、次のフレームに食い込まない
  });
});

describe('marksOf：フレームごとの札', () => {
  const yours = (t: Thread): boolean => t.id === 'ty';
  const located = (ts: Thread[]) => locateThreads(ts, 'root', 2, BOARD);

  test('未解決の数・そのうち未送信・解決済み・あなたの番・最初に開くスレッド（未解決の最初）', () => {
    const ts = [
      thread('t1', anchor('splash', 'a.png'), { resolved: true, messages: [msg('済み', { sent: true })] }),
      thread('t2', anchor('splash', 'a.png'), { messages: [msg('送った', { sent: true })] }),
      thread('t3', anchor('splash', 'a.png')), // 未送信
      thread('ty', anchor('splash', 'a.png'), { messages: [msg('送った', { sent: true })] }),
    ];
    const m = marksOf(ts, located(ts), yours).get('splash');
    expect(m).toEqual({
      open: 3,
      unsent: 1,
      done: 1,
      yours: true,
      first: 't2',
      confused: false,
      ok: false,
      ask: false,
    });
  });

  test('「わかった」（解決済み）は、数に入れない（ok の印だけ）・「わからない」は、未解決のときだけ confused', () => {
    const ts = [
      thread('t1', anchor('splash', 'a.png'), { resolved: true, messages: [msg('このフレームは、わかりました')] }),
      thread('t2', anchor('home', 'h.png'), { messages: [msg('このフレームが、わかりません')] }),
      thread('t3', anchor('notify', 'n2.png'), { resolved: true, messages: [msg('このフレームが、わかりません')] }),
    ];
    const out = marksOf(ts, located(ts), () => false);
    expect(out.get('splash')).toMatchObject({ ok: true, open: 0, done: 0 });
    expect(out.get('home')).toMatchObject({ confused: true, open: 1 });
    expect(out.get('notify')).toMatchObject({ confused: false, open: 0, done: 1 }); // 解決した「わからない」は、ふつうの解決済みのコメント
  });

  test('画像が新しくなったあとの、古い画像へのラベルは、ok・confused に数えない（コメントとしては数える）', () => {
    const ts = [
      thread('t1', anchor('notify', 'n1.png'), { messages: [msg('このフレームが、わかりません')] }),
      thread('t2', anchor('notify', 'n1.png'), { resolved: true, messages: [msg('このフレームは、わかりました')] }),
    ];
    const m = marksOf(ts, located(ts), () => false).get('notify');
    expect(m).toMatchObject({ confused: false, ok: false, open: 1, done: 1 });
  });

  test('AI の未回答の質問は ask（回答があれば外れる）・付け先が決まらないスレッドは数えない', () => {
    const ask: Ask = {
      type: 'single_choice',
      question: 'どうする？',
      options: [{ id: 'a', label: 'A' }],
      allowOther: false,
    };
    const ts = [
      thread('t1', anchor('home', 'h.png'), {
        origin: 'ai',
        messages: [{ ...msg('質問'), author: 'ai', kind: 'reply', sent: true, ask }],
      }),
      thread('t2', anchor('nowhere', 'x.png', { title: '全然ちがう題' })),
    ];
    const out = marksOf(ts, located(ts), () => false);
    expect(out.get('home')?.ask).toBe(true);
    expect([...out.keys()]).toEqual(['home']);
    expect(isAsking(ts[0] as Thread)).toBe(true);
    expect(isAsking({ ...(ts[0] as Thread), resolved: true })).toBe(false);
    expect(isAsking({ ...(ts[0] as Thread), origin: 'user' })).toBe(false);
  });
});

describe('状態の色・フレームの状態', () => {
  test('threadTone：解決済み＝done・未送信の発言がある＝unsent・それ以外＝sent', () => {
    expect(threadTone(thread('t', null, { resolved: true }))).toBe('done');
    expect(threadTone(thread('t', null))).toBe('unsent');
    expect(threadTone(thread('t', null, { messages: [msg('x', { sent: true })] }))).toBe('sent');
    // 解決済みで、返信（未送信）があっても、解決済みが優先
    expect(threadTone(thread('t', null, { resolved: true, messages: [msg('x')] }))).toBe('done');
  });

  test('frameTone：未解決があれば、未送信を含むとき unsent・なければ sent／未解決がなく解決済みだけなら done／コメントなしは null', () => {
    expect(frameTone({ open: 2, unsent: 1, done: 0 })).toBe('unsent');
    expect(frameTone({ open: 2, unsent: 0, done: 3 })).toBe('sent');
    expect(frameTone({ open: 0, unsent: 0, done: 1 })).toBe('done');
    expect(frameTone({ open: 0, unsent: 0, done: 0 })).toBeNull();
    expect(frameTone(undefined)).toBeNull();
  });

  const m = (over: Partial<BoardFrameMark>): BoardFrameMark => ({
    open: 0,
    unsent: 0,
    done: 0,
    yours: false,
    first: 't',
    confused: false,
    ok: false,
    ask: false,
    ...over,
  });
  test('frameStatus：confused ＞ open（未解決・未回答の質問）＞ ok ＞ done ＞ none', () => {
    expect(frameStatus(undefined)).toBe('none');
    expect(frameStatus(m({}))).toBe('none');
    expect(frameStatus(m({ confused: true, open: 1, ok: true }))).toBe('confused');
    expect(frameStatus(m({ open: 1, ok: true }))).toBe('open');
    expect(frameStatus(m({ ask: true, ok: true }))).toBe('open');
    expect(frameStatus(m({ ok: true, done: 2 }))).toBe('ok');
    expect(frameStatus(m({ done: 1 }))).toBe('done');
  });
});

describe('entriesOf：画像の上に描く印', () => {
  test('印のあるスレッドだけ・画像の名前つき・番号は boardNo（印のある人のコメントの作った順）・AI の印は番号なし', () => {
    const ts = [
      thread('t1', anchor('notify', 'n2.png')), // 印なし：入らない
      thread('t3', anchor('notify', 'n2.png', { marks: [rect] })),
      thread('t2', anchor('notify', 'n1.png', { marks: [pin, rect] }), { resolved: true }),
      thread('t9', anchor('notify', 'n2.png', { marks: [pin] }), { origin: 'ai' }),
    ];
    const loc = locateThreads(ts, 'root', 2, BOARD);
    const out = entriesOf(ts, loc, 'root', (t) => t.id === 't3').get('notify') ?? [];
    expect(out.map((e) => [e.tid, e.image, e.no, e.tone, e.yours])).toEqual([
      ['t3', 'n2.png', 2, 'unsent', true],
      ['t2', 'n1.png', 1, 'done', false],
      ['t9', 'n2.png', null, 'unsent', false],
    ]);
    expect(out[1]?.marks).toHaveLength(2);
  });
});

describe('scopeToFrame：右のパネルの「このフレーム」', () => {
  const at = new Map([
    ['t1', { frame: 'splash', index: 0, image: 'same' as const, rev: null }],
    ['t2', { frame: 'home', index: 2, image: 'same' as const, rev: null }],
  ]);
  const ts = [{ id: 't1' }, { id: 't2' }, { id: 't3' }];
  test('いまのフレームの、付け先が決まったものだけ（付け先がない t3 は「すべて」にだけ）。まだ探していない・フレームがないときは、絞らない', () => {
    expect(scopeToFrame(ts, at, 'splash')).toEqual([{ id: 't1' }]);
    expect(scopeToFrame(ts, at, 'home')).toEqual([{ id: 't2' }]);
    expect(scopeToFrame(ts, undefined, 'splash')).toBe(ts);
    expect(scopeToFrame(ts, at, null)).toBe(ts);
  });
});

describe('ワンクリックのラベル', () => {
  const LABEL = 'このフレームが、わかりません';
  const OK = 'このフレームは、わかりました';
  const wide = (id: string, image: string) => anchor(id, image);

  test('labelOf：人が作った・フレーム全体を指す・最初の発言が、ラベルの文のものだけ。直して文が変わったもの・印つき・AI・文の位置は、ラベルでない', () => {
    expect(labelOf(thread('t', wide('splash', 'a.png'), { messages: [msg(LABEL)] }))).toBe('confused');
    expect(labelOf(thread('t', wide('splash', 'a.png'), { messages: [msg(OK)] }))).toBe('ok');
    expect(labelOf(thread('t', wide('splash', 'a.png'), { messages: [msg(`${LABEL}。理由は…`)] }))).toBeNull();
    expect(labelOf(thread('t', anchor('splash', 'a.png', { marks: [rect] }), { messages: [msg(LABEL)] }))).toBeNull();
    expect(labelOf(thread('t', wide('splash', 'a.png'), { origin: 'ai', messages: [msg(LABEL)] }))).toBeNull();
    expect(
      labelOf(thread('t', { ...wide('splash', 'a.png'), quote: '選んだ文' }, { messages: [msg(LABEL)] })),
    ).toBeNull();
    expect(labelOf(thread('t', wide('splash', 'a.png'), { messages: [msg(LABEL, { author: 'ai' })] }))).toBeNull();
    expect(labelOf(thread('t', null, { messages: [msg(LABEL)] }))).toBeNull();
  });

  test('labelThreadOf：「わからない」は未解決のときだけ・「わかった」は、解決済みでもよい。別の画像のものは、押した状態にしない', () => {
    const conf = thread('t1', wide('home', 'h.png'), { messages: [msg(LABEL)] });
    const confDone = thread('t2', wide('home', 'h.png'), { resolved: true, messages: [msg(LABEL)] });
    const ok = thread('t3', wide('home', 'h.png'), { resolved: true, messages: [msg(OK)] });
    const okOpen = thread('t4', wide('home', 'h.png'), { messages: [msg(OK)] });
    expect(labelThreadOf([conf, confDone], 'confused', 'h.png')?.id).toBe('t1');
    expect(labelThreadOf([confDone], 'confused', 'h.png')).toBeUndefined();
    expect(labelThreadOf([ok], 'ok', 'h.png')?.id).toBe('t3');
    expect(labelThreadOf([okOpen], 'ok', 'h.png')?.id).toBe('t4');
    expect(labelThreadOf([conf, ok], 'confused', 'h2.png')).toBeUndefined(); // 画像が新しくなった：押し直せる
    expect(labelThreadOf([conf], 'ok', 'h.png')).toBeUndefined();
  });

  test('labelUndoable：未送信で、発言が 1 つだけ。送信済み・AI の返信あり・追加の返信ありは、取り消さない', () => {
    expect(labelUndoable(thread('t', null))).toBe(true);
    expect(labelUndoable(thread('t', null, { messages: [msg('x', { sent: true })] }))).toBe(false);
    expect(labelUndoable(thread('t', null, { messages: [msg('x'), msg('y', { id: 'm2' })] }))).toBe(false);
    expect(labelUndoable(thread('t', null, { messages: [{ ...msg('x'), author: 'ai' }] }))).toBe(false);
  });
});

describe('コメントの対象（Anchor）', () => {
  test('frameAnchor：フレーム全体（印なし）。位置は frame.id・image（いまの画像）。題・ラベルは長さを切る。rev は asset があるときだけ', () => {
    const a = frameAnchor(BOARD.frames[1] as BoardFrame, 2);
    expect(a.board).toEqual({ frame: { id: 'notify', image: 'n2.png', n: 2, title: '通知の許可', rev: 2 } });
    expect(a.label).toBe('フレーム 2：通知の許可');
    expect(a).toMatchObject({ quote: '', blockTag: 'figure', blockText: '通知の許可' });
    expect(isFrameWide(a)).toBe(true);
    const noAsset = frameAnchor({ id: 'x', image: 'x.png', title: 'あ'.repeat(200) }, 9);
    expect(noAsset.board?.frame.rev).toBeUndefined();
    expect(Array.from(noAsset.board?.frame.title ?? '')).toHaveLength(120);
    expect(Array.from(noAsset.label)).toHaveLength(120);
  });

  test('isFrameWide：印・文・要素・範囲があれば、フレーム全体ではない', () => {
    expect(isFrameWide(anchor('a', 'a.png'))).toBe(true);
    expect(isFrameWide(anchor('a', 'a.png', { marks: [rect] }))).toBe(false);
    expect(isFrameWide({ ...anchor('a', 'a.png'), quote: 'x' })).toBe(false);
    expect(isFrameWide({ ...anchor('a', 'a.png'), sel: 'p' })).toBe(false);
    expect(isFrameWide({ ...anchor('a', 'a.png'), rect: { x: 0, y: 0, w: 1, h: 1 } })).toBe(false);
    expect(isFrameWide(null)).toBe(false);
  });

  test('refLabel：手がかり（位置・題）から。なければ id', () => {
    expect(refLabel({ frame: { id: 'a', image: 'a.png', n: 3, title: '通知' } })).toBe('フレーム 3：通知');
    expect(refLabel({ frame: { id: 'a', image: 'a.png', title: '通知' } })).toBe('フレーム：通知');
    expect(refLabel({ frame: { id: 'a', image: 'a.png' } })).toBe('フレーム：a');
  });
});
