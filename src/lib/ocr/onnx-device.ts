import type { OnnxDevice, OnnxDevicePreference, OnnxDtype } from './onnx-protocol';

export interface WebGpuCapabilities {
	available: boolean;
	hasFp16: boolean;
}

export interface NavigatorGpuLike {
	gpu?: {
		requestAdapter?: () => Promise<{ features?: { has(name: string): boolean } } | null>;
	};
}

export async function probeWebGpuCapabilities(
	navigatorLike: NavigatorGpuLike | undefined = typeof navigator !== 'undefined'
		? navigator
		: undefined
): Promise<WebGpuCapabilities> {
	const gpu = navigatorLike?.gpu;
	const requestAdapter = gpu?.requestAdapter;
	if (!gpu || typeof requestAdapter !== 'function') {
		return { available: false, hasFp16: false };
	}

	try {
		const adapter = await requestAdapter.call(gpu);
		if (!adapter) {
			return { available: false, hasFp16: false };
		}
		return {
			available: true,
			hasFp16: Boolean(adapter.features?.has('shader-f16'))
		};
	} catch {
		return { available: false, hasFp16: false };
	}
}

export function resolveCandidateDevices(options: {
	preferredDevices?: readonly OnnxDevice[];
	devicePreference?: OnnxDevicePreference;
	dtype: OnnxDtype;
	webgpu: WebGpuCapabilities;
}): OnnxDevice[] {
	const preference = options.devicePreference ?? 'auto';
	if (preference === 'wasm') {
		return ['wasm'];
	}

	const webgpuUsable =
		options.webgpu.available && (options.dtype !== 'fp16' || options.webgpu.hasFp16);

	if (preference === 'webgpu') {
		return webgpuUsable ? ['webgpu', 'wasm'] : ['wasm'];
	}

	const preferred = options.preferredDevices ?? ['wasm'];
	const resolved: OnnxDevice[] = [];
	for (const device of preferred) {
		if (device === 'webgpu' && !webgpuUsable) continue;
		if (!resolved.includes(device)) {
			resolved.push(device);
		}
	}
	if (!resolved.includes('wasm')) {
		resolved.push('wasm');
	}
	return resolved;
}

export function formatDeviceLabel(device: OnnxDevice): string {
	return device === 'webgpu' ? 'WebGPU' : 'WASM';
}
