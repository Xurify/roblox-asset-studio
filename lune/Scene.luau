--!nocheck
-- Turns a DataModel (loaded from a file, or after a play run) into a plain scene table
-- that the web renderer draws: parts, meshes, lights, terrain fills, lighting and cameras.

local roblox = require("@lune/roblox")
local Vector3, CFrame = roblox.Vector3, roblox.CFrame

local Scene = {}

local function get(inst, prop, default)
	local ok, v = pcall(function()
		return inst[prop]
	end)
	if ok and v ~= nil then
		return v
	end
	return default
end

local function round(x: number, places: number?): number
	local m = 10 ^ (places or 4)
	return math.floor(x * m + 0.5) / m
end

local function cf12(cf)
	local x, y, z, r00, r01, r02, r10, r11, r12, r20, r21, r22 = cf:GetComponents()
	return {
		round(x, 3),
		round(y, 3),
		round(z, 3),
		round(r00),
		round(r01),
		round(r02),
		round(r10),
		round(r11),
		round(r12),
		round(r20),
		round(r21),
		round(r22),
	}
end

local function v3(v)
	return { round(v.X, 3), round(v.Y, 3), round(v.Z, 3) }
end

local function rgb(c)
	return { round(c.R, 3), round(c.G, 3), round(c.B, 3) }
end

local function enumName(e, default)
	if typeof(e) == "EnumItem" then
		return e.Name
	end
	return default
end

-- Is this part drawn at all? Hidden containers, invisible parts and LocalTransparencyModifier aside.
local function visibleChain(inst)
	local node = inst.Parent
	while node do
		if
			node:IsA("Camera")
			or node:IsA("ViewportFrame")
			or node:IsA("WorldModel") and node.Parent and node.Parent:IsA("ViewportFrame")
		then
			return false
		end
		node = node.Parent
	end
	return true
end

local SHAPES = {
	Block = "block",
	Ball = "ball",
	Cylinder = "cylinder",
	Wedge = "wedge",
	CornerWedge = "cornerwedge",
}

local function kindOf(part)
	local cls = part.ClassName
	if cls == "WedgePart" then
		return "wedge"
	elseif cls == "CornerWedgePart" then
		return "cornerwedge"
	elseif cls == "TrussPart" then
		return "truss"
	elseif cls == "MeshPart" then
		return "mesh"
	elseif part:IsA("PartOperation") then
		return "union"
	elseif part:IsA("Part") then
		return SHAPES[enumName(get(part, "Shape", nil), "Block")] or "block"
	end
	return "block"
end

local SPECIAL = {
	Brick = "block",
	Sphere = "ball",
	Cylinder = "cylinder",
	Wedge = "wedge",
	Head = "head",
	Torso = "block",
	FileMesh = "file",
}

--[[
	options.meshOf: { [MeshPart]: baked mesh } from a play run
	options.terrain: terrain fill records from a play run
	options.numberOf: { [Instance]: its place in Workspace:GetDescendants() of the saved file }, for editing that file
	options.imageFromContent: Content -> EditableImage record { w, h, buf } painted during a play run
]]
-- What makes a thing more than scenery: taking it away could break the game.
local LIVE = {
	"LuaSourceContainer",
	"ProximityPrompt",
	"ClickDetector",
	"DragDetector",
	"SpawnLocation",
	"Seat",
	"VehicleSeat",
	"Humanoid",
	"RemoteEvent",
	"RemoteFunction",
	"BindableEvent",
	"BindableFunction",
	"Constraint",
}
local function isLive(inst)
	for _, class in LIVE do
		if inst:IsA(class) then
			return true
		end
	end
	local ok, tags = pcall(function()
		return inst:GetTags()
	end)
	return ok and type(tags) == "table" and #tags > 0
end

