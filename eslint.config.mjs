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
 * B11-C: legacy components permitted to retain raw <button> during migration.
 *
 * B11-A adopted the Button primitive in the 10 highest-traffic components and
 * established standard variants. This allowlist captures pre-existing legacy
 * call sites so that all new components and converted feature surfaces are
 * strictly enforced, while unmigrated files are converted as they are touched.
 *
 * `components/ui/button.tsx` defines the primitive and is inherently exempt.
 */
const RAW_BUTTON_ALLOWLIST = [
  "admin/communications/AdminAnnouncementEditorModal.tsx",
  "admin/communications/AdminAnnouncementsView.tsx",
  "admin/achievements/AdminBadgeCard.tsx",
  "admin/communications/AdminBroadcastModal.tsx",
  "admin/communications/AdminBroadcastsView.tsx",
  "admin/communications/AdminContactInbox.tsx",
  "admin/communications/AdminCreateBroadcastModal.tsx",
  "admin/communications/AdminCreateInAppNotificationModal.tsx",
  "admin/communications/AdminCreateTemplateModal.tsx",
  "admin/curriculum/AdminCurriculumWorkspace.tsx",
  "admin/ui/AdminDashboardRefreshButton.tsx",
  "admin/ui/AdminDataTable.tsx",
  "admin/ui/AdminDrawer.tsx",
  "admin/communications/AdminEditInAppNotificationModal.tsx",
  "admin/communications/AdminEmailAutomationsView.tsx",
  "admin/communications/AdminEmailDashboard.tsx",
  "admin/system/AdminErrorDetailDrawer.tsx",
  "admin/ui/AdminErrorState.tsx",
  "admin/shell/AdminHeader.tsx",
  "admin/communications/AdminInAppNotificationView.tsx",
  "admin/achievements/AdminLeaderboardView.tsx",
  "admin/dashboard/AdminLearningActivityChart.tsx",
  "admin/curriculum/AdminLessonDetailView.tsx",
  "admin/curriculum/AdminLessonPreview.tsx",
  "admin/ui/AdminModal.tsx",
  "admin/curriculum/AdminModuleDetailView.tsx",
  "admin/ui/AdminPagination.tsx",
  "admin/communications/AdminProductionSendModal.tsx",
  "admin/communications/AdminQueueView.tsx",
  "admin/ui/AdminRangeSelector.tsx",
  "admin/ui/AdminRetryButton.tsx",
  "admin/ui/AdminSearchInput.tsx",
  "admin/communications/AdminSendTestEmailModal.tsx",
  "admin/shell/AdminSidebar.tsx",
  "admin/system/AdminSystemAlertsView.tsx",
  "admin/system/AdminSystemAuditView.tsx",
  "admin/system/AdminSystemErrorsView.tsx",
  "admin/system/AdminSystemHealthWorkspace.tsx",
  "admin/communications/AdminTemplateEditor.tsx",
  "admin/communications/AdminTemplateList.tsx",
  "admin/ui/AdminToggle.tsx",
  "admin/ui/AdminUserMultiSelectPicker.tsx",
  "admin/analytics/AnalyticsWorkspace.tsx",
  "admin/achievements/BadgesWorkspace.tsx",
  "admin/moderation/CapstoneReviewDrawer.tsx",
  "admin/moderation/CapstonesView.tsx",
  "admin/achievements/CertificatesWorkspace.tsx",
  "admin/users/DeveloperActionsSection.tsx",
  "admin/settings/EmailSettingsSection.tsx",
  "admin/moderation/FeedbackListView.tsx",
  "admin/moderation/FeedbackModerationView.tsx",
  "admin/users/FellowRequestsView.tsx",
  "admin/settings/LearningSettingsSection.tsx",
  "admin/moderation/ModerationWorkspace.tsx",
  "admin/settings/OnboardingSettingsSection.tsx",
  "admin/moderation/PortfoliosView.tsx",
  "admin/communications/ProcessEmailQueueButton.tsx",
  "admin/settings/ProductSettingsSection.tsx",
  "admin/communications/SendProductionEmailModal.tsx",
  "admin/communications/SendTestEmailButton.tsx",
  "admin/settings/SettingsWorkspace.tsx",
  "admin/users/UserDetailDrawer.tsx",
  "admin/users/UserFellowToggle.tsx",
  "admin/users/UserPortfolioVerificationToggle.tsx",
  "admin/users/UserRoleToggle.tsx",
  "admin/users/UserTabPanels.tsx",
  "admin/users/UsersFilterBar.tsx",
  "admin/users/UsersWorkspace.tsx",
  "admin/shell/admin-toast.tsx",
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
