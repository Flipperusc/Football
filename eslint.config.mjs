import next from "eslint-config-next";

const config = [
  { ignores: [".next/**", ".test-state/**", "next-env.d.ts"] },
  ...next,
  {
    rules: {
      // Surface the new diagnostic without refactoring existing effect flows in this upgrade.
      "react-hooks/set-state-in-effect": "warn"
    }
  }
];

export default config;
