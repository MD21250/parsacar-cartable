import nextTypescript from "eslint-config-next/typescript";

export default [
  {
    ignores: ["dist/**", ".next/**", "legacy/**", "node_modules/**", ".wrangler/**", ".sites-runtime/**"],
  },
  {
    files: ["**/*.{js,mjs,cjs}"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      parserOptions: { ecmaFeatures: { jsx:true } },
    },
    linterOptions: { reportUnusedDisableDirectives:"error" },
  },
  ...nextTypescript,
];
