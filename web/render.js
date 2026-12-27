// Draws a placeview scene (from lune/export) with three.js, tuned toward how Roblox Studio shows it.
// Used two ways: headless (bin/placeview.mjs calls window.placeview.shot) and as an interactive page.
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { MATERIALS, TERRAIN_COLORS, textures } from "./materials.js";

const FACE_NORMAL = {
	Front: [0, 0, -1],
	Back: [0, 0, 1],
	Top: [0, 1, 0],
	Bottom: [0, -1, 0],
	Right: [1, 0, 0],
	Left: [-1, 0, 0],
};

function matrixOf(cf) {
	const m = new THREE.Matrix4();
	// Roblox CFrame components: x y z, then the rotation matrix row by row.
	m.set(cf[3], cf[4], cf[5], cf[0], cf[6], cf[7], cf[8], cf[1], cf[9], cf[10], cf[11], cf[2], 0, 0, 0, 1);
	return m;
}

function srgb(c, mul = 1) {
	return new THREE.Color().setRGB(c[0] * mul, c[1] * mul, c[2] * mul, THREE.SRGBColorSpace);
}

// ---------------------------------------------------------------------------------------------
// Geometry for each Roblox shape, with UVs in studs so material detail keeps its real size.

function boxGeometry(sx, sy, sz, tile) {
	const g = new THREE.BoxGeometry(sx, sy, sz);
	const uv = g.attributes.uv;
	// Faces in order +x, -x, +y, -y, +z, -z; four corners each.
	const dims = [
		[sz, sy],
		[sz, sy],
		[sx, sz],
		[sx, sz],
		[sx, sy],
		[sx, sy],
	];
	for (let f = 0; f < 6; f++)
		for (let k = 0; k < 4; k++) {
			const i = f * 4 + k;
			uv.setXY(i, (uv.getX(i) * dims[f][0]) / tile, (uv.getY(i) * dims[f][1]) / tile);
		}
	return g;
}

function wedgeGeometry(sx, sy, sz, tile) {
	// Bottom face and back (+Z) face are full; the slope falls from the top back edge to the bottom front edge.
	const x = sx / 2,
		y = sy / 2,
		z = sz / 2;
	const v = [
		[-x, -y, -z],
		[x, -y, -z],
		[x, -y, z],
		[-x, -y, z],
		[-x, y, z],
		[x, y, z],
	];
	const tris = [
		[0, 1, 2],
		[0, 2, 3], // bottom
		[3, 2, 5],
		[3, 5, 4], // back
		[0, 4, 5],
		[0, 5, 1], // slope
		[0, 3, 4], // left
		[1, 5, 2], // right
	];
	return triangles(v, tris, tile);
}

function cornerWedgeGeometry(sx, sy, sz, tile) {
	const x = sx / 2,
		y = sy / 2,
		z = sz / 2;
	const v = [
		[-x, -y, -z],
		[x, -y, -z],
		[x, -y, z],
		[-x, -y, z],
		[x, y, -z],
	];
	const tris = [
		[0, 2, 1],
		[0, 3, 2],
		[1, 2, 4],
		[0, 1, 4],
		[2, 3, 4],
		[3, 0, 4],
	];
	return triangles(v, tris, tile);
}

function triangles(v, tris, tile) {
	const pos = [];
	// Every shape here is convex around its middle, so a triangle facing the middle is wound backwards.
	const mid = [0, 1, 2].map((k) => v.reduce((s, p) => s + p[k], 0) / v.length);
	for (const t of tris) {
		const [a, b, c] = t.map((i) => new THREE.Vector3(...v[i]));
		const out = b.clone().sub(a).cross(c.clone().sub(a)).dot(a.clone().sub(new THREE.Vector3(...mid)));
		for (const i of out < 0 ? [t[0], t[2], t[1]] : t) pos.push(...v[i]);
	}
	const g = new THREE.BufferGeometry();
	g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
	// Flat shading: each triangle has its own corners, so computed normals are already per face.
	g.computeVertexNormals();
	projectUV(g, tile);
	return g;
}

// Studio lays its built-in materials on wedges and meshes from the nearest side, in studs, so a plank
// keeps its real width whatever the shape. Each triangle takes the side it faces most.
function projectUV(g, tile) {
	const p = g.attributes.position;
	const uv = new Float32Array(p.count * 2);
	const [a, b, c, n] = [0, 0, 0, 0].map(() => new THREE.Vector3());
	for (let i = 0; i + 2 < p.count; i += 3) {
		const corners = [a.fromBufferAttribute(p, i), b.fromBufferAttribute(p, i + 1), c.fromBufferAttribute(p, i + 2)];
		n.subVectors(b, a).cross(c.clone().sub(a));
		const x = Math.abs(n.x),
			y = Math.abs(n.y),
			z = Math.abs(n.z);
		for (let k = 0; k < 3; k++) {
			const v = corners[k];
			const at = (i + k) * 2;
			if (y >= x && y >= z) (uv[at] = v.x), (uv[at + 1] = v.z);
			else if (x >= z) (uv[at] = v.z), (uv[at + 1] = v.y);
			else (uv[at] = v.x), (uv[at + 1] = v.y);
			uv[at] /= tile;
			uv[at + 1] /= tile;
		}
	}
	g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

function sphereGeometry(d, tile) {
	const g = new THREE.SphereGeometry(d / 2, 32, 20);
	scaleUV(g, (Math.PI * d) / tile, (Math.PI * d) / 2 / tile);
	return g;
}

function cylinderGeometry(len, d, tile, alongX) {
	const g = new THREE.CylinderGeometry(d / 2, d / 2, len, 32, 1);
	scaleUV(g, (Math.PI * d) / tile, len / tile);
	// Grain runs along u, and along a log rather than round it. The flat ends keep their own mapping.
	const uv = g.attributes.uv;
	for (let i = 0; i < 66; i++) uv.setXY(i, uv.getY(i), uv.getX(i));
	if (alongX) g.rotateZ(-Math.PI / 2);
	return g;
}

function scaleUV(g, su, sv) {
	const uv = g.attributes.uv;
	for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
}

// Mesh arrays live in the scene's .bin file (see lune/export.luau); this reads them back.
function unpackMesh(mesh, bin) {
	if (mesh.p || !bin) return mesh;
	const n = mesh.count;
	let at = mesh.offset;
	mesh.p = new Float32Array(bin.slice(at, at + n * 12));
	at += n * 12;
	if (mesh.hasN) {
		const raw = new Int8Array(bin, at, n * 4);
		mesh.n = new Float32Array(n * 3);
		for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) mesh.n[i * 3 + k] = raw[i * 4 + k] / 127;
		at += n * 4;
	}
	if (mesh.hasC) {
		const raw = new Uint8Array(bin, at, n * 4);
		mesh.c = new Float32Array(n * 3);
		for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) mesh.c[i * 3 + k] = raw[i * 4 + k] / 255;
		at += n * 4;
	}
	if (mesh.hasUV) mesh.uv = new Float32Array(bin.slice(at, at + n * 8));
	return mesh;
}

