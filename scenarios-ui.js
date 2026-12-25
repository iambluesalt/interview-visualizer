/* One scenario. The text comes from scenarios-data.js, which make_pages.py builds from ../scenarios. The list of all of them is the start page (path-ui.js). */
const scenarioById = id => SCENARIOS.find(s => s.id === id);

function scenarioPage(page) {
  const s = stepByKey(`scenario-${page.id}`);
  $('#main').innerHTML = `
    <div class="titleline"><h1>${esc(page.title)}</h1><span>Session ${s.n} · ${esc(PATH_BLOCKS[s.block])}</span></div>
    ${needsBox(s)}
    <div class="doc">${page.html}</div>
    ${doneWhen(s)}
    ${stepEnd(s, 'I closed the page and said it in my own words')}`;
  wireEnd(s);
}
