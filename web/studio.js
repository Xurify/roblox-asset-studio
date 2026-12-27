// The page: shows the model, sends descriptions, keeps the versions.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Viewer } from "./render.js";
import { TEMPLATE } from "./template.js";
import { Marker } from "./area.js";
import { nameThings, thingsOf } from "./things.js";

const $ = (id) => document.getElementById(id);
const BACKDROP = [1, 0.985, 0.955];
const calm = matchMedia("(prefers-reduced-motion: reduce)");

// ---- the view -----------------------------------------------------------------------------------------------

const canvas = $("view");
const fade = $("fade");
let viewer, controls, marker;
let shown = null; // the scene on screen
let framed = true; // false once the person has turned the model themselves
let dirty = false;
let fading = null;

function startView() {
	viewer = new Viewer(canvas, innerWidth, innerHeight);
	viewer.setSize(innerWidth, innerHeight, Math.min(devicePixelRatio, 2));
	controls = new OrbitControls(viewer.camera, canvas);
	controls.enableDamping = !calm.matches;
	controls.dampingFactor = 0.09;
	controls.addEventListener("start", () => (framed = false));
	controls.addEventListener("change", () => (dirty = true));
	canvas.addEventListener("keydown", (e) => {
		const step = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] }[e.key];
		const zoom = { "+": 0.9, "=": 0.9, "-": 1.1 }[e.key];
		if (!shown || !(step || zoom)) return;
		e.preventDefault();
		framed = false;
		const arm = new THREE.Spherical().setFromVector3(viewer.camera.position.clone().sub(controls.target));
		if (step) {
			arm.theta += step[0];
			arm.phi = Math.min(Math.PI - 0.05, Math.max(0.05, arm.phi + step[1]));
		} else arm.radius *= zoom;
		viewer.camera.position.setFromSpherical(arm).add(controls.target);
		dirty = true;
	});
	marker = new Marker(viewer, controls, canvas, { tell: marking, redraw: () => (dirty = true) });
	canvas.addEventListener("dblclick", (e) => {
		if (!shown || shown.backdrop || area || job) return;
		marker.aim(e);
		const hit = marker.hits()[0];
		if (!hit) return;
		// Someone who points at a wall or a cliff means what is on top.
		const top = new THREE.Box3().setFromObject(hit.object).max.y;
		flyTo(hit.point.clone().setY(Math.min(top, hit.point.y + 30)));
	});
	let last = 0;
	const tick = (now = 0) => {
		requestAnimationFrame(tick);
		walk(Math.min(0.1, (now - last) / 1000));
		last = now;
		controls.update();
		// Only drawn when something moved, so a page left open doesn't keep the fans running.
		if (!dirty || !shown) return;
		dirty = false;
		if (viewer.skybox) viewer.skybox.position.copy(viewer.camera.position);
		viewer.composer.passes[0].camera = viewer.camera;
		viewer.composer.render();
	};
	tick();
}

// Getting about in a place, which is far too big to only turn and zoom.
const held = new Set();
let lit = 0;

// The sun's shadows and the nearest lights follow where one looks.
function relight() {
	lit = performance.now();
	viewer.aim(controls.target, Math.min(400, Math.max(60, viewer.camera.position.distanceTo(controls.target))));
	dirty = true;
}

function flyTo(point) {
	const [from, look] = [viewer.camera.position.clone(), controls.target.clone()];
	const arm = from.clone().sub(look);
	// The farther it was, the more of what is round it comes along.
	const s = new THREE.Spherical().setFromVector3(arm);
	s.radius = Math.min(110, Math.max(16, from.distanceTo(point) * 0.3));
	s.phi = Math.min(s.phi, 0.95);
	const to = point.clone().add(new THREE.Vector3().setFromSpherical(s));
	const began = performance.now();
	const time = calm.matches ? 1 : 900;
	framed = false;
	const at = shown;
	const step = () => {
		if (shown !== at || held.size) return;
		const t = Math.min(1, (performance.now() - began) / time);
		const k = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
		viewer.camera.position.lerpVectors(from, to, k);
		controls.target.lerpVectors(look, point, k);
		dirty = true;
		if (t < 1) requestAnimationFrame(step);
		else relight();
	};
	step();
}

function walk(seconds) {
	if (!held.size || !shown || shown.backdrop) return;
	const ahead = controls.target.clone().sub(viewer.camera.position);
	const speed = Math.max(24, ahead.length() * 0.9) * (held.has("ShiftLeft") ? 3 : 1) * seconds;
	ahead.setY(0).normalize();
	const side = new THREE.Vector3(-ahead.z, 0, ahead.x);
	const go = new THREE.Vector3();
	for (const [key, dir, way] of [["KeyW", ahead, 1], ["KeyS", ahead, -1], ["KeyD", side, 1], ["KeyA", side, -1], ["KeyE", viewer.camera.up, 1], ["KeyQ", viewer.camera.up, -1]]) if (held.has(key)) go.addScaledVector(dir, way);
	if (!go.lengthSq()) return;
	go.setLength(speed);
	viewer.camera.position.add(go);
	controls.target.add(go);
	framed = false;
	dirty = true;
	if (performance.now() - lit > 400) relight();
}

