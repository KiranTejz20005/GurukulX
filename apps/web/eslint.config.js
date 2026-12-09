import { nextJsConfig } from "@repo/eslint-config/next-js";
import { globalIgnores } from "eslint/config";

/** @type {import("eslint").Linter.Config[]} */
export default [
  ...nextJsConfig,
  // Generated output (dev, build, e2e builds, standalone bundles) is never linted.
  globalIgnores([".next/**", ".next-*/**", "out/**", "build/**", "coverage/**", "next-env.d.ts"]),
];
