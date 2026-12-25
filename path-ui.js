/* The start page: one next step, and what each topic needs first. The order comes from path-data.js. */
const stepDone = key => isDone(key, 'told');
const stepByKey = key => PATH.find(s => s.key === key);
const missing = s => s.needs.filter(k => !stepDone(k));
const atHome = () => store.place === 'home';
const stepName = s => (s.n ? `${s.n}. ${s.title}` : s.title);
/** The first step that isn't done. In the office, drills are skipped: they need your own PC. */
const nextStep = (after = null) => PATH.find(s => s !== after && !stepDone(s.key) && (atHome() || s.where === 'office'));
function setDone(key, on) {
  if (on) (store.done[key] ||= {}).told = true; else delete store.done[key];
  save(); drawSide();
}

// ---------- what comes first ----------
const chip = (href, name, ok) => `<a class="need ${ok ? 'ok' : ''}" href="#${href}">${ok ? '✓' : '○'} ${esc(name)}</a>`;
/** The box above every topic: what it needs, and whether you have passed that. */
function needsBox(s) {
  const open = missing(s).map(stepByKey), chips = s.needs.map(stepByKey).map(n => chip(n.hash, stepName(n), stepDone(n.key))).join('');
  const verdict = !s.needs.length ? '<b>You need nothing first.</b> Just start.'
    : open.length ? `<b>Not ready yet.</b> Do ${open.length > 1 ? 'these' : 'this'} first: ${open.map(n => `<a href="#${n.hash}">${esc(stepName(n))}</a>`).join(', ')}. You can still read on, nothing is locked.`
      : '<b>You\'re ready.</b> You\'ve passed everything this needs.';
  return `<div class="ready ${open.length ? 'no' : 'yes'}"><p>${verdict}</p>${chips ? `<p class="needs">${chips}</p>` : ''}</div>`;
}
/** For the coding patterns and the AI agent lessons: finish these lessons before this one. */
const LEARN_FIRST = {
  'sliding-window': ['two-sum', 'two-pointers'], 'tree-bfs': ['tree-dfs'], islands: ['tree-dfs'], 'lru-cache': ['two-sum', 'linked-list'], 'merge-sort': ['two-pointers'],
  intervals: ['merge-sort'], backtracking: ['tree-dfs'], 'topo-sort': ['islands'], 'grid-dp': ['coin-change'], trie: ['two-sum', 'tree-dfs'], dijkstra: ['islands', 'top-k'],
  'ai-form': ['ai-call'], 'ai-tool': ['ai-call'], 'ai-loop': ['ai-tool'], 'ai-graph': ['ai-form'], 'ai-agent-graph': ['ai-loop', 'ai-graph'], 'ai-create': ['ai-agent-graph'],
  'ai-memory': ['ai-graph'], 'ai-approve': ['ai-memory'], 'ai-rag': ['ai-graph'], 'ai-fan': ['ai-graph'], 'ai-fail': ['ai-graph'], 'ai-mcp': ['ai-tool'], 'ai-serve': ['ai-memory'], 'ai-eval': ['ai-create'],
};
function learnFirst(a) {
  const list = (LEARN_FIRST[a.id] || []).map(byId), name = x => (x.track ? x.name : LESSONS[x.id].name);
  return `<p class="needs lesson">${list.length ? `<b>Learn first:</b>${list.map(x => chip(x.id, name(x), !nextStage(x.id))).join('')}` : `<b>Learn first:</b> nothing${a.track ? ' but basic Python' : ' but basic Python: lists, dicts and loops'}`}</p>`;
}

// ---------- the end of every step ----------
function stepEnd(s, label) {
  const next = nextStep(s);
  return `<div class="stepend">${label ? `<label class="check"><input type="checkbox"${stepDone(s.key) ? ' checked' : ''}><b>${label}</b></label>` : ''}
    <div class="opts">${next ? `<a class="key main" href="#${next.hash}">Next: ${esc(stepName(next))}</a>` : ''}<a class="key" href="#">Your path</a></div></div>`;
}
function wireEnd(s) {
  const box = $('.stepend input');
  if (box) box.onchange = () => { setDone(s.key, box.checked); if (box.checked) { goodSound(); confetti(box); } };
}
const doneWhen = s => (s.done ? `<div class="donewhen"><b>Done when:</b> ${s.done.replace(/^<p>|<\/p>$/g, '')}</div>` : '');

