--!nocheck
-- RBXScriptSignal stand-in. Handlers run on the side (server or client) of the code that connected them.

local Signal = {}
Signal.__index = Signal

local Connection = {}
Connection.__index = Connection
Connection.__type = "RBXScriptConnection"

function Connection:Disconnect()
	self.Connected = false
end

local sched -- set by Signal.bind
local wrapAll = function(...)
	return ...
end

-- wrapper turns engine instances into the proxies scripts see, on their way into a handler.
function Signal.bind(scheduler, wrapper)
	sched = scheduler
	wrapAll = wrapper or wrapAll
end

function Signal.new(name: string?)
	return setmetatable({ name = name or "Signal", list = {}, waiting = {} }, Signal)
end
Signal.__type = "RBXScriptSignal"

function Signal:Connect(fn: (...any) -> ())
	assert(type(fn) == "function", "Attempt to connect failed: Passed value is not a function")
	local running = coroutine.running()
	local c = setmetatable(
		{ Connected = true, fn = fn, side = sched.current, origin = running and sched.origin[running] },
		Connection
	)
	table.insert(self.list, c)
	self:flush()
	return c
end
Signal.connect = Signal.Connect
Signal.ConnectParallel = Signal.Connect

function Signal:Once(fn: (...any) -> ())
	local c
	c = self:Connect(function(...)
		c:Disconnect()
		fn(...)
	end)
	return c
end

function Signal:Wait()
	local th = coroutine.running()
	table.insert(self.waiting, th)
	if sched then
		sched.parked[th] = self.name
	end
	self:flush()
	return coroutine.yield()
end

function Signal:Fire(...)
	local list = table.clone(self.list)
	local keep = {}
	for _, c in self.list do
		if c.Connected then
			table.insert(keep, c)
		end
	end
	self.list = keep
	for _, c in list do
		if c.Connected then
			local th = coroutine.create(c.fn)
			sched.side[th] = c.side
			sched.origin[th] = c.origin
			sched:resume(th, wrapAll(...))
		end
	end
	local waiting = self.waiting
	self.waiting = {}
	for _, th in waiting do
		if sched then
			sched.parked[th] = nil
		end
		sched:resume(th, wrapAll(...))
	end
end

-- Remote events hold what arrives while nobody listens and hand it to the first listener,
-- like Roblox does for a client whose scripts connect after the server already spoke.
function Signal:FireQueued(...)
	if #self.list > 0 or #self.waiting > 0 then
		self:Fire(...)
		return
	end
	self.queued = self.queued or {}
	table.insert(self.queued, table.pack(...))
end

function Signal:flush()
	local q = self.queued
	if not q then
		return
	end
	self.queued = nil
	sched:defer(function()
		for _, args in q do
			self:Fire(table.unpack(args, 1, args.n))
		end
	end)
end

function Signal:count(): number
	local n = 0
	for _, c in self.list do
		if c.Connected then
			n += 1
		end
	end
	return n
end

return Signal
