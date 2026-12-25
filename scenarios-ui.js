/* The scenario pages in the AI agents section. The text comes from scenarios-data.js, which make_pages.py builds from ../scenarios. */
const scenarioById = id => SCENARIOS.find(s => s.id === id);
const scenarioName = s => (/^\d+$/.test(s.id) ? `${s.id}. ${s.name}` : s.name);   // the texts say "see scenario 6", so show the numbers
const scenarioDone = id => isDone(`scenario-${id}`, 'told');
const scenarioTile = (s, next) => `<a class="tile ${s === next ? 'cur' : scenarioDone(s.id) ? 'good' : ''}" href="#scenarios/${s.id}"><span>${esc(scenarioName(s))}<small>${esc(s.about)}</small></span></a>`;

function scenarioBoard() {
  const next = SCENARIOS.find(s => !scenarioDone(s.id));
  return SCENARIO_BLOCKS.map(([title, about], i) => `<h2 class="pathtitle">${esc(title)}<small>${esc(about)}</small></h2><div class="path">${SCENARIOS.filter(s => s.block === i).map(s => scenarioTile(s, next)).join('')}</div>`).join('');
}

function scenariosHome() {
  const next = SCENARIOS.find(s => !scenarioDone(s.id)), finished = SCENARIOS.filter(s => scenarioDone(s.id)).length;
  $('#main').innerHTML = `
    <h1>What do you do when it breaks?</h1>
    <p class="lead">Real problems from production and from clients. Each one shows the logs, the solution step by step, and what an interviewer asks next. No typing needed, so this works in the office.</p>
    <div class="board" style="margin-top:22px">
      <div class="pathhead"><p>${finished} of ${SCENARIOS.length} done</p>${next ? `<a class="key main" href="#scenarios/${next.id}">${finished ? 'Continue' : 'Start'} with ${esc(next.name)}</a>` : '<p>All done. Retell one a day to keep them fresh.</p>'}</div>
      ${scenarioBoard()}
    </div>
    <div class="doc" style="margin-top:36px">${SCENARIO_METHOD}</div>`;
}

function scenarioPage(s) {
  const at = SCENARIOS.indexOf(s), before = SCENARIOS[at - 1], after = SCENARIOS[at + 1];
  $('#main').innerHTML = `
    <div class="titleline"><h1>${esc(s.title)}</h1><span>${/^\d+$/.test(s.id) ? `Scenario ${s.id} · ` : ''}${esc(SCENARIO_BLOCKS[s.block][0])}</span></div>
    <div class="doc">${s.html}</div>
    <label class="check" style="margin-top:26px"><input type="checkbox"${scenarioDone(s.id) ? ' checked' : ''}><b>I closed the page and said it in my own words</b></label>
    <div class="opts">${before ? `<a class="key" href="#scenarios/${before.id}">Back: ${esc(before.name)}</a>` : ''}${after ? `<a class="key main" href="#scenarios/${after.id}">Next: ${esc(after.name)}</a>` : '<a class="key main" href="#scenarios">All scenarios</a>'}</div>`;
  $('#main .check input').onchange = e => {
    const id = `scenario-${s.id}`;
    if (e.target.checked) { (store.done[id] ||= {}).told = true; goodSound(); confetti(e.target); } else delete store.done[id];
    save(); drawSide();
  };
}