// ---------- start page ----------
function pathPage() {
  const next = nextStep(), done = PATH.filter(s => stepDone(s.key)).length, waiting = PATH.filter(s => s.where === 'home' && !stepDone(s.key) && !missing(s).length);
  const row = s => {
    const open = missing(s).map(stepByKey), ok = stepDone(s.key);
    const state = ok ? 'Done' : s === next ? 'Do this now' : open.length ? `First: ${open.map(n => (n.n ? `session ${n.n}` : n.title)).join(', ')}` : 'Ready';
    return `<a class="row ${ok ? 'done' : s === next ? 'now' : open.length ? 'wait' : ''}" href="#${s.hash}"><i>${ok ? '✓' : s.n || '•'}</i><span>${esc(s.title)}${s.where === 'home' ? ' <small>at home, on your PC</small>' : ''}</span><em>${esc(state)}</em></a>`;
  };
  $('#main').innerHTML = `
    <h1>Start here</h1>
    <p class="lead">Do the yellow step. That's all you have to decide. Every step shows what you need to know first.</p>
    <div class="board nowcard">
      <div class="pathhead"><p>${done} of ${PATH.length} steps done</p><div class="tracks place" role="group" aria-label="Where are you?">${[['office', 'In the office'], ['home', 'At home']].map(([id, t]) => `<button data-place="${id}" aria-pressed="${(id === 'home') === atHome()}">${t}</button>`).join('')}</div></div>
      ${next ? `<div class="nowbody"><p class="vlabel">Your next step</p><h2>${esc(stepName(next))}</h2><p>${next.needs.length ? `You've passed what it needs: ${next.needs.map(k => esc(stepByKey(k).title)).join(', ')}.` : 'You need nothing first.'}</p><a class="key main" href="#${next.hash}">${done ? 'Continue' : 'Start'}</a></div>`
        : `<div class="nowbody"><h2>${atHome() ? 'You finished the path' : 'Everything for the office is done'}</h2><p>${atHome() ? 'Retell one scenario a day, and keep applying.' : 'The drills are left. Switch to "At home" when you\'re at your PC.'}</p></div>`}
      ${!atHome() && waiting.length ? `<p class="waiting">Waiting for home: ${waiting.map(s => `<a href="#${s.hash}">${esc(s.title)}</a>`).join(', ')}</p>` : ''}
    </div>
    <div class="rows">${row(PATH[0])}</div>
    ${PATH_BLOCKS.map((title, b) => `<h2 class="blockname">${esc(title)}</h2><div class="rows">${PATH.filter(s => s.block === b).map(row).join('')}</div>${b === 3 ? '<p class="apply">📮 <b>Now start applying.</b> Update your resume, choose 10 job posts and send the first 3. Don\'t wait until you feel ready.</p>' : ''}`).join('')}
    <div class="notes">
      <section><h2>🧩 The other two sections</h2><p><a href="#coding">Coding</a> has 22 patterns for coding rounds. Use it when an interview has one.</p><p style="margin-top:10px"><a href="#agents">AI agents</a> has 15 lessons on building with LangChain and LangGraph. Use it when you have more time.</p><p style="margin-top:10px">You need neither to follow the path.</p></section>
      <section><h2>📱 On another device?</h2><p>Your ticks are saved only in this browser. On a new device, tick everything up to where you were:</p>
        <div class="opts"><select class="upto" aria-label="Tick everything up to">${PATH.map((s, i) => `<option value="${i}">${esc(stepName(s))}</option>`).join('')}</select><button class="key" data-upto>Tick up to here</button></div></section>
    </div>`;
  $$('[data-place]').forEach(b => { b.onclick = () => { store.place = b.dataset.place; save(); pathPage(); $(`[data-place=${store.place}]`).focus(); }; });
  $('[data-upto]').onclick = () => { PATH.slice(0, +$('.upto').value + 1).forEach(s => { (store.done[s.key] ||= {}).told = true; }); save(); drawSide(); pathPage(); scrollTo(0, 0); };
}