function meshGeometry(mesh, size, tile) {
	const g = new THREE.BufferGeometry();
	const ms = mesh.size;
	const k = [size[0] / (ms[0] || 1), size[1] / (ms[1] || 1), size[2] / (ms[2] || 1)];
	const p = new Float32Array(mesh.p.length);
	for (let i = 0; i < mesh.p.length; i += 3) {
		p[i] = mesh.p[i] * k[0];
		p[i + 1] = mesh.p[i + 1] * k[1];
		p[i + 2] = mesh.p[i + 2] * k[2];
	}
	g.setAttribute("position", new THREE.BufferAttribute(p, 3));
	if (tile) projectUV(g, tile);
	else if (mesh.uv) g.setAttribute("uv", new THREE.BufferAttribute(mesh.uv, 2));
	if (mesh.c) {
		const c = new Float32Array(mesh.c.length);
		const tmp = new THREE.Color();
		for (let i = 0; i < mesh.c.length; i += 3) {
			tmp.setRGB(mesh.c[i], mesh.c[i + 1], mesh.c[i + 2], THREE.SRGBColorSpace);
			c[i] = tmp.r;
			c[i + 1] = tmp.g;
			c[i + 2] = tmp.b;
		}
		g.setAttribute("color", new THREE.BufferAttribute(c, 3));
	}
	let good = false;
	if (mesh.n) {
		const n = new Float32Array(mesh.n);
		for (let i = 0; i < n.length; i += 3) if (n[i] || n[i + 1] || n[i + 2]) good = true;
		if (good) {
			// Non-uniform scale bends normals: scale by the inverse and renormalise.
			for (let i = 0; i < n.length; i += 3) {
				const x = n[i] / k[0],
					y = n[i + 1] / k[1],
					z = n[i + 2] / k[2];
				const l = Math.hypot(x, y, z) || 1;
				n[i] = x / l;
				n[i + 1] = y / l;
				n[i + 2] = z / l;
			}
			g.setAttribute("normal", new THREE.BufferAttribute(n, 3));
		}
	}
	if (!good) g.computeVertexNormals();
	return g;
}

// ---------------------------------------------------------------------------------------------
// Materials

const materialCache = new Map();

function materialFor(part, opts = {}) {
	const name = MATERIALS[part.m] ? part.m : "Plastic";
	const def = MATERIALS[name];
	const t = part.t || 0;
	const key = [name, part.c.join(","), t, part.r || 0, opts.vertexColors ? 1 : 0, opts.map ? opts.map.id : ""].join("|");
	if (materialCache.has(key)) return materialCache.get(key);
	let mat;
	if (def.neon) {
		// Neon is unlit and glows strongly; preserve hue saturation past the shoulder curve and push above bloom threshold.
		const base = srgb(part.c, 1);
		const peak = Math.max(base.r, base.g, base.b, 0.001);
		const scale = 2.6;
		const r = Math.pow(base.r / peak, 2.2) * scale;
		const g = Math.pow(base.g / peak, 2.2) * scale;
		const b = Math.pow(base.b / peak, 2.2) * scale;
		mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), toneMapped: false });
	} else {
		const tex = textures(name);
		mat = new THREE.MeshStandardMaterial({
			color: srgb(part.c),
			roughness: def.r,
			metalness: def.m,
			map: tex.map,
			bumpMap: tex.bump,
			bumpScale: tex.bump ? (def.bump ?? 0.8) : 0,
			vertexColors: !!opts.vertexColors,
		});
		if (opts.map) {
			// A painted texture replaces the part colour, as it does on a MeshPart in Roblox.
			mat.map = opts.map;
			mat.bumpMap = null;
			mat.color.set(1, 1, 1);
		}
		if (part.r) {
			mat.metalness = Math.max(mat.metalness, part.r * 0.55);
			mat.roughness = Math.min(mat.roughness, Math.max(0.05, 0.25 * (1 - part.r)));
			mat.envMapIntensity = 1 + part.r * 3.5;
		}
		if (def.m >= 0.5) {
			mat.envMapIntensity = 1.35;
		}
		if (def.glass) {
			mat.roughness = 0.04;
			mat.metalness = 0.04;
			mat.envMapIntensity = 1.6;
		}
		if (def.force) {
			mat.emissive = srgb(part.c);
			mat.emissiveIntensity = 0.8;
			mat.blending = THREE.AdditiveBlending;
		}
	}
	// In Roblox, Glass is opaque at Transparency 0; only explicit transparency lets light through.
	const opacity = 1 - t;
	if (opacity < 0.999 || def.force) {
		mat.transparent = true;
		mat.opacity = def.force ? 0.4 : opacity;
		mat.depthWrite = false;
	}
	mat.userData.key = key;
	materialCache.set(key, mat);
	return mat;
}

// ---------------------------------------------------------------------------------------------
// Scene

// Fitted to Studio swatches (SmoothPlastic White/Green/Pink, floor, shadows) and game captures: see docs/LOOK-MATCH.md.
const SUN_PER_BRIGHTNESS = Math.PI * 0.46;
const AMBIENT = Math.PI * 0.36;
const SKY_LIGHT = 0.85;

