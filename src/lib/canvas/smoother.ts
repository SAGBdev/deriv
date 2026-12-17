import type { Point } from './types';

export interface StrokeSmootherOptions {
	/** Natural angular frequency (rad/s) of the critically damped nib spring. */
	omega?: number;
	/** Maximum physics substep duration in seconds. */
	maxSubstep?: number;
}

const DEFAULT_OMEGA = 105;
const ADAPTIVE_LAG_THRESHOLD = 2;
const ADAPTIVE_LAG_SPAN = 20;
const ADAPTIVE_MAX_BOOST = 0.8;
const DEFAULT_MAX_SUBSTEP = 1 / 120;
const MIN_DT = 1 / 240;
const MAX_DT = 0.05;
const SETTLE_STEP_DT = 1 / 240;
const MAX_SETTLE_STEPS = 16;

/**
 * Physics-based handwriting path modeler using an exact critically damped
 * 2D spring-damper system. A virtual ink nib with position and velocity is
 * pulled toward incoming pointer samples without overshoot, filtering jitter
 * while preserving deliberate corners and curves.
 */
export class StrokeSmoother {
	private readonly omega: number;
	private readonly maxSubstep: number;

	private x = 0;
	private y = 0;
	private vx = 0;
	private vy = 0;
	private pressure = 0.5;

	private targetX = 0;
	private targetY = 0;
	private targetPressure = 0.5;

	private lastEmittedX = 0;
	private lastEmittedY = 0;
	private lastTimeStamp = 0;
	private started = false;

	constructor(options: StrokeSmootherOptions = {}) {
		this.omega = options.omega ?? DEFAULT_OMEGA;
		this.maxSubstep = options.maxSubstep ?? DEFAULT_MAX_SUBSTEP;
	}

	start(point: Point, timeStamp: number): Point[] {
		this.x = point.x;
		this.y = point.y;
		this.vx = 0;
		this.vy = 0;
		this.pressure = point.pressure;

		this.targetX = point.x;
		this.targetY = point.y;
		this.targetPressure = point.pressure;

		this.lastEmittedX = point.x;
		this.lastEmittedY = point.y;
		this.lastTimeStamp = timeStamp;
		this.started = true;

		return [{ x: point.x, y: point.y, pressure: point.pressure }];
	}

	update(target: Point, timeStamp: number, minSpacing: number): Point[] {
		if (!this.started) {
			return this.start(target, timeStamp);
		}

		const rawDt = (timeStamp - this.lastTimeStamp) / 1000;
		const dt =
			Number.isFinite(rawDt) && rawDt > 0 ? Math.min(MAX_DT, Math.max(MIN_DT, rawDt)) : MIN_DT;
		this.lastTimeStamp = timeStamp;

		const prevTargetX = this.targetX;
		const prevTargetY = this.targetY;
		const prevTargetPressure = this.targetPressure;

		this.targetX = target.x;
		this.targetY = target.y;
		this.targetPressure = target.pressure;

		const steps = Math.max(1, Math.ceil(dt / this.maxSubstep));
		const stepDt = dt / steps;
		const minSpacingSq = minSpacing * minSpacing;
		const emitted: Point[] = [];

		for (let i = 1; i <= steps; i++) {
			const t = i / steps;
			const subTx = prevTargetX + (target.x - prevTargetX) * t;
			const subTy = prevTargetY + (target.y - prevTargetY) * t;
			const subTp = prevTargetPressure + (target.pressure - prevTargetPressure) * t;

			this.stepSpring(subTx, subTy, subTp, stepDt);

			const dx = this.x - this.lastEmittedX;
			const dy = this.y - this.lastEmittedY;
			if (dx * dx + dy * dy >= minSpacingSq) {
				this.lastEmittedX = this.x;
				this.lastEmittedY = this.y;
				emitted.push({ x: this.x, y: this.y, pressure: this.pressure });
			}
		}

		return emitted;
	}

	finish(minSpacing: number): Point[] {
		if (!this.started) return [];

		const minSpacingSq = minSpacing * minSpacing;
		const settleThresholdSq = minSpacing * 0.5 * (minSpacing * 0.5);
		const emitted: Point[] = [];

		for (let i = 0; i < MAX_SETTLE_STEPS; i++) {
			const remX = this.targetX - this.x;
			const remY = this.targetY - this.y;
			if (remX * remX + remY * remY <= settleThresholdSq) {
				break;
			}

			this.stepSpring(this.targetX, this.targetY, this.targetPressure, SETTLE_STEP_DT);

			const dx = this.x - this.lastEmittedX;
			const dy = this.y - this.lastEmittedY;
			if (dx * dx + dy * dy >= minSpacingSq) {
				this.lastEmittedX = this.x;
				this.lastEmittedY = this.y;
				emitted.push({ x: this.x, y: this.y, pressure: this.pressure });
			}
		}

		const finalDx = this.targetX - this.lastEmittedX;
		const finalDy = this.targetY - this.lastEmittedY;
		if (finalDx * finalDx + finalDy * finalDy > 1e-6) {
			this.x = this.targetX;
			this.y = this.targetY;
			this.pressure = this.targetPressure;
			this.lastEmittedX = this.targetX;
			this.lastEmittedY = this.targetY;
			emitted.push({ x: this.targetX, y: this.targetY, pressure: this.targetPressure });
		}

		this.started = false;
		return emitted;
	}

	private stepSpring(tx: number, ty: number, tp: number, dt: number): void {
		// Exact analytical solution for a critically damped spring (zeta = 1):
		// p'' + 2*w*p' + w^2*(p - T) = 0
		// Boost stiffness smoothly when lag grows so fast strokes & sharp corners stay crisp.
		const lag = Math.hypot(tx - this.x, ty - this.y);
		const boost =
			lag > ADAPTIVE_LAG_THRESHOLD
				? Math.min(ADAPTIVE_MAX_BOOST, (lag - ADAPTIVE_LAG_THRESHOLD) / ADAPTIVE_LAG_SPAN)
				: 0;
		const w = this.omega * (1 + boost);
		const e = Math.exp(-w * dt);

		const dx = this.x - tx;
		const dy = this.y - ty;
		const bx = this.vx + w * dx;
		const by = this.vy + w * dy;

		this.x = tx + (dx + bx * dt) * e;
		this.y = ty + (dy + by * dt) * e;
		this.vx = (this.vx - w * bx * dt) * e;
		this.vy = (this.vy - w * by * dt) * e;

		this.pressure += (tp - this.pressure) * (1 - e);
	}
}
