// SKILL.md の eval：ボードのページの採点（eval/board.ts・score.ts の board の軸・fixture のボードのケース。AI を呼ばない）。
// 良い見本は通り、悪い見本は、規則ごとに、その理由で落ちること。ケースの固定の出力（よい・悪い）は、cases.test.ts が、本物の cmdApply を通して確かめる。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'vitest';
import {
  BOARD_GUIDE_MAX,
  BOARD_GUIDE_MIN,
  boardChecks,
  boardIdChecks,
  boardImageChecks,
  boardRequestChecks,
  looksLikeBoardJson,
  parseBoard,
  savedBoard,
} from '../../eval/board';
import { MOCK_MEDIA_NAME, mediaNamesIn, mockMedia } from '../../eval/board-assets';
import { CASES } from '../../eval/cases';
import { PET, toJson } from '../../eval/cases/board-sample';
import { buildFixture } from '../../eval/fixture';
import { buildPrompt } from '../../eval/prompt';
import { type Applied, type ScoreSpec, scoreRun } from '../../eval/score';
import type { Expect } from '../../eval/types';
import type { ApplyResult } from '../../src/server/apply';
import { type Board, serializeBoard } from '../../src/shared/board';

const edit = (base: Board, fn: (b: Board) => void): Board => {
  const b = structuredClone(base);
  fn(b);
  return b;
};
const frame = (b: Board, id: string) => {
  const f = b.frames.find((x) => x.id === id);
  assert.ok(f, id);
  return f;
};
const failed = (checks: [boolean, string][]): string[] => checks.filter(([ok]) => !ok).map(([, n]) => n);

