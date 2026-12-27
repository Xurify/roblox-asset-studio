import { COLORS, aged, drum, mix, mossCluster, mossOn, rad, rgb, shade } from "./maker.js";

// ---- windows and doors: origin at the middle of the opening's foot, outside face toward -Z -------------------

function archPieces(m, w, y, z, depth, thick, color, material) {
	const n = Math.max(5, Math.round(w * 1.6)) | 1;
	const r = w / 2 + thick / 2;
	for (let i = 0; i < n; i++) {
		const a = ((i + 0.5) / n) * 180;
		m.within([0, y, z], [0, 0, a - 90], () => m.block("Arch", [((Math.PI * (r + thick / 2)) / n) * 1.03, thick + (i % 2) * 0.03, depth + (i % 2) * 0.03], [0, r, 0], m.vary(color, 0.06), material));
	}
}

// The hole for an arch is square, so its two upper corners are filled with the wall's own stuff, set back a little.
function spandrel(m, w, square, face, t, fill) {
	if (!fill) return;
	m.block("Wall", [w, w / 2, t - 0.62], [0, square + w / 4, face + 0.62 + (t - 0.62) / 2], fill.color, fill.material);
	const c = w * 0.15;
	for (const x of [-1, 1]) m.block("Wall", [c, c, t - 0.1], [x * (w / 2 - c / 2), square + w / 2 - c / 2, 0.03], fill.color, fill.material);
}

export function windowUnit(m, { w, h, t = 0.8, arch = false, frame, trim, lit = false, shutters = "", box = false, age = 0, bloom = "#e2734f", fill }) {
	const f = 0.24;
	const face = -t / 2;
	const square = arch ? h - w / 2 : h;
	const wood = (k = 1) => aged(m, shade(frame, k), age);
	const zPane = face + (lit ? 0.26 : 0.34);
	let glass;
	if (lit) {
		// Recessed warm room behind real glass: shaded ceiling, parted curtains, warm glowing interior and lamp/sill hints.
		const zBack = zPane + 0.34;
		const lowerWall = rgb("#cf9149");
		const upperWall = rgb("#8c5a2e");
		const drapeColor = rgb("#e8d7b4");
		m.block("Behind", [w, square, 0.12], [0, square / 2, zBack], lowerWall, "SmoothPlastic");
		if (arch) {
			spandrel(m, w, square, face, t, fill);
			// Set the arch cylinder just behind the main wall so its bottom half never cuts across the room below.
			m.cylinder("Behind", w, 0.12, [0, square, zBack + 0.04], rgb("#a66f38"), "SmoothPlastic", "z");
		}
		// Shaded upper wall/ceiling depth band inside the room (skipped on arches so the arch glows warmly above).
		if (!arch) {
			const ceilH = Math.max(0.28, square * 0.24);
			m.block("Interior", [w - 0.08, ceilH, 0.07], [0, square - ceilH / 2, zBack - 0.055], upperWall, "SmoothPlastic");
		}
		// Warm glowing hearth/lamp core inside the room instead of filling the whole pane flat yellow.
		const lampX = m.range(-0.1, 0.1) * w;
		const glowW = Math.max(0.45, w * 0.62);
		const glowH = Math.max(0.45, square * 0.58);
		m.block("Glow", [glowW, glowH, 0.06], [lampX * 0.5, Math.max(glowH * 0.5, square * 0.38), zBack - 0.07], rgb("#ebb05c"), "Neon", undefined, { castShadow: false });
		// Parted cream-linen curtains on left and right plus a neat top valance (on square windows) frame the warm room.
		const cw = Math.max(0.24, w * 0.21);
		for (const side of [-1, 1]) {
			m.block("Curtain", [cw, square * 0.96, 0.07], [side * (w / 2 - cw * 0.5 - 0.04), square * 0.49, zPane + 0.13], m.vary(drapeColor, 0.035), "Fabric", [0, 0, side * -3], { castShadow: false });
		}
		if (!arch) {
			m.block("Curtain", [w - 0.12, Math.max(0.22, square * 0.13), 0.08], [0, square - Math.max(0.11, square * 0.065), zPane + 0.12], m.vary(shade(drapeColor, 0.95), 0.03), "Fabric", undefined, { castShadow: false });
		}
		// Subtle dark interior sill/tabletop edge and a small silhouetted tabletop object (candle/bottle) inside the room.
		m.block("Interior", [w - 0.18, Math.max(0.16, square * 0.09), 0.08], [0, Math.max(0.08, square * 0.045), zPane + 0.16], rgb("#4c311d"), "Wood", undefined, { castShadow: false });
		m.cylinder("Interior", Math.min(0.22, w * 0.09), Math.min(0.42, square * 0.18), [lampX + w * 0.14, Math.max(0.22, square * 0.14), zPane + 0.17], rgb("#3d2616"), "SmoothPlastic", "y", { castShadow: false });
		// Semi-transparent glass pane in front keeps specular reflections while letting the warm room read through.
		glass = m.block("Pane", [w - 0.06, square - 0.06, 0.07], [0, square / 2, zPane], rgb("#ffe5ba"), "Glass", undefined, { transparency: 0.66, reflectance: 0.14 });
		if (arch) m.cylinder("Pane", w - 0.06, 0.06, [0, square, zPane], rgb("#ffe5ba"), "Glass", "z", { transparency: 0.66, reflectance: 0.14 });
		m.light(glass, COLORS.glow, { kind: "SurfaceLight", face: "Front", range: 11, brightness: 0.9, angle: 110 });
	} else {
		const pane = mix(COLORS.glass, [70, 88, 96], 0.35);
		const glassExtra = { transparency: 0.25, reflectance: 0.12 };
		const back = rgb("#3b4247");
		// A dark board behind the glass, so a window never looks through an empty shell.
		m.block("Behind", [w, square, 0.28], [0, square / 2, zPane + 0.17], back, "SmoothPlastic");
		glass = m.block("Pane", [w - 0.06, square - 0.06, 0.1], [0, square / 2, zPane], pane, "Glass", undefined, glassExtra);
		if (arch) {
			spandrel(m, w, square, face, t, fill);
			m.cylinder("Behind", w, 0.28, [0, square, zPane + 0.165], back, "SmoothPlastic", "z");
			m.cylinder("Pane", w - 0.06, 0.08, [0, square, zPane], pane, "Glass", "z", glassExtra);
		}
	}
	for (const x of [-1, 1]) m.block("Jamb", [f, square, 0.42], [x * (w / 2 - f / 2 + 0.03), square / 2, face + 0.12], wood(), "Wood");
	if (!arch) m.block("Head", [w + 0.7, 0.36, 0.56], [0, h + 0.16, face + 0.06], trim ? m.vary(trim, 0.04) : wood(0.94), trim ? "Slate" : "Wood");
	else archPieces(m, w - 0.02, square, face + 0.06, 0.5, 0.36, trim || frame, trim ? "Slate" : "Wood");
	m.block("Sill", [w + 0.8, 0.26, 0.78], [0, -0.1, face - 0.06], trim ? m.vary(trim, 0.04) : wood(1.05), trim ? "Slate" : "Wood");
	// Glazing bars
	const cols = Math.max(2, Math.round(w / 1.4));
	const rows = Math.max(1, Math.round(square / 1.7));
	for (let i = 1; i < cols; i++) {
		const x = -w / 2 + (w * i) / cols;
		const extra = arch ? Math.sqrt(Math.max(0, (w / 2) ** 2 - x * x)) - 0.08 : 0;
		m.block("Bar", [0.12, square + extra, 0.16], [x, (square + extra) / 2, zPane - 0.06], wood(1.04), "Wood");
	}
	for (let i = 1; i < rows + (arch ? 1 : 0); i++) m.block("Bar", [w - 0.4, 0.12, 0.14], [0, (square * i) / rows, zPane - 0.055], wood(1.02), "Wood");
	if (shutters) {
		const c = rgb(shutters);
		const sw = w * 0.52;
		for (const x of [-1, 1])
			m.within([x * (w / 2 + sw / 2 + 0.16), 0, face - 0.1], [0, x * m.range(1, 5), 0], () => {
				const n = Math.max(2, Math.round(sw / 0.5));
				for (let k = 0; k < n; k++) m.block("Shutter", [sw / n - 0.03, square * m.near(0.008), 0.14], [-sw / 2 + (sw * (k + 0.5)) / n, square / 2, 0], aged(m, c, age), "Wood");
				for (const y of [0.18, 0.8]) m.block("Batten", [sw - 0.1, 0.24, 0.12], [0, square * y, -0.1], aged(m, shade(c, 0.86), age), "Wood");
			});
	}
	if (box) {
		m.block("Window box", [w + 0.3, 0.55, 0.72], [0, -0.48, face - 0.42], aged(m, shade(frame, 0.9), age), "Wood");
		m.block("Soil", [w + 0.1, 0.1, 0.5], [0, -0.2, face - 0.5], COLORS.soil, "Ground");
		const n = Math.max(4, Math.round(w * 2.4));
		for (let i = 0; i < n; i++) {
			const x = -w / 2 + (w * (i + m.range(0.25, 0.75))) / n;
			const d = m.range(0.36, 0.62);
			const y = -0.1 + d * 0.26 + m.range(-0.04, 0.08);
			const z = face - 0.5 + m.range(-0.14, 0.1);
			m.ball("Leaves", d, [x, y, z], m.vary(shade(COLORS.leaf, m.range(0.9, 1.12)), 0.08), "Grass", { castShadow: false });
			if (m.chance(0.75)) {
				const b = m.range(0.18, 0.28);
				m.ball("Bloom", b, [x + m.range(-0.16, 0.16), y + d * 0.34 + m.range(-0.04, 0.08), z - m.range(0.04, 0.14)], m.vary(rgb(bloom), 0.1), "SmoothPlastic", { castShadow: false });
			}
		}
	}
}

