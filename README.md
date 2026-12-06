# Deep Heat: The Geothermal Engineering Sandbox Game

Students play an on-site geothermal engineer. They place sensors to "see" an
invisible reservoir, drill wells, build a power station block by block, and sell
electricity into a grid alongside hydro, wind, solar and gas.

![Two stations seen from the overhead view: a double-flash station (wells, separator, LP flash vessel, turbine hall, cooling tower, substation, pipeline to two injection wells) and a small binary station on the left](docs/img/station-overview.jpg)

| First person | Underground cut-away |
|---|---|
| ![Walking up to the station in first person](docs/img/first-person.jpg) | ![The cut-away view with true temperatures and the depth cursor](docs/img/underground.jpg) |

## Running it

**Easiest:** double-click `Play Deep Heat.bat`. It starts a small local server
and opens the game in its own Edge window, where mouse-look works properly.
Close the minimised "Deep Heat server" window to stop the server.

It is plain HTML/JS with no build step, but browsers block scripts from `file://`,
so to run it by hand you need to serve the folder:

```powershell
python -m http.server 8766
```

Then open http://localhost:8766. (Three.js loads from a CDN; for offline
classrooms download `three.min.js` r128 into `js/` and change the `<script>` tag
in `index.html`.)

## Controls

**First person** (default) works like Minecraft. Click once and the mouse only steers your view, with no cursor on screen.

- **Esc** opens the pause menu, which stops the game clock. From there you can go back to the game, open the field computer, switch to overhead view, read the notes, save, change the options (daylight, graphics, full screen) or save and quit.
- The **💻 field computer** is hotbar slot 1. Click with it, or press Tab with any tool, and it fills the screen. The mouse is then free to click its tabs: Map, Section, Wells, Plant, Grid and Notes. Its top bar also holds game speed, overhead view and the menu. Close it (Tab, Esc or ✕) and the mouse goes back to steering.
- In first person the top bar of the game screen only shows information. Its buttons have moved onto the computer.
- Some embedded previews refuse to capture the mouse. There the view follows the cursor without dragging and keeps turning while the cursor rests at the screen edge.

| Action | Input |
|---|---|
| Walk / run / jump | WASD / Shift / Space |
| Pick a tool | 1–0 pick a slot; **tap Shift** or **↑ / ↓** to flip between the two pages of 10 tools; mouse wheel, ← / → or [ ] cycle through all of them |
| Use tool at the crosshair | Left-click (reach ≈ 90 m) |
| Rotate building | R or right-click |
| Inspect whatever you're aiming at | E |
| Field computer (map, cross-section, wells, plant, grid, speed) | Slot 1 + click, or Tab (M opens the map) |
| Pause menu | Esc |
| Overhead view | V |
| Stop / start the clock | P |
| Notes | H |

**The hotbar** shows 10 slots at a time, so nothing ever needs scrolling. Page 1 holds the computer, survey and drilling tools and pipes. Page 2 holds the plant buildings, flags and demolish. The **1/2 ⇧** box on its left shows the page. Flipping keeps you on the same slot number, so 3 on page 1 becomes 3 on page 2. (Shift held down while walking is still run.) Arrow ↑ / ↓ no longer walk in first person; use W / S.

**Overhead view (V)**: left-drag pans, right-drag orbits, the wheel zooms, and U cuts away the ground.
- **Where am I pointing?** A label follows the cursor. "▦ Ground surface" means you are on a surface tile. "⛏ Underground block · 800–900 m" means you are on a block inside the cut-away, and a cyan line runs from it up to the surface above it.
- **Building tools only aim at the surface.** With a building, pipe, MT, seismic, sample or demolish tool, the cursor ignores the underground slices and picks the ground tile, so you can't place a building "inside" the reservoir by accident.
- **📍 YOU** marks your character with a white pole. In the cut-away it runs the full depth, so you can see which column you are standing over.

