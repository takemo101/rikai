// jsdom の型（`@types/jsdom` は入れていない）：橋のスクリプトを、本物の DOM の窓の中で動かす試験（`test/server/appframe-page-bridge.test.ts`・`test/shared/where-html-harness.ts`）が使う、最小の宣言。
declare module 'jsdom' {
  export class JSDOM {
    constructor(
      html?: string,
      options?: {
        runScripts?: 'dangerously' | 'outside-only';
        pretendToBeVisual?: boolean;
        url?: string;
        /** パーサが、ノードのソースの位置を持つ（`nodeLocation`） */
        includeNodeLocations?: boolean;
      },
    );
    readonly window: Window & typeof globalThis;
    /** `includeNodeLocations: true` のとき、ノードのソースの位置（行は 1 始まり）。暗黙に作られたノードは null/undefined */
    nodeLocation(node: Node): unknown;
  }
}