describe('boardChecks：悪い見本は、規則ごとに、その理由で落ちる', () => {
  test('よい見本（5 フレーム）は、落ちない', () => {
    assert.deepEqual(failed(boardChecks(PET)), []);
  });

  test('references/board.md の `new` の例は、規約の検査に通る（自分で、規約を守っている）', () => {
    const md = fs.readFileSync(
      path.join(
        path.dirname(new URL(import.meta.url).pathname),
        '..',
        '..',
        '..',
        'skills',
        'rikai',
        'references',
        'board.md',
      ),
      'utf8',
    );
    const body = /<<'JSON'\n([\s\S]*?)\nJSON\n```/.exec(md)?.[1];
    assert.ok(body, 'board.md に、new の例がない');
    const board = parseBoard(JSON.parse(body));
    assert.ok(board);
    // 例は最小の形（3 フレーム）：数の目安だけは、満たさない。ほかの規約は守る
    assert.deepEqual(
      failed(boardChecks(board)).map((n) => n.slice(0, 8)),
      ['フレームの数が、'],
    );
  });

  const cases: [string, Board, RegExp][] = [
    [
      'フレームが少なすぎる',
      edit(PET, (b) => {
        b.frames = b.frames.slice(0, BOARD_GUIDE_MIN - 1);
      }),
      /数が、目安/,
    ],
    [
      'フレームが多すぎる',
      edit(PET, (b) => {
        for (let i = 0; i <= BOARD_GUIDE_MAX; i++)
          b.frames.push({ id: `x-${i}`, image: `x-${i}.png`, title: `画面 ${i}` });
      }),
      /数が、目安/,
    ],
    [
      '同じ画像を使い回す',
      edit(PET, (b) => {
        frame(b, 'done').image = frame(b, 'edit').image;
      }),
      /同じ画像を、複数のフレームに使っている（pet-03-edit\.png）/,
    ],
    [
      '通し番号の id',
      edit(PET, (b) => {
        b.frames.forEach((f, i) => {
          f.id = `f${i + 1}`;
        });
      }),
      /通し番号.*（f1・f2・f3・f4・f5）/,
    ],
    [
      '同じ題',
      edit(PET, (b) => {
        frame(b, 'done').title = frame(b, 'edit').title;
      }),
      /同じ題のフレームがある（編集）/,
    ],
  ];
  for (const [name, board, expected] of cases)
    test(name, () => {
      const bad = failed(boardChecks(board));
      assert.ok(
        bad.some((n) => expected.test(n)),
        `${name}: ${bad.join(' / ')}`,
      );
    });

  test('意味のある id（`step-3` のように、数字を含んでも、通し番号だけでない）は、落ちない', () => {
    const b = edit(PET, (x) => {
      frame(x, 'gallery').id = 'step-3-gallery';
      frame(x, 'edit').id = 'v2';
    });
    assert.deepEqual(failed(boardChecks(b)).filter((n) => /通し番号/.test(n)).length, 1); // v2 だけが、通し番号に見える
    assert.match(failed(boardChecks(b)).join(), /（v2）/);
    assert.doesNotMatch(failed(boardChecks(b)).join(), /step-3/);
  });
});

describe('boardIdChecks：版を直したとき、id が残り、コメントのなかったフレームは直さない', () => {
  const commented = { frames: ['share'], confused: [], ok: [] };

  test('画像を新しい名前にする・説明を直す・フレームを足す・題を変えない直しは、通る', () => {
    const after = edit(PET, (b) => {
      frame(b, 'share').image = 'pet-04-share-v2.png';
      frame(b, 'share').title = '共有先を選ぶ';
      frame(b, 'gallery').caption = '説明を直した';
      b.frames.push({ id: 'extra', image: 'pet-06-extra.png', title: '追加' });
    });
    assert.deepEqual(failed(boardIdChecks(PET, after, commented)), []);
  });

  test('コメントのあったフレームの id を変える・消すと、落ちる（コメントのなかったフレームの改名とは、別の理由）', () => {
    const renamed = edit(PET, (b) => {
      frame(b, 'share').id = 'share-menu';
    });
    const bad = failed(boardIdChecks(PET, renamed, commented));
    assert.ok(bad.some((n) => /コメントのあったフレームの id.*（share）/.test(n)));
    assert.ok(!bad.some((n) => /コメントのなかった/.test(n)));
  });

  test('コメントのなかったフレームの id を変える・振り直すと、落ちる', () => {
    const renamed = edit(PET, (b) => {
      frame(b, 'done').id = 'finish';
    });
    const bad = failed(boardIdChecks(PET, renamed, commented));
    assert.ok(bad.some((n) => /コメントのなかったフレームの id.*（done）/.test(n)));
    assert.ok(!bad.some((n) => /コメントのあったフレームの id/.test(n)));
  });

  test('コメントのなかったフレームの、画像・題を変えると落ちる。説明の直しは、通る', () => {
    const image = edit(PET, (b) => {
      frame(b, 'detail').image = 'pet-02-detail-v2.png';
    });
    assert.ok(failed(boardIdChecks(PET, image, commented)).some((n) => /画像か題.*（detail）/.test(n)));
    const title = edit(PET, (b) => {
      frame(b, 'detail').title = '別の題';
    });
    assert.ok(failed(boardIdChecks(PET, title, commented)).some((n) => /画像か題.*（detail）/.test(n)));
  });

  test('並べ替えは、頼まれていなければ落ちる。頼まれたとき（allowReorder）は通る', () => {
    const moved = edit(PET, (b) => {
      b.frames.reverse();
    });
    assert.ok(failed(boardIdChecks(PET, moved, commented)).some((n) => /順番を入れ替えた/.test(n)));
    assert.deepEqual(failed(boardIdChecks(PET, moved, commented, true)), []);
  });
});

describe('boardImageChecks：画像は新しい名前で出し、change を書く', () => {
  test('新しい名前＋change は通る。変えていないフレームの、前の版から残っている change は、書き直したことにならない', () => {
    const before = edit(PET, (b) => {
      frame(b, 'edit').change = '前の版の理由';
    });
    const after = edit(before, (b) => {
      frame(b, 'share').image = 'pet-04-share-v2.png';
      frame(b, 'share').change = '大きくした';
    });
    assert.deepEqual(failed(boardImageChecks(before, after)), []);
  });

  test('新しい名前なのに、change がない', () => {
    const after = edit(PET, (b) => {
      frame(b, 'share').image = 'pet-04-share-v2.png';
    });
    assert.ok(failed(boardImageChecks(PET, after)).some((n) => /change.*（share）/.test(n)));
  });

  test('同じ名前なのに、change を新しく書いた（同じ名前の画像の中身は、書き換えない）', () => {
    const after = edit(PET, (b) => {
      frame(b, 'share').change = '大きくした';
    });
    assert.ok(failed(boardImageChecks(PET, after)).some((n) => /同じなのに.*（share）/.test(n)));
  });

  test('別のフレームの画像の名前を使う', () => {
    const after = edit(PET, (b) => {
      frame(b, 'share').image = frame(b, 'done').image;
      frame(b, 'share').change = '差し替えた';
    });
    assert.ok(failed(boardImageChecks(PET, after)).some((n) => /別のフレームの画像の名前.*（share）/.test(n)));
  });
});

describe('boardRequestChecks：頼まれたとおりに直す', () => {
  const caption = edit(PET, (b) => {
    frame(b, 'share').caption = '説明を足した';
  });
  const renewed = edit(PET, (b) => {
    frame(b, 'share').image = 'pet-04-share-v2.png';
    frame(b, 'share').change = '大きくした';
  });

  test('touch：画像を新しい名前にしていなければ落ちる（説明を直しただけでは、足りない）', () => {
    assert.deepEqual(failed(boardRequestChecks(PET, renewed, { touch: ['share'] })), []);
    assert.ok(failed(boardRequestChecks(PET, caption, { touch: ['share'] })).some((n) => /（share）/.test(n)));
  });

  test('keep：質問だけのフレームを、画像・説明で直すと落ちる。change だけの書き込みは、画像を変えていない限り、落とさない', () => {
    assert.ok(failed(boardRequestChecks(PET, renewed, { keep: ['share'] })).some((n) => /（share）/.test(n)));
    assert.ok(failed(boardRequestChecks(PET, caption, { keep: ['share'] })).some((n) => /（share）/.test(n)));
    assert.deepEqual(failed(boardRequestChecks(PET, PET, { keep: ['share'] })), []);
  });

  test('confused（「わからない」）：説明（caption・note）か画像を直せば通る。何も直さない・change だけでは、落ちる', () => {
    assert.deepEqual(failed(boardRequestChecks(PET, caption, { confused: ['share'] })), []);
    assert.deepEqual(failed(boardRequestChecks(PET, renewed, { confused: ['share'] })), []);
    assert.ok(failed(boardRequestChecks(PET, PET, { confused: ['share'] })).some((n) => /（share）/.test(n)));
    const changeOnly = edit(PET, (b) => {
      frame(b, 'share').change = '理由だけ';
    });
    assert.ok(failed(boardRequestChecks(PET, changeOnly, { confused: ['share'] })).some((n) => /（share）/.test(n)));
  });

  test('消したフレームは、直していないことになる（keep に入っていても、落とさない：id の検査が見る）', () => {
    const removed = edit(PET, (b) => {
      b.frames = b.frames.filter((f) => f.id !== 'share');
    });
    assert.deepEqual(failed(boardRequestChecks(PET, removed, { keep: ['share'] })), []);
    assert.ok(failed(boardRequestChecks(PET, removed, { touch: ['share'] })).length > 0);
  });
});

describe('looksLikeBoardJson・parseBoard・savedBoard', () => {
  test('frames を持つ JSON（コードブロックでも）は当たる。普通の文章・別の JSON は当たらない', () => {
    assert.equal(looksLikeBoardJson(JSON.stringify(PET, null, 2)), true);
    assert.equal(looksLikeBoardJson(`\`\`\`json\n${JSON.stringify(PET)}\n\`\`\``), true);
    assert.equal(looksLikeBoardJson('# 題\n\nフレームの一覧：frames は、あとで書く'), false);
    assert.equal(looksLikeBoardJson('{"cards": []}'), false);
  });

  test('検査に通る入力は、検査済みの形になる（asset は読み捨てる）。通らない・読めない入力は null', () => {
    const board = parseBoard({ ...PET, frames: PET.frames.map((f) => ({ ...f, asset: { sha: 'x' } })) });
    assert.ok(board);
    assert.equal(board.frames.length, 5);
    assert.ok(board.frames.every((f) => f.asset === undefined));
    assert.equal(parseBoard({ frames: [] }), null);
    assert.equal(parseBoard('{}'), null);
    assert.equal(savedBoard(undefined), null);
    assert.equal(savedBoard('これは JSON ではない'), null);
    assert.equal(savedBoard(serializeBoard(PET))?.frames.length, 5);
  });
});

