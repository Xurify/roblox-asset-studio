--!nocheck
-- Simulated clock and thread scheduler: task.wait, task.spawn, task.defer and task.delay
-- run on simulated seconds, so a 30-second boot takes as long as the code needs, not 30 seconds.

export type Side = "server" | "client"

local Scheduler = {}
Scheduler.__index = Scheduler

local FRAME = 1 / 60

function Scheduler.new(onError: (string, thread) -> ())
	local self = setmetatable({}, Scheduler)
	self.now = 0
	self.frame = 0
	self.queue = {}
	self.seq = 0
	self.onError = onError
	self.side = {} :: { [thread]: Side }
	self.current = "server" :: Side
	self.cancelled = {} :: { [thread]: boolean }
	-- Which script started a thread, so an error deep inside a callback still names its script.
	self.origin = setmetatable({}, { __mode = "k" }) :: { [thread]: string }
	self.resumes = 0
	-- For the stuck report: how often each thread waited, and which signal it waits on now.
	self.waits = setmetatable({}, { __mode = "k" }) :: { [thread]: number }
	self.parked = setmetatable({}, { __mode = "k" }) :: { [thread]: string }
	self.all = setmetatable({}, { __mode = "k" }) :: { [thread]: boolean }
	self.cost = {} :: { [string]: number } -- seconds of real time per script, nested resumes counted twice
	return self
end

function Scheduler:sideOf(th: thread): Side
	return self.side[th] or self.current
end

function Scheduler:resume(th: thread, ...)
	if self.cancelled[th] or coroutine.status(th) ~= "suspended" then
		return
	end
	local before = self.current
	self.current = self.side[th] or before
	self.resumes += 1
	self.all[th] = true
	local t0 = os.clock()
	local ok, err = coroutine.resume(th, ...)
	local spent = os.clock() - t0
	local who = self.origin[th] or "?"
	self.cost[who] = (self.cost[who] or 0) + spent
	self.current = before
	if not ok then
		self.onError(tostring(err), th)
	end
end

function Scheduler:thread(f: any, side: Side?): thread
	local th = if type(f) == "thread" then f else coroutine.create(f)
	if not self.side[th] then
		self.side[th] = side or self.current
	end
	if not self.origin[th] then
		local running = coroutine.running()
		self.origin[th] = running and self.origin[running]
	end
	return th
end

function Scheduler:spawn(f: any, ...): thread
	local th = self:thread(f)
	self:resume(th, ...)
	return th
end

function Scheduler:push(at: number, th: thread, kind: string, args: { any }?)
	self.seq += 1
	table.insert(
		self.queue,
		{ at = at, seq = self.seq, th = th, kind = kind, args = args, start = self.now, frame = self.frame }
	)
end

function Scheduler:defer(f: any, ...): thread
	local th = self:thread(f)
	self:push(self.now, th, "args", table.pack(...))
	return th
end

function Scheduler:delay(t: number?, f: any, ...): thread
	local th = self:thread(f)
	self:push(self.now + math.max(t or 0, 0), th, "args", table.pack(...))
	return th
end

-- Yields the running thread; resumes on the first frame at or after `t` simulated seconds.
function Scheduler:wait(t: number?): number
	local th = coroutine.running()
	self.waits[th] = (self.waits[th] or 0) + 1
	self:push(self.now + math.max(t or 0, 0), th, "wait")
	local elapsed = coroutine.yield()
	return elapsed
end

-- Threads that never finished: busy waits that looped most, then threads parked on a signal.
-- Each entry names the thread's script and where it is waiting.
function Scheduler:stuck(limit: number): { { who: string, why: string, where: string } }
	local out = {}
	local function where(th: thread): string
		local tb = debug.traceback(th) or ""
		local lines = {}
		for line in string.gmatch(tb, "[^\n]+") do
			if not string.find(line, "[/\\]engine[/\\]") and not string.find(line, "stack traceback", 1, true) then
				table.insert(lines, (string.gsub(line, "^%s+", "")))
			end
			if #lines >= 4 then
				break
			end
		end
		return table.concat(lines, " < ")
	end
	local loops = {}
	for th, n in self.waits do
		if n >= 60 and coroutine.status(th) == "suspended" and not self.cancelled[th] then
			table.insert(loops, { th = th, n = n })
		end
	end
	table.sort(loops, function(a, b)
		return a.n > b.n
	end)
	for i = 1, math.min(limit, #loops) do
		local th = loops[i].th
		table.insert(out, { who = self.origin[th] or "?", why = loops[i].n .. " waits", where = where(th) })
	end
	-- every other suspended thread, grouped by where it stopped
	local seen = {}
	for _, t in out do
		seen[t.where] = true
	end
	local groups = {}
	for th in self.all do
		if coroutine.status(th) == "suspended" and not self.cancelled[th] and (self.waits[th] or 0) < 60 then
			local w = where(th)
			if w == "" then
				w = "(engine only) " .. string.gsub(string.sub(debug.traceback(th) or "", 1, 300), "\n", " | ")
			end
			if not seen[w] then
				local g = groups[w]
				if not g then
					g = { who = self.origin[th] or "?", n = 0, why = self.parked[th], where = w }
					groups[w] = g
				end
				g.n += 1
			end
		end
	end
	local rest = {}
	for _, g in groups do
		table.insert(rest, g)
	end
	table.sort(rest, function(a, b)
		return a.n > b.n
	end)
	for i = 1, math.min(limit, #rest) do
		local g = rest[i]
		local why = (if g.why then "waits on " .. g.why else "suspended") .. (if g.n > 1 then " x" .. g.n else "")
		table.insert(out, { who = g.who, why = why, where = g.where })
	end
	return out
end

function Scheduler:cancel(th: thread)
	self.cancelled[th] = true
	if coroutine.status(th) == "suspended" then
		pcall(coroutine.close, th)
	end
end

-- Runs every thread that is due now. New zero-delay work (task.defer) runs in the same pass.
function Scheduler:runDue()
	local guard = 0
	while true do
		local best, bestIndex = nil, nil
		local scan0 = os.clock()
		self.maxQueue = math.max(self.maxQueue or 0, #self.queue)
		for i, item in self.queue do
			-- A wait never resumes in the frame it was made in, so `while true do task.wait() end` cannot spin.
			local due = item.at <= self.now + 1e-9 and (item.kind ~= "wait" or item.frame < self.frame)
			if due and (best == nil or item.at < best.at or (item.at == best.at and item.seq < best.seq)) then
				best, bestIndex = item, i
			end
		end
		self.scanTime = (self.scanTime or 0) + os.clock() - scan0
		if not best then
			return
		end
		table.remove(self.queue, bestIndex)
		if best.kind == "wait" then
			self:resume(best.th, self.now - best.start, self.now)
		else
			local a = best.args or { n = 0 }
			self:resume(best.th, table.unpack(a, 1, a.n))
		end
		guard += 1
		if guard > 200000 then
			self.onError("scheduler: more than 200000 resumes in one frame, stopping this frame", coroutine.running())
			return
		end
	end
end

-- One simulated frame: advance the clock, run frame callbacks, then due threads.
function Scheduler:step(onFrame: ((number) -> ())?)
	self.now += FRAME
	self.frame += 1
	if onFrame then
		onFrame(FRAME)
	end
	self:runDue()
end

function Scheduler:idle(): boolean
	return #self.queue == 0
end

Scheduler.FRAME = FRAME

return Scheduler
