import type { WorkerLike } from './onnx';
import type { OnnxWorkerRequest, OnnxWorkerResponse } from './onnx.worker';

export class FakeWorker implements WorkerLike {
	private messageListeners = new Set<(event: MessageEvent<OnnxWorkerResponse>) => void>();
	private errorListeners = new Set<(event: ErrorEvent) => void>();
	public posted: OnnxWorkerRequest[] = [];
	public terminated = false;

	postMessage(message: OnnxWorkerRequest): void {
		this.posted.push(message);
	}

	addEventListener(
		type: 'message',
		listener: (event: MessageEvent<OnnxWorkerResponse>) => void
	): void;
	addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
	addEventListener(type: 'message' | 'error', listener: never): void {
		if (type === 'message') {
			this.messageListeners.add(listener);
		} else {
			this.errorListeners.add(listener);
		}
	}

	removeEventListener(
		type: 'message',
		listener: (event: MessageEvent<OnnxWorkerResponse>) => void
	): void;
	removeEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
	removeEventListener(type: 'message' | 'error', listener: never): void {
		if (type === 'message') {
			this.messageListeners.delete(listener);
		} else {
			this.errorListeners.delete(listener);
		}
	}

	emitMessage(data: OnnxWorkerResponse): void {
		const event = { data } as MessageEvent<OnnxWorkerResponse>;
		for (const listener of this.messageListeners) {
			listener(event);
		}
	}

	emitError(message: string): void {
		const event = { message } as ErrorEvent;
		for (const listener of this.errorListeners) {
			listener(event);
		}
	}

	terminate(): void {
		this.terminated = true;
	}
}