export function doorUnit(m, { w, h, t = 0.8, arch = false, color, frame, trim, glazed = false, age = 0, step = true, fill }) {
	const face = -t / 2;
	const square = arch ? h - w / 2 : h;
	const z = face + 0.3;
	m.block("Behind", [w, square, 0.12], [0, square / 2, z + 0.21], shade(color, 0.4), "SmoothPlastic");
	if (arch) {
		spandrel(m, w, square, face, t, fill);
		m.cylinder("Behind", w, 0.12, [0, square, z + 0.215], shade(color, 0.6), "Wood", "z");
	}
	// Narrower boards under an arch, so their tops follow the curve.
	const n = Math.max(3, Math.round(w / (arch ? 0.42 : 0.75)));
	for (let i = 0; i < n; i++) {
		const x = -w / 2 + (w * (i + 0.5)) / n;
		const far = Math.abs(x) + w / n / 2 - 0.05;
		const rise = arch ? Math.sqrt(Math.max(0, (w / 2) ** 2 - far * far)) : 0;
		m.block("Board", [w / n - 0.035, square + rise - 0.06, 0.2 * m.near(0.12)], [x, (square + rise) / 2, z], aged(m, color, age), "Wood");
	}
	for (const y of [0.16, 0.76]) {
		m.block("Ledge", [w - 0.34, 0.42, 0.12], [0, square * y, z - 0.14], aged(m, shade(color, 0.88), age), "Wood");
		m.block("Strap", [w * 0.52, 0.13, 0.07], [-w * 0.18, square * y, z - 0.22], COLORS.iron, "Metal");
	}
	m.block("Latch", [0.16, 0.5, 0.1], [w * 0.33, square * 0.48, z - 0.12], COLORS.iron, "Metal");
	m.block("Handle", [0.13, 0.34, 0.14], [w * 0.33, square * 0.48, z - 0.2], shade(COLORS.iron, 1.2), "Metal");
	if (glazed) {
		m.block("Pane frame", [w * 0.52, w * 0.52, 0.16], [0, square * 0.6, z - 0.1], aged(m, shade(color, 0.85), age), "Wood");
		m.block("Behind", [w * 0.4, w * 0.4, 0.08], [0, square * 0.6, z - 0.11], rgb("#8d5b32"), "SmoothPlastic");
		m.block("Glow", [w * 0.24, w * 0.24, 0.06], [0, square * 0.57, z - 0.135], rgb("#eab060"), "Neon", undefined, { castShadow: false });
		m.block("Pane", [w * 0.4, w * 0.4, 0.06], [0, square * 0.6, z - 0.16], rgb("#f0deb8"), "Glass", undefined, { transparency: 0.55, reflectance: 0.14 });
		m.block("Bar", [0.09, w * 0.4, 0.1], [0, square * 0.6, z - 0.18], shade(color, 0.8), "Wood");
		m.block("Bar", [w * 0.4, 0.09, 0.09], [0, square * 0.6, z - 0.18], shade(color, 0.8), "Wood");
	}
	for (const x of [-1, 1]) m.block("Jamb", [0.34, square, 0.5], [x * (w / 2 + 0.1), square / 2, face + 0.1], trim ? m.vary(trim, 0.05) : aged(m, frame, age), trim ? "Slate" : "Wood");
	if (arch) archPieces(m, w - 0.02, square, face + 0.08, 0.56, 0.42, trim || frame, trim ? "Slate" : "Wood");
	else m.block("Lintel", [w + 1, 0.46, 0.62], [0, h + 0.2, face + 0.08], trim ? m.vary(trim, 0.05) : aged(m, shade(frame, 0.95), age), trim ? "Slate" : "Wood");
	if (step) m.block("Step", [w + 1.1, 0.36, 1.5], [0, 0.02, face - 0.62], m.vary(COLORS.stone, 0.05), "Slate", [0, m.range(-1.2, 1.2), 0]);
}

// ---- walls --------------------------------------------------------------------------------------------------

const FINISHES = ["plaster", "timber_frame", "brick", "stone", "planks"];

// Splits a wall into rectangles around its openings: { x, y, w, h } from the wall's own left foot.
function panels(width, height, holes) {
	const cuts = [...new Set([-width / 2, width / 2, ...holes.flatMap((o) => [o.x - o.width / 2, o.x + o.width / 2])])].sort((a, b) => a - b);
	const out = [];
	for (let i = 0; i + 1 < cuts.length; i++) {
		const [a, b] = [cuts[i], cuts[i + 1]];
		if (b - a < 0.02) continue;
		const hole = holes.find((o) => o.x - o.width / 2 < (a + b) / 2 && o.x + o.width / 2 > (a + b) / 2);
		if (!hole) out.push([a, b, 0, height]);
		else {
			if (hole.y > 0.05) out.push([a, b, 0, hole.y]);
			if (hole.y + hole.height < height - 0.05) out.push([a, b, hole.y + hole.height, height]);
		}
	}
	return out;
}