function Scene.build(game, options)
	options = options or {}
	local ws = game:GetService("Workspace")
	local lighting = game:GetService("Lighting")
	local scene = {
		version = 1,
		parts = {},
		meshes = {},
		lights = {},
		terrain = {},
		texts = {},
		spawns = {},
		images = {},
		hidden = {},
		tree = {},
		stats = { parts = 0, hidden = 0, placeholders = {}, classes = {} },
	}
	local meshIndex = {}
	local stats = scene.stats
	stats.scripts = 0
	for _, d in game:GetDescendants() do
		if d.ClassName == "Script" or d.ClassName == "LocalScript" then
			stats.scripts += 1
		end
	end

	local function placeholder(why)
		stats.placeholders[why] = (stats.placeholders[why] or 0) + 1
	end

	-- The containers parts sit in, so an area can be described by its things and not by its parts.
	local numberOf = options.numberOf or {}
	local treeIndex = {}
	local function containerOf(inst)
		local parent = inst.Parent
		if not parent or parent == ws or parent == game then
			return nil
		end
		if treeIndex[parent] == nil then
			local up = containerOf(parent)
			table.insert(scene.tree, { n = parent.Name, c = parent.ClassName, u = up, i = numberOf[parent] })
			treeIndex[parent] = #scene.tree - 1
			if isLive(parent) then
				scene.tree[#scene.tree].l = true
			end
			for _, child in parent:GetChildren() do
				if not child:IsA("PVInstance") and isLive(child) then
					scene.tree[#scene.tree].l = true
				end
			end
		end
		return treeIndex[parent]
	end
	local function livePart(part)
		if isLive(part) then
			return true
		end
		for _, d in part:GetDescendants() do
			if isLive(d) then
				return true
			end
		end
		return nil
	end

	local imageIndex = {}
	-- Index of a painted image in scene.images, or nil for an uploaded or missing one.
	local function addImage(content)
		local img = content and options.imageFromContent and options.imageFromContent(content)
		if not img then
			return nil
		end
		if imageIndex[img] == nil then
			table.insert(scene.images, { w = img.w, h = img.h, buf = img.buf })
			imageIndex[img] = #scene.images - 1
		end
		return imageIndex[img]
	end

	local function decalsOn(part, entry)
		for _, c in part:GetChildren() do
			if c:IsA("Decal") then
				local tex = addImage(get(c, "ColorMapContent", nil)) or addImage(get(c, "TextureContent", nil))
				if tex then
					entry.decals = entry.decals or {}
					local d = {
						face = enumName(get(c, "Face", nil), "Front"),
						tex = tex,
						c = rgb(get(c, "Color3", roblox.Color3.new(1, 1, 1))),
						t = round(get(c, "Transparency", 0), 3),
					}
					if c:IsA("Texture") then
						d.su = round(get(c, "StudsPerTileU", 2), 3)
						d.sv = round(get(c, "StudsPerTileV", 2), 3)
						d.ou = round(get(c, "OffsetStudsU", 0), 3)
						d.ov = round(get(c, "OffsetStudsV", 0), 3)
					end
					table.insert(entry.decals, d)
				else
					placeholder("Decal or Texture with an uploaded image (not drawn)")
				end
			end
		end
	end

	local function addMesh(baked)
		if meshIndex[baked] then
			return meshIndex[baked]
		end
		local entry = { p = {}, c = baked.c, n = baked.n, uv = baked.uv, size = v3(baked.size) }
		for i, v in baked.p do
			entry.p[i] = round(v, 3)
		end
		if entry.n then
			local n = {}
			for i, v in entry.n do
				n[i] = round(v, 3)
			end
			entry.n = n
		end
		if entry.c then
			local c = {}
			for i, v in entry.c do
				c[i] = round(v, 3)
			end
			entry.c = c
		end
		table.insert(scene.meshes, entry)
		meshIndex[baked] = #scene.meshes - 1
		return meshIndex[baked]
	end

	local function lightsIn(part)
		for _, child in part:GetChildren() do
			local where = part.CFrame
			local light = child
			if child:IsA("Attachment") then
				where = part.CFrame * child.CFrame
				for _, l in child:GetChildren() do
					if l:IsA("Light") then
						light = l
					end
				end
			end
			if light:IsA("Light") and get(light, "Enabled", true) then
				local k = if light:IsA("PointLight")
					then "point"
					elseif light:IsA("SpotLight") then "spot"
					else "surface"
				local face = enumName(get(light, "Face", nil), "Front")
				table.insert(scene.lights, {
					k = k,
					cf = cf12(where),
					c = rgb(get(light, "Color", roblox.Color3.new(1, 1, 1))),
					b = round(get(light, "Brightness", 1), 3),
					r = round(get(light, "Range", 8), 3),
					a = round(get(light, "Angle", 90), 3),
					f = face,
					s = get(light, "Shadows", false),
					size = v3(part.Size),
				})
			end
		end
	end

	local function textsIn(part)
		for _, gui in part:GetChildren() do
			if gui:IsA("SurfaceGui") and get(gui, "Enabled", true) then
				for _, d in gui:GetDescendants() do
					if (d:IsA("TextLabel") or d:IsA("TextButton")) and get(d, "Visible", true) and d.Text ~= "" then
						table.insert(scene.texts, {
							k = "surface",
							part = #scene.parts - 1,
							face = enumName(get(gui, "Face", nil), "Front"),
							text = d.Text,
							c = rgb(get(d, "TextColor3", roblox.Color3.new(0, 0, 0))),
							t = round(get(d, "TextTransparency", 0), 3),
						})
						break
					end
				end
			end
		end
	end

	for _, d in ws:GetDescendants() do
		if d:IsA("BasePart") and d.ClassName ~= "Terrain" then
			stats.classes[d.ClassName] = (stats.classes[d.ClassName] or 0) + 1
			local t = get(d, "Transparency", 0)
			if t >= 0.999 or not visibleChain(d) then
				stats.hidden += 1
				lightsIn(d)
				if visibleChain(d) then
					table.insert(scene.hidden, {
						n = d.Name,
						s = v3(d.Size),
						cf = cf12(d.CFrame),
						u = containerOf(d),
						i = numberOf[d],
						l = livePart(d),
						solid = get(d, "CanCollide", true),
					})
				end
			else
				local kind = kindOf(d)
				local entry = {
					k = kind,
					s = v3(d.Size),
					cf = cf12(d.CFrame),
					c = rgb(get(d, "Color", roblox.Color3.new(0.64, 0.64, 0.65))),
					m = enumName(get(d, "Material", nil), "Plastic"),
					t = round(t, 3),
					r = round(get(d, "Reflectance", 0), 3),
					sh = get(d, "CastShadow", true),
					n = d.Name,
					u = containerOf(d),
					i = numberOf[d],
					l = livePart(d),
				}
				if kind == "mesh" then
					local baked = options.meshOf and options.meshOf[d]
					if not baked and options.meshFromContent then
						baked = options.meshFromContent(get(d, "MeshContent", nil))
					end
					if baked then
						entry.mesh = addMesh(baked)
						entry.ms = v3(baked.size)
						local look = d:FindFirstChildWhichIsA("SurfaceAppearance")
						entry.tex = addImage(look and get(look, "ColorMapContent", nil))
							or addImage(get(d, "TextureContent", nil))
					else
						entry.k = "block"
						entry.ph = "mesh asset"
						placeholder("MeshPart with an uploaded mesh (drawn as its box)")
					end
				elseif kind == "union" then
					entry.k = "block"
					entry.ph = "union"
					placeholder("Union (drawn as its box)")
				elseif kind == "truss" then
					entry.k = "block"
				end
				local special = d:FindFirstChildWhichIsA("SpecialMesh")
				if special then
					local mt = SPECIAL[enumName(get(special, "MeshType", nil), "Brick")] or "block"
					if mt == "file" then
						placeholder("SpecialMesh with a file mesh (drawn as its box)")
						entry.ph = "file mesh"
					else
						entry.k = if mt == "head" then "ball" else mt
					end
					local sc = get(special, "Scale", Vector3.one)
					entry.s = v3(Vector3.new(d.Size.X * sc.X, d.Size.Y * sc.Y, d.Size.Z * sc.Z))
					local off = get(special, "Offset", Vector3.zero)
					if off.Magnitude > 0 then
						entry.cf = cf12(d.CFrame * CFrame.new(off))
					end
				end
				decalsOn(d, entry)
				if d:IsA("SpawnLocation") then
					table.insert(scene.spawns, cf12(d.CFrame * CFrame.new(0, d.Size.Y / 2 + 3, 0)))
				end
				table.insert(scene.parts, entry)
				stats.parts += 1
				lightsIn(d)
				textsIn(d)
			end
		end
	end

	for _, rec in options.terrain or {} do
		local a = rec.args
		local material = enumName(a[a.n], "Grass")
		if rec.shape == "block" then
			table.insert(scene.terrain, { k = "block", cf = cf12(a[1]), s = v3(a[2]), m = material })
		elseif rec.shape == "ball" then
			table.insert(
				scene.terrain,
				{ k = "ball", cf = cf12(CFrame.new(a[1])), s = v3(Vector3.one * a[2] * 2), m = material }
			)
		elseif rec.shape == "cylinder" then
			-- Terrain cylinders stand on their Y axis; parts lie along X.
			table.insert(scene.terrain, {
				k = "ycylinder",
				cf = cf12(a[1]),
				s = v3(Vector3.new(a[3] * 2, a[2], a[3] * 2)),
				m = material,
			})
		elseif rec.shape == "wedge" then
			table.insert(scene.terrain, { k = "wedge", cf = cf12(a[1]), s = v3(a[2]), m = material })
		elseif rec.shape == "region" then
			local region = a[1]
			table.insert(scene.terrain, { k = "block", cf = cf12(region.CFrame), s = v3(region.Size), m = material })
		end
	end
	local terrainInst = ws:FindFirstChildOfClass("Terrain")
	if terrainInst then
		scene.water = {
			color = rgb(get(terrainInst, "WaterColor", roblox.Color3.fromRGB(12, 84, 92))),
			transparency = round(get(terrainInst, "WaterTransparency", 0.3), 3),
			reflectance = round(get(terrainInst, "WaterReflectance", 1), 3),
		}
	end
	-- Characters, so a view can stand where the player stands.
	scene.avatars = {}
	for _, m in ws:GetChildren() do
		if m:IsA("Model") and m:FindFirstChildOfClass("Humanoid") then
			local root = m:FindFirstChild("HumanoidRootPart") or m:FindFirstChild("Head")
			if root and root:IsA("BasePart") then
				table.insert(scene.avatars, { name = m.Name, cf = cf12(root.CFrame) })
			end
		end
	end
	scene.terrainColors = {}
	for name, color in options.terrainColors or {} do
		scene.terrainColors[name] = rgb(color)
	end

	-- Lighting
	local function c3(prop, default)
		return rgb(get(lighting, prop, default))
	end
	scene.lighting = {
		clock = round(get(lighting, "ClockTime", 14), 3),
		latitude = round(get(lighting, "GeographicLatitude", 41.733), 3),
		brightness = round(get(lighting, "Brightness", 2), 3),
		ambient = c3("Ambient", roblox.Color3.fromRGB(70, 70, 70)),
		outdoor = c3("OutdoorAmbient", roblox.Color3.fromRGB(70, 70, 70)),
		shiftTop = c3("ColorShift_Top", roblox.Color3.new(0, 0, 0)),
		shiftBottom = c3("ColorShift_Bottom", roblox.Color3.new(0, 0, 0)),
		diffuse = round(get(lighting, "EnvironmentDiffuseScale", 0), 3),
		specular = round(get(lighting, "EnvironmentSpecularScale", 0), 3),
		exposure = round(get(lighting, "ExposureCompensation", 0), 3),
		shadows = get(lighting, "GlobalShadows", true),
		softness = round(get(lighting, "ShadowSoftness", 0.2), 3),
		fogColor = c3("FogColor", roblox.Color3.fromRGB(192, 192, 192)),
		fogStart = round(get(lighting, "FogStart", 0), 1),
		fogEnd = round(math.min(get(lighting, "FogEnd", 100000), 100000), 1),
		technology = enumName(get(lighting, "Technology", nil), "Future"),
	}
	local effects = {}
	for _, d in lighting:GetChildren() do
		if d:IsA("Atmosphere") then
			scene.atmosphere = {
				density = round(get(d, "Density", 0.395), 3),
				offset = round(get(d, "Offset", 0), 3),
				color = rgb(get(d, "Color", roblox.Color3.fromRGB(199, 199, 199))),
				decay = rgb(get(d, "Decay", roblox.Color3.fromRGB(106, 112, 125))),
				glare = round(get(d, "Glare", 0), 3),
				haze = round(get(d, "Haze", 0), 3),
			}
		elseif d:IsA("Sky") then
			local faces = {}
			local painted = 0
			for key, prop in { ft = "Front", bk = "Back", lf = "Left", rt = "Right", up = "Up", dn = "Down" } do
				faces[key] = addImage(get(d, "Skybox" .. prop .. "Content", nil))
				if faces[key] then
					painted += 1
				end
			end
			scene.sky = {
				celestial = get(d, "CelestialBodiesShown", true),
				stars = get(d, "StarCount", 3000),
				sunSize = get(d, "SunAngularSize", 21),
				custom = painted > 0 or get(d, "SkyboxFt", "") ~= "",
				faces = if painted == 6 then faces else nil,
			}
		elseif d:IsA("BloomEffect") and get(d, "Enabled", true) then
			effects.bloom = {
				intensity = round(get(d, "Intensity", 1), 3),
				size = round(get(d, "Size", 24), 3),
				threshold = round(get(d, "Threshold", 2), 3),
			}
		elseif d:IsA("ColorCorrectionEffect") and get(d, "Enabled", true) then
			effects.color = {
				brightness = round(get(d, "Brightness", 0), 3),
				contrast = round(get(d, "Contrast", 0), 3),
				saturation = round(get(d, "Saturation", 0), 3),
				tint = rgb(get(d, "TintColor", roblox.Color3.new(1, 1, 1))),
			}
		elseif d:IsA("SunRaysEffect") and get(d, "Enabled", true) then
			effects.sunRays = { intensity = round(get(d, "Intensity", 0.25), 3) }
		elseif d:IsA("BlurEffect") and get(d, "Enabled", true) then
			effects.blur = { size = round(get(d, "Size", 24), 3) }
		elseif d:IsA("DepthOfFieldEffect") and get(d, "Enabled", true) then
			effects.dof = {
				focus = round(get(d, "FocusDistance", 0.05), 3),
				radius = round(get(d, "InFocusRadius", 10), 3),
				far = round(get(d, "FarIntensity", 0.75), 3),
				near = round(get(d, "NearIntensity", 0.75), 3),
			}
		end
	end
	scene.effects = effects

	local cam = get(ws, "CurrentCamera", nil)
	if cam then
		scene.camera = { cf = cf12(cam.CFrame), fov = round(get(cam, "FieldOfView", 70), 3) }
	end
	return scene
end

return Scene
