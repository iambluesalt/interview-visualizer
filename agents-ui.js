/* The pages of the AI agents section. The step player, the Build puzzle and the trainer come from app.js. */
const inAgents = page => page === 'agents' || page === 'pick' || !!byId(page)?.track;

// ---------- two extra pictures for the board ----------
/** Boxes joined by arrows. Everything is measured in units of 1/600 of the board's width, so it shrinks as one piece. */
function drawFlow(v) {
  const W = 600, H = v.h, box = new Map(v.nodes.map(n => [n.id, { x: (n.x / 100) * W, y: (n.y / 100) * H, w: Math.max(66, n.v.length * 9.6 + 24), h: 40 }]));
  const pairs = new Set(v.edges.map(e => `${e.from}>${e.to}`));
  const arrows = [...v.edges].sort((a, b) => a.hot - b.hot).map(e => {
    const a = box.get(e.from), b = box.get(e.to), len = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
    const side = pairs.has(`${e.to}>${e.from}`) ? 9 : 0, ox = -uy * side, oy = ux * side;       // two arrows between the same boxes run side by side
    const out = (r, s) => { const reach = Math.min(Math.abs(ux) > 0.01 ? (r.w / 2 + 6) / Math.abs(ux) : 1e9, Math.abs(uy) > 0.01 ? (r.h / 2 + 8) / Math.abs(uy) : 1e9); return [r.x + s * ux * reach + ox, r.y + s * uy * reach + oy]; };
    const [sx, sy] = out(a, 1), [ex, ey] = out(b, -1), t = Math.atan2(uy, ux), wing = s => `${ex - 10 * Math.cos(t + s)} ${ey - 10 * Math.sin(t + s)}`;
    const flat = Math.abs(ux) > 0.7, tx = (sx + ex) / 2 + (flat ? 0 : ox > 0 ? 8 : -8), ty = (sy + ey) / 2 + (flat ? (side && oy > 0 ? 17 : -8) : 4);
    return `<g class="edge${e.hot ? ' e-cur' : ''}${e.dash ? ' dash' : ''}"><path d="M${sx} ${sy}L${ex} ${ey}"/><path class="tip" d="M${wing(0.5)}L${ex} ${ey}L${wing(-0.5)}"/>${e.w ? `<text x="${tx}" y="${ty}" style="text-anchor:${flat ? 'middle' : ox > 0 ? 'start' : 'end'}">${esc(e.w)}</text>` : ''}</g>`;
  }).join('');
  return `<div class="flowbox"><div class="flow"><div style="aspect-ratio:${W}/${H}"><svg viewBox="0 0 ${W} ${H}" aria-hidden="true">${arrows}</svg>${v.nodes.map(n => { const r = box.get(n.id); return `<div class="spot" style="left:${n.x}%;top:${n.y}%">${tile(n.v, `${n.st}${/^(START|END|question|answer)$/.test(n.id) && !(v.edges.some(e => e.from === n.id) && v.edges.some(e => e.to === n.id)) ? ' stop' : ''}`, `box-${n.id}`, ` style="--w:${r.w}"`)}</div>`; }).join('')}</div></div></div>`;
}
/** The list of messages, newest at the bottom. */
const drawChat = v => `<div class="chat">${v.items.map(m => `<span>${m.who}</span>${tile(m.text, m.st, m.k)}`).join('')}</div>`;