export function wallUnit(m, s) {
	const t = s.thickness;
	const color = rgb(s.color);
	const frame = rgb(s.trim_color);
	const stone = COLORS.stone;
	const notes = [];
	const holes = [];
	for (const o of [...(s.openings || [])].sort((a, b) => a.x - b.x)) {
		const w = Math.min(o.width ?? (o.kind === "door" ? 3.6 : 2.8), s.width - 0.8);
		const y = o.kind === "door" ? 0 : (o.y ?? 2.6);
		const h = Math.min(o.height ?? (o.kind === "door" ? 7 : 3.2), s.height - y - 0.5);
		const x = Math.max(-s.width / 2 + w / 2 + 0.4, Math.min(s.width / 2 - w / 2 - 0.4, o.x ?? 0));
		const last = holes.at(-1);
		if (h < 1 || (last && x - w / 2 < last.x + last.width / 2 + 0.3)) notes.push(`left out a ${o.kind} at x ${o.x}: no room`);
		else holes.push({ ...o, x, y, width: w, height: h });
	}
	const mat = s.material || { plaster: "Plaster", timber_frame: "Plaster", brick: "Brick", stone: "Cobblestone", planks: "Wood" }[s.finish];
	if (s.finish === "planks") {
		// Boards lap from the foot up; each course breaks around the openings.
		const rows = Math.max(3, Math.round(s.height / 0.85));
		const h = s.height / rows;
		for (let r = 0; r < rows; r++) {
			const [y0, y1] = [r * h, (r + 1) * h];
			let free = [[-s.width / 2, s.width / 2]];
			for (const o of holes) {
				const lap = Math.min(y1, o.y + o.height) - Math.max(y0, o.y);
				if (lap <= 0.02) continue;
				free = free.flatMap(([a, b]) => [[a, Math.min(b, o.x - o.width / 2)], [Math.max(a, o.x + o.width / 2), b]]).filter(([a, b]) => b - a > 0.05);
			}
			for (const [a, b] of free) {
				const cut = b - a > 8 ? a + (b - a) * m.range(0.35, 0.65) : null;
				for (const [p, q] of cut ? [[a, cut - 0.02], [cut + 0.02, b]] : [[a, b]])
					m.block("Board", [q - p, h + 0.14, 0.2], [(p + q) / 2, (y0 + y1) / 2 - 0.02, -t / 2 + 0.12], aged(m, color, s.age), "Wood", [-4, 0, 0]);
			}
		}
		for (const [a, b, y0, y1] of panels(s.width, s.height, holes)) m.block("Core", [b - a, y1 - y0, t - 0.3], [(a + b) / 2, (y0 + y1) / 2, 0.15], shade(color, 0.72), "WoodPlanks");
		if (!s.joined) for (const x of [-1, 1]) m.block("Corner board", [0.5, s.height, 0.34], [x * (s.width / 2 - 0.22), s.height / 2, -t / 2 + 0.05], aged(m, frame, s.age), "Wood");
	} else {
		for (const [a, b, y0, y1] of panels(s.width, s.height, holes)) m.block("Wall", [b - a, y1 - y0, t], [(a + b) / 2, (y0 + y1) / 2, 0], color, mat);
	}
	const free = (x, y, pad = 0.3) => holes.every((o) => Math.abs(x - o.x) > o.width / 2 + pad || y < o.y - pad || y > o.y + o.height + pad);
	const plinth = s.finish === "planks" ? 0.7 : 1.1;
	if (s.plinth) {
		const n = Math.max(2, Math.round(s.width / 1.9));
		const cuts = [-s.width / 2 - 0.1];
		for (let i = 1; i < n; i++) cuts.push(-s.width / 2 + (s.width * (i + m.range(-0.2, 0.2))) / n);
		cuts.push(s.width / 2 + 0.1);
		for (let i = 0; i < n; i++) {
			const gap = holes.find((o) => o.y < plinth && o.x - o.width / 2 - 0.3 < cuts[i + 1] && o.x + o.width / 2 + 0.3 > cuts[i]);
			const bits = gap ? [[cuts[i], Math.min(cuts[i + 1], gap.x - gap.width / 2 - 0.26)], [Math.max(cuts[i], gap.x + gap.width / 2 + 0.26), cuts[i + 1]]] : [[cuts[i], cuts[i + 1]]];
			for (const [a, b] of bits) if (b - a > 0.15) m.block("Plinth", [b - a - 0.04, plinth * m.near(0.07), t + 0.36 * m.near(0.2)], [(a + b) / 2, plinth / 2 - 0.05, 0], m.vary(stone, 0.07), "Slate");
		}
	}
	if (s.finish === "timber_frame") {
		const z = -t / 2 - 0.04;
		const post = (x, y0 = 0.9, y1 = s.height) => m.block("Post", [0.5 * m.near(0.08), y1 - y0, 0.3], [x, (y0 + y1) / 2, z], aged(m, frame, s.age), "Wood", [0, 0, m.range(-0.4, 0.4)]);
		const rail = (a, b, y) => m.block("Rail", [b - a, 0.46 * m.near(0.06), 0.34], [(a + b) / 2, y, z - 0.01], aged(m, frame, s.age), "Wood");
		rail(-s.width / 2, s.width / 2, s.height - 0.24);
		const doors = holes.filter((o) => o.y === 0);
		let from = -s.width / 2;
		for (const d of doors) {
			rail(from, d.x - d.width / 2 - 0.3, 1.1);
			from = d.x + d.width / 2 + 0.3;
		}
		rail(from, s.width / 2, 1.1);
		const xs = s.joined ? [-s.width / 2, s.width / 2] : [-s.width / 2 + 0.25, s.width / 2 - 0.25];
		for (const o of holes) xs.push(o.x - o.width / 2 - 0.42, o.x + o.width / 2 + 0.42);
		xs.sort((a, b) => a - b);
		for (let i = xs.length - 1; i > 0; i--) {
			const gap = xs[i] - xs[i - 1];
			const mid = (xs[i] + xs[i - 1]) / 2;
			if (gap > 5.4 && free(mid, s.height / 2)) xs.push(mid);
		}
		const used = [];
		for (const x of xs)
			if (used.every((u) => Math.abs(u - x) > 0.55) && Math.abs(x) <= s.width / 2 - (s.joined ? 0 : 0.2)) {
			used.push(x);
			if (!s.joined || Math.abs(x) < s.width / 2 - 0.5) post(x);
		}
		used.sort((a, b) => a - b);
		for (const [i, k] of [[0, 1], [used.length - 1, used.length - 2]]) {
			if (used[k] === undefined || k === i) continue;
			const [a, b] = [used[i], used[k]];
			const clear = holes.every((o) => Math.abs((a + b) / 2 - o.x) > o.width * (o.shutters ? 1.2 : 0.5) + Math.abs(a - b) / 2);
			if (Math.abs(a - b) > 1.6 && clear) m.beam("Brace", [a, s.height - 0.6, z + 0.03], [b, 1.4, z + 0.03], 0.22, 0.42, aged(m, frame, s.age), "Wood");
		}
	}
	if (s.finish === "stone" || s.finish === "brick") {
		// A few proud stones, and dressed corners, so the face isn't one flat print.
		const n = Math.round((s.width * s.height) / (s.finish === "stone" ? 7 : 16));
		for (let i = 0; i < n; i++) {
			const [x, y] = [m.range(-0.44, 0.44) * s.width, m.range(plinth + 0.3, s.height - 0.6)];
			const w = s.finish === "stone" ? m.range(0.8, 1.6) : 1;
			if (free(x, y, 0.9)) m.block("Stone", [w, s.finish === "stone" ? m.range(0.5, 0.85) : 0.42, 0.2], [x, y, -t / 2 - m.range(0, 0.05)], m.vary(shade(color, s.finish === "stone" ? 1.02 : 0.9), 0.09), s.finish === "stone" ? "Slate" : "Brick");
		}
		const courses = Math.floor((s.height - plinth) / 1);
		for (let i = 0; i < courses; i++)
			for (const x of [-1, 1]) {
				const w = i % 2 ? 0.8 : 1.25;
				m.block("Quoin", [w, 0.94, t + 0.16], [x * (s.width / 2 - w / 2 + 0.06), plinth + 0.5 + i, 0], m.vary(shade(stone, 1.12), 0.05), "Slate");
			}
	}
	if (s.moss > 0) {
		const spots = [];
		for (let i = 0; i < Math.round(s.moss * s.width * 0.9); i++) spots.push([m.range(-0.48, 0.48) * s.width, plinth * 0.96, -t / 2 - 0.12]);
		if (s.plinth) mossOn(m, spots.filter(([x]) => holes.every((o) => o.y > 1 || Math.abs(x - o.x) > o.width / 2 + 0.7)), 0.6);
	}
	for (const o of holes)
		m.within([o.x, o.y, 0], [0, 0, 0], () => {
			const fill = { color: s.finish === "planks" ? shade(color, 0.72) : color, material: s.finish === "planks" ? "WoodPlanks" : mat };
			const trim = s.stone_trim || ["brick", "stone"].includes(s.finish) ? shade(stone, 1.15) : null;
			if (o.kind === "door") doorUnit(m, { w: o.width, h: o.height, t, arch: o.arch, color: rgb(o.color || "#4f6f5c"), frame, trim, glazed: o.glazed, age: s.age, fill });
			else if (o.kind === "window") windowUnit(m, { w: o.width, h: o.height, t, arch: o.arch, frame: rgb(o.color || "#efe6d2"), trim, lit: o.lit, shutters: o.shutters, box: o.flower_box, age: s.age, fill });
		});
	return notes;
}