function sunDirection(clock, latitude) {
	// Measured in Studio (the-bus-game's Look.luau): z = sin(latitude - 23.5), and round that axis it goes once a day.
	const h = ((clock - 12) / 24) * Math.PI * 2;
	const tilt = ((latitude - 23.5) * Math.PI) / 180;
	return new THREE.Vector3(-Math.sin(h) * Math.cos(tilt), Math.cos(h) * Math.cos(tilt), Math.sin(tilt));
}

// The last step: exposure, tone curve, then the place's ColorCorrection in display values, as Roblox does it.
// Studio shows mid tones almost as authored and only rolls off near white, so a filmic curve would be wrong.
const finishShader = {
	uniforms: {
		tDiffuse: { value: null },
		exposure: { value: 1 },
		brightness: { value: 0 },
		contrast: { value: 0 },
		saturation: { value: 0 },
		tint: { value: new THREE.Color(1, 1, 1) },
	},
	vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
	fragmentShader: `uniform sampler2D tDiffuse; uniform float exposure, brightness, contrast, saturation; uniform vec3 tint; varying vec2 vUv;
	vec3 shoulder(vec3 x){ vec3 over = max(x - 0.38, 0.0); return min(x, vec3(0.38)) + 0.62 * (1.0 - exp(-over / 0.62)); }
	vec3 display(vec3 x){ return mix(x * 12.92, 1.055 * pow(x, vec3(0.41666)) - 0.055, step(0.0031308, x)); }
	void main(){ vec4 c = texture2D(tDiffuse, vUv); vec3 col = display(shoulder(max(c.rgb * exposure, 0.0))) + brightness;
	col = (col - 0.5) * (1.0 + contrast) + 0.5; float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
	col = mix(vec3(l), col, 1.0 + saturation); col *= tint; gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a); }`,
};

// Painted images from the play run, as textures. Rows run top to bottom like Roblox's, and so do UVs.
function makeTextures(images, bin) {
	return images.map((img) => {
		const data = bin ? new Uint8Array(bin, img.offset, img.w * img.h * 4) : new Uint8Array(4);
		const tex = new THREE.DataTexture(data, bin ? img.w : 1, bin ? img.h : 1, THREE.RGBAFormat);
		tex.colorSpace = THREE.SRGBColorSpace;
		tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
		tex.magFilter = THREE.LinearFilter;
		tex.minFilter = THREE.LinearMipmapLinearFilter;
		tex.generateMipmaps = true;
		tex.anisotropy = 8;
		tex.needsUpdate = true;
		return tex;
	});
}

// A skybox from six painted faces. right, up, forward as seen from inside the box, in Roblox axes.
const SKY_FACES = {
	ft: [[1, 0, 0], [0, 1, 0], [0, 0, -1]],
	bk: [[-1, 0, 0], [0, 1, 0], [0, 0, 1]],
	lf: [[0, 0, 1], [0, 1, 0], [1, 0, 0]],
	rt: [[0, 0, -1], [0, 1, 0], [-1, 0, 0]],
	up: [[0, 0, -1], [1, 0, 0], [0, 1, 0]],
	dn: [[0, 0, -1], [-1, 0, 0], [0, -1, 0]],
};

function makeSkybox(faces, textures, distance) {
	const group = new THREE.Group();
	for (const [key, [r, u, f]] of Object.entries(SKY_FACES)) {
		const tex = textures[faces[key]];
		if (!tex) continue;
		const mat = new THREE.MeshBasicMaterial({ map: tex, depthWrite: false, fog: false, toneMapped: false });
		// overlap a little so no seams show between faces
		const plane = new THREE.Mesh(new THREE.PlaneGeometry(distance * 2.004, distance * 2.004), mat);
		const right = new THREE.Vector3(...r);
		const up = new THREE.Vector3(...u);
		const fwd = new THREE.Vector3(...f);
		plane.matrixAutoUpdate = false;
		plane.matrix.makeBasis(right, up, fwd.clone().negate()).setPosition(fwd.multiplyScalar(distance));
		plane.frustumCulled = false;
		plane.renderOrder = -10;
		group.add(plane);
	}
	return group;
}

// Decal and Texture faces: local normal, plane rotation, which part sizes span the face.
const DECAL_FACES = {
	Front: { n: [0, 0, -1], rot: [0, Math.PI, 0], w: 0, h: 1, d: 2 },
	Back: { n: [0, 0, 1], rot: [0, 0, 0], w: 0, h: 1, d: 2 },
	Right: { n: [1, 0, 0], rot: [0, Math.PI / 2, 0], w: 2, h: 1, d: 0 },
	Left: { n: [-1, 0, 0], rot: [0, -Math.PI / 2, 0], w: 2, h: 1, d: 0 },
	Top: { n: [0, 1, 0], rot: [-Math.PI / 2, 0, 0], w: 0, h: 2, d: 1 },
	Bottom: { n: [0, -1, 0], rot: [Math.PI / 2, 0, 0], w: 0, h: 2, d: 1 },
};

function decalMeshes(part, textures) {
	const out = [];
	for (const d of part.decals || []) {
		const face = DECAL_FACES[d.face] || DECAL_FACES.Front;
		let tex = textures[d.tex];
		if (!tex) continue;
		const w = part.s[face.w];
		const h = part.s[face.h];
		if (d.su) {
			tex = tex.clone();
			tex.repeat.set(w / d.su, h / d.sv);
			tex.offset.set((d.ou || 0) / d.su, (d.ov || 0) / d.sv);
			tex.needsUpdate = true;
		}
		const mat = new THREE.MeshStandardMaterial({
			map: tex,
			color: srgb(d.c || [1, 1, 1]),
			roughness: 0.85,
			transparent: true,
			opacity: 1 - (d.t || 0),
			depthWrite: false,
			polygonOffset: true,
			polygonOffsetFactor: -2,
			polygonOffsetUnits: -2,
		});
		const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
		plane.rotation.set(...face.rot);
		const off = part.s[face.d] / 2 + 0.01;
		plane.position.set(face.n[0] * off, face.n[1] * off, face.n[2] * off);
		plane.receiveShadow = true;
		out.push(plane);
	}
	return out;
}

