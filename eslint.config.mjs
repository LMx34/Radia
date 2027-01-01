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
    // The design-taste-frontend skill: installed by each person, not Radia's code (see .claude/rules/design-skill.md).
    ".claude/skills/design-taste-frontend/**",
    ".agents/**",
    ".taste-skill/**",
  ]),
]);

export default eslintConfig;
