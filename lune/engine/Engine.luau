--!nocheck
-- A headless stand-in for Roblox's game engine, built on Lune's real Instance library.
-- It runs a place's server and client scripts on a simulated clock, so worlds that are
-- built by code at runtime exist afterwards and can be exported and drawn.
-- What it does not do: physics, rendering, animation, networking. Those calls succeed quietly.

local roblox = require("@lune/roblox")
local luau = require("@lune/luau")
local serde = require("@lune/serde")

local Scheduler = require("./Scheduler")
local Signal = require("./Signal")
local Proxy = require("./Proxy")

local Instance = roblox.Instance
local Vector3, CFrame, Vector2, Color3 = roblox.Vector3, roblox.CFrame, roblox.Vector2, roblox.Color3
local Enum = roblox.Enum

local Engine = {}

local E -- the one running engine; Lune's implementMethod hooks are process-wide

local function safeGet(inst, prop, default)
	local ok, v = pcall(function()
		return inst[prop]
	end)
	if ok and v ~= nil then
		return v
	end
	return default
end
Engine.safeGet = safeGet

local function note(kind: string, key: string)
	local bucket = E.notes[kind]
	if not bucket then
		bucket = {}
		E.notes[kind] = bucket
	end
	bucket[key] = (bucket[key] or 0) + 1
end

--------------------------------------------------------------------------------
-- Signals on instances
--------------------------------------------------------------------------------

local function signalOf(owner: any, name: string)
	local byOwner = E.signals[owner]
	if not byOwner then
		byOwner = {}
		E.signals[owner] = byOwner
	end
	local s = byOwner[name]
	if not s then
		s = Signal.new(name)
		byOwner[name] = s
	end
	return s
end
Engine.signalOf = signalOf

