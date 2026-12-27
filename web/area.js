// Marking an area of an opened place: drag a box over the ground, or click one thing.
import * as THREE from "three";
import { boxAll, partsIn, survey, thingAt } from "./things.js";

const ACCENT = 0x2fd08a;
const CLICK = 6; // pixels a pointer may wander and still be a click
const MOST = 160;
const PLOT = 30;
const DOWN = new THREE.Vector3(0, -1, 0);

export class Marker {
	// tell({ parts, box, final }) is called as the box moves, and with final when the pointer lets go.
	constructor(viewer, controls, canvas, { tell, redraw }) {
		Object.assign(this, { viewer, controls, canvas, tell, redraw, on: false, ray: new THREE.Raycaster(), frame: null });
		this.down = this.down.bind(this);
		this.move = this.move.bind(this);
		this.up = this.up.bind(this);
	}

	start(scene) {
		if (this.scene !== scene) {
			this.scene = scene;
			this.s = survey(scene);
		}
		if (this.on) return;
		this.on = true;
		// One finger or the left button marks; two fingers or the right button turn the view.
		this.was = { mouse: { ...this.controls.mouseButtons }, touches: { ...this.controls.touches } };
		Object.assign(this.controls.mouseButtons, { LEFT: null, RIGHT: THREE.MOUSE.ROTATE });
		Object.assign(this.controls.touches, { ONE: null, TWO: THREE.TOUCH.DOLLY_ROTATE });
		// Before OrbitControls hears of it, so a drag that marks isn't also captured there.
		this.canvas.addEventListener("pointerdown", this.down, true);
		this.canvas.addEventListener("pointermove", this.move);
		this.canvas.addEventListener("pointerup", this.up);
		this.canvas.addEventListener("pointercancel", this.up);
	}

	stop() {
		if (!this.on) return;
		this.on = false;
		this.drag = null;
		Object.assign(this.controls.mouseButtons, this.was.mouse);
		Object.assign(this.controls.touches, this.was.touches);
		this.canvas.removeEventListener("pointerdown", this.down, true);
		this.canvas.removeEventListener("pointermove", this.move);
		this.canvas.removeEventListener("pointerup", this.up);
		this.canvas.removeEventListener("pointercancel", this.up);
	}

	light(parts) {
		this.viewer.mark(parts);
		this.canvas.dataset.lit = parts.length;
		this.redraw();
	}

	clear() {
		this.outline(null);
		this.light([]);
	}

