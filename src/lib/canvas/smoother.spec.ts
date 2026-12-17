import { describe, expect, it } from 'vitest';
import { StrokeSmoother } from './smoother';

describe('StrokeSmoother', () => {
	it('preserves a stationary single-point dot without extra tail points', () => {
		const smoother = new StrokeSmoother();
		const start = smoother.start({ x: 42, y: 18, pressure: 0.6 }, 100);
		const tail = smoother.finish(1.5);

		expect(start).toEqual([{ x: 42, y: 18, pressure: 0.6 }]);
		expect(tail).toEqual([]);
	});

	it('approaches a straight target without overshooting (critically damped)', () => {
		const smoother = new StrokeSmoother({ omega: 80 });
		const pts = smoother.start({ x: 0, y: 0, pressure: 0.5 }, 0);

		for (let i = 1; i <= 10; i++) {
			pts.push(...smoother.update({ x: 100, y: 0, pressure: 0.5 }, i * 16, 1));
		}
		pts.push(...smoother.finish(1));

		expect(pts.length).toBeGreaterThan(2);
		for (const p of pts) {
			expect(p.x).toBeGreaterThanOrEqual(0);
			expect(p.x).toBeLessThanOrEqual(100 + 1e-6);
			expect(Math.abs(p.y)).toBeLessThan(1e-6);
		}
		expect(pts[pts.length - 1]).toEqual({ x: 100, y: 0, pressure: 0.5 });
	});

	it('attenuates high-frequency perpendicular jitter along a stroke', () => {
		const smoother = new StrokeSmoother({ omega: 65 });
		const rawJitter = 12;
		const pts = smoother.start({ x: 0, y: 0, pressure: 0.5 }, 0);

		for (let i = 1; i <= 20; i++) {
			const y = i % 2 === 0 ? rawJitter : -rawJitter;
			pts.push(...smoother.update({ x: i * 10, y, pressure: 0.5 }, i * 16, 1.5));
		}

		const maxAbsY = Math.max(...pts.map((p) => Math.abs(p.y)));
		expect(maxAbsY).toBeLessThan(rawJitter);
	});

	it('handles zero or backwards timestamps safely without NaN', () => {
		const smoother = new StrokeSmoother();
		const pts = smoother.start({ x: 10, y: 10, pressure: 0.5 }, 500);
		pts.push(...smoother.update({ x: 40, y: 30, pressure: 0.7 }, 500, 1));
		pts.push(...smoother.update({ x: 70, y: 50, pressure: 0.8 }, 490, 1));
		pts.push(...smoother.finish(1));

		expect(pts.length).toBeGreaterThan(1);
		for (const p of pts) {
			expect(Number.isFinite(p.x)).toBe(true);
			expect(Number.isFinite(p.y)).toBe(true);
			expect(Number.isFinite(p.pressure)).toBe(true);
		}
	});

	it('tracks sharp corners tighter with default adaptive stiffness than low fixed omega', () => {
		const runCorner = (omega?: number) => {
			const smoother = new StrokeSmoother(omega ? { omega } : {});
			const pts = smoother.start({ x: 0, y: 0, pressure: 0.5 }, 0);
			for (let i = 1; i <= 5; i++) {
				pts.push(...smoother.update({ x: i * 10, y: 0, pressure: 0.5 }, i * 8, 1));
			}
			for (let i = 1; i <= 5; i++) {
				pts.push(...smoother.update({ x: 50, y: i * 10, pressure: 0.5 }, (5 + i) * 8, 1));
			}
			pts.push(...smoother.finish(1));
			// Minimum distance from the true 90-degree corner at (50, 0)
			return Math.min(...pts.map((pt) => Math.hypot(pt.x - 50, pt.y)));
		};

		const adaptiveDist = runCorner();
		const slowDist = runCorner(45);
		expect(adaptiveDist).toBeLessThan(slowDist);
	});
});
