import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

import requireWithRoute from "./eslint-rules/require-with-route.mjs";
import noRawButton from "./eslint-rules/no-raw-button.mjs";
import noRawApiFetch from "./eslint-rules/no-raw-api-fetch.mjs";
import noRawPaletteText from "./eslint-rules/no-raw-palette-text.mjs";

const prodily = {
  rules: {
    "require-with-route": requireWithRoute.rules["require-with-route"],
    "no-raw-button": noRawButton.rules["no-raw-button"],
    "no-raw-api-fetch": noRawApiFetch.rules["no-raw-api-fetch"],
    "no-raw-palette-text": noRawPaletteText.rules["no-raw-palette-text"],
  },
};

/**
 * B7-H: routes that deliberately do not use `withRoute`. The web repo exempts the
 * send-email hook, the auth callback and the email webhooks; none of them exist in the
 * admin repo, so the list is empty. Adding to it is a reviewed change.
 */
const WRAPPER_EXEMPT_ROUTES = [];

/**
 * Files that draw their own <button>: kit controls with a shape of their own (switch, tabs,
 * table row, page number) and the few pages with one. Everything else uses AdminButton.
 * `components/ui/button.tsx` defines the primitive and is exempt by itself.
 */
const RAW_BUTTON_ALLOWLIST = [
  "admin/communications/AdminContactInbox.tsx",
  "admin/dashboard/AdminLearningActivityChart.tsx",
  "admin/shell/AdminSidebar.tsx",
  "admin/shell/admin-toast.tsx",
  "admin/system/AdminSystemHealthWorkspace.tsx",
  "admin/ui/AdminDataTable.tsx",
  "admin/ui/AdminPagination.tsx",
  "admin/ui/AdminRangeSelector.tsx",
  "admin/ui/AdminSearchInput.tsx",
  "admin/ui/AdminToggle.tsx",
  "admin/ui/AdminUserMultiSelectPicker.tsx",
  "admin/users/UsersFilterBar.tsx",
  "quiz/QuizOption.tsx",
];

const eslintConfig = [
  ...nextVitals,
  ...nextTs,
  {
    ignores: [
      ".next/**",
      "out/**",
      "build/**",
      "test-results/**",
      "coverage/**",
      "next-env.d.ts",
      "scripts/**",
    ],
  },
  {
    // `route.ts` only, as is the rule itself. A `route.tsx` handler is invisible to it; the
    // only ones allowed are the OG image routes, pinned by name in
    // lib/__tests__/b7h-wrapper-enforcement.test.ts.
    files: ["app/api/**/route.ts"],
    plugins: { prodily },
    rules: {
      "prodily/require-with-route": ["error", { allow: WRAPPER_EXEMPT_ROUTES }],
    },
  },
  {
    // B11-C: ban raw <button> in components/ in favor of the shared Button primitive.
    files: ["components/**/*.{tsx,jsx}"],
    plugins: { prodily },
    rules: {
      "prodily/no-raw-button": ["error", { allow: RAW_BUTTON_ALLOWLIST }],
    },
  },
  {
    // CQ-30: ban raw fetch('/api/...') in favor of the typed API client.
    files: [
      "app/**/*.{ts,tsx,js,jsx}",
      "components/**/*.{ts,tsx,js,jsx}",
      "hooks/**/*.{ts,tsx,js,jsx}",
      "lib/**/*.{ts,tsx,js,jsx}",
    ],
    plugins: { prodily },
    rules: {
      "prodily/no-raw-api-fetch": "error",
    },
  },
  {
    // UX-04 / AG-18: ban raw palette text colors in favor of semantic tokens.
    files: [
      "app/**/*.{ts,tsx,js,jsx}",
      "components/**/*.{ts,tsx,js,jsx}",
      "blocks/**/*.{ts,tsx,js,jsx}",
      "renderer/**/*.{ts,tsx,js,jsx}",
    ],
    plugins: { prodily },
    rules: {
      "prodily/no-raw-palette-text": "error",
    },
  },
  {
    // B8-G: `as unknown as` is banned inside the typed data layer.
    //
    // `lib/db/` exists because that cast, repeated at every data-access site,
    // erased the generated schema types and let F-COR-1 ship: a query selecting a
    // column that does not exist, whose error was then discarded. The layer is only
    // worth having while it cannot acquire the habit it was built to remove.
    //
    // Scoped to `lib/db/` deliberately. A repo-wide purge is explicitly out of
    // scope most remaining casts are in tests and admin aggregation and carry no
    // correctness risk, so banning them everywhere would be churn without benefit.
    //
    // The selector matches the `unknown` hop of a double assertion and leaves an
    // ordinary `x as T` alone, which is still legitimate where a narrowing is
    // genuinely known-safe.
    files: ["lib/db/**/*.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "TSAsExpression > TSAsExpression > TSUnknownKeyword",
          message:
            "`as unknown as` is banned in lib/db/. This layer must be written against the generated types in types/database.ts that cast is what hid F-COR-1. If a type is genuinely missing (an RPC absent from the generated types, say), keep the cast at the call site outside lib/db/ and document why.",
        },
      ],
    },
  },
];

export default eslintConfig;
