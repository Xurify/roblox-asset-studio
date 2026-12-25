--!nocheck
-- Play mode: a place built in Lune, with scripts that use the engine features games lean on.
local roblox = require("@lune/roblox")
local Engine = require("../lune/engine/Engine")
local Scene = require("../lune/Scene")
local T = require("./t")

local function place(scripts: { [string]: { class: string, parent: string, source: string } })
	local game = roblox.Instance.new("DataModel")
	for name, def in scripts do
		local s = roblox.Instance.new(def.class)
		s.Name = name
		s.Source = def.source
		local parent = game:GetService(def.parent)
		if def.parent == "StarterPlayer" then
			parent = parent:FindFirstChild("StarterPlayerScripts") or roblox.Instance.new("StarterPlayerScripts")
			parent.Parent = game:GetService("StarterPlayer")
		end
		s.Parent = parent
	end
	return game
end

local function partNamed(scene, name)
	for _, p in scene.parts do
		if p.n == name then
			return p
		end
	end
	return nil
end

T.test("server scripts build parts, require modules and wait on the simulated clock", function()
	local game = place({
		Shapes = {
			class = "ModuleScript",
			parent = "ReplicatedStorage",
			source = [[
				local M = {}
				function M.block(name, pos)
					local p = Instance.new("Part")
					p.Name = name
					p.Anchored = true
					p.Size = Vector3.new(4, 1, 4)
					p.Position = pos
					p.Parent = workspace
					return p
				end
				return M
			]],
		},
		Main = {
			class = "Script",
			parent = "ServerScriptService",
			source = [[
				local Shapes = require(game:GetService("ReplicatedStorage"):WaitForChild("Shapes"))
				Shapes.block("First", Vector3.new(0, 5, 0))
				task.wait(3)
				Shapes.block("Later", Vector3.new(10, 5, 0))
				workspace:SetAttribute("Waited", os.clock())
			]],
		},
	})
	local run = Engine.run(game, { seconds = 5, client = false })
	T.eq(#run.errors, 0, run.errors[1] and run.errors[1].message)
	local scene = Scene.build(game, {})
	T.ok(partNamed(scene, "First"), "first part exists")
	T.ok(partNamed(scene, "Later"), "part made after task.wait(3) exists")
	T.near(partNamed(scene, "Later").cf[1], 10, 1e-3, "Position setter moved the part")
	T.near(game:GetService("Workspace"):GetAttribute("Waited"), 3, 0.05, "os.clock follows the simulated clock")
end)

T.test("signals: ChildAdded, attributes, bindables, tags and tweens fire", function()
	local game = place({
		Main = {
			class = "Script",
			parent = "ServerScriptService",
			source = [[
				local CollectionService = game:GetService("CollectionService")
				local TweenService = game:GetService("TweenService")
				local hits = {}
				workspace.ChildAdded:Connect(function(c) hits.child = c.Name end)
				workspace:GetAttributeChangedSignal("Phase"):Connect(function() hits.attr = workspace:GetAttribute("Phase") end)
				CollectionService:GetInstanceAddedSignal("Lamp"):Connect(function(i) hits.tag = i.Name end)
				local be = Instance.new("BindableEvent")
				be.Event:Connect(function(x) hits.bindable = x end)
				local p = Instance.new("Part")
				p.Name = "Watched"
				p.Parent = workspace
				workspace:SetAttribute("Phase", "go")
				CollectionService:AddTag(p, "Lamp")
				be:Fire(42)
				local t = TweenService:Create(p, TweenInfo.new(1), { Position = Vector3.new(0, 20, 0) })
				t:Play()
				t.Completed:Wait()
				workspace:SetAttribute("Result", string.format("%s|%s|%s|%s|%d", hits.child, hits.attr, hits.tag, tostring(hits.bindable), p.Position.Y))
			]],
		},
	})
	local run = Engine.run(game, { seconds = 3, client = false })
	T.eq(#run.errors, 0, run.errors[1] and run.errors[1].message)
	T.eq(game:GetService("Workspace"):GetAttribute("Result"), "Watched|go|Watched|42|20")
end)

T.test("models pivot, and EditableMesh parts keep their mesh through Clone", function()
	local game = place({
		Main = {
			class = "Script",
			parent = "ServerScriptService",
			source = [[
				local model = Instance.new("Model")
				model.Name = "Hut"
				for i = 1, 2 do
					local p = Instance.new("Part")
					p.Name = "Wall" .. i
					p.Size = Vector3.new(2, 2, 2)
					p.CFrame = CFrame.new(i * 4, 1, 0)
					p.Parent = model
				end
				model.Parent = workspace
				model:PivotTo(CFrame.new(100, 0, 0))
				local em = game:GetService("AssetService"):CreateEditableMesh()
				local a, b, c = em:AddVertex(Vector3.new(0, 0, 0)), em:AddVertex(Vector3.new(4, 0, 0)), em:AddVertex(Vector3.new(0, 2, 0))
				local face = em:AddTriangle(a, b, c)
				local red = em:AddColor(Color3.new(1, 0, 0), 1)
				em:SetFaceColors(face, { red, red, red })
				local mp = game:GetService("AssetService"):CreateMeshPartAsync(Content.fromObject(em))
				local copy = mp:Clone()
				copy.Name = "Tri"
				copy.Parent = workspace
				workspace.Terrain:FillBlock(CFrame.new(0, -10, 0), Vector3.new(64, 4, 64), Enum.Material.Grass)
			]],
		},
	})
	local run = Engine.run(game, { seconds = 1, client = false })
	T.eq(#run.errors, 0, run.errors[1] and run.errors[1].message)
	local scene = Scene.build(game, {
		meshOf = run.meshOf,
		terrain = run.terrain,
		meshFromContent = function(content)
			local obj = Engine.objectOf(content)
			return obj and obj.__mesh and obj:bake()
		end,
	})
	T.near(partNamed(scene, "Wall1").cf[1], 98, 1e-3, "model moved so its middle sits on the pivot")
	local tri = partNamed(scene, "Tri")
	T.eq(tri.k, "mesh", "the clone is still a mesh")
	T.eq(#scene.meshes, 1)
	T.near(scene.meshes[1].c[1], 1, 1e-3, "vertex colour kept")
	T.eq(#scene.terrain, 1)
	T.eq(scene.terrain[1].m, "Grass")
end)

T.test("client scripts run with LocalPlayer and see the server's world", function()
	local game = place({
		Main = {
			class = "Script",
			parent = "ServerScriptService",
			source = [[
				local p = Instance.new("SpawnLocation")
				p.Anchored = true
				p.Size = Vector3.new(12, 1, 12)
				p.Position = Vector3.new(0, 0, 0)
				p.Parent = workspace
				local re = Instance.new("RemoteEvent")
				re.Name = "Hello"
				re.Parent = game:GetService("ReplicatedStorage")
				game:GetService("Players").PlayerAdded:Connect(function(player)
					task.wait(1)
					re:FireClient(player, "lamp")
				end)
			]],
		},
		Client = {
			class = "LocalScript",
			parent = "StarterPlayer",
			source = [[
				local player = game:GetService("Players").LocalPlayer
				assert(player, "no LocalPlayer")
				assert(game:GetService("RunService"):IsClient(), "not on the client")
				game:GetService("ReplicatedStorage"):WaitForChild("Hello", 5).OnClientEvent:Connect(function(what)
					local p = Instance.new("Part")
					p.Name = "ClientOnly_" .. what
					p.Parent = workspace
				end)
			]],
		},
	})
	local run = Engine.run(game, { seconds = 4 })
	T.eq(#run.errors, 0, run.errors[1] and run.errors[1].message)
	local scene = Scene.build(game, {})
	T.ok(partNamed(scene, "ClientOnly_lamp"), "client built a part after the server's remote")
	T.eq(#scene.avatars, 1, "the player's character spawned")
	T.near(scene.avatars[1].cf[2], 3.5, 0.6, "character stands on the spawn")
end)

T.test("remote messages wait for a listener, painted images reach the scene, stuck loops are named", function()
	local game = place({
		Main = {
			class = "Script",
			parent = "ServerScriptService",
			source = [[
				local re = Instance.new("RemoteEvent")
				re.Name = "Tell"
				re.Parent = game:GetService("ReplicatedStorage")
				game:GetService("Players").PlayerAdded:Connect(function(player)
					re:FireClient(player, "early")
				end)
			]],
		},
		Client = {
			class = "LocalScript",
			parent = "StarterPlayer",
			source = [[
				local AssetService = game:GetService("AssetService")
				task.wait(0.5) -- the server already spoke
				game:GetService("ReplicatedStorage"):WaitForChild("Tell", 5).OnClientEvent:Connect(function(what)
					local p = Instance.new("Part")
					p.Name = "Heard_" .. what
					p.Parent = workspace
				end)
				local function paint(r, g, b)
					local buf = buffer.create(2 * 2 * 4)
					for i = 0, 3 do
						buffer.writeu8(buf, i * 4, r)
						buffer.writeu8(buf, i * 4 + 1, g)
						buffer.writeu8(buf, i * 4 + 2, b)
						buffer.writeu8(buf, i * 4 + 3, 255)
					end
					local img = AssetService:CreateEditableImage({ Size = Vector2.new(2, 2) })
					img:WritePixelsBuffer(Vector2.zero, Vector2.new(2, 2), buf)
					return img
				end
				local red = paint(255, 0, 0)
				red:DrawRectangle(Vector2.new(1, 1), Vector2.new(1, 1), Color3.new(0, 0, 1), 0, Enum.ImageCombineType.Overwrite)
				local wall = Instance.new("Part")
				wall.Name = "Wall"
				wall.Size = Vector3.new(8, 8, 1)
				local d = Instance.new("Decal")
				d.Face = Enum.NormalId.Front
				d.ColorMapContent = Content.fromObject(red)
				d.Parent = wall
				wall.Parent = workspace
				local sky = Instance.new("Sky")
				for _, face in { "Front", "Back", "Left", "Right", "Up", "Down" } do
					sky["Skybox" .. face .. "Content"] = Content.fromObject(paint(0, 0, 40))
				end
				sky.Parent = game:GetService("Lighting")
				while not workspace:GetAttribute("Never") do
					task.wait()
				end
			]],
		},
	})
	local run = Engine.run(game, { seconds = 4 })
	T.eq(#run.errors, 0, run.errors[1] and run.errors[1].message)
	local scene = Scene.build(game, {
		imageFromContent = function(content)
			local obj = Engine.objectOf(content)
			return obj and obj.__image and obj
		end,
	})
	T.ok(partNamed(scene, "Heard_early"), "the message sent before the client listened still arrived")
	local wall = partNamed(scene, "Wall")
	T.ok(wall.decals and wall.decals[1], "decal kept")
	local img = scene.images[wall.decals[1].tex + 1]
	T.eq(buffer.readu8(img.buf, 0), 255, "top-left pixel is red")
	T.eq(buffer.readu8(img.buf, 3 * 4 + 2), 255, "bottom-right pixel was painted blue")
	T.ok(scene.sky.faces and scene.sky.faces.up, "all six sky faces painted")
	local named = false
	for _, t in run.stuck do
		if string.find(t.who, "Client", 1, true) and string.find(t.where, "Client", 1, true) then
			named = true
		end
	end
	T.ok(named, "the endless wait loop is reported with its script and line")
end)

T.test("--press and --click reach UserInputService, ContextActionService, InputActions and buttons", function()
	local game = place({
		Client = {
			class = "LocalScript",
			parent = "StarterPlayer",
			source = [[
				local made = {}
				local function mark(name)
					if made[name] then return end
					made[name] = true
					local p = Instance.new("Part")
					p.Name = name
					p.Parent = workspace
				end
				game:GetService("UserInputService").InputBegan:Connect(function(input)
					if input.KeyCode == Enum.KeyCode.E then mark("FromUIS") end
				end)
				game:GetService("ContextActionService"):BindAction("Jump", function(_, state)
					if state == Enum.UserInputState.Begin then mark("FromCAS") end
				end, false, Enum.KeyCode.E)
				local ctx = Instance.new("InputContext")
				local action = Instance.new("InputAction")
				action.Name = "Use"
				action.Parent = ctx
				local binding = Instance.new("InputBinding")
				binding.KeyCode = Enum.KeyCode.E
				binding.Parent = action
				ctx.Parent = game:GetService("Players").LocalPlayer.PlayerGui
				action.Pressed:Connect(function() mark("FromAction") end)
				local gui = Instance.new("ScreenGui")
				local button = Instance.new("TextButton")
				button.Text = "Play"
				button.Parent = gui
				gui.Parent = game:GetService("Players").LocalPlayer.PlayerGui
				button.Activated:Connect(function() mark("FromButton") end)
			]],
		},
	})
	local run = Engine.run(game, {
		seconds = 4,
		inputs = { { kind = "press", value = "E", at = 2 }, { kind = "click", value = "play", at = 3 } },
	})
	T.eq(#run.errors, 0, run.errors[1] and run.errors[1].message)
	local scene = Scene.build(game, {})
	for _, name in { "FromUIS", "FromCAS", "FromAction", "FromButton" } do
		T.ok(partNamed(scene, name), name)
	end
end)

T.test("errors are caught per script and named", function()
	local game = place({
		Bad = { class = "Script", parent = "ServerScriptService", source = "error('boom')" },
		Good = {
			class = "Script",
			parent = "ServerScriptService",
			source = "local p = Instance.new('Part') p.Name = 'StillHere' p.Parent = workspace",
		},
	})
	local run = Engine.run(game, { seconds = 1, client = false })
	T.eq(#run.errors, 1)
	T.ok(string.find(run.errors[1].where, "Bad", 1, true), "error names its script")
	T.ok(partNamed(Scene.build(game, {}), "StillHere"), "other scripts keep running")
end)

return T
