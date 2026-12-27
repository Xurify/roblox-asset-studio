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
	elseif a == "--press" or a == "--click" then
		-- "E@3" or "E@3,Space@5": key (or button label) and the second to do it at
		opts.inputs = opts.inputs or {}
		for item in string.gmatch(args[i + 1], "[^,]+") do
			local value, at = string.match(item, "^(.-)@([%d.]+)$")
			table.insert(opts.inputs, {
				kind = if a == "--press" then "press" else "click",
				value = value or item,
				at = tonumber(at) or 2,
			})
		end
		i += 1
	elseif a == "--driver" then
		opts.driver = { name = args[i + 1], source = fs.readFile(args[i + 1]) }
		i += 1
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

-- Numbered before the scripts run, so a part can be found again in the untouched file.
local numberOf = {}
for number, inst in game:GetService("Workspace"):GetDescendants() do
	numberOf[inst] = number
end

local run = nil
if opts.run then
	run = Engine.run(game, {
		seconds = opts.run,
		client = opts.client,
		players = opts.players,
		device = opts.device,
		verbose = opts.verbose,
		profile = opts.profile,
		inputs = opts.inputs,
		driver = opts.driver,
	})
end
local runTime = os.clock() - started - loadTime

local scene = Scene.build(game, {
	numberOf = numberOf,
	meshOf = run and run.meshOf,
	meshFromContent = function(content)
		local obj = run and Engine.objectOf(content)
		return obj and obj.__mesh and obj:bake()
	end,
	imageFromContent = function(content)
		local obj = run and Engine.objectOf(content)
		return obj and obj.__image and obj
	end,
	terrain = run and run.terrain,
	terrainColors = run and run.terrainColors,
})
scene.source = string.match(input, "[^/\\]+$")
scene.simulated = opts.run or 0

-- Mesh data goes into <scene>.bin: positions as float32, normals and colours as bytes.
-- JSON numbers for a 250k-triangle scene would be about 100 MB; this is about 12.
local total = 0
for _, m in scene.meshes do
	local count = #m.p // 3
	m.count = count
	m.offset = total
	total += count * 12
	total += (if m.n then count * 4 else 0) + (if m.c then count * 4 else 0)
	total += if m.uv then count * 8 else 0
end
-- Painted images follow as RGBA bytes, at most 512 pixels a side.
local MAX_IMAGE = 512
for _, img in scene.images do
	local step = math.max(1, math.ceil(math.max(img.w, img.h) / MAX_IMAGE))
	img.step = step
	img.sw, img.sh = img.w // step, img.h // step
	img.offset = total
	total += img.sw * img.sh * 4
end
local bin = buffer.create(math.max(total, 4))
for _, m in scene.meshes do
	local at = m.offset
	for i = 1, #m.p do
		buffer.writef32(bin, at, m.p[i])
		at += 4
	end
	if m.n then
		for i = 0, m.count - 1 do
			for k = 1, 3 do
				buffer.writei8(bin, at + k - 1, math.clamp(math.round(m.n[i * 3 + k] * 127), -127, 127))
			end
			at += 4
		end
	end
	if m.c then
		for i = 0, m.count - 1 do
			for k = 1, 3 do
				buffer.writeu8(bin, at + k - 1, math.clamp(math.round(m.c[i * 3 + k] * 255), 0, 255))
			end
			at += 4
		end
	end
	if m.uv then
		for i = 1, #m.uv do
			buffer.writef32(bin, at, m.uv[i])
			at += 4
		end
	end
	m.hasN = m.n ~= nil
	m.hasC = m.c ~= nil
	m.hasUV = m.uv ~= nil
	m.p, m.n, m.c, m.uv = nil, nil, nil, nil
end
for _, img in scene.images do
	if img.step == 1 then
		buffer.copy(bin, img.offset, img.buf, 0, img.w * img.h * 4)
	else
		for y = 0, img.sh - 1 do
			for x = 0, img.sw - 1 do
				buffer.writeu32(
					bin,
					img.offset + (y * img.sw + x) * 4,
					buffer.readu32(img.buf, ((y * img.step) * img.w + x * img.step) * 4)
				)
			end
		end
	end
	img.w, img.h = img.sw, img.sh
	img.buf, img.sw, img.sh, img.step = nil, nil, nil, nil
end
scene.bin = string.match(output, "[^/\\]+$"):gsub("%.json$", "") .. ".bin"
fs.writeFile(string.gsub(output, "%.json$", "") .. ".bin", bin)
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
		"placeview: %d parts, %d meshes, %d images, %d lights, %d terrain fills  (load %.2fs, run %.2fs)",
		scene.stats.parts,
		#scene.meshes,
		#scene.images,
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
if run and run.stuck and #run.stuck > 0 then
	print("still waiting at the end (busy loops first):")
	for _, t in run.stuck do
		print(string.format("  %s, %s: %s", t.who, t.why, t.where))
	end
end
for why, n in scene.stats.placeholders do
	print(string.format("placeholder: %s x%d", why, n))
end
