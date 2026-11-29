# ADR-0077 書き込みの許可リストを、テストで固定する（閲覧では、書かない）

- 日付：2026-11-29
- 種別：AI の設計の判断（0.1.11。F-ID なし）
- 関連の機能：SPEC N4・[F54](../features/topics-pages.md#f54-終了したトピックを閲覧専用で見られる)・[F70](../features/versions.md#f70-コメントの位置を近い文へ付け替える自動の付け替え要確認孤児手動の付け直し)
- 決定の元：[利用者の決定](user-decisions.md)（2026-11-29：「入れると決まっていて、まだ未実装のものを進めてください」。重複語句の回帰テストは、そのひとつ）。
- 一覧：[ADR の一覧](README.md)

## 決めたこと

- **サーバー・CLI の書き込み呼び出しの許可リストを、テストにする**（`test/server/write-discipline.test.ts`）：`store.ts`・`util.ts` は書き込みの部品／`actions.ts`・`agent.ts` は `mutate` の中だけ／`serve.ts`・`cli/main.ts` はサーバーの起動情報だけ／**表にないファイル（`app.ts` など）は 0 回**。**新しい書き込みを足すと、表が合わなくなって落ちる**（足した人が、書く場所を意識する）。
- **閲覧で書かない**：(2a) fs の書き込み関数を見張りながら、HTTP の GET 一式（ping・topics・topic・page・asset・appframe・画面の入口・SSE・404 になる要求）と `peek`・`listRounds`・`topicState` を呼び、**書き込み 0 回・`.rikai/` 全体の内容・mtime が前後で同じ**。(2b) 書く操作（attach・comment・edit・delete／restore・resolve・submit・apply・answer・reply・end）が、すべて `.lock` のある間で、書く先が決まった場所だけ。
- **実際の Chrome でも確かめる**（`e2e/read-only-view.spec.ts`）：終了済みと進行中のトピックで、開く・版の切り替え・並べて比べる・通常／変更を重ねる・コメントを選ぶ（カード・番号の丸）・目次・密度ストリップ・画像の拡大表示・印を隠す・再読み込み・読む API 7 本 → `.rikai/` の全ファイルの内容・大きさ・mtime とフォルダの mtime が前と同じ（`.server.json`・`.server.log` だけ除外）。コメントすると、`meta.json` と `threads.json` だけが変わる。
- **重複語句の再現テスト**：既存の不具合 A・B（F12。[ADR-0076](0076-reanchor-design.md) で直した）を、`test.fails`／`test.fixme` で再現するテストを先に書いた（`test/shared/anchor-duplicates.test.ts`・`test/web/doc/highlights-duplicates.test.ts`・`e2e/anchor-duplicates.spec.ts`）。直ったので、印を外した。

## 確認

- 壊して確認：GET で `utimesSync`（許可リストと (2a) が落ちた）・GET `/api/page` で書く（e2e が落ちた）・`reply` を `mutate` の外で書く（(2b) が落ちた）。

## 既知の点

- 許可リスト（1）は、サーバー・CLI のソースにある、書き込みの呼び出しを数える検査。**実際に書かれないこと**は、実行して確かめる（2a）・実際の Chrome の e2e が見る。
- 詳細：[docs/verification.md](../verification.md)