**Time**:
- **▶ Normal** speed (the default) makes one in-game day last 20 real minutes, like Minecraft. The sky follows the game clock: dawn, dusk and night.
- **1 day/s** and **1 wk/s** fast-forward through drilling, heat-up and long-term production. While fast-forwarding, the sky stays light.
- **⏩ +1 day / ⏩ +7 days** (on the field computer's top bar) jump ahead by exactly that much in about a second, then carry on at Normal. You can't forget to switch them off, so they're the safe way to wait for a rig or a heat-up.
- Change speed on the field computer's top bar. P stops and starts the clock.
- Daylight (day/night cycle, always day, always night) is in the pause menu.

**Waypoint flags (🚩, or press F)**: mark spots you want to come back to.
- Place them in first person, in the overhead view, or on an underground block in the cut-away view. An underground flag records that depth.
- In first person each flag shows a coloured light beam you can see from anywhere, labelled with its letter, depth and distance.
- Flags appear on the computer's Map tab, which lists them with ✕ buttons to remove them. Clicking a flag again with the tool also removes it. You can have up to 12 flags.

**Graphics**: choose High or Low on the start screen or in ☰ Menu. Low suits school laptops. It turns off shadows and grass tufts, shows about a third of the trees, renders at 1× pixel ratio and draws the fog closer. The simulation itself is the same. Each computer remembers its choice, and the game suggests Low if it runs below 24 fps.

The walkable map is compressed 20×: each 10 m tile stands for a 200 m model column.

## Drilling, the realistic way

You never pick a target depth. You set up a rig and drill step by step, deciding as the data comes in:

- **Cuttings**: rock type plus alteration minerals. Smectite clay marks the cap; epidote means more than 240 °C.
- **Mud-return temperatures**: these read much cooler than the rock.
- **Circulation losses**: these show permeable feed zones. A total loss also gives the standing water level, which indicates reservoir pressure.
- **Your decisions**: run production casing when you choose, run injection tests, then stop and complete.
- **Heat-up**: after about 10 days of heat-up you get the stable temperature and pressure logs and the discharge test.

Rig mobilisation and day rates are charged as you go.

![The Wells tab while drilling: cuttings, mud-return temperatures and mud losses, with the rig paused for a decision](docs/img/wells-tab.jpg)

Field Notes → **Good drilling habits** compares two logs from the same field. One well has its casing shoe just below the clay cap. The other was cased straight through its feed zones and won't flow.

![The Good drilling habits note with two example well logs](docs/img/habits-note.jpg)

## What is simulated

- **Reservoir** (`js/reservoir.js`): 32×32×24 finite-volume grid (6.4 × 6.4 × 2.4 km),
  Darcy flow with buoyancy, implicit pressure (preconditioned CG) and energy
  equations, boiling-point-for-depth limit, hot upflow at the base, cold
  recharge at the sides. Natural state is computed for each new field. Design
  inspired by the University of Auckland's Waiwera / AUTOUGH2 simulators.
- **Thermodynamics** (`js/thermo.js`): IAPWS-IF97 saturation curve, steam tables,
  flash separation, isentropic turbine work.
- **Wells & plant** (`js/plant.js`): productivity index, wellbore flashing,
  separators, double flash, back-pressure / condensing turbines, binary (ORC),
  direct use, reinjection, parasitic load, CO₂, silica saturation (Fournier's
  amorphous-silica solubility).
- **Sensors** (`js/sensors.js`): MT resistivity, temperature-gradient holes,
  spring geochemistry (silica & Na/K geothermometers), microseismic arrays,
  monitoring wells; an inverse-distance "interpreted model" from your data.
- **Grid** (`js/grid.js`): hourly merit-order dispatch with weather-driven wind
  and solar, a hydro lake with seasonal inflows and dry years, gas peakers,
  spot prices, capacity factors and carbon intensity.

## Building a power station

Buildings work together when they touch side by side (north, south, east or west).
- **Pipes are laid for you.** When you place a building, or a well finishes, the game lays the shortest run of pipes (up to 14 tiles) to the nearest part of your plant. While you aim, a cyan preview shows the route and the cost. You can turn this off in the pause menu.
- **⚠ signs** float over anything that is still missing a link. Aim at it, or Inspect it, to see what it needs. A lone building also gets a "🔗 Pipe it to the nearest plant" button.
- **The order.** Production well → separator → turbine → substation. A cooling tower is optional and doubles a turbine's output. Brine goes from the separator to a binary unit and direct use, then down the injection wells. The Plant tab and the mission examples show this as a diagram.
- **Pipes follow the ground smoothly.** Every pipe runs from tile centre to tile centre at the same height above the ground, with a support where it crosses a tile edge. Neighbouring runs always meet, and on a slope the pipe tilts with the ground instead of stepping up.
- **Pipes vs cables.** Steam and brine travel in pipes at a common height, with flanges where they meet. A substation (and the site office) only needs electricity, so links to it are a power line, not a pipe. The line runs from an insulator on the generator's roof edge, rests on a wooden pole half-way, and ends on the substation's gantry, so both ends are attached. A cooling tower only connects to turbines, binary units and pipes.
- **Placing a building on yourself** is fine: you can walk out of it, and once you're outside it is solid again.
- **♨️ LP flash vessel (double flash).** Put it next to a separator. It flashes the hot brine a second time at a lower pressure (Plant tab → "LP flash pressure"). The extra steam fills any spare turbine capacity. The brine leaves cooler and more concentrated, so watch the **silica saturation index**: above about 1.1, amorphous silica starts to scale pipes and injection wells.

### Your stations

You don't have to build every unit type, and you can build as many stations as you like. Every group of units joined by touching or by pipes is one **station**. Computer → **⚙ Plant → Your stations** gives each one a card:
- **Layout from above**: the real tiles, with pipes as solid lines and electric cables dashed.
- **What flows where**: a process diagram built from what is actually in that station (×2 means two of that unit), with its own numbers: kg/s from the wells, steam to the turbines, MW to the substation, brine to binary, direct use and injection. A missing must-have unit is drawn as a red dashed box.
- Its net MW, any warning (dumped brine, silica, missing link), and a **📍 Show me** button that jumps the overhead camera there.

![The Your stations section: a double-flash station and a binary station, each with its layout and process diagram](docs/img/stations.jpg)

### 🔬 Inside the plant

A tab on the field computer opens animated cut-aways of each unit. The animation sits on the left. The right side has only the sliders that matter for that page (they change your real plant's settings), the numbers, and a chart of net MW per 100 kg/s against separator pressure, marking the best pressure and yours. The explanation runs underneath.

- **Separator**: how much of the fluid flashes, and the trade-off between more steam and better-quality steam.
- **Double flash**: HP separator → LP flash vessel, extra steam vs silica.
- **Turbine & condenser**: blade rows and generator, with a condensing (near-vacuum) vs back-pressure toggle.
- **Binary (ORC)**: the closed pentane loop, and what the brine outlet temperature costs in silica.
- **Which technology?**: temperature bands and a comparison for your reservoir, with real examples.

| Double flash | Turbine & condenser | Binary (ORC) |
|---|---|---|
| ![Double flash cut-away](docs/img/inside-double-flash.jpg) | ![Turbine and condenser cut-away](docs/img/inside-turbine.jpg) | ![Binary ORC loop](docs/img/inside-binary.jpg) |

## Campaign

Each mission has a **🧭 Show me how** button with a worked example: the steps in the game, a layout diagram where it helps, and an "In real life" note on how engineers do it for real (Wairakei, Kawerau, Ngā Tamariki, Iceland and others). Field notes also include "The game vs real life", which lists what is simplified.

12 missions walk from the first hot spring to a sustainable 50 MW station, each
unlocking a short lesson (Field Notes). Sandbox mode unlocks everything,
including an "X-ray (teacher)" view of the true reservoir.

`prototype-2d/` holds the earlier 2-D version.
