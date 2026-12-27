// What outlives a build, in a folder of the person's own: game looks, the set made for each, and designed objects.
//   looks/<id>.json    { id, name, pictures: [base64 jpeg], seen, measured, set: [{ name, jpeg }] }
//   objects/<id>.json  { name: design }, one file for each look, and one for models made without
//   models/<id>.json   { doc, look, looked, changed }: models made over MCP, so a later session can go on with them
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { blend } from "./look.js";

export const MOST_PICTURES = 4;
const MOST_IN_SET = 6;
const NO_LOOK = "_none"; // no game can have this id: ids hold no underscore

export const homeOf = (env) => env.ASSET_STUDIO_HOME || path.join(os.homedir(), ".asset-studio");
const slug = (name) => name.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60);

export function openStore(home) {
	const at = (kind, id) => path.join(home, kind, `${id}.json`);
	const read = (file) => {
		try {
			return JSON.parse(fs.readFileSync(file, "utf8"));
		} catch (e) {
			if (e.code === "ENOENT") return null;
			throw e;
		}
	};
	const write = (file, value) => {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		// Written beside and then moved, so a crash can't leave half a file.
		fs.writeFileSync(file + ".new", JSON.stringify(value));
		fs.renameSync(file + ".new", file);
	};
	const safe = (id) => typeof id === "string" && id !== "" && id === slug(id);
	const look = (id) => (safe(id) ? read(at("looks", id)) : null);
	return {
		look,
		looks() {
			const dir = path.join(home, "looks");
			if (!fs.existsSync(dir)) return [];
			return fs
				.readdirSync(dir)
				.filter((f) => f.endsWith(".json"))
				.map((f) => read(path.join(dir, f)))
				.filter(Boolean)
				.map((l) => ({ id: l.id, name: l.name, pictures: l.pictures.length, set: l.set.length }))
				.sort((a, b) => a.name.localeCompare(b.name));
		},
		// The same name again adds pictures to that look; the newest are kept.
		saveLook({ name, pictures, seen, measured }) {
			const id = slug(name);
			if (!id) return null;
			const was = look(id);
			const next = {
				id,
				name,
				pictures: [...(was?.pictures || []), ...pictures].slice(-MOST_PICTURES),
				seen: blend(seen, was?.seen || []),
				measured: measured || was?.measured || null,
				set: was?.set || [],
			};
			write(at("looks", id), next);
			return next;
		},
		removeLook(id) {
			if (safe(id)) for (const kind of ["looks", "objects"]) fs.rmSync(at(kind, id), { force: true });
		},
		draft: (id) => (safe(id) ? read(at("models", id)) : null),
		saveDraft: (id, draft) => write(at("models", id), { ...draft, changed: new Date().toISOString() }),
		newDraftId: (name, tail) => `${slug(name).slice(0, 40).replace(/-+$/, "") || "model"}-${tail}`,
		drafts() {
			const dir = path.join(home, "models");
			if (!fs.existsSync(dir)) return [];
			return fs
				.readdirSync(dir)
				.filter((f) => f.endsWith(".json"))
				.map((f) => ({ id: f.slice(0, -5), ...read(path.join(dir, f)) }))
				.map((d) => ({ id: d.id, name: d.doc.name, pieces: d.doc.pieces.length, changed: d.changed }))
				.sort((a, b) => b.changed.localeCompare(a.changed));
		},
		objects: (id) => read(at("objects", id || NO_LOOK)) || {},
		// Downloading a model is what says it is good enough to follow.
		accept(id, { name, jpeg, designs }) {
			const known = id && look(id);
			if (id && !known) return;
			if (known) write(at("looks", id), { ...known, set: [...known.set.filter((m) => m.name !== name), { name, jpeg }].slice(-MOST_IN_SET) });
			if (designs && Object.keys(designs).length) write(at("objects", id || NO_LOOK), { ...this.objects(id), ...designs });
		},
	};
}
