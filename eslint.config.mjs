import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import obsidianmd from "eslint-plugin-obsidianmd";

export default defineConfig([
  globalIgnores(["node_modules/", "vault/", "dist/"]),
  ...obsidianmd.configs.recommended,
  {
    files: ["**/*.{ts,mts,cts,js,mjs,cjs}"],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
      parserOptions: {
        sourceType: "module",
        projectService: {
          allowDefaultProject: ["eslint.config.*", "*.mjs", "scripts/*.mjs"],
        },
      },
    },
    rules: {
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          args: "none",
          varsIgnorePattern: "^_",
          ignoreRestSiblings: true,
          ignoreUsingDeclarations: true,
        },
      ],
    },
  },
  {
    // Dev tooling and tests run by Node; never bundled into the plugin.
    files: ["*.mjs", "scripts/*.mjs", "tests/**/*.ts"],
    rules: {
      "obsidianmd/no-nodejs-modules": "off",
      "obsidianmd/hardcoded-config-path": "off",
      "no-restricted-globals": "off",
      // Tests run outside Obsidian, so they bring their own moment.
      "@typescript-eslint/no-restricted-imports": "off",
    },
  },
  {
    files: ["package.json"],
    rules: {
      // moment is a dev dependency for the tests; the plugin uses the copy
      // bundled with Obsidian.
      "depend/ban-dependencies": ["error", { allowed: ["moment"] }],
    },
  },
]);
