--!nocheck
-- Static export: a saved place with every shape, a light, a sign and lighting settings.
local fs = require("@lune/fs")
local roblox = require("@lune/roblox")
local Scene = require("../lune/Scene")
local T = require("./t")

local Instance, Vector3, CFrame, Color3, Enum =
	roblox.Instance, roblox.Vector3, roblox.CFrame, roblox.Color3, roblox.Enum

local function fixture()
	local game = Instance.new("DataModel")
	local ws = game:GetService("Workspace")
	local function part(class, name, shape, pos, material)
		local p = Instance.new(class)
		p.Name = name
		if shape then
			p.Shape = shape
		end
		p.Size = Vector3.new(4, 2, 6)
		p.CFrame = CFrame.new(pos) * CFrame.Angles(0, math.rad(30), 0)
		p.Color = Color3.fromRGB(200, 40, 40)
		p.Material = material or Enum.Material.Plastic
		p.Parent = ws
		return p
	end
	part("Part", "Block", Enum.PartType.Block, Vector3.new(0, 1, 0), Enum.Material.Brick)
	part("Part", "Ball", Enum.PartType.Ball, Vector3.new(8, 1, 0))
	part("Part", "Cyl", Enum.PartType.Cylinder, Vector3.new(16, 1, 0))
	part("WedgePart", "Wedge", nil, Vector3.new(24, 1, 0), Enum.Material.Neon)
	part("CornerWedgePart", "Corner", nil, Vector3.new(32, 1, 0))
	local hidden = part("Part", "Hidden", nil, Vector3.new(40, 1, 0))
	hidden.Transparency = 1
	local lamp = part("Part", "Lamp", nil, Vector3.new(0, 10, 0))
	local light = Instance.new("PointLight")
	light.Range = 20
	light.Brightness = 3
	light.Parent = lamp
	local sign = part("Part", "Sign", nil, Vector3.new(0, 20, 0))
	local gui = Instance.new("SurfaceGui")
	gui.Face = Enum.NormalId.Front
	gui.Parent = sign
	local label = Instance.new("TextLabel")
	label.Text = "Welcome"
	label.Parent = gui
	local spawn = Instance.new("SpawnLocation")
	spawn.Size = Vector3.new(6, 1, 6)
	spawn.CFrame = CFrame.new(0, 0, 20)
	spawn.Parent = ws
	local lighting = game:GetService("Lighting")
	lighting.ClockTime = 17.5
	lighting.Brightness = 3
	local atm = Instance.new("Atmosphere")
	atm.Density = 0.4
	atm.Parent = lighting
	local bloom = Instance.new("BloomEffect")
	bloom.Parent = lighting
	return game
end

local function byName(scene, n)
	for _, p in scene.parts do
		if p.n == n then
			return p
		end
	end
	return nil
end

T.test("every shape, material and transform comes through", function()
	local scene = Scene.build(fixture(), {})
	T.eq(byName(scene, "Block").k, "block")
	T.eq(byName(scene, "Block").m, "Brick")
	T.eq(byName(scene, "Ball").k, "ball")
	T.eq(byName(scene, "Cyl").k, "cylinder")
	T.eq(byName(scene, "Wedge").k, "wedge")
	T.eq(byName(scene, "Wedge").m, "Neon")
	T.eq(byName(scene, "Corner").k, "cornerwedge")
	T.eq(byName(scene, "Hidden"), nil, "fully transparent parts are left out")
	local b = byName(scene, "Block")
	T.near(b.cf[4], math.cos(math.rad(30)), 1e-3, "rotation matrix")
	T.near(b.c[1], 200 / 255, 1e-2, "colour")
end)

T.test("lights, signs, spawns and lighting", function()
	local scene = Scene.build(fixture(), {})
	T.eq(#scene.lights, 1)
	T.eq(scene.lights[1].k, "point")
	T.near(scene.lights[1].r, 20, 1e-3)
	T.eq(#scene.texts, 1)
	T.eq(scene.texts[1].text, "Welcome")
	T.eq(#scene.spawns, 1)
	T.near(scene.lighting.clock, 17.5, 1e-3)
	T.near(scene.atmosphere.density, 0.4, 1e-3)
	T.ok(scene.effects.bloom, "bloom effect exported")
end)

T.test("a saved .rbxl round-trips through Lune's serializer", function()
	local bytes = roblox.serializePlace(fixture())
	local path = "tests/.fixture.rbxl"
	fs.writeFile(path, bytes)
	local scene = Scene.build(roblox.deserializePlace(fs.readFile(path)), {})
	fs.removeFile(path)
	T.eq(scene.stats.parts, 8, "eight visible parts (the hidden one is skipped)")
end)

return T
