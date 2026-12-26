// CFrames as Roblox lists them: x, y, z, then the rotation matrix row by row. Angles are in degrees.
export const IDENTITY = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a) => scale(a, 1 / (len(a) || 1));
export const lerp = (a, b, t) => add(a, scale(sub(b, a), t));

export function mul(a, b) {
	const out = new Array(12);
	for (let r = 0; r < 3; r++) {
		const [x, y, z] = [a[3 + r * 3], a[4 + r * 3], a[5 + r * 3]];
		out[r] = a[r] + x * b[0] + y * b[1] + z * b[2];
		for (let c = 0; c < 3; c++) out[3 + r * 3 + c] = x * b[3 + c] + y * b[6 + c] + z * b[9 + c];
	}
	return out;
}

export const point = (cf, p) => mul(cf, [p[0], p[1], p[2], 1, 0, 0, 0, 1, 0, 0, 0, 1]).slice(0, 3);
export const axis = (cf, i) => [cf[3 + i], cf[6 + i], cf[9 + i]];

// Turn about Y first, then tip about X, then roll about Z (Roblox's fromOrientation order).
export function pose(at = [0, 0, 0], rot = [0, 0, 0]) {
	const [x, y, z] = rot.map((d) => (d * Math.PI) / 180);
	const [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
	return [
		at[0], at[1], at[2],
		cy * cz + sy * sx * sz, sy * sx * cz - cy * sz, sy * cx,
		cx * sz, cx * cz, -sx,
		cy * sx * sz - sy * cz, cy * sx * cz + sy * sz, cy * cx,
	]; // prettier-ignore
}

// Centered between a and b with -Z pointing at b, X level where possible.
export function between(a, b, roll = 0) {
	const back = unit(sub(a, b));
	let right = cross([0, 1, 0], back);
	right = len(right) < 1e-4 ? [1, 0, 0] : unit(right);
	const up = cross(back, right);
	const mid = lerp(a, b, 0.5);
	const cf = [...mid, right[0], up[0], back[0], right[1], up[1], back[1], right[2], up[2], back[2]];
	return roll ? mul(cf, pose([0, 0, 0], [0, 0, roll])) : cf;
}
