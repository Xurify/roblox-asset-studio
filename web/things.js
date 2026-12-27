// What stands in an area of a place, told as things ("House", "Lamp x4") and not as parts. Shared by the page,
// which marks an area, and the server, which takes the things out. No three.js here, and nothing that draws.

// A Model this wide with this many models in it is a map or a street, not one thing.
const WIDE = 60;
const MANY = 4;

const listOf = (x) => (Array.isArray(x) ? x : Object.values(x || {}));

export function boxOf(p) {
	const half = [0, 1, 2].map((r) => [0, 1, 2].reduce((s, c) => s + (Math.abs(p.cf[3 + r * 3 + c]) * p.s[c]) / 2, 0));
	return { min: half.map((h, k) => p.cf[k] - h), max: half.map((h, k) => p.cf[k] + h) };
}

const join = (a, b) => ({ min: a.min.map((v, k) => Math.min(v, b.min[k])), max: a.max.map((v, k) => Math.max(v, b.max[k])) });
export const boxAll = (boxes) => boxes.reduce((a, b) => (a ? join(a, b) : b), null);

// Reads a scene once, so an area can be marked again at every move of the pointer.
export function survey(scene) {
	const parts = listOf(scene.parts);
	const tree = listOf(scene.tree);
	const boxes = parts.map(boxOf);
	const spans = tree.map(() => null); // the box of everything in a container
	const models = tree.map(() => 0);
	for (const node of tree) if (node.u !== undefined && node.c === "Model") models[node.u]++;
	parts.forEach((p, i) => {
		for (let u = p.u; u !== undefined; u = tree[u].u) spans[u] = spans[u] ? join(spans[u], boxes[i]) : boxes[i];
	});
	const crowd = tree.map((node, u) => {
		const b = spans[u];
		return node.c !== "Model" || (models[u] >= MANY && b && Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]) > WIDE);
	});
	// The one thing a part belongs to: the outermost model around it that isn't a crowd. -1 for a loose part.
	const homeOf = (p) => {
		let home = -1;
		for (let u = p.u; u !== undefined && !crowd[u]; u = tree[u].u) home = u;
		return home;
	};
	const homes = parts.map(homeOf);
	const members = new Map();
	homes.forEach((h, i) => {
		if (h < 0) return;
		if (!members.has(h)) members.set(h, []);
		members.get(h).push(i);
	});
	return { parts, tree, hidden: listOf(scene.hidden), boxes, homes, members, homeOf };
}

// The parts whose things stand in the box [x0, z0, x1, z1]. A thing goes whole or not at all: it is in when more than
// half of its footprint is. One much wider than the area is the ground, or a building around it, and never is.
export function partsIn(s, [x0, z0, x1, z1]) {
	const stands = (b) => {
		const [w, d] = [b.max[0] - b.min[0], b.max[2] - b.min[2]];
		if (w > (x1 - x0) * 1.25 || d > (z1 - z0) * 1.25) return false;
		const share = (lo, hi, from, to) => Math.max(0, Math.min(hi, to) - Math.max(lo, from)) / Math.max(1e-6, hi - lo);
		return share(b.min[0], b.max[0], x0, x1) * share(b.min[2], b.max[2], z0, z1) > 0.5;
	};
	const out = [];
	for (const ids of s.members.values()) if (stands(boxAll(ids.map((i) => s.boxes[i])))) out.push(...ids);
	s.homes.forEach((h, i) => h < 0 && stands(s.boxes[i]) && out.push(i));
	return out.sort((a, b) => a - b);
}

export const thingAt = (s, i) => (s.homes[i] < 0 ? [i] : s.members.get(s.homes[i]));

const SMALL = 6;

// Groups parts into named things: [{ name, label, parts, box, live, path, node }]. A loose part is a thing of its own when
// it is big enough to point at; small ones of one name, such as the stones of a path, count as one.
export function thingsOf(s, ids) {
	const groups = new Map();
	for (const i of ids) {
		const p = s.parts[i];
		const key = s.homes[i] >= 0 ? `m${s.homes[i]}` : Math.max(...p.s) > SMALL ? `p${i}` : `${p.u}|${p.n}|${Boolean(p.l)}`;
		if (!groups.has(key)) groups.set(key, { node: s.homes[i], parts: [] });
		groups.get(key).parts.push(i);
	}
	const inside = (u, home) => {
		for (; u !== undefined; u = s.tree[u].u) if (u === home) return true;
		return false;
	};
	const used = new Map();
	return [...groups.values()].map(({ node, parts }) => {
		const first = s.parts[parts[0]];
		const label = String(node >= 0 ? s.tree[node].n : first.n).slice(0, 40) || "Part";
		const n = (used.get(label) || 0) + 1;
		used.set(label, n);
		const live = parts.some((i) => s.parts[i].l) || (node >= 0 && (s.tree.some((t, u) => t.l && inside(u, node)) || s.hidden.some((h) => h.l && inside(h.u, node))));
		const path = [];
		for (let u = node >= 0 ? s.tree[node].u : first.u; u !== undefined; u = s.tree[u].u) path.unshift(s.tree[u].n);
		return { name: n > 1 ? `${label} ${n}` : label, label, node, parts, box: boxAll(parts.map((i) => s.boxes[i])), live, path: ["Workspace", ...path, label].join(".") };
	});
}

// "House, Lamp x4 and 3 more"
export function nameThings(things, most = 4) {
	const count = new Map();
	for (const t of things) count.set(t.label, (count.get(t.label) || 0) + (t.node >= 0 ? 1 : t.parts.length));
	const names = [...count].map(([n, k]) => (k > 1 ? `${n} ×${k}` : n));
	const rest = names.length - most;
	const said = rest > 1 ? [...names.slice(0, most), `${rest} more`] : names;
	return said.length > 1 ? `${said.slice(0, -1).join(", ")} and ${said.at(-1)}` : said[0] || "";
}
