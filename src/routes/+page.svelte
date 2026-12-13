<script lang="ts">
	import katex from 'katex';
	import 'katex/dist/katex.min.css';
	import {
		applyCameraTransform,
		computeBounds,
		drawStroke,
		normalizeRect,
		pointNearStroke,
		screenToWorld,
		worldToScreen,
		zoomAtPoint
	} from '#lib/canvas/camera.ts';
	import { exportRegionToPng } from '#lib/canvas/export.ts';
	import { loadCanvasState, saveCanvasState } from '#lib/canvas/storage.ts';
	import type {
		Camera,
		CanvasMode,
		ExportedRegion,
		Point,
		Rect,
		Stroke
	} from '#lib/canvas/types.ts';
	import { createByokOcrProvider, DEFAULT_BYOK_MODELS, type ByokVendor } from '#lib/ocr/byok.ts';
	import { clearModelCaches } from '#lib/ocr/cache.ts';
	import { formatForLlm } from '#lib/ocr/latex.ts';
	import { createMockOcrProvider } from '#lib/ocr/mock.ts';
	import {
		createOllamaOcrProvider,
		DEFAULT_OLLAMA_MODEL,
		DEFAULT_OLLAMA_URL
	} from '#lib/ocr/ollama.ts';
	import { createOnnxOcrProvider, ONNX_MODEL_PRESETS } from '#lib/ocr/onnx.ts';
	import type { OcrProgress, OcrProvider, OcrProviderId } from '#lib/ocr/types.ts';

	const STROKE_COLOR = '#111827';
	const MIN_CAPTURE_SIZE = 8;
	const ERASER_SCREEN_RADIUS = 12;
	const MAX_UNDO_HISTORY = 50;
	const SETTINGS_STORAGE_KEY = 'deriv:ocr-settings:v1';
	const PEN_SIZES = [
		{ label: 'S', width: 2.5 },
		{ label: 'M', width: 4 },
		{ label: 'L', width: 6 }
	] as const;

	interface StoredOcrSettings {
		providerId: OcrProviderId;
		onnxPresetId: string;
		ollamaUrl: string;
		ollamaModel: string;
		byokVendor: ByokVendor;
		byokApiKey: string;
		byokModel: string;
	}

	function loadStoredSettings(): Partial<StoredOcrSettings> {
		if (typeof localStorage === 'undefined') return {};
		try {
			const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
			return raw ? (JSON.parse(raw) as Partial<StoredOcrSettings>) : {};
		} catch {
			return {};
		}
	}

	const initialSettings = loadStoredSettings();

	let canvasEl: HTMLCanvasElement | null = null;
	let mode = $state<CanvasMode>('write');
	let penWidth = $state<number>(4);
	let activeProviderId = $state<OcrProviderId>(initialSettings.providerId ?? 'onnx-worker');
	let onnxPresetId = $state<string>(initialSettings.onnxPresetId ?? ONNX_MODEL_PRESETS[0].id);
	let ollamaUrl = $state<string>(initialSettings.ollamaUrl ?? DEFAULT_OLLAMA_URL);
	let ollamaModel = $state<string>(initialSettings.ollamaModel ?? DEFAULT_OLLAMA_MODEL);
	let byokVendor = $state<ByokVendor>(initialSettings.byokVendor ?? 'gemini');
	let byokApiKey = $state<string>(initialSettings.byokApiKey ?? '');
	let byokModel = $state<string>(
		initialSettings.byokModel ?? DEFAULT_BYOK_MODELS[initialSettings.byokVendor ?? 'gemini']
	);
	let settingsOpen = $state(false);
	let cacheToast = $state<string | null>(null);
	let camera = $state<Camera>({ x: 0, y: 0, zoom: 1 });
	let strokeCount = $state(0);
	let undoCount = $state(0);
	let spacePressed = $state(false);
	let isPanning = $state(false);

	const selectedOnnxPreset = $derived(
		ONNX_MODEL_PRESETS.find((p) => p.id === onnxPresetId) ?? ONNX_MODEL_PRESETS[0]
	);

	const providers: Record<OcrProviderId, OcrProvider> = {
		'onnx-worker': createOnnxOcrProvider({
			getPreset: () => selectedOnnxPreset
		}),
		ollama: createOllamaOcrProvider(() => ({
			baseUrl: ollamaUrl,
			model: ollamaModel
		})),
		byok: createByokOcrProvider(() => ({
			vendor: byokVendor,
			apiKey: byokApiKey,
			model: byokModel
		})),
		mock: createMockOcrProvider()
	};

	function persistSettings() {
		if (typeof localStorage === 'undefined') return;
		const payload: StoredOcrSettings = {
			providerId: activeProviderId,
			onnxPresetId,
			ollamaUrl,
			ollamaModel,
			byokVendor,
			byokApiKey,
			byokModel
		};
		try {
			localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(payload));
		} catch {
			// Ignore storage quota errors
		}
	}

	async function handleFlushCache() {
		providers['onnx-worker'].dispose?.();
		const result = await clearModelCaches();
		if (!result.supported) {
			cacheToast = 'Cache API unavailable on this origin';
		} else if (result.deletedCaches.length === 0) {
			cacheToast = 'Model cache is already empty';
		} else {
			cacheToast = `Flushed ${result.deletedCaches.length} model cache${result.deletedCaches.length > 1 ? 's' : ''}`;
		}
		setTimeout(() => {
			cacheToast = null;
		}, 2400);
	}

	// Capture popover state
	let popoverOpen = $state(false);
	let popoverPos = $state({ left: 24, top: 80 });
	let capturedRegion = $state<ExportedRegion | null>(null);
	let latex = $state('');
	let ocrNote = $state<string | null>(null);
	let ocrError = $state<string | null>(null);
	let ocrProgress = $state<OcrProgress | null>(null);
	let isRecognizing = $state(false);
	let copied = $state(false);

	const activeProvider = $derived(providers[activeProviderId]);

	// Non-reactive mutable geometry state for high-frequency pointer drawing
	let strokes: Stroke[] = [];
	let undoStack: Stroke[][] = [];
	let activeStroke: Stroke | null = null;
	let isErasing = false;
	let eraseSnapshotTaken = false;
	let selectionStart: { x: number; y: number } | null = null;
	let selectionRect: Rect | null = null;
	let activePointerId: number | null = null;
	let panLastScreen: { x: number; y: number } | null = null;
	let ocrAbortController: AbortController | null = null;
	let saveTimer: ReturnType<typeof setTimeout> | null = null;
	let viewportWidth = 0;
	let viewportHeight = 0;
	let dpr = 1;
	let rafPending = false;

	const renderedKatex = $derived.by(() => {
		const trimmed = latex.trim();
		if (!trimmed) return '';
		return katex.renderToString(trimmed, {
			displayMode: true,
			throwOnError: false,
			strict: 'ignore'
		});
	});

	const zoomPercent = $derived(Math.round(camera.zoom * 100));

	function scheduleRender() {
		if (rafPending) return;
		rafPending = true;
		requestAnimationFrame(() => {
			rafPending = false;
			render();
		});
	}

	function drawDotGrid(ctx: CanvasRenderingContext2D) {
		const spacing = 32;
		const scaledSpacing = spacing * camera.zoom;
		if (scaledSpacing < 10) return;

		const topLeft = screenToWorld(0, 0, camera);
		const bottomRight = screenToWorld(viewportWidth, viewportHeight, camera);

		const startX = Math.floor(topLeft.x / spacing) * spacing;
		const endX = Math.ceil(bottomRight.x / spacing) * spacing;
		const startY = Math.floor(topLeft.y / spacing) * spacing;
		const endY = Math.ceil(bottomRight.y / spacing) * spacing;

		ctx.fillStyle = '#d1d5db';
		const radius = Math.max(0.75 / camera.zoom, 0.9 / camera.zoom);

		for (let x = startX; x <= endX; x += spacing) {
			for (let y = startY; y <= endY; y += spacing) {
				ctx.fillRect(x - radius / 2, y - radius / 2, radius, radius);
			}
		}
	}

	function render() {
		if (!canvasEl) return;
		const ctx = canvasEl.getContext('2d');
		if (!ctx) return;

		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.fillStyle = '#fafafa';
		ctx.fillRect(0, 0, canvasEl.width, canvasEl.height);

		applyCameraTransform(ctx, camera, dpr);
		drawDotGrid(ctx);

		for (const stroke of strokes) {
			drawStroke(ctx, stroke);
		}
		if (activeStroke) {
			drawStroke(ctx, activeStroke);
		}

		if (selectionRect && selectionRect.width > 0 && selectionRect.height > 0) {
			ctx.save();
			ctx.fillStyle = 'rgba(37, 99, 235, 0.08)';
			ctx.strokeStyle = '#2563eb';
			ctx.lineWidth = 1.5 / camera.zoom;
			ctx.setLineDash([6 / camera.zoom, 4 / camera.zoom]);
			ctx.fillRect(selectionRect.x, selectionRect.y, selectionRect.width, selectionRect.height);
			ctx.strokeRect(selectionRect.x, selectionRect.y, selectionRect.width, selectionRect.height);
			ctx.restore();
		}
	}

	function resizeCanvas() {
		if (!canvasEl) return;
		const rect = canvasEl.getBoundingClientRect();
		viewportWidth = rect.width;
		viewportHeight = rect.height;
		dpr = window.devicePixelRatio || 1;
		canvasEl.width = Math.max(1, Math.floor(rect.width * dpr));
		canvasEl.height = Math.max(1, Math.floor(rect.height * dpr));
		scheduleRender();
	}

	function pushUndoSnapshot() {
		undoStack.push(strokes.slice());
		if (undoStack.length > MAX_UNDO_HISTORY) {
			undoStack.shift();
		}
		undoCount = undoStack.length;
	}

	function schedulePersist() {
		if (saveTimer !== null) clearTimeout(saveTimer);
		saveTimer = setTimeout(() => {
			saveTimer = null;
			void saveCanvasState(strokes, camera);
		}, 350);
	}

	function eraseAt(wx: number, wy: number) {
		const worldRadius = ERASER_SCREEN_RADIUS / camera.zoom;
		const remaining = strokes.filter((s) => !pointNearStroke(wx, wy, s, worldRadius));
		if (remaining.length === strokes.length) return;

		if (!eraseSnapshotTaken) {
			pushUndoSnapshot();
			eraseSnapshotTaken = true;
		}
		strokes = remaining;
		strokeCount = strokes.length;
		scheduleRender();
		schedulePersist();
	}

	function attachCanvas(node: HTMLCanvasElement) {
		canvasEl = node;
		resizeCanvas();
		const observer = new ResizeObserver(() => resizeCanvas());
		observer.observe(node);

		let cancelled = false;
		void loadCanvasState().then((saved) => {
			if (cancelled || !saved) return;
			if (strokes.length === 0 && saved.strokes.length > 0) {
				strokes = saved.strokes;
				strokeCount = strokes.length;
				camera = saved.camera;
				scheduleRender();
			}
		});

		return () => {
			cancelled = true;
			if (saveTimer !== null) {
				clearTimeout(saveTimer);
				saveTimer = null;
			}
			observer.disconnect();
			if (canvasEl === node) {
				canvasEl = null;
			}
		};
	}

	function getCanvasPoint(e: PointerEvent): { sx: number; sy: number; wx: number; wy: number } {
		const rect = canvasEl!.getBoundingClientRect();
		const sx = e.clientX - rect.left;
		const sy = e.clientY - rect.top;
		const world = screenToWorld(sx, sy, camera);
		return { sx, sy, wx: world.x, wy: world.y };
	}

	function getPressure(e: PointerEvent): number {
		if (e.pointerType === 'pen' && e.pressure > 0) {
			return e.pressure;
		}
		return 0.5;
	}

	function clampPopoverPosition(worldRect: Rect) {
		const bottomRight = worldToScreen(
			worldRect.x + worldRect.width,
			worldRect.y + worldRect.height,
			camera
		);
		const topLeft = worldToScreen(worldRect.x, worldRect.y, camera);
		const popoverWidth = 380;
		const popoverHeight = 360;
		const margin = 16;

		let left = bottomRight.x + 12;
		if (left + popoverWidth > viewportWidth - margin) {
			left = Math.max(margin, topLeft.x - popoverWidth - 12);
		}
		left = Math.min(
			Math.max(margin, left),
			Math.max(margin, viewportWidth - popoverWidth - margin)
		);

		let top = topLeft.y;
		if (top + popoverHeight > viewportHeight - margin) {
			top = viewportHeight - popoverHeight - margin;
		}
		top = Math.max(72, top);

		popoverPos = { left, top };
	}

	async function runCapture(worldRect: Rect) {
		ocrAbortController?.abort();
		const controller = new AbortController();
		ocrAbortController = controller;

		clampPopoverPosition(worldRect);
		popoverOpen = true;
		isRecognizing = true;
		ocrError = null;
		ocrNote = null;
		ocrProgress = null;
		copied = false;

		try {
			const region = await exportRegionToPng(strokes, worldRect, {
				padding: 16,
				scale: 2,
				background: '#ffffff'
			});
			if (controller.signal.aborted) return;

			capturedRegion = region;

			const result = await activeProvider.recognize(region, {
				signal: controller.signal,
				onProgress: (progress) => {
					if (!controller.signal.aborted) {
						ocrProgress = progress;
					}
				}
			});
			if (controller.signal.aborted) return;

			latex = result.latex;
			ocrNote = result.note ?? null;
		} catch (err) {
			if (err instanceof DOMException && err.name === 'AbortError') return;
			ocrError = err instanceof Error ? err.message : 'OCR failed.';
		} finally {
			if (!controller.signal.aborted) {
				isRecognizing = false;
				ocrProgress = null;
			}
		}
	}

	function handlePointerDown(e: PointerEvent) {
		if (!canvasEl) return;
		if (activePointerId !== null) return;

		const shouldPan = e.button === 1 || spacePressed;
		if (!shouldPan && e.button !== 0) return;

		activePointerId = e.pointerId;
		canvasEl.setPointerCapture(e.pointerId);

		const { sx, sy, wx, wy } = getCanvasPoint(e);

		if (shouldPan) {
			isPanning = true;
			panLastScreen = { x: sx, y: sy };
			return;
		}

		if (mode === 'write') {
			const pt: Point = { x: wx, y: wy, pressure: getPressure(e) };
			activeStroke = {
				id: crypto.randomUUID(),
				points: [pt],
				bounds: computeBounds([pt], penWidth),
				color: STROKE_COLOR,
				baseWidth: penWidth
			};
			scheduleRender();
		} else if (mode === 'erase') {
			isErasing = true;
			eraseSnapshotTaken = false;
			eraseAt(wx, wy);
		} else {
			selectionStart = { x: wx, y: wy };
			selectionRect = { x: wx, y: wy, width: 0, height: 0 };
			scheduleRender();
		}
	}

	function handlePointerMove(e: PointerEvent) {
		if (activePointerId !== e.pointerId || !canvasEl) return;

		const { sx, sy, wx, wy } = getCanvasPoint(e);

		if (isPanning && panLastScreen) {
			const dx = sx - panLastScreen.x;
			const dy = sy - panLastScreen.y;
			camera = {
				...camera,
				x: camera.x - dx / camera.zoom,
				y: camera.y - dy / camera.zoom
			};
			panLastScreen = { x: sx, y: sy };
			scheduleRender();
			return;
		}

		if (activeStroke) {
			const pt: Point = { x: wx, y: wy, pressure: getPressure(e) };
			activeStroke.points.push(pt);
			scheduleRender();
			return;
		}

		if (isErasing) {
			eraseAt(wx, wy);
			return;
		}

		if (selectionStart) {
			selectionRect = normalizeRect(selectionStart.x, selectionStart.y, wx, wy);
			scheduleRender();
		}
	}

	function finishPointer(e: PointerEvent) {
		if (activePointerId !== e.pointerId) return;
		if (canvasEl?.hasPointerCapture(e.pointerId)) {
			canvasEl.releasePointerCapture(e.pointerId);
		}
		activePointerId = null;

		if (isPanning) {
			isPanning = false;
			panLastScreen = null;
			schedulePersist();
			return;
		}

		if (isErasing) {
			isErasing = false;
			eraseSnapshotTaken = false;
			return;
		}

		if (activeStroke) {
			pushUndoSnapshot();
			activeStroke.bounds = computeBounds(activeStroke.points, activeStroke.baseWidth);
			strokes.push(activeStroke);
			activeStroke = null;
			strokeCount = strokes.length;
			scheduleRender();
			schedulePersist();
			return;
		}

		if (selectionStart && selectionRect) {
			const finalRect = selectionRect;
			selectionStart = null;
			selectionRect = null;
			scheduleRender();

			if (finalRect.width >= MIN_CAPTURE_SIZE && finalRect.height >= MIN_CAPTURE_SIZE) {
				void runCapture(finalRect);
			}
		}
	}

	function handleWheel(e: WheelEvent) {
		if (!canvasEl) return;
		e.preventDefault();
		const rect = canvasEl.getBoundingClientRect();
		const sx = e.clientX - rect.left;
		const sy = e.clientY - rect.top;
		const zoomFactor = Math.exp(-e.deltaY * 0.0015);
		camera = zoomAtPoint(camera, sx, sy, zoomFactor);
		scheduleRender();
		schedulePersist();
	}

	function undo() {
		const previous = undoStack.pop();
		if (!previous) return;
		strokes = previous;
		strokeCount = strokes.length;
		undoCount = undoStack.length;
		scheduleRender();
		schedulePersist();
	}

	function clearCanvas() {
		if (strokes.length === 0) return;
		pushUndoSnapshot();
		strokes = [];
		activeStroke = null;
		strokeCount = 0;
		closePopover();
		scheduleRender();
		schedulePersist();
	}

	function resetView() {
		camera = { x: 0, y: 0, zoom: 1 };
		scheduleRender();
		schedulePersist();
	}

	function closePopover() {
		ocrAbortController?.abort();
		popoverOpen = false;
		isRecognizing = false;
	}

	async function copyForLlm() {
		if (!latex.trim()) return;
		await navigator.clipboard.writeText(formatForLlm(latex));
		copied = true;
		setTimeout(() => {
			copied = false;
		}, 1500);
	}

	function isTypingTarget(target: EventTarget | null): boolean {
		if (!(target instanceof HTMLElement)) return false;
		const tag = target.tagName;
		return tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || target.isContentEditable;
	}

	function handleKeyDown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			if (popoverOpen) closePopover();
			selectionStart = null;
			selectionRect = null;
			scheduleRender();
			return;
		}

		if (isTypingTarget(e.target)) return;

		if (e.code === 'Space') {
			e.preventDefault();
			spacePressed = true;
		} else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
			e.preventDefault();
			undo();
		} else if (e.key.toLowerCase() === 'w') {
			mode = 'write';
		} else if (e.key.toLowerCase() === 'e') {
			mode = 'erase';
		} else if (e.key.toLowerCase() === 'c') {
			mode = 'capture';
		} else if (e.key === '0') {
			resetView();
		}
	}

	function handleKeyUp(e: KeyboardEvent) {
		if (e.code === 'Space') {
			spacePressed = false;
		}
	}
