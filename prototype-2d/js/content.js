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
<p>The ground you see is a cross-section. <b>Every block underground is one cell of a real reservoir simulation</b> (100 m wide × 75 m tall). Water flows between blocks following Darcy's law, and heat moves with it — the same physics used by professional reservoir modelling codes like the University of Auckland's <b>Waiwera</b> simulator.</p>
<p>Before you arrived, the model was run for ~38,000 years to reach its <b>natural state</b> — the steady pattern of hot upflow and cold recharge that existed before anyone drilled. Modellers always do this first.</p>`,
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
    tg: {
      title: 'Temperature gradient holes',
      body: `<p>Cheap shallow holes (100–300 m) with thermometers measure the <b>geothermal gradient</b> — how fast temperature rises with depth.</p>
<p>Normal continental crust warms by about <b>25–30 °C per km</b>. Over a geothermal system it can be <b>200+ °C per km</b> near the surface, because hot fluid is close.</p>
<p>The rate of conductive heat flow is <i>q = k × dT/dz</i>, where k is the rock's thermal conductivity (~2.5 W/m/K). Mapping heat flow helps outline the hottest area before spending millions on deep wells.</p>`,
    },
    drilling: {
      title: 'Drilling a deep well',
      body: `<p>Geothermal wells are drilled with oil-field-style rigs, 1–3 km deep, costing roughly <b>NZ$2,000–3,000 per metre</b>. A drill bit grinds the rock while drilling mud carries cuttings up and cools the hole.</p>
<p>Steel <b>casing</b> is cemented through the cold upper rock and caprock. Below the casing is an open (or slotted-liner) section where the well meets permeable <b>feed zones</b>.</p>
<p>A well's success depends on two things: <b>temperature</b> (energy per kg) and <b>permeability</b> (how easily fluid flows in, measured as the productivity index, kg/s per bar). Many wells are hot but tight — so targeting faults and fractured rock matters!</p>
<p>After drilling, engineers run <b>temperature & pressure logs</b> and <b>well tests</b>. Click your well to see its output curve.</p>`,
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
    { id: 'm1', title: 'Find the surface clues', goal: 'Use the 🔍 Inspect tool to click a steaming hot spring on the surface.', lesson: 'surface', reward: 0,
      unlock: ['mt'], check: (g) => g.flags.inspectedSpring },
    { id: 'm2', title: 'Look beneath the surface', goal: 'Run 3 MT (magnetotelluric) surveys, then switch to the Resistivity view.', lesson: 'mt', reward: 0,
      unlock: ['tg'], check: (g) => g.stats.mtSurveys >= 3 && g.flags.viewedMT },
    { id: 'm3', title: 'Take the ground\'s temperature', goal: 'Drill 2 temperature gradient holes where you think the heat is.', lesson: 'tg', reward: 0,
      unlock: ['prod'], check: (g) => g.stats.tgHoles >= 2 },
    { id: 'm4', title: 'Drill a discovery well', goal: 'Drill a production well that reaches fluid hotter than 220 °C. Tip: aim below the clay cap, near hot TG holes.', lesson: 'drilling', reward: 4e6,
      unlock: ['pipe', 'separator', 'bpunit', 'substation'], check: (g) => g.wells().some((w) => w.type === 'prod' && w.status === 'ready' && w.feedT > 220) },
    { id: 'm5', title: 'First power to the grid', goal: 'Connect well → separator → back-pressure turbine → substation side by side (pipes join gaps). Export electricity!', lesson: 'flash', reward: 3e6,
      unlock: ['turbine', 'cooling'], check: (g) => g.plantOut && g.plantOut.netMW > 0.5 },
    { id: 'm6', title: 'Go condensing', goal: 'Build a steam turbine hall with a condenser & cooling tower in the same network. Reach 20 MW net.', lesson: 'condense', reward: 5e6,
      unlock: ['inj'], check: (g) => g.plantOut && g.plantOut.netMW >= 20 },
    { id: 'm7', title: 'Give it back', goal: 'Drill an injection well and reinject at least 80% of your brine.', lesson: 'reinject', reward: 5e6,
      unlock: ['binary'], check: (g) => g.plantOut && g.plantOut.brine > 5 && g.plantOut.injected >= 0.8 * g.plantOut.brine },
    { id: 'm8', title: 'Squeeze the brine', goal: 'Build a binary (ORC) unit to generate power from the hot separated brine.', lesson: 'binary', reward: 5e6,
      unlock: ['direct'], check: (g) => g.tiles.some((t) => t && t.type === 'binary') && g.plantOut && g.plantOut.netMW > 0 },
    { id: 'm9', title: 'Cascade use', goal: 'Build a greenhouse & timber kiln to use leftover heat directly.', lesson: 'direct', reward: 3e6,
      unlock: ['bigbore', 'stimulate', 'pump'], check: (g) => g.plantOut && g.plantOut.heatMW > 1 },
    { id: 'm10', title: 'The 50 MW club', goal: 'Reach 50 MW net export. Then open the 📊 Grid dashboard and compare capacity factors.', lesson: 'baseload', reward: 10e6,
      unlock: [], check: (g) => g.plantOut && g.plantOut.netMW >= 50 && g.flags.openedDashboard },
    { id: 'm11', title: 'A sustainable decade', goal: 'Keep producing for 10 years with a plant capacity factor above 85% and reinjecting your brine.', lesson: 'modelling', reward: 25e6,
      unlock: [], check: (g) => g.stats.yearsProducing >= 10 && g.stats.longCF > 0.85 },
  ];

  G.content = { LESSONS, MISSIONS };
})();
