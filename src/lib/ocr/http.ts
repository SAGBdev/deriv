export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface ParseJsonResponseOptions<T> {
	providerName: string;
	validate: (value: unknown) => value is T;
	formatHttpError?: (status: number, detail: string) => string;
	invalidPayloadMessage?: string;
}

export async function parseJsonResponse<T>(
	response: Response,
	options: ParseJsonResponseOptions<T>
): Promise<T> {
	if (!response.ok) {
		const rawDetail = (await response.text().catch(() => '')).replace(/\s+/g, ' ').trim();
		const detail =
			(rawDetail.length > 300 ? `${rawDetail.slice(0, 300)}…` : rawDetail) || response.statusText;
		const message = options.formatHttpError
			? options.formatHttpError(response.status, detail)
			: `${options.providerName} error (${response.status}): ${detail}`;
		throw new Error(message);
	}

	let payload: unknown;
	try {
		payload = await response.json();
	} catch (err) {
		throw new Error(`${options.providerName} returned invalid JSON.`, { cause: err });
	}

	if (!options.validate(payload)) {
		throw new Error(
			options.invalidPayloadMessage ??
				`${options.providerName} returned an unexpected response shape.`
		);
	}

	return payload;
}
