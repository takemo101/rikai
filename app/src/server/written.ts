// 書き込みの記録（`mutate` が、操作に渡す）。途中で失敗したら、`rollback` が、作ったものを消し、上書きしたものを元の中身に戻す（もとからあったものは、消さない）。
// 操作（`apply` の版・`Submit` の round の記録）は、`mutate` の中で、ファイルを書くとき、ここを通す。
import fs from 'node:fs';
import { writeJSON } from './util';

export interface Written {
  makeDir(dir: string): void;
  save(file: string, data: string): void;
  saveJson(file: string, v: unknown): void;
  /** 積んだ手順を、新しい順にやる。戻せなかったものの説明を返す（なければ空） */
  rollback(): string[];
}

export function trackWrites(): Written {
  const undo: (() => void)[] = [];
  // 書く前の中身を覚える。戻すのは、変わっているときだけ（writeJSON が、rename の前に失敗したなら、元のファイルは、そのまま）
  const remember = (file: string): void => {
    let prior: Buffer | null = null;
    try {
      prior = fs.readFileSync(file);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    undo.push(() => {
      if (prior === null) return fs.rmSync(file, { force: true });
      let current: Buffer | null = null;
      try {
        current = fs.readFileSync(file);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
      if (current === null || !current.equals(prior)) fs.writeFileSync(file, prior);
    });
  };
  return {
    makeDir(dir) {
      const first = fs.mkdirSync(dir, { recursive: true }); // 作った、いちばん上のフォルダ（もとからあれば undefined）
      if (first) undo.push(() => fs.rmSync(first, { recursive: true, force: true }));
    },
    save(file, data) {
      remember(file);
      // 版のファイルは、新しく作る（`wx`）。残っていたもの（前の失敗の残り・リンク）は、先に消す（リンクの先には書かない）
      fs.rmSync(file, { force: true });
      fs.writeFileSync(file, data, { flag: 'wx' });
    },
    saveJson(file, v) {
      remember(file);
      writeJSON(file, v);
    },
    rollback() {
      const failed: string[] = [];
      for (const u of undo.reverse()) {
        try {
          u();
        } catch (e) {
          failed.push((e as Error).message);
        }
      }
      return failed;
    },
  };
}