addEventListener("keydown", (e) => {
	if (!/^(Key[WASDQE]|ShiftLeft)$/.test(e.code) || e.ctrlKey || e.metaKey || e.altKey || e.target.matches?.("input, textarea")) return;
	held.add(e.code);
});
addEventListener("keyup", (e) => held.delete(e.code) && !held.size && shown && relight());
addEventListener("blur", () => held.clear());

// The part of the window the panels leave free.
function freeSpace() {
	const top = 72;
	const bottom = innerHeight - $("chips").parentElement.getBoundingClientRect().top + 12;
	const strip = innerWidth <= 760 && !$("versions").hidden ? $("versions").offsetHeight : 0;
	return { top, bottom: Math.min(innerHeight * 0.6, bottom + strip) };
}

function frame() {
	const { top, bottom } = freeSpace();
	const cam = viewer.camera;
	const views = shown.backdrop ? viewer.modelViews() : viewer.views();
	// A place whose scripts ran has a player in it: start behind them, where the game is meant to be seen from.
	const from = shown.backdrop ? "left" : shown.simulated && shown.avatars?.length ? "player" : "overview";
	const v = views.find((x) => x.name === from);
	if (from === "overview") viewer.thinFog();
	cam.fov = v.fov;
	cam.aspect = innerWidth / innerHeight;
	cam.up.set(0, 1, 0);
	const look = new THREE.Vector3(...v.look);
	const room = Math.max(0.35, (innerHeight - top - bottom) / innerHeight);
	// A tall phone is short of width, a wide screen of height: step back only as far as the tighter one needs.
	const back = shown.backdrop ? (innerWidth < innerHeight ? Math.max(1.02, 0.55 / room) : 1.04 / room) : 1;
	cam.position.set(...v.pos).sub(look).multiplyScalar(back).add(look);
	cam.setViewOffset(innerWidth, innerHeight, 0, (bottom - top) / 2, innerWidth, innerHeight);
	controls.target.copy(look);
	cam.lookAt(look);
	const size = cam.position.distanceTo(look);
	controls.minDistance = size * 0.08;
	controls.maxDistance = shown.backdrop ? size * 4 : 6000;
	viewer.aim(look, v.reach || Math.min(400, Math.max(60, size)));
	framed = true;
	dirty = true;
}

// Every change of model is a cross-fade: the old picture is laid on top and fades away.
function show(scene, bin, { reframe = framed } = {}) {
	paint(() => {
		const had = shown;
		shown = scene;
		viewer.load(scene, bin);
		if (reframe || !had) frame();
		else viewer.aim(controls.target, shown.backdrop ? viewer.extent().getSize(new THREE.Vector3()).length() * 0.6 + 4 : 200);
	});
}

// The place with an area redesigned, or as it was (null). The camera stays where it is.
function showLayer(layer) {
	paint(() => {
		viewer.swap(layer);
		viewer.aim(controls.target, Math.min(400, Math.max(60, viewer.camera.position.distanceTo(controls.target))));
	});
}

function paint(change) {
	const had = shown;
	if (had) {
		fade.width = canvas.width;
		fade.height = canvas.height;
		fade.getContext("2d").drawImage(canvas, 0, 0);
	}
	change();
	dirty = true;
	fading?.cancel();
	if (had) fading = fade.animate([{ opacity: 1 }, { opacity: 0 }], { duration: calm.matches ? 120 : 420, easing: "ease-in-out" });
	else canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: calm.matches ? 120 : 420, easing: "ease-out" });
}

// ---- versions -----------------------------------------------------------------------------------------------

let state = { ready: false, examples: [], looks: [] };
let look = localStorage.getItem("look") || ""; // id of the game new models are made to match
let versions = []; // { id, doc, scene, parts, label, example, step }
let current = -1;
let opened = null; // { file, name } while a Roblox file is on screen
let job = null;
// The area of the opened place being redesigned: { on } while marking, then { marked, things, all }, and { id } once asked.
let area = null;

const model = () => (opened && !area ? null : versions[current]?.before ? null : versions[current]);
const count = (n) => `${n.toLocaleString("en")} ${n === 1 ? "part" : "parts"}`;

const icon = (name, cls = "") => `<svg class="icon ${cls}" aria-hidden="true"><use href="#i-${name}" /></svg>`;
const el = (tag, props = {}, ...inside) => {
	const e = Object.assign(document.createElement(tag), props);
	e.append(...inside);
	return e;
};

function say(text, bad = false) {
	$("said").textContent = text;
	$("status").classList.toggle("bad", bad);
}

function chip(text, attrs, run) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = "quiet";
	b.textContent = text;
	b.disabled = Boolean(job);
	for (const [k, v] of Object.entries(attrs)) b.dataset[k] = v;
	b.onclick = run;
	return b;
}