const OPENINGS = {
	type: "openings",
	default: [],
	about: "windows, doors and gaps. x is the middle, measured from the middle of the wall; y is the sill height",
};
const WALL = {
	height: { type: "number", min: 2, max: 40, default: 9 },
	thickness: { type: "number", min: 0.5, max: 3, default: 0.9 },
	finish: { type: "string", options: FINISHES, default: "plaster" },
	color: { type: "color", default: "#e6d9c2" },
	trim_color: { type: "color", default: "#5b4030", about: "timbers and corner boards" },
	plinth: { type: "boolean", default: true, about: "a stone foot along the ground" },
	age: { type: "number", min: 0, max: 1, default: 0.25 },
	moss: { type: "number", min: 0, max: 1, default: 0 },
};

export const wall = {
	about: "One straight wall with fitted windows and doors. Its outside faces -Z.",
	settings: { width: { type: "number", min: 2, max: 80, default: 14 }, ...WALL, openings: OPENINGS },
	make: wallUnit,
};

export const room = {
	about: "Four walls and a floor that meet cleanly: use it for any house, hut or shop. Put a roof on it at y = height.",
	settings: {
		width: { type: "number", min: 4, max: 70, default: 16, about: "along X" },
		depth: { type: "number", min: 4, max: 70, default: 12, about: "along Z" },
		...WALL,
		front: OPENINGS,
		back: OPENINGS,
		left: OPENINGS,
		right: OPENINGS,
	},
	make(m, s) {
		const t = s.thickness;
		const notes = [];
		const side = (name, at, turn, width) =>
			m.within(at, [0, turn, 0], () => notes.push(...(wallUnit(m, { ...s, joined: true, width, openings: s[name] }) || []).map((n) => `${name}: ${n}`)));
		side("front", [0, 0, -s.depth / 2 + t / 2], 0, s.width);
		side("back", [0, 0, s.depth / 2 - t / 2], 180, s.width);
		// The side walls stop short of the front and back walls, so no two faces share a plane.
		side("left", [-s.width / 2 + t / 2 + 0.03, 0, 0], 90, s.depth - 2 * t + 0.1);
		side("right", [s.width / 2 - t / 2 - 0.03, 0, 0], -90, s.depth - 2 * t + 0.1);
		if (s.finish === "planks" || s.finish === "timber_frame")
			for (const x of [-1, 1]) for (const z of [-1, 1]) {
				const p = t + 0.24;
				m.block("Corner post", [p, s.height - 0.02, p], [x * (s.width / 2 - p / 2 + 0.1), s.height / 2, z * (s.depth / 2 - p / 2 + 0.1)], aged(m, rgb(s.trim_color), s.age), "Wood");
			}
		m.block("Floor", [s.width - t, 0.3, s.depth - t], [0, 0.31, 0], COLORS.wood, "WoodPlanks");
		return notes;
	},
};

export const plank_wall = {
	about: "A screen of upright boards on posts and rails, seen from both sides: shelters, sheds, back panels.",
	settings: {
		width: { type: "number", min: 1.5, max: 50, default: 10 },
		height: { type: "number", min: 1.5, max: 24, default: 8 },
		color: { type: "color", default: "#8a6242" },
		weathering: { type: "number", min: 0, max: 1, default: 0.35 },
		gaps: { type: "number", min: 0, max: 0.5, default: 0.05, about: "studs between boards" },
		window: { type: "number", min: 0, max: 1, default: 0, about: "share of the height left open as a glazed band at eye level" },
		moss: { type: "number", min: 0, max: 1, default: 0 },
	},
	make(m, s) {
		const c = rgb(s.color);
		const n = Math.max(2, Math.round(s.width / 1));
		const w = s.width / n;
		const open = s.window * s.height * 0.6;
		const lo = open ? Math.max(1.4, s.height * 0.62 - open / 2) : s.height;
		const hi = lo + open;
		for (let i = 0; i < n; i++) {
			const x = -s.width / 2 + w * (i + 0.5);
			const lift = 0.16 + m.range(0, 0.05 + s.weathering * 0.1);
			const top = (open ? lo : s.height) - m.range(0, 0.03 + s.weathering * 0.07);
			m.block("Board", [w - s.gaps - 0.02, top - lift, 0.2 * m.near(0.1)], [x, (lift + top) / 2, m.range(-0.02, 0.02)], aged(m, c, s.weathering), "Wood", [0, 0, m.range(-0.5, 0.5) * s.weathering]);
			if (open) m.block("Board", [w - s.gaps - 0.02, s.height - hi, 0.2 * m.near(0.1)], [x, (hi + s.height) / 2, 0], aged(m, c, s.weathering), "Wood");
		}
		const posts = Math.max(2, Math.round(s.width / 6) + 1);
		for (let i = 0; i < posts; i++) m.block("Post", [0.5, s.height + 0.1, 0.5], [-s.width / 2 + 0.2 + ((s.width - 0.4) * i) / (posts - 1), s.height / 2, 0.3], aged(m, shade(c, 0.78), s.weathering), "Wood");
		for (const y of open ? [0.8, lo - 0.1, hi + 0.1, s.height - 0.3] : [0.9, s.height * 0.5, s.height - 0.6]) m.block("Rail", [s.width, 0.42, 0.26], [0, y, 0.21], aged(m, shade(c, 0.86), s.weathering), "Wood");
		if (open) {
			for (const y of [lo - 0.02, hi + 0.02]) m.block("Trim", [s.width + 0.1, 0.24, 0.4], [0, y, -0.06], aged(m, shade(c, 0.9), s.weathering), "Wood");
			m.block("Pane", [s.width - 0.4, open, 0.1], [0, (lo + hi) / 2, 0.02], COLORS.glass, "Glass", undefined, { transparency: 0.55, reflectance: 0.08 });
		}
		m.block("Cap", [s.width + 0.4, 0.24, 0.8], [0, s.height + 0.1, 0.12], aged(m, shade(c, 0.92), s.weathering), "Wood");
		const spots = [];
		for (let i = 0; i < Math.round(s.moss * s.width * 0.8); i++) spots.push([m.range(-0.48, 0.48) * s.width, s.height + 0.22, m.range(-0.15, 0.3)]);
		mossOn(m, spots, 0.6);
	},
};

export const window_row = {
	about: "A row of framed windows to set against a wall's face, when the wall wasn't given openings.",
	settings: {
		count: { type: "number", min: 1, max: 12, default: 3 },
		width: { type: "number", min: 1, max: 8, default: 2.6 },
		height: { type: "number", min: 1.2, max: 12, default: 4 },
		gap: { type: "number", min: 0.4, max: 8, default: 1.4 },
		arch: { type: "boolean", default: false },
		frame: { type: "color", default: "#efe6d2" },
		lit: { type: "boolean", default: false },
		shutters: { type: "color", default: "", about: "empty for none" },
		flower_box: { type: "boolean", default: false },
	},
	make(m, s) {
		const gap = s.shutters ? Math.max(s.gap, s.width * 1.04 + 0.7) : s.gap;
		const step = s.width + gap;
		const h = Math.max(s.height, s.arch ? s.width / 2 + 0.8 : 0);
		for (let i = 0; i < s.count; i++)
			m.within([(i - (s.count - 1) / 2) * step, 0, 0], [0, 0, 0], () => windowUnit(m, { w: s.width, h, t: 0.3, arch: s.arch, frame: rgb(s.frame), lit: s.lit, shutters: s.shutters, box: s.flower_box }));
		const wide = (s.count - 1) * step + s.width + 1.2;
		m.block("Backing", [wide, h + (s.arch ? 0.9 : 0.8), 0.14], [0, h / 2 + 0.02, 0.56], shade(rgb(s.frame), 0.86), "Plaster");
	},
};

