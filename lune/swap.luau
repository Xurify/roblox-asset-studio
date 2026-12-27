--!nocheck
-- lune run lune/swap <place.rbxl> <swap.json> <out.rbxl>
-- A copy of a place with some of its parts taken out and models put in. swap.json is { gone: [number], models: [spec] };
-- a number is a place in Workspace:GetDescendants(), as lune/export writes it.
local fs = require("@lune/fs")
local process = require("@lune/process")
local roblox = require("@lune/roblox")
local serde = require("@lune/serde")
local Model = require("./ModelIO")

local input, swap, output = process.args[1], process.args[2], process.args[3]
if not output then
	print("usage: lune run lune/swap <place.rbxl> <swap.json> <out.rbxl>")
	process.exit(2)
end
local game = roblox.deserializePlace(fs.readFile(input))
local ws = game:GetService("Workspace")
local job = serde.decode("json", fs.readFile(swap))
local all = ws:GetDescendants()
for _, number in job.gone do
	local inst = all[number]
	assert(inst, "the place has no thing number " .. tostring(number))
	-- It may have gone already, together with the model it was in.
	if inst.Parent then
		inst:Destroy()
	end
end
for _, spec in job.models do
	Model.toInstance(spec).Parent = ws
end
local xml = string.match(string.lower(output), "%.rbxlx$") ~= nil
fs.writeFile(output, roblox.serializePlace(game, xml))