function refresh() {
	const m = model();
	const busy = Boolean(job);
	document.body.dataset.state = busy ? "working" : "ready";
	document.body.classList.toggle("place", Boolean(opened) && !opened.isModel);
	document.body.classList.toggle("marking", Boolean(area?.on));
	$("title").textContent = opened?.name || m?.doc.name || "Asset Studio";
	document.title = opened || m ? `${$("title").textContent} – Asset Studio` : "Asset Studio";
	$("facts").textContent = opened ? (m ? `${m.doc.name}, ${count(m.parts)} new` : opened.facts) : m ? count(m.parts) : "";
	$("download").hidden = !m || busy;
	$("new").hidden = busy || (!m && !opened);
	$("open").disabled = busy;
	$("ask").textContent = m ? "Change it" : area ? "Redesign this area" : "Describe a model";
	$("prompt").placeholder = m ? (area ? "more lanterns, and leave a path through the middle" : "older, add moss, make the roof green") : area ? "a small night market with lanterns" : "a cozy wooden bus stop with a lamp";
	const unmarked = area && !area.marked;
	$("prompt").disabled = $("go").disabled = !state.ready || busy || unmarked;
	$("form").hidden = Boolean(unmarked) && !busy;
	$("prompt").hidden = !state.ready;
	$("go").textContent = m ? "Change" : area ? "Redesign" : "Build";
	$("downloads").textContent = m && area && innerWidth > 760 ? (inFile(m) ? "Download place" : "Download model") : "Download";
	$("go").hidden = busy;
	$("stop").hidden = !busy;
	$("note").hidden = state.ready || busy;
	$("note").textContent = m || opened ? "To use your own words here, set ANTHROPIC_API_KEY and restart. Claude Code needs no key: see the README." : "No ANTHROPIC_API_KEY is set, so only these examples can be built here. Claude Code needs no key: see the README.";

	if (!state.looks.some((l) => l.id === look)) look = "";
	const game = state.looks.find((l) => l.id === look);
	$("game").classList.toggle("on", Boolean(game));
	$("game").dataset.look = look;
	$("game").disabled = busy;
	$("game").innerHTML = game ? icon("chevron", "chevron") : icon("game") + icon("chevron", "chevron");
	$("game").insertBefore(el("span", { textContent: game ? `Matching ${game.name}` : area ? "Matching this place" : "Match a game" }), $("game").lastChild);
	if (game) $("game").prepend(el("img", { src: pictureOf(game), alt: "" }));
	if (busy) closeGames();

	const chips = [];
	const place = !busy && opened && !opened.isModel && opened.facts !== count(0);
	if (place && !area) chips.push(chip("Redesign an area", { area: "" }, startMarking));
	if (place && area?.on) chips.push(chip("Cancel", { cancel: "" }, leaveArea));
	if (place && area?.marked && !versions.length) {
		chips.push(chip("Mark another area", { again: "" }, startMarking));
		const live = area.things.filter((t) => t.live);
		if (live.length) {
			const b = chip(`Replace ${nameThings(live, 2)} too`, { all: "" }, () => ((area.all = !area.all), (area.id = undefined), tellArea(), refresh()));
			b.setAttribute("aria-pressed", String(area.all));
			chips.push(b);
		}
		chips.push(chip("Cancel", { cancel: "" }, leaveArea));
	}
	if (place && area && m) {
		chips.push(chip("Redesign another area", { next: "" }, settle));
		if (inFile(m)) chips.push(chip("Download only the model", { model: "" }, () => download("model")));
	}
	if (place && !area) chips.push(chip(opened.look ? "Add this view too" : "Match this game's look", { match: "" }, matchGame));
	if (!busy && !area && opened?.scripts) chips.push(chip("Run its scripts", { run: "" }, () => openFile(opened.file, 12)));
	if (!busy && m?.example) {
		const next = m.example.refinements[m.step];
		if (next) chips.push(chip(next, { change: m.step }, () => build({ example: m.example, step: m.step, label: next })));
	}
	const start = !busy && !m && !opened;
	$("gallery").hidden = !start;
	if (start && !$("gallery").children.length)
		$("gallery").append(
			...state.examples.map((e) => {
				const b = chip(e.title, { example: e.slug }, () => build({ example: e, label: e.prompt }));
				b.disabled = false;
				const img = new Image();
				img.src = `/web/thumbs/${e.slug}.jpg`;
				img.alt = "";
				b.prepend(img);
				return b;
			})
		);
	$("chips").replaceChildren(...chips);

	$("versions").hidden = versions.length < 2;
	$("history").replaceChildren(
		...versions.map((v, i) => {
			const li = document.createElement("li");
			const b = document.createElement("button");
			b.type = "button";
			if (v.thumb) b.append(el("img", { src: v.thumb, alt: "" }));
			b.append(el("span", { textContent: v.label }));
			b.title = v.label;
			b.disabled = busy;
			if (i === current) b.setAttribute("aria-current", "true");
			b.onclick = () => {
				if (i === current) return;
				current = i;
				say(area ? noteOf(v) : "");
				if (area) showLayer(v.layer);
				else show(v.scene, null);
				refresh();
				$("history").children[i].firstChild.focus();
			};
			li.append(b);
			return li;
		})
	);
	const panel = innerHeight - document.querySelector("main").getBoundingClientRect().top + 6;
	document.body.style.setProperty("--panel", `${panel}px`);
	if (innerWidth <= 760) $("history").children[current]?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

// ---- building -----------------------------------------------------------------------------------------------

async function problem(res) {
	try {
		return (await res.json()).message;
	} catch {
		return `The server answered with an error (${res.status}).`;
	}
}

async function build({ prompt, example, step = 0, label }) {
	const base = model();
	const stop = new AbortController();
	job = stop;
	const inArea = area;
	const began = Date.now();
	const tell = () => {
		const s = Math.floor((Date.now() - began) / 1000);
		$("clock").textContent = s < 3 ? "" : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
	};
	const clock = setInterval(tell, 1000);
	say("Starting");
	refresh();
	const before = { shown, bin: opened?.bin };
	let drawn = 0;
	let waiting = null;
	let timer = 0;
	let result = null;
	let failed = "";
	const wasOpened = opened;
	// Steps can arrive faster than they can be watched: hold each for a beat and skip to the newest.
	const draw = () => {
		timer = 0;
		if (!waiting) return;
		drawn = performance.now();
		const next = waiting;
		waiting = null;
		if (inArea) showLayer(next);
		else show(next, null, { reframe: !base || framed });
	};
	try {
		if (inArea) marker.clear();
		if (inArea && !inArea.id) {
			inArea.before = thumb();
			inArea.id = await sendArea();
		}
		const body = { prompt, example: example?.slug, step, look: look || undefined, area: inArea?.id, ...(base && { doc: base.doc }) };
		const res = await fetch(base ? "/api/refine" : "/api/make", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: stop.signal });
		if (!res.ok) throw new Error(await problem(res));
		const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
		let rest = "";
		for (;;) {
			const { value, done } = await reader.read();
			if (done) break;
			const lines = (rest + value).split("\n");
			rest = lines.pop();
			for (const line of lines) {
				const e = JSON.parse(line);
				if (e.type === "status") say(e.text);
				else if (e.type === "model") {
					waiting = inArea ? e.layer : e.scene;
					timer ||= setTimeout(draw, Math.max(0, 700 - (performance.now() - drawn)));
				} else if (e.type === "done") result = e;
				else if (e.type === "error") throw new Error(e.message);
			}
		}
		if (!result) throw new Error("The connection closed before the model was done.");
	} catch (e) {
		if (!stop.signal.aborted) failed = e instanceof TypeError ? "Can't reach the server. Is it still running?" : e.message;
	}
	clearTimeout(timer);
	clearInterval(clock);
	$("clock").textContent = "";
	job = null;
	if (result) {
		if (!base) versions = inArea ? [{ before: true, label: "As it was", layer: null, thumb: inArea.before }] : [];
		// Changing an older version starts again from there.
		if (base) versions = versions.slice(0, current + 1);
		versions.push({ id: result.id, doc: result.doc, scene: result.scene, layer: result.layer, area: result.area, said: result.said, parts: result.parts, label, example, step: example ? (base ? step + 1 : 0) : 0 });
		current = versions.length - 1;
		if (!inArea) opened = null;
		$("prompt").value = "";
		say(inArea ? noteOf(versions[current]) : result.said || "");
		refresh();
		if (inArea) showLayer(result.layer);
		else show(result.scene, null);
		versions[current].thumb = thumb();
		refresh();
	} else {
		opened = wasOpened;
		say(failed || "Stopped", Boolean(failed));
		refresh();
		if (inArea) {
			showLayer(versions[current]?.layer || null);
			if (!versions.length) marker.set(inArea.marked.box, inArea.marked.parts, inArea.marked.ground, false);
			say(failed || "Stopped", Boolean(failed));
		} else if (before.shown && before.shown !== shown) show(before.shown, before.bin);
		else if (!before.shown && shown) clearView();
	}
}

