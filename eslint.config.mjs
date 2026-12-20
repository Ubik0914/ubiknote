import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    // Keep the dependency arrow pointing one way (#468).
    //
    // `workspace-shell.tsx` renders the workspace. It is not a place to keep
    // shared vocabulary: when it held the settings types and the header-slot /
    // is-editing contexts, a leaf like `theme-picker.tsx` had to import the
    // whole shell to get a one-line type, and `note-view.tsx` imported the
    // shell that renders it. Those types and contexts now live in
    // `lib/workspace/settings-types.ts`, `components/workspace-operations.ts`,
    // `components/header-slot-context.tsx` and
    // `components/is-editing-context.tsx`; import them from there.
    //
    // Rendering the shell is still fine — see the exceptions below.
    files: ["components/**/*.{ts,tsx}", "app/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}"],
    ignores: [
      "components/workspace-shell.tsx",
      // The places that legitimately render a <WorkspaceShell>.
      "components/local/local-workspace-shell.tsx",
      "components/offline-workspace.tsx",
      // Bracketed route segments are glob character classes, so this is
      // matched by shape rather than spelled out literally.
      "app/workspace/*/*/layout.tsx",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/components/workspace-shell",
              message:
                "Don't import the shell for its types or contexts. Settings types live in @/lib/workspace/settings-types, the operation contract in @/components/workspace-operations, and the contexts in @/components/header-slot-context and @/components/is-editing-context.",
            },
          ],
        },
      ],
    },
  },
  {
    // Keep GitHub's hosts in one place (#471).
    //
    // `lib/github/client.ts` already had a GITHUB_API constant, but a constant
    // with no force is a suggestion: three call sites in file.ts and batch.ts
    // went around it and hardcoded `https://api.github.com` anyway, so pointing
    // a fork at GitHub Enterprise meant finding every literal. They now come
    // from `lib/github/hosts.ts`, and this stops new ones appearing.
    files: ["**/*.{ts,tsx}"],
    // The module that defines them, and the test that asserts what the
    // defaults are — the two places a literal github.com is the point.
    ignores: ["lib/github/hosts.ts", "lib/github/hosts.test.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "Literal[value=/^https?:\\/\\/(api\\.)?github\\.com/]",
          message:
            "Don't hardcode a GitHub host. Import GITHUB_API_URL, GITHUB_WEB_URL, GITHUB_OAUTH_TOKEN_URL or githubAppInstallUrl from @/lib/github/hosts so a fork can point at GitHub Enterprise.",
        },
        {
          selector:
            "TemplateElement[value.raw=/^https?:\\/\\/(api\\.)?github\\.com/]",
          message:
            "Don't hardcode a GitHub host. Import GITHUB_API_URL, GITHUB_WEB_URL, GITHUB_OAUTH_TOKEN_URL or githubAppInstallUrl from @/lib/github/hosts so a fork can point at GitHub Enterprise.",
        },
      ],
    },
  },
]);

export default eslintConfig;
