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
const STORAGE_INTERNAL_PATTERN = {
	group: ['./storage-*', '#lib/workspace/storage-*', '$lib/workspace/storage-*', '**/storage-*.ts'],
	message: 'Import workspace storage via src/lib/workspace/storage.ts instead of storage-*.ts.'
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
		files: ['src/**'],
		ignores: ['src/lib/workspace/storage*.ts'],
		rules: restrictImports(SERVER_ONLY_PATTERN, STORAGE_INTERNAL_PATTERN)
	},
	{
		files: ['src/lib/**'],
		ignores: ['src/lib/workspace/storage*.ts'],
		rules: restrictImports(SERVER_ONLY_PATTERN, DEEP_RELATIVE_PATTERN, STORAGE_INTERNAL_PATTERN)
	},
	{
		files: ['src/lib/workspace/storage*.ts'],
		rules: restrictImports(SERVER_ONLY_PATTERN, DEEP_RELATIVE_PATTERN)
	},
	{
		files: ['src/lib/components/ui/**'],
		rules: restrictImports(
			SERVER_ONLY_PATTERN,
			DEEP_RELATIVE_PATTERN,
			STORAGE_INTERNAL_PATTERN,
			...UI_BOUNDARY_PATTERNS
		)
	},
	{
		// Override or add rule settings here, such as:
		// 'svelte/button-has-type': 'error'
		rules: {}
	}
);
