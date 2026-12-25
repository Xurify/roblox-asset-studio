--!nocheck
-- lune run tests/run            runs every *.spec.luau in tests/
local fs = require("@lune/fs")
local process = require("@lune/process")

local passed, failed = 0, 0
local files = {}
for _, name in fs.readDir("tests") do
	if string.match(name, "%.spec%.luau$") then
		table.insert(files, name)
	end
end
table.sort(files)
for _, file in files do
	local T = require("./" .. string.gsub(file, "%.luau$", ""))
	for _, case in T.cases do
		local ok, err = pcall(case.fn)
		if ok then
			passed += 1
			print("ok    " .. file .. " :: " .. case.name)
		else
			failed += 1
			print("FAIL  " .. file .. " :: " .. case.name .. "\n      " .. tostring(err))
		end
	end
	table.clear(T.cases)
end
print(string.format("%d passed, %d failed", passed, failed))
process.exit(if failed > 0 then 1 else 0)
