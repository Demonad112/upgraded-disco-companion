-- luajit tools/pob2/resave.lua < build.xml > resaved.xml
-- Loads a decoded PoB2 export XML in headless PoB (vendor/pob2, unmodified) and prints what PoB would save now
-- (build:SaveDB), so PlayerStat / MinionStat / FullDPSSkill are recomputed by the pinned PoB, as the desktop app does on
-- Save. scripts/pob2/resave.mjs wraps it (decode before, re-encode after). Exit 0 written, 1 PoB could not load the build.
local xml = io.read("*a") -- read stdin before PoB starts
if not xml or not xml:find("<PathOfBuilding2", 1, true) then
	io.stderr:write("resave.lua: stdin is not a PoB2 export XML (<PathOfBuilding2>)\n")
	os.exit(2)
end
local dir = debug.getinfo(1, "S").source:sub(2):match("^(.*)[/\\]") or "."
local pob = dofile(dir .. "/headless.lua")
local loadError = pob.load(xml)
if loadError then
	io.stderr:write("resave.lua: PoB could not load the build: " .. tostring(loadError) .. "\n")
	os.exit(1)
end
io.stdout:write(pob.saveXml(), "\n")
io.stdout:flush()
os.exit(0)
