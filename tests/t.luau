--!nocheck
-- A tiny test helper: T.test(name, fn), T.eq, T.near, T.ok. Failures are collected, not thrown.
local T = { cases = {} }

function T.test(name: string, fn: () -> ())
	table.insert(T.cases, { name = name, fn = fn })
end

local function fail(msg)
	error(msg, 3)
end

function T.eq(a, b, msg)
	if a ~= b then
		fail(string.format("%s: expected %s, got %s", msg or "eq", tostring(b), tostring(a)))
	end
end

function T.near(a, b, tol, msg)
	if type(a) ~= "number" or math.abs(a - b) > tol then
		fail(string.format("%s: expected %s +- %s, got %s", msg or "near", tostring(b), tostring(tol), tostring(a)))
	end
end

function T.ok(v, msg)
	if not v then
		fail(msg or "expected a value")
	end
end

return T
