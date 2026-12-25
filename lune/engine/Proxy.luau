--!nocheck
-- Scripts never touch Lune's instances directly: each one is seen through a proxy table.
-- The proxy looks up members in our own shim registry first, so any property or method can be
-- emulated, including ones Lune already defines (Position, ViewportSize, CollectionService:AddTag).
-- It also notices writes, so ChildAdded, AttributeChanged and Changed fire when things happen.

local roblox = require("@lune/roblox")

local Proxy = {}

local db = roblox.getReflectionDatabase()

local rawOf = {} -- proxy -> instance
local proxyOf = {} -- instance -> proxy
local registry = {} -- class -> { props = {}, methods = {} }
local resolved = {} -- ClassName -> merged members
local nativeWrappers = {} -- member name -> wrapper that calls Lune's own method
-- Values for properties Lune cannot store ("malformed property info"), kept beside the instance.
local shadow = setmetatable({}, { __mode = "k" })

local hooks = {
	afterSet = nil :: ((any, string, any) -> ())?,
	setParent = nil :: ((any, any) -> ())?,
	missing = nil :: ((string, string) -> ())?,
}
Proxy.hooks = hooks

local function chainOf(className: string): { string }
	local out = {}
	local name = className
	while name do
		table.insert(out, 1, name)
		local c = db:GetClass(name)
		name = c and c.Superclass
	end
	return out
end

local function membersFor(className: string)
	local m = resolved[className]
	if m then
		return m
	end
	m = { props = {}, methods = {}, bound = {} }
	for _, cls in chainOf(className) do
		local r = registry[cls]
		if r then
			for k, v in r.props do
				m.props[k] = v
			end
			for k, v in r.methods do
				m.methods[k] = v
			end
		end
	end
	resolved[className] = m
	return m
end

local function entry(class: string)
	local r = registry[class]
	if not r then
		r = { props = {}, methods = {} }
		registry[class] = r
	end
	table.clear(resolved)
	return r
end

function Proxy.method(class: string, name: string, fn)
	entry(class).methods[name] = fn
end

-- generic: registered on every class without knowing which really has it (events), so a child
-- with the same name wins, as it would in Roblox on a class without that member.
function Proxy.prop(class: string, name: string, get, set, generic: boolean?)
	entry(class).props[name] = { get = get, set = set, generic = generic }
end

local function isRaw(v): boolean
	return type(v) == "userdata" and typeof(v) == "Instance"
end

local MT = {}
MT.__type = "Instance"

local function rawIndex(inst, key)
	return inst[key]
end

local wrap

-- Instances (and arrays or dictionaries of them, one level deep) on their way to a script.
local function wrapValue(v)
	if isRaw(v) then
		return wrap(v)
	end
	if type(v) == "table" and getmetatable(v) == nil then
		for k, x in v do
			if isRaw(x) then
				v[k] = wrap(x)
			end
		end
	end
	return v
end

function wrap(inst)
	if inst == nil then
		return nil
	end
	local p = proxyOf[inst]
	if not p then
		p = setmetatable({}, MT)
		proxyOf[inst] = p
		rawOf[p] = inst
	end
	return p
end

local function unwrap(v)
	local r = rawOf[v]
	if r then
		return r
	end
	return v
end

-- Arguments for Lune's own methods: proxies, and proxies inside plain tables, become instances.
local function unwrapDeep(v)
	local r = rawOf[v]
	if r then
		return r
	end
	if type(v) == "table" and getmetatable(v) == nil then
		local copy = {}
		for k, x in v do
			copy[k] = rawOf[x] or x
		end
		return copy
	end
	return v
end

local function wrapAll(...)
	local n = select("#", ...)
	if n == 1 then
		return wrapValue((...))
	end
	local t = table.pack(...)
	for i = 1, t.n do
		t[i] = wrapValue(t[i])
	end
	return table.unpack(t, 1, t.n)
end

local function unwrapAll(deep: boolean, ...)
	local t = table.pack(...)
	for i = 1, t.n do
		t[i] = if deep then unwrapDeep(t[i]) else unwrap(t[i])
	end
	return table.unpack(t, 1, t.n)
end

-- A value for a property Lune has no default for, from the property's type in the database.
local DEFAULTS = {
	Vector3 = function()
		return roblox.Vector3.zero
	end,
	Vector2 = function()
		return roblox.Vector2.zero
	end,
	CFrame = function()
		return roblox.CFrame.identity
	end,
	Color3 = function()
		return roblox.Color3.new(0, 0, 0)
	end,
	Bool = function()
		return false
	end,
	Float32 = function()
		return 0
	end,
	Float64 = function()
		return 0
	end,
	Int32 = function()
		return 0
	end,
	Int64 = function()
		return 0
	end,
	String = function()
		return ""
	end,
	Content = function()
		return roblox.Content.none
	end,
	ContentId = function()
		return ""
	end,
	UDim2 = function()
		return roblox.UDim2.new()
	end,
	UDim = function()
		return roblox.UDim.new()
	end,
	Ref = function()
		return nil
	end,
}

