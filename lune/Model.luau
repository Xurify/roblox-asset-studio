--!nocheck
-- Model spec <-> Roblox instances. The spec's shape is described in app/spec.js.
local roblox = require("@lune/roblox")
local Instance, CFrame, Color3, Enum, UDim2, Vector2, Vector3 =
	roblox.Instance, roblox.CFrame, roblox.Color3, roblox.Enum, roblox.UDim2, roblox.Vector2, roblox.Vector3

local Model = {}

local PARTS = { Part = true, WedgePart = true, CornerWedgePart = true, TrussPart = true }
local LIGHTS = { PointLight = true, SpotLight = true, SurfaceLight = true }

local function color(c)
	return Color3.fromRGB(math.round(c[1]), math.round(c[2]), math.round(c[3]))
end

local function lettering(part, text)
	local gui = Instance.new("SurfaceGui")
	gui.Name = "Lettering"
	gui.Face = Enum.NormalId[text.face]
	gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud
	gui.PixelsPerStud = 60
	gui.LightInfluence = 1
	local label = Instance.new("TextLabel")
	label.Name = "Text"
	label.BackgroundTransparency = 1
	label.AnchorPoint = Vector2.new(0.5, 0.5)
	label.Position = UDim2.new(0.5, 0, 0.5, 0)
	label.Size = UDim2.new(0.92, 0, 0.7, 0)
	label.FontFace = roblox.Font.new("rbxasset://fonts/families/BuilderSans.json", Enum.FontWeight.Bold)
	label.TextScaled = true
	label.TextColor3 = color(text.color)
	label.Text = text.value
	label.Parent = gui
	gui.Parent = part
end

local function make(node)
	local inst = Instance.new(node.class)
	inst.Name = node.name or node.class
	if PARTS[node.class] then
		inst.Size = Vector3.new(node.size[1], node.size[2], node.size[3])
		inst.CFrame = CFrame.new(table.unpack(node.cf))
		inst.Color = color(node.color)
		inst.Material = Enum.Material[node.material]
		inst.Transparency = node.transparency or 0
		inst.Reflectance = node.reflectance or 0
		inst.Anchored = node.anchored ~= false
		inst.CastShadow = node.castShadow ~= false
		inst.TopSurface = Enum.SurfaceType.Smooth
		inst.BottomSurface = Enum.SurfaceType.Smooth
		if node.shape and node.class == "Part" then
			inst.Shape = Enum.PartType[node.shape]
		end
		if node.text then
			lettering(inst, node.text)
		end
	elseif LIGHTS[node.class] then
		inst.Color = color(node.color)
		inst.Brightness = node.brightness
		inst.Range = node.range
		inst.Shadows = node.shadows == true
		inst.Enabled = true
		if node.class ~= "PointLight" then
			inst.Angle = node.angle or 90
			inst.Face = Enum.NormalId[node.face or "Front"]
		end
	end
	for _, child in node.children or {} do
		make(child).Parent = inst
	end
	return inst
end

-- The biggest part near the ground: what a player would grab the model by.
local function rootPart(model)
	local best, score = nil, -math.huge
	for _, d in model:GetDescendants() do
		if d:IsA("BasePart") then
			local s = d.Size.X * d.Size.Z - math.abs(d.CFrame.Position.Y) * 2
			if s > score then
				best, score = d, s
			end
		end
	end
	return best
end

function Model.toInstance(spec)
	local root = make(spec)
	assert(root.ClassName == "Model", "the top of a spec must be a Model")
	root.PrimaryPart = rootPart(root)
	-- The pivot is the middle of the footprint at ground level, so the model lands on whatever it's dropped on.
	local pivot = CFrame.new(table.unpack(spec.pivot or { 0, 0, 0 }))
	root.WorldPivotData = pivot
	-- With a primary part, Studio reads the pivot from that part and ignores the model's own.
	if root.PrimaryPart then
		root.PrimaryPart.PivotOffset = root.PrimaryPart.CFrame:Inverse() * pivot
	end
	return root
end

local function rgb(c)
	return { math.round(c.R * 255), math.round(c.G * 255), math.round(c.B * 255) }
end

local function read(inst)
	local node = { class = inst.ClassName, name = inst.Name }
	if PARTS[inst.ClassName] then
		node.size = { inst.Size.X, inst.Size.Y, inst.Size.Z }
		node.cf = { inst.CFrame:GetComponents() }
		node.color = rgb(inst.Color)
		node.material = inst.Material.Name
		node.transparency = inst.Transparency
		node.reflectance = inst.Reflectance
		node.anchored = inst.Anchored
		node.castShadow = inst.CastShadow
		if inst.ClassName == "Part" then
			node.shape = inst.Shape.Name
		end
		local gui = inst:FindFirstChildOfClass("SurfaceGui")
		if gui then
			local label = gui:FindFirstChildOfClass("TextLabel")
			node.text = { value = label.Text, face = gui.Face.Name, color = rgb(label.TextColor3) }
		end
	elseif LIGHTS[inst.ClassName] then
		node.color = rgb(inst.Color)
		node.brightness = inst.Brightness
		node.range = inst.Range
		node.shadows = inst.Shadows
		if inst.ClassName ~= "PointLight" then
			node.angle = inst.Angle
			node.face = inst.Face.Name
		end
	end
	local children = {}
	for _, child in inst:GetChildren() do
		if child.ClassName ~= "SurfaceGui" then
			table.insert(children, read(child))
		end
	end
	if #children > 0 then
		node.children = children
	end
	return node
end

function Model.toSpec(root)
	local spec = read(root)
	local pivot = root.WorldPivotData
	if root.PrimaryPart then
		spec.primary = root.PrimaryPart.Name
		pivot = root.PrimaryPart.CFrame * root.PrimaryPart.PivotOffset
	end
	if pivot then
		spec.pivot = { pivot.X, pivot.Y, pivot.Z }
	end
	return spec
end

return Model
