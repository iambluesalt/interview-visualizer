/* The main path: the start page and the 30 lessons. The lessons come from guide-data.js, which make_pages.py builds from ../guide.
 * Next always goes forward: to the next part, and after the last part to the next lesson. Ticks never decide where it goes. */
const stepDone = key => isDone(key, 'told');
const stepByKey = key => PATH.find(s => s.key === key);
const stepName = s => `${s.n}. ${s.title}`;
const partHash = (s, i) => `learn/${s.key}/${i + 1}`;
const placeIn = s => Math.min((store.at ||= {})[s.key] || 0, s.parts.length - 1);      // the part where you stopped
const minutesLeft = (s, from = 0) => s.parts.slice(from).reduce((sum, p) => sum + p.min, 0);
function setDone(key, on) {
  if (on) (store.done[key] ||= {}).told = true; else delete store.done[key];
  save(); drawSide();
}
/** What the start page offers: the lesson you were in, or else the next one in the list that isn't done. */
function nextStep() {
  const last = stepByKey(store.last), from = last ? PATH.indexOf(last) : 0;
  return [...PATH.slice(from), ...PATH.slice(0, from)].find(s => !stepDone(s.key));
}

// ---------- the other two sections ----------
const chip = (href, name, ok) => `<a class="need ${ok ? 'ok' : ''}" href="#${href}">${ok ? '✓' : '○'} ${esc(name)}</a>`;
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
/** AI agent lesson: the lessons of the path where this breaks. */
const BREAKS_IN = { 'ai-fail': ['scenario-1', 'scenario-2'], 'ai-serve': ['scenario-3', 'bugs'], 'ai-rag': ['scenario-4', 'scenario-6'], 'ai-eval': ['scenario-5'], 'ai-loop': ['scenario-7', 'bugs'], 'ai-approve': ['scenario-8'] };

// ---------- old addresses ----------
const OLD = {
  steps: 'steps', 'basics/1': 'api', 'basics/2': 'rag', 'basics/3': 'agents', 'basics/4': 'scenario-11', 'session/18': 'pitch', 'session/21': 'stories', 'session/22': 'stories', 'session/25': 'mock',
  ...Object.fromEntries([5, 10, 15, 20, 24].map(n => [`session/${n}`, 'coding'])), ...Object.fromEntries([1, 2, 3, 4, 5].map(n => [`scenarios/bug${n}`, 'bugs'])),
  ...Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`scenarios/${i + 1}`, `scenario-${i + 1}`])),
};

// ---------- start page ----------
function pathPage() {
  const next = nextStep(), done = PATH.filter(s => stepDone(s.key)).length, gate = PATH.findIndex(s => s.key === APPLY_AFTER) + 1, before = PATH.slice(0, gate).filter(s => !stepDone(s.key)).length;
  const at = next ? placeIn(next) : 0, shaky = PATH.filter(s => stepDone(s.key) && !store.star?.[s.key]);
  const row = s => {
    const ok = stepDone(s.key), i = placeIn(s), total = minutesLeft(s);
    const state = ok ? (store.star?.[s.key] ? '★ Can explain it' : 'Read') : i ? `Part ${i + 1} of ${s.parts.length}` : `${total} min`;
    return `<a class="row ${ok ? 'done' : s === next ? 'now' : ''}" href="#${partHash(s, ok ? 0 : i)}"><i>${ok ? '✓' : s.n}</i><span>${esc(s.title)}</span><em>${state}</em></a>`;
  };
  $('#main').innerHTML = `
    <h1>Start here</h1>
    <p class="lead">30 lessons, from zero to a full practice interview. Do the yellow one. Each lesson begins simply, explains everything, shows the code and ends with the answers interviewers expect.</p>
    <div class="board nowcard">
      ${next ? `<div class="nowbody"><p class="vlabel">${at ? 'Go on where you stopped' : 'Your next lesson'}</p><h2>${esc(stepName(next))}</h2>
        <p>${at ? `Part ${at + 1} of ${next.parts.length}: ${esc(next.parts[at].name)}. About ${minutesLeft(next, at)} minutes left.` : `${next.parts.length} short parts, about ${minutesLeft(next)} minutes together. You can stop after any part.`}</p>
        <a class="key main" href="#${partHash(next, at)}">${at ? 'Continue' : 'Start'}</a></div>`
      : '<div class="nowbody"><h2>You finished all 30 lessons</h2><p>Do one practice interview a week, and keep applying.</p><a class="key main" href="#learn/mock/2">30 quick questions</a></div>'}
      <div class="goal"><div class="goalbar"><i style="width:${done / PATH.length * 100}%"></i><u style="left:${gate / PATH.length * 100}%"></u></div>
        <p>${done} of ${PATH.length} done. ${before ? `<b>${before} more until you start applying.</b>` : '<b>📮 You know enough. Apply every week now.</b>'}</p></div>
    </div>
    ${shaky.length ? `<p class="again">🔁 <b>Say it again without looking:</b> ${shaky.slice(0, 3).map(s => `<a href="#${partHash(s, 0)}">${esc(s.title)}</a>`).join(', ')}</p>` : ''}
    ${PHASES.map(([title, about], p) => `<h2 class="blockname">${esc(title)}</h2><p class="about">${esc(about)}</p><div class="rows">${PATH.filter(s => s.phase === p).map(row).join('')}</div>${p === 0 ? '<p class="apply">📮 <b>Now start applying.</b> Don\'t wait until you feel ready. Parts 2 and 3 go on while you wait for replies.</p>' : ''}`).join('')}
    <div class="notes">
      <section><h2>🏢 In the office, on your phone</h2><ul><li>One lesson a day is enough. Split it over two or three breaks.</li><li>Every part takes a few minutes, and the page remembers where you stopped.</li><li>Nothing makes a sound, and you don't have to install or type anything.</li><li>Don't put your company's internal information into any AI tool or note.</li></ul></section>
      <section><h2>🏠 Your hour at home</h2><ol class="steps"><li><b>20 minutes:</b> say today's interview answers out loud, without looking.</li><li><b>30 minutes:</b> type today's code from memory. You can <a href="#code">run Python here</a>.</li><li><b>10 minutes:</b> read the first part of tomorrow's lesson.</li></ol></section>
      <section><h2>🧩 The other two sections</h2><p><a href="#coding">Coding</a> has 22 puzzle patterns, for when an interview has a puzzle round. <a href="#agents">AI agents</a> has 15 lessons with the real LangChain and LangGraph. You need neither of them to follow the path.</p></section>
      <section><h2>📱 On another device?</h2><p>Your progress is saved only in this browser. On a new device, mark everything up to where you were:</p>
        <div class="opts"><select class="upto" aria-label="Mark everything up to">${PATH.map((s, i) => `<option value="${i}">${esc(stepName(s))}</option>`).join('')}</select><button class="key" data-upto>Mark as done</button></div></section>
    </div>`;
  $('[data-upto]').onclick = () => {
    const upto = +$('.upto').value;
    PATH.slice(0, upto + 1).forEach(s => { (store.done[s.key] ||= {}).told = true; });
    store.last = PATH[Math.min(upto + 1, PATH.length - 1)].key;
    save(); drawSide(); pathPage(); scrollTo(0, 0);
  };
}