// Where the marked area is on screen, with some of what is round it.
function areaOnScreen() {
	const [x0, z0, x1, z1] = area.marked.box;
	const y = area.marked.ground;
	const [xs, ys] = [[], []];
	viewer.camera.updateMatrixWorld();
	for (const x of [x0, x1])
		for (const z of [z0, z1])
			for (const up of [0, 10]) {
				const p = new THREE.Vector3(x, y + up, z).project(viewer.camera);
				if (p.z > 1) return null;
				xs.push(((p.x + 1) / 2) * canvas.width);
				ys.push(((1 - p.y) / 2) * canvas.height);
			}
	const [l, r, t, b] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
	const w = Math.min(canvas.width, canvas.height * 1.27, Math.max(r - l, (b - t) * 1.27) * 1.35);
	const h = w / 1.27;
	return [Math.min(canvas.width - w, Math.max(0, (l + r - w) / 2)), Math.min(canvas.height - h, Math.max(0, (t + b - h) / 2)), w, h];
}

// The model as it stands on screen, small, for the list of versions.
function thumb() {
	const { top, bottom } = freeSpace();
	const k = canvas.height / innerHeight;
	const free = Math.max(60, innerHeight - top - bottom) * k;
	const w = Math.min(canvas.width, free * 1.27);
	const h = w / 1.27;
	const crop = (area?.marked && areaOnScreen()) || [(canvas.width - w) / 2, top * k + (free - h) / 2, w, h];
	const c = el("canvas", { width: 140, height: 110 });
	viewer.composer.passes[0].camera = viewer.camera;
	viewer.composer.render();
	c.getContext("2d").drawImage(canvas, ...crop, 0, 0, 140, 110);
	return c.toDataURL("image/jpeg", 0.85);
}