// Roblox's default sky reads as a crisp cyan-blue dome; Atmosphere pulls the horizon toward its colour.
function makeSky(sunDir, atm, night) {
	let zenith = new THREE.Color(0.05, 0.28, 0.86);
	let horizon = new THREE.Color(0.34, 0.66, 0.94);
	if (atm) {
		const c = srgb(atm.color);
		horizon.lerp(c, 0.16 + atm.haze * 0.15);
		zenith.lerp(srgb(atm.decay), 0.12 * atm.density);
	}
	const low = 1 - Math.min(1, Math.max(0, sunDir.y) / 0.3);
	horizon.lerp(new THREE.Color(1, 0.66, 0.42), low * 0.6);
	if (night) {
		zenith = new THREE.Color(0.01, 0.015, 0.04);
		horizon = new THREE.Color(0.05, 0.07, 0.12);
	}
	const mat = new THREE.ShaderMaterial({
		side: THREE.BackSide,
		depthWrite: false,
		fog: false,
		uniforms: {
			zenith: { value: zenith },
			horizon: { value: horizon },
			ground: { value: new THREE.Color(0.24, 0.3, 0.38) },
			sunDir: { value: sunDir.clone() },
			sunGlow: { value: night ? 0 : 1 },
		},
		vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
		fragmentShader: `uniform vec3 zenith, horizon, ground, sunDir; uniform float sunGlow; varying vec3 vDir;
		void main(){ float y = vDir.y; vec3 col = y > 0.0 ? mix(horizon, zenith, pow(clamp(y, 0.0, 1.0), 0.55)) : mix(horizon, ground, clamp(-y * 4.0, 0.0, 1.0));
		float s = max(dot(normalize(vDir), normalize(sunDir)), 0.0);
		col += sunGlow * (vec3(1.0, 0.95, 0.85) * pow(s, 900.0) * 6.0 + vec3(1.0, 0.9, 0.75) * pow(s, 12.0) * 0.25);
		gl_FragColor = vec4(col, 1.0);
		#include <tonemapping_fragment>
		#include <colorspace_fragment>
		}`,
	});
	const mesh = new THREE.Mesh(new THREE.SphereGeometry(10000, 48, 24), mat);
	mesh.frustumCulled = false;
	return mesh;
}

const MARK = new THREE.Color(0x2fd08a);
const markCache = new Map();
function marked(mat) {
	if (!markCache.has(mat)) {
		const m = mat.clone();
		m.color.lerp(MARK, 0.45);
		if (m.emissive) {
			m.emissive.copy(MARK);
			m.emissiveIntensity = 0.28;
		}
		markCache.set(mat, m);
	}
	return markCache.get(mat);
}

export class Viewer {
	constructor(canvas, width, height) {
		this.width = width;
		this.height = height;
		this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
		this.renderer.setPixelRatio(1);
		this.renderer.setSize(width, height, false);
		this.renderer.toneMapping = THREE.NoToneMapping;
		this.renderer.outputColorSpace = THREE.SRGBColorSpace;
		this.renderer.shadowMap.enabled = true;
		this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
		this.camera = new THREE.PerspectiveCamera(70, width / height, 0.3, 30000);
		this.scene = new THREE.Scene();
		this.stats = {};
	}

	setSize(width, height, ratio = 1) {
		this.width = width;
		this.height = height;
		this.renderer.setPixelRatio(ratio);
		this.renderer.setSize(width, height, false);
		if (this.composer) {
			this.composer.setPixelRatio(ratio);
			this.composer.setSize(width, height);
		}
		this.camera.aspect = width / height;
		this.camera.updateProjectionMatrix();
	}

	// Frees what the last scene held on the graphics card; the page swaps models many times.
	clear() {
		this.scene.traverse((o) => {
			o.geometry?.dispose();
			if (o.isLight) o.dispose?.();
			for (const m of [o.material].flat()) if (m && (o.isLight || !materialCache.has(m.userData.key))) m.dispose();
		});
		this.scene.environment?.dispose();
		this.composer?.passes.forEach((p) => p.dispose?.());
		this.composer?.dispose();
		this.composer = this.skybox = this.fogDensity = this.layer = undefined;
		this.scene = new THREE.Scene();
	}

