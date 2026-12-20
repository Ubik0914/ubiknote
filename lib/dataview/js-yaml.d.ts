// The pieces of js-yaml the app uses: the Dataview metadata parser, and the
// protocol files (lib/protocols/model.ts), which are also written with it.
// The package ships no types of its own and @types/js-yaml is not a
// dependency; this is all of its surface the app touches.
declare module "js-yaml" {
  /** YAML 1.2 core: strings, numbers, booleans, null, lists, maps — no dates, no custom tags. */
  export const CORE_SCHEMA: unknown;
  /** JSON's types only: strings, numbers, booleans, null, lists, maps. */
  export const JSON_SCHEMA: unknown;
  export function load(text: string, options?: { schema?: unknown; json?: boolean }): unknown;
  export function dump(
    value: unknown,
    options?: { lineWidth?: number; noRefs?: boolean; quotingType?: '"' | "'"; schema?: unknown },
  ): string;
}
