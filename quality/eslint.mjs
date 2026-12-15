import js from '@eslint/js';
import ts from 'typescript-eslint';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';

const SERVER_FILES = [
  '**/src/server/**',
  '**/src/**/server/**',
  '**/*.server.{js,mjs,ts}',
  '**/+server.{js,mjs,ts}',
  '**/+page.server.{js,mjs,ts}',
  '**/+layout.server.{js,mjs,ts}',
  '**/hooks.server.{js,mjs,ts}'
];
const BROWSER_FILES = [
  '**/*.svelte',
  '**/src/**/{components,editor,diagrams}/**/*.{js,mjs,cjs,ts}'
];
const SERVER_FORBIDDEN_GLOBALS = [
  'window',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage'
];
const BROWSER_FORBIDDEN_GLOBALS = [
  'process',
  'Buffer',
  'require',
  '__dirname',
  '__filename'
];

function restrictedGlobalRules(names, environment) {
  return {
    'no-restricted-globals': [
      'error',
      ...names.map((name) => ({
        name,
        message: `${name} is not available in ${environment} code.`
      }))
    ],
    'no-restricted-properties': [
      'error',
      ...names.map((property) => ({
        object: 'globalThis',
        property,
        message: `globalThis.${property} is not available in ${environment} code.`
      }))
    ]
  };
}

/**
 * Shared correctness rules. Formatting belongs to Prettier.
 * @returns {import('eslint').Linter.Config[]}
 */
export function eslintConfig({ platform = false } = {}) {
  const source = platform
    ? [
        'packages/**/*.{js,mjs,cjs,ts,svelte}',
        'apps/reference-site/**/*.{js,mjs,cjs,ts,svelte}',
        'tests/**/*.{js,mjs,ts}',
        'scripts/**/*.{js,mjs,ts}',
        'quality/**/*.mjs',
        '*.{js,mjs,ts}'
      ]
    : [
        'src/**/*.{js,mjs,ts,svelte}',
        'tests/**/*.{js,mjs,ts}',
        'scripts/**/*.{js,mjs,ts}',
        'quality/**/*.mjs',
        '*.{js,mjs,ts}'
      ];
  return [
    {
      ignores: [
        '**/node_modules/**',
        '**/.svelte-kit/**',
        '**/build/**',
        '**/dist/**',
        '**/generated/**',
        '**/drizzle/**',
        '**/migrations/**',
        'packages/cms-cli/template/**',
        'artifacts/**',
        'graphify-out/**',
        '.temp/**',
        'quality/baselines/**',
        '.quality-reports/**',
        '.platform-source/**',
        'var/**'
      ]
    },
    {
      files: source,
      ...js.configs.recommended,
      languageOptions: { globals: { ...globals.node, ...globals.browser } }
    },
    ...ts.configs.recommended.map((config) => ({
      ...config,
      files: source
        .map((glob) => glob.replace(/\{[^}]+\}/u, '{ts,svelte}'))
        .filter((glob) => !glob.endsWith('.mjs'))
    })),
    ...svelte.configs.recommended,
    {
      files: ['**/*.ts', '**/*.svelte'],
      languageOptions: {
        parserOptions: {
          parser: ts.parser,
          project: './tsconfig.quality.json',
          extraFileExtensions: ['.svelte']
        }
      },
      rules: {
        'no-undef': 'off',
        '@typescript-eslint/no-explicit-any': 'off',
        '@typescript-eslint/no-unused-vars': [
          'error',
          {
            argsIgnorePattern: '^_',
            varsIgnorePattern: '^_',
            caughtErrorsIgnorePattern: '^_',
            ignoreRestSiblings: true
          }
        ],
        '@typescript-eslint/no-floating-promises': 'error',
        '@typescript-eslint/no-misused-promises': 'error',
        '@typescript-eslint/await-thenable': 'error'
      }
    },
    {
      files: SERVER_FILES,
      rules: restrictedGlobalRules(SERVER_FORBIDDEN_GLOBALS, 'server')
    },
    {
      files: BROWSER_FILES,
      rules: restrictedGlobalRules(BROWSER_FORBIDDEN_GLOBALS, 'browser')
    },
    ...svelte.configs.prettier
  ];
}