	load(data, bin) {
		this.clear();
		// Lune writes an empty Lua table as {}, so every list may arrive as an object.
		const list = (x) => (Array.isArray(x) ? x : Object.values(x || {}));
		for (const k of ["parts", "meshes", "lights", "terrain", "texts", "spawns", "avatars", "images"])
			data[k] = list(data[k]);
		this.textures = makeTextures(data.images, bin);
		this.data = data;
		const scene = this.scene;
		const L = data.lighting || {};
		const parts = new THREE.Group();
		scene.add(parts);
		const drawn = this.addParts(data.parts, parts, bin);
		this.parts = parts;

		// Terrain fills
		const tcol = data.terrainColors || {};
		for (const t of data.terrain || []) {
			const m = t.m;
			const color = tcol[m] || TERRAIN_COLORS[m] || [0.42, 0.5, 0.25];
			const def = MATERIALS[m] || MATERIALS.Grass;
			const water = data.water || { color: [0.047, 0.329, 0.361], transparency: 0.3 };
			const part = { m, c: color, t: 0 };
			const [sx, sy, sz] = t.s;
			let geo;
			if (t.k === "ball") geo = sphereGeometry(sx, def.tile || 8);
			else if (t.k === "ycylinder") geo = cylinderGeometry(sy, sx, def.tile || 8, false);
			else if (t.k === "wedge") geo = wedgeGeometry(sx, sy, sz, def.tile || 8);
			else geo = boxGeometry(sx, sy, sz, def.tile || 8);
			// Deep terrain water keeps its cyan tint instead of bleeding the skybox through from underneath.
			const mat = def.water
				? new THREE.MeshStandardMaterial({
						color: srgb(water.color),
						roughness: 0.16,
						metalness: 0,
						envMapIntensity: 0.15 + (water.reflectance ?? 0.5) * 0.25,
						transparent: water.transparency > 0.85,
						opacity: water.transparency > 0.85 ? 1 - water.transparency * 0.5 : 1,
					})
				: materialFor(part);
			const mesh = new THREE.Mesh(geo, mat);
			mesh.matrixAutoUpdate = false;
			mesh.matrix.copy(matrixOf(t.cf));
			mesh.receiveShadow = true;
			mesh.castShadow = !def.water;
			parts.add(mesh);
		}

		this.addTexts(data.texts || [], data.parts, parts);

		// Sky and sun
		const clock = L.clock ?? 14;
		const sunDir = sunDirection(clock, L.latitude ?? 41.733);
		this.sunDir = sunDir;
		const atm = data.atmosphere;
		const night = sunDir.y < -0.05;
		const faces = data.sky && data.sky.faces;
		const pmrem = new THREE.PMREMGenerator(this.renderer);
		const skyScene = new THREE.Scene();
		if (faces) {
			// a painted skybox: drawn around the camera, and it lights the scene too
			this.skybox = makeSkybox(faces, this.textures, 9000);
			scene.add(this.skybox);
			skyScene.add(makeSkybox(faces, this.textures, 50));
		} else {
			skyScene.add(makeSky(sunDir, atm, night));
			if (data.backdrop) scene.background = srgb(data.backdrop);
			else scene.add(makeSky(sunDir, atm, night));
		}
		scene.environment = pmrem.fromScene(skyScene, 0.04).texture;
		scene.environmentIntensity = night ? 0.1 : 0.08 + (L.diffuse || 0) * SKY_LIGHT;

		const brightness = L.brightness ?? 2;
		const sunColor = new THREE.Color(1, 0.96, 0.91);
		if (sunDir.y < 0.25) sunColor.lerp(new THREE.Color(1, 0.62, 0.36), 1 - Math.max(0, sunDir.y) / 0.25);
		if (L.shiftTop) sunColor.add(srgb(L.shiftTop));
		const sun = new THREE.DirectionalLight(sunColor, night ? 0.6 : brightness * SUN_PER_BRIGHTNESS);
		const lightDir = night ? sunDir.clone().negate() : sunDir;
		if (night) sun.color.set(0x8ea6d8);
		sun.castShadow = L.shadows !== false;
		sun.shadow.mapSize.setScalar(this.shadowSize || 4096);
		sun.shadow.bias = -0.0004;
		sun.shadow.normalBias = 0.04;
		sun.shadow.radius = 2 + (L.softness ?? 0.2) * 6;
		scene.add(sun);
		scene.add(sun.target);
		this.sun = sun;
		this.lightDir = lightDir;

		const outdoor = srgb(L.outdoor || [0.5, 0.5, 0.5]);
		const ambient = srgb(L.ambient || [0.27, 0.27, 0.27]);
		// When using Roblox's default sky (no custom skybox), EnvironmentDiffuseScale adds cool blue sky fill.
		const skyDiffuse = !faces && !night ? new THREE.Color(0.08, 0.28, 0.56).multiplyScalar(L.diffuse ?? 1) : new THREE.Color(0, 0, 0);
		const hemi = new THREE.HemisphereLight(outdoor.clone().add(skyDiffuse), ambient, night ? 1 : AMBIENT);
		scene.add(hemi);

		// Fog: Atmosphere wins over the old FogEnd.
		if (atm) {
			const col = srgb(atm.color);
			col.lerp(srgb(atm.decay), 0.25);
			scene.fog = new THREE.FogExp2(col, atm.density * 0.0016 * (1 + atm.haze * 0.25));
		} else if (L.fogEnd && L.fogEnd < 100000) {
			scene.fog = new THREE.Fog(srgb(L.fogColor || [0.75, 0.75, 0.75]), L.fogStart || 0, L.fogEnd);
		}

		if (data.backdrop) {
			// A model stands on nothing but its own shadow.
			scene.fog = null;
			let foot = Infinity;
			for (const p of data.parts) foot = Math.min(foot, p.cf[1] - [6, 7, 8].reduce((q, i, k) => q + (Math.abs(p.cf[i]) * p.s[k]) / 2, 0));
			const catcher = new THREE.Mesh(new THREE.CircleGeometry(3000, 48), new THREE.ShadowMaterial({ opacity: 0.16, color: 0x2a2018 }));
			catcher.rotation.x = -Math.PI / 2;
			catcher.position.y = Number.isFinite(foot) ? foot - 0.01 : 0;
			catcher.receiveShadow = true;
			scene.add(catcher);
		}

		// Lights inside parts
		this.lights = [];
		for (const l of data.lights || []) this.lights.push(this.addLight(l, scene));

		// Post: bloom for neon and BloomEffect, then colour correction.
		const ratio = this.renderer.getPixelRatio();
		const target = new THREE.WebGLRenderTarget(this.width * ratio, this.height * ratio, { type: THREE.HalfFloatType, samples: 4 });
		const composer = new EffectComposer(this.renderer, target);
		composer.setPixelRatio(ratio);
		composer.setSize(this.width, this.height);
		composer.addPass(new RenderPass(scene, this.camera));
		const fx = data.effects || {};
		const bloom = new UnrealBloomPass(
			new THREE.Vector2(this.width, this.height),
			fx.bloom ? 0.15 + fx.bloom.intensity * 0.35 : 0.4,
			fx.bloom ? Math.min(0.8, fx.bloom.size / 50) : 0.5,
			fx.bloom ? Math.max(1.5, fx.bloom.threshold) : 1.6
		);
		composer.addPass(bloom);
		const finish = new ShaderPass(finishShader);
		finish.uniforms.exposure.value = Math.pow(2, L.exposure || 0);
		if (fx.color) {
			finish.uniforms.brightness.value = fx.color.brightness;
			finish.uniforms.contrast.value = fx.color.contrast;
			finish.uniforms.saturation.value = fx.color.saturation;
			// The tint multiplies the finished picture, so it stays in display values.
			finish.uniforms.tint.value = new THREE.Color().setRGB(...fx.color.tint, THREE.LinearSRGBColorSpace);
		}
		composer.addPass(finish);
		this.composer = composer;
		this.stats = { drawn, lights: this.lights.length };
		this.bounds = this.computeBounds();
		return this.stats;
	}

