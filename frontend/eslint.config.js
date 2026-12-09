import js from "@eslint/js";
import vue from "eslint-plugin-vue";
import globals from "globals";

/*
 * Lint kuralları bilerek az tutuldu: amaç gerçek hataları (tanımsız değişken,
 * kullanılmayan içe aktarma, kırık şablon) yakalamak; biçim zevkini dayatmak değil.
 */
export default [
  { ignores: ["dist/**", "node_modules/**", "public/**"] },
  js.configs.recommended,
  ...vue.configs["flat/essential"],
  {
    files: ["src/**/*.{js,vue}"],
    languageOptions: { globals: { ...globals.browser } }
  },
  {
    files: ["tests/**/*.js"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } }
  },
  {
    files: ["scripts/**/*.{js,mjs}", "vite.config.js", "eslint.config.js"],
    languageOptions: { globals: { ...globals.node } }
  },
  {
    rules: {
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }],
      "vue/multi-word-component-names": "off"
    }
  }
];
