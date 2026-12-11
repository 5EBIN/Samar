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
    { selector: 'NewExpression[callee.name="Worker"][arguments.0.type!="Literal"]', message: 'Workers only from a literal same-origin path.' },
    { selector: 'CallExpression[callee.property.name="createContextualFragment"]', message: 'createContextualFragment runs scripts.' },
  ],
};

export default [
  { ignores: ['node_modules/**', '.next/**', 'out/**', 'public/vendor/**', 'public/legacy/**', '.generated/**', 'kit/demo/**', 'test-results/**', 'playwright-report/**', '**/*.ts', '**/*.tsx'] },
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
  // The legacy runtime and the public boot scripts are classic scripts, not modules.
  { files: ['legacy/**/*.js', 'public/*.js', 'engines/**/*.cjs'], languageOptions: { sourceType: 'script' } },
];
