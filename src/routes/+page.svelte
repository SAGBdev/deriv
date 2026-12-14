<script lang="ts">
	import { flushSync } from 'svelte';
	import katex from 'katex';
	import 'katex/dist/katex.min.css';
	import {
		applyCameraTransform,
		computeBounds,
		drawStroke,
		fitCameraToRects,
		normalizeRect,
		placeTiledRect,
		pointNearStroke,
		rectsIntersect,
		screenToWorld,
		shrinkRectToStrokes,
		worldToScreen,
		zoomAtPoint
	} from '#lib/canvas/camera.ts';
	import { exportRegionToPng, loadImageBlobAsRegion } from '#lib/canvas/export.ts';
	import { StrokeSmoother } from '#lib/canvas/smoother.ts';
	import { loadCanvasState, saveCanvasState } from '#lib/canvas/storage.ts';
	import type { Camera, CanvasMode, Point, Rect, Stroke } from '#lib/canvas/types.ts';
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
	import type { OcrInput, OcrProgress, OcrProvider, OcrProviderId } from '#lib/ocr/types.ts';
	import {
		loadThemePreference,
		nextThemePreference,
		resolveTheme,
		saveThemePreference,
		type ThemePreference
	} from '#lib/theme.ts';

	const STROKE_COLOR = '#171614';
	const MIN_CAPTURE_SIZE = 8;
	const CAPTURE_PADDING = 16;
	const ERASER_SCREEN_RADIUS = 12;
	const MIN_STROKE_SCREEN_SPACING = 1.5;
	const MAX_UNDO_HISTORY = 50;
	const SETTINGS_STORAGE_KEY = 'deriv:ocr-settings:v1';
	const SIDEBAR_STORAGE_KEY = 'deriv:sidebar-thin:v1';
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

	function loadSidebarThin(): boolean {
		if (typeof localStorage === 'undefined') return false;
		try {
			return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
		} catch {
			return false;
		}
	}

	const initialSettings = loadStoredSettings();

	let canvasEl = $state.raw<HTMLCanvasElement | null>(null);
	let mode = $state<CanvasMode>('write');
	let sidebarThin = $state<boolean>(loadSidebarThin());
	let penWidth = $state<number>(4);
	let themePref = $state<ThemePreference>(loadThemePreference());
	let systemPrefersDark = $state(
		typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
	);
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
	let clearConfirmOpen = $state(false);
	let cacheToast = $state<string | null>(null);
	let camera = $state<Camera>({ x: 0, y: 0, zoom: 1 });
	let strokeCount = $state(0);
	let undoCount = $state(0);
	let redoCount = $state(0);
	let spacePressed = $state(false);
	let ctrlPressed = $state(false);
	let isPanning = $state(false);
	const effectiveMode = $derived<CanvasMode>(ctrlPressed ? 'select' : mode);

	interface CaptureGroup {
		id: string;
		rect: Rect;
		modelLabel: string;
		latex: string;
		ocrNote: string | null;
		ocrError: string | null;
		ocrProgress: OcrProgress | null;
		isRecognizing: boolean;
		open: boolean;
		zoomed: boolean;
		copied: boolean;
		screenshotCanvas?: HTMLCanvasElement;
		screenshotRegion?: OcrInput;
	}

	interface PopoverLayout {
		inline: boolean;
		left: number;
		top: number;
		width: number | null;
		height: number | null;
	}

	const INLINE_POPOVER_MIN_WIDTH = 260;
	const INLINE_POPOVER_MIN_HEIGHT = 150;

	// Capture groups state
	let captureGroups = $state<CaptureGroup[]>([]);
	let selectedCaptureIds = $state<string[]>([]);
	const selectedCaptureSet = $derived(new Set(selectedCaptureIds));
	let hoveredCaptureId = $state<string | null>(null);
	interface DragGroupItem {
		id: string;
		origRect: Rect;
	}
	interface GroupDragState {
		startWorld: { x: number; y: number };
		items: DragGroupItem[];
		origStrokes: { stroke: Stroke; origPoints: Point[]; origBounds: Rect }[];
		toggleOnClickId: string | null;
		undoTaken: boolean;
		moved: boolean;
	}
	let draggingGroup: GroupDragState | null = null;
	let transitioningCaptureId = $state<string | null>(null);
	let isDragOver = $state(false);

	interface CopiedCaptureItem {
		rect: Rect;
		modelLabel: string;
		latex: string;
		ocrNote: string | null;
		screenshotCanvas?: HTMLCanvasElement;
		screenshotRegion?: OcrInput;
	}
	interface CopiedCaptureBundle {
		bounds: Rect;
		items: CopiedCaptureItem[];
		strokes: Stroke[];
	}
	let copiedCaptures = $state<CopiedCaptureBundle | null>(null);

	const resolvedTheme = $derived(resolveTheme(themePref, systemPrefersDark));
	const themeLabel = $derived(
		themePref === 'system' ? 'System' : themePref === 'light' ? 'Light' : 'Dark'
	);

	$effect(() => {
		if (typeof document !== 'undefined') {
			document.documentElement.dataset.theme = resolvedTheme;
		}
	});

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

	const activeProvider = $derived(providers[activeProviderId]);
	const activeModelSummary = $derived.by(() => {
		if (activeProviderId === 'onnx-worker') return selectedOnnxPreset.label;
		if (activeProviderId === 'ollama') return ollamaModel.trim() || 'Ollama';
		if (activeProviderId === 'byok') {
			return byokModel.trim() || (byokVendor === 'gemini' ? 'Gemini' : 'OpenAI');
		}
		return 'Mock OCR';
	});

	// Non-reactive mutable geometry state for high-frequency pointer drawing
	let strokes: Stroke[] = [];
	interface HistorySnapshot {
		strokes: Stroke[];
		captureGroups: CaptureGroup[];
	}
	let undoStack: HistorySnapshot[] = [];
	let redoStack: HistorySnapshot[] = [];
	let activeStroke: Stroke | null = null;
	let strokeSmoother: StrokeSmoother | null = null;
	let isErasing = false;
	let eraseSnapshotTaken = false;
	let selectionStart: { x: number; y: number } | null = null;
	let selectionRect: Rect | null = null;
	let hiddenCaptureIds: string[] = [];
	const shrinkAnims: Record<
		string,
		{ from: Rect; to: Rect; start: number; duration: number } | undefined
	> = {};
	const captureAbortControllers: Record<string, AbortController | undefined> = {};
	let activePointerId: number | null = null;
	let panLastScreen: { x: number; y: number } | null = null;
	let saveTimer: ReturnType<typeof setTimeout> | null = null;
	let viewportWidth = 0;
	let viewportHeight = 0;
	let dpr = 1;
	let rafPending = false;

	function renderKatex(source: string): string {
		const trimmed = source.trim();
		if (!trimmed) return '';
		return katex.renderToString(trimmed, {
			displayMode: true,
			throwOnError: false,
			strict: 'ignore'
		});
	}

	const zoomPercent = $derived(Math.round(camera.zoom * 100));

	function cycleTheme() {
		themePref = nextThemePreference(themePref);
		saveThemePreference(themePref);
		scheduleRender();
	}

	function toggleSidebar() {
		sidebarThin = !sidebarThin;
		if (typeof localStorage === 'undefined') return;
		try {
			localStorage.setItem(SIDEBAR_STORAGE_KEY, sidebarThin ? '1' : '0');
		} catch {
			// Ignore storage quota errors
		}
	}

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

	function scheduleRender() {
		if (rafPending) return;
		rafPending = true;
		requestAnimationFrame(() => {
			rafPending = false;
			render();
		});
	}

	function drawDotGrid(ctx: CanvasRenderingContext2D, dotColor: string) {
		const spacing = 28;
		const scaledSpacing = spacing * camera.zoom;
		if (scaledSpacing < 10) return;

		const topLeft = screenToWorld(0, 0, camera);
		const bottomRight = screenToWorld(viewportWidth, viewportHeight, camera);

		const startX = Math.floor(topLeft.x / spacing) * spacing;
		const endX = Math.ceil(bottomRight.x / spacing) * spacing;
		const startY = Math.floor(topLeft.y / spacing) * spacing;
		const endY = Math.ceil(bottomRight.y / spacing) * spacing;

		ctx.fillStyle = dotColor;
		const radius = 1.05 / camera.zoom;

		for (let x = startX; x <= endX; x += spacing) {
			for (let y = startY; y <= endY; y += spacing) {
				ctx.beginPath();
				ctx.arc(x, y, radius, 0, Math.PI * 2);
				ctx.fill();
			}
		}
	}

	function render() {
		if (!canvasEl) return;
		const ctx = canvasEl.getContext('2d');
		if (!ctx) return;

		const isDark = resolvedTheme === 'dark';
		// Read resolved CSS color properties (Canvas2D cannot parse raw light-dark() custom properties)
		const styles = getComputedStyle(canvasEl);
		const bgColor = styles.backgroundColor || (isDark ? '#111110' : '#f4f3f1');
		const fgColor = styles.color || (isDark ? '#e8e6e2' : '#171614');
		const dotColor =
			styles.caretColor || (isDark ? 'rgba(193, 190, 184, 0.2)' : 'rgba(69, 67, 63, 0.24)');
		const selectionStroke = styles.accentColor || (isDark ? '#6dcce0' : '#0b6884');
		const selectionFill = styles.textDecorationColor || 'rgba(109, 204, 224, 0.12)';
		const captureRadiusPx = parseFloat(styles.getPropertyValue('--radius-lg')) || 12;
		const captureRadiusWorld = captureRadiusPx / camera.zoom;
		const inkOverride = isDark ? fgColor : undefined;

		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.fillStyle = bgColor;
		ctx.fillRect(0, 0, canvasEl.width, canvasEl.height);

		applyCameraTransform(ctx, camera, dpr);
		drawDotGrid(ctx, dotColor);

		for (const stroke of strokes) {
			drawStroke(ctx, stroke, inkOverride);
		}
		if (activeStroke) {
			drawStroke(ctx, activeStroke, inkOverride);
		}

		let needsAnotherFrame = false;
		const now = performance.now();
		for (const group of captureGroups) {
			let drawRect = group.rect;
			const anim = shrinkAnims[group.id];
			if (anim) {
				const rawT = Math.min(1, (now - anim.start) / anim.duration);
				const t = 1 - Math.pow(1 - rawT, 3);
				drawRect = {
					x: anim.from.x + (anim.to.x - anim.from.x) * t,
					y: anim.from.y + (anim.to.y - anim.from.y) * t,
					width: anim.from.width + (anim.to.width - anim.from.width) * t,
					height: anim.from.height + (anim.to.height - anim.from.height) * t
				};
				if (rawT >= 1) {
					delete shrinkAnims[group.id];
					drawRect = group.rect;
				} else {
					needsAnotherFrame = true;
				}
			}

			if (drawRect.width > 0 && drawRect.height > 0) {
				const isSelected = selectedCaptureSet.has(group.id);
				const isHovered = group.id === hoveredCaptureId && !isSelected;
				const r = Math.min(captureRadiusWorld, drawRect.width / 2, drawRect.height / 2);
				if (group.screenshotCanvas) {
					ctx.save();
					ctx.beginPath();
					ctx.roundRect(drawRect.x, drawRect.y, drawRect.width, drawRect.height, r);
					ctx.clip();
					ctx.drawImage(
						group.screenshotCanvas,
						drawRect.x,
						drawRect.y,
						drawRect.width,
						drawRect.height
					);
					ctx.restore();
				} else if (isSelected || isHovered) {
					ctx.save();
					ctx.fillStyle = selectionFill;
					ctx.beginPath();
					ctx.roundRect(drawRect.x, drawRect.y, drawRect.width, drawRect.height, r);
					ctx.fill();
					ctx.restore();
				}
				ctx.save();
				ctx.strokeStyle = selectionStroke;
				ctx.lineWidth = (isSelected ? 2.4 : isHovered ? 2 : group.open ? 1.8 : 1.35) / camera.zoom;
				ctx.setLineDash(isSelected || isHovered ? [] : [6 / camera.zoom, 4 / camera.zoom]);
				ctx.beginPath();
				ctx.roundRect(drawRect.x, drawRect.y, drawRect.width, drawRect.height, r);
				ctx.stroke();
				if (isSelected) {
					const handleSize = 6 / camera.zoom;
					const half = handleSize / 2;
					ctx.fillStyle = selectionStroke;
					ctx.fillRect(drawRect.x - half, drawRect.y - half, handleSize, handleSize);
					ctx.fillRect(
						drawRect.x + drawRect.width - half,
						drawRect.y - half,
						handleSize,
						handleSize
					);
					ctx.fillRect(
						drawRect.x - half,
						drawRect.y + drawRect.height - half,
						handleSize,
						handleSize
					);
					ctx.fillRect(
						drawRect.x + drawRect.width - half,
						drawRect.y + drawRect.height - half,
						handleSize,
						handleSize
					);
				}
				ctx.restore();
			}
		}
		if (needsAnotherFrame) {
			scheduleRender();
		}

		if (selectionRect && selectionRect.width > 0 && selectionRect.height > 0) {
			const r = Math.min(captureRadiusWorld, selectionRect.width / 2, selectionRect.height / 2);
			ctx.save();
			ctx.fillStyle = selectionFill;
			ctx.strokeStyle = selectionStroke;
			ctx.lineWidth = 1.5 / camera.zoom;
			ctx.setLineDash([6 / camera.zoom, 4 / camera.zoom]);
			ctx.beginPath();
			ctx.roundRect(selectionRect.x, selectionRect.y, selectionRect.width, selectionRect.height, r);
			ctx.fill();
			ctx.stroke();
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

	function createHistorySnapshot(): HistorySnapshot {
		return {
			strokes: strokes.slice(),
			captureGroups: captureGroups.map((g) => ({ ...g, rect: { ...g.rect } }))
		};
	}

	function pushUndoSnapshot() {
		undoStack.push(createHistorySnapshot());
		if (undoStack.length > MAX_UNDO_HISTORY) {
			undoStack.shift();
		}
		redoStack = [];
		undoCount = undoStack.length;
		redoCount = 0;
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

		const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
		const onThemeChange = (e: MediaQueryListEvent) => {
			systemPrefersDark = e.matches;
			scheduleRender();
		};
		mediaQuery.addEventListener('change', onThemeChange);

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
			mediaQuery.removeEventListener('change', onThemeChange);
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

	function getCanvasPoint(e: MouseEvent): { sx: number; sy: number; wx: number; wy: number } {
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

	function computePopoverLayout(worldRect: Rect, currentCamera: Camera): PopoverLayout {
		const canvasRect = canvasEl?.getBoundingClientRect();
		const offsetX = canvasRect?.left ?? 0;
		const offsetY = canvasRect?.top ?? 0;

		const bottomRight = worldToScreen(
			worldRect.x + worldRect.width,
			worldRect.y + worldRect.height,
			currentCamera
		);
		const topLeft = worldToScreen(worldRect.x, worldRect.y, currentCamera);
		const margin = 16;

		const screenX = offsetX + topLeft.x;
		const screenY = offsetY + topLeft.y;
		const screenW = bottomRight.x - topLeft.x;
		const screenH = bottomRight.y - topLeft.y;

		const fitsInViewport =
			screenX >= margin &&
			screenY >= margin &&
			screenX + screenW <= window.innerWidth - margin &&
			screenY + screenH <= window.innerHeight - margin;

		if (
			screenW >= INLINE_POPOVER_MIN_WIDTH &&
			screenH >= INLINE_POPOVER_MIN_HEIGHT &&
			fitsInViewport
		) {
			const inset = 4;
			return {
				inline: true,
				left: screenX + inset,
				top: screenY + inset,
				width: screenW - inset * 2,
				height: screenH - inset * 2
			};
		}

		const popoverWidth = 400;
		const popoverHeight = 320;

		let left = offsetX + bottomRight.x + 14;
		if (left + popoverWidth > window.innerWidth - margin) {
			left = Math.max(margin, offsetX + topLeft.x - popoverWidth - 14);
		}
		left = Math.min(
			Math.max(margin, left),
			Math.max(margin, window.innerWidth - popoverWidth - margin)
		);

		let top = offsetY + topLeft.y;
		if (top + popoverHeight > window.innerHeight - margin) {
			top = window.innerHeight - popoverHeight - margin;
		}
		top = Math.max(margin, top);

		return { inline: false, left, top, width: null, height: null };
	}

	async function runCaptureGroup(group: CaptureGroup) {
		const controller = new AbortController();
		captureAbortControllers[group.id] = controller;

		try {
			const region =
				group.screenshotRegion ??
				(await exportRegionToPng(strokes, group.rect, {
					padding: 0,
					scale: 2,
					background: '#ffffff'
				}));
			if (controller.signal.aborted) return;

			const result = await activeProvider.recognize(region, {
				signal: controller.signal,
				onProgress: (progress) => {
					if (!controller.signal.aborted) {
						group.ocrProgress = progress;
					}
				}
			});
			if (controller.signal.aborted) return;

			group.latex = result.latex;
			group.ocrNote = result.note ?? null;
		} catch (err) {
			if (err instanceof DOMException && err.name === 'AbortError') return;
			group.ocrError = err instanceof Error ? err.message : 'OCR failed.';
		} finally {
			if (captureAbortControllers[group.id] === controller) {
				delete captureAbortControllers[group.id];
			}
			if (!controller.signal.aborted) {
				group.isRecognizing = false;
				group.ocrProgress = null;
				if (captureGroups.some((g) => g.id === group.id)) {
					group.open = true;
					scheduleRender();
				}
			}
		}
	}

	function toggleCapturePopover(id: string) {
		const group = captureGroups.find((g) => g.id === id);
		if (!group) return;
		hiddenCaptureIds = [];
		group.open = !group.open;
		if (!group.open) group.zoomed = false;
		scheduleRender();
	}

	function toggleCaptureZoom(id: string) {
		const group = captureGroups.find((g) => g.id === id);
		if (!group) return;

		const apply = () => {
			const nextZoomed = !group.zoomed;
			for (const g of captureGroups) {
				g.zoomed = false;
			}
			group.zoomed = nextZoomed;
			if (nextZoomed) {
				group.open = true;
			}
			scheduleRender();
		};

		const prefersReducedMotion =
			typeof window !== 'undefined' &&
			window.matchMedia('(prefers-reduced-motion: reduce)').matches;

		if (
			!prefersReducedMotion &&
			typeof document !== 'undefined' &&
			typeof document.startViewTransition === 'function'
		) {
			flushSync(() => {
				transitioningCaptureId = id;
			});
			const transition = document.startViewTransition(() => {
				flushSync(apply);
			});
			void transition.finished.finally(() => {
				if (transitioningCaptureId === id) {
					transitioningCaptureId = null;
				}
			});
		} else {
			apply();
		}
	}

	function rerunCaptureGroup(group: CaptureGroup) {
		captureAbortControllers[group.id]?.abort();
		delete captureAbortControllers[group.id];
		group.isRecognizing = true;
		group.ocrError = null;
		group.ocrNote = null;
		group.ocrProgress = null;
		group.modelLabel = activeModelSummary;
		void runCaptureGroup(group);
	}

	function deleteSelectedCaptureGroups() {
		if (selectedCaptureIds.length === 0) return;
		const selected = captureGroups.filter((g) => selectedCaptureSet.has(g.id));
		if (selected.length === 0) return;

		pushUndoSnapshot();
		const removeStrokes = collectStrokesForGroups(selected);
		if (removeStrokes.length > 0) {
			const removeStrokeIds: Record<string, true> = {};
			for (const s of removeStrokes) {
				removeStrokeIds[s.id] = true;
			}
			strokes = strokes.filter((s) => !removeStrokeIds[s.id]);
			strokeCount = strokes.length;
		}
		for (const g of selected) {
			captureAbortControllers[g.id]?.abort();
			delete captureAbortControllers[g.id];
			delete shrinkAnims[g.id];
		}
		captureGroups = captureGroups.filter((g) => !selectedCaptureSet.has(g.id));
		selectedCaptureIds = [];
		scheduleRender();
		schedulePersist();
	}

	function deleteCaptureGroup(id: string) {
		captureAbortControllers[id]?.abort();
		delete captureAbortControllers[id];
		delete shrinkAnims[id];
		selectedCaptureIds = selectedCaptureIds.filter((selectedId) => selectedId !== id);
		captureGroups = captureGroups.filter((g) => g.id !== id);
		scheduleRender();
	}

	function collectStrokesForGroups(groups: readonly CaptureGroup[]): Stroke[] {
		const seen: Record<string, true> = {};
		const result: Stroke[] = [];
		for (const g of groups) {
			if (g.screenshotCanvas) continue;
			for (const s of strokes) {
				if (!seen[s.id] && rectsIntersect(s.bounds, g.rect)) {
					seen[s.id] = true;
					result.push(s);
				}
			}
		}
		return result;
	}

	function copySelectedCaptureGroups() {
		const selected = captureGroups.filter((g) => selectedCaptureSet.has(g.id));
		if (selected.length === 0) return;

		let minX = Infinity;
		let minY = Infinity;
		let maxX = -Infinity;
		let maxY = -Infinity;
		for (const g of selected) {
			minX = Math.min(minX, g.rect.x);
			minY = Math.min(minY, g.rect.y);
			maxX = Math.max(maxX, g.rect.x + g.rect.width);
			maxY = Math.max(maxY, g.rect.y + g.rect.height);
		}

		const capturedStrokes = collectStrokesForGroups(selected).map((s) => ({
			id: s.id,
			color: s.color,
			baseWidth: s.baseWidth,
			bounds: { ...s.bounds },
			points: s.points.map((p) => ({ ...p }))
		}));

		copiedCaptures = {
			bounds: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
			items: selected.map((g) => ({
				rect: { ...g.rect },
				modelLabel: g.modelLabel,
				latex: g.latex,
				ocrNote: g.ocrNote,
				screenshotCanvas: g.screenshotCanvas,
				screenshotRegion: g.screenshotRegion
			})),
			strokes: capturedStrokes
		};
	}

	function pasteCopiedCaptures() {
		if (!copiedCaptures || copiedCaptures.items.length === 0) return;
		const stageWidth = canvasEl?.clientWidth || window.innerWidth;
		const stageHeight = canvasEl?.clientHeight || window.innerHeight;
		const anchor = screenToWorld(stageWidth / 2, stageHeight / 2, camera);
		const viewportOrigin = screenToWorld(0, 0, camera);
		const viewportBounds: Rect = {
			x: viewportOrigin.x,
			y: viewportOrigin.y,
			width: stageWidth / camera.zoom,
			height: stageHeight / camera.zoom
		};
		const targetBundleRect = placeTiledRect(
			anchor,
			copiedCaptures.bounds.width,
			copiedCaptures.bounds.height,
			captureGroups.map((g) => g.rect),
			viewportBounds,
			24 / camera.zoom
		);

		const dx = targetBundleRect.x - copiedCaptures.bounds.x;
		const dy = targetBundleRect.y - copiedCaptures.bounds.y;

		if (copiedCaptures.strokes.length > 0) {
			pushUndoSnapshot();
			for (const s of copiedCaptures.strokes) {
				const movedPoints = s.points.map((p) => ({
					x: p.x + dx,
					y: p.y + dy,
					pressure: p.pressure
				}));
				strokes.push({
					id: crypto.randomUUID(),
					color: s.color,
					baseWidth: s.baseWidth,
					bounds: {
						x: s.bounds.x + dx,
						y: s.bounds.y + dy,
						width: s.bounds.width,
						height: s.bounds.height
					},
					points: movedPoints
				});
			}
			strokeCount = strokes.length;
			schedulePersist();
		}

		const newIds: string[] = [];
		for (const item of copiedCaptures.items) {
			const id = crypto.randomUUID();
			newIds.push(id);
			captureGroups.push({
				id,
				rect: {
					x: item.rect.x + dx,
					y: item.rect.y + dy,
					width: item.rect.width,
					height: item.rect.height
				},
				modelLabel: item.modelLabel,
				latex: item.latex,
				ocrNote: item.ocrNote,
				ocrError: null,
				ocrProgress: null,
				isRecognizing: false,
				open: false,
				zoomed: false,
				copied: false,
				screenshotCanvas: item.screenshotCanvas,
				screenshotRegion: item.screenshotRegion
			});
		}
		selectedCaptureIds = newIds;
		scheduleRender();
	}

	async function addScreenshotCaptureGroup(
		sourceBlob: Blob,
		anchorWorld?: { x: number; y: number }
	) {
		const loaded = await loadImageBlobAsRegion(sourceBlob);
		const stageWidth = canvasEl?.clientWidth || window.innerWidth;
		const stageHeight = canvasEl?.clientHeight || window.innerHeight;
		const maxWorldW = (stageWidth * 0.65) / camera.zoom;
		const maxWorldH = (stageHeight * 0.55) / camera.zoom;
		const scale = Math.min(1, maxWorldW / loaded.region.width, maxWorldH / loaded.region.height);
		const worldW = Math.max(MIN_CAPTURE_SIZE, loaded.region.width * scale);
		const worldH = Math.max(MIN_CAPTURE_SIZE, loaded.region.height * scale);
		const anchor = anchorWorld ?? screenToWorld(stageWidth / 2, stageHeight / 2, camera);
		const viewportOrigin = screenToWorld(0, 0, camera);
		const viewportBounds: Rect = {
			x: viewportOrigin.x,
			y: viewportOrigin.y,
			width: stageWidth / camera.zoom,
			height: stageHeight / camera.zoom
		};
		const rect = placeTiledRect(
			anchor,
			worldW,
			worldH,
			captureGroups.map((g) => g.rect),
			viewportBounds,
			24 / camera.zoom
		);

		const group: CaptureGroup = {
			id: crypto.randomUUID(),
			rect,
			modelLabel: activeModelSummary,
			latex: '',
			ocrNote: null,
			ocrError: null,
			ocrProgress: null,
			isRecognizing: true,
			open: false,
			zoomed: false,
			copied: false,
			screenshotCanvas: loaded.canvas,
			screenshotRegion: loaded.region
		};
		captureGroups.push(group);
		selectedCaptureIds = [group.id];
		const reactiveGroup = captureGroups[captureGroups.length - 1];
		scheduleRender();
		void runCaptureGroup(reactiveGroup);
	}

	function extractImageFile(dataTransfer: DataTransfer | null): File | null {
		if (!dataTransfer) return null;
		if (dataTransfer.items) {
			for (const item of dataTransfer.items) {
				if (item.kind === 'file' && item.type.startsWith('image/')) {
					const file = item.getAsFile();
					if (file) return file;
				}
			}
		}
		if (dataTransfer.files) {
			for (const file of dataTransfer.files) {
				if (file.type.startsWith('image/')) {
					return file;
				}
			}
		}
		return null;
	}

	function handlePaste(e: ClipboardEvent) {
		if (isTypingTarget(e.target)) return;
		const file = extractImageFile(e.clipboardData);
		if (file) {
			e.preventDefault();
			void addScreenshotCaptureGroup(file);
			return;
		}
		if (copiedCaptures) {
			e.preventDefault();
			pasteCopiedCaptures();
		}
	}

	function handleDragOver(e: DragEvent) {
		if (!e.dataTransfer) return;
		const hasImage =
			Array.from(e.dataTransfer.items ?? []).some(
				(item) => item.kind === 'file' && item.type.startsWith('image/')
			) || Array.from(e.dataTransfer.files ?? []).some((file) => file.type.startsWith('image/'));
		if (!hasImage) return;
		e.preventDefault();
		e.dataTransfer.dropEffect = 'copy';
		isDragOver = true;
	}

	function handleDragLeave(e: DragEvent) {
		const currentTarget = e.currentTarget;
		if (
			currentTarget instanceof HTMLElement &&
			e.relatedTarget instanceof Node &&
			currentTarget.contains(e.relatedTarget)
		) {
			return;
		}
		isDragOver = false;
	}

	function handleDrop(e: DragEvent) {
		isDragOver = false;
		const file = extractImageFile(e.dataTransfer);
		if (!file) return;
		e.preventDefault();
		const canvasRect = canvasEl?.getBoundingClientRect();
		const dropWorld = canvasRect
			? screenToWorld(e.clientX - canvasRect.left, e.clientY - canvasRect.top, camera)
			: undefined;
		void addScreenshotCaptureGroup(file, dropWorld);
	}

	function openScreenshotPicker() {
		const input = document.createElement('input');
		input.type = 'file';
		input.accept = 'image/*';
		input.onchange = () => {
			const file = input.files?.[0];
			if (file && file.type.startsWith('image/')) {
				void addScreenshotCaptureGroup(file);
			}
		};
		input.click();
	}

	function findCaptureGroupAt(wx: number, wy: number): CaptureGroup | undefined {
		for (let i = captureGroups.length - 1; i >= 0; i--) {
			const g = captureGroups[i];
			if (
				wx >= g.rect.x &&
				wx <= g.rect.x + g.rect.width &&
				wy >= g.rect.y &&
				wy <= g.rect.y + g.rect.height
			) {
				return g;
			}
		}
		return undefined;
	}

	function createGroupDragState(
		groups: readonly CaptureGroup[],
		startWorld: { x: number; y: number },
		toggleOnClickId: string | null = null
	): GroupDragState {
		const origStrokes = collectStrokesForGroups(groups).map((s) => ({
			stroke: s,
			origPoints: s.points.map((p) => ({ ...p })),
			origBounds: { ...s.bounds }
		}));
		return {
			startWorld,
			items: groups.map((g) => ({ id: g.id, origRect: { ...g.rect } })),
			origStrokes,
			toggleOnClickId,
			undoTaken: false,
			moved: false
		};
	}

	function applyGroupDrag(state: GroupDragState, wx: number, wy: number) {
		const dx = wx - state.startWorld.x;
		const dy = wy - state.startWorld.y;
		if (!state.moved && Math.hypot(dx, dy) > 2 / camera.zoom) {
			state.moved = true;
		}
		for (const item of state.items) {
			const group = captureGroups.find((g) => g.id === item.id);
			if (!group) continue;
			group.rect = {
				x: item.origRect.x + dx,
				y: item.origRect.y + dy,
				width: item.origRect.width,
				height: item.origRect.height
			};
		}
		if (state.origStrokes.length > 0 && state.moved) {
			if (!state.undoTaken) {
				pushUndoSnapshot();
				state.undoTaken = true;
			}
			for (const item of state.origStrokes) {
				item.stroke.points = item.origPoints.map((p) => ({
					x: p.x + dx,
					y: p.y + dy,
					pressure: p.pressure
				}));
				item.stroke.bounds = {
					x: item.origBounds.x + dx,
					y: item.origBounds.y + dy,
					width: item.origBounds.width,
					height: item.origBounds.height
				};
			}
		}
		scheduleRender();
	}

	function finishGroupDragState(state: GroupDragState) {
		if (!state.moved && state.toggleOnClickId) {
			const removeId = state.toggleOnClickId;
			selectedCaptureIds = selectedCaptureIds.filter((id) => id !== removeId);
			scheduleRender();
		} else if (state.origStrokes.length > 0 && state.moved) {
			schedulePersist();
		}
	}

	function startHandleDrag(e: PointerEvent, group: CaptureGroup) {
		if (e.button !== 0) return;
		e.stopPropagation();
		if (!selectedCaptureSet.has(group.id)) {
			selectedCaptureIds = [group.id];
		}
		const target = e.currentTarget;
		if (target instanceof HTMLElement) {
			target.setPointerCapture(e.pointerId);
		}
		activePointerId = e.pointerId;
		const groupsToMove = captureGroups.filter((g) => selectedCaptureSet.has(g.id));
		draggingGroup = createGroupDragState(groupsToMove, {
			x: e.clientX / camera.zoom,
			y: e.clientY / camera.zoom
		});
		scheduleRender();
	}

	function moveHandleDrag(e: PointerEvent) {
		if (!draggingGroup || activePointerId !== e.pointerId) return;
		applyGroupDrag(draggingGroup, e.clientX / camera.zoom, e.clientY / camera.zoom);
	}

	function finishHandleDrag(e: PointerEvent) {
		if (!draggingGroup || activePointerId !== e.pointerId) return;
		activePointerId = null;
		finishGroupDragState(draggingGroup);
		draggingGroup = null;
	}

	function handleCanvasDblClick(e: MouseEvent) {
		if (!canvasEl) return;
		if (effectiveMode !== 'select' && effectiveMode !== 'capture' && !e.ctrlKey && !e.metaKey) {
			return;
		}
		const { wx, wy } = getCanvasPoint(e);
		const hit = findCaptureGroupAt(wx, wy);
		if (hit) {
			toggleCapturePopover(hit.id);
		}
	}

	function handlePopoverDblClick(e: MouseEvent, group: CaptureGroup) {
		if (group.zoomed) return;
		if (
			e.target instanceof Element &&
			e.target.closest('button, a, input, textarea, select, label')
		) {
			return;
		}
		toggleCapturePopover(group.id);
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

		if (mode === 'select' || e.ctrlKey || e.metaKey) {
			const hit = findCaptureGroupAt(wx, wy);
			const isMultiModifier = e.ctrlKey || e.metaKey || e.shiftKey;
			if (hit) {
				let toggleOnClickId: string | null = null;
				if (isMultiModifier) {
					if (selectedCaptureSet.has(hit.id)) {
						toggleOnClickId = hit.id;
					} else {
						selectedCaptureIds = [...selectedCaptureIds, hit.id];
					}
				} else if (!selectedCaptureSet.has(hit.id)) {
					selectedCaptureIds = [hit.id];
				}
				const activeSet = new Set(selectedCaptureIds);
				const groupsToMove = captureGroups.filter((g) => activeSet.has(g.id));
				draggingGroup = createGroupDragState(groupsToMove, { x: wx, y: wy }, toggleOnClickId);
			} else if (!isMultiModifier) {
				selectedCaptureIds = [];
			}
			scheduleRender();
		} else if (mode === 'write') {
			const pt: Point = { x: wx, y: wy, pressure: getPressure(e) };
			strokeSmoother = new StrokeSmoother();
			const initialPoints = strokeSmoother.start(pt, e.timeStamp);
			activeStroke = {
				id: crypto.randomUUID(),
				points: initialPoints,
				bounds: computeBounds(initialPoints, penWidth),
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
		if (!canvasEl) return;

		const { sx, sy, wx, wy } = getCanvasPoint(e);

		if (activePointerId === null) {
			if (effectiveMode === 'select') {
				const hit = findCaptureGroupAt(wx, wy);
				const nextHover = hit ? hit.id : null;
				if (nextHover !== hoveredCaptureId) {
					hoveredCaptureId = nextHover;
					scheduleRender();
				}
			} else if (hoveredCaptureId !== null) {
				hoveredCaptureId = null;
				scheduleRender();
			}
			return;
		}

		if (activePointerId !== e.pointerId) return;

		if (draggingGroup) {
			applyGroupDrag(draggingGroup, wx, wy);
			return;
		}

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

		if (activeStroke && strokeSmoother) {
			const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
			const samples = coalesced.length > 0 ? coalesced : [e];
			const minSpacing = MIN_STROKE_SCREEN_SPACING / camera.zoom;
			let added = false;

			for (const sample of samples) {
				const pos = sample === e ? { wx, wy } : getCanvasPoint(sample);
				const modeled = strokeSmoother.update(
					{ x: pos.wx, y: pos.wy, pressure: getPressure(sample) },
					sample.timeStamp,
					minSpacing
				);
				if (modeled.length > 0) {
					activeStroke.points.push(...modeled);
					added = true;
				}
			}

			if (added) {
				scheduleRender();
			}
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

		if (draggingGroup) {
			finishGroupDragState(draggingGroup);
			draggingGroup = null;
			return;
		}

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
			if (strokeSmoother) {
				const tail = strokeSmoother.finish(MIN_STROKE_SCREEN_SPACING / camera.zoom);
				if (tail.length > 0) {
					activeStroke.points.push(...tail);
				}
				strokeSmoother = null;
			}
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
				const tightRect = shrinkRectToStrokes(strokes, finalRect);
				if (tightRect) {
					const paddedRect: Rect = {
						x: tightRect.x - CAPTURE_PADDING,
						y: tightRect.y - CAPTURE_PADDING,
						width: tightRect.width + CAPTURE_PADDING * 2,
						height: tightRect.height + CAPTURE_PADDING * 2
					};
					const group: CaptureGroup = {
						id: crypto.randomUUID(),
						rect: paddedRect,
						modelLabel: activeModelSummary,
						latex: '',
						ocrNote: null,
						ocrError: null,
						ocrProgress: null,
						isRecognizing: true,
						open: false,
						zoomed: false,
						copied: false
					};
					captureGroups.push(group);
					selectedCaptureIds = [group.id];
					const reactiveGroup = captureGroups[captureGroups.length - 1];
					const prefersReducedMotion =
						typeof window !== 'undefined' &&
						window.matchMedia('(prefers-reduced-motion: reduce)').matches;
					if (!prefersReducedMotion) {
						shrinkAnims[group.id] = {
							from: finalRect,
							to: paddedRect,
							start: performance.now(),
							duration: 180
						};
					}
					scheduleRender();
					void runCaptureGroup(reactiveGroup);
				}
			} else {
				const hit = [...captureGroups]
					.reverse()
					.find(
						(g) =>
							finalRect.x >= g.rect.x &&
							finalRect.x <= g.rect.x + g.rect.width &&
							finalRect.y >= g.rect.y &&
							finalRect.y <= g.rect.y + g.rect.height
					);
				selectedCaptureIds = hit ? [hit.id] : [];
				scheduleRender();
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

	function restoreSnapshot(snapshot: HistorySnapshot) {
		strokes = snapshot.strokes;
		strokeCount = strokes.length;
		captureGroups = snapshot.captureGroups;
		const validIds: Record<string, true> = {};
		for (const g of captureGroups) {
			validIds[g.id] = true;
		}
		selectedCaptureIds = selectedCaptureIds.filter((id) => validIds[id]);
		undoCount = undoStack.length;
		redoCount = redoStack.length;
		scheduleRender();
		schedulePersist();
	}

	function undo() {
		const previous = undoStack.pop();
		if (!previous) return;
		redoStack.push(createHistorySnapshot());
		if (redoStack.length > MAX_UNDO_HISTORY) {
			redoStack.shift();
		}
		restoreSnapshot(previous);
	}

	function redo() {
		const next = redoStack.pop();
		if (!next) return;
		undoStack.push(createHistorySnapshot());
		if (undoStack.length > MAX_UNDO_HISTORY) {
			undoStack.shift();
		}
		restoreSnapshot(next);
	}

	function requestClearCanvas() {
		if (strokes.length === 0 && captureGroups.length === 0) return;
		clearConfirmOpen = true;
	}

	function confirmClearCanvas() {
		clearConfirmOpen = false;
		clearCanvas();
	}

	function attachClearDialog(dialog: HTMLDialogElement) {
		if (!dialog.open) {
			dialog.showModal();
		}
		const confirmBtn = dialog.querySelector<HTMLButtonElement>('[data-confirm-clear]');
		confirmBtn?.focus();
		return () => {
			if (dialog.open) {
				dialog.close();
			}
		};
	}

	function clearCanvas() {
		if (strokes.length === 0 && captureGroups.length === 0) return;
		pushUndoSnapshot();
		strokes = [];
		activeStroke = null;
		strokeSmoother = null;
		strokeCount = 0;
		for (const id of Object.keys(captureAbortControllers)) {
			captureAbortControllers[id]?.abort();
			delete captureAbortControllers[id];
		}
		for (const id of Object.keys(shrinkAnims)) {
			delete shrinkAnims[id];
		}
		captureGroups = [];
		selectedCaptureIds = [];
		hiddenCaptureIds = [];
		scheduleRender();
		schedulePersist();
	}

	function resetView() {
		camera = { x: 0, y: 0, zoom: 1 };
		scheduleRender();
		schedulePersist();
	}

	function fitAllContent() {
		if (!canvasEl) return;
		const rects: Rect[] = [...strokes.map((s) => s.bounds), ...captureGroups.map((g) => g.rect)];
		if (rects.length === 0) {
			resetView();
			return;
		}
		camera = fitCameraToRects(rects, canvasEl.clientWidth, canvasEl.clientHeight);
		scheduleRender();
		schedulePersist();
	}

	function closePopover(id?: string) {
		let changed = false;
		for (const group of captureGroups) {
			if ((group.open || group.zoomed) && (id === undefined || group.id === id)) {
				group.open = false;
				group.zoomed = false;
				changed = true;
			}
		}
		if (changed) {
			scheduleRender();
		}
	}

	async function copyForLlm(group: CaptureGroup) {
		if (!group.latex.trim()) return;
		await navigator.clipboard.writeText(formatForLlm(group.latex));
		group.copied = true;
		setTimeout(() => {
			group.copied = false;
		}, 1500);
	}

	function isTypingTarget(target: EventTarget | null): boolean {
		if (!(target instanceof HTMLElement)) return false;
		const tag = target.tagName;
		return tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || target.isContentEditable;
	}

	function handleKeyDown(e: KeyboardEvent) {
		ctrlPressed = e.ctrlKey || e.metaKey;

		if (clearConfirmOpen) {
			return;
		}

		if (e.key === 'Escape') {
			if (settingsOpen) {
				settingsOpen = false;
				return;
			}
			if (selectionStart || selectionRect) {
				selectionStart = null;
				selectionRect = null;
				scheduleRender();
				return;
			}
			const openGroups = captureGroups.filter((g) => g.open || g.zoomed);
			if (openGroups.length > 0) {
				hiddenCaptureIds = openGroups.map((g) => g.id);
				closePopover();
			} else if (hiddenCaptureIds.length > 0) {
				const restoreSet = new Set(hiddenCaptureIds);
				for (const group of captureGroups) {
					if (restoreSet.has(group.id)) {
						group.open = true;
					}
				}
				hiddenCaptureIds = [];
				scheduleRender();
			} else if (selectedCaptureIds.length > 0) {
				selectedCaptureIds = [];
				scheduleRender();
			}
			return;
		}

		if (isTypingTarget(e.target)) return;

		if (e.code === 'Space') {
			e.preventDefault();
			spacePressed = true;
		} else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
			e.preventDefault();
			if (e.shiftKey) {
				redo();
			} else {
				undo();
			}
		} else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'y') {
			e.preventDefault();
			redo();
		} else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c') {
			if (window.getSelection()?.toString()) return;
			if (selectedCaptureIds.length === 0) return;
			e.preventDefault();
			copySelectedCaptureGroups();
		} else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 's') {
			mode = 'select';
		} else if (e.key.toLowerCase() === 'w') {
			mode = 'write';
		} else if (e.key.toLowerCase() === 'e') {
			mode = 'erase';
		} else if (e.key.toLowerCase() === 'c') {
			mode = 'capture';
		} else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'x') {
			e.preventDefault();
			requestClearCanvas();
		} else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedCaptureIds.length > 0) {
			e.preventDefault();
			deleteSelectedCaptureGroups();
		} else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'f') {
			e.preventDefault();
			fitAllContent();
		} else if (e.key === '0') {
			resetView();
		} else if (e.key === '[') {
			toggleSidebar();
		}
	}

	function handleKeyUp(e: KeyboardEvent) {
		ctrlPressed = e.ctrlKey || e.metaKey;
		if (e.code === 'Space') {
			spacePressed = false;
		}
	}

	function handleWindowBlur() {
		ctrlPressed = false;
		spacePressed = false;
	}
</script>

<svelte:window
	onkeydown={handleKeyDown}
	onkeyup={handleKeyUp}
	onblur={handleWindowBlur}
	onpaste={handlePaste}
/>

<svelte:head>
	<title>Deriv — Math Scratchpad</title>
</svelte:head>

<div class={['workspace', { 'sidebar-thin': sidebarThin }]} data-theme={resolvedTheme}>
	<nav class="tool-rail" aria-label="Deriv toolbar">
		<div class="rail-main">
			<div class="rail-group" role="group" aria-label="Canvas mode">
				<button
					type="button"
					class={['tool-btn', 'mode-select', { active: effectiveMode === 'select' }]}
					onclick={() => (mode = 'select')}
					aria-label="Select"
					title="Select mode (S) or hold Ctrl"
				>
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<path d="M4 4l7.07 17 2.51-7.39L21 11.07z" />
					</svg>
					<span class="btn-label">Select</span>
					<kbd class="btn-shortcut">Ctrl or S</kbd>
				</button>
				<button
					type="button"
					class={['tool-btn', 'mode-write', { active: effectiveMode === 'write' }]}
					onclick={() => (mode = 'write')}
					aria-label="Write"
					title="Write mode (W)"
				>
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<path
							d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"
						/>
						<path d="m15 5 4 4" />
					</svg>
					<span class="btn-label">Write</span>
					<kbd class="btn-shortcut">W</kbd>
				</button>
				<button
					type="button"
					class={['tool-btn', 'mode-erase', { active: effectiveMode === 'erase' }]}
					onclick={() => (mode = 'erase')}
					aria-label="Erase"
					title="Erase strokes (E)"
				>
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<path
							d="M21 21H8a2 2 0 0 1-1.42-.587l-3.994-3.999a2 2 0 0 1 0-2.828l10-10a2 2 0 0 1 2.829 0l5.999 6a2 2 0 0 1 0 2.828L12.834 21"
						/>
						<path d="m5.082 11.09 8.828 8.828" />
					</svg>
					<span class="btn-label">Erase</span>
					<kbd class="btn-shortcut">E</kbd>
				</button>
				<button
					type="button"
					class="tool-btn"
					onclick={deleteSelectedCaptureGroups}
					disabled={selectedCaptureIds.length === 0}
					aria-label="Delete selected"
					title="Delete selected capture and strokes (Del)"
				>
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<path d="M3 6h18" />
						<path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
						<path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
					</svg>
					<span class="btn-label">Delete</span>
					<kbd class="btn-shortcut">Del</kbd>
				</button>
				<button
					type="button"
					class={['tool-btn', 'mode-capture', { active: effectiveMode === 'capture' }]}
					onclick={() => (mode = 'capture')}
					aria-label="Capture"
					title="Capture region for OCR (C)"
				>
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<path d="M3 7V5a2 2 0 0 1 2-2h2" />
						<path d="M17 3h2a2 2 0 0 1 2 2v2" />
						<path d="M21 17v2a2 2 0 0 1-2 2h-2" />
						<path d="M7 21H5a2 2 0 0 1-2-2v-2" />
					</svg>
					<span class="btn-label">Capture</span>
					<kbd class="btn-shortcut">C</kbd>
				</button>
				<button
					type="button"
					class="tool-btn"
					onclick={openScreenshotPicker}
					aria-label="Import screenshot"
					title="Import screenshot (or Ctrl+V to paste)"
				>
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<path d="M16 5h6" />
						<path d="M19 2v6" />
						<path d="M21 11.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5" />
						<path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
						<circle cx="9" cy="9" r="2" />
					</svg>
					<span class="btn-label">Import</span>
				</button>
				<button
					type="button"
					class="tool-btn"
					onclick={undo}
					disabled={undoCount === 0}
					aria-label="Undo"
					title="Undo (Ctrl+Z)"
				>
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<path d="M9 14 4 9l5-5" />
						<path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11" />
					</svg>
					<span class="btn-label">Undo</span>
					<kbd class="btn-shortcut">Ctrl+Z</kbd>
				</button>
				<button
					type="button"
					class="tool-btn"
					onclick={redo}
					disabled={redoCount === 0}
					aria-label="Redo"
					title="Redo (Ctrl+Y or Ctrl+Shift+Z)"
				>
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<path d="m15 14 5-5-5-5" />
						<path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13" />
					</svg>
					<span class="btn-label">Redo</span>
					<kbd class="btn-shortcut">Ctrl+Y</kbd>
				</button>
				<button
					type="button"
					class="tool-btn"
					onclick={requestClearCanvas}
					disabled={strokeCount === 0 && captureGroups.length === 0}
					aria-label="Clear"
					title="Clear canvas (X)"
				>
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<circle cx="12" cy="12" r="10" />
						<path d="m15 9-6 6" />
						<path d="m9 9 6 6" />
					</svg>
					<span class="btn-label">Clear</span>
					<kbd class="btn-shortcut">X</kbd>
				</button>
			</div>

			<div class="rail-divider"></div>

			<div class="rail-group size-group" role="group" aria-label="Pen size">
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

			<div class="rail-divider"></div>

			<div class="rail-group">
				<button
					type="button"
					class="tool-btn"
					onclick={fitAllContent}
					disabled={strokeCount === 0 && captureGroups.length === 0}
					aria-label="Center on content"
					title="Center on everything (F)"
				>
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<line x1="2" x2="5" y1="12" y2="12" />
						<line x1="19" x2="22" y1="12" y2="12" />
						<line x1="12" x2="12" y1="2" y2="5" />
						<line x1="12" x2="12" y1="19" y2="22" />
						<circle cx="12" cy="12" r="7" />
						<circle cx="12" cy="12" r="3" />
					</svg>
					<span class="btn-label">Center</span>
					<kbd class="btn-shortcut">F</kbd>
				</button>
				<button type="button" class="zoom-btn" onclick={resetView} title="Reset view (0)">
					{zoomPercent}%
				</button>
			</div>

			<div class="rail-divider"></div>

			<div class="rail-group provider-group">
				<button
					type="button"
					class={['tool-btn', 'model-trigger', { active: settingsOpen }]}
					onclick={() => (settingsOpen = !settingsOpen)}
					aria-label="OCR settings"
					aria-expanded={settingsOpen}
					title="OCR model: {activeModelSummary}"
				>
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<path d="M21 4h-7" />
						<path d="M10 4H3" />
						<path d="M21 12h-9" />
						<path d="M8 12H3" />
						<path d="M21 20h-5" />
						<path d="M12 20H3" />
						<path d="M14 2v4" />
						<path d="M8 10v4" />
						<path d="M16 18v4" />
					</svg>
					<span class="btn-label model-trigger-label">{activeModelSummary}</span>
				</button>
			</div>
		</div>

		<div class="rail-footer">
			<button
				type="button"
				class="tool-btn theme-btn"
				onclick={cycleTheme}
				aria-label="Theme: {themeLabel}"
				title="Theme: {themeLabel} (click to switch)"
			>
				{#if themePref === 'light'}
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<circle cx="12" cy="12" r="4" />
						<path d="M12 2v2" />
						<path d="M12 20v2" />
						<path d="m4.93 4.93 1.41 1.41" />
						<path d="m17.66 17.66 1.41 1.41" />
						<path d="M2 12h2" />
						<path d="M20 12h2" />
						<path d="m6.34 17.66-1.41 1.41" />
						<path d="m19.07 4.93-1.41 1.41" />
					</svg>
				{:else if themePref === 'dark'}
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<path
							d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"
						/>
					</svg>
				{:else}
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<path d="M12 2v2" />
						<path
							d="M14.837 16.385a6 6 0 1 1-7.223-7.222c.624-.147.97.66.715 1.248a4 4 0 0 0 5.26 5.259c.589-.255 1.396.09 1.248.715"
						/>
						<path d="M16 12a4 4 0 0 0-4-4" />
						<path d="m19 5-1.256 1.256" />
						<path d="M20 12h2" />
					</svg>
				{/if}
				<span class="btn-label">Theme: {themeLabel}</span>
			</button>
			<button
				type="button"
				class="tool-btn sidebar-toggle"
				onclick={toggleSidebar}
				aria-label={sidebarThin ? 'Expand sidebar' : 'Collapse sidebar'}
				title={sidebarThin ? 'Wide sidebar ([)' : 'Thin sidebar ([)'}
			>
				{#if sidebarThin}
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<rect width="18" height="18" x="3" y="3" rx="2" />
						<path d="M9 3v18" />
						<path d="m14 9 3 3-3 3" />
					</svg>
				{:else}
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<rect width="18" height="18" x="3" y="3" rx="2" />
						<path d="M9 3v18" />
						<path d="m16 15-3-3 3-3" />
					</svg>
				{/if}
				<span class="btn-label">Collapse</span>
				<kbd class="btn-shortcut">[</kbd>
			</button>

			<div class="brand-mark" role="img" aria-label="Deriv logo" title="Deriv">
				<svg class="brand-mark-svg" viewBox="0 0 170 64" fill="none" aria-hidden="true">
					<path
						d="M10.9 16.42C17.95 5.07 35.1 5.32 36.52 19.27C38.33 37.09 27.2 56.28 14.7 55.67C7.08 55.3 4.94 48.56 5.39 42.93C6.07 34.64 13.65 26.93 22.98 27.91C33.43 29.01 40.75 38.19 43.97 46.72"
						stroke="currentColor"
						stroke-width="6.6"
						stroke-linecap="butt"
					/>
					<path
						fill-rule="evenodd"
						d="M87.23 42.19H59.04C59.47 47.6 62.43 52.11 67.82 52.11C72.67 52.11 76.8 50.93 77.88 47.03H85.7C83.75 56.4 77.74 58.78 67.82 58.78C57.9 58.78 50.58 50.27 50.58 39.64C50.58 29.02 57.68 20.18 68.42 20.18C79.15 20.18 87.23 26.06 87.23 39.43V42.19ZM59.04 36.01H79.1C78.66 29.45 72.86 26.85 68.42 26.85C63.97 26.85 59.47 29.45 59.04 36.01Z"
						fill="currentColor"
					/>
					<path
						d="M93.11 20.87H100.78V26.9C102.3 22.89 106.89 20.18 111.44 20.18H113.23V28.46H109.13C104.69 28.46 100.78 32.69 100.78 39.03V58.33H93.11Z"
						fill="currentColor"
					/>
					<circle cx="122.52" cy="10.85" r="5.04" fill="currentColor" />
					<rect x="118.73" y="20.83" width="7.81" height="37.57" fill="currentColor" />
					<path
						d="M131.14 20.89H139.45L149.64 50.54L159.6 20.89H167.89L153.92 58.24H145.13Z"
						fill="currentColor"
					/>
				</svg>
			</div>
		</div>
	</nav>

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
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<path d="M18 6 6 18" />
						<path d="m6 6 12 12" />
					</svg>
				</button>
			</div>

			<label class="field">
				<span>OCR Provider</span>
				<select
					aria-label="OCR provider"
					bind:value={activeProviderId}
					onchange={() => {
						persistSettings();
						closePopover();
					}}
				>
					<option value="onnx-worker">{providers['onnx-worker'].label}</option>
					<option value="ollama">{providers.ollama.label}</option>
					<option value="byok">{providers.byok.label}</option>
					<option value="mock">{providers.mock.label}</option>
				</select>
			</label>

			{#if activeProviderId === 'onnx-worker'}
				<label class="field">
					<span>In-Browser ONNX Model</span>
					<select
						aria-label="In-Browser ONNX model"
						bind:value={onnxPresetId}
						onchange={persistSettings}
					>
						{#each ONNX_MODEL_PRESETS as preset (preset.id)}
							<option value={preset.id}>{preset.label}</option>
						{/each}
					</select>
				</label>
				<div class="cache-row">
					<p class="note">Models download once to your browser cache.</p>
					<button
						type="button"
						class="flush-cache-btn"
						onclick={handleFlushCache}
						aria-label="Flush cached models"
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
							<path d="M10 11v6" />
							<path d="M14 11v6" />
							<path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
							<path d="M3 6h18" />
							<path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
						</svg>
						<span>Flush cache</span>
					</button>
				</div>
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

	<main
		class={['canvas-stage', { 'drag-over': isDragOver }]}
		ondragover={handleDragOver}
		ondragleave={handleDragLeave}
		ondrop={handleDrop}
	>
		<canvas
			{@attach attachCanvas}
			class={[
				'canvas',
				{
					'pan-cursor': spacePressed || isPanning,
					'select-cursor': effectiveMode === 'select' && !spacePressed && !isPanning,
					'select-hover-cursor':
						effectiveMode === 'select' && hoveredCaptureId !== null && !spacePressed && !isPanning,
					'capture-cursor': effectiveMode === 'capture' && !spacePressed && !isPanning
				}
			]}
			onpointerdown={handlePointerDown}
			onpointermove={handlePointerMove}
			onpointerup={finishPointer}
			onpointercancel={finishPointer}
			ondblclick={handleCanvasDblClick}
			onwheel={handleWheel}
		></canvas>

		<div class="paper-grain" aria-hidden="true"></div>

		<div class="mode-guide" data-mode={effectiveMode} aria-live="polite">
			{#if effectiveMode === 'select'}
				<div class="guide-title">Select</div>
				<ul class="guide-list">
					<li>Click a capture to select · Drag to move</li>
					<li><kbd>Ctrl+C</kbd> copy · <kbd>Ctrl+V</kbd> paste</li>
					<li><kbd>Esc</kbd> deselect · <kbd>W</kbd> write</li>
				</ul>
			{:else if effectiveMode === 'write'}
				<div class="guide-title">Write</div>
				<ul class="guide-list">
					<li>Draw with pen or mouse</li>
					<li>Hold <kbd>Space</kbd> + drag to pan</li>
					<li>Scroll to zoom · <kbd>F</kbd> center · <kbd>0</kbd> reset</li>
				</ul>
			{:else if effectiveMode === 'erase'}
				<div class="guide-title">Erase</div>
				<ul class="guide-list">
					<li>Drag over strokes to erase</li>
					<li><kbd>Ctrl+Z</kbd> to undo</li>
					<li>Press <kbd>W</kbd> to write again</li>
				</ul>
			{:else}
				<div class="guide-title">Capture</div>
				<ul class="guide-list">
					<li>Drag a box around math for OCR</li>
					<li>Press <kbd>Esc</kbd> to cancel</li>
					<li>Press <kbd>W</kbd> to write again</li>
				</ul>
			{/if}
		</div>

		<footer class="hint" data-mode={effectiveMode}>
			{#if effectiveMode === 'select'}
				Click a capture to select · Drag to move · <kbd>Ctrl+C</kbd> copy · <kbd>Ctrl+V</kbd>
				paste · <kbd>Esc</kbd> deselect
			{:else if effectiveMode === 'write'}
				Draw with pen or mouse · Hold <kbd>Ctrl</kbd> to select · <kbd>Space</kbd> pan ·
				<kbd>S</kbd> select · <kbd>E</kbd> erase · <kbd>C</kbd> capture
			{:else if effectiveMode === 'erase'}
				Drag over strokes to erase · <kbd>Ctrl+Z</kbd> to undo · Press <kbd>W</kbd> to write
			{:else}
				Drag a box around your derivation to capture · Press <kbd>W</kbd> to return to Write mode
			{/if}
		</footer>
	</main>

	{#each captureGroups as group (group.id)}
		{#if group.open}
			{@const layout = computePopoverLayout(group.rect, camera)}
			{@const katexHtml = renderKatex(group.latex)}
			{#if group.zoomed}
				<div
					class="modal-backdrop"
					role="presentation"
					onclick={() => toggleCaptureZoom(group.id)}
				></div>
			{/if}
			<aside
				class={[
					'popover',
					{
						inline: !group.zoomed && layout.inline,
						zoomed: group.zoomed,
						'select-passthrough': !group.zoomed && effectiveMode === 'select'
					}
				]}
				style:view-transition-name={group.id === transitioningCaptureId
					? 'capture-popover-zoom'
					: undefined}
				style:left={group.zoomed ? undefined : `${layout.left}px`}
				style:top={group.zoomed ? undefined : `${layout.top}px`}
				style:width={layout.width !== null ? `${layout.width}px` : undefined}
				style:height={!group.zoomed && layout.height !== null ? `${layout.height}px` : undefined}
				style:min-height={group.zoomed && layout.height !== null ? `${layout.height}px` : undefined}
				aria-label="Captured LaTeX result"
				ondblclick={(e) => handlePopoverDblClick(e, group)}
			>
				{#if group.zoomed}
					<div class="modal-actions" role="group" aria-label="Capture actions">
						<button
							type="button"
							class="tab-btn"
							onclick={() => rerunCaptureGroup(group)}
							disabled={group.isRecognizing}
							aria-label="Re-run OCR"
							title="Re-run OCR"
						>
							<svg
								class={{ 'blob-spin': group.isRecognizing }}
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
								<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
								<path d="M21 3v5h-5" />
							</svg>
						</button>
						<button
							type="button"
							class={['tab-btn', 'copy-capture-btn', { copied: group.copied }]}
							onclick={() => copyForLlm(group)}
							disabled={group.isRecognizing || !group.latex.trim()}
							aria-label={group.copied ? 'Copied for LLM' : 'Copy for LLM'}
							title={group.copied ? 'Copied!' : 'Copy for LLM'}
						>
							{#if group.copied}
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
									<path d="M20 6 9 17l-5-5" />
								</svg>
							{:else}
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
									<rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
									<path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
								</svg>
							{/if}
						</button>
						<button
							type="button"
							class="tab-btn"
							onclick={() => toggleCaptureZoom(group.id)}
							aria-label="Exit zoomed view"
							title="Exit zoomed view"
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
								<path d="M4 14h6v6" />
								<path d="M20 10h-6V4" />
								<path d="m14 10 7-7" />
								<path d="m3 21 7-7" />
							</svg>
						</button>
						<button
							type="button"
							class="tab-btn delete-capture-btn"
							onclick={() => deleteCaptureGroup(group.id)}
							aria-label="Delete capture"
							title="Delete capture"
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
								<path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
								<path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
							</svg>
						</button>
						<button
							type="button"
							class="tab-btn"
							onclick={() => closePopover(group.id)}
							aria-label="Close"
							title="Close"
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
								<path d="M18 6 6 18" />
								<path d="m6 6 12 12" />
							</svg>
						</button>
					</div>
				{/if}
				<div class="popover-body">
					{#if group.isRecognizing}
						<div class="progress-wrap">
							<p class="status">
								{group.ocrProgress?.message ?? `Running ${activeProvider.label}…`}
							</p>
							{#if typeof group.ocrProgress?.progress === 'number'}
								<progress value={group.ocrProgress.progress} max="100"></progress>
							{/if}
						</div>
					{:else if group.ocrError}
						<p class="error">{group.ocrError}</p>
					{:else}
						<div class="katex-box">
							{#if katexHtml}
								<!-- eslint-disable-next-line svelte/no-at-html-tags -->
								{@html katexHtml}
							{:else}
								<span class="placeholder">Type LaTeX below to preview…</span>
							{/if}
						</div>

						<textarea
							class="latex-input"
							aria-label="LaTeX source"
							placeholder="Edit LaTeX…"
							bind:value={group.latex}
							rows="2"
							spellcheck="false"></textarea>
					{/if}

					<span class="popover-model" title={group.ocrNote ?? group.modelLabel}>
						{group.ocrNote ?? group.modelLabel}
					</span>
				</div>
			</aside>
		{/if}
	{/each}

	{#if captureGroups.length > 0}
		{@const stageRect = canvasEl?.getBoundingClientRect()}
		{@const stageLeft = stageRect?.left ?? 0}
		{@const stageTop = stageRect?.top ?? 0}
		<div class="capture-tabs">
			{#each captureGroups as group (group.id)}
				{@const anchor = worldToScreen(
					group.rect.x + group.rect.width / 2,
					group.rect.y + group.rect.height,
					camera
				)}
				<div
					class={[
						'capture-tab',
						{
							open: group.open,
							selected: selectedCaptureSet.has(group.id),
							error: Boolean(group.ocrError)
						}
					]}
					style:left="{stageLeft + anchor.x}px"
					style:top="{stageTop + anchor.y - 10}px"
					role="group"
					aria-label="Capture actions"
					onpointerdown={(e) => {
						e.stopPropagation();
						if (!selectedCaptureSet.has(group.id)) {
							selectedCaptureIds = [group.id];
						}
						scheduleRender();
					}}
				>
					<button
						type="button"
						class="tab-btn tab-drag-handle"
						onpointerdown={(e) => startHandleDrag(e, group)}
						onpointermove={moveHandleDrag}
						onpointerup={finishHandleDrag}
						onpointercancel={finishHandleDrag}
						aria-label="Move capture"
						title="Drag to move"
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
							<circle cx="9" cy="6" r="1" />
							<circle cx="9" cy="12" r="1" />
							<circle cx="9" cy="18" r="1" />
							<circle cx="15" cy="6" r="1" />
							<circle cx="15" cy="12" r="1" />
							<circle cx="15" cy="18" r="1" />
						</svg>
					</button>
					<button
						type="button"
						class="tab-btn"
						onclick={() => rerunCaptureGroup(group)}
						disabled={group.isRecognizing}
						aria-label="Re-run OCR"
						title="Re-run OCR"
					>
						<svg
							class={{ 'blob-spin': group.isRecognizing }}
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
							<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
							<path d="M21 3v5h-5" />
						</svg>
					</button>
					<button
						type="button"
						class={['tab-btn', 'copy-capture-btn', { copied: group.copied }]}
						onclick={() => copyForLlm(group)}
						disabled={group.isRecognizing || !group.latex.trim()}
						aria-label={group.copied ? 'Copied for LLM' : 'Copy for LLM'}
						title={group.copied ? 'Copied!' : 'Copy for LLM'}
					>
						{#if group.copied}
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
								<path d="M20 6 9 17l-5-5" />
							</svg>
						{:else}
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
								<rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
								<path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
							</svg>
						{/if}
					</button>
					<button
						type="button"
						class="tab-btn"
						onclick={() => toggleCaptureZoom(group.id)}
						aria-label={group.zoomed ? 'Exit zoomed view' : 'Zoom formula to modal'}
						title={group.zoomed ? 'Exit zoomed view' : 'Zoom to modal'}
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
							<path d="M15 3h6v6" />
							<path d="M9 21H3v-6" />
							<path d="m21 3-7 7" />
							<path d="m3 21 7-7" />
						</svg>
					</button>
					<button
						type="button"
						class="tab-btn delete-capture-btn"
						onclick={() => deleteCaptureGroup(group.id)}
						aria-label="Delete capture"
						title="Delete capture"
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
							<path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
							<path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
						</svg>
					</button>
					<button
						type="button"
						class={['tab-btn', 'toggle-capture-btn', { open: group.open }]}
						onclick={() => toggleCapturePopover(group.id)}
						aria-label={group.open ? 'Close captured formula' : 'Open captured formula'}
						aria-expanded={group.open}
						title={group.open ? 'Collapse' : 'Open captured formula'}
					>
						{#if group.open}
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
								<path d="M18 6 6 18" />
								<path d="m6 6 12 12" />
							</svg>
						{:else if group.ocrError}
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
								<circle cx="12" cy="12" r="10" />
								<line x1="12" x2="12" y1="8" y2="12" />
								<line x1="12" x2="12.01" y1="16" y2="16" />
							</svg>
						{:else}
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
								<path
									d="M18 7V5a1 1 0 0 0-1-1H6.5a.5.5 0 0 0-.4.8l4.5 6a2 2 0 0 1 0 2.4l-4.5 6a.5.5 0 0 0 .4.8H17a1 1 0 0 0 1-1v-2"
								/>
							</svg>
						{/if}
					</button>
				</div>
			{/each}
		</div>
	{/if}

	{#if clearConfirmOpen}
		<dialog
			class="confirm-dialog"
			aria-labelledby="clear-dialog-title"
			aria-describedby="clear-dialog-desc"
			{@attach attachClearDialog}
			oncancel={(e) => {
				e.preventDefault();
				clearConfirmOpen = false;
			}}
			onclick={(e) => {
				if (e.target === e.currentTarget) {
					clearConfirmOpen = false;
				}
			}}
		>
			<div class="confirm-dialog-body">
				<h2 id="clear-dialog-title">Clear canvas?</h2>
				<p id="clear-dialog-desc">
					This removes all drawn strokes and capture groups from the current scratchpad.
				</p>
				<div class="confirm-dialog-actions">
					<button
						type="button"
						class="confirm-cancel-btn"
						onclick={() => (clearConfirmOpen = false)}
					>
						Cancel <kbd>Esc</kbd>
					</button>
					<button
						type="button"
						class="confirm-danger-btn"
						data-confirm-clear
						onclick={confirmClearCanvas}
					>
						Clear canvas <kbd>Enter</kbd>
					</button>
				</div>
			</div>
		</dialog>
	{/if}
</div>

<style>
	:global(html, body) {
		margin: 0;
		padding: 0;
		width: 100%;
		height: 100%;
		overflow: hidden;
	}

	.workspace {
		position: relative;
		width: 100vw;
		height: 100dvh;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		overflow: hidden;
		user-select: none;
		color: var(--color-fg);
		background: var(--color-shell);
	}

	/* Base / mobile: recessed shell rail behind the elevated canvas sheet */
	.tool-rail {
		position: relative;
		z-index: 1;
		width: 100%;
		box-sizing: border-box;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 8px 12px 6px;
		background: transparent;
		flex-shrink: 0;
	}

	.rail-main {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}

	.rail-group {
		display: flex;
		align-items: center;
		gap: 3px;
	}

	.rail-divider {
		width: 1px;
		height: 18px;
		background: var(--color-border-subtle);
	}

	/* Elevated main canvas sheet sitting on top of the shell/gutter */
	.canvas-stage {
		position: relative;
		z-index: 10;
		flex: 1;
		min-width: 0;
		min-height: 0;
		margin: 0 8px 8px;
		border-radius: var(--radius-sheet-sm);
		border: 1px solid var(--color-border-subtle);
		background: var(--color-bg);
		box-shadow: var(--shadow-sheet);
		overflow: hidden;
	}

	.canvas-stage.drag-over {
		border-color: var(--color-info);
		box-shadow:
			var(--shadow-sheet),
			inset 0 0 0 2px color-mix(in oklch, var(--color-info) 45%, transparent);
	}

	.canvas {
		display: block;
		width: 100%;
		height: 100%;
		touch-action: none;
		cursor: crosshair;
		background-color: var(--color-bg);
		color: var(--color-fg);
		caret-color: var(--color-canvas-dot);
		accent-color: var(--color-info);
		text-decoration-color: var(--color-selection-fill);
	}

	.canvas.pan-cursor {
		cursor: grab;
	}

	.canvas.select-cursor {
		cursor: default;
	}

	.canvas.select-hover-cursor {
		cursor: pointer;
	}

	.canvas.capture-cursor {
		cursor: cell;
	}

	/* Subtle warm-paper grain texture over the canvas */
	.paper-grain {
		position: absolute;
		inset: 0;
		pointer-events: none;
		opacity: var(--grain-opacity);
		background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 160 160' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
		background-size: 160px 160px;
	}

	.rail-footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		flex-shrink: 0;
	}

	button.sidebar-toggle {
		display: none;
		color: var(--color-fg-subtle);
	}

	button.sidebar-toggle:hover:not(:disabled) {
		color: var(--color-fg);
	}

	/* Bottom brand mark living in the shell gutter */
	.brand-mark {
		display: flex;
		align-items: center;
		flex-shrink: 0;
		width: 22px;
		height: 30px;
		overflow: hidden;
		color: var(--color-fg);
		transition: width var(--motion) ease;
	}

	.brand-mark-svg {
		display: block;
		flex-shrink: 0;
		width: auto;
		height: 26px;
	}

	/* Floating top-left mode guide on the canvas (always visible, near the sidebar) */
	.mode-guide {
		position: absolute;
		top: 14px;
		left: 14px;
		z-index: 15;
		pointer-events: none;
		display: flex;
		flex-direction: column;
		gap: 6px;
		max-width: min(260px, calc(100% - 28px));
		padding: 10px 12px;
		border-radius: var(--radius-sheet-sm);
		border: 1px solid var(--color-border-subtle);
		background: color-mix(in oklab, var(--color-bg-muted) 92%, transparent);
		color: var(--color-fg-muted);
		font-size: var(--text-xs);
		line-height: 1.45;
		box-shadow: var(--shadow-sm);
		backdrop-filter: blur(8px);
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease,
			color var(--motion) ease;
	}

	.mode-guide[data-mode='erase'] {
		background: var(--color-warning-subtle);
		border-color: color-mix(in oklab, var(--color-warning) 35%, transparent);
	}

	.mode-guide[data-mode='capture'] {
		background: var(--color-info-subtle);
		border-color: color-mix(in oklab, var(--color-info) 35%, transparent);
	}

	.guide-title {
		font-size: var(--text-xs);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--color-fg);
	}

	.mode-guide[data-mode='erase'] .guide-title {
		color: var(--color-warning);
	}

	.mode-guide[data-mode='capture'] .guide-title {
		color: var(--color-info);
	}

	.guide-list {
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	/* Floating bottom hint pill (shown on mobile and thin desktop sidebar) */
	.hint {
		position: absolute;
		bottom: 14px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 10;
		max-width: calc(100vw - 120px);
		font-size: var(--text-sm);
		line-height: var(--leading-tight);
		color: var(--color-fg-muted);
		background: color-mix(in oklab, var(--color-bg-subtle) 92%, transparent);
		padding: 6px 12px;
		border-radius: var(--radius-md);
		border: 1px solid var(--color-border-subtle);
		pointer-events: none;
		text-align: center;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease,
			color var(--motion) ease;
	}

	.hint[data-mode='erase'] {
		background: color-mix(in oklab, var(--color-warning-subtle) 94%, transparent);
		border-color: color-mix(in oklab, var(--color-warning) 40%, transparent);
		color: var(--color-warning);
	}

	.hint[data-mode='capture'] {
		background: color-mix(in oklab, var(--color-info-subtle) 94%, transparent);
		border-color: color-mix(in oklab, var(--color-info) 40%, transparent);
		color: var(--color-info);
	}

	kbd {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		padding: 1px 5px;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-xs);
		background: var(--color-bg-muted);
		color: var(--color-fg);
	}

	button {
		border: 1px solid transparent;
		background: transparent;
		color: var(--color-fg);
		font-size: var(--text-sm);
		font-weight: 500;
		line-height: var(--leading-tight);
		letter-spacing: -0.006em;
		font-variant-numeric: tabular-nums;
		padding: 7px 10px;
		border-radius: var(--radius-sm);
		cursor: pointer;
		white-space: nowrap;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease,
			color var(--motion) ease,
			opacity var(--motion) ease;
	}

	.tool-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		overflow: hidden;
	}

	.tool-btn svg {
		flex-shrink: 0;
	}

	.btn-label,
	.btn-shortcut {
		display: none;
		transition: opacity var(--motion) ease;
	}

	.btn-shortcut {
		margin-left: auto;
		font-size: var(--text-xs);
		opacity: 0.65;
	}

	.tool-btn.active .btn-shortcut {
		background: transparent;
		border-color: color-mix(in oklab, currentColor 32%, transparent);
		color: currentColor;
		opacity: 0.85;
	}

	button:hover:not(:disabled):not(.active) {
		background: var(--color-accent-subtle);
	}

	button.mode-erase:hover:not(:disabled):not(.active) {
		background: var(--color-warning-subtle);
		color: var(--color-warning);
	}

	button.mode-capture:hover:not(:disabled):not(.active) {
		background: var(--color-info-subtle);
		color: var(--color-info);
	}

	button:disabled {
		opacity: 0.38;
		cursor: not-allowed;
	}

	button.active {
		background: var(--color-accent);
		color: var(--color-accent-fg);
	}

	button.active:hover:not(:disabled) {
		opacity: 0.88;
	}

	button.mode-erase.active {
		background: var(--color-warning-subtle);
		border-color: color-mix(in oklab, var(--color-warning) 45%, transparent);
		color: var(--color-warning);
	}

	button.mode-erase.active:hover:not(:disabled) {
		opacity: 1;
		border-color: color-mix(in oklab, var(--color-warning) 70%, transparent);
	}

	button.mode-capture.active {
		background: var(--color-info-subtle);
		border-color: color-mix(in oklab, var(--color-info) 45%, transparent);
		color: var(--color-info);
	}

	button.mode-capture.active:hover:not(:disabled) {
		opacity: 1;
		border-color: color-mix(in oklab, var(--color-info) 70%, transparent);
	}

	button.size-btn {
		padding: 5px 8px;
		font-size: var(--text-xs);
		font-weight: 600;
	}

	.model-trigger-label {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.cache-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.cache-row .note {
		flex: 1;
	}

	.flush-cache-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 6px 10px;
		font-size: var(--text-xs);
		color: var(--color-fg-muted);
		background: var(--color-bg-muted);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-sm);
		white-space: nowrap;
		flex-shrink: 0;
	}

	.flush-cache-btn:hover {
		color: var(--color-danger);
		background: var(--color-danger-subtle);
		border-color: color-mix(in oklab, var(--color-danger) 35%, transparent);
	}

	.theme-btn {
		color: var(--color-fg-subtle);
	}

	.toast {
		position: fixed;
		top: 14px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 30;
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--color-accent-fg);
		background: var(--color-accent);
		padding: 7px 14px;
		border-radius: var(--radius-pill);
		box-shadow: var(--shadow-popover);
	}

	.settings-panel {
		position: fixed;
		top: 96px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 25;
		width: 340px;
		max-width: calc(100vw - 24px);
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-popover);
		padding: 14px;
		display: flex;
		flex-direction: column;
		gap: 12px;
		user-select: text;
	}

	/* Desktop: recessed left gutter behind the elevated rounded canvas sheet */
	@media (min-width: 768px) {
		.workspace {
			flex-direction: row;
		}

		.tool-rail {
			width: 224px;
			height: 100%;
			flex-direction: column;
			justify-content: space-between;
			align-items: stretch;
			padding: 16px 10px;
			overflow-x: hidden;
			overflow-y: auto;
			transition: width var(--motion) ease;
		}

		.rail-main {
			flex-direction: column;
			flex-wrap: nowrap;
			align-items: stretch;
			gap: 10px;
		}

		.rail-group {
			flex-direction: column;
			align-items: stretch;
			gap: 4px;
		}

		/* Keep identical height & left icon inset in both wide (224px) and thin (68px) modes */
		.tool-btn {
			height: 36px;
			padding: 0 15px;
			justify-content: flex-start;
		}

		.btn-label,
		.btn-shortcut {
			display: inline;
		}

		.size-group {
			flex-direction: row;
			gap: 2px;
		}

		.size-group .size-btn {
			flex: 1;
			min-width: 0;
			height: 28px;
			padding: 0;
			text-align: center;
		}

		.zoom-btn {
			height: 32px;
			padding: 0 4px;
			text-align: center;
		}

		.rail-divider {
			width: 100%;
			height: 1px;
		}

		.hint {
			display: none;
		}

		.rail-footer {
			flex-direction: column;
			align-items: stretch;
			gap: 10px;
		}

		button.sidebar-toggle {
			display: inline-flex;
		}

		.brand-mark {
			width: 90px;
			height: 32px;
			padding-left: 13px;
			box-sizing: border-box;
		}

		.brand-mark-svg {
			height: 28px;
		}

		.canvas-stage {
			margin: 12px 12px 12px 0;
			border-radius: var(--radius-sheet);
		}

		.mode-guide {
			border-radius: var(--radius-sheet);
		}

		.settings-panel {
			top: 50%;
			left: 240px;
			transform: translateY(-50%);
		}

		/* Thin desktop sidebar: icons stay pinned to exact same coordinates; labels clip & fade cleanly */
		.workspace.sidebar-thin .tool-rail {
			width: 68px;
		}

		.workspace.sidebar-thin .btn-label,
		.workspace.sidebar-thin .btn-shortcut {
			opacity: 0;
			pointer-events: none;
		}

		.workspace.sidebar-thin .size-group {
			flex-direction: column;
			gap: 4px;
		}

		.workspace.sidebar-thin .size-group .size-btn {
			flex: none;
			width: 100%;
			height: 28px;
		}

		.workspace.sidebar-thin .zoom-btn {
			font-size: var(--text-xs);
		}

		/* Clips right in the gap between 'd' (21px) and 'e' (22.1px) without moving 'd' by 1px */
		.workspace.sidebar-thin .brand-mark {
			width: 34.5px;
		}

		.workspace.sidebar-thin .settings-panel {
			left: 84px;
		}
	}

	.popover {
		position: fixed;
		z-index: 26;
		box-sizing: border-box;
		width: 380px;
		max-width: calc(100vw - 32px);
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-popover);
		padding: 0;
		display: flex;
		flex-direction: column;
		user-select: text;
	}

	.popover.inline {
		box-sizing: border-box;
		max-width: none;
	}

	.popover.select-passthrough {
		pointer-events: none;
	}

	.modal-backdrop {
		position: fixed;
		inset: 0;
		z-index: 38;
		background: light-dark(
			color-mix(in oklab, var(--stone-900) 24%, transparent),
			color-mix(in oklab, var(--obsidian-975) 60%, transparent)
		);
	}

	.popover.zoomed {
		z-index: 39;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%) scale(1.35);
		max-width: calc(74vw - 32px);
		max-height: calc(74dvh - 32px);
	}

	.modal-actions {
		position: absolute;
		bottom: 10px;
		left: 50%;
		transform: translateX(-50%);
		display: inline-flex;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		box-shadow: var(--shadow-sm);
		overflow: hidden;
		background: var(--color-bg-subtle);
	}

	.popover-body {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 14px;
		overflow-y: auto;
		flex: 1;
		min-height: 0;
	}

	.popover.inline .popover-body,
	.popover.zoomed .popover-body {
		padding: 14px 14px 50px;
	}

	.capture-tabs {
		position: fixed;
		inset: 0;
		pointer-events: none;
		z-index: 27;
		overflow: hidden;
	}

	.capture-tab {
		position: absolute;
		pointer-events: auto;
		transform: translate(-50%, -100%);
		display: inline-flex;
		align-items: stretch;
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		box-shadow: var(--shadow-sm);
		overflow: hidden;
	}

	.capture-tab.selected {
		border-color: var(--color-info);
		box-shadow:
			0 0 0 2px color-mix(in oklch, var(--color-info) 28%, transparent),
			var(--shadow-sm);
	}

	.capture-tab.error {
		border-color: var(--color-danger);
	}

	.tab-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 28px;
		padding: 0;
		border: none;
		border-radius: 0;
		background: transparent;
		color: var(--color-fg-muted);
	}

	.tab-btn + .tab-btn {
		border-left: 1px solid var(--color-border-subtle);
	}

	.tab-btn:hover:not(:disabled) {
		background: var(--color-bg-muted);
		color: var(--color-fg);
	}

	.tab-drag-handle {
		cursor: grab;
		touch-action: none;
	}

	.tab-drag-handle:active {
		cursor: grabbing;
	}

	.confirm-dialog {
		margin: auto;
		padding: 0;
		width: min(380px, calc(100vw - 32px));
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		background: var(--color-bg-subtle);
		color: var(--color-fg);
		box-shadow: var(--shadow-popover);
	}

	.confirm-dialog::backdrop {
		background: light-dark(
			color-mix(in oklab, var(--stone-900) 28%, transparent),
			color-mix(in oklab, var(--obsidian-975) 64%, transparent)
		);
	}

	.confirm-dialog-body {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 18px;
	}

	.confirm-dialog-body h2 {
		margin: 0;
		font-size: var(--text-base);
		font-weight: 600;
		line-height: 1.3;
	}

	.confirm-dialog-body p {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--color-fg-muted);
		line-height: 1.45;
		text-wrap: pretty;
	}

	.confirm-dialog-actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		margin-top: 6px;
	}

	.confirm-cancel-btn,
	.confirm-danger-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		height: 34px;
		padding: 0 12px;
		border-radius: var(--radius-md);
		font-size: var(--text-sm);
		font-weight: 500;
		line-height: 1;
		cursor: pointer;
	}

	.confirm-cancel-btn:focus-visible,
	.confirm-danger-btn:focus-visible {
		outline: none;
		box-shadow:
			0 0 0 2px var(--color-bg-subtle),
			0 0 0 4px var(--color-focus);
	}

	.confirm-cancel-btn {
		border: 1px solid var(--color-border);
		background: var(--color-bg-muted);
		color: var(--color-fg);
	}

	.confirm-cancel-btn:hover {
		background: var(--color-bg);
	}

	.confirm-danger-btn {
		border: 1px solid transparent;
		background: var(--color-danger);
		color: var(--color-accent-fg);
	}

	.confirm-danger-btn:hover {
		filter: brightness(1.06);
	}

	.confirm-dialog-actions kbd {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		opacity: 0.78;
	}

	.toggle-capture-btn {
		color: var(--color-accent);
	}

	.capture-tab.error .toggle-capture-btn {
		color: var(--color-danger);
	}

	.blob-spin {
		animation: blob-spin 0.9s linear infinite;
	}

	@keyframes blob-spin {
		to {
			transform: rotate(360deg);
		}
	}

	:global(::view-transition-group(capture-popover-zoom)) {
		z-index: 100;
		animation-duration: 220ms;
		animation-timing-function: cubic-bezier(0.2, 0, 0, 1);
	}

	@media (prefers-reduced-motion: reduce) {
		.blob-spin {
			animation: none;
		}
	}

	.popover-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		font-size: var(--text-lg);
		letter-spacing: -0.015em;
	}

	.close-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 5px;
	}

	.copy-capture-btn.copied {
		color: var(--color-success);
		background: var(--color-success-subtle);
	}

	.delete-capture-btn:hover {
		color: var(--color-danger);
		background: var(--color-danger-subtle);
	}

	.progress-wrap {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	progress {
		width: 100%;
		height: 6px;
		accent-color: var(--color-accent);
	}

	.note {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--color-fg-muted);
		background: var(--color-bg-muted);
		padding: 8px 10px;
		border-radius: var(--radius-sm);
	}

	.status {
		margin: 0;
		font-size: var(--text-base);
		color: var(--color-fg-muted);
	}

	.error {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--color-danger);
		background: var(--color-danger-subtle);
		padding: 8px 10px;
		border-radius: var(--radius-sm);
	}

	.katex-box {
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: var(--radius-md);
		padding: 12px;
		min-height: 56px;
		overflow-x: auto;
		background: var(--color-bg);
	}

	.katex-box :global(.katex-display) {
		margin: 0;
	}

	.placeholder {
		font-size: var(--text-sm);
		color: var(--color-fg-subtle);
	}

	.latex-input {
		width: 100%;
		flex: 1;
		min-height: 56px;
		box-sizing: border-box;
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		line-height: 1.5;
		padding: 8px 10px;
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-sm);
		background: var(--color-bg-muted);
		color: var(--color-fg);
		resize: none;
		transition:
			border-color var(--motion) ease,
			background-color var(--motion) ease;
	}

	.latex-input:hover {
		border-color: var(--color-border);
	}

	.latex-input:focus {
		outline: none;
		border-color: var(--color-focus);
		background: var(--color-bg-subtle);
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 5px;
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--color-fg-muted);
	}

	.field input,
	.field select,
	textarea {
		width: 100%;
		box-sizing: border-box;
		font-size: var(--text-sm);
		padding: 7px 10px;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-bg-subtle);
		color: var(--color-fg);
		transition: border-color var(--motion) ease;
	}

	.field input:hover,
	.field select:hover,
	textarea:hover {
		border-color: var(--color-border-strong);
	}

	textarea {
		font-family: var(--font-mono);
		padding: 9px 10px;
		resize: vertical;
	}

	code {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		background: var(--color-bg-muted);
		padding: 1px 5px;
		border-radius: var(--radius-xs);
	}

	.popover-model {
		font-size: var(--text-xs);
		color: var(--color-fg-subtle);
		border-top: 1px solid var(--color-border-subtle);
		padding-top: 8px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
</style>
