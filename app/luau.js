// A model as one Luau ModuleScript, for games that build everything from code: require it and call build(parent).
// The parts are rows of numbers in one text. As code or as a table they'd be longer, and Luau's strict type check
// gives up on a table of a few hundred rows ("Code is too complex to typecheck").
import { PART_CLASSES, partsOf } from "./spec.js";

const MOST = 200000; // characters Studio takes in one script

const n = (v, digits = 3) => String(Number(v.toFixed(digits)) || 0);
const q = (s) => JSON.stringify(String(s).replace(/[\u0000-\u001f\u2028\u2029]/g, " "));

// Rotation matrix (row by row) to a quaternion: four numbers instead of nine.
export function quaternion([, , , a, b, c, d, e, f, g, h, i]) {
	const t = a + e + i;
	let out;
	if (t > 0) out = [h - f, c - g, d - b, t + 1];
	else if (a > e && a > i) out = [1 + a - e - i, b + d, c + g, h - f];
	else if (e > i) out = [b + d, 1 + e - a - i, f + h, c - g];
	else out = [c + g, f + h, 1 + i - a - e, d - b];
	const size = Math.hypot(...out);
	return out.map((v) => v / size);
}

const kindOf = (p) => ({ WedgePart: "WedgePart", CornerWedgePart: "CornerWedgePart", TrussPart: "TrussPart" })[p.class] || p.shape || "Block";

