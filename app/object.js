// Objects the AI designs itself: a named list of parts that can be repeated, ringed and mirrored, then placed at any size.
//   { about, colors: { slot: "#rrggbb" }, parts: [{ shape, size_x, ..., at, turn, color, chain, ring, mirror }] }
// Designs are written around their own foot: y = 0 is the ground and the front faces -Z.
import { mul, pose } from "./cframe.js";
import { hashOf, random, rgb } from "./kit/maker.js";

export const MAX_OBJECT_PARTS = 1500;

const vector = (v) => Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n) && Math.abs(n) <= 1000);
const within = (v, min, max, fallback) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);
const ZERO = [0, 0, 0];

// The mirror image across x = 0 or z = 0. Every shape but the corner wedge is its own mirror image left to right.
function reflect({ cf, size, shape }, side) {
	const row = side === "x" ? 0 : 2;
	const out = cf.map((v, i) => (i === row || (i >= 3 && Math.floor((i - 3) / 3) === row) ? -v : v));
	for (const i of [3, 6, 9]) out[i] = -out[i];
	if (shape !== "CornerWedge") return { cf: out, size, shape };
	return { cf: mul(out, pose(ZERO, [0, 90, 0])), size: [size[2], size[1], size[0]], shape };
}

const TURNS = { x: (d) => [d, 0, 0], y: (d) => [0, d, 0], z: (d) => [0, 0, d] };

// Where each copy of one listed part goes, as [{ cf, size, shape, grow }].
export function copiesOf(part, s) {
	const size = [s.size_x, s.size_y, s.size_z];
	const own = pose(ZERO, [s.tip, part.turn || 0, s.roll]);
	const chain = part.chain || { count: 1 };
	let out = [];
	// Each link starts from the last one's frame, so a small turn bends the chain into a tail, a horn or a spiral.
	let frame = pose(part.at);
	let grow = 1;
	for (let i = 0; i < chain.count; i++) {
		out.push({ cf: mul(frame, own), size: size.map((v) => v * grow), shape: s.shape, grow });
		frame = mul(frame, pose((chain.move || ZERO).map((v) => v * grow), [chain.tip || 0, chain.turn || 0, chain.roll || 0]));
		grow *= chain.scale || 1;
	}
	if (part.ring) {
		const { count, axis = "y", around = ZERO, arc = 360 } = part.ring;
		const step = arc === 360 ? 360 / count : arc / (count - 1);
		const back = pose(around.map((v) => -v));
		out = Array.from({ length: count }, (_, i) => mul(pose(around, TURNS[axis](i * step)), back)).flatMap((turn) => out.map((c) => ({ ...c, cf: mul(turn, c.cf) })));
	}
	for (const side of part.mirror || "") out = out.flatMap((c) => [c, { ...c, ...reflect(c, side) }]);
	return out;
}

// Checks what the AI sent. `cleanPart` checks the settings an ordinary part has too. Throws `Bad` with words it can act on.
export function readDesign(input, cleanPart, Bad) {
	const notes = [];
	const colors = {};
	for (const [slot, hex] of Object.entries(input.colors || {})) {
		if (!/^[a-z][\w-]{0,20}$/i.test(slot) || !/^#[0-9a-f]{6}$/i.test(hex)) throw new Bad(`colors: ${slot} must be a short word with a #rrggbb color`);
		colors[slot] = hex;
	}
	if (!Array.isArray(input.parts) || !input.parts.length) throw new Bad("parts must list at least one part");
	if (input.parts.length > 160) throw new Bad("list at most 160 parts; use chain, ring and mirror for repeats");
	let total = 0;
	const parts = input.parts.map((raw, i) => {
		const who = `part ${i + 1}${typeof raw?.name === "string" ? ` (${raw.name})` : ""}`;
		if (!vector(raw?.at)) throw new Bad(`${who}: at must be [x, y, z]`);
		const { name, at, turn, chain, ring, mirror, color, ...settings } = raw;
		const slot = Object.hasOwn(colors, color ?? "");
		const checked = cleanPart({ ...settings, ...(color !== undefined && !slot && { color }) });
		notes.push(...checked.notes.map((n) => `${who}: ${n}`));
		const out = { name: typeof name === "string" && name.trim() ? name.trim().slice(0, 40) : `Part${i + 1}`, at, ...settings };
		if (color !== undefined) out.color = slot ? color : checked.settings.color;
		if (Number.isFinite(turn)) out.turn = turn;
		if (chain) {
			if (chain.move !== undefined && !vector(chain.move)) throw new Bad(`${who}: chain.move must be [x, y, z]`);
			out.chain = { count: Math.round(within(chain.count, 1, 60, 1)), move: chain.move || ZERO, scale: within(chain.scale, 0.5, 1.5, 1) };
			for (const k of ["turn", "tip", "roll"]) if (Number.isFinite(chain[k])) out.chain[k] = chain[k];
		}
		if (ring) {
			if (ring.around !== undefined && !vector(ring.around)) throw new Bad(`${who}: ring.around must be [x, y, z]`);
			out.ring = { count: Math.round(within(ring.count, 2, 60, 2)), axis: TURNS[ring.axis] ? ring.axis : "y", around: ring.around || ZERO, arc: within(ring.arc, 1, 360, 360) };
		}
		if (mirror) {
			if (!["x", "z", "xz"].includes(mirror)) throw new Bad(`${who}: mirror must be x, z or xz`);
			out.mirror = mirror;
		}
		total += (out.chain?.count || 1) * (out.ring?.count || 1) * 2 ** (mirror?.length || 0);
		return out;
	});
	if (total > MAX_OBJECT_PARTS) throw new Bad(`that is ${total} parts; keep an object under ${MAX_OBJECT_PARTS}`);
	return { design: { about: typeof input.about === "string" ? input.about.slice(0, 200) : "", colors, parts }, notes };
}

// The placed object as plain parts. `make(settings, cf, name)` is how the recipe makes any single part.
export function buildObject(design, { scale = 1, colors = {} }, { id, at, turn }, cleanPart, make) {
	const foot = pose(at, [0, turn, 0]);
	const next = random(hashOf(`object:${id}`));
	const paint = { ...design.colors, ...colors };
	const children = [];
	for (const part of design.parts) {
		const { settings: s } = cleanPart({ ...part, color: paint[part.color] || part.color });
		for (const c of copiesOf(part, s)) {
			const cf = mul(foot, [...c.cf.slice(0, 3).map((v) => v * scale), ...c.cf.slice(3)]);
			const [size_x, size_y, size_z] = c.size.map((v) => Math.max(0.05, v * scale));
			// A little unevenness, as the kit's own pieces have. Glowing parts keep one color.
			const light = s.material === "Neon" ? 1 : 1 + (next() - 0.5) * 0.07;
			const color = rgb(s.color).map((v) => Math.round(Math.min(255, v * light)));
			children.push(make({ ...s, size_x, size_y, size_z, light: Math.min(60, s.light * scale * c.grow) }, cf, part.name, color));
		}
	}
	return { class: "Model", name: id, children };
}

