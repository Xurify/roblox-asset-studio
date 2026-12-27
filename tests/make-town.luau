--!nocheck
-- lune run tests/make-town <out.rbxl>: a street with things to redesign, and things a redesign must leave alone.
local fs = require("@lune/fs")
local process = require("@lune/process")
local roblox = require("@lune/roblox")
local Instance, Vector3, CFrame, Color3, Enum =
	roblox.Instance, roblox.Vector3, roblox.CFrame, roblox.Color3, roblox.Enum

local game = Instance.new("DataModel")
local ws = game:GetService("Workspace")
local function group(class, name, parent)
	local g = Instance.new(class)
	g.Name = name
	g.Parent = parent
	return g
end
local function part(name, size, at, color, material, parent)
	local p = Instance.new("Part")
	p.Name = name
	p.Size = Vector3.new(table.unpack(size))
	p.CFrame = CFrame.new(table.unpack(at))
	p.Color = Color3.fromRGB(table.unpack(color))
	p.Material = material
	p.Anchored = true
	p.Parent = parent
	return p
end
local M = Enum.Material
local town = group("Folder", "Town", ws)
part("Ground", { 240, 2, 240 }, { 0, 4, 0 }, { 96, 140, 70 }, M.Grass, town)
part("Road", { 240, 0.2, 18 }, { 0, 5.1, -30 }, { 90, 90, 95 }, M.Asphalt, town)
for i, x in { -40, 0, 40 } do
	local shop = group("Model", if i == 2 then "Shop" else "House", town)
	part("Walls", { 18, 11, 14 }, { x, 10.5, 0 }, { 226, 214, 190 }, M.Brick, shop)
	part("Roof", { 20, 1.5, 16 }, { x, 16.75, 0 }, { 150, 66, 52 }, M.Slate, shop)
	part("Door", { 4, 7, 0.4 }, { x, 8.5, -7.1 }, { 70, 92, 84 }, M.Wood, shop)
end
for _, x in { -12, 12 } do
	part("Lamp", { 0.6, 9, 0.6 }, { x, 9.5, -12 }, { 50, 50, 55 }, M.Metal, town)
end
local kiosk = group("Model", "Kiosk", town)
part("Box", { 4, 6, 4 }, { 8, 8, -14 }, { 200, 160, 60 }, M.Wood, kiosk)
group("Script", "Sell", kiosk).Source = "print('sold')"
local wall = part("Wall", { 6, 6, 1 }, { 0, 8, 9 }, { 255, 255, 255 }, M.Plastic, town)
wall.Transparency = 1
local zone = part("Zone", { 6, 6, 6 }, { 0, 8, -10 }, { 255, 255, 255 }, M.Plastic, town)
zone.Transparency = 1
zone.CanCollide = false
game:GetService("Lighting").ClockTime = 15
fs.writeFile(process.args[1], roblox.serializePlace(game))
