--!nocheck
-- lune run lune/model write <spec.json> <model.rbxm>   a model spec (see app/spec.js) as a Roblox model file
-- lune run lune/model read <model.rbxm> <spec.json>    the same file back as a spec, to check nothing was lost
local fs = require("@lune/fs")
local process = require("@lune/process")
local roblox = require("@lune/roblox")
local serde = require("@lune/serde")
local Model = require("./ModelIO")

local verb, input, output = process.args[1], process.args[2], process.args[3]
if verb == "write" and output then
	local root = Model.toInstance(serde.decode("json", fs.readFile(input)))
	fs.writeFile(output, roblox.serializeModel({ root }))
elseif verb == "read" and output then
	local found = roblox.deserializeModel(fs.readFile(input))
	fs.writeFile(output, serde.encode("json", Model.toSpec(found[1])))
else
	print("usage: lune run lune/model write|read <input> <output>")
	process.exit(2)
end