// ---- roofs --------------------------------------------------------------------------------------------------

const ROOFING = {
	shingle: { material: "Wood", color: "#7a5a42", run: 1.35, piece: [0.9, 1.7], thick: 0.16, vary: 0.1 },
	tile: { material: "Slate", color: "#a85a41", run: 1.25, piece: [0.95, 1.25], thick: 0.22, vary: 0.08 },
	slate: { material: "Slate", color: "#5d666d", run: 1.3, piece: [1.1, 1.9], thick: 0.14, vary: 0.07 },
	thatch: { material: "Grass", color: "#c2a362", run: 2.1, piece: [4.2, 6.8], thick: 0.56, vary: 0.045 },
	planks: { material: "Wood", color: "#7d6048", run: 2.6, piece: [0.9, 1.3], thick: 0.16, vary: 0.09 },
};

// Layered bundled reed thatch: thick under-coat recessed from the eave, continuous feathered reed tiers and a ragged eave fringe.
function thatchSlope(m, long, color, age, moss, span) {
	const r = ROOFING.thatch;
	const straw = mix(color, COLORS.grey, age * 0.22);
	const rows = Math.max(4, Math.round(long / 2.0));
	const run = long / rows;
	const [a0, b0] = span(0);
	const [a1, b1] = span(1);
	const underW = Math.min(b0 - a0, b1 - a1);
	// Continuous under-layer stops short of z = 0 so the ragged sheaves define the entire eave edge.
	if (underW > 0.5 && long > 1) {
		m.block("Roofing", [underW + 0.05, 0.34, long - 0.55], [(a0 + b0) / 2, 0.31, long / 2 + 0.28], m.vary(shade(straw, 0.84), 0.03), "Grass");
	}
	// Bottom course (i = 0) IS the ragged, feathered reed eave: narrow overlapping sheaves of varied reach and thickness.
	const eaveW = b0 - a0;
	const sheaves = Math.max(5, Math.round(eaveW / 1.35));
	const step = eaveW / sheaves;
	for (let k = 0; k < sheaves; k++) {
		const cx = a0 + step * (k + 0.5);
		const reach = m.range(0.08, 0.5);
		const sheafLen = Math.min(long * 0.65, run * m.range(1.18, 1.44) + reach);
		const thick = r.thick * m.range(0.68, 0.94);
		const tone = m.vary(shade(straw, m.range(0.85, 0.96)), 0.045);
		// Slight Y stagger prevents coplanar shimmer while varied reach creates a natural ragged straw bottom edge.
		m.wedge("Eave", [step * m.range(1.04, 1.18), thick, sheafLen], [cx, 0.18 + thick * 0.44 + (k % 2) * 0.025, sheafLen / 2 - reach], tone, "Grass", [m.range(1.5, 4.5), 180 + m.range(-1.6, 1.6), 0]);
	}
	// Upper overlapping reed tiers: continuous full-width feathered wedges with organic pitch/depth stagger, zero tile seams.
	for (let i = 1; i < rows; i++) {
		const [a, b] = span((i + 0.45) / rows);
		const width = b - a;
		if (width < 0.4) continue;
		const segs = width > 26 ? Math.ceil(width / 16) : 1;
		const segW = width / segs;
		const zMid = (i + 0.45) * run;
		const courseThick = r.thick * m.range(0.84, 0.98);
		for (let k = 0; k < segs; k++) {
			const cx = a + segW * (k + 0.5);
			const lap = segs > 1 ? 0.3 : 0.06;
			const tone = m.vary(shade(straw, 0.9 + (i / rows) * 0.12 + m.range(-0.02, 0.02)), 0.03);
			const yOff = 0.2 + courseThick * 0.46 + (k % 2) * 0.018;
			m.wedge("Roofing", [segW + lap, courseThick, run * m.range(1.38, 1.54)], [cx, yOff, zMid - m.range(0, 0.14)], tone, "Grass", [m.range(-1.2, 1.2), 180 + m.range(-0.5, 0.5), 0]);
		}
	}
	// Soft organic moss colonies nestled onto the thatch tiers, creeping up from the damp eaves.
	const colonies = Math.round(moss * long * eaveW * 0.058);
	for (let i = 0; i < colonies; i++) {
		const k = m.rand() ** 1.65 * 0.78 + 0.08;
		const [a, b] = span(k);
		if (b - a < 1.2) continue;
		const s = m.range(0.7, 1.25);
		mossCluster(m, [m.range(a + 0.6, b - 0.6), 0.23 + r.thick * 0.6, k * long], s, [m.range(-5, 5), m.range(0, 360), m.range(-5, 5)], { deep: true, tufts: m.chance(0.55) ? 4 : 3 });
	}
}

// One slope of roofing. Local frame: the eave at the origin, the slope rising toward +Z, X across.
// `span(k)` gives [left, right] at height k (0 eave, 1 ridge), so hips can narrow as they climb.
function slope(m, long, kind, color, age, moss, span) {
	if (kind === "thatch") return thatchSlope(m, long, color, age, moss, span);
	const r = ROOFING[kind];
	const rows = Math.max(2, Math.round(long / r.run));
	const run = long / rows;
	const lift = (Math.atan2(r.thick * 0.8, run) * 180) / Math.PI;
	for (let i = 0; i < rows; i++) {
		const [a, b] = span((i + 0.5) / rows);
		const cuts = [a];
		const offset = i % 2 ? 0.5 : 1;
		let x = a + m.range(...r.piece) * offset;
		while (x < b - r.piece[0] * 0.45) {
			cuts.push(x);
			x += m.range(...r.piece);
		}
		cuts.push(b);
		for (let k = 0; k + 1 < cuts.length; k++) {
			const w = cuts[k + 1] - cuts[k];
			const worn = m.chance(age * 0.18) ? 0.82 : 1;
			m.block("Roofing", [w - 0.03, r.thick * m.near(0.12), run * 1.24], [(cuts[k] + cuts[k + 1]) / 2, 0.17 + r.thick * 0.55, (i + 0.5) * run - 0.06 - m.range(0, 0.06 + age * 0.1)], m.vary(shade(mix(color, COLORS.grey, age * 0.25), worn), r.vary * (0.6 + age * 0.8)), r.material, [lift, m.range(-0.6, 0.6) * (0.4 + age), 0]);
		}
	}
	const colonies = Math.round(moss * long * (span(0)[1] - span(0)[0]) * 0.045);
	for (let i = 0; i < colonies; i++) {
		// Moss creeps up from the eaves, where the damp stays.
		const k = m.rand() ** 1.7 * 0.88 + 0.04;
		const [a, b] = span(k);
		if (b - a < 1.2) continue;
		const s = m.range(0.55, 1.1);
		mossCluster(m, [m.range(a + 0.5, b - 0.5), 0.19 + r.thick * 1.06, k * long], s, [lift, m.range(0, 360), 0], { deep: false, tufts: 3 });
	}
}

