--!nocheck
-- lune run lune/export <place.rbxl|.rbxlx|.rbxm> <scene.json> [--run SECONDS] [--server-only] [--players N]
--                      [--device desktop|phone] [--verbose] [--report report.json]
-- Without --run the file is drawn as saved. With --run the place's scripts run first, on a simulated clock.

local fs = require("@lune/fs")
local process = require("@lune/process")
local roblox = require("@lune/roblox")
local serde = require("@lune/serde")

local Engine = require("./engine/Engine")
local Scene = require("./Scene")

local args = process.args
local input, output = args[1], args[2]
if not input or not output then
	print("usage: lune run lune/export <place.rbxl> <scene.json> [--run SECONDS] [--server-only] [--verbose]")
	process.exit(2)
end

local opts = { run = nil, client = true, players = 1, device = "desktop", verbose = false, report = nil }
local i = 3
while i <= #args do
	local a = args[i]
	if a == "--run" then
		opts.run = tonumber(args[i + 1])
		i += 1
	elseif a == "--server-only" then
		opts.client = false
	elseif a == "--players" then
		opts.players = tonumber(args[i + 1]) or 1
		i += 1
	elseif a == "--device" then
		opts.device = args[i + 1]
		i += 1
	elseif a == "--verbose" then
		opts.verbose = true
	elseif a == "--profile" then
		opts.profile = true
	elseif a == "--report" then
		opts.report = args[i + 1]
		i += 1
	end
	i += 1
end

local started = os.clock()
local bytes = fs.readFile(input)
local game
local lower = string.lower(input)
if string.match(lower, "%.rbxm$") or string.match(lower, "%.rbxmx$") then
	game = roblox.Instance.new("DataModel")
	local ws = game:GetService("Workspace")
	for _, inst in roblox.deserializeModel(bytes) do
		inst.Parent = ws
	end
else
	game = roblox.deserializePlace(bytes)
end
local loadTime = os.clock() - started

local run = nil
if opts.run then
	run = Engine.run(game, {
		seconds = opts.run,
		client = opts.client,
		players = opts.players,
		device = opts.device,
		verbose = opts.verbose,
		profile = opts.profile,
	})
end
local runTime = os.clock() - started - loadTime

local scene = Scene.build(game, {
	meshOf = run and run.meshOf,
	meshFromContent = function(content)
		local obj = run and Engine.objectOf(content)
		return obj and obj.__mesh and obj:bake()
	end,
	terrain = run and run.terrain,
	terrainColors = run and run.terrainColors,
})
scene.source = string.match(input, "[^/\\]+$")
scene.simulated = opts.run or 0
fs.writeFile(output, serde.encode("json", scene))

local report = {
	file = input,
	loadSeconds = loadTime,
	runSeconds = runTime,
	simulated = opts.run or 0,
	parts = scene.stats.parts,
	meshes = #scene.meshes,
	lights = #scene.lights,
	terrain = #scene.terrain,
	placeholders = scene.stats.placeholders,
}
if run then
	report.scripts = run.scripts
	report.resumes = run.resumes
	report.notes = run.notes
	report.errors = {}
	for _, e in run.errors do
		table.insert(report.errors, { where = e.where, count = e.count, at = e.at, message = e.message })
	end
	report.logs = run.logs
	report.cost = run.cost
end
if opts.report then
	fs.writeFile(opts.report, serde.encode("json", report, true))
end

print(
	string.format(
		"placeview: %d parts, %d meshes, %d lights, %d terrain fills  (load %.2fs, run %.2fs)",
		scene.stats.parts,
		#scene.meshes,
		#scene.lights,
		#scene.terrain,
		loadTime,
		runTime
	)
)
if run then
	print(
		string.format(
			"scripts: %d server, %d client; %d script errors",
			run.scripts.server,
			run.scripts.client,
			#run.errors
		)
	)
	for n, e in run.errors do
		if n > 8 then
			print(string.format("  ... %d more in the report", #run.errors - 8))
			break
		end
		print(string.format("  [%5.1fs x%d] %s", e.at, e.count, string.sub(e.key, 1, 220)))
	end
	local missing = run.notes["missing member"]
	if missing then
		local list = {}
		for k, n in missing do
			table.insert(list, k .. " x" .. n)
		end
		table.sort(list)
		print("not emulated yet: " .. table.concat(list, ", "))
	end
end
if run then
	local costs = {}
	for who, t in run.cost do
		table.insert(costs, { who = who, t = t })
	end
	table.sort(costs, function(a, b)
		return a.t > b.t
	end)
	local line = {}
	for n, c in costs do
		if n > 4 then
			break
		end
		table.insert(line, string.format("%s %.1fs", string.match(c.who, "[^.]+$"), c.t))
	end
	print("slowest scripts: " .. table.concat(line, ", "))
	if opts.profile then
		local fns = {}
		for k, t in run.fnCost do
			table.insert(fns, { k = k, t = t, n = run.fnCalls[k] })
		end
		table.sort(fns, function(a, b)
			return a.t > b.t
		end)
		for n, f in fns do
			if n > 15 then
				break
			end
			print(string.format("  %7.2fs %6dx  %s", f.t, f.n, f.k))
		end
	end
	print(
		string.format(
			"scheduler: %d resumes, queue scan %.2fs, longest queue %d",
			run.resumes,
			run.scanTime or 0,
			run.maxQueue or 0
		)
	)
end
for why, n in scene.stats.placeholders do
	print(string.format("placeholder: %s x%d", why, n))
end
