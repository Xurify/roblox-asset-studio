// Geometry faults a picture can hide: parts that float, and flat faces that flicker because they share a plane.
import { axis, dot, sub, cross, len, scale } from "./cframe.js";
import { boundsOf, partsOf } from "./spec.js";

const TOUCH = 0.06; // studs of daylight still counted as touching
const SAME_PLANE = 0.004;

const axesOf = (cf) => [axis(cf, 0), axis(cf, 1), axis(cf, 2)];

// Balls and cylinders are tested a little smaller than their box, so a corner of empty air doesn't count as contact.
function solid(p) {
	const round = p.shape === "Ball" ? [0.9, 0.9, 0.9] : p.shape === "Cylinder" ? [1, 0.86, 0.86] : [1, 1, 1];
	return { p, at: p.cf.slice(0, 3), axes: axesOf(p.cf), half: p.size.map((s, i) => (s / 2) * round[i]) };
}

export function touching(a, b, slack = TOUCH) {
	const d = sub(b.at, a.at);
	const tests = [...a.axes, ...b.axes];
	for (const x of a.axes) for (const y of b.axes) tests.push(cross(x, y));
	for (const t of tests) {
		const l = len(t);
		if (l < 1e-6) continue;
		const n = scale(t, 1 / l);
		const reach = [a, b].reduce((s, o) => s + o.axes.reduce((q, ax, i) => q + Math.abs(dot(ax, n)) * o.half[i], 0), 0);
		if (Math.abs(dot(d, n)) > reach + slack) return false;
	}
	return true;
}

// Neighbour candidates through a coarse grid, so a model of a thousand parts stays quick.
function pairs(list, cell = 4) {
	const grid = new Map();
	const boxes = list.map((s) => boundsOf([s.p]));
	boxes.forEach((b, i) => {
		for (let x = Math.floor((b.min[0] - 0.1) / cell); x <= Math.floor((b.max[0] + 0.1) / cell); x++)
			for (let y = Math.floor((b.min[1] - 0.1) / cell); y <= Math.floor((b.max[1] + 0.1) / cell); y++)
				for (let z = Math.floor((b.min[2] - 0.1) / cell); z <= Math.floor((b.max[2] + 0.1) / cell); z++) {
					const k = `${x},${y},${z}`;
					if (!grid.has(k)) grid.set(k, []);
					grid.get(k).push(i);
				}
	});
	const seen = new Set();
	const out = [];
	for (const ids of grid.values())
		for (let i = 0; i < ids.length; i++)
			for (let j = i + 1; j < ids.length; j++) {
				const k = ids[i] * list.length + ids[j];
				if (seen.has(k)) continue;
				seen.add(k);
				const [a, b] = [boxes[ids[i]], boxes[ids[j]]];
				if ([0, 1, 2].every((n) => a.min[n] <= b.max[n] + 0.1 && b.min[n] <= a.max[n] + 0.1)) out.push([ids[i], ids[j]]);
			}
	return out;
}

// Groups of parts with nothing holding them up. `ground` is the height the model stands on.
export function floating(root, ground = 0) {
	const list = partsOf(root).map(solid);
	const parent = list.map((_, i) => i);
	const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
	for (const [i, j] of pairs(list)) if (find(i) !== find(j) && touching(list[i], list[j])) parent[find(i)] = find(j);
	const held = new Set();
	list.forEach((s, i) => boundsOf([s.p]).min[1] <= ground + TOUCH && held.add(find(i)));
	const loose = new Map();
	list.forEach((s, i) => {
		const g = find(i);
		if (!held.has(g)) loose.set(g, [...(loose.get(g) || []), s.p]);
	});
	return [...loose.values()];
}

// Pairs of flat faces that lie in one plane, face the same way and overlap: they shimmer in Roblox.
export function flicker(root) {
	const list = partsOf(root).filter((p) => p.class === "Part" && (p.shape || "Block") === "Block").map(solid);
	const out = [];
	for (const [i, j] of pairs(list)) {
		const [a, b] = [list[i], list[j]];
		if (String(a.p.color) === String(b.p.color) && a.p.material === b.p.material) continue;
		let hit = false;
		for (let u = 0; u < 3 && !hit; u++)
			for (let v = 0; v < 3 && !hit; v++) {
				const same = dot(a.axes[u], b.axes[v]);
				if (Math.abs(same) < 0.99999) continue;
				for (const side of [1, -1]) {
					const n = scale(a.axes[u], side);
					if (n[1] < -0.9) continue; // undersides are never seen
					const pa = dot(a.at, n) + a.half[u];
					const pb = dot(b.at, n) + b.half[v];
					if (Math.abs(pa - pb) > SAME_PLANE) continue;
					// Overlap inside the plane, tested along both parts' in-plane axes.
					const d = sub(b.at, a.at);
					const spans = [0, 1, 2].filter((k) => k !== u).map((k) => a.axes[k]);
					spans.push(...[0, 1, 2].filter((k) => k !== v).map((k) => b.axes[k]));
					const lap = Math.min(
						...spans.map((s) => {
							const reach = [a, b].reduce((q, o) => q + o.axes.reduce((w, ax, k) => w + Math.abs(dot(ax, s)) * o.half[k], 0), 0);
							return reach - Math.abs(dot(d, s));
						})
					);
					if (lap > 0.05) hit = true;
				}
			}
		if (hit) out.push([a.p, b.p]);
	}
	return out;
}
