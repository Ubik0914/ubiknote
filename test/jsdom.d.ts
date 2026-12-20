// The part of jsdom's API the tests use directly (lib/plugins/plugin.test.ts).
// jsdom ships no types and @types/jsdom is not installed; vitest's `dom`
// project uses jsdom through its own environment, which needs none of this.
declare module "jsdom" {
  export class JSDOM {
    constructor(html: string, options?: { runScripts?: "dangerously" | "outside-only" });
    window: Window & typeof globalThis;
  }
}