function clearView() {
	shown = null;
	framed = true;
	const gone = canvas.animate([{ opacity: 1 }, { opacity: 0 }], { duration: calm.matches ? 1 : 300, easing: "ease-in" });
	gone.onfinish = () => {
		if (shown) return;
		viewer.renderer.setClearColor(0, 0);
		viewer.renderer.setRenderTarget(null);
		viewer.renderer.clear();
	};
}

// ---- redesigning an area of an opened place ----------------------------------------------------------------------

function startMarking() {
	area = { on: true };
	marker.clear();
	marker.start(shown);
	squareUp();
	closeGames();
	say(matchMedia("(pointer: coarse)").matches ? "Drag over the area, or tap one thing. Two fingers turn the view." : "Drag over the area, or click one thing. The right button turns the view, and W, A, S and D move it.");
	refresh();
	canvas.focus({ preventScroll: true });
}

// Turns the view to face along the map, and a little from above: a box drawn on screen is then the box on the ground.
function squareUp() {
	const arm = new THREE.Spherical().setFromVector3(viewer.camera.position.clone().sub(controls.target));
	const from = { theta: arm.theta, phi: arm.phi };
	const quarter = Math.PI / 2;
	const to = { theta: Math.round(arm.theta / quarter) * quarter, phi: Math.min(arm.phi, 0.85) };
	// Not through a ceiling: a view from inside a room stays inside it.
	const up = new THREE.Vector3().setFromSpherical(new THREE.Spherical(1, to.phi, to.theta));
	if (marker.blocked(controls.target, up, arm.radius) && !marker.blocked(controls.target, viewer.camera.position.clone().sub(controls.target).normalize(), arm.radius)) to.phi = from.phi;
	if (Math.abs(to.theta - from.theta) + Math.abs(to.phi - from.phi) < 0.02) return;
	framed = false;
	const began = performance.now();
	const time = calm.matches ? 1 : 520;
	const turn = () => {
		if (!area?.on || marker.drag) return;
		const t = Math.min(1, (performance.now() - began) / time);
		const k = 1 - (1 - t) ** 3;
		arm.theta = from.theta + (to.theta - from.theta) * k;
		arm.phi = from.phi + (to.phi - from.phi) * k;
		viewer.camera.position.setFromSpherical(arm).add(controls.target);
		dirty = true;
		if (t < 1) requestAnimationFrame(turn);
	};
	turn();
}

function leaveArea() {
	marker.stop();
	marker.clear();
	area = null;
	versions = [];
	current = -1;
	say("");
	refresh();
}

// The marker calls this at every move, and once more with the ground measured when the pointer lets go.
function marking(marked) {
	if (!area || job) return;
	area.things = thingsOf(marker.s, marked.parts);
	area.box = marked.box;
	if (!marked.final) return tellArea(marked);
	if (marked.tooSmall || marked.tooBig) {
		marker.clear();
		return say(marked.tooBig ? "That is too big for one go. Keep it within 160 by 160 studs." : "That is too small. Drag over a wider area.", true);
	}
	marker.stop();
	area = { marked, things: area.things, box: marked.box, all: false };
	tellArea();
	refresh();
	if (state.ready) $("prompt").focus();
}

function tellArea() {
	const [x0, z0, x1, z1] = area.box;
	const go = area.things.filter((t) => area.all || !t.live);
	const stay = area.things.filter((t) => !area.all && t.live);
	// Only what will go is lit.
	marker.light(go.flatMap((t) => t.parts));
	const size = `${Math.round(x1 - x0)} × ${Math.round(z1 - z0)} studs`;
	const parts = [go.length ? `${nameThings(go)} will be replaced.` : stay.length ? "" : "Nothing stands here yet."];
	if (stay.length) parts.push(`${nameThings(stay)} ${stay.length > 1 ? "stay" : "stays"}, because scripts use ${stay.length > 1 ? "them" : "it"}.`);
	say([`${size}.`, ...parts].filter(Boolean).join(" "));
}