export const roof = {
	about: "A roof laid course by course. Set it at the top of the walls: y = 0 is where it rests. gable: ridge along X. hip: slopes on all four sides. lean_to: one slope, low at the front (-Z). cone: round, for towers (width is the diameter).",
	settings: {
		type: { type: "string", options: ["gable", "hip", "lean_to", "cone"], default: "gable" },
		width: { type: "number", min: 2, max: 80, default: 16, about: "along X, wall to wall" },
		depth: { type: "number", min: 2, max: 70, default: 12, about: "along Z, wall to wall" },
		overhang: { type: "number", min: 0, max: 4, default: 1.1 },
		pitch: { type: "number", min: 6, max: 65, default: 40, about: "degrees; 10 to 18 suits a lean_to" },
		material: { type: "string", options: Object.keys(ROOFING), default: "shingle" },
		color: { type: "color", default: "", about: "empty for the material's own color" },
		trim_color: { type: "color", default: "#5b4030" },
		gable_color: { type: "color", default: "#e6d9c2", about: "the triangle of wall under a gable" },
		gable_finish: { type: "string", options: ["plaster", "planks", "open"], default: "plaster" },
		age: { type: "number", min: 0, max: 1, default: 0.25 },
		moss: { type: "number", min: 0, max: 1, default: 0 },
	},
	make(m, s) {
		const own = ROOFING[s.material];
		const color = rgb(s.color || own.color);
		const trim = rgb(s.trim_color);
		const wood = (k = 1) => aged(m, shade(trim, k), s.age);
		const oh = s.overhang;
		if (s.type === "cone") {
			const r = s.width / 2 + oh;
			const h = r * Math.tan(rad(s.pitch));
			const rows = Math.max(3, Math.round(Math.hypot(r, h) / (own.run * 1.4)));
			for (let i = 0; i < rows; i++) {
				const [a, b] = [1 - i / rows, 1 - (i + 1) / rows];
				drum(m, "Roofing", r * a + 0.12, Math.max(0.12, r * b), h * (1 - a) - 0.05 - (oh * h) / r, (h / rows) * 1.05, Math.max(8, Math.round(14 * (0.45 + a * 0.55))), own.thick + 0.12, mix(color, COLORS.grey, s.age * 0.2), own.material, { spin: i * 13, vary: own.vary * 0.7 });
			}
			m.cylinder("Core", s.width * 0.9, 0.4, [0, 0.05, 0], shade(trim, 0.8), "Wood");
			m.cylinder("Core", s.width * 0.5, h * 0.4, [0, h * 0.2, 0], shade(trim, 0.7), "Wood");
			m.rod("Finial", [0, h * 0.6 - (oh * h) / r, 0], [0, h * 1.12 - (oh * h) / r + 0.6, 0], 0.3, COLORS.iron, "Metal");
			m.ball("Finial", 0.6, [0, h * 1.12 - (oh * h) / r + 0.6, 0], shade(COLORS.iron, 1.15), "Metal");
			return;
		}
		if (s.type === "lean_to") {
			const run = s.depth + 2 * oh;
			const long = run / Math.cos(rad(s.pitch));
			const half = s.width / 2 + oh * 0.7;
			m.within([0, 0, -s.depth / 2], [-s.pitch, 0, 0], () => {
				const start = -oh / Math.cos(rad(s.pitch));
				m.block("Deck", [half * 2 - 0.2, 0.2, long - 0.1], [0, 0.1, start + long / 2], shade(trim, 0.85), "WoodPlanks");
				m.within([0, 0, start], [0, 0, 0], () => slope(m, long, s.material, color, s.age, s.moss, () => [-half, half]));
				const n = Math.max(2, Math.round(s.width / 2.8) + 1);
				for (let i = 0; i < n; i++) m.block("Rafter", [0.32, 0.4, long - 0.5], [-s.width / 2 + (s.width * i) / (n - 1), -0.17, start + long / 2], wood(), "Wood");
				for (const x of [-1, 1]) m.block("Barge board", [0.2, 0.62, long + 0.1], [x * (half + 0.06), 0.14, start + long / 2], wood(1.05), "Wood");
				m.block("Fascia", [half * 2 - 0.05, 0.46, 0.18], [0, 0.06, start - 0.06], wood(0.96), "Wood");
			});
			// Seats the slope on the back wall, which stands higher than the front.
			const rise = s.depth * Math.tan(rad(s.pitch));
			m.block("Back plate", [s.width, 0.4, 0.5], [0, rise - 0.3, s.depth / 2 - 0.2], wood(0.9), "Wood");
			m.block("Front plate", [s.width, 0.4, 0.5], [0, -0.24, -s.depth / 2 + 0.1], wood(0.9), "Wood");
			return;
		}
		const halfRun = s.depth / 2 + oh;
		const rise = halfRun * Math.tan(rad(s.pitch));
		const long = halfRun / Math.cos(rad(s.pitch));
		const drop = oh * Math.tan(rad(s.pitch));
		const eave = s.width / 2 + oh;
		const top = rise - drop;
		if (s.type === "gable") {
			const isThatch = s.material === "thatch";
			for (const turn of [0, 180])
				m.within([0, -drop, 0], [0, turn, 0], () =>
					m.within([0, 0, -halfRun], [-s.pitch, 0, 0], () => {
						m.block("Deck", [eave * 2 - (isThatch ? 0.5 : 0.16), 0.2, long - (isThatch ? 0.35 : 0)], [0, 0.08, long / 2 + (isThatch ? 0.18 : 0)], shade(trim, 0.85), "WoodPlanks");
						slope(m, long, s.material, color, s.age, s.moss, () => [-eave, eave]);
						if (isThatch) {
							// Thatch overhangs softly past recessed gable timber instead of crisp bargeboards and fascia.
							for (const x of [-1, 1]) m.block("Barge board", [0.22, 0.64, long - 0.2], [x * (eave - 0.26 + turn / 9000), -0.02, long / 2 + 0.1], wood(1.05), "Wood");
						} else {
							for (const x of [-1, 1]) m.block("Barge board", [0.24, 0.8, long + 0.16], [x * (eave + 0.05 + turn / 9000), 0.1, long / 2 - 0.02], wood(1.05), "Wood");
							m.block("Fascia", [eave * 2 - 0.05, 0.4, 0.2], [0, -0.03, 0.07], wood(0.95), "Wood");
						}
					}));
			if (isThatch) {
				// Soft rounded straw ridge bolster with subtle bundled segments and weathered hazel binding spars.
				const straw = mix(color, COLORS.grey, s.age * 0.22);
				const segs = Math.max(4, Math.round((eave * 2) / 3.2));
				const segLen = (eave * 2 + 0.3) / segs;
				for (let i = 0; i < segs; i++) {
					const rx = -eave - 0.15 + segLen * (i + 0.5);
					const d = m.range(1.16, 1.32);
					m.cylinder("Ridge", d, segLen + 0.28, [rx, top + 0.48 + (i % 2) * 0.03, 0], m.vary(shade(straw, 0.9), 0.045), "Grass", "x");
				}
				// Rounded end caps soften the gable ridge ends.
				for (const side of [-1, 1]) m.ball("Ridge", 1.18, [side * (eave + 0.06), top + 0.46, 0], m.vary(shade(straw, 0.88), 0.04), "Grass");
			} else {
				const n = Math.round((eave * 2) / 1.8);
				for (let i = 0; i < n; i++) m.block("Ridge", [(eave * 2) / n + 0.04, 0.3, 0.95], [-eave + (eave * 2 * (i + 0.5)) / n, top + 0.36 + own.thick * 0.45, 0], m.vary(shade(color, 0.86), 0.07), own.material, [0, 0, m.range(-1, 1)]);
			}
			if (s.gable_finish !== "open")
				for (const x of [-1, 1]) {
					const inner = (s.depth / 2) * Math.tan(rad(s.pitch));
					const board = s.gable_finish === "planks";
					for (const turn of [0, 180]) m.within([x * (s.width / 2 - 0.46), 0, 0], [0, turn, 0], () => m.wedge("Gable", [0.86, inner, s.depth / 2], [0, inner / 2, -s.depth / 4], rgb(s.gable_color), board ? "WoodPlanks" : "Plaster"));
					const z = x * (s.width / 2 + 0.02);
					m.block("Collar", [0.26, 0.42, s.depth * 0.5], [z, inner * 0.42, 0], wood(), "Wood");
					m.block("King post", [0.24, inner * 0.92, 0.42], [z, inner * 0.46, 0], wood(), "Wood");
					m.block("Tie", [0.3, 0.44, s.depth + 0.12], [z, 0.12, 0], wood(), "Wood");
				}
			return;
		}
		// Hip: the long slopes narrow toward the ridge at the same pitch as the short ones.
		const ridge = Math.max(0, s.width - s.depth) / 2;
		const wide = Math.max(eave, halfRun);
		for (const [turn, base, end] of [[0, eave, ridge], [180, eave, ridge], [90, halfRun, 0], [-90, halfRun, 0]]) {
			const reach = turn % 180 ? eave - ridge : halfRun;
			const pitch = (Math.atan2(rise, reach) * 180) / Math.PI;
			const l = Math.hypot(rise, reach);
			m.within([0, -drop, 0], [0, turn, 0], () =>
				m.within([0, 0, -(turn % 180 ? eave : halfRun)], [-pitch, 0, 0], () => {
					slope(m, l, s.material, color, s.age, s.moss * 0.8, (k) => {
						const h = base + (end - base) * k;
						return [-h, h];
					});
					m.block("Fascia", [base * 2, 0.4, 0.2], [0, 0.02, 0.02], wood(0.95), "Wood");
				}));
		}
		for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
			m.beam("Hip", [x * wide * (eave / wide), -drop + 0.36, z * halfRun], [x * ridge, top + 0.42, 0], 0.66, 0.34, m.vary(shade(color, 0.86), 0.05), own.material);
			// Solid under the courses, so no daylight shows between them.
			m.within([x * ((eave + ridge) / 2), 0, (z * halfRun) / 2], [0, { "1,1": 0, "-1,1": 90, "-1,-1": 180, "1,-1": 270 }[`${-x},${z}`], 0], () => {
				const flip = x * z > 0;
				m.corner("Core", flip ? [halfRun, rise, eave - ridge] : [eave - ridge, rise, halfRun], [0, rise / 2 - drop, 0], shade(trim, 0.75), "Wood");
			});
		}
		if (ridge > 0.2) {
			for (const turn of [0, 180]) m.within([0, -drop, 0], [0, turn, 0], () => m.wedge("Core", [ridge * 2, rise, halfRun], [0, rise / 2, -halfRun / 2], shade(trim, 0.75), "Wood"));
			m.block("Ridge", [ridge * 2 + 0.6, 0.36, 0.9], [0, top + 0.46, 0], m.vary(shade(color, 0.86), 0.05), own.material);
		} else m.block("Cap", [0.9, 0.5, 0.9], [0, top + 0.5, 0], shade(color, 0.84), own.material, [0, 45, 0]);
	},
};

