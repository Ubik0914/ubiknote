import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// The `@/` alias mirrors tsconfig's paths, and `server-only` throws outside a
// server bundle, so it is stubbed to let server-side library modules be
// unit-tested. Both projects below share this resolution.
const resolve = {
  alias: {
    "@": fileURLToPath(new URL("./", import.meta.url)),
    "server-only": fileURLToPath(
      new URL("./test/server-only-stub.ts", import.meta.url),
    ),
  },
};

// Two projects, split by what a test needs rather than by where it lives.
//
//  - `node`  — pure functions and network-boundary modules. A plain Node
//    environment, which is why it stays fast; this is where the bulk of the
//    suite is and where new tests should go by default.
//  - `dom`   — hooks and components that need a document. jsdom costs real
//    startup time per file, so it is opt-in: a test lands here by being named
//    `*.test.tsx`.
//
// Keeping them separate means adding DOM tests does not slow the node tests
// down, and a test that reaches for `document` in the node project fails loudly
// instead of silently depending on a global that happens to exist.
export default defineConfig({
  resolve,
  test: {
    projects: [
      {
        resolve,
        test: {
          name: "node",
          environment: "node",
          include: [
            "lib/**/*.test.ts",
            "app/**/*.test.ts",
            "components/**/*.test.ts",
          ],
        },
      },
      {
        resolve,
        test: {
          name: "dom",
          environment: "jsdom",
          include: ["lib/**/*.test.tsx", "components/**/*.test.tsx"],
          // Testing Library only auto-unmounts when Vitest's globals are on.
          // This suite imports its test helpers explicitly, so the cleanup is
          // wired up by hand — see the setup file.
          setupFiles: ["./test/setup-dom.ts"],
        },
      },
    ],
  },
});