	aim(e) {
		this.viewer.camera.updateMatrixWorld();
		const r = this.canvas.getBoundingClientRect();
		this.ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.viewer.camera);
		this.ray.near = 0;
		this.ray.far = Infinity;
		return this.ray;
	}

	hits() {
		this.viewer.parts.updateMatrixWorld();
		return this.ray.intersectObjects(this.viewer.parts.children.filter((o) => o.isMesh && o.visible), false);
	}

	// Is anything in the way within `far` of a point?
	blocked(from, dir, far) {
		this.ray.set(from.clone().addScaledVector(dir, 2), dir);
		this.ray.far = far - 2;
		return this.hits().length > 0;
	}

	// Ground is something wide you could stand on. A drag that begins on a roof still means the ground behind it.
	isGround(hit, least = 24) {
		const up = hit.face && hit.face.normal.clone().transformDirection(hit.object.matrixWorld).y;
		if (!(up > 0.6)) return false;
		const index = hit.object.userData.index;
		const b = this.s.boxes[index];
		if (!b) return true; // terrain
		const [w, h, d] = b.max.map((v, k) => v - b.min[k]);
		// A roof or a table is wide too, but it belongs to a thing, or it is small.
		return w >= least && d >= least && h < Math.max(w, d) && (least < 24 || this.s.homes[index] < 0);
	}

	down(e) {
		if (e.button || !e.isPrimary) {
			// A second finger turns the view, so what the first one drew is dropped.
			if (this.drag) (this.drag = null), this.clear();
			return;
		}
		this.aim(e);
		const hits = this.hits();
		if (!hits.length) return;
		const under = hits.find((h) => this.isGround(h));
		// On a deck high above everything, the deck is the ground.
		const ground = under && hits[0].point.y - under.point.y < 60 ? under : hits[0];
		const first = hits.find((h) => h.object.userData.index !== undefined);
		this.drag = { x: e.clientX, y: e.clientY, id: e.pointerId, from: ground.point, plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), -ground.point.y), thing: first, box: null };
	}

	move(e) {
		if (!this.drag || e.pointerId !== this.drag.id) return;
		if (!this.drag.box && Math.hypot(e.clientX - this.drag.x, e.clientY - this.drag.y) < CLICK) return;
		if (!this.drag.box) this.canvas.setPointerCapture(e.pointerId);
		this.drag.last = e;
		this.drag.box ||= [];
		this.frame ||= requestAnimationFrame(() => {
			this.frame = null;
			this.stretch(false);
		});
	}

	stretch(final) {
		const d = this.drag;
		if (!d?.last) return;
		const to = this.aim(d.last).ray.intersectPlane(d.plane, new THREE.Vector3());
		if (to) {
			// Never further than an area may be, which also keeps a drag toward the horizon in hand.
			const reach = (a, b) => a + Math.max(-MOST, Math.min(MOST, b - a));
			const [x, z] = [reach(d.from.x, to.x), reach(d.from.z, to.z)];
			d.box = [Math.min(d.from.x, x), Math.min(d.from.z, z), Math.max(d.from.x, x), Math.max(d.from.z, z)];
		}
		if (d.box.length) this.set(d.box, partsIn(this.s, d.box), d.from.y, final);
	}

	up(e) {
		const d = this.drag;
		if (!d || e.pointerId !== d.id) return;
		if (this.frame) cancelAnimationFrame(this.frame);
		this.frame = null;
		if (e.type === "pointercancel") {
			this.drag = null;
			return this.clear();
		}
		if (d.box) this.stretch(true);
		else if (d.thing) this.pick(d.thing);
		this.drag = null;
	}

	// One thing, with a little room round it; or a plot of open ground.
	pick(hit) {
		if (this.isGround(hit)) {
			const { x, y, z } = hit.point;
			const box = [x - PLOT / 2, z - PLOT / 2, x + PLOT / 2, z + PLOT / 2];
			return this.set(box, partsIn(this.s, box), y, true);
		}
		const ids = thingAt(this.s, hit.object.userData.index);
		const b = boxAll(ids.map((i) => this.s.boxes[i]));
		const box = [b.min[0] - 0.5, b.min[2] - 0.5, b.max[0] + 0.5, b.max[2] + 0.5];
		this.set(box, ids, b.min[1], true);
	}

	// The thing in the middle of the view, for a keyboard.
	pickMiddle() {
		const r = this.canvas.getBoundingClientRect();
		this.aim({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
		const hit = this.hits().find((h) => h.object.userData.index !== undefined);
		if (hit) this.pick(hit);
	}

	set(box, parts, y, final) {
		const all = boxAll(parts.map((i) => this.s.boxes[i]));
		const marked = { parts, box, final, tooBig: box[2] - box[0] > MOST || box[3] - box[1] > MOST, tooSmall: box[2] - box[0] < 2 || box[3] - box[1] < 2 };
		if (final) Object.assign(marked, this.ground(box, parts, all, y));
		this.outline(box, marked.ground ?? y, Math.max(3, all ? all.max[1] - (marked.ground ?? y) : 0));
		this.tell(marked); // which also lights what will go
	}

	// The height of what stays, sampled over the area.
	ground(box, parts, all, y) {
		const own = new Set(parts);
		const [x0, z0, x1, z1] = box;
		const under = this.viewer.parts.children.filter((o) => {
			if (!o.isMesh || !o.visible || own.has(o.userData.index)) return false;
			const b = this.s.boxes[o.userData.index];
			return !b || (b.min[0] < x1 && b.max[0] > x0 && b.min[2] < z1 && b.max[2] > z0);
		});
		this.viewer.parts.updateMatrixWorld();
		const top = Math.max(all ? all.max[1] : y, y) + 1;
		const heights = [];
		const steps = 7;
		for (let i = 0; i < steps; i++)
			for (let k = 0; k < steps; k++) {
				const [x, z] = [x0 + ((i + 0.5) / steps) * (x1 - x0), z0 + ((k + 0.5) / steps) * (z1 - z0)];
				this.ray.set(new THREE.Vector3(x, top, z), DOWN);
				this.ray.far = Infinity;
				const hits = this.ray.intersectObjects(under, false);
				const hit = hits.find((h) => this.isGround(h, 8));
				if (hit) heights.push([x, z, hit.point.y].map((v) => Math.round(v * 100) / 100));
			}
		const ys = heights.map((h) => h[2]).sort((a, b) => a - b);
		return { heights, ground: ys.length ? ys[ys.length >> 1] : all ? all.min[1] : y };
	}

	outline(box, y, tall) {
		if (this.drawn) {
			this.drawn.removeFromParent();
			this.drawn.traverse((o) => (o.geometry?.dispose(), o.material?.dispose()));
			this.drawn = null;
		}
		if (!box) return;
		const [x0, z0, x1, z1] = box;
		const [w, d] = [Math.max(0.01, x1 - x0), Math.max(0.01, z1 - z0)];
		const g = new THREE.Group();
		const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.22, depthWrite: false, fog: false }));
		floor.position.y = 0.12;
		// Four walls that fade upward show where the area ends without hiding what is in it.
		const wall = new THREE.BoxGeometry(w, tall, d);
		const shade = new Float32Array(wall.attributes.position.count * 4);
		for (let i = 0; i < wall.attributes.position.count; i++) shade.set([1, 1, 1, wall.attributes.position.getY(i) > 0 ? 0 : 0.34], i * 4);
		wall.setAttribute("color", new THREE.BufferAttribute(shade, 4));
		wall.setIndex([...wall.index.array].filter((_, i) => Math.floor(i / 6) !== 2 && Math.floor(i / 6) !== 3));
		const walls = new THREE.Mesh(wall, new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, vertexColors: true, side: THREE.DoubleSide, depthWrite: false, fog: false }));
		walls.position.y = tall / 2;
		// Lines are one pixel wide whatever the distance, so the edge is made of thin bars instead.
		const t = Math.max(0.08, Math.min(0.5, Math.max(w, d) * 0.006));
		for (const [sx, sz, px, pz] of [[w + t, t, 0, -d / 2], [w + t, t, 0, d / 2], [t, d + t, -w / 2, 0], [t, d + t, w / 2, 0]]) {
			const bar = new THREE.Mesh(new THREE.BoxGeometry(sx, t, sz), new THREE.MeshBasicMaterial({ color: ACCENT, fog: false }));
			bar.position.set(px, 0.12, pz);
			g.add(bar);
		}
		g.add(floor, walls);
		g.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
		this.viewer.scene.add(g);
		this.drawn = g;
	}
}
