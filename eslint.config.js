import prettier from 'eslint-config-prettier';
import path from 'node:path';
import js from '@eslint/js';
import svelte from 'eslint-plugin-svelte';
import { defineConfig, includeIgnoreFile } from 'eslint/config';
import globals from 'globals';
import ts from 'typescript-eslint';

const gitignorePath = path.resolve(import.meta.dirname, '.gitignore');

const SERVER_ONLY_PATHS = ['$env/static/private', '$env/dynamic/private'];
const SERVER_ONLY_PATTERN = {
	group: ['#lib/server', '#lib/server/*', '$lib/server', '$lib/server/*', '**/server/**'],
	message: 'Server-only imports are forbidden in this client-only static SPA.'
};
const DEEP_RELATIVE_PATTERN = {
	group: ['../../../*', '../../../**'],
	message: 'Use #lib/* (or $lib/*) instead of deep relative imports inside src/lib/.'
};
const UI_BOUNDARY_PATTERNS = [
	{
		group: [
			'#lib/ocr',
			'#lib/ocr/*',
			'$lib/ocr',
			'$lib/ocr/*',
			'#lib/workspace',
			'#lib/workspace/*',
			'$lib/workspace',
			'$lib/workspace/*',
			'#lib/simple',
			'#lib/simple/*',
			'$lib/simple',
			'$lib/simple/*'
		],
		message: 'Shared UI components in src/lib/components/ui/ must stay domain-agnostic.'
	},
	{
		regex: '^(?:\\.\\./)+(?:ocr|workspace|simple)(?:/|$)',
		message: 'Shared UI components in src/lib/components/ui/ must stay domain-agnostic.'
	}
];

const SIMPLE_TO_WORKSPACE_BOUNDARY_PATTERNS = [
	{
		regex: '^(?:#|\\$)lib/workspace(?:/|$)',
		message: 'Quick OCR (/simple) modules must not import from workspace internals.'
	},
	{
		regex: '^(?:\\.\\./)+workspace(?:/|$)',
		message: 'Quick OCR (/simple) modules must not import from workspace internals.'
	}
];
const DOMAIN_TO_TOAST_BOUNDARY_PATTERNS = [
	{
		regex: '^(?:#|\\$)lib/ui/toast(?:\\.svelte(?:\\.ts)?)?$',
		message:
			'Domain modules must not import toastStore directly; return results or inject notify callbacks.'
	},
	{
		regex: '^(?:\\.\\./)+ui/toast(?:\\.svelte(?:\\.ts)?)?$',
		message:
			'Domain modules must not import toastStore directly; return results or inject notify callbacks.'
	}
];

/** @typedef {{ group: string[]; message: string } | { regex: string; message: string }} ImportRestrictionPattern */

/**
 * @param {ImportRestrictionPattern[]} patterns
 * @returns {import('eslint').Linter.RulesRecord}
 */
function restrictImports(...patterns) {
	return {
		'no-restricted-imports': [
			'error',
			{
				paths: SERVER_ONLY_PATHS,
				patterns
			}
		]
	};
}

export default defineConfig(
	includeIgnoreFile(gitignorePath),
	js.configs.recommended,
	ts.configs.recommendedTypeChecked,
	svelte.configs.recommended,
	prettier,
	svelte.configs.prettier,
	{
		languageOptions: {
			parserOptions: { projectService: true },
			globals: { ...globals.browser, ...globals.node }
		},
		rules: {
			// typescript-eslint strongly recommend that you do not use the no-undef lint rule on TypeScript projects.
			// see: https://typescript-eslint.io/troubleshooting/faqs/eslint/#i-get-errors-from-the-no-undef-rule-about-global-variables-not-being-defined-even-though-there-are-no-typescript-errors
			'no-undef': 'off'
		}
	},
	{
		files: ['**/*.svelte', '**/*.svelte.ts', '**/*.svelte.js'],
		languageOptions: {
			parserOptions: {
				projectService: true,
				extraFileExtensions: ['.svelte'],
				parser: ts.parser
			}
		}
	},
	{
		files: ['src/**'],
		rules: restrictImports(SERVER_ONLY_PATTERN)
	},
	{
		files: ['src/lib/**'],
		rules: restrictImports(SERVER_ONLY_PATTERN, DEEP_RELATIVE_PATTERN)
	},
	{
		files: ['src/lib/components/ui/**'],
		rules: restrictImports(SERVER_ONLY_PATTERN, DEEP_RELATIVE_PATTERN, ...UI_BOUNDARY_PATTERNS)
	},
	{
		files: ['src/lib/ocr/**', 'src/lib/workspace/**'],
		rules: restrictImports(
			SERVER_ONLY_PATTERN,
			DEEP_RELATIVE_PATTERN,
			...DOMAIN_TO_TOAST_BOUNDARY_PATTERNS
		)
	},
	{
		files: ['src/lib/simple/**'],
		rules: restrictImports(
			SERVER_ONLY_PATTERN,
			DEEP_RELATIVE_PATTERN,
			...SIMPLE_TO_WORKSPACE_BOUNDARY_PATTERNS,
			...DOMAIN_TO_TOAST_BOUNDARY_PATTERNS
		)
	},
	{
		files: ['src/lib/components/simple/**'],
		rules: restrictImports(
			SERVER_ONLY_PATTERN,
			DEEP_RELATIVE_PATTERN,
			...SIMPLE_TO_WORKSPACE_BOUNDARY_PATTERNS
		)
	},
	{
		files: ['src/routes/simple/**'],
		rules: restrictImports(SERVER_ONLY_PATTERN, ...SIMPLE_TO_WORKSPACE_BOUNDARY_PATTERNS)
	},
	{
		// Override or add rule settings here, such as:
		// 'svelte/button-has-type': 'error'
		rules: {}
	}
);
