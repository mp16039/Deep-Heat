/* ============================================================================
 * content.js — Lessons ("Field notes") and the mission chain.
 * Each mission teaches one stage of geothermal development, in the order a
 * real project happens: explore → drill → test → build → sustain.
 * ==========================================================================*/
(function () {
  'use strict';
  const G = (window.GEO = window.GEO || {});

  const LESSONS = {
    welcome: {
      title: 'Welcome to the field',
      body: `<p>You are the on-site engineer for a brand-new geothermal concession. Somewhere below your boots, rainwater that soaked into the ground thousands of years ago has been heated by a cooling body of magma 5–10 km down.</p>
<p>Your job: <b>find the reservoir, drill into it, build a power station, and keep it running sustainably for decades</b>.</p>
<p>Your concession is 6.4 × 6.4 km. Beneath it is a <b>3-D reservoir simulation</b>: every underground block (200 × 200 × 100 m) is a model cell. Water flows between blocks following Darcy's law and heat moves with it — the same physics used by professional codes like the University of Auckland's <b>Waiwera</b> simulator.</p>
<p>But just like a real engineer, <b>you can't see underground</b>. You must walk the field placing <b>sensors</b> — geochemistry samples, MT stations, temperature holes, wells and seismometers — and build up a picture from the data on your <b>field tablet</b> (press <b>Tab</b>): a map at any depth and cross-sections with a true depth scale.</p>
<p>🎮 <b>Controls:</b> click to play (<b>Esc</b> pause menu) · <b>WASD</b> walk · <b>Shift</b> run · <b>mouse wheel, ← / →, or 1–0</b> choose a tool · <b>click</b> use it · <b>E</b> inspect · <b>F</b> waypoint flag · <b>Tab</b> or slot 1 field computer · <b>V</b> overhead view · <b>P</b> pause. The map is compressed 20× so you can walk it.</p>`,
    },
    surface: {
      title: 'Surface manifestations',
      body: `<p>Hot springs, fumaroles (steam vents), geysers, mud pools and altered, steaming ground are clues that hot fluid is reaching the surface.</p>
<p>But beware: springs are often found where hot water <b>leaks out sideways</b> through a crack in the caprock — the main upflow may be kilometres away! Geologists call this an <b>outflow</b>.</p>
<p>Surface features are also <b>taonga</b> (treasures) with cultural, ecological and tourism value. In New Zealand many are protected, so you cannot build on them — and pulling too much fluid out of the reservoir can make them go cold, as happened to the Wairakei Geyser Valley in the 1950s–60s.</p>`,
    },
    mt: {
      title: 'Seeing underground: magnetotellurics (MT)',
      body: `<p>Magnetotelluric (MT) surveys measure natural electromagnetic waves from lightning and the Sun's interaction with Earth's magnetic field. How the ground responds tells us its <b>electrical resistivity</b> down to several kilometres.</p>
<p>Why does this find geothermal reservoirs? Hot fluid turns volcanic rock into clay. <b>Smectite clay</b>, which forms at about 70–200 °C, conducts electricity very well (1–10 Ωm). So above a hot reservoir there is usually a <b>conductive clay cap</b>. Below it, hotter rock alters to illite, which is more resistive again.</p>
<p>👉 Look for a <b>dome of low resistivity</b> (red in the MT view). The reservoir is likely underneath its top. Note how MT gets blurrier with depth — physics limits its resolution.</p>`,
    },
    geochem: {
      title: 'Geochemistry: a thermometer in the water',
      body: `<p>Before drilling anything, geochemists sample hot springs. Hot water dissolves rock: the hotter it is, the more <b>silica (SiO₂)</b> it carries, and the ratio of <b>sodium to potassium</b> also changes with temperature.</p>
<p>When the water rises quickly to the surface, it "remembers" these deep conditions. Equations called <b>geothermometers</b> (like Fournier's quartz geothermometer) convert the chemistry into an estimate of the <b>reservoir temperature</b>.</p>
<p>It's cheap and tells you whether the resource is hot enough for electricity (generally &gt; 180 °C for flash plants) — but not <i>where</i> it is. For that you need geophysics.</p>`,
    },
    conceptual: {
      title: 'Building a conceptual model',
      body: `<p>Every sensor gives you only a few numbers at a few places. Engineers join the dots to build a <b>conceptual model</b>: where is the heat coming from (the <b>upflow</b>), where does the fluid flow (<b>outflow</b>), where is the caprock, and where is cold water coming in (<b>recharge</b>)?</p>
<p>On your tablet (Tab), switch <b>Data → Interpreted model</b>. The game estimates values between your measurements (by inverse-distance weighting — real geologists use similar methods, plus a lot of judgement). Where you have little data, the interpretation can be badly wrong!</p>
<p>👉 <b>More sensors in the right places = a better model = better wells.</b></p>`,
    },
    seismic: {
      title: 'Listening to the reservoir: microseismicity',
      body: `<p>When fluid moves through fractured rock, or when engineers inject water, tiny earthquakes happen (usually too small to feel, magnitude −1 to 2). A network of sensitive seismometers can locate them in 3-D.</p>
<p>The clouds of micro-earthquakes trace the <b>permeable faults and fractures</b> that wells need to hit. It's also an important safety tool: operators monitor seismicity to manage <b>induced seismicity</b> risk.</p>`,
    },
    tg: {
      title: 'Temperature gradient holes',
      body: `<p>Cheap shallow holes (100–300 m) with thermometers measure the <b>geothermal gradient</b> — how fast temperature rises with depth.</p>
<p>Normal continental crust warms by about <b>25–30 °C per km</b>. Over a geothermal system it can be <b>200+ °C per km</b> near the surface, because hot fluid is close.</p>
<p>The rate of conductive heat flow is <i>q = k × dT/dz</i>, where k is the rock's thermal conductivity (~2.5 W/m/K). Mapping heat flow helps outline the hottest area before spending millions on deep wells.</p>`,
    },
    rig: {
      title: 'Drilling step by step',
      body: `<p>Real wells are not drilled to a depth chosen in advance. The engineer on the rig floor watches the data coming up the hole and decides as they go:</p>
<ul><li><b>Cuttings</b> — rock chips carried up by the mud. Their <b>clay minerals</b> are a thermometer: <i>smectite</i> forms at 70–200 °C (the clay cap), <i>illite</i> and <i>chlorite</i> above ~200 °C, <i>epidote</i> above ~240 °C.</li>
<li><b>Casing</b> — once you are through the clay cap, run steel casing and cement it. It seals off cold shallow water so only hot fluid enters below.</li>
<li><b>Circulation losses</b> — when the mud suddenly disappears into the rock, you have hit open fractures: a <b>feed zone</b>. A <i>total loss</i> is great news for a producer. The standing water level then tells you the reservoir pressure.</li>
<li><b>Mud temperatures</b> are much cooler than the rock (the mud cools the hole). The true temperature appears only after the well <b>heats up</b> for a week or two.</li>
<li><b>Injection test</b> — pump water in and measure the injectivity (kg/s per bar). Good wells take more than ~2.</li></ul>
<p>Every rig-day costs money, so stop when you have enough hot, permeable open hole. Watch it all live on your computer: <b>Tab → Wells</b>. <b>Good drilling habits</b> in your notes has two example logs.</p>`,
    },
    drilling: {
      title: 'Drilling a deep well',
      body: `<p>Geothermal wells are drilled with oil-field-style rigs, 1–3 km deep, costing roughly <b>NZ$2,000–3,000 per metre</b>. A drill bit grinds the rock while drilling mud carries cuttings up and cools the hole.</p>
<p>Steel <b>casing</b> is cemented through the cold upper rock and caprock. Below the casing is an open (or slotted-liner) section where the well meets permeable <b>feed zones</b>.</p>
<p>A well's success depends on two things: <b>temperature</b> (energy per kg) and <b>permeability</b> (how easily fluid flows in, measured as the productivity index, kg/s per bar). Many wells are hot but tight — so targeting faults and fractured rock matters!</p>
<p>After the well heats up, engineers run <b>temperature & pressure logs</b> and a <b>discharge test</b>. Inspect your well (or Tab → Wells) to see its output curve.</p>`,
    },
    flash: {
      title: 'Flash steam power',
      body: `<p>Reservoir water at 250 °C is liquid because it's under huge pressure. As it rises up the well, the pressure drops and some of it <b>flashes</b> (boils) into steam. The well discharges a steam–water mix.</p>
<p>A <b>separator</b> spins the mix so heavy water goes down and steam goes up. The steam fraction is: <i>x = (h − h<sub>f</sub>) / h<sub>fg</sub></i> at separator pressure.</p>
<p>Steam drives a <b>turbine</b>, which spins a generator. A back-pressure turbine exhausts straight to air at 1 bar (100 °C) — it needs about 4 kg/s of steam for each megawatt.</p>
<p>⚙️ <b>Try it:</b> adjust the separator pressure in the Plant panel. Lower pressure = more steam, but each kg carries less energy. There's an optimum!</p>`,
    },
    condense: {
      title: 'Condensers & cooling towers',
      body: `<p>If the turbine exhausts into a <b>condenser</b> — a vessel kept at a vacuum (~0.1 bar) by cold water spray — the steam expands much further. A condensing turbine needs only about <b>2 kg/s of steam per MW</b>, roughly <b>double</b> the power of a back-pressure unit for the same steam!</p>
<p>The cooling water is cooled again in a <b>cooling tower</b>, where some evaporates — that's the white plume you see at geothermal stations.</p>
<p>Geothermal steam also carries <b>non-condensable gases</b> (mostly CO₂ and some H₂S), which must be extracted from the condenser. This gives geothermal a small carbon footprint — typically 20–100 g CO₂/kWh versus ~450 for gas and ~900 for coal.</p>`,
    },
    reinject: {
      title: 'Reinjection & sustainability',
      body: `<p>After separation, most of the produced fluid is hot <b>brine</b>. Early geothermal plants dumped it into rivers — bad for ecosystems (it contains arsenic, boron and silica) and bad for the reservoir.</p>
<p><b>Reinjection</b> returns the brine underground. This:</p>
<ul><li>keeps <b>reservoir pressure</b> up so wells keep flowing,</li><li>prevents surface features from drying up,</li><li>protects rivers.</li></ul>
<p>But be careful where! Inject too close to production wells and cold brine flows back to them → <b>thermal breakthrough</b>, cooling your wells. Watch the Temperature view over the years. Reservoir modellers spend a lot of effort choosing injection sites.</p>`,
    },
    binary: {
      title: 'Binary (ORC) plants',
      body: `<p>Separated brine is still 150–170 °C — lots of wasted energy! A <b>binary plant</b> passes it through a heat exchanger to boil a working fluid with a low boiling point (pentane, butane). The vapour spins a turbine in a closed loop: the <b>Organic Rankine Cycle</b>.</p>
<p>Binary plants also let you use reservoirs that are too cool to flash (100–180 °C) — this is most of the world's geothermal resource!</p>
<p>⚠️ <b>Silica scaling:</b> geothermal brine is saturated with dissolved silica. If you cool it too much, silica precipitates like glass inside pipes and injection wells. Engineers keep reinjection temperature above a safe limit. Try changing the binary outlet temperature — more power, but more scaling risk below ~110 °C.</p>`,
    },
    direct: {
      title: 'Cascade & direct use',
      body: `<p>Not all geothermal energy needs to become electricity. Heat can be used <b>directly</b>: greenhouses, timber drying, milk powder plants, fish farms, district heating, spas.</p>
<p>Using fluid in steps from hottest to coolest is called a <b>cascade</b>. Kawerau in New Zealand uses geothermal steam for paper mills and has done so since the 1950s. Iceland heats ~90% of its homes with geothermal water.</p>
<p>Direct use is up to <b>90% efficient</b>, compared with ~10–20% for converting heat to electricity.</p>`,
    },
    baseload: {
      title: 'Why geothermal is "baseload"',
      body: `<p>Open the <b>Grid dashboard</b>. Compare the <b>capacity factor</b> of each source — the energy actually produced divided by what it would make running flat-out 24/7.</p>
<ul><li>☀️ Solar: ~15–25% (night, clouds, winter)</li><li>🌬️ Wind: ~30–45% (weather)</li><li>💧 Hydro: ~40–55% (limited by rainfall; dry years hurt)</li><li>🌋 Geothermal: <b>85–95%</b> — it runs day and night, in any weather</li></ul>
<p>Geothermal can't easily ramp up and down, but it provides the steady backbone that lets a grid add lots of variable wind and solar. In New Zealand geothermal supplies about <b>18–20%</b> of electricity.</p>`,
    },
    modelling: {
      title: 'Reservoir modelling for sustainability',
      body: `<p>Real projects use computer models like <b>Waiwera</b> and <b>AUTOUGH2</b> (University of Auckland) with tools like <b>PyTOUGH</b> to:</p>
<ol><li>Build a <b>conceptual model</b> from geology, geophysics and well data.</li><li>Run the <b>natural state</b> and calibrate it against measured temperatures.</li><li><b>History-match</b> pressure and enthalpy changes during production.</li><li><b>Forecast</b> 30–50 years ahead to choose a sustainable production rate and injection strategy.</li></ol>
<p>Your game reservoir works the same way (in 2-D, simplified). Use the Pressure-change and Temperature views to see how your choices affect it over decades. A <b>sustainable</b> field is one that can keep producing for 100+ years.</p>`,
    },
    egs: {
      title: 'Advanced: big-bore wells, pumps & stimulation',
      body: `<p><b>Big-bore wells</b> (13⅜" production casing) cost more but can flow much more fluid — like a wider straw.</p>
<p><b>Downhole pumps</b> let cooler wells that won't flow on their own produce water for binary plants.</p>
<p><b>Stimulation</b> injects cold water at high pressure to open fractures and increase permeability near a well. Pushed further, this becomes an <b>Enhanced Geothermal System (EGS)</b> — creating a reservoir in hot dry rock. EGS could make geothermal possible almost anywhere, and is one of the most exciting areas of research today.</p>`,
    },
  };

  // Missions. check(game) returns true when complete. unlock: tools unlocked on completion.
  const MISSIONS = [
    { id: 'm1', title: 'Find the surface clues', goal: 'Use 🔍 Inspect to click a steaming hot spring (look for the blue pools and steam).', lesson: 'surface', reward: 0,
      unlock: ['chem'], check: (g) => g.flags.inspectedSpring },
    { id: 'm2', title: 'A thermometer in the water', goal: 'Use the 🧪 geochemistry sampler on 2 hot springs. How hot is the reservoir?', lesson: 'geochem', reward: 0,
      unlock: ['mt'], check: (g) => g.stats.chem >= 2 },
    { id: 'm3', title: 'Map the clay cap', goal: 'Place at least 12 📡 MT stations (spread them out in a grid!), then on your tablet (Tab) → Map, choose Show: Resistivity.', lesson: 'mt', reward: 0,
      unlock: ['tg'], check: (g) => g.stats.mtSurveys >= 12 && g.flags.viewedMT },
    { id: 'm4', title: 'Take the ground\'s temperature', goal: 'Drill 3 🌡 temperature gradient holes where the MT suggests heat. Then view Temperature → Interpreted model.', lesson: 'tg', reward: 0,
      unlock: ['prod', 'monitor'], check: (g) => g.stats.tgHoles >= 3 && g.flags.viewedInterp },
    { id: 'm5', title: 'Drill a discovery well', goal: 'Drill a production well that reaches fluid hotter than 220 °C. Aim below the clay cap where your model looks hottest.', lesson: 'drilling', reward: 4e6,
      unlock: ['pipe', 'separator', 'bpunit', 'substation'], check: (g) => g.wells().some((w) => w.type === 'prod' && w.status === 'ready' && w.feedT > 220) },
    { id: 'm6', title: 'First power to the grid', goal: 'Connect well → separator → back-pressure turbine → substation so they touch side by side (pipes bridge gaps). Export electricity!', lesson: 'flash', reward: 3e6,
      unlock: ['turbine', 'cooling'], check: (g) => g.plantOut && g.plantOut.netMW > 0.5 },
    { id: 'm7', title: 'Go condensing', goal: 'Add a steam turbine hall and a condenser & cooling tower to the network. Reach 20 MW net.', lesson: 'condense', reward: 5e6,
      unlock: ['inj', 'seismic'], check: (g) => g.plantOut && g.plantOut.netMW >= 20 },
    { id: 'm8', title: 'Give it back', goal: 'Drill an injection well (connected to the network) and reinject at least 80% of your brine.', lesson: 'reinject', reward: 5e6,
      unlock: ['binary'], check: (g) => g.plantOut && g.plantOut.brine > 5 && g.plantOut.injected >= 0.8 * g.plantOut.brine },
    { id: 'm9', title: 'Squeeze the brine', goal: 'Build a binary (ORC) unit to generate power from the hot separated brine.', lesson: 'binary', reward: 5e6,
      unlock: ['direct', 'flash2'], check: (g) => g.tiles.some((t) => t && t.type === 'binary') && g.plantOut && g.plantOut.netMW > 0 },
    { id: 'm10', title: 'Cascade use', goal: 'Build a greenhouse & timber kiln to use leftover heat directly.', lesson: 'direct', reward: 3e6,
      unlock: ['bigbore', 'stimulate', 'pump'], check: (g) => g.plantOut && g.plantOut.heatMW > 1 },
    { id: 'm11', title: 'The 50 MW club', goal: 'Reach 50 MW net export. Then open the 📊 Dashboard and compare capacity factors.', lesson: 'baseload', reward: 10e6,
      unlock: ['xray'], check: (g) => g.plantOut && g.plantOut.netMW >= 50 && g.flags.openedDashboard },
    { id: 'm12', title: 'A sustainable decade', goal: 'Keep producing for 10 years with a plant capacity factor above 85% and reinject your brine. Watch your monitoring wells!', lesson: 'modelling', reward: 25e6,
      unlock: [], check: (g) => g.stats.yearsProducing >= 10 && g.stats.longCF > 0.85 },
  ];

  // ---- Worked examples for each mission: how to do it in the game, and how it's done for real
  const EXAMPLES = {
    m1: {
      steps: ['Look for white steam drifting above the ground and blue pools — those are hot springs.', 'Walk toward one (WASD, Shift to run). Warm, orange-stained ground nearby is altered rock.', 'Pick 🔍 Inspect (key 2), put the crosshair on the pool and click.'],
      real: 'Exploration always starts at the surface. Geologists map hot springs, fumaroles, silica sinter and clay-altered ground, often helped by aerial thermal-infrared surveys. In New Zealand\'s Taupō Volcanic Zone, surface features like these pointed to the fields that were drilled from the 1950s onward.',
    },
    m2: {
      steps: ['Select 🧪 Geochemistry sampler.', 'Aim at a hot spring and click. The lab result appears in the panel on the right.', 'Sample a second spring. Compare the silica and Na/K temperatures — they estimate how hot the water was deep down, before it cooled on the way up.'],
      real: 'Silica (quartz) and sodium/potassium geothermometers are standard tools, developed from lab experiments on how much of each dissolves at a given temperature. Real teams also sample gases from fumaroles and check whether spring water has mixed with cold groundwater, which makes the estimate too low.',
    },
    m3: {
      steps: ['Select 📡 MT station. Place about 12 stations in a rough grid, a few tiles apart, across the warm area and beyond it.', 'Each station records for a day or two. Wait, or use ⏩ +1 day on the field computer (Tab).', 'Open the computer → Map, set Show: Resistivity. Blue = low resistivity = clay cap. Slide the depth bar to see its shape.'],
      tip: 'The hot reservoir usually sits under the dome of the clay cap, not beside it.',
      real: 'Magnetotellurics (MT) is the main geophysical method in geothermal exploration worldwide. Hot fluid alters rock to smectite clay, which conducts electricity very well and forms a low-resistivity "cap" over the reservoir. Hotter rock below turns to other minerals and is more resistive again. Real surveys use tens to hundreds of stations, processed with 3-D inversion software.',
    },
    m4: {
      steps: ['Select 🌡️ Temperature gradient hole (300 m deep, cheap).', 'Drill three: one where the clay cap is thinnest/shallowest, one at its edge and one outside it.', 'Computer → Map, Show: Temperature, Data: Interpreted model. Your model joins up the dots between holes.'],
      real: 'Shallow gradient holes measure how fast temperature rises with depth. A steep gradient means heat is close. They cost a small fraction of a deep well, so companies drill several before risking millions on a deep one.',
    },
    m5: {
      more: 'habits',
      steps: ['Pick the spot where your interpreted model is hottest under the clay cap.', 'Select 🛢️ Production well rig, aim and click, then confirm the rig set-up.', 'Open the Wells tab. Drill in steps. Watch the cuttings (epidote = above 240 °C) and the mud losses (permeable feed zones).', 'Below the clay cap, Run casing. Drill on into the reservoir, run an Injection test, then Stop & complete.', 'Wait for heat-up (about 10 days — ⏩ +7 days helps). The well needs a feed above 220 °C.'],
      tip: 'Don\'t leave the speed on 1 day/s while drilling: the rig costs about $95k a day whether you are watching or not. Use the ⏩ buttons instead.',
      real: 'Real production wells are 1–3 km deep and cost several million US dollars each, and many are drilled at an angle to cross steep faults. Engineers decide where to set casing and where to stop from cuttings, mud losses and temperatures, just like here. Afterwards they run pressure–temperature surveys while the well heats up. Industry studies find that only around half to two-thirds of the first wells in a new field are commercially successful.',
    },
    m6: {
      guide: ['prod', 'separator', 'turbine', 'substation'],
      steps: ['Stand near your hot production well.', 'Select 🌀 Separator and place it right beside the well. Watch the cyan pipe preview: pipes are laid for you if there is a gap.', 'Place 💨 Back-pressure turbine next to the separator.', 'Place 🗼 Substation next to the turbine.', 'Any building with a ⚠ sign is still missing a link. Aim at it (or Inspect it) to see what it needs.'],
      real: 'Wairakei in New Zealand (1958) was the world\'s first power station to run on steam separated from a hot-water field. Today many new fields start with a small wellhead back-pressure unit, which earns money early and tests the reservoir while the main plant is designed.',
    },
    m7: {
      guide: ['separator', 'turbine', 'cooling', 'substation'],
      steps: ['Add ⚡ Steam turbine hall to the same network as your separator.', 'Add 🏭 Condenser & cooling tower touching the network — it lets turbines exhaust into a vacuum.', 'You will probably need more steam: drill a second production well nearby. Finished wells are piped in automatically.', 'Check the Plant tab: net output 20 MW.'],
      real: 'Condensing turbines get roughly twice as much electricity from each kilogram of steam as back-pressure units, which is why almost all large geothermal stations use condensers and cooling towers.',
    },
    m8: {
      guide: ['separator', 'inj'],
      steps: ['Choose a site a sensible distance from your production wells (at least 1 km), ideally toward the edge of the field.', 'Select 💧 Injection well rig and drill it like a production well — permeable zones (mud losses) take water best.', 'When it is complete it is piped to the plant automatically. Make sure "Reinject brine" is ticked in the Plant tab.'],
      tip: 'Too close to producers and the cold water will short-circuit back to them and cool your reservoir.',
      real: 'In its early decades Wairakei discharged its separated water into the Waikato River and drew down reservoir pressure; the ground there subsided by more than 15 m in the worst spot. Modern fields reinject nearly all brine. That keeps pressure up and keeps arsenic and boron out of rivers. Placing injection wells so cold water doesn\'t reach the production wells is one of the main things reservoir models are used for.',
    },
    m9: {
      guide: ['separator', 'binary', 'inj'],
      steps: ['Place ♻️ Binary (ORC) unit touching your network (or let the pipes join it).', 'Separated brine now passes through the binary unit before injection.', 'In the Plant tab, lowering the binary outlet temperature squeezes out more power. (In real plants, brine cooled too far drops silica scale in the pipes.)'],
      real: 'Binary plants pass hot brine through a heat exchanger to boil a working fluid such as pentane, which drives the turbine in a closed loop. Ngā Tamariki in New Zealand (2013) is a large binary station that reinjects all of its geothermal fluid.',
    },
    m10: {
      guide: ['binary', 'direct', 'inj'],
      steps: ['Place 🌱 Greenhouse & timber kiln on the brine side of your network.', 'It takes leftover heat before the brine is reinjected and earns money from heat sales.'],
      real: 'Using heat in steps ("cascade use") is common. At Kawerau, New Zealand, geothermal steam has supplied a pulp and paper mill since the 1950s. In Iceland, geothermal district heating warms about nine out of ten homes.',
    },
    m11: {
      guide: ['prod', 'separator', 'turbine', 'cooling', 'binary', 'substation'],
      steps: ['Add wells and turbines until net export reaches 50 MW. Each substation carries up to 120 MW.', 'Open the field computer → Grid tab and compare capacity factors of geothermal, wind, solar, hydro and gas.'],
      real: 'Geothermal plants usually run at 80–95% of their capacity all year, day and night, while wind and solar vary with the weather. In New Zealand geothermal supplies around a fifth of the country\'s electricity as steady "baseload".',
    },
    m12: {
      steps: ['Leave the plant running. Use ⏩ +7 days (or 1 wk/s) to move through the years.', 'Watch monitoring wells and the Pressure change view for drawdown and cooling.', 'If pressure falls fast, inject more, spread production out, or produce less.'],
      real: 'Reservoir engineers build computer models like this one (for example AUTOUGH2 and Waiwera from the University of Auckland). They first match the natural state, then years of production history ("history matching"), then forecast decades ahead. Wairakei has been producing for more than 65 years. Ohaaki, opened in 1989, ran well below its design output for many years because the reservoir proved less productive than expected.',
    },
  };

  // ---- Example well logs used to illustrate good (and bad) drilling decisions
  const L = (z, rock, tmud, loss) => ({ z, rock, tmud, loss });
  const EXAMPLE_WELLS = {
    good: {
      status: 'ready', depthM: 1100, bottom: 10, casing: 5,
      log: [L(0, 0, 28, 0), L(1, 0, 35, 12), L(2, 1, 48, 0), L(3, 1, 58, 0), L(4, 1, 66, 0), L(5, 2, 80, 0), L(6, 2, 92, 25), L(7, 3, null, 80), L(8, 3, null, 85), L(9, 3, 104, 35), L(10, 2, 108, 0)],
      stableT: [22, 55, 105, 150, 188, 214, 236, 252, 259, 263, 266],
    },
    deep: {
      status: 'ready', depthM: 1300, bottom: 12, casing: 9,
      log: [L(0, 0, 28, 0), L(1, 0, 35, 12), L(2, 1, 48, 0), L(3, 1, 58, 0), L(4, 1, 66, 0), L(5, 2, 80, 0), L(6, 2, 92, 25), L(7, 3, null, 80), L(8, 3, null, 85), L(9, 3, 104, 35), L(10, 4, 110, 0), L(11, 4, 112, 0), L(12, 4, 113, 0)],
      stableT: [22, 55, 105, 150, 188, 214, 236, 252, 259, 263, 266, 268, 270],
    },
  };

  LESSONS.habits = {
    title: 'Good drilling habits (with example logs)',
    body: `<p>Two drilling logs from the same field. <b>Left track</b>: rock from the cuttings. <b>Middle</b>: temperature. Brown dots are mud returns while drilling, the orange line is the true temperature after heat-up, and the dashed blue line is the boiling point for depth. <b>Right</b>: mud losses (red = total loss = open fractures).</p>
<div class="logpair">
  <figure><canvas data-welllog="good" width="420" height="440"></canvas>
  <figcaption><b class="good-t">✓ Good well</b>: casing shoe at 600 m, just below the clay cap. The open hole crosses the total-loss zone at 700–900 m, so hot fluid can flow in. Drilling stopped at 1,100 m once the well was hot and permeable.</figcaption></figure>
  <figure><canvas data-welllog="deep" width="420" height="440"></canvas>
  <figcaption><b class="bad-t">✗ Expensive mistake</b>: casing run to 1,000 m, straight <i>through</i> the feed zone. The steel and cement sealed off the fractures, and the open hole below is tight greywacke. The well is hot, but it won't flow.</figcaption></figure>
</div>
<h4>Habits that pay</h4>
<ol>
<li><b>Read the cuttings.</b> Smectite clay means you're still in the cap (under about 200 °C). Illite and chlorite mean it's getting hot. <b>Epidote</b> means above about 240 °C.</li>
<li><b>Case below the cap, above the feeds.</b> Run production casing once you're through the clay cap into reservoir rock, before you drill far into the loss zones.</li>
<li><b>Losses are good news</b> in a production well. Partial losses mean some permeability; a <b>total loss</b> means a feed zone. Drill a little further to collect more feeds, then stop.</li>
<li><b>Don't trust mud temperatures.</b> The mud cools the hole. The true temperature shows only after heat-up, and the orange line is often 100–150 °C hotter than the brown dots.</li>
<li><b>Test before you finish.</b> An injection test tells you how permeable the open hole is (above about 2 kg/s/bar is good).</li>
<li><b>Watch the meter.</b> A rig costs about $95,000 a day. Use <b>⏩ +1 day</b> instead of leaving the game on fast-forward, and stop drilling once the well is good enough.</li>
</ol>
<p><img class="note-shot" src="docs/img/wells-tab.jpg" alt="The Wells tab on the field computer while drilling" onerror="this.remove()"></p>
<p class="fine">Real engineers follow the same logic. Real wells also have several casing strings and are often drilled at an angle to cross faults.</p>`,
  };

  LESSONS.reallife = {
    title: 'The game vs real life',
    body: `<p>The physics in Deep Heat is real, but some things are simplified so you can play it in a lesson:</p>
<ul>
<li><b>Distances.</b> The walkable map is squeezed 20×: each 10 m tile stands for a 200 m block. Real fields are several kilometres across.</li>
<li><b>Model size.</b> Your reservoir has 24,576 blocks. Professional models have tens of thousands to millions of cells, finer near wells, and are calibrated against decades of measurements.</li>
<li><b>Wells.</b> Here wells go straight down. Real wells are often drilled at an angle to cross faults, and have several casing strings.</li>
<li><b>MT.</b> Here each MT station gives the resistivity right below it. Real MT data are turned into a 3-D picture by inversion software, which is slower and less certain.</li>
<li><b>Time and money.</b> Costs and durations are realistic in size but rounded. A real project also spends years on permits (resource consents), environmental studies and working with landowners. In New Zealand much geothermal land is owned by Māori land trusts that are partners in the projects.</li>
<li><b>Plant.</b> Real stations have pumps, scrubbers, gas extraction and control systems that the game folds into one building.</li>
</ul>
<p>What stays true: you cannot see underground, every measurement costs money, data from many methods are combined into a <b>conceptual model</b>, and production has to be balanced against what the reservoir can sustain.</p>`,
  };

  G.content = { LESSONS, MISSIONS, EXAMPLES, EXAMPLE_WELLS };
})();
