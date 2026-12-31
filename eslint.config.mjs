import globals from 'globals';

const rules = {
  'no-unused-vars': ['error', { args: 'after-used', vars: 'all', argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true }],
  'no-undef': 'error',
  'no-unreachable': 'error'
};

const block = (files, sourceType, ...environments) => ({
  files,
  languageOptions: {
    ecmaVersion: 'latest',
    sourceType,
    globals: Object.assign({}, ...environments)
  },
  rules
});

export default [
  {
    ignores: ['node_modules/**', '.netlify/**', '.next/**', '.cache/**', 'coverage/**']
  },
  // Frontend (ES modules).
  block(['**/*.js', '**/*.mjs'], 'module', globals.browser),
  block(['service-worker.js'], 'script', globals.serviceworker),
  block(['auth.js', 'cast.js'], 'module', globals.browser, { auth0: 'readonly', cast: 'readonly', chrome: 'readonly' }),
  block(['receiver/**/*.js'], 'script', globals.browser, { cast: 'readonly' }),
  // Funkcje Netlify i testy (CommonJS). Testy wywołują też kod przeglądarkowy.
  block(['netlify/**/*.js', 'shared/**/*.js'], 'commonjs', globals.node),
  block(['tests/**/*.js'], 'commonjs', globals.node, globals.browser),
  block(['shared/wizard-canonical-values.js'], 'module')
];