export function writeLuau(model) {
	const lists = { name: [], material: [], color: [], kind: [] };
	const index = (list, v) => {
		const at = lists[list].indexOf(v);
		return at >= 0 ? at + 1 : lists[list].push(v);
	};
	const groups = [];
	const rows = [];
	const [lights, words] = [[], []];
	const visit = (node, group) => {
		if (!PART_CLASSES.includes(node.class)) {
			// A Lua row can't point at nothing, so 0 stands for the model itself.
			const at = group === undefined ? 0 : groups.push(`\t{ name = ${q(node.name)}, group = ${group} },`);
			for (const c of node.children || []) visit(c, at);
			return;
		}
		const turned = quaternion(node.cf);
		const row = [group, index("name", node.name), index("kind", kindOf(node)), index("material", node.material), index("color", node.color.map(Math.round).join(", ")), n(node.transparency || 0), n(node.reflectance || 0), node.castShadow === false ? 0 : 1, ...node.size.map((v) => n(v)), ...node.cf.slice(0, 3).map((v) => n(v))];
		if (Math.abs(turned[3]) < 0.999999) row.push(...turned.map((v) => n(v, 5)));
		const at = rows.push(row.join(" "));
		if (node.text) words.push(`\t{ part = ${at}, face = Enum.NormalId.${node.text.face}, value = ${q(node.text.value)}, color = Color3.fromRGB(${node.text.color.map(Math.round).join(", ")}) },`);
		for (const l of node.children || []) {
			const aim = l.class === "PointLight" ? "" : `, angle = ${n(l.angle ?? 90)}, face = Enum.NormalId.${l.face || "Front"}`;
			lights.push(`\t{ part = ${at}, class = ${q(l.class)}, name = ${q(l.name || l.class)}, color = Color3.fromRGB(${l.color.map(Math.round).join(", ")}), brightness = ${n(l.brightness)}, range = ${n(l.range)}, shadows = ${l.shadows === true}${aim} },`);
		}
	};
	visit(model);
	// The same choice lune/ModelIO.luau makes: the biggest part near the ground carries the pivot.
	let [primary, best] = [1, -Infinity];
	partsOf(model).forEach((p, i) => {
		const score = p.size[0] * p.size[2] - Math.abs(p.cf[1]) * 2;
		if (score > best) [primary, best] = [i + 1, score];
	});
	const table = (name, type, lines) => `local ${name}: ${type} = {${lines.length ? `\n${lines.join("\n")}\n` : ""}}`;
	const code = `--!strict
-- ${model.name.replace(/\s+/g, " ")}, made with Roblox Asset Studio. ${rows.length} parts.
-- local build = require(path.to.this)
-- local model = build(workspace)
-- model:PivotTo(CFrame.new(0, 0, 0)) -- the pivot is the middle of the model, on the ground

type Light = {
	part: number,
	class: string,
	name: string,
	color: Color3,
	brightness: number,
	range: number,
	shadows: boolean,
	angle: number?,
	face: Enum.NormalId?,
}
type Group = { name: string, group: number }
type Words = { part: number, face: Enum.NormalId, value: string, color: Color3 }

-- stylua: ignore start
local NAMES = { ${lists.name.map(q).join(", ")} }
local KINDS = { ${lists.kind.map(q).join(", ")} }
local MATERIALS: { Enum.Material } = { ${lists.material.map((m) => `Enum.Material.${m}`).join(", ")} }
local COLORS = { ${lists.color.map((c) => `Color3.fromRGB(${c})`).join(", ")} }
-- group 0 is the model
${table("GROUPS", "{ Group }", groups)}
-- A part a line: group, name, kind, material, color, transparency, reflectance, shadow,
-- size x y z, position x y z, and a quaternion if it is turned
local PARTS = [[
${rows.join("\n")}
]]
${table("LIGHTS", "{ Light }", lights)}
${table("WORDS", "{ Words }", words)}
-- stylua: ignore end

local function makePart(row: { number }): BasePart
	local kind = KINDS[row[3]]
	local part: BasePart
	if kind == "WedgePart" or kind == "CornerWedgePart" or kind == "TrussPart" then
		part = Instance.new(kind :: any) :: BasePart
	else
		local plain = Instance.new("Part")
		plain.Shape = (Enum.PartType :: any)[kind]
		part = plain
	end
	part.Name = NAMES[row[2]]
	part.Material = MATERIALS[row[4]]
	part.Color = COLORS[row[5]]
	part.Transparency = row[6]
	part.Reflectance = row[7]
	part.CastShadow = row[8] == 1
	part.Size = Vector3.new(row[9], row[10], row[11])
	if row[15] then
		part.CFrame = CFrame.new(row[12], row[13], row[14], row[15], row[16], row[17], row[18])
	else
		part.CFrame = CFrame.new(row[12], row[13], row[14])
	end
	part.Anchored = true
	part.TopSurface = Enum.SurfaceType.Smooth
	part.BottomSurface = Enum.SurfaceType.Smooth
	return part
end

local function makeWords(words: Words): SurfaceGui
	local gui = Instance.new("SurfaceGui")
	gui.Name = "Lettering"
	gui.Face = words.face
	gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud
	gui.PixelsPerStud = 60
	gui.LightInfluence = 1
	local label = Instance.new("TextLabel")
	label.Name = "Text"
	label.BackgroundTransparency = 1
	label.AnchorPoint = Vector2.new(0.5, 0.5)
	label.Position = UDim2.fromScale(0.5, 0.5)
	label.Size = UDim2.fromScale(0.92, 0.7)
	label.FontFace = Font.new("rbxasset://fonts/families/BuilderSans.json", Enum.FontWeight.Bold)
	label.TextScaled = true
	label.TextColor3 = words.color
	label.Text = words.value
	label.Parent = gui
	return gui
end

return function(parent: Instance?): Model
	local model = Instance.new("Model")
	model.Name = ${q(model.name)}
	local groups: { [number]: Model } = { [0] = model }
	for i, row in GROUPS do
		local group = Instance.new("Model")
		group.Name = row.name
		group.Parent = groups[row.group]
		groups[i] = group
	end
	local parts: { BasePart } = {}
	for line in string.gmatch(PARTS, "[^\\n]+") do
		local row: { number } = {}
		for word in string.gmatch(line, "%S+") do
			table.insert(row, tonumber(word) or 0)
		end
		local part = makePart(row)
		part.Parent = groups[row[1]]
		table.insert(parts, part)
	end
	for _, l in LIGHTS do
		local light = Instance.new(l.class :: any) :: any
		light.Name = l.name
		light.Color = l.color
		light.Brightness = l.brightness
		light.Range = l.range
		light.Shadows = l.shadows
		if l.angle then
			light.Angle = l.angle
			light.Face = l.face
		end
		light.Parent = parts[l.part]
	end
	for _, words in WORDS do
		makeWords(words).Parent = parts[words.part]
	end
	local primary = parts[${primary}]
	model.PrimaryPart = primary
	primary.PivotOffset = primary.CFrame:Inverse() * CFrame.new(${model.pivot.map((v) => n(v)).join(", ")})
	model.Parent = parent
	return model
end
`;
	if (code.length > MOST) throw new Error(`As Luau this model is ${code.length.toLocaleString("en")} characters, and a script holds ${MOST.toLocaleString("en")}. Save it as .rbxm, or make it smaller.`);
	return code;
}
