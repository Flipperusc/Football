import next from "eslint-config-next";

const config = [
  {
    // Additional checkouts and generated files have their own build context.
    ignores: [
      ".next/**", ".test-state/**", ".worktrees/**", ".pnpm-store/**", ".tmp/**",
      "coverage/**", "dist/**", "test-results/**", "playwright-report/**", "next-env.d.ts"
    ]
  },
  ...next,
  {
    rules: {
      // Surface the new diagnostic without refactoring existing effect flows in this upgrade.
      "react-hooks/set-state-in-effect": "warn"
    }
  }
];

export default config;