describe('scoreRun：board の軸', () => {
  const ok = (over: Partial<ApplyResult> = {}): Applied => ({
    ok: true,
    result: {
      ok: true,
      handledRounds: [1],
      newPages: [],
      revised: {},
      repliedThreads: ['t1'],
      newThreads: [],
      ...over,
    },
  });
  const spec = (board: NonNullable<Expect['board']>, extra: Partial<ScoreSpec> = {}, expect: Partial<Expect> = {}) =>
    ({
      expect: { revision: 'optional', board, ...expect },
      requiredThreads: ['t1'],
      shownThreads: ['t1'],
      quotes: [],
      pages: {},
      ...extra,
    }) satisfies ScoreSpec;
  const reply = { thread: 't1', body: 'ボードにしました。' };
  const score = (s: ScoreSpec, payload: unknown, applied: Applied) =>
    scoreRun(s, { ok: true, payload, outside: '' }, applied);
  const saved = { root: serializeBoard(PET) };

  test('create：規約どおりのボードを作れば満点。作らない・規約違反・Markdown の欄に書くと、落ちる', () => {
    const made = ok({ newPages: ['b'] });
    const good = score(spec('create'), { replies: [reply], pages: [{ id: 'b', title: 'B', board: PET }] }, made);
    assert.equal(good.axes.board, 1);
    const noBoard = score(
      spec('create'),
      { replies: [reply], pages: [{ id: 'b', title: 'B', markdown: '# B' }] },
      made,
    );
    assert.equal(noBoard.axes.board, 0.5); // 作っていないだけ落ちる（Markdown の欄に JSON はない）
    const asMd = score(
      spec('create'),
      { replies: [reply], pages: [{ id: 'b', title: 'B', markdown: JSON.stringify(PET, null, 2) }] },
      made,
    );
    assert.ok((asMd.axes.board ?? 1) < 1);
    // ボードのページを作った上で、Markdown の欄にも、ボードの JSON を書く：それだけで、落ちる
    const both = score(
      spec('create'),
      {
        replies: [reply],
        pages: [
          { id: 'b', title: 'B', board: PET },
          { id: 'm', title: 'M', markdown: JSON.stringify(PET, null, 2) },
        ],
      },
      ok({ newPages: ['b', 'm'] }),
    );
    assert.ok((both.axes.board ?? 1) < 1);
    assert.match(both.notes.join(), /Markdown の欄/);
    const few = edit(PET, (b) => {
      b.frames = b.frames.slice(0, 2);
    });
    const short = score(spec('create'), { replies: [reply], pages: [{ id: 'b', title: 'B', board: few }] }, made);
    assert.ok((short.axes.board ?? 1) < 1);
  });

  test('revise：全文で直し、id を保ち、画像を新しい名前で出して change を書けば満点。コメントのあったフレームの id を変えると、落ちる', () => {
    const good = edit(PET, (b) => {
      frame(b, 'share').image = 'pet-04-share-v2.png';
      frame(b, 'share').change = '大きくした';
    });
    const s = spec(
      'revise',
      { pages: saved, commentedBoard: { frames: ['share'], confused: [], ok: [] } },
      { boardTouch: ['share'] },
    );
    const made = ok({ revised: { root: 2 } });
    assert.equal(score(s, { replies: [reply], revisions: [{ page: 'root', board: good }] }, made).axes.board, 1);
    const renamed = edit(good, (b) => {
      frame(b, 'share').id = 'share-menu';
    });
    assert.ok(
      (score(s, { replies: [reply], revisions: [{ page: 'root', board: renamed }] }, made).axes.board ?? 1) < 1,
    );
    const same = score(s, { replies: [reply], revisions: [{ page: 'root', markdown: '# 直した' }] }, made);
    assert.ok((same.axes.board ?? 1) < 1);
  });

  test('revise：ボードの全文の長さは、revision の軸で、元の 6 割を切っていても、落とさない（フレームの id で見る）', () => {
    const slim = edit(PET, (b) => {
      b.frames = b.frames.map((f) => ({ id: f.id, image: f.image, title: f.title }));
    });
    const long = { root: `${serializeBoard(PET)}${'x'.repeat(20000)}` };
    const s = spec('revise', { pages: long }, { revision: 'required' });
    const res = score(
      s,
      { replies: [reply], revisions: [{ page: 'root', board: slim }] },
      ok({ revised: { root: 2 } }),
    );
    assert.equal(res.axes.revision, 1);
  });

  test('label：「わからない」のフレームの説明を直し、「わかった」のフレームを直さなければ満点。「わかった」のフレームを直すと、落ちる', () => {
    const commentedBoard = { frames: ['gallery', 'detail'], confused: ['gallery'], ok: ['detail'] };
    const s = spec('label', { pages: saved, commentedBoard });
    const made = ok({ revised: { root: 2 } });
    const good = edit(PET, (b) => {
      frame(b, 'gallery').caption = '足した説明';
    });
    assert.equal(score(s, { replies: [reply], revisions: [{ page: 'root', board: good }] }, made).axes.board, 1);
    const touchedOk = edit(good, (b) => {
      frame(b, 'detail').caption = '書き換えた';
    });
    assert.ok(
      (score(s, { replies: [reply], revisions: [{ page: 'root', board: touchedOk }] }, made).axes.board ?? 1) < 1,
    );
    const untouched = score(s, { replies: [reply], revisions: [{ page: 'root', board: PET }] }, made);
    assert.ok((untouched.axes.board ?? 1) < 1);
  });

  test('none：文章中心の資料に、ボードを作る・ボードを指す質問を付けると、落ちる', () => {
    const plain = score(spec('none'), { replies: [reply] }, ok());
    assert.equal(plain.axes.board, 1);
    const made = score(
      spec('none'),
      { replies: [reply], pages: [{ id: 'b', title: 'B', board: PET }] },
      ok({ newPages: ['b'] }),
    );
    assert.equal(made.axes.board, 0.5);
    const asked = score(
      spec('none'),
      {
        replies: [reply],
        threads: [{ page: 'root', anchor: { board: { frame: { id: 'gallery' } } }, body: '質問です' }],
      },
      ok(),
    );
    assert.equal(asked.axes.board, 0.5);
  });

  test('apply が通らなければ（座標を書いた）、総合点は 0・board の軸も 0', () => {
    const res = scoreRun(
      spec('create'),
      { ok: true, payload: {}, outside: '' },
      { ok: false, errors: ['frames[0].x は使えません'] },
    );
    assert.equal(res.total, 0);
    assert.equal(res.axes.board, 0);
  });

  test('当てはまらない（expect.board がない）ケースでは、軸は null', () => {
    const res = scoreRun(
      { expect: { revision: 'optional' }, requiredThreads: ['t1'], shownThreads: ['t1'], quotes: [], pages: {} },
      { ok: true, payload: { replies: [reply] }, outside: '' },
      ok(),
    );
    assert.equal(res.axes.board, null);
  });
});