local function defaultFor(inst, key)
	local cls = db:GetClass(inst.ClassName)
	while cls do
		local p = cls.Properties[key]
		if p then
			local dt = p.Datatype
			local make = DEFAULTS[dt]
			if make then
				return true, make()
			end
			local enumName = string.match(dt, "^Enum%.(.+)$")
			if enumName then
				local items = roblox.Enum[enumName]:GetEnumItems()
				return true, items[1]
			end
			return false, nil
		end
		cls = cls.Superclass and db:GetClass(cls.Superclass)
	end
	return false, nil
end

local function nativeMethod(name: string)
	local w = nativeWrappers[name]
	if not w then
		w = function(self, ...)
			local inst = rawOf[self] or self
			return wrapAll(inst[name](inst, unwrapAll(true, ...)))
		end
		nativeWrappers[name] = w
	end
	return w
end

local function shimMethod(m, name: string, fn)
	local w = m.bound[name]
	if not w then
		w = function(self, ...)
			return wrapAll(fn(rawOf[self] or self, unwrapAll(false, ...)))
		end
		m.bound[name] = w
	end
	return w
end

function Proxy.get(inst, key)
	local m = membersFor(inst.ClassName)
	local p = m.props[key]
	if p then
		return p.get(inst)
	end
	local f = m.methods[key]
	if f then
		return f
	end
	local ok, v = pcall(rawIndex, inst, key)
	if ok then
		return v
	end
	if string.find(tostring(v), "missing default value", 1, true) then
		local found, d = defaultFor(inst, key)
		if found then
			if hooks.missing then
				hooks.missing(inst.ClassName, key)
			end
			return d
		end
	end
	error(v, 0)
end

local function clean(msg: string): string
	return string.match(msg, "^(.-)\n%[Stack Begin%]") or msg
end
Proxy.clean = clean

MT.__index = function(self, key)
	local inst = rawOf[self]
	local m = membersFor(inst.ClassName)
	local p = m.props[key]
	if p then
		if p.generic then
			local child = inst:FindFirstChild(key)
			if child then
				return wrap(child)
			end
		end
		return wrapValue(p.get(inst))
	end
	local f = m.methods[key]
	if f then
		return shimMethod(m, key, f)
	end
	local ok, v = pcall(rawIndex, inst, key)
	if not ok then
		local msg = tostring(v)
		if string.find(msg, "malformed property info", 1, true) then
			local held = shadow[inst]
			if held and held[key] ~= nil then
				return wrapValue(held[key])
			end
			local found, d = defaultFor(inst, key)
			return if found then d else nil
		end
		if string.find(msg, "missing default value", 1, true) then
			local found, d = defaultFor(inst, key)
			if found then
				if hooks.missing then
					hooks.missing(inst.ClassName, key)
				end
				return d
			end
		end
		-- Keep the engine's wording, without Lune's stack dump.
		error(clean(msg), 2)
	end
	if type(v) == "function" then
		return nativeMethod(key)
	end
	return wrapValue(v)
end

function Proxy.set(inst, key, value)
	local m = membersFor(inst.ClassName)
	local p = m.props[key]
	if p then
		if not p.set then
			error("Unable to assign property " .. key .. ". Property is read only", 3)
		end
		p.set(inst, value)
	elseif key == "Parent" and hooks.setParent then
		hooks.setParent(inst, value)
		return
	else
		local ok, err = pcall(function()
			inst[key] = value
		end)
		if not ok then
			if not string.find(tostring(err), "malformed property info", 1, true) then
				error(err, 0)
			end
			shadow[inst] = shadow[inst] or {}
			shadow[inst][key] = value
		end
	end
	if hooks.afterSet then
		hooks.afterSet(inst, key, value)
	end
end

MT.__newindex = function(self, key, value)
	local inst = rawOf[self]
	local ok, err = pcall(Proxy.set, inst, key, unwrapDeep(value))
	if not ok then
		error(clean(tostring(err)), 2)
	end
end

MT.__tostring = function(self)
	return rawOf[self].Name
end

Proxy.wrap = wrap
Proxy.unwrap = unwrap
Proxy.unwrapDeep = unwrapDeep
Proxy.wrapValue = wrapValue
Proxy.wrapAll = wrapAll
Proxy.isProxy = function(v)
	return rawOf[v] ~= nil
end
Proxy.isRaw = isRaw
Proxy.chainOf = chainOf

return Proxy
