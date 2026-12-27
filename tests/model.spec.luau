--!nocheck
-- A model spec written to .rbxm and read back must be the same model.
local roblox = require("@lune/roblox")
local Model = require("../lune/ModelIO")
local T = require("./t")

local TILTED = { 3, 4, -5, 0, 0, 1, 0.6, 0.8, 0, -0.8, 0.6, 0 }

local function sample()
	return {
		class = "Model",
		name = "Hut",
		pivot = { 1, 0, 2 },
		children = {
			{
				class = "Folder",
				name = "Bits",
				children = {
					{
						class = "WedgePart",
						name = "Slope",
						size = { 2, 3, 4 },
						cf = TILTED,
						color = { 10, 20, 30 },
						material = "Slate",
					},
					{
						class = "CornerWedgePart",
						name = "Corner",
						size = { 1, 1, 1 },
						cf = TILTED,
						color = { 200, 100, 50 },
						material = "LeafyGrass",
					},
				},
			},
			{
				class = "Part",
				name = "Floor",
				size = { 20, 1, 20 },
				cf = { 0, 0.5, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1 },
				color = { 120, 90, 60 },
				material = "Wood",
			},
			{
				class = "Part",
				name = "Lantern",
				shape = "Cylinder",
				size = { 1, 2, 2 },
				cf = { 0, 9, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1 },
				color = { 255, 217, 160 },
				material = "Neon",
				transparency = 0.25,
				reflectance = 0.1,
				castShadow = false,
				text = { value = "Hill Road", face = "Left", color = { 244, 234, 214 } },
				children = {
					{
						class = "PointLight",
						name = "Light",
						color = { 255, 200, 120 },
						range = 18,
						brightness = 1.5,
						shadows = false,
					},
					{
						class = "SurfaceLight",
						name = "Wash",
						color = { 255, 255, 255 },
						range = 9,
						brightness = 1,
						angle = 110,
						face = "Bottom",
						shadows = true,
					},
				},
			},
		},
	}
end

local function same(a, b, path)
	if type(a) == "table" then
		T.eq(type(b), "table", path)
		for k, v in a do
			same(v, b[k], path .. "." .. tostring(k))
		end
	elseif type(a) == "number" then
		T.near(b, a, 1e-3, path)
	else
		T.eq(b, a, path)
	end
end

T.test("a model spec survives being written to .rbxm and read back", function()
	local bytes = roblox.serializeModel({ Model.toInstance(sample()) })
	local found = roblox.deserializeModel(bytes)
	T.eq(#found, 1, "one model at the top")
	local back = Model.toSpec(found[1])
	same(sample(), back, "Hut")
	T.eq(back.primary, "Floor", "the primary part is the big low one")
	local function anchored(node)
		if node.size then
			T.eq(node.anchored, true, node.name .. " anchored")
		end
		for _, c in node.children or {} do
			anchored(c)
		end
	end
	anchored(back)
end)

return T