-- An existing signal with somebody listening, or nil. Cheap enough to call on every write.
local function heard(owner, name: string)
	local byOwner = E.signals[owner]
	local s = byOwner and byOwner[name]
	if s and (#s.list > 0 or #s.waiting > 0) then
		return s
	end
	return nil
end

-- Roblox defers signals by default: handlers run after the code that caused them yields or ends.
local function later(s, ...)
	local args = table.pack(...)
	E.sched:defer(function()
		s:Fire(table.unpack(args, 1, args.n))
	end)
end

local function inGame(inst): boolean
	return inst == E.game or inst:IsDescendantOf(E.game)
end

local function fireTags(inst, added: boolean)
	if next(E.tagListeners) == nil then
		return
	end
	local cs = E.game:GetService("CollectionService")
	local function one(i)
		for _, tag in i:GetTags() do
			local s = heard(cs, (if added then "tagadd:" else "tagrem:") .. tag)
			if s then
				later(s, i)
			end
		end
	end
	one(inst)
	for _, d in inst:GetDescendants() do
		one(d)
	end
end

local function onSetParent(inst, newParent)
	if E.destroyed[inst] and newParent ~= nil then
		error(
			string.format(
				"The Parent property of %s is locked, current parent: NULL, new parent %s",
				inst.Name,
				newParent.Name
			),
			0
		)
	end
	local old = inst.Parent
	local wasIn = old ~= nil and inGame(old)
	inst.Parent = newParent
	if old == newParent then
		return
	end
	if old then
		local s = heard(old, "ChildRemoved")
		if s then
			later(s, inst)
		end
		local node = old
		while node do
			local d = heard(node, "DescendantRemoving")
			if d then
				later(d, inst)
			end
			node = node.Parent
		end
	end
	local s = heard(inst, "AncestryChanged")
	if s then
		later(s, inst, newParent)
	end
	if newParent then
		local c = heard(newParent, "ChildAdded")
		if c then
			later(c, inst)
		end
		local node = newParent
		local descendants = nil
		while node do
			local d = heard(node, "DescendantAdded")
			if d then
				later(d, inst)
				descendants = descendants or inst:GetDescendants()
				for _, x in descendants do
					later(d, x)
				end
			end
			node = node.Parent
		end
	end
	local isIn = newParent ~= nil and inGame(newParent)
	if isIn ~= wasIn then
		fireTags(inst, isIn)
	end
end

local function onAfterSet(inst, key: string, value)
	local byOwner = E.signals[inst]
	if not byOwner then
		return
	end
	local p = heard(inst, "prop:" .. key)
	if p then
		later(p)
	end
	local c = heard(inst, "Changed")
	if c then
		if inst:IsA("ValueBase") then
			if key == "Value" then
				later(c, value)
			end
		else
			later(c, key)
		end
	end
end

-- Every event a script may touch. Events with a real source are fired by the engine;
-- the rest exist so `:Connect` works and simply never fire.
local EVENTS = {
	"Changed",
	"Pressed",
	"Released",
	"ChildAdded",
	"ChildRemoved",
	"DescendantAdded",
	"DescendantRemoving",
	"AttributeChanged",
	"AncestryChanged",
	"Destroying",
	"Touched",
	"TouchEnded",
	"Heartbeat",
	"Stepped",
	"RenderStepped",
	"PreRender",
	"PreAnimation",
	"PreSimulation",
	"PostSimulation",
	"PlayerAdded",
	"PlayerRemoving",
	"PlayerMembershipChanged",
	"CharacterAdded",
	"CharacterRemoving",
	"CharacterAppearanceLoaded",
	"Chatted",
	"Idled",
	"Died",
	"Running",
	"Jumping",
	"FreeFalling",
	"StateChanged",
	"HealthChanged",
	"MoveToFinished",
	"Seated",
	"AnimationPlayed",
	"Equipped",
	"Unequipped",
	"Activated",
	"Deactivated",
	"MouseButton1Click",
	"MouseButton1Down",
	"MouseButton1Up",
	"MouseButton2Click",
	"MouseButton2Down",
	"MouseButton2Up",
	"MouseEnter",
	"MouseLeave",
	"MouseMoved",
	"MouseWheelForward",
	"MouseWheelBackward",
	"SelectionGained",
	"SelectionLost",
	"InputBegan",
	"InputChanged",
	"InputEnded",
	"TouchTap",
	"TouchLongPress",
	"TouchPan",
	"TouchPinch",
	"TouchStarted",
	"TouchMoved",
	"TouchSwipe",
	"TouchRotate",
	"JumpRequest",
	"LastInputTypeChanged",
	"GamepadConnected",
	"GamepadDisconnected",
	"WindowFocused",
	"WindowFocusReleased",
	"TextBoxFocused",
	"TextBoxFocusReleased",
	"Focused",
	"FocusLost",
	"ReturnPressedFromOnScreenKeyboard",
	"MenuOpened",
	"MenuClosed",
	"Triggered",
	"TriggerEnded",
	"PromptShown",
	"PromptHidden",
	"PromptTriggered",
	"PromptTriggerEnded",
	"PromptButtonHoldBegan",
	"PromptButtonHoldEnded",
	"Event",
	"OnServerEvent",
	"OnClientEvent",
	"Ended",
	"Played",
	"Paused",
	"Resumed",
	"Loaded",
	"DidLoop",
	"Stopped",
	"KeyframeReached",
	"Close",
	"MessageOut",
	"Button1Down",
	"Button1Up",
	"Button2Down",
	"Button2Up",
	"Move",
	"WheelForward",
	"WheelBackward",
	"Error",
	"ServiceAdded",
	"PromptProductPurchaseFinished",
	"PromptGamePassPurchaseFinished",
	"PromptPurchaseFinished",
	"ThrottleChanged",
	"Fired",
	"OnTeleport",
	"ShutdownRequested",
}

local CALLBACKS = { "OnInvoke", "OnServerInvoke", "OnClientInvoke", "ProcessReceipt" }

local function installEvents()
	for _, name in EVENTS do
		Proxy.prop("Instance", name, function(self)
			return signalOf(self, name)
		end, nil, true)
	end
	for _, name in CALLBACKS do
		Proxy.prop("Instance", name, function(self)
			return E.callbacks[self] and E.callbacks[self][name]
		end, function(self, fn)
			E.callbacks[self] = E.callbacks[self] or {}
			E.callbacks[self][name] = fn
		end)
	end
	Proxy.method("Instance", "GetPropertyChangedSignal", function(self, prop)
		return signalOf(self, "prop:" .. prop)
	end)
	Proxy.method("Instance", "GetAttributeChangedSignal", function(self, key)
		return signalOf(self, "attr:" .. key)
	end)
	Proxy.method("Instance", "SetAttribute", function(self, key, value)
		local old = self:GetAttribute(key)
		self:SetAttribute(key, value)
		if old ~= value then
			local s = heard(self, "attr:" .. key)
			if s then
				later(s)
			end
			local any = heard(self, "AttributeChanged")
			if any then
				later(any, key)
			end
		end
	end)
	-- Roblox keeps a destroyed instance readable and writable and only locks its Parent;
	-- Lune's own Destroy makes every later access fail, so it is not used.
	local function destroy(inst)
		local s = heard(inst, "Destroying")
		if s then
			s:Fire()
		end
		if inst.Parent then
			onSetParent(inst, nil)
		end
		E.destroyed[inst] = true
		E.signals[inst] = nil
		for _, d in inst:GetDescendants() do
			E.destroyed[d] = true
			E.signals[d] = nil
		end
	end
	E.destroy = destroy
	Proxy.method("Instance", "Destroy", destroy)
	Proxy.method("Instance", "Remove", function(self)
		onSetParent(self, nil)
	end)
	Proxy.method("Instance", "ClearAllChildren", function(self)
		for _, c in self:GetChildren() do
			destroy(c)
		end
	end)
	Proxy.hooks.setParent = onSetParent
	Proxy.hooks.afterSet = onAfterSet
	Proxy.hooks.missing = function(cls, key)
		note("default used", cls .. "." .. key)
	end
end

--------------------------------------------------------------------------------
-- Geometry helpers shared by pivots, bounding boxes and raycasts
--------------------------------------------------------------------------------

local function partsOf(root): { any }
	local out = {}
	if root:IsA("BasePart") then
		table.insert(out, root)
	end
	for _, d in root:GetDescendants() do
		if d:IsA("BasePart") then
			table.insert(out, d)
		end
	end
	return out
end

local function boxCorners(cf, size)
	local h = size / 2
	local out = {}
	for _, sx in { -1, 1 } do
		for _, sy in { -1, 1 } do
			for _, sz in { -1, 1 } do
				table.insert(out, cf:PointToWorldSpace(Vector3.new(h.X * sx, h.Y * sy, h.Z * sz)))
			end
		end
	end
	return out
end

local function boundsIn(parts, frame)
	local lo, hi
	for _, p in parts do
		for _, c in boxCorners(p.CFrame, p.Size) do
			local q = frame:PointToObjectSpace(c)
			lo = if lo then lo:Min(q) else q
			hi = if hi then hi:Max(q) else q
		end
	end
	if not lo then
		return frame, Vector3.zero
	end
	local mid = (lo + hi) / 2
	return frame * CFrame.new(mid), hi - lo
end

local function modelPivot(model)
	local set = E.pivots[model]
	if set then
		return set
	end
	local primary = safeGet(model, "PrimaryPart", nil)
	if primary then
		return primary.CFrame * safeGet(primary, "PivotOffset", CFrame.identity)
	end
	local parts = partsOf(model)
	if #parts == 0 then
		return CFrame.identity
	end
	local cf = boundsIn(parts, CFrame.identity)
	return cf
end

local function getPivot(self)
	if self:IsA("BasePart") then
		return self.CFrame * safeGet(self, "PivotOffset", CFrame.identity)
	end
	return modelPivot(self)
end

local function pivotTo(self, target)
	if self:IsA("BasePart") then
		local offset = safeGet(self, "PivotOffset", CFrame.identity)
		local delta = target * (self.CFrame * offset):Inverse()
		for _, p in self:GetDescendants() do
			if p:IsA("BasePart") then
				p.CFrame = delta * p.CFrame
			end
		end
		self.CFrame = target * offset:Inverse()
		return
	end
	local current = modelPivot(self)
	local delta = target * current:Inverse()
	for _, p in partsOf(self) do
		p.CFrame = delta * p.CFrame
	end
	E.pivots[self] = target
end

local function rayBox(origin, dir, cf, size)
	-- Slab test in the box's own space. Returns the distance along dir (dir is not normalised) and the face normal.
	local o = cf:PointToObjectSpace(origin)
	local d = cf:VectorToObjectSpace(dir)
	local h = size / 2
	local tmin, tmax = 0, 1
	local nmin = nil
	for _, axis in { "X", "Y", "Z" } do
		local oa, da, ha = o[axis], d[axis], h[axis]
		if math.abs(da) < 1e-9 then
			if oa < -ha or oa > ha then
				return nil
			end
		else
			local t1, t2 = (-ha - oa) / da, (ha - oa) / da
			local sign = -1
			if t1 > t2 then
				t1, t2 = t2, t1
				sign = 1
			end
			if t1 > tmin then
				tmin = t1
				nmin = Vector3.new(
					if axis == "X" then sign else 0,
					if axis == "Y" then sign else 0,
					if axis == "Z" then sign else 0
				)
			end
			tmax = math.min(tmax, t2)
			if tmin > tmax then
				return nil
			end
		end
	end
	if not nmin then
		return nil -- origin inside the box
	end
	return tmin, cf:VectorToWorldSpace(nmin)
end

local function raycast(origin, dir, params)
	local filter = params and params.FilterDescendantsInstances or {}
	local include = params and params.FilterType == Enum.RaycastFilterType.Include
	local function filtered(p)
		for _, f in filter do
			f = Proxy.unwrap(f)
			if p == f or p:IsDescendantOf(f) then
				return true
			end
		end
		return false
	end
	local best, bestN, bestPart
	for _, p in E.game:GetService("Workspace"):GetDescendants() do
		if p:IsA("BasePart") then
			local pass = safeGet(p, "CanQuery", true)
				and (params == nil or not params.RespectCanCollide or p.CanCollide)
			if pass then
				local f = filtered(p)
				if (include and f) or (not include and not f) then
					local t, n = rayBox(origin, dir, p.CFrame, p.Size)
					if t and (not best or t < best) then
						best, bestN, bestPart = t, n, p
					end
				end
			end
		end
	end
	if not best then
		return nil
	end
	local pos = origin + dir * best
	return setmetatable({
		Instance = Proxy.wrap(bestPart),
		Position = pos,
		Normal = bestN,
		Material = bestPart.Material,
		Distance = (dir * best).Magnitude,
	}, { __type = "RaycastResult" })
end

--------------------------------------------------------------------------------
-- Instance shims: properties and methods Lune does not have
--------------------------------------------------------------------------------

local function installInstanceShims()
	local impl, prop = Proxy.method, Proxy.prop

	impl("Instance", "WaitForChild", function(self, name, timeout)
		local found = self:FindFirstChild(name)
		if found then
			return found
		end
		local limit = E.sched.now + (timeout or math.huge)
		while E.sched.now < limit and E.running do
			E.sched:wait(0)
			found = self:FindFirstChild(name)
			if found then
				return found
			end
		end
		if timeout == nil then
			note("infinite yield", self:GetFullName() .. "." .. name)
		end
		return nil
	end)
	impl("Instance", "GetActor", function()
		return nil
	end)
	impl("Instance", "IsPropertyModified", function()
		return false
	end)
	impl("Instance", "ResetPropertyToDefault", function() end)
	impl("Instance", "GetStyled", function(self, name)
		return safeGet(self, name, nil)
	end)

	-- Pivots and bounds
	impl("PVInstance", "GetPivot", getPivot)
	impl("PVInstance", "PivotTo", pivotTo)
	impl("Model", "SetPrimaryPartCFrame", pivotTo)
	impl("Model", "GetPrimaryPartCFrame", function(self)
		local p = safeGet(self, "PrimaryPart", nil)
		return if p then p.CFrame else modelPivot(self)
	end)
	impl("Model", "TranslateBy", function(self, v)
		pivotTo(self, CFrame.new(v) * modelPivot(self))
	end)
	impl("Model", "MoveTo", function(self, v)
		local p = modelPivot(self)
		pivotTo(self, p - p.Position + v)
	end)
	impl("Model", "GetBoundingBox", function(self)
		local pivot = modelPivot(self)
		return boundsIn(partsOf(self), pivot - pivot.Position)
	end)
	impl("Model", "GetExtentsSize", function(self)
		local _, size = boundsIn(partsOf(self), CFrame.identity)
		return size
	end)
	impl("Model", "GetScale", function(self)
		return E.scales[self] or 1
	end)
	impl("Model", "ScaleTo", function(self, s)
		local factor = s / (E.scales[self] or 1)
		local pivot = modelPivot(self)
		for _, p in partsOf(self) do
			local rel = pivot:ToObjectSpace(p.CFrame)
			p.Size = p.Size * factor
			p.CFrame = pivot * (rel - rel.Position + rel.Position * factor)
		end
		for _, d in self:GetDescendants() do
			if d:IsA("SpecialMesh") then
				d.Scale = d.Scale * factor
			end
		end
		E.scales[self] = s
	end)
	impl("Model", "BreakJoints", function() end)
	impl("Model", "MakeJoints", function() end)
	prop("Model", "WorldPivot", function(self)
		return modelPivot(self)
	end, function(self, cf)
		E.pivots[self] = cf
	end)

	-- Derived BasePart properties
	prop("BasePart", "Position", function(self)
		return self.CFrame.Position
	end, function(self, v)
		local cf = self.CFrame
		self.CFrame = cf - cf.Position + v
	end)
	prop("BasePart", "Orientation", function(self)
		local x, y, z = self.CFrame:ToOrientation()
		return Vector3.new(math.deg(x), math.deg(y), math.deg(z))
	end, function(self, v)
		self.CFrame = CFrame.new(self.CFrame.Position)
			* CFrame.fromOrientation(math.rad(v.X), math.rad(v.Y), math.rad(v.Z))
	end)
	prop("BasePart", "Rotation", function(self)
		local x, y, z = self.CFrame:ToEulerAnglesXYZ()
		return Vector3.new(math.deg(x), math.deg(y), math.deg(z))
	end, function(self, v)
		self.CFrame = CFrame.new(self.CFrame.Position) * CFrame.Angles(math.rad(v.X), math.rad(v.Y), math.rad(v.Z))
	end)
	prop("BasePart", "AssemblyMass", function(self)
		local s = self.Size
		return s.X * s.Y * s.Z * 0.7
	end)
	prop("BasePart", "Mass", function(self)
		local s = self.Size
		return s.X * s.Y * s.Z * 0.7
	end)
	prop("BasePart", "AssemblyRootPart", function(self)
		return self
	end)
	prop("BasePart", "ExtentsCFrame", function(self)
		return self.CFrame
	end)
	prop("BasePart", "ExtentsSize", function(self)
		return self.Size
	end)
	for _, name in { "GetMass" } do
		impl("BasePart", name, function(self)
			local s = self.Size
			return s.X * s.Y * s.Z * 0.7
		end)
	end
	for _, name in
		{
			"ApplyImpulse",
			"ApplyAngularImpulse",
			"ApplyImpulseAtPosition",
			"SetNetworkOwner",
			"SetNetworkOwnershipAuto",
			"BreakJoints",
			"MakeJoints",
		}
	do
		impl("BasePart", name, function() end)
	end
	impl("BasePart", "GetVelocityAtPosition", function()
		return Vector3.zero
	end)
	-- Effects that only matter on screen in motion.
	impl("ParticleEmitter", "Emit", function() end)
	impl("ParticleEmitter", "Clear", function() end)
	impl("Trail", "Clear", function() end)
	impl("Beam", "SetTextureOffset", function() end)
	impl("Explosion", "Hit", function() end)
	impl("Tool", "Activate", function() end)
	impl("Tool", "Deactivate", function() end)
	impl("ClickDetector", "GetMouseIcon", function()
		return ""
	end)
	impl("BasePart", "CanSetNetworkOwnership", function()
		return true
	end)
	impl("BasePart", "GetNetworkOwner", function()
		return nil
	end)
	impl("BasePart", "GetTouchingParts", function()
		return {}
	end)
	impl("BasePart", "GetConnectedParts", function(self)
		return { self }
	end)
	impl("BasePart", "GetJoints", function()
		return {}
	end)
	impl("BasePart", "GetRootPart", function(self)
		return self
	end)
	impl("BasePart", "GetClosestPointOnSurface", function(_, v)
		return v
	end)
	impl("BasePart", "SubtractAsync", function(self)
		note("approximated", "SubtractAsync (union kept as the first part)")
		return self:Clone()
	end)
	impl("BasePart", "UnionAsync", function(self)
		note("approximated", "UnionAsync (union kept as the first part)")
		return self:Clone()
	end)
	impl("BasePart", "IntersectAsync", function(self)
		note("approximated", "IntersectAsync")
		return self:Clone()
	end)
	prop("MeshPart", "MeshSize", function(self)
		local m = E.meshOf[self]
		return if m then m.size else self.Size
	end)
	impl("MeshPart", "ApplyMesh", function(self, other)
		E.meshOf[self] = E.meshOf[other]
		pcall(function()
			self.MeshContent = other.MeshContent
		end)
	end)

	-- Attachments
	prop("Attachment", "WorldCFrame", function(self)
		local parent = self.Parent
		if parent and parent:IsA("BasePart") then
			return parent.CFrame * self.CFrame
		end
		return self.CFrame
	end, function(self, cf)
		local parent = self.Parent
		if parent and parent:IsA("BasePart") then
			self.CFrame = parent.CFrame:ToObjectSpace(cf)
		else
			self.CFrame = cf
		end
	end)
	prop("Attachment", "WorldPosition", function(self)
		return Proxy.get(self, "WorldCFrame").Position
	end, function(self, v)
		local world = Proxy.get(self, "WorldCFrame")
		Proxy.set(self, "WorldCFrame", world - world.Position + v)
	end)
	prop("Attachment", "WorldOrientation", function(self)
		local x, y, z = Proxy.get(self, "WorldCFrame"):ToOrientation()
		return Vector3.new(math.deg(x), math.deg(y), math.deg(z))
	end)
	prop("Attachment", "WorldAxis", function(self)
		return Proxy.get(self, "WorldCFrame").RightVector
	end)
	prop("Attachment", "WorldSecondaryAxis", function(self)
		return Proxy.get(self, "WorldCFrame").UpVector
	end)

	-- Input Action System: actions exist and never fire without a person.
	impl("InputAction", "GetState", function(self)
		local t = safeGet(self, "Type", nil)
		if t and t.Name == "Direction2D" then
			return Vector2.zero
		elseif t and (t.Name == "Direction1D" or t.Name == "ViewportPosition") then
			return 0
		end
		return false
	end)
	impl("InputAction", "Fire", function(self, value)
		signalOf(self, "StateChanged"):Fire(value)
		if value == true then
			signalOf(self, "Pressed"):Fire()
		elseif value == false then
			signalOf(self, "Released"):Fire()
		end
	end)
	prop("Attachment", "Position", function(self)
		return self.CFrame.Position
	end, function(self, v)
		local cf = self.CFrame
		self.CFrame = cf - cf.Position + v
	end)
	prop("Attachment", "Orientation", function(self)
		local x, y, z = self.CFrame:ToOrientation()
		return Vector3.new(math.deg(x), math.deg(y), math.deg(z))
	end, function(self, v)
		self.CFrame = CFrame.new(self.CFrame.Position)
			* CFrame.fromOrientation(math.rad(v.X), math.rad(v.Y), math.rad(v.Z))
	end)
	prop("Attachment", "Axis", function(self)
		return self.CFrame.RightVector
	end, function(self, axis)
		local cf = self.CFrame
		local up = cf.UpVector
		local back = axis:Cross(up)
		if back.Magnitude < 1e-6 then
			up = if math.abs(axis.Y) < 0.9 then Vector3.yAxis else Vector3.xAxis
			back = axis:Cross(up)
		end
		up = back:Cross(axis).Unit
		self.CFrame = CFrame.fromMatrix(cf.Position, axis.Unit, up)
	end)
	prop("Attachment", "SecondaryAxis", function(self)
		return self.CFrame.UpVector
	end, function(self, up)
		local cf = self.CFrame
		local right = cf.RightVector
		self.CFrame = CFrame.fromMatrix(cf.Position, right, up.Unit)
	end)

	-- GUI layout values the engine would compute
	prop("GuiBase2d", "AbsoluteSize", function(self)
		local s = safeGet(self, "Size", nil)
		local parentSize = E.screen
		local parent = self.Parent
		if parent and parent:IsA("GuiObject") then
			parentSize = Proxy.get(parent, "AbsoluteSize")
		end
		if typeof(s) ~= "UDim2" then
			return parentSize
		end
		return Vector2.new(s.X.Scale * parentSize.X + s.X.Offset, s.Y.Scale * parentSize.Y + s.Y.Offset)
	end)
	prop("GuiBase2d", "AbsolutePosition", function()
		return Vector2.zero
	end)
	prop("GuiBase2d", "AbsoluteRotation", function()
		return 0
	end)
	prop("TextLabel", "TextBounds", function(self)
		return Vector2.new(#self.Text * self.TextSize * 0.5, self.TextSize)
	end)
	prop("TextButton", "TextBounds", function(self)
		return Vector2.new(#self.Text * self.TextSize * 0.5, self.TextSize)
	end)
	prop("TextBox", "TextBounds", function(self)
		return Vector2.new(#self.Text * self.TextSize * 0.5, self.TextSize)
	end)
	prop("TextLabel", "TextFits", function()
		return true
	end)
	prop("GuiObject", "GuiState", function()
		return Enum.GuiState.Idle
	end)
	impl("GuiObject", "TweenPosition", function(self, pos)
		self.Position = pos
		return true
	end)
	impl("GuiObject", "TweenSize", function(self, size)
		self.Size = size
		return true
	end)
	impl("GuiObject", "TweenSizeAndPosition", function(self, size, pos)
		self.Size = size
		self.Position = pos
		return true
	end)
	impl("LayerCollector", "GetLayoutNodeTree", function()
		return nil
	end)
	impl("UIGridStyleLayout", "ApplyLayout", function() end)
	prop("UIGridStyleLayout", "AbsoluteContentSize", function()
		return Vector2.new(100, 100)
	end)
	prop("ScrollingFrame", "AbsoluteCanvasSize", function(self)
		return Proxy.get(self, "AbsoluteSize")
	end)
	prop("ScrollingFrame", "AbsoluteWindowSize", function(self)
		return Proxy.get(self, "AbsoluteSize")
	end)
	prop("ScreenGui", "AbsoluteSize", function()
		return E.screen
	end)
	prop("ViewportFrame", "CurrentCamera", function(self)
		return E.vpCameras[self]
	end, function(self, cam)
		E.vpCameras[self] = cam
	end)
	prop("TextBox", "CursorPosition", function()
		return -1
	end)
	impl("TextBox", "CaptureFocus", function() end)
	impl("TextBox", "ReleaseFocus", function() end)
	impl("TextBox", "IsFocused", function()
		return false
	end)

	-- Sound and animation: no audio, no motion, but the calls and signals work.
	for _, name in { "Play", "Stop", "Pause", "Resume" } do
		impl("Sound", name, function(self)
			if name == "Play" then
				E.soundsPlayed[self.Name] = (E.soundsPlayed[self.Name] or 0) + 1
			end
		end)
	end
	prop("Sound", "IsLoaded", function()
		return true
	end)
	prop("Sound", "IsPlaying", function()
		return false
	end)
	prop("Sound", "TimeLength", function()
		return 1
	end)
	prop("Sound", "PlaybackLoudness", function()
		return 0
	end)
	for _, cls in { "AudioPlayer" } do
		for _, name in { "Play", "Stop" } do
			impl(cls, name, function() end)
		end
		prop(cls, "IsReady", function()
			return true
		end)
		prop(cls, "TimeLength", function()
			return 1
		end)
		prop(cls, "IsPlaying", function()
			return false
		end)
	end
	impl("AudioAnalyzer", "GetSpectrum", function()
		return {}
	end)
	prop("AudioAnalyzer", "RmsLevel", function()
		return 0
	end)
	prop("AudioAnalyzer", "PeakLevel", function()
		return 0
	end)
	impl("Instance", "GetConnectedWires", function()
		return {}
	end)
	local function track(anim)
		local t = setmetatable({
			Animation = anim,
			IsPlaying = false,
			Length = 1,
			Speed = 1,
			TimePosition = 0,
			WeightCurrent = 1,
			WeightTarget = 1,
			Looped = false,
			Priority = Enum.AnimationPriority.Core,
			Stopped = Signal.new("Stopped"),
			Ended = Signal.new("Ended"),
			DidLoop = Signal.new("DidLoop"),
			KeyframeReached = Signal.new("KeyframeReached"),
		}, { __type = "Instance" })
		function t:Play()
			self.IsPlaying = true
		end
		function t:Stop()
			self.IsPlaying = false
			self.Stopped:Fire()
		end
		function t:AdjustSpeed(s)
			self.Speed = s
		end
		function t:AdjustWeight(w)
			self.WeightCurrent = w
		end
		function t:GetMarkerReachedSignal()
			return Signal.new("Marker")
		end
		function t:GetTimeOfKeyframe()
			return 0
		end
		function t:SetParameter() end
		function t:GetParameter()
			return nil
		end
		function t:Destroy() end
		function t:IsA(c)
			return c == "AnimationTrack" or c == "Instance"
		end
		return t
	end
	for _, cls in { "Animator", "Humanoid", "AnimationController" } do
		impl(cls, "LoadAnimation", function(_, anim)
			return track(anim)
		end)
		impl(cls, "GetPlayingAnimationTracks", function()
			return {}
		end)
	end
	impl("Animator", "ApplyJointVelocities", function() end)
	impl("Animator", "StepAnimations", function() end)
	impl("Humanoid", "MoveTo", function() end)
	impl("Humanoid", "Move", function() end)
	impl("Humanoid", "ChangeState", function() end)
	impl("Humanoid", "SetStateEnabled", function() end)
	impl("Humanoid", "GetStateEnabled", function()
		return true
	end)
	impl("Humanoid", "GetState", function()
		return Enum.HumanoidStateType.Running
	end)
	impl("Humanoid", "TakeDamage", function(self, n)
		self.Health = math.max(0, self.Health - n)
	end)
	impl("Humanoid", "EquipTool", function() end)
	impl("Humanoid", "UnequipTools", function() end)
	impl("Humanoid", "ApplyDescription", function() end)
	impl("Humanoid", "ApplyDescriptionReset", function() end)
	impl("Humanoid", "GetAppliedDescription", function()
		return Instance.new("HumanoidDescription")
	end)
	impl("Humanoid", "BuildRigFromAttachments", function() end)
	impl("Humanoid", "GetLimb", function()
		return Enum.Limb.Unknown
	end)
	prop("Humanoid", "RootPart", function(self)
		local m = self.Parent
		return m and m:FindFirstChild("HumanoidRootPart")
	end)
	prop("Humanoid", "MoveDirection", function()
		return Vector3.zero
	end)
	prop("Humanoid", "FloorMaterial", function()
		return Enum.Material.Plastic
	end)
	prop("Humanoid", "SeatPart", function()
		return nil
	end)

	-- Remotes and bindables, wired between the two sides
	impl("RemoteEvent", "FireServer", function(self, ...)
		note("remote", "FireServer " .. self.Name .. " " .. tostring((...)))
		local player = E.players[1]
		signalOf(self, "OnServerEvent"):FireQueued(player, ...)
	end)
	impl("RemoteEvent", "FireClient", function(self, _player, ...)
		note("remote", "FireClient " .. self.Name .. " " .. tostring((...)))
		signalOf(self, "OnClientEvent"):FireQueued(...)
	end)
	impl("RemoteEvent", "FireAllClients", function(self, ...)
		note("remote", "FireAllClients " .. self.Name .. " " .. tostring((...)))
		if E.clientStarted then
			signalOf(self, "OnClientEvent"):Fire(...)
		end
	end)
	impl("UnreliableRemoteEvent", "FireServer", function(self, ...)
		signalOf(self, "OnServerEvent"):Fire(E.players[1], ...)
	end)
	impl("UnreliableRemoteEvent", "FireClient", function(self, _, ...)
		if E.clientStarted then
			signalOf(self, "OnClientEvent"):Fire(...)
		end
	end)
	impl("UnreliableRemoteEvent", "FireAllClients", function(self, ...)
		if E.clientStarted then
			signalOf(self, "OnClientEvent"):Fire(...)
		end
	end)
	impl("RemoteFunction", "InvokeServer", function(self, ...)
		local fn = E.callbacks[self] and E.callbacks[self].OnServerInvoke
		if fn then
			return fn(Proxy.wrapAll(E.players[1], ...))
		end
		return nil
	end)
	impl("RemoteFunction", "InvokeClient", function(self, _, ...)
		local fn = E.callbacks[self] and E.callbacks[self].OnClientInvoke
		if fn then
			return fn(Proxy.wrapAll(...))
		end
		return nil
	end)
	impl("BindableEvent", "Fire", function(self, ...)
		signalOf(self, "Event"):Fire(...)
	end)
	impl("BindableFunction", "Invoke", function(self, ...)
		local fn = E.callbacks[self] and E.callbacks[self].OnInvoke
		if fn then
			return fn(Proxy.wrapAll(...))
		end
		return nil
	end)

	-- Players and characters
	impl("Player", "LoadCharacter", function(self)
		E.spawnCharacter(self)
	end)
	impl("Player", "LoadCharacterAsync", function(self)
		E.spawnCharacter(self)
	end)
	impl("Player", "Kick", function() end)
	impl("Player", "GetMouse", function()
		return E.mouse
	end)
	impl("Player", "DistanceFromCharacter", function(self, v)
		local c = self.Character
		local root = c and c:FindFirstChild("HumanoidRootPart")
		return if root then (root.CFrame.Position - v).Magnitude else 0
	end)
	impl("Player", "GetNetworkPing", function()
		return 0.05
	end)
	impl("Player", "IsFriendsWith", function()
		return false
	end)
	impl("Player", "IsInGroup", function()
		return false
	end)
	impl("Player", "GetRankInGroup", function()
		return 0
	end)
	impl("Player", "GetRoleInGroup", function()
		return "Guest"
	end)
	impl("Player", "GetJoinData", function()
		return {}
	end)
	impl("Player", "GetFriendsOnline", function()
		return {}
	end)
	impl("Player", "HasAppearanceLoaded", function()
		return true
	end)
	impl("Player", "RequestStreamAroundAsync", function() end)
	impl("Player", "SetSuperSafeChat", function() end)
	impl("Player", "Move", function() end)
	prop("Player", "PartyId", function()
		return ""
	end)
	prop("Player", "Presence", function()
		return nil
	end)
	prop("Player", "AccountAge", function()
		return 365
	end)
	prop("Player", "LocaleId", function()
		return "en-us"
	end)
	prop("Player", "MembershipType", function()
		return Enum.MembershipType.None
	end)
	prop("Player", "FollowUserId", function()
		return 0
	end)

	-- Cameras
	prop("Camera", "ViewportSize", function()
		return E.screen
	end)
	prop("Camera", "Focus", function(self)
		return self.CFrame
	end, function() end)
	prop("Camera", "CameraSubject", function(self)
		return E.camSubject[self]
	end, function(self, v)
		E.camSubject[self] = v
	end)
	local function project(self, v)
		local cf = self.CFrame
		local rel = cf:PointToObjectSpace(v)
		local fov = math.rad(self.FieldOfView)
		local h = math.tan(fov / 2)
		local aspect = E.screen.X / E.screen.Y
		local z = -rel.Z
		if z <= 0 then
			return Vector3.new(0, 0, z), false
		end
		local x = (rel.X / (z * h * aspect) + 1) / 2 * E.screen.X
		local y = (1 - rel.Y / (z * h)) / 2 * E.screen.Y
		local on = x >= 0 and x <= E.screen.X and y >= 0 and y <= E.screen.Y
		return Vector3.new(x, y, z), on
	end
	impl("Camera", "WorldToViewportPoint", project)
	impl("Camera", "WorldToScreenPoint", project)
	local function rayAt(self, x, y, depth)
		local cf = self.CFrame
		local h = math.tan(math.rad(self.FieldOfView) / 2)
		local aspect = E.screen.X / E.screen.Y
		local dx = (x / E.screen.X * 2 - 1) * h * aspect
		local dy = (1 - y / E.screen.Y * 2) * h
		local dir = cf:VectorToWorldSpace(Vector3.new(dx, dy, -1)).Unit
		return roblox.Ray.new(cf.Position, dir * (depth or 1))
	end
	impl("Camera", "ScreenPointToRay", rayAt)
	impl("Camera", "ViewportPointToRay", rayAt)
	impl("Camera", "GetPartsObscuringTarget", function()
		return {}
	end)
	impl("Camera", "Interpolate", function(self, cf)
		self.CFrame = cf
	end)
	impl("Camera", "ZoomToExtents", function() end)
	impl("Camera", "GetRenderCFrame", function(self)
		return self.CFrame
	end)
	impl("Camera", "GetRoll", function()
		return 0
	end)
	impl("Camera", "SetRoll", function() end)

	-- Lighting helpers
	local function sunDirection(lighting)
		-- Measured in Studio by the-bus-game: z = sin(latitude - 23.5), and round that axis it goes once a day.
		local h = (safeGet(lighting, "ClockTime", 14) - 12) / 24 * math.pi * 2
		local tilt = math.rad(safeGet(lighting, "GeographicLatitude", 41.733) - 23.5)
		return Vector3.new(-math.sin(h) * math.cos(tilt), math.cos(h) * math.cos(tilt), math.sin(tilt))
	end
	impl("Lighting", "GetSunDirection", sunDirection)
	impl("Lighting", "GetMoonDirection", function(self)
		return -sunDirection(self)
	end)
	impl("Lighting", "GetMinutesAfterMidnight", function(self)
		return safeGet(self, "ClockTime", 14) * 60
	end)
	impl("Lighting", "SetMinutesAfterMidnight", function(self, m)
		self.ClockTime = (m / 60) % 24
	end)

	-- Terrain: fills are recorded and drawn as solid shapes; voxels are not simulated.
	local function fill(shape)
		return function(_, ...)
			local args = table.pack(...)
			local material = args[args.n]
			if material == Enum.Material.Air then
				note("approximated", "Terrain fill with Air (holes are not cut)")
				return
			end
			table.insert(E.terrain, { shape = shape, args = args })
		end
	end
	impl("Terrain", "FillBlock", fill("block"))
	impl("Terrain", "FillBall", fill("ball"))
	impl("Terrain", "FillCylinder", fill("cylinder"))
	impl("Terrain", "FillWedge", fill("wedge"))
	impl("Terrain", "FillRegion", fill("region"))
	impl("Terrain", "Clear", function()
		E.terrain = {}
	end)
	impl("Terrain", "ReplaceMaterial", function() end)
	impl("Terrain", "SetMaterialColor", function(_, material, color)
		E.terrainColors[material.Name] = color
	end)
	impl("Terrain", "GetMaterialColor", function(_, material)
		return E.terrainColors[material.Name] or Color3.new(0.5, 0.5, 0.5)
	end)
	impl("Terrain", "WriteVoxels", function()
		note("unsupported", "Terrain:WriteVoxels")
	end)
	impl("Terrain", "ReadVoxels", function()
		return {}, {}
	end)
	impl("Terrain", "WorldToCell", function(_, v)
		return Vector3.new(math.floor(v.X / 4), math.floor(v.Y / 4), math.floor(v.Z / 4))
	end)
	impl("Terrain", "CellCenterToWorld", function(_, x, y, z)
		return Vector3.new(x * 4 + 2, y * 4 + 2, z * 4 + 2)
	end)
	impl("Terrain", "SetMaterialSlot", function() end)

	-- Workspace queries
	impl("WorldRoot", "Raycast", function(_, origin, dir, params)
		return raycast(origin, dir, params)
	end)
	impl("WorldRoot", "Blockcast", function()
		return nil
	end)
	impl("WorldRoot", "Spherecast", function()
		return nil
	end)
	impl("WorldRoot", "Shapecast", function()
		return nil
	end)
	impl("WorldRoot", "GetPartBoundsInBox", function()
		return {}
	end)
	impl("WorldRoot", "GetPartBoundsInRadius", function()
		return {}
	end)
	impl("WorldRoot", "GetPartsInPart", function()
		return {}
	end)
	impl("WorldRoot", "FindPartOnRay", function(_, ray, ignore)
		local r = raycast(ray.Origin, ray.Direction, { FilterDescendantsInstances = { ignore } })
		if r then
			return r.Instance, r.Position, r.Normal, r.Material
		end
		return nil, ray.Origin + ray.Direction, Vector3.yAxis, Enum.Material.Air
	end)
	impl("WorldRoot", "FindPartOnRayWithIgnoreList", function(_, ray, list)
		local r = raycast(ray.Origin, ray.Direction, { FilterDescendantsInstances = list or {} })
		if r then
			return r.Instance, r.Position, r.Normal, r.Material
		end
		return nil, ray.Origin + ray.Direction, Vector3.yAxis, Enum.Material.Air
	end)
	impl("WorldRoot", "BulkMoveTo", function(_, parts, cfs)
		for i, p in parts do
			p.CFrame = cfs[i]
		end
	end)
	impl("WorldRoot", "ArePartsTouchingOthers", function()
		return false
	end)
	impl("Workspace", "GetServerTimeNow", function()
		return E.epoch + E.sched.now
	end)
	impl("Workspace", "GetRealPhysicsFPS", function()
		return 60
	end)
	impl("Workspace", "GetNumAwakeParts", function()
		return 0
	end)
	impl("Workspace", "JoinToOutsiders", function() end)
	impl("Workspace", "UnjoinFromOutsiders", function() end)
	prop("Workspace", "DistributedGameTime", function()
		return E.sched.now
	end)

	-- Proximity prompts and click detectors
	impl("ProximityPrompt", "InputHoldBegin", function() end)
	impl("ProximityPrompt", "InputHoldEnd", function() end)

	-- Value objects keep Lune's real Value property; `.Changed` is handled in installEvents.

	-- DataModel
	prop("DataModel", "PlaceId", function()
		return 0
	end)
	prop("DataModel", "GameId", function()
		return 0
	end)
	prop("DataModel", "JobId", function()
		return "placeview"
	end)
	prop("DataModel", "PlaceVersion", function()
		return 0
	end)
	prop("DataModel", "CreatorId", function()
		return 0
	end)
	prop("DataModel", "CreatorType", function()
		return Enum.CreatorType.User
	end)
	prop("DataModel", "PrivateServerId", function()
		return ""
	end)
	prop("DataModel", "PrivateServerOwnerId", function()
		return 0
	end)
	impl("DataModel", "IsLoaded", function()
		return true
	end)
	impl("DataModel", "BindToClose", function() end)
	impl("DataModel", "GetJobsInfo", function()
		return {}
	end)
end

--------------------------------------------------------------------------------
-- Services
--------------------------------------------------------------------------------

local function newTween(inst, info, goals)
	local tween = setmetatable({
		Instance = Proxy.wrap(inst),
		TweenInfo = info,
		PlaybackState = Enum.PlaybackState.Begin,
		Completed = Signal.new("Completed"),
	}, { __type = "Instance" })
	local token = 0
	function tween:Play()
		token += 1
		local mine = token
		self.PlaybackState = Enum.PlaybackState.Playing
		local t = (info and info.Time or 1) + (info and info.DelayTime or 0)
		local infinite = info and info.RepeatCount and info.RepeatCount < 0
		local function finish()
			if mine ~= token then
				return
			end
			for k, v in goals do
				pcall(Proxy.set, inst, k, Proxy.unwrapDeep(v))
			end
			if not infinite then
				self.PlaybackState = Enum.PlaybackState.Completed
				self.Completed:Fire(Enum.PlaybackState.Completed)
			end
		end
		if t <= 0 then
			finish()
		else
			E.sched:delay(t, finish)
		end
	end
	function tween:Cancel()
		token += 1
		self.PlaybackState = Enum.PlaybackState.Cancelled
	end
	function tween:Pause()
		token += 1
		self.PlaybackState = Enum.PlaybackState.Paused
	end
	function tween:Destroy()
		token += 1
	end
	function tween:IsA(c)
		return c == "Tween" or c == "TweenBase" or c == "Instance"
	end
	return tween
end

-- EditableImage keeps real RGBA pixels, so painted skies, textures and decals can be drawn.
local function newEditableImage(options)
	local size = (type(options) == "table" and options.Size) or Vector2.new(512, 512)
	local w, h = math.clamp(math.floor(size.X), 1, 1024), math.clamp(math.floor(size.Y), 1, 1024)
	local img = setmetatable({ __image = true, Size = Vector2.new(w, h), w = w, h = h }, { __type = "Instance" })
	img.buf = buffer.create(w * h * 4)
	local function clip(pos, sz)
		local x0, y0 = math.floor(pos.X), math.floor(pos.Y)
		local x1, y1 = math.min(x0 + math.floor(sz.X), w), math.min(y0 + math.floor(sz.Y), h)
		return x0, y0, x1, y1
	end
	-- source-over blend of one pixel, 0..1 colour and alpha
	local function blend(at, r, g, b, a, overwrite)
		local buf = img.buf
		if overwrite or a >= 1 then
			buffer.writeu8(buf, at, r * 255 + 0.5)
			buffer.writeu8(buf, at + 1, g * 255 + 0.5)
			buffer.writeu8(buf, at + 2, b * 255 + 0.5)
			buffer.writeu8(buf, at + 3, a * 255 + 0.5)
			return
		end
		local da = buffer.readu8(buf, at + 3) / 255
		local oa = a + da * (1 - a)
		if oa <= 0 then
			return
		end
		for k, v in { r, g, b } do
			local d = buffer.readu8(buf, at + k - 1) / 255
			buffer.writeu8(buf, at + k - 1, math.clamp((v * a + d * da * (1 - a)) / oa, 0, 1) * 255 + 0.5)
		end
		buffer.writeu8(buf, at + 3, oa * 255 + 0.5)
	end
	local function overwrites(combine)
		return combine ~= nil and tostring(combine):find("Overwrite") ~= nil
	end
	function img:WritePixelsBuffer(pos, sz, src)
		local x0, y0, x1, y1 = clip(pos, sz)
		local sw = math.floor(sz.X)
		for y = math.max(y0, 0), y1 - 1 do
			local from = math.max(x0, 0)
			local n = x1 - from
			if n > 0 then
				buffer.copy(self.buf, (y * w + from) * 4, src, ((y - y0) * sw + (from - x0)) * 4, n * 4)
			end
		end
		self.version = (self.version or 0) + 1
	end
	function img:ReadPixelsBuffer(pos, sz)
		local sw, sh = math.floor(sz.X), math.floor(sz.Y)
		local out = buffer.create(sw * sh * 4)
		local x0, y0, x1, y1 = clip(pos, sz)
		for y = math.max(y0, 0), y1 - 1 do
			local from = math.max(x0, 0)
			local n = x1 - from
			if n > 0 then
				buffer.copy(out, ((y - y0) * sw + (from - x0)) * 4, self.buf, (y * w + from) * 4, n * 4)
			end
		end
		return out
	end
	function img:DrawRectangle(pos, sz, color, transparency, combine)
		local x0, y0, x1, y1 = clip(pos, sz)
		local a, ow = 1 - (transparency or 0), overwrites(combine)
		for y = math.max(y0, 0), y1 - 1 do
			for x = math.max(x0, 0), x1 - 1 do
				blend((y * w + x) * 4, color.R, color.G, color.B, a, ow)
			end
		end
	end
	function img:DrawCircle(center, radius, color, transparency, combine)
		local a, ow = 1 - (transparency or 0), overwrites(combine)
		local r2 = radius * radius
		for y = math.max(math.floor(center.Y - radius), 0), math.min(math.ceil(center.Y + radius), h - 1) do
			for x = math.max(math.floor(center.X - radius), 0), math.min(math.ceil(center.X + radius), w - 1) do
				if (x - center.X) ^ 2 + (y - center.Y) ^ 2 <= r2 then
					blend((y * w + x) * 4, color.R, color.G, color.B, a, ow)
				end
			end
		end
	end
	function img:DrawImage(pos, other, combine)
		if type(other) ~= "table" or not other.__image then
			return
		end
		local ow = overwrites(combine)
		local ob = other.buf
		for y = 0, other.h - 1 do
			local ty = math.floor(pos.Y) + y
			if ty >= 0 and ty < h then
				for x = 0, other.w - 1 do
					local tx = math.floor(pos.X) + x
					if tx >= 0 and tx < w then
						local s = (y * other.w + x) * 4
						blend(
							(ty * w + tx) * 4,
							buffer.readu8(ob, s) / 255,
							buffer.readu8(ob, s + 1) / 255,
							buffer.readu8(ob, s + 2) / 255,
							buffer.readu8(ob, s + 3) / 255,
							ow
						)
					end
				end
			end
		end
	end
	function img:DrawLine() end
	function img:DrawImageTransformed() end
	function img:DrawImageProjected() end
	function img:Destroy() end
	function img:IsA(c)
		return c == "EditableImage" or c == "Instance" or c == "Object"
	end
	return img
end

local function newEditableMesh()
	local m = {
		__mesh = true,
		verts = {},
		normals = {},
		uvs = {},
		colors = {},
		alphas = {},
		faces = {},
		faceNormals = {},
		faceUVs = {},
		faceColors = {},
		vertColor = {},
		removed = {},
	}
	setmetatable(m, { __type = "Instance" })
	function m:AddVertex(p)
		table.insert(self.verts, p)
		return #self.verts
	end
	function m:SetPosition(id, p)
		self.verts[id] = p
	end
	function m:GetPosition(id)
		return self.verts[id]
	end
	function m:GetVertices()
		local out = {}
		for i in self.verts do
			table.insert(out, i)
		end
		return out
	end
	function m:AddTriangle(a, b, c)
		table.insert(self.faces, { a, b, c })
		return #self.faces
	end
	function m:GetFaces()
		local out = {}
		for i in self.faces do
			if not self.removed[i] then
				table.insert(out, i)
			end
		end
		return out
	end
	function m:GetFaceVertices(f)
		return self.faces[f]
	end
	function m:RemoveFace(f)
		self.removed[f] = true
	end
	function m:AddNormal(n)
		table.insert(self.normals, n or Vector3.yAxis)
		return #self.normals
	end
	function m:SetNormal(id, n)
		self.normals[id] = n
	end
	function m:AddUV(uv)
		table.insert(self.uvs, uv)
		return #self.uvs
	end
	function m:SetUV(id, uv)
		self.uvs[id] = uv
	end
	function m:AddColor(c, a)
		table.insert(self.colors, c)
		self.alphas[#self.colors] = a or 1
		return #self.colors
	end
	function m:SetColor(id, c)
		self.colors[id] = c
	end
	function m:SetColorAlpha(id, a)
		self.alphas[id] = a
	end
	function m:SetFaceNormals(f, ids)
		self.faceNormals[f] = ids
	end
	function m:SetFaceUVs(f, ids)
		self.faceUVs[f] = ids
	end
	function m:SetFaceColors(f, ids)
		self.faceColors[f] = ids
	end
	function m:GetFaceColors(f)
		return self.faceColors[f]
	end
	function m:SetVertexColor(v, c)
		self.vertColor[v] = c
	end
	function m:SetVertexBones() end
	function m:SetVertexBoneWeights() end
	function m:SetFaceCustomAttribute() end
	function m:IdDebugString(id)
		return tostring(id)
	end
	function m:Triangulate() end
	function m:RemoveUnused() end
	function m:Destroy() end
	function m:GetSize()
		return self:bake().size
	end
	function m:IsA(c)
		return c == "EditableMesh" or c == "Instance" or c == "Object"
	end
	-- Flatten into triangle soup with per-corner colours and normals, centred like the engine centres a mesh.
	function m:bake()
		if self.baked then
			return self.baked
		end
		local lo, hi
		for _, v in self.verts do
			lo = if lo then lo:Min(v) else v
			hi = if hi then hi:Max(v) else v
		end
		lo = lo or Vector3.zero
		hi = hi or Vector3.zero
		local mid = (lo + hi) / 2
		local p, n, c, uv = {}, {}, {}, {}
		local hasNormals, hasUV = false, false
		for f, tri in self.faces do
			if not self.removed[f] then
				local fn = self.faceNormals[f]
				local fc = self.faceColors[f]
				local fu = self.faceUVs[f]
				for k = 1, 3 do
					local v = self.verts[tri[k]] - mid
					table.insert(p, v.X)
					table.insert(p, v.Y)
					table.insert(p, v.Z)
					local nn = fn and self.normals[fn[k]]
					if nn then
						hasNormals = true
						table.insert(n, nn.X)
						table.insert(n, nn.Y)
						table.insert(n, nn.Z)
					else
						table.insert(n, 0)
						table.insert(n, 0)
						table.insert(n, 0)
					end
					local t = fu and self.uvs[fu[k]]
					if t then
						hasUV = true
						table.insert(uv, t.X)
						table.insert(uv, t.Y)
					else
						table.insert(uv, 0)
						table.insert(uv, 0)
					end
					local col = (fc and self.colors[fc[k]]) or self.vertColor[tri[k]]
					if col then
						table.insert(c, col.R)
						table.insert(c, col.G)
						table.insert(c, col.B)
					else
						table.insert(c, 1)
						table.insert(c, 1)
						table.insert(c, 1)
					end
				end
			end
		end
		local size = hi - lo
		local id = #E.meshes + 1
		self.baked = {
			id = id,
			size = size,
			p = p,
			n = if hasNormals then n else nil,
			c = c,
			uv = if hasUV then uv else nil,
		}
		E.meshes[id] = self.baked
		return self.baked
	end
	return m
end

-- Content values are real Lune Content (so real properties such as ImageContent accept them);
-- the object behind one is found again through its made-up uri.
local CONTENT_PREFIX = "rbxtemp://placeview/"

local function contentOf(obj)
	table.insert(E.objects, obj)
	return roblox.Content.fromUri(CONTENT_PREFIX .. #E.objects)
end

local function objectOf(content)
	if typeof(content) ~= "Content" then
		return nil
	end
	local ok, uri = pcall(function()
		return content.Uri
	end)
	local id = ok and uri and string.match(uri, "^" .. CONTENT_PREFIX .. "(%d+)$")
	return id and E.objects[tonumber(id)]
end
Engine.objectOf = function(content)
	return objectOf(content)
end

local function newMeshPart(content, _options)
	local mp = Instance.new("MeshPart")
	local obj = objectOf(content)
	if obj and obj.__mesh then
		local baked = obj:bake()
		E.meshOf[mp] = baked
		-- A real Content value survives :Clone(), which a side table would not.
		pcall(function()
			mp.MeshContent = contentOf(obj)
		end)
		pcall(function()
			mp.Size =
				Vector3.new(math.max(baked.size.X, 0.001), math.max(baked.size.Y, 0.001), math.max(baked.size.Z, 0.001))
		end)
	else
		note("unsupported", "CreateMeshPartAsync with an asset id")
	end
	return mp
end

local function memoryStore()
	local data = {}
	local store = {}
	function store:GetAsync(k)
		return data[k], nil
	end
	function store:SetAsync(k, v)
		data[k] = v
		return ""
	end
	function store:UpdateAsync(k, fn)
		local v = fn(data[k], nil)
		if v ~= nil then
			data[k] = v
		end
		return v
	end
	function store:IncrementAsync(k, d)
		data[k] = (data[k] or 0) + (d or 1)
		return data[k]
	end
	function store:RemoveAsync(k)
		local v = data[k]
		data[k] = nil
		return v
	end
	function store:GetSortedAsync()
		return {
			GetCurrentPage = function()
				return {}
			end,
			IsFinished = true,
			AdvanceToNextPageAsync = function() end,
		}
	end
	function store:ListKeysAsync()
		return {
			GetCurrentPage = function()
				return {}
			end,
			IsFinished = true,
			AdvanceToNextPageAsync = function() end,
		}
	end
	return store
end

local function installServiceShims()
	local impl, prop = Proxy.method, Proxy.prop

	-- RunService
	impl("RunService", "IsStudio", function()
		return true
	end)
	impl("RunService", "IsServer", function()
		return E.sched.current == "server"
	end)
	impl("RunService", "IsClient", function()
		return E.sched.current == "client"
	end)
	impl("RunService", "IsRunning", function()
		return true
	end)
	impl("RunService", "IsRunMode", function()
		return false
	end)
	impl("RunService", "IsEdit", function()
		return false
	end)
	impl("RunService", "BindToRenderStep", function(self, name, _, fn)
		E.renderSteps[name] = signalOf(self, "RenderStepped"):Connect(fn)
	end)
	impl("RunService", "UnbindFromRenderStep", function(_, name)
		local c = E.renderSteps[name]
		if c then
			c:Disconnect()
		end
	end)
	impl("RunService", "BindToSimulation", function(self, fn)
		return signalOf(self, "PreSimulation"):Connect(fn)
	end)

	-- Players
	prop("Players", "LocalPlayer", function()
		return if E.sched.current == "client" then E.players[1] else nil
	end)
	impl("Players", "GetPlayers", function()
		return table.clone(E.players)
	end)
	impl("Players", "GetPlayerFromCharacter", function(_, model)
		for _, p in E.players do
			if p.Character == model then
				return p
			end
		end
		return nil
	end)
	impl("Players", "GetPlayerByUserId", function(_, id)
		for _, p in E.players do
			if p.UserId == id then
				return p
			end
		end
		return nil
	end)
	impl("Players", "GetUserIdFromNameAsync", function()
		error("HTTP requests are not available in placeview")
	end)
	impl("Players", "GetNameFromUserIdAsync", function()
		return "Player"
	end)
	impl("Players", "GetUserThumbnailAsync", function()
		return "rbxasset://textures/ui/GuiImagePlaceholder.png", true
	end)
	impl("Players", "GetHumanoidDescriptionFromUserId", function()
		return Instance.new("HumanoidDescription")
	end)
	impl("Players", "CreateHumanoidModelFromDescription", function()
		return E.makeRig("Dummy")
	end)
	impl("Players", "GetFriendsAsync", function()
		return {
			GetCurrentPage = function()
				return {}
			end,
			IsFinished = true,
			AdvanceToNextPageAsync = function() end,
		}
	end)
	impl("Players", "BanAsync", function() end)

	-- TweenService
	impl("TweenService", "Create", function(_, inst, info, goals)
		return newTween(inst, info, goals)
	end)
	impl("TweenService", "GetValue", function(_, alpha)
		return alpha
	end)
	impl("TweenService", "SmoothDamp", function(_, _, target)
		return target, Vector3.zero
	end)

	-- CollectionService
	impl("CollectionService", "GetTagged", function(_, tag)
		local out = {}
		for _, d in E.game:GetDescendants() do
			if d:HasTag(tag) then
				table.insert(out, d)
			end
		end
		return out
	end)
	impl("CollectionService", "AddTag", function(self, inst, tag)
		if not inst:HasTag(tag) then
			inst:AddTag(tag)
			local sig = heard(self, "tagadd:" .. tag)
			if sig and inGame(inst) then
				later(sig, inst)
			end
		end
	end)
	impl("CollectionService", "RemoveTag", function(self, inst, tag)
		if inst:HasTag(tag) then
			inst:RemoveTag(tag)
			local sig = heard(self, "tagrem:" .. tag)
			if sig then
				later(sig, inst)
			end
		end
	end)
	impl("CollectionService", "HasTag", function(_, inst, tag)
		return inst:HasTag(tag)
	end)
	impl("CollectionService", "GetTags", function(_, inst)
		return inst:GetTags()
	end)
	impl("CollectionService", "GetAllTags", function()
		local seen, out = {}, {}
		for _, d in E.game:GetDescendants() do
			for _, t in d:GetTags() do
				if not seen[t] then
					seen[t] = true
					table.insert(out, t)
				end
			end
		end
		return out
	end)
	impl("CollectionService", "GetInstanceAddedSignal", function(self, tag)
		E.tagListeners[tag] = true
		return signalOf(self, "tagadd:" .. tag)
	end)
	impl("CollectionService", "GetInstanceRemovedSignal", function(self, tag)
		E.tagListeners[tag] = true
		return signalOf(self, "tagrem:" .. tag)
	end)
	-- Instance:AddTag(tag) also tells CollectionService listeners.
	impl("Instance", "AddTag", function(self, tag)
		if not self:HasTag(tag) then
			self:AddTag(tag)
			local sig = heard(E.game:GetService("CollectionService"), "tagadd:" .. tag)
			if sig and inGame(self) then
				later(sig, self)
			end
		end
	end)
	impl("Instance", "RemoveTag", function(self, tag)
		if self:HasTag(tag) then
			self:RemoveTag(tag)
			local sig = heard(E.game:GetService("CollectionService"), "tagrem:" .. tag)
			if sig then
				later(sig, self)
			end
		end
	end)

	-- Debris
	impl("Debris", "AddItem", function(_, inst, t)
		E.sched:delay(t or 10, function()
			pcall(E.destroy, inst)
		end)
	end)

	-- HttpService
	impl("HttpService", "JSONEncode", function(_, v)
		return serde.encode("json", v)
	end)
	impl("HttpService", "JSONDecode", function(_, s)
		return serde.decode("json", s)
	end)
	impl("HttpService", "GenerateGUID", function(_, braces)
		E.guid += 1
		local g = string.format("%08X-0000-4000-8000-%012X", E.guid, E.guid * 7919)
		return if braces == false then g else "{" .. g .. "}"
	end)
	impl("HttpService", "UrlEncode", function(_, s)
		return (string.gsub(s, "[^%w%-_%.~]", function(c)
			return string.format("%%%02X", string.byte(c))
		end))
	end)
	for _, name in { "GetAsync", "PostAsync", "RequestAsync", "GetSecret" } do
		impl("HttpService", name, function()
			error("HTTP requests are not enabled (placeview)")
		end)
	end

	-- Data stores live in memory for one run
	local stores = {}
	local function getStore(_, name, scope)
		local key = tostring(name) .. "/" .. tostring(scope)
		stores[key] = stores[key] or memoryStore()
		return stores[key]
	end
	impl("DataStoreService", "GetDataStore", getStore)
	impl("DataStoreService", "GetOrderedDataStore", getStore)
	impl("DataStoreService", "GetGlobalDataStore", getStore)
	impl("DataStoreService", "GetRequestBudgetForRequestType", function()
		return 100
	end)
	impl("MemoryStoreService", "GetSortedMap", getStore)
	impl("MemoryStoreService", "GetQueue", getStore)
	impl("MemoryStoreService", "GetHashMap", getStore)
	impl("MessagingService", "PublishAsync", function() end)
	impl("MessagingService", "SubscribeAsync", function()
		return { Disconnect = function() end }
	end)

	-- Marketplace, teleports, badges, social: Studio-style failures that games pcall
	for _, name in
		{
			"PromptProductPurchase",
			"PromptGamePassPurchase",
			"PromptPurchase",
			"PromptPremiumPurchase",
			"PromptBundlePurchase",
		}
	do
		impl("MarketplaceService", name, function() end)
	end
	impl("MarketplaceService", "UserOwnsGamePassAsync", function()
		return false
	end)
	impl("MarketplaceService", "PlayerOwnsAsset", function()
		return false
	end)
	impl("MarketplaceService", "GetProductInfo", function()
		return { Name = "Product", PriceInRobux = 0 }
	end)
	impl("MarketplaceService", "GetDeveloperProductsAsync", function()
		return {
			GetCurrentPage = function()
				return {}
			end,
			IsFinished = true,
		}
	end)
	impl("PolicyService", "GetPolicyInfoForPlayerAsync", function()
		return {
			ArePaidRandomItemsRestricted = false,
			AllowedExternalLinkReferences = {},
			IsPaidItemTradingAllowed = true,
			IsSubjectToChinaPolicies = false,
		}
	end)
	impl("BadgeService", "AwardBadge", function()
		return false
	end)
	impl("BadgeService", "UserHasBadgeAsync", function()
		return false
	end)
	impl("BadgeService", "GetBadgeInfoAsync", function()
		return {}
	end)
	for _, name in { "Teleport", "TeleportAsync", "TeleportToPlaceInstance", "TeleportToPrivateServer" } do
		impl("TeleportService", name, function()
			error("Teleports do not work in placeview")
		end)
	end
	impl("TeleportService", "GetLocalPlayerTeleportData", function()
		return nil
	end)
	impl("TeleportService", "SetTeleportGui", function() end)
	impl("SocialService", "CanSendGameInviteAsync", function()
		return false
	end)
	impl("SocialService", "PromptGameInvite", function() end)
	impl("AnalyticsService", "LogEconomyEvent", function() end)
	impl("AnalyticsService", "LogFunnelStepEvent", function() end)
	impl("AnalyticsService", "LogOnboardingFunnelStepEvent", function() end)
	impl("AnalyticsService", "LogCustomEvent", function() end)
	impl("AnalyticsService", "LogProgressionEvent", function() end)
	impl("AnalyticsService", "LogProgressionStartEvent", function() end)
	impl("AnalyticsService", "LogProgressionCompleteEvent", function() end)
	impl("AnalyticsService", "LogProgressionFailEvent", function() end)
	impl("ConfigService", "GetConfigAsync", function()
		return {
			GetValue = function()
				return nil
			end,
			UpdateAvailable = Signal.new("UpdateAvailable"),
		}
	end)

	-- Text
	impl("TextService", "GetTextSize", function(_, text, size)
		return Vector2.new(#text * size * 0.5, size)
	end)
	impl("TextService", "GetTextBoundsAsync", function(_, params)
		return Vector2.new(#(params.Text or "") * (params.Size or 14) * 0.5, params.Size or 14)
	end)
	impl("TextService", "FilterStringAsync", function(_, text)
		return {
			GetNonChatStringForBroadcastAsync = function()
				return text
			end,
			GetNonChatStringForUserAsync = function()
				return text
			end,
			GetChatForUserAsync = function()
				return text
			end,
		}
	end)
	impl("TextChatService", "DisplayBubble", function() end)
	impl("Chat", "Chat", function() end)
	impl("Chat", "FilterStringForBroadcast", function(_, s)
		return s
	end)

	-- Assets and meshes
	impl("AssetService", "CreateEditableMesh", function()
		return newEditableMesh()
	end)
	impl("AssetService", "CreateEditableMeshAsync", function()
		note("unsupported", "CreateEditableMeshAsync from an asset")
		return newEditableMesh()
	end)
	impl("AssetService", "CreateDataModelContentAsync", function(_, content)
		return "Success", content
	end)
	impl("AssetService", "CreateMeshPartAsync", function(_, content, options)
		return newMeshPart(content, options)
	end)
	impl("AssetService", "CreateEditableImage", function(_, options)
		return newEditableImage(options)
	end)
	impl("AssetService", "GetBundleDetailsAsync", function()
		return {}
	end)
	impl("ContentProvider", "PreloadAsync", function(_, list, cb)
		if cb then
			for _, a in list do
				pcall(cb, tostring(a), Enum.AssetFetchStatus.Success)
			end
		end
	end)
	impl("ContentProvider", "GetAssetFetchStatus", function()
		return Enum.AssetFetchStatus.Success
	end)
	prop("ContentProvider", "RequestQueueSize", function()
		return 0
	end)
	impl("InsertService", "LoadAsset", function()
		error("Asset loading is not available in placeview")
	end)
	impl("SoundService", "PlayLocalSound", function() end)
	impl("SoundService", "SetListener", function() end)
	impl("SoundService", "GetListener", function()
		return Enum.ListenerType.Camera, nil
	end)
	impl("PhysicsService", "RegisterCollisionGroup", function() end)
	impl("PhysicsService", "CollisionGroupSetCollidable", function() end)
	impl("PhysicsService", "CollisionGroupsAreCollidable", function()
		return true
	end)
	impl("PhysicsService", "IsCollisionGroupRegistered", function()
		return true
	end)
	impl("PhysicsService", "GetRegisteredCollisionGroups", function()
		return {}
	end)
	impl("PhysicsService", "UnregisterCollisionGroup", function() end)
	impl("PhysicsService", "CreateCollisionGroup", function() end)
	impl("PhysicsService", "SetPartCollisionGroup", function() end)
	impl("ProximityPromptService", "InputHoldBegin", function() end)

	-- Input and UI services: a desktop with keyboard and mouse
	impl("UserInputService", "GetMouseLocation", function()
		return E.screen / 2
	end)
	impl("UserInputService", "GetMouseDelta", function()
		return Vector2.zero
	end)
	impl("UserInputService", "IsKeyDown", function(_, key)
		return E.keysDown[key.Name] == true
	end)
	impl("UserInputService", "IsGamepadButtonDown", function()
		return false
	end)
	impl("UserInputService", "IsNavigationGamepad", function()
		return false
	end)
	impl("UserInputService", "IsMouseButtonPressed", function()
		return false
	end)
	impl("UserInputService", "GetKeysPressed", function()
		return {}
	end)
	impl("UserInputService", "GetMouseButtonsPressed", function()
		return {}
	end)
	impl("UserInputService", "GetConnectedGamepads", function()
		return {}
	end)
	impl("UserInputService", "GetGamepadConnected", function()
		return false
	end)
	impl("UserInputService", "GetNavigationGamepads", function()
		return {}
	end)
	impl("UserInputService", "GetSupportedGamepadKeyCodes", function()
		return {}
	end)
	impl("UserInputService", "GetGamepadState", function()
		return {}
	end)
	impl("UserInputService", "GetLastInputType", function()
		return Enum.UserInputType.MouseMovement
	end)
	impl("UserInputService", "GetFocusedTextBox", function()
		return nil
	end)
	impl("UserInputService", "GetStringForKeyCode", function(_, k)
		return k.Name
	end)
	impl("UserInputService", "GetImageForKeyCode", function()
		return ""
	end)
	impl("UserInputService", "GetDeviceRotation", function()
		return 0, CFrame.identity
	end)
	impl("UserInputService", "GetDeviceGravity", function()
		return { Position = Vector3.new(0, -1, 0) }
	end)
	impl("UserInputService", "GetUserCFrame", function()
		return CFrame.identity
	end)
	for _, k in { "TouchEnabled", "GamepadEnabled", "VREnabled", "AccelerometerEnabled", "GyroscopeEnabled" } do
		prop("UserInputService", k, function()
			return E.device == "phone" and (k == "TouchEnabled")
		end)
	end
	prop("UserInputService", "KeyboardEnabled", function()
		return E.device ~= "phone"
	end)
	prop("UserInputService", "MouseEnabled", function()
		return E.device ~= "phone"
	end)
	prop("UserInputService", "PreferredInput", function()
		return if E.device == "phone" then Enum.PreferredInput.Touch else Enum.PreferredInput.KeyboardAndMouse
	end)
	prop("UserInputService", "OnScreenKeyboardVisible", function()
		return false
	end)
	impl("ContextActionService", "BindAction", function(_, name, fn, _button, ...)
		E.actions[name] = { fn = fn, inputs = { ... } }
	end)
	impl("ContextActionService", "BindActionAtPriority", function(_, name, fn, _button, _priority, ...)
		E.actions[name] = { fn = fn, inputs = { ... } }
	end)
	impl("ContextActionService", "UnbindAction", function(_, name)
		E.actions[name] = nil
	end)
	impl("ContextActionService", "UnbindAllActions", function() end)
	impl("ContextActionService", "SetTitle", function() end)
	impl("ContextActionService", "SetImage", function() end)
	impl("ContextActionService", "SetPosition", function() end)
	impl("ContextActionService", "SetDescription", function() end)
	impl("ContextActionService", "GetButton", function()
		return nil
	end)
	impl("ContextActionService", "GetBoundActionInfo", function()
		return {}
	end)
	impl("GuiService", "GetGuiInset", function()
		return Vector2.new(0, 58), Vector2.zero
	end)
	impl("GuiService", "IsTenFootInterface", function()
		return false
	end)
	impl("GuiService", "Select", function() end)
	impl("GuiService", "AddSelectionParent", function() end)
	impl("GuiService", "RemoveSelectionGroup", function() end)
	impl("GuiService", "CloseInspectMenu", function() end)
	impl("GuiService", "GetEmotesMenuOpen", function()
		return false
	end)
	impl("GuiService", "SetEmotesMenuOpen", function() end)
	impl("GuiService", "GetInspectMenuEnabled", function()
		return false
	end)
	impl("GuiService", "SetInspectMenuEnabled", function() end)
	prop("GuiService", "TopbarInset", function()
		return roblox.Rect.new(0, 0, E.screen.X, 58)
	end)
	prop("GuiService", "ViewportDisplaySize", function()
		return Enum.DisplaySize.Medium
	end)
	prop("GuiService", "PreferredTextSize", function()
		return Enum.PreferredTextSize.Medium
	end)
	prop("GuiService", "PreferredTransparency", function()
		return 1
	end)
	prop("GuiService", "ReducedMotionEnabled", function()
		return false
	end)
	impl("StarterGui", "SetCoreGuiEnabled", function() end)
	impl("StarterGui", "GetCoreGuiEnabled", function()
		return true
	end)
	impl("StarterGui", "SetCore", function() end)
	impl("StarterGui", "GetCore", function()
		return nil
	end)
	impl("HapticService", "IsVibrationSupported", function()
		return false
	end)
	impl("HapticService", "IsMotorSupported", function()
		return false
	end)
	impl("HapticService", "SetMotor", function() end)
	impl("VRService", "GetUserCFrame", function()
		return CFrame.identity
	end)
	impl("VRService", "GetUserCFrameEnabled", function()
		return false
	end)
	impl("LocalizationService", "GetTranslatorForPlayerAsync", function()
		return {
			Translate = function(_, _, s)
				return s
			end,
			FormatByKey = function(_, k)
				return k
			end,
		}
	end)
	impl("LogService", "GetLogHistory", function()
		return {}
	end)
	impl("ReplicatedFirst", "RemoveDefaultLoadingScreen", function() end)
	impl("ReplicatedFirst", "IsFinishedReplicating", function()
		return true
	end)
	impl("ReplicatedFirst", "SetDefaultLoadingGuiRemoved", function() end)
	impl("ScriptContext", "SetTimeout", function() end)
	impl("Stats", "GetTotalMemoryUsageMb", function()
		return 500
	end)
	impl("Stats", "GetMemoryUsageMbForTag", function()
		return 10
	end)
	impl("ServerScriptService", "LoadStringEnabled", function()
		return false
	end)
end

--------------------------------------------------------------------------------
-- Globals each script sees
--------------------------------------------------------------------------------

local function newRandom(seed)
	local state = (seed or 1) % 2147483647
	if state <= 0 then
		state += 2147483646
	end
	local r = setmetatable({}, { __type = "Random" })
	local function nextFloat()
		state = (state * 48271) % 2147483647
		return state / 2147483647
	end
	function r:NextNumber(lo, hi)
		lo, hi = lo or 0, hi or 1
		return lo + (hi - lo) * nextFloat()
	end
	function r:NextInteger(lo, hi)
		return math.floor(lo + (hi - lo + 1) * nextFloat())
	end
	function r:NextUnitVector()
		local z = nextFloat() * 2 - 1
		local t = nextFloat() * math.pi * 2
		local s = math.sqrt(1 - z * z)
		return Vector3.new(s * math.cos(t), s * math.sin(t), z)
	end
	function r:Shuffle(t)
		for i = #t, 2, -1 do
			local j = self:NextInteger(1, i)
			t[i], t[j] = t[j], t[i]
		end
	end
	function r:Clone()
		return newRandom(state)
	end
	return r
end

local function buildGlobals()
	local sched = E.sched
	local G = {}
	for _, name in
		{
			"Axes",
			"BrickColor",
			"CFrame",
			"Color3",
			"ColorSequence",
			"ColorSequenceKeypoint",
			"Enum",
			"Faces",
			"Font",
			"NumberRange",
			"NumberSequence",
			"NumberSequenceKeypoint",
			"PhysicalProperties",
			"Ray",
			"Rect",
			"Region3",
			"Region3int16",
			"UDim",
			"UDim2",
			"Vector2",
			"Vector2int16",
			"Vector3",
			"Vector3int16",
		}
	do
		G[name] = roblox[name]
	end
	G.Enum = E.Enum
	G.Content = {
		fromObject = contentOf,
		fromAssetId = function(id)
			return roblox.Content.fromAssetId(id)
		end,
		fromUri = function(uri)
			return roblox.Content.fromUri(uri)
		end,
		none = E.ContentNone,
	}
	G.Instance = {
		new = function(className, parent)
			local ok, inst = pcall(Instance.new, className)
			if not ok then
				note("unsupported", "Instance.new(" .. tostring(className) .. ")")
				error(inst, 2)
			end
			if parent then
				Proxy.set(inst, "Parent", Proxy.unwrap(parent))
			end
			return Proxy.wrap(inst)
		end,
		fromExisting = function(inst)
			return Proxy.wrap(Proxy.unwrap(inst):Clone())
		end,
	}
	G.TweenInfo = {
		new = function(time, style, dir, repeatCount, reverses, delayTime)
			return setmetatable({
				Time = time or 1,
				EasingStyle = style or Enum.EasingStyle.Quad,
				EasingDirection = dir or Enum.EasingDirection.Out,
				RepeatCount = repeatCount or 0,
				Reverses = reverses or false,
				DelayTime = delayTime or 0,
			}, { __type = "TweenInfo" })
		end,
	}
	G.Random = { new = newRandom }
	G.DateTime = {
		now = function()
			local ms = (E.epoch + sched.now) * 1000
			return setmetatable({
				UnixTimestamp = math.floor(ms / 1000),
				UnixTimestampMillis = math.floor(ms),
				FormatLocalTime = function()
					return ""
				end,
				FormatUniversalTime = function()
					return ""
				end,
				ToIsoDate = function()
					return ""
				end,
			}, { __type = "DateTime" })
		end,
		fromUnixTimestamp = function(s)
			return setmetatable({ UnixTimestamp = s, UnixTimestampMillis = s * 1000 }, { __type = "DateTime" })
		end,
	}
	G.RaycastParams = {
		new = function()
			return setmetatable({
				FilterDescendantsInstances = {},
				FilterType = Enum.RaycastFilterType.Exclude,
				IgnoreWater = false,
				CollisionGroup = "Default",
				RespectCanCollide = false,
				BruteForceAllSlow = false,
				AddToFilter = function(self, x)
					if typeof(x) == "Instance" then
						table.insert(self.FilterDescendantsInstances, x)
					else
						for _, i in x do
							table.insert(self.FilterDescendantsInstances, i)
						end
					end
				end,
			}, { __type = "RaycastParams" })
		end,
	}
	G.OverlapParams = {
		new = function()
			return setmetatable({
				FilterDescendantsInstances = {},
				FilterType = Enum.RaycastFilterType.Exclude,
				MaxParts = 0,
				CollisionGroup = "Default",
				RespectCanCollide = false,
				AddToFilter = function() end,
			}, { __type = "OverlapParams" })
		end,
	}
	G.CatalogSearchParams = {
		new = function()
			return {}
		end,
	}
	G.SharedTable = {
		new = function(t)
			return t or {}
		end,
	}
	G.task = {
		wait = function(t)
			return sched:wait(t)
		end,
		spawn = function(f, ...)
			return sched:spawn(f, ...)
		end,
		defer = function(f, ...)
			return sched:defer(f, ...)
		end,
		delay = function(t, f, ...)
			return sched:delay(t, f, ...)
		end,
		cancel = function(th)
			sched:cancel(th)
		end,
		synchronize = function() end,
		desynchronize = function() end,
	}
	G.wait = function(t)
		local e = sched:wait(t or 0.03)
		return e, sched.now
	end
	G.delay = function(t, f)
		sched:delay(t, f)
	end
	G.spawn = function(f)
		sched:defer(f)
	end
	G.tick = function()
		return E.epoch + sched.now
	end
	G.time = function()
		return sched.now
	end
	G.elapsedTime = function()
		return sched.now
	end
	G.os = setmetatable({
		clock = function()
			return sched.now
		end,
		time = function(t)
			if t then
				return os.time(t)
			end
			return math.floor(E.epoch + sched.now)
		end,
	}, { __index = os })
	G.typeof = function(v)
		if type(v) == "table" then
			local mt = getmetatable(v)
			if type(mt) == "table" and rawget(mt, "__type") then
				return rawget(mt, "__type")
			end
		end
		return typeof(v)
	end
	G.print = function(...)
		E.output("print", ...)
	end
	G.warn = function(...)
		E.output("warn", ...)
	end
	G.shared = E.shared
	G._G = E.shared
	G.settings = function()
		return {
			Rendering = { QualityLevel = Enum.QualityLevel.Level21 },
			Physics = {},
			Network = {},
			GetFFlag = function()
				return false
			end,
		}
	end
	G.UserSettings = function()
		return {
			GetService = function(_, name)
				if name == "UserGameSettings" then
					return {
						SavedQualityLevel = Enum.SavedQualitySetting.Automatic,
						MasterVolume = 1,
						ComputerMovementMode = Enum.ComputerMovementMode.Default,
						RotationType = Enum.RotationType.MovementRelative,
						GetCameraYInvertValue = function()
							return 1
						end,
					}
				end
				return {}
			end,
		}
	end
	G.version = function()
		return "0.0.0.0"
	end
	G.printidentity = function() end
	G.gcinfo = function()
		return 0
	end
	G.stats = function()
		return E.game:GetService("Stats")
	end
	G.PluginManager = nil
	G.game = Proxy.wrap(E.game)
	G.Game = G.game
	G.workspace = Proxy.wrap(E.game:GetService("Workspace"))
	G.Workspace = G.workspace
	return G
end

--------------------------------------------------------------------------------
-- Running scripts
--------------------------------------------------------------------------------

local requireFrom

-- `require` depends on the calling script, so each script gets its own.
local function scriptEnv(scr)
	-- Lune copies the environment's own keys and ignores its metatable, so the globals are copied in.
	local env = table.clone(E.globals)
	env.script = Proxy.wrap(scr)
	env.require = requireFrom(scr)
	return env
end

local function load(scr)
	local source = scr.Source
	local name = scr:GetFullName()
	local ok, chunk =
		pcall(luau.load, source, { debugName = name, environment = scriptEnv(scr), codegenEnabled = E.codegen })
	if not ok then
		E.recordError(name, "syntax: " .. tostring(chunk))
		return nil
	end
	return chunk
end

local function resolveString(from, path)
	local node = from
	local parts = string.split(path, "/")
	for i, part in parts do
		if i == 1 and part == "@self" then
			node = from
		elseif i == 1 and part == "@game" then
			node = E.game
		elseif part == "." then
			node = from.Parent
		elseif part == ".." then
			node = if node == from then from.Parent.Parent else node.Parent
		elseif part ~= "" then
			node = node and node:FindFirstChild(part)
		end
	end
	return node
end

function requireFrom(caller)
	return function(target)
		if type(target) == "string" then
			local found = resolveString(caller, target)
			if not found then
				error("require: could not find '" .. target .. "' from " .. caller:GetFullName(), 2)
			end
			target = found
		end
		target = Proxy.unwrap(target)
		if type(target) == "number" then
			error("require: modules by asset id are not available offline (" .. target .. ")", 2)
		end
		if typeof(target) ~= "Instance" or not target:IsA("ModuleScript") then
			error("Attempted to call require with invalid argument(s).", 2)
		end
		local side = E.sched.current
		local cache = E.modules[side]
		local hit = cache[target]
		if hit then
			if hit.loading then
				error("Requested module was required recursively: " .. target:GetFullName(), 2)
			end
			return hit.value
		end
		local entry = { loading = true }
		cache[target] = entry
		local chunk = load(target)
		if not chunk then
			cache[target] = nil
			error("Requested module experienced an error while loading: " .. target:GetFullName(), 2)
		end
		local results = table.pack(pcall(chunk))
		if not results[1] then
			cache[target] = nil
			error(tostring(results[2]), 0)
		end
		if results.n ~= 2 then
			cache[target] = nil
			error("Module code did not return exactly one value: " .. target:GetFullName(), 2)
		end
		entry.loading = false
		entry.value = results[2]
		if E.profile and type(entry.value) == "table" then
			-- Time every function of the module (own time plus whatever it calls).
			local modName = target.Name
			for k, fn in entry.value do
				if type(fn) == "function" then
					local key = modName .. "." .. tostring(k)
					entry.value[k] = function(...)
						local t0 = os.clock()
						local r = table.pack(fn(...))
						E.fnCost[key] = (E.fnCost[key] or 0) + os.clock() - t0
						E.fnCalls[key] = (E.fnCalls[key] or 0) + 1
						return table.unpack(r, 1, r.n)
					end
				end
			end
		end
		return entry.value
	end
end

local function runScript(scr, side)
	local chunk = load(scr)
	if not chunk then
		return
	end
	E.scriptsRun[side] += 1
	local th = coroutine.create(chunk)
	E.sched.side[th] = side
	E.sched.origin[th] = scr:GetFullName()
	E.sched:resume(th)
end

local function isDisabled(scr)
	return safeGet(scr, "Disabled", false) == true
end

local function serverScripts()
	local out = {}
	for _, root in { E.game:GetService("Workspace"), E.game:GetService("ServerScriptService") } do
		for _, d in root:GetDescendants() do
			if d.ClassName == "Script" and not isDisabled(d) then
				local ctx = safeGet(d, "RunContext", Enum.RunContext.Legacy)
				if ctx ~= Enum.RunContext.Client then
					table.insert(out, d)
				end
			end
		end
	end
	-- Scripts with RunContext Server run anywhere except where they are only templates.
	for _, root in { E.game:GetService("ReplicatedStorage") } do
		for _, d in root:GetDescendants() do
			if
				d.ClassName == "Script"
				and not isDisabled(d)
				and safeGet(d, "RunContext", nil) == Enum.RunContext.Server
			then
				table.insert(out, d)
			end
		end
	end
	return out
end

local function clientScriptsIn(root)
	local out = {}
	for _, d in root:GetDescendants() do
		local isClient = d.ClassName == "LocalScript"
			or (d.ClassName == "Script" and safeGet(d, "RunContext", nil) == Enum.RunContext.Client)
		if isClient and not isDisabled(d) then
			table.insert(out, d)
		end
	end
	return out
end

--------------------------------------------------------------------------------
-- Players and characters
--------------------------------------------------------------------------------

local function makeRig(name)
	local model = Instance.new("Model")
	model.Name = name
	local function part(n, size, offset, color)
		local p = Instance.new("Part")
		p.Name = n
		p.Size = size
		p.CFrame = CFrame.new(offset)
		p.Color = color
		p.TopSurface = Enum.SurfaceType.Smooth
		p.BottomSurface = Enum.SurfaceType.Smooth
		p.Parent = model
		return p
	end
	local skin = Color3.fromRGB(234, 184, 146)
	local root = part("HumanoidRootPart", Vector3.new(2, 2, 1), Vector3.new(0, 3, 0), skin)
	root.Transparency = 1
	part("Torso", Vector3.new(2, 2, 1), Vector3.new(0, 3, 0), Color3.fromRGB(13, 105, 172))
	part("Head", Vector3.new(2, 1, 1), Vector3.new(0, 4.5, 0), skin)
	part("Left Arm", Vector3.new(1, 2, 1), Vector3.new(-1.5, 3, 0), skin)
	part("Right Arm", Vector3.new(1, 2, 1), Vector3.new(1.5, 3, 0), skin)
	part("Left Leg", Vector3.new(1, 2, 1), Vector3.new(-0.5, 1, 0), Color3.fromRGB(39, 70, 45))
	part("Right Leg", Vector3.new(1, 2, 1), Vector3.new(0.5, 1, 0), Color3.fromRGB(39, 70, 45))
	local hum = Instance.new("Humanoid")
	hum.Parent = model
	Instance.new("Animator").Parent = hum
	model.PrimaryPart = root
	return model
end

local function spawnPoint()
	local ws = E.game:GetService("Workspace")
	for _, d in ws:GetDescendants() do
		if d:IsA("SpawnLocation") and safeGet(d, "Enabled", true) then
			return d.CFrame * CFrame.new(0, d.Size.Y / 2 + 3, 0)
		end
	end
	local hit = raycast(Vector3.new(0, 500, 0), Vector3.new(0, -1000, 0), nil)
	if hit then
		return CFrame.new(hit.Position + Vector3.new(0, 3, 0))
	end
	return CFrame.new(0, 5, 0)
end

local function spawnCharacter(player)
	local old = player.Character
	if old then
		signalOf(player, "CharacterRemoving"):Fire(old)
		E.destroy(old)
	end
	local rig = makeRig(player.Name)
	local root = rig.PrimaryPart
	local at = spawnPoint()
	pivotTo(rig, at)
	Proxy.set(rig, "Parent", E.game:GetService("Workspace"))
	Proxy.set(player, "Character", rig)
	local cam = E.game:GetService("Workspace").CurrentCamera
	if cam then
		E.camSubject[cam] = rig:FindFirstChildOfClass("Humanoid")
		local at = root.CFrame.Position
		cam.CFrame = CFrame.lookAt(at + Vector3.new(0, 4, 12), at)
	end
	signalOf(player, "CharacterAdded"):Fire(rig)
	signalOf(player, "CharacterAppearanceLoaded"):Fire(rig)
	if E.clientStarted then
		local starter = E.game:GetService("StarterPlayer"):FindFirstChild("StarterCharacterScripts")
		if starter then
			for _, c in starter:GetChildren() do
				local copy = c:Clone()
				copy.Parent = rig
			end
			for _, s in clientScriptsIn(rig) do
				runScript(s, "client")
			end
		end
	end
	return rig
end

local function joinPlayer(index)
	local players = E.game:GetService("Players")
	local p = Instance.new("Player")
	p.Name = if index == 1 then "Player1" else "Player" .. index
	pcall(function()
		p.UserId = -index
		p.DisplayName = p.Name
	end)
	for _, cls in { "Backpack", "PlayerGui", "PlayerScripts" } do
		local ok, c = pcall(Instance.new, cls)
		if ok then
			c.Parent = p
		else
			local f = Instance.new("Folder")
			f.Name = cls
			f.Parent = p
		end
	end
	Proxy.set(p, "Parent", players)
	table.insert(E.players, p)
	signalOf(players, "PlayerAdded"):Fire(p)
	return p
end

local function startClient(player)
	E.clientStarted = true
	local gui = player:FindFirstChild("PlayerGui")
	local scripts = player:FindFirstChild("PlayerScripts")
	for _, c in E.game:GetService("StarterGui"):GetChildren() do
		c:Clone().Parent = gui
	end
	local sps = E.game:GetService("StarterPlayer"):FindFirstChild("StarterPlayerScripts")
	if sps then
		for _, c in sps:GetChildren() do
			c:Clone().Parent = scripts
		end
	end
	local list = {}
	for _, s in clientScriptsIn(E.game:GetService("ReplicatedFirst")) do
		table.insert(list, s)
	end
	for _, s in clientScriptsIn(scripts) do
		table.insert(list, s)
	end
	for _, s in clientScriptsIn(gui) do
		table.insert(list, s)
	end
	for _, root in { E.game:GetService("ReplicatedStorage"), E.game:GetService("Workspace") } do
		for _, d in root:GetDescendants() do
			if
				d.ClassName == "Script"
				and not isDisabled(d)
				and safeGet(d, "RunContext", nil) == Enum.RunContext.Client
			then
				table.insert(list, d)
			end
		end
	end
	for _, s in list do
		runScript(s, "client")
	end
end

--------------------------------------------------------------------------------
-- Input: what a person would do, for --press, --click and --driver
--------------------------------------------------------------------------------

local function inputObject(keyName, state)
	local isMouse = keyName == "MouseButton1" or keyName == "MouseButton2"
	return setmetatable({
		KeyCode = if isMouse then nil else E.Enum.KeyCode[keyName], -- Lune has no KeyCode.Unknown
		UserInputType = if isMouse then Enum.UserInputType[keyName] else Enum.UserInputType.Keyboard,
		UserInputState = state,
		Position = Vector3.new(E.screen.X / 2, E.screen.Y / 2, 0),
		Delta = Vector3.zero,
		IsModifierKeyDown = function()
			return false
		end,
	}, { __type = "InputObject" })
end

-- Presses (or releases) a key the way every input system in a game would hear it.
local function key(keyName: string, down: boolean)
	local state = if down then Enum.UserInputState.Begin else Enum.UserInputState.End
	E.keysDown[keyName] = down or nil
	local obj = inputObject(keyName, state)
	local before = E.sched.current
	E.sched.current = "client"
	local uis = E.game:GetService("UserInputService")
	signalOf(uis, if down then "InputBegan" else "InputEnded"):Fire(obj, false)
	for name, a in E.actions do
		for _, input in a.inputs do
			if input == obj.KeyCode or input == obj.UserInputType then
				local th = coroutine.create(a.fn)
				E.sched.side[th] = "client"
				E.sched:resume(th, name, state, obj)
			end
		end
	end
	-- Input Action System: bindings whose KeyCode matches fire their action.
	for _, d in E.game:GetDescendants() do
		if d.ClassName == "InputBinding" then
			local kc = safeGet(d, "KeyCode", nil)
			if kc and kc.Name == keyName and d.Parent and d.Parent.ClassName == "InputAction" then
				local action = d.Parent
				signalOf(action, "StateChanged"):Fire(down)
				signalOf(action, if down then "Pressed" else "Released"):Fire()
			end
		end
	end
	E.sched.current = before
end

local function findButton(label: string)
	local want = string.lower(label)
	local best
	for _, p in E.players do
		local gui = p:FindFirstChild("PlayerGui")
		if gui then
			for _, d in gui:GetDescendants() do
				if d:IsA("GuiButton") then
					local text = string.lower(safeGet(d, "Text", "") or "")
					if string.lower(d.Name) == want or text == want then
						return d
					elseif
						not best
						and (string.find(text, want, 1, true) or string.find(string.lower(d.Name), want, 1, true))
					then
						best = d
					end
				end
			end
		end
	end
	return best
end

local function click(target)
	local button = if type(target) == "string" then findButton(target) else Proxy.unwrap(target)
	if not button then
		note("input", "no button matching '" .. tostring(target) .. "'")
		return false
	end
	local before = E.sched.current
	E.sched.current = "client"
	signalOf(button, "MouseButton1Down"):Fire(E.screen.X / 2, E.screen.Y / 2)
	signalOf(button, "MouseButton1Up"):Fire(E.screen.X / 2, E.screen.Y / 2)
	signalOf(button, "MouseButton1Click"):Fire()
	signalOf(button, "Activated"):Fire(inputObject("MouseButton1", Enum.UserInputState.End), 1)
	E.sched.current = before
	return true
end

local function driverApi()
	return {
		player = function()
			return Proxy.wrap(E.players[1])
		end,
		wait = function(t)
			return E.sched:wait(t)
		end,
		press = function(k, hold)
			key(k, true)
			E.sched:wait(hold or 0.1)
			key(k, false)
		end,
		hold = key,
		click = click,
		button = function(label)
			return Proxy.wrap(findButton(label))
		end,
		fire = function(remoteName, ...)
			for _, d in E.game:GetService("ReplicatedStorage"):GetDescendants() do
				if d.Name == remoteName and d:IsA("RemoteEvent") then
					signalOf(d, "OnServerEvent"):Fire(E.players[1], ...)
					return true
				end
			end
			return false
		end,
		log = function(...)
			E.output("driver", ...)
		end,
	}
end

--------------------------------------------------------------------------------
-- Entry
--------------------------------------------------------------------------------

export type Options = {
	seconds: number?,
	client: boolean?,
	players: number?,
	device: string?,
	verbose: boolean?,
	epoch: number?,
	screen: { number }?,
}

local installed = false

function Engine.run(game, options: Options?)
	local opts = options or {}
	E = {
		game = game,
		notes = {},
		errors = {},
		logs = {},
		signals = setmetatable({}, { __mode = "k" }),
		tagListeners = {},
		keysDown = {},
		actions = {},
		destroyed = setmetatable({}, { __mode = "k" }),
		callbacks = setmetatable({}, { __mode = "k" }),
		pivots = setmetatable({}, { __mode = "k" }),
		scales = setmetatable({}, { __mode = "k" }),
		meshOf = setmetatable({}, { __mode = "k" }),
		meshContent = setmetatable({}, { __mode = "k" }),
		vpCameras = setmetatable({}, { __mode = "k" }),
		camSubject = setmetatable({}, { __mode = "k" }),
		threadScript = setmetatable({}, { __mode = "k" }),
		meshes = {},
		objects = {},
		terrain = {},
		terrainColors = {},
		players = {},
		renderSteps = {},
		soundsPlayed = {},
		modules = { server = {}, client = {} },
		scriptsRun = { server = 0, client = 0 },
		shared = {},
		guid = 0,
		epoch = opts.epoch or 1767225600, -- 2026-01-01, so runs are repeatable
		device = opts.device or "desktop",
		screen = if opts.screen then Vector2.new(opts.screen[1], opts.screen[2]) else Vector2.new(1280, 720),
		running = true,
		clientStarted = false,
		verbose = opts.verbose,
		profile = opts.profile,
		codegen = opts.codegen == true,
		fnCost = {},
		fnCalls = {},
		mouse = nil,
		ContentNone = roblox.Content.none,
	}
	E.makeRig = makeRig
	E.spawnCharacter = spawnCharacter
	E.mouse = {
		Hit = CFrame.identity,
		Origin = CFrame.identity,
		Target = nil,
		X = 640,
		Y = 360,
		ViewSizeX = 1280,
		ViewSizeY = 720,
		Icon = "",
		UnitRay = roblox.Ray.new(Vector3.zero, Vector3.new(0, 0, -1)),
		Button1Down = Signal.new("Button1Down"),
		Button1Up = Signal.new("Button1Up"),
		Button2Down = Signal.new("Button2Down"),
		Button2Up = Signal.new("Button2Up"),
		Move = Signal.new("Move"),
		WheelForward = Signal.new("WheelForward"),
		WheelBackward = Signal.new("WheelBackward"),
		Idle = Signal.new("Idle"),
	}

	E.sched = Scheduler.new(function(err, th)
		E.recordError(E.sched.origin[th] or "?", err .. "\n" .. debug.traceback(th))
	end)
	Signal.bind(E.sched, Proxy.wrapAll)

	function E.recordError(where, msg)
		local first = string.split(msg, "\n")[1]
		local key = where .. ": " .. first
		for _, e in E.errors do
			if e.key == key then
				e.count += 1
				return
			end
		end
		table.insert(E.errors, { key = key, where = where, message = msg, count = 1, at = E.sched.now })
		local member = string.match(first, "([%w_]+) is not a valid member of ([%w_]+)")
		if member then
			note("missing member", string.match(first, "is not a valid member of ([%w_]+)") .. "." .. member)
		end
	end
	function E.output(kind, ...)
		local parts = table.pack(...)
		for i = 1, parts.n do
			parts[i] = tostring(parts[i])
		end
		local line = table.concat(parts, " ", 1, parts.n)
		table.insert(E.logs, { kind = kind, at = E.sched.now, text = line })
		if E.verbose then
			print(string.format("[%6.2f %s] %s", E.sched.now, kind, line))
		end
	end

	if not installed then
		installEvents()
		installInstanceShims()
		installServiceShims()
		installed = true
	end
	-- Enums newer than Lune's database are made up on first use, so a script can still compare them.
	local fakeEnums = {}
	E.Enum = setmetatable({}, {
		__index = function(_, k)
			if k == "GetEnums" then
				return function()
					return roblox.Enum:GetEnums()
				end
			end
			local ok, e = pcall(function()
				return roblox.Enum[k]
			end)
			if ok and e then
				return e
			end
			local fake = fakeEnums[k]
			if not fake then
				note("approximated", "Enum." .. tostring(k) .. " (not in Lune's database, made up)")
				fake = setmetatable({}, {
					__type = "Enum",
					__index = function(t, item)
						if item == "GetEnumItems" then
							return function()
								return {}
							end
						end
						local it = setmetatable({ Name = item, Value = 0, EnumType = t }, {
							__type = "EnumItem",
							__tostring = function()
								return "Enum." .. k .. "." .. item
							end,
						})
						rawset(t, item, it)
						return it
					end,
				})
				fakeEnums[k] = fake
			end
			return fake
		end,
	})
	E.globals = buildGlobals()

	local ws = game:GetService("Workspace")
	if not ws.CurrentCamera then
		local cam = Instance.new("Camera")
		cam.Parent = ws
		ws.CurrentCamera = cam
	end
	ws.CurrentCamera.CFrame = CFrame.lookAt(Vector3.new(0, 20, 40), Vector3.zero)

	local seconds = opts.seconds or 20
	local wantClient = opts.client ~= false
	local nPlayers = opts.players or 1

	for _, s in serverScripts() do
		runScript(s, "server")
	end

	local players = game:GetService("Players")
	local joinAt, spawnAt = 1.0, 1.5
	local joined = false
	local spawned = false
	while E.sched.now < seconds do
		E.sched:step(function(dt)
			local rs = game:GetService("RunService")
			signalOf(rs, "PreAnimation"):Fire(dt)
			signalOf(rs, "Stepped"):Fire(E.sched.now, dt)
			signalOf(rs, "PreSimulation"):Fire(dt)
			signalOf(rs, "PostSimulation"):Fire(dt)
			signalOf(rs, "Heartbeat"):Fire(dt)
			if E.clientStarted then
				signalOf(rs, "PreRender"):Fire(dt)
				signalOf(rs, "RenderStepped"):Fire(dt)
			end
		end)
		if not joined and nPlayers > 0 and E.sched.now >= joinAt then
			joined = true
			local first
			for i = 1, nPlayers do
				local p = joinPlayer(i)
				first = first or p
			end
			if wantClient then
				E.sched.current = "client"
				startClient(first)
				E.sched.current = "server"
				-- Scripted input: --press/--click times count from the start of the run.
				for _, step in opts.inputs or {} do
					E.sched:delay(math.max(0, step.at - E.sched.now), function()
						if step.kind == "press" then
							key(step.value, true)
							E.sched:wait(0.1)
							key(step.value, false)
						else
							click(step.value)
						end
					end)
				end
				if opts.driver then
					-- The driver shares the client's module cache, so it sees the same module state the game does.
					local env = table.clone(E.globals)
					env.require = requireFrom(E.game:GetService("ReplicatedStorage"))
					local ok, chunk = pcall(luau.load, opts.driver.source, {
						debugName = opts.driver.name,
						environment = env,
					})
					if ok then
						local th = coroutine.create(function()
							local fn = chunk()
							fn(driverApi())
						end)
						E.sched.side[th] = "client"
						E.sched.origin[th] = "driver"
						E.sched:resume(th)
					else
						E.recordError("driver", tostring(chunk))
					end
				end
			end
		end
		if joined and not spawned and E.sched.now >= spawnAt then
			spawned = true
			if safeGet(players, "CharacterAutoLoads", true) then
				for _, p in E.players do
					if not p.Character then
						spawnCharacter(p)
					end
				end
			end
		end
	end
	E.running = false

	return {
		seconds = E.sched.now,
		errors = E.errors,
		logs = E.logs,
		notes = E.notes,
		meshes = E.meshes,
		meshOf = E.meshOf,
		terrain = E.terrain,
		terrainColors = E.terrainColors,
		scripts = E.scriptsRun,
		resumes = E.sched.resumes,
		cost = E.sched.cost,
		fnCost = E.fnCost,
		fnCalls = E.fnCalls,
		stuck = E.sched:stuck(6),
		scanTime = E.sched.scanTime,
		maxQueue = E.sched.maxQueue,
		players = E.players,
		soundsPlayed = E.soundsPlayed,
	}
end

return Engine
