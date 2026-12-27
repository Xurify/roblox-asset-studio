// The page: shows the model, sends descriptions, keeps the versions.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Viewer } from "./render.js";
import { TEMPLATE } from "./template.js";

const $ = (id) => document.getElementById(id);
const BACKDROP = [0.93, 0.915, 0.885];
const calm = matchMedia("(prefers-reduced-motion: reduce)");

// ---- the view -----------------------------------------------------------------------------------------------

const canvas = $("view");
const fade = $("fade");
let viewer, controls;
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
	const tick = () => {
		requestAnimationFrame(tick);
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
	const had = shown;
	if (had) {
		fade.width = canvas.width;
		fade.height = canvas.height;
		fade.getContext("2d").drawImage(canvas, 0, 0);
	}
	shown = scene;
	viewer.load(scene, bin);
	if (reframe || !had) frame();
	else viewer.aim(controls.target, shown.backdrop ? viewer.extent().getSize(new THREE.Vector3()).length() * 0.6 + 4 : 200);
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

const model = () => (opened ? null : versions[current]);
const count = (n) => `${n.toLocaleString("en")} ${n === 1 ? "part" : "parts"}`;

function say(text, bad = false) {
	$("status").textContent = text;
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
	$("title").textContent = opened?.name || m?.doc.name || "Asset Studio";
	document.title = opened || m ? `${$("title").textContent} – Asset Studio` : "Asset Studio";
	$("facts").textContent = opened ? opened.facts : m ? count(m.parts) : "";
	$("download").hidden = !m || busy;
	$("new").hidden = busy || (!m && !opened);
	$("open").disabled = busy;
	$("ask").textContent = m ? "Change it" : "Describe a model";
	$("prompt").placeholder = m ? "older, add moss, make the roof green" : "a cozy wooden bus stop with a lamp";
	$("prompt").disabled = $("go").disabled = !state.ready || busy;
	$("go").textContent = m ? "Change" : "Build";
	$("go").hidden = busy;
	$("stop").hidden = !busy;
	$("note").hidden = state.ready || busy;
	$("note").textContent = m || opened ? "To use your own words, set ANTHROPIC_API_KEY and restart." : "No ANTHROPIC_API_KEY is set, so only these examples can be built.";

	if (!state.looks.some((l) => l.id === look)) look = "";
	const pick = $("look");
	pick.replaceChildren(new Option("No game", ""), ...state.looks.map((l) => new Option(l.set ? `${l.name} (${l.set} made)` : l.name, l.id)));
	pick.value = look;
	pick.disabled = $("shots").disabled = $("forget").disabled = busy;
	$("forget").hidden = !look;

	const chips = [];
	if (!busy && opened && !opened.isModel && opened.facts !== count(0)) chips.push(chip(opened.look ? "Add this view too" : "Match this game's look", { match: "" }, matchGame));
	if (!busy && opened?.scripts) chips.push(chip("Run its scripts", { run: "" }, () => openFile(opened.file, 12)));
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

	$("versions").hidden = opened || versions.length < 2;
	$("history").replaceChildren(
		...versions.map((v, i) => {
			const li = document.createElement("li");
			const b = document.createElement("button");
			b.type = "button";
			b.textContent = v.label;
			b.disabled = busy;
			if (i === current) b.setAttribute("aria-current", "true");
			b.onclick = () => {
				if (i === current) return;
				current = i;
				say("");
				show(v.scene, null);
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
		show(next, null, { reframe: !base || framed });
	};
	try {
		const body = { prompt, example: example?.slug, step, look: look || undefined, ...(base && { doc: base.doc }) };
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
					waiting = e.scene;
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
	job = null;
	if (result) {
		if (!base) versions = [];
		// Changing an older version starts again from there.
		versions = versions.slice(0, base ? current + 1 : 0);
		versions.push({ id: result.id, doc: result.doc, scene: result.scene, parts: result.parts, label, example, step: example ? (base ? step + 1 : 0) : 0 });
		current = versions.length - 1;
		opened = null;
		$("prompt").value = "";
		say(result.said || "");
		refresh();
		show(result.scene, null);
	} else {
		opened = wasOpened;
		say(failed || "Stopped", Boolean(failed));
		refresh();
		if (before.shown && before.shown !== shown) show(before.shown, before.bin);
		else if (!before.shown && shown) clearView();
	}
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

// ---- files --------------------------------------------------------------------------------------------------

async function openFile(file, run = 0) {
	if (!file || job) return;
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
		if (r.parts) say(opened.scripts ? "This place has scripts that may build more of it." : "");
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

async function matchGame() {
	const { id, name } = opened;
	try {
		viewer.composer.render();
		await saveLook(name.replace(/\.[^.]+$/, ""), [shotOf(canvas, canvas.width, canvas.height)], id);
		if (opened) opened.look = true;
		say("New models will match this game. Turn to another view and add it for a closer match.");
	} catch (e) {
		lookFailed(e);
	}
	refresh();
}

async function addScreenshots(files) {
	if (!files.length || job) return;
	const known = state.looks.find((l) => l.id === look)?.name;
	const name = known || prompt("What is the game called?")?.trim();
	if (!name) return;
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

$("look").onchange = () => {
	choose($("look").value);
	refresh();
};
$("shots").onclick = () => $("images").click();
$("images").onchange = async () => {
	const files = [...$("images").files];
	$("images").value = "";
	await addScreenshots(files);
};
$("forget").onclick = async () => {
	const l = state.looks.find((x) => x.id === look);
	if (!l || !confirm(`Forget the look of ${l.name}, and the objects designed for it?`)) return;
	try {
		const res = await fetch(`/api/looks/${encodeURIComponent(l.id)}`, { method: "DELETE" });
		if (!res.ok) throw new Error(await problem(res));
		state.looks = (await res.json()).looks;
		choose("");
		say("");
	} catch (e) {
		lookFailed(e);
	}
	refresh();
};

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
	if (images.length) addScreenshots(images);
	else openFile(files[0]);
});

$("download").onclick = async () => {
	const m = model();
	$("download").disabled = true;
	try {
		const res = await fetch(`/api/model.rbxm?id=${m.id}`);
		if (!res.ok) throw new Error(await problem(res));
		const a = document.createElement("a");
		a.href = URL.createObjectURL(await res.blob());
		a.download = res.headers.get("content-disposition")?.match(/filename="(.+)"/)?.[1] || "Model.rbxm";
		a.click();
		setTimeout(() => URL.revokeObjectURL(a.href), 10000);
		say(`Saved ${a.download}. Drag it into Studio.`);
		// A download joins the game's set, so the number beside its name changes.
		state.looks = (await (await fetch("/api/state")).json()).looks;
		refresh();
	} catch (e) {
		say(e instanceof TypeError ? "Can't reach the server. Is it still running?" : e.message, true);
	}
	$("download").disabled = false;
};

$("new").onclick = () => {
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
