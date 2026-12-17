// ESLint (core rules only). typescript-eslint does not support TypeScript 7 yet, so `npm run lint` first emits
// our TypeScript as plain JavaScript into .lint-out/ (tsc --jsx preserve) and lints that, plus every hand-written JS file.
// The point is the "no dynamic code" rule set (security test 2): eval, new Function, string timers and import(variable).
const NO_DYNAMIC_CODE = {
  'no-eval': 'error',
  'no-implied-eval': 'error',
  'no-new-func': 'error',
  'no-script-url': 'error',
  'no-restricted-syntax': ['error',
    { selector: 'ImportExpression[source.type!="Literal"]', message: 'import() only with a literal path (no dynamic imports).' },
    { selector: 'CallExpression[callee.name="Function"]', message: 'Function() builds code from a string.' },
    { selector: 'NewExpression[callee.name="Worker"]:not([arguments.0.type="Literal"]):not([arguments.0.type="NewExpression"][arguments.0.callee.name="URL"][arguments.0.arguments.0.type="Literal"][arguments.0.arguments.1.object.type="MetaProperty"])', message: 'Workers only from a literal same-origin path or new URL(literal, import.meta.url).' },
    { selector: 'CallExpression[callee.property.name="createContextualFragment"]', message: 'createContextualFragment runs scripts.' },
  ],
};

// I2: a library is imported only by its engine adapter (engines/<id>/index.ts).
const LIBRARIES = ['pdf-lib', 'pdfjs-dist', 'fflate', 'marked', 'dompurify', 'qrcode-generator', 'html-to-image', 'tesseract.js', 'tesseract.js-core', 'pptxgenjs', '@pdf-lib/fontkit'];
const ONLY_IN_ENGINES = { 'no-restricted-imports': ['error', { paths: LIBRARIES.map(name => ({ name, message: 'Import libraries only in their engine adapter (engines/).' })),
  patterns: LIBRARIES.map(l => ({ group: [`${l}/*`], message: 'Import libraries only in their engine adapter (engines/).' })) }] };

export default [
  { ignores: ['node_modules/**', '.cache/**', '.next/**', 'out/**', 'public/vendor/**', '.generated/**', 'kit/demo/**', 'test-results/**', 'playwright-report/**', '**/*.ts', '**/*.tsx'] },
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs', '**/*.jsx'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { window: 'readonly', document: 'readonly', self: 'readonly', globalThis: 'readonly', console: 'readonly', process: 'readonly',
        setTimeout: 'readonly', setInterval: 'readonly', execScript: 'readonly', navigator: 'readonly', location: 'readonly' },
    },
    rules: NO_DYNAMIC_CODE,
  },
  // Evaluation scripts (*.eval.ts) run in Node for measurements and are never built into the site, so they may call a library directly.
  { files: ['.lint-out/**/*.js', '.lint-out/**/*.jsx'], ignores: ['.lint-out/engines/**', '.lint-out/lib/content/**', '.lint-out/scripts/**/*.eval.js'], rules: ONLY_IN_ENGINES },
  // The public boot scripts are classic scripts, not modules.
  { files: ['public/*.js', 'engines/**/*.cjs'], languageOptions: { sourceType: 'script' } },
  // Test-only probe pages: they call eval-like sinks on purpose to prove CSP and Trusted Types block them. Never built.
  { files: ['tests/fixtures/pages/*.js'], languageOptions: { sourceType: 'script' }, rules: { 'no-eval': 'off', 'no-new-func': 'off', 'no-implied-eval': 'off' } },
];