export const chimney = {
	about: "A brick or stone chimney. Stand it so its foot is inside the roof; y = 0 is its foot.",
	settings: {
		height: { type: "number", min: 2, max: 30, default: 6 },
		width: { type: "number", min: 1, max: 6, default: 2 },
		material: { type: "string", options: ["brick", "stone"], default: "brick" },
		color: { type: "color", default: "#a5654c" },
	},
	make(m, s) {
		const c = rgb(s.color);
		const [w, h] = [s.width, s.height];
		m.block("Stack", [w, h, w], [0, h / 2, 0], c, s.material === "brick" ? "Brick" : "Cobblestone");
		for (let i = 0; i < h * 1.3; i++) {
			const x = m.pick([-1, 1]);
			m.within([0, m.range(0.4, h - 0.8), 0], [0, m.pick([0, 90]), 0], () => m.block("Brick", [m.range(0.5, 0.8), 0.32, 0.2], [m.range(-0.3, 0.3) * w, 0, x * (w / 2 - 0.03)], m.vary(shade(c, 0.92), 0.12), "Slate"));
		}
		m.block("Collar", [w + 0.4, 0.4, w + 0.4], [0, h - 0.1, 0], m.vary(shade(c, 0.85), 0.03), "Slate");
		m.block("Collar", [w + 0.7, 0.32, w + 0.7], [0, h + 0.24, 0], m.vary(COLORS.stone, 0.04), "Slate");
		m.cylinder("Pot", w * 0.5, 1, [0, h + 0.85, 0], m.vary(rgb("#b06a4c"), 0.04), "Slate");
		m.cylinder("Pot rim", w * 0.6, 0.2, [0, h + 1.32, 0], m.vary(rgb("#a86246"), 0.04), "Slate");
		m.cylinder("Flue", w * 0.4, 0.06, [0, h + 1.43, 0], rgb("#2b2624"), "Slate");
	},
};

export const post_frame = {
	about: "Four or more squared posts with beams and corner braces, open on all sides: carries the roof of a shelter, porch or stall. With slope, the back posts are taller, to suit a lean_to roof of the same pitch.",
	settings: {
		width: { type: "number", min: 2, max: 50, default: 12 },
		depth: { type: "number", min: 1.5, max: 40, default: 6 },
		height: { type: "number", min: 3, max: 24, default: 8, about: "to the top of the front beam" },
		slope: { type: "number", min: 0, max: 30, default: 0, about: "degrees" },
		post: { type: "number", min: 0.3, max: 2, default: 0.65 },
		color: { type: "color", default: "#6b4a34" },
		age: { type: "number", min: 0, max: 1, default: 0.25 },
		stone_feet: { type: "boolean", default: true },
	},
	make(m, s) {
		const c = rgb(s.color);
		const p = s.post;
		const wood = (k = 1) => aged(m, shade(c, k), s.age);
		const n = Math.max(2, Math.round(s.width / 9) + 1);
		const rise = s.depth * Math.tan(rad(s.slope));
		for (const z of [-1, 1]) {
			const h = s.height + (z > 0 ? rise : 0);
			for (let i = 0; i < n; i++) {
				const x = -s.width / 2 + p / 2 + ((s.width - p) * i) / (n - 1);
				const at = z * (s.depth / 2 - p / 2);
				m.block("Post", [p, h - 0.3, p], [x, h / 2 - 0.1, at], wood(), "Wood", [0, m.range(-1.5, 1.5), 0]);
				if (s.stone_feet) m.block("Foot", [p + 0.5, 0.6, p + 0.5], [x, 0.22, at], m.vary(COLORS.stone, 0.06), "Slate", [0, m.range(-3, 3), 0]);
				const reach = Math.min(1.5, s.width / (n - 1) / 3.2);
				for (const d of [-1, 1]) if ((d < 0 && i > 0) || (d > 0 && i < n - 1)) m.beam("Brace", [x + d * 0.1, h - reach - 0.5, at], [x + d * reach, h - 0.45, at], p * 0.45, p * 0.5, wood(0.93), "Wood");
			}
			m.block("Beam", [s.width + 0.5, 0.6, p * 0.85], [0, h - 0.3, z * (s.depth / 2 - p / 2)], wood(0.95), "Wood");
		}
		for (const x of [-1, 1]) m.beam("Side beam", [x * (s.width / 2 - p / 2), s.height - 0.62, -s.depth / 2 + p], [x * (s.width / 2 - p / 2), s.height + rise - 0.62, s.depth / 2 - p], p * 0.7, 0.5, wood(0.9), "Wood");
	},
};

