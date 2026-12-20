export type CanvasMode = 'select' | 'write' | 'erase';

export interface Point {
	x: number;
	y: number;
	pressure: number;
}

export interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface Stroke {
	id: string;
	points: Point[];
	bounds: Rect;
	color: string;
	baseWidth: number;
}

export interface Camera {
	x: number;
	y: number;
	zoom: number;
}

export interface ExportOptions {
	padding?: number;
	scale?: number;
	background?: string;
	strokeColorOverride?: string;
	strokeWidthOverride?: number;
}

export interface ExportedRegion {
	blob: Blob;
	base64?: string;
	dataUrl?: string;
	width: number;
	height: number;
}