	// Where the interesting stuff is: ignores baseplates and far-out parts.
	// One mesh for each part, in `group`. Returns how many were drawn.
	addParts(list, group, bin) {
		const geoCache = new Map();
		let drawn = 0;
		const { data } = this;
		for (const [index, part] of list.entries()) {
			const def = MATERIALS[part.m] || MATERIALS.Plastic;
			if (def.hidden) continue;
			const tile = def.tile || 8;
			const [sx, sy, sz] = part.s;
			let geo;
			let vertexColors = false;
			let map = null;
			if (part.k === "mesh" && data.meshes[part.mesh]) {
				const mesh = unpackMesh(data.meshes[part.mesh], bin);
				if (part.tex != null && mesh.uv) map = this.textures[part.tex];
				const grain = map ? 0 : tile;
				const key = `m${part.mesh}|${sx}|${sy}|${sz}|${grain}`;
				geo = geoCache.get(key);
				if (!geo) geoCache.set(key, (geo = meshGeometry(mesh, part.s, grain)));
				vertexColors = !!mesh.c;
			} else {
				const key = `${part.k}|${sx}|${sy}|${sz}|${tile}`;
				geo = geoCache.get(key);
				if (!geo) {
					if (part.k === "ball") geo = sphereGeometry(Math.min(sx, sy, sz), tile);
					else if (part.k === "cylinder") geo = cylinderGeometry(sx, Math.min(sy, sz), tile, true);
					else if (part.k === "wedge") geo = wedgeGeometry(sx, sy, sz, tile);
					else if (part.k === "cornerwedge") geo = cornerWedgeGeometry(sx, sy, sz, tile);
					else geo = boxGeometry(sx, sy, sz, tile);
					geoCache.set(key, geo);
				}
			}
			const mesh = new THREE.Mesh(geo, materialFor(part, { vertexColors, map }));
			if (part.decals) for (const plane of decalMeshes(part, this.textures)) mesh.add(plane);
			mesh.matrixAutoUpdate = false;
			mesh.matrix.copy(matrixOf(part.cf));
			mesh.matrixWorldNeedsUpdate = true;
			mesh.castShadow = part.sh !== false && !def.neon && (part.t || 0) < 0.5;
			mesh.receiveShadow = !def.neon;
			mesh.userData.part = part;
			mesh.userData.index = index;
			group.add(mesh);
			drawn++;
		}
		return drawn;
	}