export const tower = {
	about: "A round tower that narrows toward the top, in painted or stone bands, with a door and small windows. Good for lighthouses, windmills and castles.",
	settings: {
		height: { type: "number", min: 8, max: 90, default: 30 },
		radius: { type: "number", min: 2.5, max: 20, default: 6 },
		top_radius: { type: "number", min: 2, max: 20, default: 4 },
		bands: { type: "number", min: 1, max: 14, default: 6 },
		color: { type: "color", default: "#ece5d8" },
		band_color: { type: "color", default: "#b5493a", about: "every second band; the same as color for a plain tower" },
		finish: { type: "string", options: ["plaster", "stone"], default: "plaster" },
		windows: { type: "number", min: 0, max: 8, default: 3 },
		door_color: { type: "color", default: "#3f5f6b" },
		age: { type: "number", min: 0, max: 1, default: 0.25 },
	},
	make(m, s) {
		const sides = 18;
		const mat = s.finish === "stone" ? "Cobblestone" : "Plaster";
		const at = (y) => s.radius + (s.top_radius - s.radius) * (y / s.height);
		const h = s.height / s.bands;
		m.cylinder("Core", Math.min(s.radius, s.top_radius) * 1.7, s.height - 0.2, [0, s.height / 2, 0], shade(rgb(s.color), 0.6), "Plaster");
		for (let i = 0; i < s.bands; i++) {
			const c = rgb(i % 2 ? s.band_color : s.color);
			drum(m, "Wall", at(i * h), at((i + 1) * h), i * h, h, sides, 0.9, mix(c, COLORS.grey, s.age * 0.12), mat, { vary: 0.012 + s.age * 0.03 });
			if (i) drum(m, "Course", at(i * h) + 0.16, at(i * h) + 0.16, i * h - 0.14, 0.28, sides, 0.5, mix(rgb(s.color), COLORS.stone, 0.45), "Slate", { vary: 0.05 });
		}
		drum(m, "Foot", s.radius + 0.75, s.radius + 0.5, -0.1, 1.3, sides, 1.3, COLORS.stone, "Slate", { vary: 0.07 });
		drum(m, "Foot", s.radius + 0.4, s.radius + 0.25, 1.1, 0.7, sides, 1, shade(COLORS.stone, 1.08), "Slate", { vary: 0.06 });
		drum(m, "Cornice", s.top_radius + 0.1, s.top_radius + 0.8, s.height - 0.9, 0.9, sides, 0.8, mix(rgb(s.color), COLORS.stone, 0.4), "Slate", { vary: 0.04 });
		// A porch block carries the flat door on the round wall.
		const dw = Math.min(3.6, s.radius * 0.8);
		m.within([0, 0, -s.radius - 0.85], [0, 0, 0], () => {
			m.block("Porch", [dw + 1.6, 7.9, 1.7], [0, 3.95, 1.4], rgb(s.color), mat);
			wallUnit(m, { width: dw + 1.7, height: 8, thickness: 1.3, finish: "plaster", material: mat, stone_trim: true, color: s.color, trim_color: "#5b4030", plinth: false, age: s.age, moss: 0, openings: [{ kind: "door", x: 0, y: 0, width: dw, height: 6.8, arch: true, color: s.door_color }] });
			m.block("Porch cap", [dw + 2.3, 0.4, 3.2], [0, 8.1, 0.7], m.vary(COLORS.stone, 0.04), "Slate");
		});
		for (let i = 0; i < s.windows; i++) {
			const y = s.height * (0.4 + (0.46 * i) / Math.max(1, s.windows - 1 || 1));
			const tilt = (Math.atan2(s.radius - s.top_radius, s.height) * 180) / Math.PI;
			// Whole steps of the drum's sides, so each window lies flat on one slab.
			m.within([0, y, 0], [0, [0, 80, -60, 140, 20, -120, 60, 180][i], 0], () =>
				m.within([0, 0, -at(y)], [tilt, 0, 0], () => windowUnit(m, { w: 1.5, h: 2.6, t: 0.5, arch: true, frame: COLORS.darkWood, trim: shade(COLORS.stone, 1.12), age: s.age })));
		}
	},
};

export const lantern_room = {
	about: "The glazed top of a lighthouse: gallery with railing, glass room, lit lens and domed cap. y = 0 sits on the tower's top.",
	settings: {
		radius: { type: "number", min: 2, max: 12, default: 3.4, about: "of the glass room" },
		height: { type: "number", min: 3, max: 14, default: 5.5 },
		gallery: { type: "number", min: 0.8, max: 5, default: 1.9, about: "width of the walkway" },
		color: { type: "color", default: "#b5493a", about: "the cap" },
		light_color: { type: "color", default: "#ffe2ae" },
	},
	make(m, s) {
		const out = s.radius + s.gallery;
		const iron = rgb("#3a4145");
		m.cylinder("Gallery", out * 2, 0.5, [0, 0.2, 0], rgb("#6f7375"), "Slate");
		m.cylinder("Gallery edge", out * 2 + 0.3, 0.2, [0, 0.36, 0], iron, "Metal");
		for (let i = 0; i < 12; i++) m.within([0, 0, 0], [0, i * 30, 0], () => m.wedge("Bracket", [0.3, 1.1, s.gallery * 0.9], [0, -0.5, -out + s.gallery * 0.5 + 0.1], iron, "Metal", [180, 180, 0]));
		ring(m, out - 0.25, 3, 16, iron, 0.42);
		const n = 10;
		const h = s.height;
		drum(m, "Base", s.radius + 0.1, s.radius + 0.1, 0.4, 0.9, n, 0.4, rgb("#ece5d8"), "Plaster");
		for (let i = 0; i < n; i++)
			m.within([0, 0, 0], [0, (i * 360) / n, 0], () => {
				const w = 2 * s.radius * Math.tan(Math.PI / n);
				m.block("Pane", [w - 0.05, h - 1.3, 0.1], [0, 1.2 + (h - 1.3) / 2, -s.radius + 0.1], rgb("#cfe0e0"), "Glass", undefined, { transparency: 0.7, reflectance: 0.08 });
				m.block("Bar", [w + 0.06, 0.12, 0.24], [0, 1.2 + (h - 1.2) / 2, -s.radius + 0.11], iron, "Metal");
			});
		for (let i = 0; i < n; i++) m.within([0, 0, 0], [0, ((i + 0.5) * 360) / n, 0], () => m.block("Mullion", [0.24, h - 0.42, 0.28], [0, 0.42 + (h - 0.42) / 2, -s.radius / Math.cos(Math.PI / n) + 0.1], iron, "Metal"));
		m.cylinder("Pedestal", s.radius * 0.7, 1.6, [0, 1.2, 0], iron, "Metal");
		const lens = m.cylinder("Lens", s.radius * 0.85, h * 0.42, [0, 2 + h * 0.21, 0], mix(rgb(s.light_color), [232, 160, 70], 0.4), "Neon");
		m.light(lens, rgb(s.light_color), { range: 46, brightness: 2.4 });
		for (const k of [0, 0.5, 1]) m.cylinder("Lens ring", s.radius * 0.94, 0.16, [0, 2 + h * 0.42 * k, 0], iron, "Metal");
		const c = rgb(s.color);
		m.cylinder("Cap rim", s.radius * 2 + 1.2, 0.4, [0, h + 0.15, 0], shade(c, 0.84), "Metal");
		drum(m, "Cap", s.radius + 0.5, s.radius * 0.62, h + 0.3, s.radius * 0.5, n, 0.5, c, "Metal", { vary: 0.025 });
		drum(m, "Cap", s.radius * 0.66, 0.2, h + 0.3 + s.radius * 0.48, s.radius * 0.36, n, 0.4, shade(c, 1.04), "Metal", { vary: 0.025 });
		m.cylinder("Vent", 0.9, 0.7, [0, h + 0.5 + s.radius * 0.84, 0], shade(c, 0.8), "Metal");
		m.ball("Vent", 0.95, [0, h + 0.95 + s.radius * 0.84, 0], shade(c, 0.9), "Metal");
		m.rod("Rod", [0, h + 1 + s.radius * 0.84, 0], [0, h + 3 + s.radius * 0.84, 0], 0.12, iron, "Metal");
	},
};

// A round railing: posts, a handrail of short chords and a lower rail.
export function ring(m, r, h, posts, color, base = 0) {
	const chord = 2 * r * Math.sin(Math.PI / posts) + 0.08;
	const inset = r * Math.cos(Math.PI / posts);
	for (let i = 0; i < posts; i++) {
		m.within([0, base, 0], [0, (i * 360) / posts, 0], () => m.block("Post", [0.2, h, 0.2], [0, h / 2, -r], color, "Metal"));
		m.within([0, base, 0], [0, ((i + 0.5) * 360) / posts, 0], () => {
			m.block("Handrail", [chord, 0.2, 0.3], [0, h, -inset], shade(color, 1.1), "Metal");
			for (const k of [0.36, 0.68]) m.block("Rail", [chord, 0.11, 0.11], [0, h * k, -inset], color, "Metal");
		});
	}
}
