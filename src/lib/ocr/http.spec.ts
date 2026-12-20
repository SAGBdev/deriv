import { describe, expect, it } from 'vitest';
import { isRecord, parseJsonResponse } from './http';

describe('parseJsonResponse', () => {
	const isGreeting = (value: unknown): value is { greeting: string } =>
		isRecord(value) && typeof value.greeting === 'string';

	it('returns validated JSON payload for OK responses', async () => {
		const response = new Response(JSON.stringify({ greeting: 'hello' }), { status: 200 });
		const payload = await parseJsonResponse(response, {
			providerName: 'TestProvider',
			validate: isGreeting
		});
		expect(payload).toEqual({ greeting: 'hello' });
	});

	it('formats non-OK response text errors and supports custom error formatter', async () => {
		const response = new Response('  quota exceeded  ', {
			status: 429,
			statusText: 'Too Many Requests'
		});
		await expect(
			parseJsonResponse(response, {
				providerName: 'TestProvider',
				validate: isGreeting
			})
		).rejects.toThrow('TestProvider error (429): quota exceeded');

		const emptyBodyResponse = new Response('', {
			status: 500,
			statusText: 'Internal Server Error'
		});
		await expect(
			parseJsonResponse(emptyBodyResponse, {
				providerName: 'TestProvider',
				validate: isGreeting,
				formatHttpError: (status, detail) => `Custom (${status}): ${detail}`
			})
		).rejects.toThrow('Custom (500): Internal Server Error');
	});

	it('rejects invalid JSON bodies and unexpected response shapes', async () => {
		const invalidJson = new Response('not-json', { status: 200 });
		await expect(
			parseJsonResponse(invalidJson, {
				providerName: 'TestProvider',
				validate: isGreeting
			})
		).rejects.toThrow('TestProvider returned invalid JSON.');

		const wrongShape = new Response(JSON.stringify({ greeting: 123 }), { status: 200 });
		await expect(
			parseJsonResponse(wrongShape, {
				providerName: 'TestProvider',
				validate: isGreeting
			})
		).rejects.toThrow('TestProvider returned an unexpected response shape.');
	});
});
