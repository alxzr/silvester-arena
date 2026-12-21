// ESLint – nur Korrektheitsregeln, kein Stil (Formatierung bleibt Sache der .editorconfig und des Auges).
// Ziel: Tippfehler, vergessene Importe und toten Code auch in Modulen finden, die kein Unit-Test lädt.
//   npm run lint
import globals from 'globals';

// E2E-Tests und Mess-Skripte reichen Funktionen per page.evaluate/waitForFunction in den Browser.
// Dafür nur diese Browser-Namen zulassen – nicht alle, sonst fiele z. B. ein vertipptes `name` nicht mehr auf.
const PAGE_GLOBALS = [
  'window', 'document', 'history', 'innerWidth', 'innerHeight', 'getComputedStyle', 'requestAnimationFrame',
  'addEventListener', 'dispatchEvent', 'MutationObserver', 'KeyboardEvent', 'PageTransitionEvent',
  'AudioNode', 'BaseAudioContext', 'OfflineAudioContext', 'NodeFilter',
];
const pageGlobals = Object.fromEntries(PAGE_GLOBALS.map((n) => [n, 'readonly']));

/** Regeln, die echte Fehler finden – keine Geschmacksfragen. */
const correctness = {
  'no-undef': 'error',
  'no-unused-vars': ['error', { args: 'none', varsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true }],
  'no-dupe-keys': 'error',
  'no-dupe-args': 'error',
  'no-dupe-class-members': 'error',
  'no-dupe-else-if': 'error',
  'no-duplicate-case': 'error',
  'no-unreachable': 'error',
  'no-const-assign': 'error',
  'no-func-assign': 'error',
  'no-import-assign': 'error',
  'no-class-assign': 'error',
  'no-self-assign': 'error',
  'no-cond-assign': 'error',
  'no-unsafe-negation': 'error',
  'no-unsafe-finally': 'error',
  'no-unsafe-optional-chaining': 'error',
  'use-isnan': 'error',
  'valid-typeof': 'error',
  'no-redeclare': 'error',
  'no-shadow-restricted-names': 'error',
  'no-fallthrough': 'error',
  'no-empty-pattern': 'error',
  'no-loss-of-precision': 'error',
  'no-constant-binary-expression': 'error',
  'no-unused-private-class-members': 'error',
  'no-obj-calls': 'error',
  'no-sparse-arrays': 'error',
  'no-invalid-regexp': 'error',
  'no-control-regex': 'error',
  'no-compare-neg-zero': 'error',
  'getter-return': 'error',
  'no-setter-return': 'error',
  'for-direction': 'error',
};

export default [
  {
    ignores: [
      'web/vendor/**',                         // Fremdcode (QR-Generator, Twemoji-Auszug)
      'android-tv/**',                         // Build-Ausgaben und die beim Bauen kopierten Web-Dateien
      'e2e/shots/**',
    ],
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: correctness,
  },
  // Browser/TV-WebView: reine ES-Module ohne Build
  {
    files: ['web/**/*.js', 'web/**/*.mjs', 'scripts/perf-scenes.js'], // perf-scenes.js läuft als Modul im Browser
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ['web/tv/**'],
    languageOptions: { globals: { qrcode: 'readonly' } }, // klassisches Skript web/vendor/qrcode.js (tv/index.html)
  },
  // Node: Server, Skripte, Tests, E2E-Steuerung
  {
    files: ['server/**', 'scripts/**/*.mjs', 'test/**', 'e2e/**', '*.mjs'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['e2e/**', 'scripts/**/*.mjs'],
    languageOptions: { globals: pageGlobals },
  },
];