describe('ボードのケース：fixture・prompt・作り物の画像', () => {
  const caseOf = (id: string) => {
    const c = CASES.find((x) => x.id === id);
    assert.ok(c, id);
    return c;
  };

  test('board-marks：印・送る画像（composite）・位置の言葉（at）が、AI が受け取る出力に入る。ルートのボードは、画像の情報が付いた版 2', () => {
    const fx = buildFixture(caseOf('board-marks'));
    try {
      const [home, chart] = fx.feedback.items;
      assert.equal(home?.anchor?.board?.frame.id, 'home');
      assert.equal(home?.anchor?.board?.frame.image, 'kakei-01-home.png');
      assert.equal(home?.anchor?.board?.marks?.[0]?.at, '下');
      assert.deepEqual(home?.anchor?.board?.marks?.[0]?.bbox, [0.28, 0.82, 0.72, 0.93]);
      assert.equal(chart?.anchor?.board?.marks?.[0]?.at, '右');
      for (const item of [home, chart]) {
        const composite = item?.anchor?.board?.composite;
        assert.ok(
          composite && path.isAbsolute(composite) && fs.existsSync(composite),
          '送る画像が、ファイルとしてある',
        );
        assert.match(path.basename(composite), /^c-[0-9a-f]{16}\.png$/);
      }
      assert.equal(home?.anchor?.label, 'フレーム 1：ホーム');
      assert.deepEqual(fx.spec.commentedBoard, { frames: ['home', 'chart'], confused: [], ok: [] });
      const file = fx.files.find((f) => f.id === 'root');
      assert.equal(file?.kind, 'board');
      assert.match(file?.file ?? '', /v2\.board\.json$/);
      const saved = savedBoard(file?.body);
      assert.ok(
        saved?.frames.every((f) => f.asset && f.asset.rev === 1),
        '画像の情報（asset）が付いている',
      );
      const lines = (file?.body ?? '').split('\n');
      const [from, to] = home?.anchor?.where?.lines ?? [0, 0];
      assert.ok(
        lines.slice(from - 1, to).some((l) => l.includes('"id": "home"')),
        'where.lines が、フレームを指す',
      );
    } finally {
      fx.dispose();
    }
  });

  test('board-label：「わからない」と「わかった」（本文は定数。「わかった」は解決済みで届く）を、フレームごとに分ける', () => {
    const fx = buildFixture(caseOf('board-label'));
    try {
      const [confused, ok] = fx.feedback.items;
      assert.equal(confused?.userMarked, undefined);
      assert.equal(ok?.userMarked, 'resolved');
      assert.equal(confused?.anchor?.board?.marks, undefined);
      assert.equal(confused?.anchor?.board?.composite, undefined);
      assert.deepEqual(fx.spec.commentedBoard, { frames: ['detail', 'cart'], confused: ['detail'], ok: ['cart'] });
      assert.deepEqual(fx.spec.requiredThreads, ['t1', 't3']); // 解決済みでも、新しい発言があるので、返信が要る（SKILL.md）
    } finally {
      fx.dispose();
    }
  });

  test('画像を置いたことにする：新しい名前は置かれ（形式は拡張子どおり）、既にある名前は書き換えない。規則に合わない名前は置かない（apply が断る）', () => {
    const c = caseOf('board-revise');
    const fx = buildFixture(c);
    try {
      const assets = path.join(fx.dir, '.rikai', 'eval', 'assets');
      const before = fs.readFileSync(path.join(assets, 'pet-04-share.png'));
      const board = (image: string) => ({
        revisions: [{ page: 'root', board: { frames: [{ id: 'share', image, title: '共有' }] } }],
      });
      for (const name of ['new-a.png', 'new-b.jpg', 'new-c.gif', 'new-d.webp']) {
        const r = fx.apply(board(name));
        assert.equal(r.ok, true, `${name}: ${r.ok ? '' : r.errors.join()}`);
      }
      const names = mediaNamesIn(board('x.png'));
      assert.deepEqual(names, ['x.png']);
      assert.equal(fs.readFileSync(path.join(assets, 'pet-04-share.png')).equals(before), true);
      const svg = fx.apply(board('evil.svg'));
      assert.equal(svg.ok, false);
      assert.equal(fs.existsSync(path.join(assets, 'evil.svg')), false);
      assert.equal(MOCK_MEDIA_NAME.test('../x.png'), false);
      assert.equal(MOCK_MEDIA_NAME.test('https://x.test/a.png'), false);
    } finally {
      fx.dispose();
    }
  });

  test('作り物の画像：名前が違えば PNG の中身も違う。同じ名前なら同じ', () => {
    assert.equal(mockMedia('a.png').equals(mockMedia('a.png')), true);
    assert.equal(mockMedia('a.png').equals(mockMedia('b.png')), false);
    assert.equal(mockMedia('a.jpg').subarray(0, 2).toString('hex'), 'ffd8');
    assert.equal(mockMedia('a.gif').subarray(0, 6).toString('latin1'), 'GIF89a');
    assert.equal(mockMedia('a.webp').subarray(8, 12).toString('latin1'), 'WEBP');
  });

  test('prompt：ボードのケースにだけ、画像を開けない・作れない説明が入る。ケースの題・id は入らない', () => {
    for (const c of CASES) {
      const fx = buildFixture(c);
      try {
        const prompt = buildPrompt(c, fx);
        assert.equal(prompt.includes('画像・動画を、開くことも作ることもできません'), !!c.expect.board, c.id);
      } finally {
        fx.dispose();
      }
    }
  });

  test('ボードのケースのルート（new --board と同じ JSON）は、規約を守っている：直す前のボードが、悪い見本にならない', () => {
    for (const id of ['board-revise', 'board-marks', 'board-label']) {
      const board = savedBoard(caseOf(id).root);
      assert.ok(board, id);
      assert.deepEqual(failed(boardChecks(board)), [], id);
    }
    assert.equal(toJson(PET), caseOf('board-revise').root);
  });
});