// ---------- one part of a lesson ----------
function readPage(s, i) {
  const part = s.parts[i], end = i === s.parts.length - 1, after = PATH[PATH.indexOf(s) + 1];
  store.last = s.key;
  (store.at ||= {})[s.key] = i;
  save();
  const back = i ? partHash(s, i - 1) : '', ahead = end ? (after ? partHash(after, 0) : '') : partHash(s, i + 1);
  $('#main').innerHTML = `
    <div class="readtop"><a href="#">‹ All lessons</a><span>Lesson ${s.n} of ${PATH.length}</span></div>
    <h1 class="readtitle">${esc(s.title)}</h1>
    <div class="read">
      <details class="toc"><summary>Part ${i + 1} of ${s.parts.length} <span>see all parts</span></summary><ol>${s.parts.map((p, j) => `<li><a href="#${partHash(s, j)}"${j === i ? ' aria-current="page"' : ''}><span>${p.icon} ${esc(p.name)}</span><small>${p.min} min</small></a></li>`).join('')}</ol></details>
      <article class="doc guide"><h2 class="parthead">${part.icon} ${esc(part.name)}</h2>${part.html}
        ${end ? `<div class="lessonend"><label class="check"><input type="checkbox"${store.star?.[s.key] ? ' checked' : ''}><b>I can explain this without looking ★</b></label><p>Not yet? That's fine. Go on, and the start page will remind you to come back.</p></div>` : ''}</article>
    </div>
    <nav class="readbar" aria-label="Move through the lesson"><div class="readline"><i style="width:${(i + 1) / s.parts.length * 100}%"></i></div>
      <div><a class="key" href="#${back}" aria-label="${i ? 'Back' : 'All lessons'}">‹<span>${i ? ' Back' : ' Lessons'}</span></a><span>${i + 1} / ${s.parts.length}</span>
      <a class="key main" data-next href="#${ahead}"><small>${end ? (after ? `Next lesson (${after.n})` : 'Finished') : 'Next'}</small>${esc(end ? (after ? after.title : 'Back to the start') : s.parts[i + 1].name)}</a></div></nav>`;
  if (matchMedia('(min-width: 1121px)').matches) $('.toc').open = true;
  $('[data-next]').onclick = () => {
    if (!end) return;
    store.at[s.key] = 0;
    if (!stepDone(s.key)) setDone(s.key, true);
  };
  const star = $('.lessonend input');
  if (star) star.onchange = () => { (store.star ||= {})[s.key] = star.checked; save(); if (star.checked) { goodSound(); confetti(star); } };
  $$('.pycode code').forEach(c => { const gap = c.textContent.search(/\S|$/); c.innerHTML = color(c.textContent.slice(gap)) || '&nbsp;'; });
  $$('.qq').forEach(q => $$('button', q).forEach(b => {
    b.onclick = () => {
      const ok = 'ok' in b.dataset;
      $$('button', q).forEach(x => { x.disabled = true; if ('ok' in x.dataset) x.classList.add('is-right'); });
      if (!ok) b.classList.add('is-wrong');
      const why = $('.reason', q);
      why.insertAdjacentHTML('afterbegin', `<b>${ok ? 'Yes.' : 'Not quite.'}</b> `);
      why.hidden = false;
      if (ok) goodSound(); else badSound();
    };
  }));
  $$('[data-note]').forEach(t => {
    const fit = () => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px`; };
    t.value = (store.notes ||= {})[t.dataset.note] || '';
    t.oninput = () => { store.notes[t.dataset.note] = t.value; save(); fit(); };
    fit();
  });
  document.onkeydown = e => {
    if (e.altKey || e.ctrlKey || e.metaKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.key === 'ArrowRight') $('[data-next]').click(); else if (e.key === 'ArrowLeft') location.hash = back;
  };
  stopPlayer = () => { document.onkeydown = null; };
}