</script>

<svelte:window onkeydown={handleKeyDown} onkeyup={handleKeyUp} />

<svelte:head>
	<title>Deriv — Math Scratchpad</title>
</svelte:head>

<div class="workspace">
	<div class="top-dock">
		<header class="toolbar">
			<span class="brand">Deriv</span>

			<div class="divider"></div>

			<div class="btn-group" role="group" aria-label="Canvas mode">
				<button
					type="button"
					class={{ active: mode === 'write' }}
					onclick={() => (mode = 'write')}
					title="Write mode (W)"
				>
					Write
				</button>
				<button
					type="button"
					class={{ active: mode === 'erase' }}
					onclick={() => (mode = 'erase')}
					title="Erase strokes (E)"
				>
					Erase
				</button>
				<button
					type="button"
					class={{ active: mode === 'capture' }}
					onclick={() => (mode = 'capture')}
					title="Capture region for OCR (C)"
				>
					Capture
				</button>
			</div>

			<div class="divider"></div>

			<div class="btn-group" role="group" aria-label="Pen size">
				{#each PEN_SIZES as size (size.label)}
					<button
						type="button"
						class={['size-btn', { active: penWidth === size.width }]}
						onclick={() => {
							penWidth = size.width;
							mode = 'write';
						}}
						title="Pen size {size.label}"
					>
						{size.label}
					</button>
				{/each}
			</div>

			<div class="divider"></div>

			<button type="button" onclick={undo} disabled={undoCount === 0} title="Undo (Ctrl+Z)">
				Undo
			</button>
			<button type="button" onclick={clearCanvas} disabled={strokeCount === 0} title="Clear canvas">
				Clear
			</button>
			<button type="button" onclick={resetView} title="Reset view (0)">
				{zoomPercent}%
			</button>

			<div class="divider"></div>

			<select
				class="provider-select"
				aria-label="OCR provider"
				bind:value={activeProviderId}
				onchange={() => {
					persistSettings();
					if (popoverOpen) closePopover();
				}}
			>
				<option value="onnx-worker">{providers['onnx-worker'].label}</option>
				<option value="ollama">{providers.ollama.label}</option>
				<option value="byok">{providers.byok.label}</option>
				<option value="mock">{providers.mock.label}</option>
			</select>

			<button
				type="button"
				class={['icon-btn', { active: settingsOpen }]}
				onclick={() => (settingsOpen = !settingsOpen)}
				aria-label="OCR settings"
				title="OCR model & API settings"
			>
				⚙
			</button>

			<button
				type="button"
				class="icon-btn"
				onclick={handleFlushCache}
				aria-label="Flush cached models"
				title="Clear cached in-browser ONNX models"
			>
				<svg
					width="14"
					height="14"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
				>
					<path d="M3 6h18" />
					<path d="M8 6V4h8v2" />
					<path d="M19 6l-1 14H6L5 6" />
					<path d="M10 11v6" />
					<path d="M14 11v6" />
				</svg>
			</button>
		</header>

		{#if cacheToast}
			<div class="toast" role="status">{cacheToast}</div>
		{/if}

		{#if settingsOpen}
			<aside class="settings-panel" aria-label="OCR settings panel">
				<div class="popover-header">
					<strong>OCR Settings</strong>
					<button
						type="button"
						class="close-btn"
						onclick={() => (settingsOpen = false)}
						aria-label="Close settings"
					>
						×
					</button>
				</div>

				{#if activeProviderId === 'onnx-worker'}
					<label class="field">
						<span>In-Browser ONNX Model</span>
						<select bind:value={onnxPresetId} onchange={persistSettings}>
							{#each ONNX_MODEL_PRESETS as preset (preset.id)}
								<option value={preset.id}>{preset.label}</option>
							{/each}
						</select>
					</label>
					<p class="note">
						Models download once to your browser cache. Use the bin icon in the toolbar to flush
						cached weights anytime.
					</p>
				{:else if activeProviderId === 'ollama'}
					<label class="field">
						<span>Ollama Base URL</span>
						<input
							type="url"
							bind:value={ollamaUrl}
							oninput={persistSettings}
							placeholder="http://localhost:11434"
						/>
					</label>
					<label class="field">
						<span>Model Name</span>
						<input
							type="text"
							bind:value={ollamaModel}
							oninput={persistSettings}
							placeholder="qwen2.5vl"
						/>
					</label>
					<p class="note">
						Start Ollama with <code>OLLAMA_ORIGINS="*"</code> so your browser can call localhost.
					</p>
				{:else if activeProviderId === 'byok'}
					<label class="field">
						<span>Provider</span>
						<select
							bind:value={byokVendor}
							onchange={() => {
								byokModel = DEFAULT_BYOK_MODELS[byokVendor];
								persistSettings();
							}}
						>
							<option value="gemini">Google Gemini</option>
							<option value="openai">OpenAI</option>
						</select>
					</label>
					<label class="field">
						<span>API Key (stored locally in your browser)</span>
						<input
							type="password"
							bind:value={byokApiKey}
							oninput={persistSettings}
							placeholder={byokVendor === 'gemini' ? 'AIza…' : 'sk-…'}
							autocomplete="off"
						/>
					</label>
					<label class="field">
						<span>Model</span>
						<input type="text" bind:value={byokModel} oninput={persistSettings} />
					</label>
				{:else}
					<p class="note">Mock OCR returns a sample integral for UI testing without any model.</p>
				{/if}
			</aside>
		{/if}
	</div>

	<canvas
		{@attach attachCanvas}
		class={[
			'canvas',
			{
				'pan-cursor': spacePressed || isPanning,
				'capture-cursor': mode === 'capture' && !spacePressed && !isPanning
			}
		]}
		onpointerdown={handlePointerDown}
		onpointermove={handlePointerMove}
		onpointerup={finishPointer}
		onpointercancel={finishPointer}
		onwheel={handleWheel}
	></canvas>

	<footer class="hint">
		{#if mode === 'write'}
			Draw with pen or mouse · Hold <kbd>Space</kbd> + drag (or middle-click) to pan · Scroll to
			zoom · <kbd>E</kbd> erase · <kbd>C</kbd> capture
		{:else if mode === 'erase'}
			Drag over strokes to erase · <kbd>Ctrl+Z</kbd> to undo · Press <kbd>W</kbd> to write
		{:else}
			Drag a box around your derivation to capture · Press <kbd>W</kbd> to return to Write mode
		{/if}
	</footer>

	{#if popoverOpen}
		<aside
			class="popover"
			style:left="{popoverPos.left}px"
			style:top="{popoverPos.top}px"
			aria-label="Captured LaTeX result"
		>
			<div class="popover-header">
				<strong>Captured Formula</strong>
				<button type="button" class="close-btn" onclick={closePopover} aria-label="Close">×</button>
			</div>

			{#if capturedRegion}
				<div class="crop-preview">
					<img src={capturedRegion.dataUrl} alt="Cropped canvas region" />
					<span class="crop-meta">{capturedRegion.width}×{capturedRegion.height}px</span>
				</div>
			{/if}

			{#if isRecognizing}
				<div class="progress-wrap">
					<p class="status">{ocrProgress?.message ?? `Running ${activeProvider.label}…`}</p>
					{#if typeof ocrProgress?.progress === 'number'}
						<progress value={ocrProgress.progress} max="100"></progress>
					{/if}
				</div>
			{:else if ocrError}
				<p class="error">{ocrError}</p>
			{:else}
				{#if ocrNote}
					<p class="note">{ocrNote}</p>
				{/if}

				<div class="katex-box">
					{#if renderedKatex}
						<!-- eslint-disable-next-line svelte/no-at-html-tags -->
						{@html renderedKatex}
					{:else}
						<span class="placeholder">Type LaTeX below to preview…</span>
					{/if}
				</div>

				<label class="latex-label">
					<span>LaTeX</span>
					<textarea bind:value={latex} rows="3" spellcheck="false"></textarea>
				</label>

				<div class="popover-actions">
					<button type="button" class="primary" onclick={copyForLlm} disabled={!latex.trim()}>
						{copied ? 'Copied!' : 'Copy for LLM'}
					</button>
				</div>
			{/if}
		</aside>
	{/if}
</div>

<style>
	:global(html, body) {
		margin: 0;
		padding: 0;
		width: 100%;
		height: 100%;
		overflow: hidden;
		font-family:
			system-ui,
			-apple-system,
			sans-serif;
		color: #111827;
	}

	.workspace {
		position: relative;
		width: 100vw;
		height: 100vh;
		overflow: hidden;
		user-select: none;
	}

	.canvas {
		display: block;
		width: 100%;
		height: 100%;
		touch-action: none;
		cursor: crosshair;
	}

	.canvas.pan-cursor {
		cursor: grab;
	}

	.canvas.capture-cursor {
		cursor: cell;
	}

	.top-dock {
		position: fixed;
		top: 12px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 20;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		max-width: calc(100vw - 24px);
		pointer-events: none;
	}

	.toolbar {
		pointer-events: auto;
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		align-items: center;
		gap: 6px;
		padding: 6px 10px;
		background: rgba(255, 255, 255, 0.94);
		border: 1px solid #e5e7eb;
		border-radius: 10px;
		box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);
		backdrop-filter: blur(8px);
	}

	.brand {
		font-weight: 700;
		font-size: 14px;
		padding: 0 4px;
		letter-spacing: -0.02em;
	}

	.divider {
		width: 1px;
		height: 18px;
		background: #e5e7eb;
	}

	.btn-group {
		display: flex;
		gap: 2px;
	}

	button {
		border: 1px solid transparent;
		background: transparent;
		color: #374151;
		font-size: 13px;
		font-weight: 500;
		padding: 5px 10px;
		border-radius: 6px;
		cursor: pointer;
	}

	button:hover:not(:disabled) {
		background: #f3f4f6;
	}

	button:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}

	button.active {
		background: #111827;
		color: #ffffff;
	}

	button.size-btn {
		padding: 4px 7px;
		font-size: 12px;
	}

	button.primary {
		background: #2563eb;
		color: #ffffff;
		padding: 7px 14px;
	}

	button.primary:hover:not(:disabled) {
		background: #1d4ed8;
	}

	.provider-select {
		font-size: 12px;
		color: #374151;
		background: #f3f4f6;
		border: 1px solid #e5e7eb;
		padding: 4px 8px;
		border-radius: 6px;
		cursor: pointer;
	}

	.icon-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 5px 7px;
		font-size: 14px;
		line-height: 1;
	}

	.toast {
		pointer-events: auto;
		font-size: 12px;
		color: #ffffff;
		background: #111827;
		padding: 6px 12px;
		border-radius: 999px;
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.16);
	}

	.settings-panel {
		pointer-events: auto;
		width: 340px;
		max-width: calc(100vw - 24px);
		background: #ffffff;
		border: 1px solid #d1d5db;
		border-radius: 12px;
		box-shadow: 0 12px 32px rgba(0, 0, 0, 0.14);
		padding: 12px;
		display: flex;
		flex-direction: column;
		gap: 10px;
		user-select: text;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 12px;
		font-weight: 500;
		color: #374151;
	}

	.field input,
	.field select {
		width: 100%;
		box-sizing: border-box;
		font-size: 12px;
		padding: 6px 8px;
		border: 1px solid #d1d5db;
		border-radius: 6px;
		background: #ffffff;
	}

	code {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 11px;
		background: #e5e7eb;
		padding: 1px 4px;
		border-radius: 3px;
	}

	.progress-wrap {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	progress {
		width: 100%;
		height: 6px;
		accent-color: #2563eb;
	}

	.hint {
		position: fixed;
		bottom: 12px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 10;
		font-size: 12px;
		color: #6b7280;
		background: rgba(255, 255, 255, 0.88);
		padding: 4px 10px;
		border-radius: 6px;
		border: 1px solid #e5e7eb;
		pointer-events: none;
		white-space: nowrap;
	}

	kbd {
		font-family: ui-monospace, SFMono-Regular, monospace;
		font-size: 11px;
		padding: 1px 4px;
		border: 1px solid #d1d5db;
		border-radius: 4px;
		background: #f9fafb;
	}

	.popover {
		position: fixed;
		z-index: 20;
		width: 380px;
		max-width: calc(100vw - 32px);
		background: #ffffff;
		border: 1px solid #d1d5db;
		border-radius: 12px;
		box-shadow: 0 12px 32px rgba(0, 0, 0, 0.14);
		padding: 12px;
		display: flex;
		flex-direction: column;
		gap: 10px;
		user-select: text;
	}

	.popover-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		font-size: 13px;
	}

	.close-btn {
		font-size: 18px;
		line-height: 1;
		padding: 2px 6px;
	}

	.crop-preview {
		position: relative;
		border: 1px solid #e5e7eb;
		border-radius: 8px;
		background: #ffffff;
		padding: 6px;
		display: flex;
		justify-content: center;
		align-items: center;
		max-height: 110px;
		overflow: hidden;
	}

	.crop-preview img {
		max-width: 100%;
		max-height: 96px;
		object-fit: contain;
	}

	.crop-meta {
		position: absolute;
		right: 6px;
		bottom: 4px;
		font-size: 10px;
		color: #6b7280;
		background: rgba(255, 255, 255, 0.9);
		padding: 1px 4px;
		border-radius: 4px;
	}

	.note {
		margin: 0;
		font-size: 12px;
		color: #4b5563;
		background: #f3f4f6;
		padding: 6px 8px;
		border-radius: 6px;
	}

	.status {
		margin: 0;
		font-size: 13px;
		color: #4b5563;
	}

	.error {
		margin: 0;
		font-size: 12px;
		color: #b91c1c;
		background: #fef2f2;
		padding: 8px;
		border-radius: 6px;
	}

	.katex-box {
		border: 1px solid #e5e7eb;
		border-radius: 8px;
		padding: 10px;
		min-height: 48px;
		overflow-x: auto;
		background: #fafafa;
	}

	.placeholder {
		font-size: 12px;
		color: #9ca3af;
	}

	.latex-label {
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 12px;
		font-weight: 500;
		color: #374151;
	}

	textarea {
		width: 100%;
		box-sizing: border-box;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 12px;
		padding: 8px;
		border: 1px solid #d1d5db;
		border-radius: 6px;
		resize: vertical;
	}

	.popover-actions {
		display: flex;
		justify-content: flex-end;
	}
</style>