async function sendArea() {
	const { marked, all } = area;
	const cam = viewer.camera;
	const view = { pos: cam.position.toArray(), look: controls.target.toArray(), fov: cam.fov };
	const res = await fetch("/api/area", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ place: opened.id, parts: marked.parts, box: marked.box, ground: marked.ground, heights: marked.heights, view, all }) });
	if (!res.ok) throw new Error(await problem(res));
	return (await res.json()).id;
}

const inFile = (v) => !v.area.coded.length;

// What the AI said, and what is left to do by hand when a script built what was here.
function noteOf(v) {
	if (v.before) return "";
	return [v.said, inFile(v) ? "" : `A script makes ${v.area.named} when the game runs. Take that out of the script when you put this in.`].filter(Boolean).join(" ");
}

// Keeps this redesign in the place and goes on to the next one.
async function settle() {
	const m = model();
	job = new AbortController();
	say("Keeping this one");
	refresh();
	try {
		const res = await fetch("/api/settle", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: m.id }) });
		if (!res.ok) throw new Error(await problem(res));
		const r = await res.json();
		const bin = r.bin ? await (await fetch(r.bin)).arrayBuffer() : null;
		Object.assign(opened, { id: r.id, bin, facts: count(r.parts), scripts: false });
		job = null;
		versions = [];
		current = -1;
		show(r.scene, bin, { reframe: false });
		startMarking();
	} catch (e) {
		job = null;
		say(e instanceof TypeError ? "Can't reach the server. Is it still running?" : e.message, true);
		refresh();
	}
}

// ---- files --------------------------------------------------------------------------------------------------

async function openFile(file, run = 0) {
	if (!file || job) return;
	if (area) leaveArea();
	job = new AbortController();
	say(run ? "Running its scripts, up to a minute or two" : `Opening ${file.name}`);
	refresh();
	let failed = "";
	try {
		const res = await fetch(`/api/open?name=${encodeURIComponent(file.name)}&run=${run}`, { method: "POST", body: file, signal: job.signal });
		if (!res.ok) throw new Error(await problem(res));
		const r = await res.json();
		const bin = r.bin ? await (await fetch(r.bin)).arrayBuffer() : null;
		// A model file has no light of its own, so it gets a new place's.
		if (r.isModel) Object.assign(r.scene, TEMPLATE, { backdrop: BACKDROP });
		opened = { file, id: r.id, name: r.name, bin, facts: count(r.parts), isModel: r.isModel, scripts: !run && !r.isModel && r.scripts > 0 };
		versions = [];
		current = -1;
		job = null;
		const about = !r.isModel && !matchMedia("(pointer: coarse)").matches ? "Double-click something to fly there, or move with W, A, S and D." : "";
		if (r.parts) say(opened.scripts ? "This place has scripts that may build more of it." : about);
		else say(opened.scripts ? "Nothing is saved in this place. Its scripts may build it." : "There is nothing to show in this file.");
		refresh();
		show(r.scene, bin, { reframe: true });
	} catch (e) {
		if (!job?.signal.aborted) failed = e instanceof TypeError ? "Can't reach the server. Is it still running?" : e.message;
		job = null;
		say(failed || "Stopped", Boolean(failed));
		refresh();
	}
}

// ---- the game to match ----------------------------------------------------------------------------------------

// A picture as the server wants it: a JPEG no wider than 1280, and a small grid of its colors.
function shotOf(source, width, height) {
	const draw = (w, h) => {
		const c = document.createElement("canvas");
		[c.width, c.height] = [w, h];
		const x = c.getContext("2d");
		x.drawImage(source, 0, 0, w, h);
		return [c, x];
	};
	const k = Math.min(1, 1280 / Math.max(width, height));
	const [big] = draw(Math.round(width * k), Math.round(height * k));
	const [, small] = draw(64, 40);
	const d = small.getImageData(0, 0, 64, 40).data;
	const pixels = [];
	for (let i = 0; i < d.length; i += 4) pixels.push([d[i], d[i + 1], d[i + 2]]);
	return { jpeg: big.toDataURL("image/jpeg", 0.85).split(",")[1], pixels };
}

