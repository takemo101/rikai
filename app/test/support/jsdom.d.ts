// jsdom の型（`@types/jsdom` は入れていない）：橋のスクリプトを、本物の DOM の窓の中で動かす試験（`test/server/appframe-page-bridge.test.ts`）が使う、最小の宣言。
declare module 'jsdom' {
  export class JSDOM {
    constructor(
      html?: string,
      options?: { runScripts?: 'dangerously' | 'outside-only'; pretendToBeVisual?: boolean; url?: string },
    );
    readonly window: Window & typeof globalThis;
  }
}