// ---------- the 5 steps, and sessions without a page of their own ----------
function stepsPage() {
  const s = PATH[0];
  $('#main').innerHTML = `<h1>The 5 steps</h1><p class="lead">Learn these once. You use them in every scenario.</p>${needsBox(s)}<div class="doc">${SCENARIO_METHOD}</div>${stepEnd(s, 'I can say the 5 steps without looking')}`;
  wireEnd(s);
}
function sessionPage(s) {
  $('#main').innerHTML = `<div class="titleline"><h1>${esc(s.title)}</h1><span>Session ${s.n} · ${esc(PATH_BLOCKS[s.block])}</span></div>${needsBox(s)}
    <div class="doc">${s.text || '<p>The details of this one are in your own notes, not on this site.</p>'}${s.where === 'home' ? '<p><b>AI off</b>, and inline suggestions off too. Try it yourself before you look at the solution.</p>' : ''}</div>${doneWhen(s)}${stepEnd(s, 'I did this')}`;
  wireEnd(s);
}

// ---------- basics and the 3-question check ----------
function basicsPage(id) {
  const b = BASICS[id], s = stepByKey(`basics-${id}`);
  let answers = [];
  $('#main').innerHTML = `<div class="titleline"><h1>${esc(b.title)}</h1><span>${esc(b.about)}</span></div>
    <p class="lead">Know these already? <a href="#" class="skip">Go straight to the 3 questions</a>.</p>
    <div class="doc">${b.html}</div><h2 class="blockname" id="check">Are you ready?</h2><div class="board quiz"></div><div class="after"></div>`;
  const box = $('.quiz');
  const draw = () => {
    box.innerHTML = b.quiz.map((q, i) => `<div class="qq"><p><b>${i + 1}. ${esc(q.q)}</b></p><div class="opts">${q.options.map((o, j) => `<button class="key ${answers[i] === undefined ? '' : j === q.right ? 'is-right' : j === answers[i] ? 'is-wrong' : ''}" data-q="${i}" data-a="${j}"${answers[i] === undefined ? '' : ' disabled'}>${esc(o)}</button>`).join('')}</div>${answers[i] === undefined ? '' : `<p class="reason"><b>${answers[i] === q.right ? 'Yes.' : 'Not quite.'}</b> ${esc(q.why)}</p>`}</div>`).join('');
    $$('[data-q]', box).forEach(x => {
      x.onclick = () => {
        const i = +x.dataset.q, ok = +x.dataset.a === b.quiz[i].right;
        answers[i] = +x.dataset.a;
        if (ok) goodSound(); else badSound();
        draw(); result();
      };
    });
  };
  const result = () => {
    const full = b.quiz.every((_, i) => answers[i] !== undefined), right = b.quiz.filter((q, i) => answers[i] === q.right).length, passed = full && right === b.quiz.length;
    if (passed && !stepDone(s.key)) { setDone(s.key, true); confetti(box); }
    $('.after').innerHTML = passed || (!full && stepDone(s.key)) ? `<div class="ready yes"><p><b>${passed ? 'All 3 right. ' : ''}You've passed ${esc(b.title)}.</b></p></div>${stepEnd(s)}`
      : full ? `<div class="ready no"><p><b>${right} of 3.</b> Read the words above once more, then try again.</p></div><div class="opts"><button class="key main" data-again>Try again</button></div>` : '';
    if ($('[data-again]')) $('[data-again]').onclick = () => { answers = []; draw(); result(); $('.titleline').scrollIntoView(); };
  };
  $('.skip').onclick = e => { e.preventDefault(); $('#check').scrollIntoView(); };
  draw(); result();
}