	// Text on SurfaceGuis, drawn onto the face it sits on
	addTexts(texts, list, group) {
		for (const t of texts) {
			const part = list[t.part];
			if (!part) continue;
			const n = FACE_NORMAL[t.face] || FACE_NORMAL.Front;
			const [sx, sy, sz] = part.s;
			let w, h;
			if (n[0]) [w, h] = [sz, sy];
			else if (n[1]) [w, h] = [sx, sz];
			else [w, h] = [sx, sy];
			const canvas = document.createElement("canvas");
			const px = 64;
			canvas.width = Math.max(64, Math.min(2048, Math.round(w * px)));
			canvas.height = Math.max(32, Math.min(2048, Math.round(h * px)));
			const ctx = canvas.getContext("2d");
			const c = t.c.map((x) => Math.round(x * 255));
			ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${1 - (t.t || 0)})`;
			let size = canvas.height * 0.6;
			ctx.font = `bold ${size}px sans-serif`;
			while (ctx.measureText(t.text).width > canvas.width * 0.92 && size > 8) {
				size *= 0.9;
				ctx.font = `bold ${size}px sans-serif`;
			}
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			ctx.fillText(t.text, canvas.width / 2, canvas.height / 2);
			const tex = new THREE.CanvasTexture(canvas);
			tex.colorSpace = THREE.SRGBColorSpace;
			const plane = new THREE.Mesh(
				new THREE.PlaneGeometry(w, h),
				new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
			);
			const normal = new THREE.Vector3(...n);
			const half = new THREE.Vector3(sx / 2, sy / 2, sz / 2);
			plane.position.copy(normal.clone().multiply(half).addScaledVector(normal, 0.02));
			plane.lookAt(plane.position.clone().add(normal));
			const holder = new THREE.Group();
			holder.matrixAutoUpdate = false;
			holder.matrix.copy(matrixOf(part.cf));
			holder.add(plane);
			holder.userData.index = t.part;
			group.add(holder);
		}
	}

	addLight(l, scene) {
		const color = srgb(l.c);
		const m = matrixOf(l.cf);
		const pos = new THREE.Vector3().setFromMatrixPosition(m);
		const intensity = l.b * 12;
		let light;
		if (l.k === "point") {
			light = new THREE.PointLight(color, intensity, l.r * 1.1, 1.2);
			light.position.copy(pos);
		} else {
			const n = new THREE.Vector3(...(FACE_NORMAL[l.f] || FACE_NORMAL.Front)).applyMatrix4(
				new THREE.Matrix4().extractRotation(m)
			);
			const angle = l.k === "spot" ? (l.a * Math.PI) / 180 / 2 : Math.min(Math.PI / 2.2, (l.a * Math.PI) / 180 / 2);
			light = new THREE.SpotLight(color, intensity * 1.5, l.r * 1.1, Math.max(0.05, angle), 0.5, 1.2);
			light.position.copy(pos);
			light.target.position.copy(pos.clone().add(n));
			light.userData.target = light.target;
			scene.add(light.target);
		}
		light.userData.wantsShadow = !!l.s;
		light.visible = false;
		scene.add(light);
		return light;
	}

	// ---- one area of a place, redesigned: old parts are hidden and the new ones laid in, without loading it all again.

	// layer: { parts, lights, texts, hide: [index], dark: [index of a light] }, or null for the place as it was.
	swap(layer) {
		if (this.layer) {
			this.scene.remove(this.layer.group);
			this.layer.group.traverse((o) => {
				o.geometry?.dispose();
				if (!o.isLight && o.material && !materialCache.has(o.material.userData.key)) (o.material.map?.dispose(), o.material.dispose());
				if (o.isLight) o.dispose?.();
			});
			this.lights = this.lights.filter((l) => !this.layer.lights.includes(l));
			for (const o of this.layer.hidden) o.visible = true;
			for (const l of this.layer.dark) l.userData.out = false;
			this.layer = null;
		}
		if (!layer) return;
		const hide = new Set(layer.hide);
		const hidden = this.parts.children.filter((o) => hide.has(o.userData.index));
		for (const o of hidden) o.visible = false;
		const dark = layer.dark.map((i) => this.lights[i]).filter(Boolean);
		for (const l of dark) l.userData.out = true;
		const group = new THREE.Group();
		this.addParts(layer.parts, group, null);
		this.addTexts(layer.texts, layer.parts, group);
		const lights = layer.lights.map((l) => this.addLight(l, group));
		this.scene.add(group);
		this.lights = [...this.lights, ...lights];
		this.layer = { group, lights, hidden, dark };
	}

	// Lights up parts of the place, by index. An empty list puts everything back.
	mark(indices) {
		const want = new Set(indices);
		for (const o of this.parts.children) {
			if (!o.isMesh || o.userData.index === undefined) continue;
			const on = want.has(o.userData.index);
			if (on === Boolean(o.userData.plain)) continue;
			if (on) {
				o.userData.plain = o.material;
				o.material = marked(o.material);
			} else {
				o.material = o.userData.plain;
				o.userData.plain = null;
			}
		}
	}

	computeBounds() {
		const xs = [],
			ys = [],
			zs = [];
		for (const p of this.data.parts) {
			if (Math.max(...p.s) > 600) continue;
			xs.push(p.cf[0]);
			ys.push(p.cf[1]);
			zs.push(p.cf[2]);
		}
		if (!xs.length) for (const p of this.data.parts) xs.push(p.cf[0]), ys.push(p.cf[1]), zs.push(p.cf[2]);
		if (!xs.length) return { min: new THREE.Vector3(-50, 0, -50), max: new THREE.Vector3(50, 20, 50) };
		const q = (a, f) => {
			const s = [...a].sort((x, y) => x - y);
			return s[Math.min(s.length - 1, Math.max(0, Math.floor(f * (s.length - 1))))];
		};
		return {
			min: new THREE.Vector3(q(xs, 0.03), q(ys, 0.02), q(zs, 0.03)),
			max: new THREE.Vector3(q(xs, 0.97), q(ys, 0.98), q(zs, 0.97)),
		};
	}

	// True corners of everything drawn, for framing one model.
	extent() {
		return new THREE.Box3().setFromObject(this.parts);
	}

	// The views a person would walk to around a model: name -> direction it is seen from.
	modelViews() {
		const corners = [];
		for (const o of this.parts.children) {
			if (!o.geometry) continue;
			o.geometry.boundingBox || o.geometry.computeBoundingBox();
			const { min, max } = o.geometry.boundingBox;
			for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) corners.push(new THREE.Vector3(x, y, z).applyMatrix4(o.matrix));
		}
		const size = this.extent().getSize(new THREE.Vector3());
		const fov = 32;
		const from = { front: [0, 0.24, -1], left: [-0.8, 0.42, -0.9], right: [0.85, 0.36, -0.75], back: [0.55, 0.5, 1], above: [-0.35, 1.5, -0.8] };
		const tall = Math.tan((fov * Math.PI) / 360);
		const wide = (tall * this.width) / this.height;
		return Object.entries(from).map(([name, d]) => {
			const dir = new THREE.Vector3(...d).normalize();
			const side = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
			const up = dir.clone().cross(side);
			// The closest point from which every corner is inside all four edges of the frame.
			let [l, r, b, t] = [-Infinity, -Infinity, -Infinity, -Infinity];
			for (const c of corners) {
				const [x, y, z] = [c.dot(side), c.dot(up), c.dot(dir)];
				l = Math.max(l, z - x / wide);
				r = Math.max(r, z + x / wide);
				b = Math.max(b, z - y / tall);
				t = Math.max(t, z + y / tall);
			}
			const far = Math.max((l + r) / 2, (b + t) / 2);
			const eye = new THREE.Vector3().addScaledVector(side, ((r - l) * wide) / 2).addScaledVector(up, ((t - b) * tall) / 2);
			const mid = corners.reduce((s, c) => s + c.dot(dir), 0) / Math.max(1, corners.length);
			const look = eye.clone().addScaledVector(dir, mid);
			eye.addScaledVector(dir, mid + (far - mid) * 1.07);
			return { name, pos: eye.toArray(), look: look.toArray(), fov, reach: size.length() * 0.6 + 4 };
		});
	}

	// Named views: game (the camera after the run), overview, top, eye (from the first spawn).
	views() {
		const out = [];
		const d = this.data;
		if (d.camera) {
			const m = d.camera.cf;
			out.push({
				name: "game",
				pos: [m[0], m[1], m[2]],
				look: [m[0] - m[5], m[1] - m[8], m[2] - m[11]],
				fov: d.camera.fov,
			});
		}
		const b = this.bounds;
		const c = b.min.clone().add(b.max).multiplyScalar(0.5);
		const size = b.max.clone().sub(b.min);
		const r = Math.max(20, Math.max(size.x, size.z) / 2, size.y);
		const dir = new THREE.Vector3(1, 0.75, 1.15).normalize();
		const eye = c.clone().addScaledVector(dir, r * 1.9);
		out.push({ name: "overview", pos: eye.toArray(), look: c.toArray(), fov: 50 });
		out.push({ name: "top", top: true, center: c.toArray(), half: Math.max(size.x, size.z) / 2 + 10 });
		// Roblox's default third-person camera: behind and above the character, looking at its head.
		const avatar = d.avatars && d.avatars[0];
		const at = (avatar && avatar.cf) || (d.spawns && d.spawns[0]);
		if (at) {
			const fx = -at[5],
				fz = -at[11];
			const head = [at[0], at[1] + 1.5, at[2]];
			out.push({
				name: "player",
				pos: [head[0] - fx * 12, head[1] + 3.5, head[2] - fz * 12],
				look: [head[0] + fx * 4, head[1], head[2] + fz * 4],
				fov: 70,
			});
		}
		return out;
	}

	// Where to stand for a view that only names ways to look from: { look, fov, far, ways: [direction] }.
	stand(view) {
		const look = new THREE.Vector3(...view.look);
		this.scene.updateMatrixWorld();
		const solid = this.parts.children.filter((o) => o.isMesh && o.visible && !o.userData.part?.own);
		let best;
		for (const way of view.ways) {
			const d = new THREE.Vector3(...way);
			const hit = new THREE.Raycaster(look, d, 0, view.far).intersectObjects(solid, false)[0];
			const free = hit ? Math.max(2, hit.distance - 0.7) : view.far;
			if (!best || free > best.free * 1.15) best = { free, d };
			if (!hit) break;
		}
		// Close up, as in a room, the picture is wider instead.
		const fov = Math.min(88, (Math.atan((Math.tan((view.fov * Math.PI) / 360) * view.far) / best.free) * 360) / Math.PI);
		return { ...view, fov, pos: look.addScaledVector(best.d, best.free).toArray() };
	}

	shot(view) {
		if (view.ways) view = this.stand(view);
		let cam = this.camera;
		let focus, reach;
		if (view.top) {
			const h = view.half;
			const aspect = this.width / this.height;
			cam = new THREE.OrthographicCamera(-h * aspect, h * aspect, h, -h, 1, 20000);
			cam.position.set(view.center[0], view.center[1] + 3000, view.center[2]);
			cam.up.set(0, 0, -1);
			cam.lookAt(view.center[0], view.center[1], view.center[2]);
			focus = new THREE.Vector3(...view.center);
			reach = h * 1.5;
		} else {
			cam.fov = view.fov || 70;
			cam.aspect = this.width / this.height;
			cam.position.set(...view.pos);
			cam.up.set(0, 1, 0);
			cam.lookAt(...view.look);
			cam.updateProjectionMatrix();
			const look = new THREE.Vector3(...view.look).sub(cam.position).normalize();
			const dist = Math.max(30, new THREE.Vector3(...view.look).distanceTo(cam.position));
			focus = view.reach ? new THREE.Vector3(...view.look) : cam.position.clone().addScaledVector(look, Math.min(dist, 200) * 0.6);
			reach = view.reach || Math.min(400, Math.max(60, dist * 1.2));
		}
		this.thinFog(view.top ? 0 : view.name === "overview" ? 0.35 : 1);
		this.aim(focus, reach);
		if (this.skybox) this.skybox.position.copy(cam.position);
		const pass = this.composer.passes[0];
		pass.camera = cam;
		this.composer.render();
		return this.renderer.domElement;
	}

	// Overviews are seen from much further away than a player ever is, so they get less fog.
	thinFog(share = 0.35) {
		const fog = this.scene.fog;
		if (!fog?.isFogExp2) return;
		this.fogDensity ??= fog.density;
		fog.density = this.fogDensity * share;
	}

	// Points the sun's shadow box, and the few part lights we can afford, at what is being looked at.
	aim(focus, reach) {
		const sun = this.sun;
		sun.position.copy(focus).addScaledVector(this.lightDir, 2000);
		sun.target.position.copy(focus);
		Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 5000 });
		sun.shadow.camera.updateProjectionMatrix();
		// The nearest few part lights get to shine (and up to four cast shadows).
		for (const l of this.lights) l.visible = false;
		const sorted = this.lights
			.filter((l) => !l.userData.out)
			.map((l) => [l, l.position.distanceToSquared(focus)])
			.sort((a, b) => a[1] - b[1]);
		let shadows = 0;
		sorted.forEach(([l], i) => {
			l.visible = i < 24;
			l.castShadow = l.visible && l.userData.wantsShadow && shadows++ < 4;
		});
	}
}

// Headless entry points used by bin/placeview.mjs
window.placeview = {
	picture(view, width, height, quality = 0.9) {
		window.viewer.setSize(width, height);
		return window.viewer.shot(view).toDataURL("image/jpeg", quality);
	},
	async load(data, width, height, binUrl, shadowSize) {
		const canvas = document.getElementById("view");
		canvas.width = width;
		canvas.height = height;
		window.viewer ||= new Viewer(canvas, width, height);
		const viewer = window.viewer;
		viewer.shadowSize = shadowSize;
		const bin = binUrl ? await (await fetch(binUrl)).arrayBuffer() : null;
		const stats = viewer.load(data, bin);
		return { stats, views: data.backdrop ? viewer.modelViews() : viewer.views() };
	},
	shot(view, type = "image/jpeg", quality = 0.9) {
		const canvas = window.viewer.shot(view);
		return canvas.toDataURL(type, quality);
	},
	sheet(urls, cols, width) {
		return new Promise((resolve) => {
			const imgs = urls.map((u) => {
				const i = new Image();
				i.src = u;
				return i;
			});
			let left = imgs.length;
			const done = () => {
				const w = width / cols;
				const h = (w * imgs[0].height) / imgs[0].width;
				const rows = Math.ceil(imgs.length / cols);
				const c = document.createElement("canvas");
				c.width = width;
				c.height = h * rows;
				const x = c.getContext("2d");
				imgs.forEach((im, k) => x.drawImage(im, (k % cols) * w, Math.floor(k / cols) * h, w, h));
				resolve(c.toDataURL("image/jpeg", 0.85));
			};
			imgs.forEach((i) => (i.onload = () => --left === 0 && done()));
		});
	},
};
window.placeviewReady = true;