async function saveLook(name, shots, from) {
	const res = await fetch("/api/looks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, shots, from }) });
	if (!res.ok) throw new Error(await problem(res));
	const r = await res.json();
	state.looks = r.looks;
	choose(r.id);
}

function choose(id) {
	look = id;
	localStorage.setItem("look", id);
}

const lookFailed = (e) => say(e instanceof TypeError ? "Can't reach the server. Is it still running?" : e.message, true);

// prop-panic.rbxl is Prop Panic to a person.
const titleOf = (file) => file.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim().replace(/(^| )\p{Ll}/gu, (c) => c.toUpperCase());

async function matchGame() {
	const { id, name } = opened;
	try {
		viewer.composer.render();
		await saveLook(titleOf(name), [shotOf(canvas, canvas.width, canvas.height)], id);
		if (opened) opened.look = true;
		say("New models will match this game. Turn to another view and add it for a closer match.");
	} catch (e) {
		lookFailed(e);
	}
	refresh();
}

const pictureOf = (l) => `/api/looks/${encodeURIComponent(l.id)}/picture?n=${l.pictures}`;
let addTo = ""; // the game new screenshots belong to; empty for a new one

async function addScreenshots(files, name) {
	if (!files.length || job) return;
	if (!name) return nameGame(files);
	try {
		const shots = [];
		for (const f of files.slice(0, 4)) {
			const image = await createImageBitmap(f).catch(() => {
				throw new Error(`${f.name} couldn't be read as a picture.`);
			});
			shots.push(shotOf(image, image.width, image.height));
		}
		await saveLook(name, shots);
		say(`New models will match ${name}.`);
	} catch (e) {
		lookFailed(e);
	}
	refresh();
}

// ---- the menu of games

function openGames(content = gameList()) {
	const was = !$("games").hidden;
	$("games").replaceChildren(...content);
	$("games").hidden = false;
	$("game").setAttribute("aria-expanded", "true");
	if (!was) $("games").animate([{ opacity: 0, transform: "translateY(4px) scale(0.98)" }, { opacity: 1, transform: "none" }], { duration: calm.matches ? 1 : 150, easing: "cubic-bezier(0.2, 0, 0, 1)" });
	($("games").querySelector("input, [aria-pressed=true]") || $("games").querySelector("button"))?.focus();
}

function closeGames(back = false) {
	if ($("games").hidden) return;
	$("games").hidden = true;
	$("game").setAttribute("aria-expanded", "false");
	if (back) $("game").focus();
}

function row({ picture, glyph, name, about, chosen }, run) {
	const b = el("button", { type: "button", className: "row", innerHTML: picture ? "" : icon(glyph), onclick: run });
	if (picture) b.append(el("img", { src: picture, alt: "" }));
	b.append(el("span", { className: "words" }, el("b", { textContent: name }), ...(about ? [el("small", { textContent: about })] : [])));
	if (chosen !== undefined) b.setAttribute("aria-pressed", String(chosen));
	if (chosen) b.insertAdjacentHTML("beforeend", icon("check", "tick"));
	return b;
}

function gameList() {
	const pick = (id) => () => {
		choose(id);
		refresh();
		closeGames(true);
	};
	const browse = (name) => () => {
		addTo = name;
		$("images").click();
	};
	const made = (l) => (l.set ? `${l.set} ${l.set === 1 ? "model" : "models"} made for it` : `${l.pictures} ${l.pictures === 1 ? "picture" : "pictures"}`);
	const games = state.looks.map((l) => {
		const forget = el("button", { type: "button", className: "forget", innerHTML: icon("trash") });
		forget.setAttribute("aria-label", `Forget ${l.name}`);
		// The first press asks, the second does it; looking away takes the question back.
		const ask = (sure) => {
			forget.classList.toggle("sure", sure);
			if (sure) forget.textContent = "Forget";
			else forget.innerHTML = icon("trash");
			forget.setAttribute("aria-label", sure ? `Yes, forget ${l.name} and the objects designed for it` : `Forget ${l.name}`);
		};
		forget.onclick = () => (forget.classList.contains("sure") ? forgetGame(l) : ask(true));
		forget.onblur = () => ask(false);
		return el("li", { id: `game-${l.id}` }, row({ picture: pictureOf(l), name: l.name, about: made(l), chosen: l.id === look }, pick(l.id)), forget);
	});
	const now = state.looks.find((l) => l.id === look);
	if (!games.length)
		return [
			el("p", { className: "hint", textContent: "New models can follow the colors, materials and shapes of your game. Open the game and press Match this game's look, or use pictures of it." }),
			row({ glyph: "folder", name: "Open the game" }, () => (closeGames(), $("file").click())),
			row({ glyph: "image", name: "Use screenshots" }, browse("")),
		];
	return [
		el("ul", {}, el("li", {}, row({ glyph: "game", name: "No game", about: "The app's own style", chosen: !look }, pick(""))), ...games),
		el("hr"),
		...(now ? [row({ glyph: "image", name: `Add screenshots to ${now.name}` }, browse(now.name))] : []),
		row({ glyph: "folder", name: "Open another game" }, () => (closeGames(), $("file").click())),
		row({ glyph: "plus", name: "New game from screenshots" }, browse("")),
	];
}

function nameGame(files) {
	const input = el("input", { type: "text", id: "called", maxLength: 60, autocomplete: "off" });
	const save = async () => {
		const name = input.value.trim();
		if (!name) return input.focus();
		closeGames(true);
		await addScreenshots(files, name);
	};
	// It sits inside the page's own form, so Enter is handled here.
	input.onkeydown = (e) => {
		if (e.key !== "Enter" || e.isComposing) return;
		e.preventDefault();
		save();
	};
	openGames([
		el(
			"div",
			{ id: "naming" },
			el("label", { htmlFor: "called", textContent: "What is the game called?" }),
			input,
			el("div", {}, el("button", { type: "button", className: "quiet", textContent: "Cancel", onclick: () => closeGames(true) }), el("button", { type: "button", className: "strong", textContent: "Save", onclick: save }))
		),
	]);
}

async function forgetGame(l) {
	try {
		const res = await fetch(`/api/looks/${encodeURIComponent(l.id)}`, { method: "DELETE" });
		if (!res.ok) throw new Error(await problem(res));
		state.looks = (await res.json()).looks;
		if (look === l.id) choose("");
		refresh();
		openGames();
	} catch (e) {
		closeGames(true);
		lookFailed(e);
	}
}

$("game").onclick = () => ($("games").hidden ? openGames() : closeGames());
$("images").onchange = async () => {
	const files = [...$("images").files];
	$("images").value = "";
	if (addTo) closeGames(true);
	await addScreenshots(files, addTo);
};
addEventListener("pointerdown", (e) => {
	if (!$("games").contains(e.target) && !$("game").contains(e.target)) closeGames();
});
$("form").addEventListener("keydown", (e) => {
	if ($("games").hidden) return;
	if (e.key === "Escape") closeGames(true);
	const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
	if (!step) return;
	const rows = [...$("games").querySelectorAll(".row")];
	if (!rows.length) return;
	e.preventDefault();
	const at = rows.findIndex((x) => x.parentElement.contains(document.activeElement) && (x === document.activeElement || x.parentElement.tagName === "LI"));
	rows[(at + step + rows.length) % rows.length].focus();
});
$("games").addEventListener("focusout", (e) => {
	if (e.relatedTarget && !$("form").contains(e.relatedTarget)) closeGames();
});

$("open").onclick = () => $("file").click();
$("file").onchange = () => {
	openFile($("file").files[0]);
	$("file").value = "";
};
addEventListener("dragover", (e) => {
	e.preventDefault();
	document.body.classList.add("dropping");
});
addEventListener("dragleave", (e) => !e.relatedTarget && document.body.classList.remove("dropping"));
addEventListener("drop", (e) => {
	e.preventDefault();
	document.body.classList.remove("dropping");
	const files = [...e.dataTransfer.files];
	const images = files.filter((f) => f.type.startsWith("image/"));
	if (images.length) addScreenshots(images, state.looks.find((l) => l.id === look)?.name);
	else openFile(files[0]);
});

async function download(what) {
	const m = model();
	$("download").disabled = true;
	try {
		if (what === "place") say("Saving a copy of the place");
		const res = await fetch(what === "place" ? `/api/place?id=${m.id}` : `/api/model.rbxm?id=${m.id}`);
		if (!res.ok) throw new Error(await problem(res));
		const a = document.createElement("a");
		a.href = URL.createObjectURL(await res.blob());
		a.download = res.headers.get("content-disposition")?.match(/filename="(.+)"/)?.[1] || "Model.rbxm";
		a.click();
		setTimeout(() => URL.revokeObjectURL(a.href), 10000);
		const note = area && !inFile(m) ? ` It lands where it stood here. ${noteOf({ ...m, said: "" })}` : "";
		say(what === "place" ? `Saved ${a.download}. Your own file is unchanged.` : `Saved ${a.download}. Drag it into Studio.${note}`);
		// A download joins the game's set, so the number beside its name changes.
		state.looks = (await (await fetch("/api/state")).json()).looks;
		refresh();
	} catch (e) {
		say(e instanceof TypeError ? "Can't reach the server. Is it still running?" : e.message, true);
	}
	$("download").disabled = false;
}
$("download").onclick = () => download(area && inFile(model()) ? "place" : "model");

addEventListener("keydown", (e) => {
	if (!area || job || !$("games").hidden) return;
	if (e.key === "Escape" && !versions.length) leaveArea();
	if (e.key === "Enter" && area.on && document.activeElement === canvas) marker.pickMiddle();
});
$("new").onclick = () => {
	if (area) leaveArea();
	versions = [];
	current = -1;
	opened = null;
	say("");
	refresh();
	clearView();
	if (state.ready) $("prompt").focus();
};
$("stop").onclick = () => job?.abort();
$("form").onsubmit = (e) => {
	e.preventDefault();
	const prompt = $("prompt").value.trim();
	if (prompt && !job) build({ prompt, label: prompt });
};
$("prompt").onkeydown = (e) => {
	if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
		e.preventDefault();
		$("form").requestSubmit();
	}
};
addEventListener("resize", () => {
	viewer?.setSize(innerWidth, innerHeight, Math.min(devicePixelRatio, 2));
	refresh();
	if (!shown) return;
	if (framed) frame();
	else {
		viewer.camera.setViewOffset(innerWidth, innerHeight, 0, 0, innerWidth, innerHeight);
		dirty = true;
	}
});

try {
	startView();
	state = await (await fetch("/api/state")).json();
	refresh();
} catch (e) {
	console.error(e);
	say(viewer ? "Can't reach the server. Is it still running?" : "This browser can't draw 3D. Turn on hardware acceleration, or try another browser.", true);
}
