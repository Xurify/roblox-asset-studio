--!nocheck
-- lune run tests/make-fixture <out.rbxl>: a small village for the render smoke test.
local fs = require("@lune/fs")
local process = require("@lune/process")
local roblox = require("@lune/roblox")
local Instance, Vector3, CFrame, Color3, Enum =
	roblox.Instance, roblox.Vector3, roblox.CFrame, roblox.Color3, roblox.Enum

local game = Instance.new("DataModel")
local ws = game:GetService("Workspace")
local function part(size, cf, color, material, shape)
	local p = Instance.new("Part")
	p.Size = size
	p.CFrame = cf
	p.Color = color
	p.Material = material or Enum.Material.Plastic
	if shape then
		p.Shape = shape
	end
	p.Anchored = true
	p.Parent = ws
	return p
end
part(Vector3.new(200, 2, 200), CFrame.new(0, -1, 0), Color3.fromRGB(96, 140, 70), Enum.Material.Grass)
for i = 0, 4 do
	local x = (i - 2) * 30
	part(Vector3.new(16, 12, 16), CFrame.new(x, 6, 0), Color3.fromRGB(230, 220, 200), Enum.Material.Brick)
	local roof = Instance.new("WedgePart")
	roof.Size = Vector3.new(16, 6, 8)
	roof.CFrame = CFrame.new(x, 15, -4)
	roof.Color = Color3.fromRGB(160, 60, 50)
	roof.Parent = ws
	part(
		Vector3.new(3, 3, 3),
		CFrame.new(x, 1.5, 14),
		Color3.fromRGB(255, 200, 60),
		Enum.Material.Neon,
		Enum.PartType.Ball
	)
end
part(
	Vector3.new(2, 20, 2),
	CFrame.new(0, 10, 40) * CFrame.Angles(0, 0, math.rad(90)),
	Color3.fromRGB(90, 70, 50),
	Enum.Material.Wood,
	Enum.PartType.Cylinder
)
game:GetService("Lighting").ClockTime = 15
fs.writeFile(process.args[1], roblox.serializePlace(game))