// ---------- Build: what is already in place, and what may go in any order ----------
const AGENT_GIVEN = /^$|^(#|"""|from |import |def |async def |class |@|print\(|if __name__|[A-Z_]{3,} = |[)\]}],?$|return "I couldn't)/;
function agentGroups(a, pieces) {
  const groups = [...(a.anyOrder || []), pieces.map(p => p.key).filter(k => k.startsWith('builder.add_'))];
  let fields = null;
  for (const p of pieces) {
    if (/^class /.test(p.key)) groups.push(fields = []);
    else if (fields && /^\s/.test(p.text)) fields.push(p.key);
    else if (p.key) fields = null;
  }
  return groups;
}

// ---------- lesson page ----------
/** Problems from the scenarios that this lesson helps to solve. */
const lessonScenarios = a => {
  const list = SCENARIOS.filter(s => s.lesson === a.id);
  return list.length ? `<p class="lead">🚨 <b>What if it breaks?</b> Practise it: ${list.map(s => `<a href="#scenarios/${s.id}">${esc(s.title)}</a>`).join(' · ')}</p>` : '';
};
const linkList = links => `<ul class="links">${links.map(([title, url, kind, why]) => `<li><a href="${url}" target="_blank" rel="noopener">${esc(title)}</a> <span class="tagword ${kind}">${kind === 'must' ? 'read this' : 'if you want more'}</span><br>${md(why)}</li>`).join('')}</ul>`;
const defs = pairs => `<dl>${pairs.map(([k, v]) => `<dt>${md(k)}</dt><dd>${md(v)}</dd>`).join('')}</dl>`;
function agentPage(a, stage) {
  const [calls, callsText, extra, extraText] = a.cost;
  $('#main').innerHTML = `
    <div class="titleline"><h1>${a.title}</h1><span>${a.name} · lesson ${a.n} of ${AGENTS.length}</span></div>
    ${learnFirst(a)}
    <div class="intro">
      <div><h2>❓ The problem</h2><p>${md(a.need)}</p></div>
      <div><h2>🧒 The idea in plain words</h2><p>${md(a.plain)}</p></div>
    </div>
    <nav class="tabs" aria-label="Steps of this lesson">${AGENT_STAGES.map(([s, name], i) => `<a href="#${a.id}/${s}" data-s="${s}" class="${isDone(a.id, s) ? 'done' : ''}"${s === stage ? ' aria-current="page"' : ''}><b>${i + 1}</b>${name}</a>`).join('')}</nav>
    <div id="stage"></div>
    ${lessonScenarios(a)}
    <div class="notes">
      <section><h2>🔎 When do you need this?</h2><ul>${a.spot.map(s => `<li>${md(s)}</li>`).join('')}</ul></section>
      <section><h2>⚖️ Why this way and not another?</h2>${defs(a.why)}</section>
      <section><h2>🎤 What they may ask you</h2>${defs(a.says)}</section>
      <section><h2>🔥 Common mistakes</h2><ul>${a.burns.map(s => `<li>${md(s)}</li>`).join('')}</ul></section>
      <section><h2>⏱️ What it costs</h2><div class="costs"><div><strong>${esc(calls)}</strong><span>${md(callsText)}</span></div><div><strong>${esc(extra)}</strong><span>${md(extraText)}</span></div></div><h2 style="margin-top:26px">💼 In real products</h2><p>${md(a.real)}</p></section>
      <section><h2>📎 Go deeper</h2>${linkList(a.links)}</section>
    </div>`;
  if (stage === 'build') buildStage(a);
  else if (stage === 'solve') runStage(a);
  else player(a, stage === 'predict');
}

// ---------- Run: the real file on your computer ----------
function runStage(a) {
  const next = AGENTS[a.n];
  $('#stage').innerHTML = `<div class="work"><div class="panel"><h2>Run the real file</h2>
      <p>In a terminal, in the <code>interview-roadmap\\agents</code> folder:</p>
      <pre class="term">.venv\\Scripts\\python ${a.file}</pre>
      <p>You should see:</p><pre class="term out">${esc(AGENT_CODE[a.file].output)}</pre>
      <p class="hint">No API key needed. A practice model answers, so your output is the same every time. The README in that folder shows how to switch to a real model.</p></div>
    <div class="panel"><h2>Then make it yours</h2><ol class="steps">${a.tries.map(([change, see]) => `<li>${md(change)}<details><summary>What you should see</summary><pre class="term out">${esc(see)}</pre></details></li>`).join('')}<li>Open an empty file and write the lesson again, with no AI. Look at the board when you are stuck, not at the code.</li></ol>
      <label class="check" style="margin-top:12px"><input type="checkbox"${isDone(a.id, 'solve') ? ' checked' : ''}><b>I wrote it from an empty file and it runs</b></label>
      ${next ? `<div class="opts"><a class="key main" href="#${next.id}">Next lesson: ${next.name}</a></div>` : '<div class="opts"><a class="key main" href="#pick">Now practise: What does it need?</a></div>'}</div></div>`;
  $('#stage input').onchange = e => {
    if (e.target.checked) { markDone(a.id, 'solve'); goodSound(); confetti(e.target); } else { delete store.done[a.id].solve; save(); drawSide(); $('.tabs a[data-s=solve]').classList.remove('done'); }
  };
}

// ---------- start page ----------
const APP_PARTS = [
  ['1. The problem', 'Who has it, and how will we know it is solved? Is AI needed at all?', 'Now', 'ai-call'],
  ['2. The AI part', 'Model, prompts, tools, and the graph that connects them.', 'Now', 'ai-loop'],
  ['3. Data', 'Your documents, search, saved conversations, user facts.', 'Now', 'ai-rag'],
  ['4. Back end', 'The API around it: login, limits, streaming, errors.', 'Now', 'ai-serve'],
  ['5. Quality', 'Test cases, evals, and a trace of what every run did.', 'Now', 'ai-eval'],
  ['6. Safety', 'Permissions, approval, private data, tricked models.', 'Now', 'ai-approve'],
  ['7. Running it', 'Docker, cloud, cost, alerts.', 'Stage S5', ''],
  ['8. Front end', 'What people see and click.', 'Later', ''],
];
const LADDER = [
  ['Text in, text out', 'One model call', 'ai-call'], ['My code needs fields, not prose', 'Structured output', 'ai-form'], ['It needs live data, or has to do something', 'A tool', 'ai-tool'],
  ['I can draw the steps', 'A workflow in LangGraph', 'ai-graph'], ['The steps depend on what it finds', 'An agent: `create_agent`', 'ai-create'], ['The answers are in our documents', 'RAG', 'ai-rag'],
  ['One agent gets lost, and the parts are independent', 'Fan-out, or several agents', 'ai-fan'],
];
function agentsHome() {
  const due = AGENTS.filter(a => isDue(a.id)), next = AGENTS.find(a => nextStage(a.id)), stage = next && nextStage(next.id), finished = AGENTS.filter(a => !nextStage(a.id)).length;
  $('#main').innerHTML = `
    <p class="sidenote">🧭 This section is for <b>building with LangChain and LangGraph</b>, when you have more time. You don't need it for the path. <a href="#">Go to your next step</a></p>
    <h1>An AI app is a normal back end with a model inside</h1>
    <p class="lead">${AGENTS.length} lessons, from one model call to a tested agent behind an API. Each lesson starts with a problem, and shows the smallest thing that solves it. The code is real LangChain and LangGraph.</p>
    <div class="board" style="margin-top:22px">
      <div class="pathhead"><p>${finished} of ${AGENTS.length} lessons finished</p>${next ? `<a class="key main" href="#${next.id}/${stage}">${finished || stage !== 'watch' ? 'Continue' : 'Start'} with ${next.name}</a>` : '<p>All done. Keep the reviews going.</p>'}</div>
      ${AGENT_PARTS.map(([title, about], i) => `<h2 class="pathtitle">${title}<small>${about}</small></h2><div class="path">${AGENTS.filter(a => a.part === i).map(a => `<a class="tile ${a === next ? 'cur' : nextStage(a.id) ? '' : 'good'}" href="#${a.id}"><span>${a.n}. ${a.name}<small>${a.title}</small></span>${pips(a.id)}</a>`).join('')}</div>`).join('')}
    </div>
    <div class="notes">
      ${due.length ? `<section class="wide2"><h2>🔁 Build these again today</h2><p>You built them a few days ago. Doing it again now is what makes it stick.</p><div class="opts">${due.map(a => `<a class="key" href="#${a.id}/build">${a.name}</a>`).join('')}</div></section>` : ''}
      <section class="wide2"><h2>🚨 What do you do when it breaks?</h2><p style="max-width:66ch">Interviewers often describe a problem and watch how you think: a traffic spike, a wrong answer, a bill that is 8 times higher. These pages show the logs and the solution, step by step.</p><div class="opts"><a class="key main" href="#">See all of them on the start page</a></div></section>
      <section class="wide2"><h2>🪜 Which one does my problem need?</h2><p style="max-width:66ch">Start at the top and stop at the first row that fits. Every step down costs more, takes longer and is harder to test.</p>
        <div style="overflow-x:auto"><table><thead><tr><th>The problem</th><th>Use</th></tr></thead><tbody>${LADDER.map(([p, u, id]) => `<tr><td>${p}</td><td><a href="#${id}">${md(u)}</a></td></tr>`).join('')}</tbody></table></div><div class="opts"><a class="key" href="#pick">Practise this choice</a></div></section>
      <section class="wide2"><h2>🧩 The parts of an AI app</h2><p style="max-width:66ch">There are more than three. And <strong>system design isn't a part</strong>: it is how you choose and connect all of them, and explain why.</p>
        <div style="overflow-x:auto"><table><thead><tr><th>Part</th><th>What it is about</th><th>When</th></tr></thead><tbody>${APP_PARTS.map(([p, w, when, id]) => `<tr><td><strong>${p}</strong></td><td>${w}</td><td>${id ? `<a href="#${id}">${when}</a>` : when}</td></tr>`).join('')}</tbody></table></div></section>
      <section><h2>🗺️ How to use this</h2><ol class="steps">
          <li><strong>Watch.</strong> See the agent work, one line of code at a time.</li>
          <li><strong>Predict.</strong> Say what happens next before it does.</li>
          <li><strong>Build.</strong> Put the code lines in order.</li>
          <li><strong>Run.</strong> Start the real file on your computer, change it, then write it from an empty file.</li></ol></section>
      <section><h2>📎 Do I have to read the links?</h2><p>Not to follow a lesson. Everything you need is here. Open the ones marked "read this" <strong>after</strong> the Build step: they make sense much faster then.</p><p style="margin-top:12px">Go to the official docs when you build something of your own, or when code fails after an update. LangChain changes quickly, and old blog posts and videos often show code that no longer works.</p></section>
      <section class="wide2"><h2>🎤 How to explain any AI app in an interview</h2><ol class="steps" style="max-width:66ch">
          <li>The problem, and who has it.</li><li>Why a model is needed, and which parts are plain code.</li><li>Draw it: the nodes, the arrows, the state.</li><li>What can go wrong, and what happens then: wrong answer, failed tool, tricked model.</li><li>How you know that it works: test cases and numbers.</li><li>What it costs and how long it takes. What you would do next.</li></ol></section>
    </div>`;
  if (!calm.matches) $$('.path a').forEach((e, i) => e.animate([{ offset: 0, opacity: 0, transform: 'translateY(-22px)' }], { duration: 380, delay: i * 32, fill: 'backwards', easing: 'cubic-bezier(.3,1.4,.6,1)' }));
}
const AGENT_DECK = () => ({
  title: 'What does it need?', lead: 'In interviews and at work, the hard part is choosing the right tool. Read the problem, look for the giveaway words, and pick the smallest thing that solves it.',
  questions: AGENT_QUESTIONS, items: AGENTS, name: id => byId(id).name, score: 'You got', head: ['If the problem is…', 'Think of'],
});
