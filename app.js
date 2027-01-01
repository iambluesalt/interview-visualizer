/* Page logic: routing, the step player, the Build puzzle, the pattern trainer, and saved progress.
 * The AI agent lessons use the same player and puzzle. Their own pages are in agents-ui.js. */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const md = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const byId = id => ALGOS.find(a => a.id === id) || AGENTS.find(a => a.id === id);

// ---------- saved progress (stays in this browser) ----------
const STAGES = [['watch', 'Watch'], ['predict', 'Predict'], ['build', 'Build'], ['solve', 'Solve']];
const AGENT_STAGES = [...STAGES.slice(0, 3), ['solve', 'Run']];   // agent lessons end with running the real file
const stagesOf = a => (a.track ? AGENT_STAGES : STAGES);
const CORE = 13;                                     // the first 13 lessons come first; the others build on them
const DAY = 864e5, REVIEW_AFTER = [2, 7];            // days to wait before building it again
const store = (() => {
  const blank = { done: {}, builds: {}, solved: {}, drafts: {}, list: { all: false, noHard: false, noDone: false }, sound: false, speed: 1 };
  try { return { ...blank, ...JSON.parse(localStorage.getItem('dsa-visualizer') || '{}') }; } catch { return blank; }
})();
const save = () => { try { localStorage.setItem('dsa-visualizer', JSON.stringify(store)); } catch { /* private window: progress lasts until you close it */ } };
const isDone = (id, stage) => !!store.done[id]?.[stage];
const markDone = (id, stage) => { (store.done[id] ||= {})[stage] = true; save(); drawSide(); $(`.tabs a[data-s=${stage}]`)?.classList.add('done'); };
/** Tick a LeetCode problem on or off. A lesson's main problem also ticks that lesson's Solve step. */
function tick(slug, on) {
  if (on) store.solved[slug] = true; else delete store.solved[slug];
  const a = ALGOS.find(x => x.lc[1] === slug);
  if (a && on) markDone(a.id, 'solve');
  else if (a) { delete store.done[a.id]?.solve; drawSide(); $('.tabs a[data-s=solve]')?.classList.remove('done'); }
  save();
}
const isDue = id => { const b = store.builds[id]; return !!b && b.n <= REVIEW_AFTER.length && Date.now() - b.last >= REVIEW_AFTER[b.n - 1] * DAY; };
const nextStage = id => STAGES.map(s => s[0]).find(s => !isDone(id, s));
const pips = id => `<span class="pips" title="${stagesOf(byId(id)).map(s => s[1]).join(', ')}">${STAGES.map(([s]) => `<i class="${isDone(id, s) ? 'on' : ''}"></i>`).join('')}</span>`;

// ---------- sound and celebration ----------
let audio;
function tone(freq, len = 0.13, delay = 0) {
  if (!store.sound) return;
  audio ||= new AudioContext();
  const t = audio.currentTime + delay, o = audio.createOscillator(), g = audio.createGain();
  o.type = 'triangle';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.07, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(audio.destination);
  o.start(t);
  o.stop(t + len);
}
const note = n => 262 * 2 ** (([0, 2, 4, 7, 9][n % 5] + 12 * Math.floor(n / 5)) / 12);   // a scale where every note sounds good together
const goodSound = () => [5, 7, 9].forEach((n, i) => tone(note(n), 0.22, i * 0.07));
const badSound = () => tone(150, 0.2);

function confetti(el) {
  if (calm.matches) return;
  const r = el.getBoundingClientRect(), colors = ['--now', '--play', '--done', '--bad'];
  for (let i = 0; i < 34; i++) {
    const b = document.createElement('i'), angle = -Math.PI * (0.15 + 0.7 * Math.random()), reach = 90 + Math.random() * 190;
    b.className = 'bit';
    b.style.cssText = `left:${r.left + r.width / 2}px;top:${r.top + 20}px;background:var(${colors[i % 4]})`;
    document.body.append(b);
    const x = Math.cos(angle) * reach, y = Math.sin(angle) * reach;
    b.animate([
      { transform: 'none', opacity: 1 },
      { transform: `translate(${x}px, ${y}px) rotate(${ri(-200, 200)}deg)`, opacity: 1, offset: 0.45, easing: 'ease-in' },
      { transform: `translate(${x * 1.25}px, ${y + 260}px) rotate(${ri(-500, 500)}deg)`, opacity: 0 },
    ], { duration: 1300 + Math.random() * 500, easing: 'ease-out' }).onfinish = () => b.remove();
  }
}
const shake = el => !calm.matches && el.animate([0, -7, 7, -5, 5, 0].map(x => ({ transform: `translateX(${x}px)` })), 320);

// ---------- drawing the board ----------
const attr = k => (k === undefined ? '' : ` data-k="${esc(k)}"`);
const tile = (v, st, k, extra = '') => `<div class="tile ${st || ''}"${attr(k)}${extra}>${esc(v)}</div>`;
const DRAW = {
  array(v, ctx) {
    const cols = v.items.map((x, i) => {
      const ptrs = Object.entries(v.ptr).filter(([, at]) => at === i).map(([name]) => `<div class="ptr ptr-${name.replace(/\W/g, '')}" data-k="ptr-${v.id}-${name}">${name}</div>`).join('');
      return `<div><div class="idx">${v.heads ? v.heads[i] : i}</div>${tile(x, v.st[i], v.keys ? v.keys[i] : `${v.id}-${i}`)}<div class="ptrs">${ptrs}</div></div>`;
    });
    return `<div class="arr" style="--rows:${ctx.rows[v.id] || 0};grid-template-columns:repeat(${v.items.length},minmax(32px,56px))">${cols.join('')}</div>`;
  },
  row(v) {
    const [a, b] = v.ends || [];
    const items = v.items.length ? v.items.map(x => tile(x.v, x.st, x.k)).join('') : '<span class="empty">empty</span>';
    return `<div class="items${v.big ? ' big' : ''}">${v.items.length && a ? `<span class="end">${a}</span>` : ''}${items}${v.items.length && b ? `<span class="end">${b}</span>` : ''}</div>`;
  },
  linked(v) {
    const n = v.items.length;
    const ptrs = i => `<div class="ptrs" style="--rows:2">${Object.entries(v.ptr).filter(([, at]) => at === i).map(([p]) => `<div class="ptr ptr-${p}" data-k="ptr-${p}">${p}</div>`).join('')}</div>`;
    const arrow = (owner, left) => `<svg class="arrow ${left ? 'left' : ''}" data-k="arrow-${owner}" viewBox="0 0 26 14"><path d="M2 7h21M17 2l6 5-6 5"/></svg>`;
    const gap = g => `<div class="gap">${g < v.flipped ? arrow(g, true) : g > 0 && g - 1 >= v.flipped ? arrow(g - 1, false) : ''}</div>`;
    const none = i => `<div><div class="none">None</div>${ptrs(i)}</div>`;
    return `<div class="linked">${none(-1)}${v.items.map((x, i) => gap(i) + `<div class="node">${tile(x, i === v.cur ? 'cur' : i < v.flipped ? 'good' : '', `node-${i}`)}${ptrs(i)}</div>`).join('')}${gap(n)}${none(n)}</div>`;
  },
  tree(v) {
    const depth = i => Math.floor(Math.log2(i + 1)), H = 64;
    const x = i => ((i + 1 - 2 ** depth(i) + 0.5) / 2 ** depth(i)) * 100, y = i => depth(i) * H + 4;
    const has = new Set(v.nodes.map(d => d.i)), slots = range(v.cap || 0).filter(i => !has.has(i));
    const height = (Math.max(depth(Math.max(0, ...has)), v.cap ? depth(v.cap - 1) : 0) + 1) * H;
    const lines = [...has, ...slots].filter(i => i > 0).map(i => { const p = (i - 1) >> 1; return `<line x1="${x(p)}" y1="${y(p) + 23}" x2="${x(i)}" y2="${y(i) + 23}"/>`; }).join('');
    return `<div class="tree${v.small ? ' small' : ''}${v.wide ? ' wide' : ''}" style="height:${height}px"><svg viewBox="0 0 100 ${height}" preserveAspectRatio="none">${lines}</svg>`
      + slots.map(i => `<div class="slot" style="left:${x(i)}%;top:${y(i)}px"></div>`).join('')
      + v.nodes.map(d => `<div style="position:absolute;left:${x(d.i)}%;top:${y(d.i)}px">${tile(d.v, d.st || (d.ring ? 'good' : ''), d.k)}</div>`).join('') + '</div>';
  },
  grid(v) {
    const plain = c => (v.plain ? '' : c === '1' ? 'land' : 'flat');
    return `<div class="map" style="grid-template-columns:repeat(${v.cells[0].length},minmax(30px,50px))">${v.cells.map((r, y) => r.map((c, x) => tile(c, v.st[`${y},${x}`] || plain(c), v.keys ? v.keys[y][x] : `${v.name || 'g'}-${y}-${x}`)).join('')).join('')}</div>`;
  },
  /** Bars on a timeline. */
  lanes(v) {
    const pc = n => (n / v.max) * 100, step = v.max > 12 ? 4 : 2, count = Math.max(1, ...v.bars.map(b => b.lane + 1));
    return `<div class="lanes" style="height:${count * 36 + 20}px">${range(Math.floor(v.max / step) + 1).map(i => `<span style="left:${pc(i * step)}%">${i * step}</span>`).join('')}${v.bars.map(b =>
      `<div class="tile lane ${b.st || ''}"${attr(b.k)} style="left:${pc(b.lo)}%;width:${pc(b.hi - b.lo)}%;top:${b.lane * 36 + 4}px">${b.lo}-${b.hi}</div>`).join('')}</div>`;
  },
  /** Circles joined by arrows. With `line`, the circles sit in a row and long arrows bend over the top. */
  graph(v) {
    const W = 460, H = v.line ? 130 : 260, spots = v.spots || GRAPH_SPOTS, name = n => (n.id === undefined ? n.v : n.id);
    const at = new Map(v.nodes.map((n, i) => [name(n), [(spots[i][0] / 100) * W, (spots[i][1] / 100) * H]])), pairs = new Set(v.edges.map(e => `${e.from}>${e.to}`));
    const gap = v.line ? 26 : 32;
    const arrows = v.edges.map(e => {
      const [ax, ay] = at.get(e.from), [bx, by] = at.get(e.to), len = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / len, uy = (by - ay) / len;
      const bend = v.line ? (len > (W / v.nodes.length) * 1.5 ? 44 : pairs.has(`${e.to}>${e.from}`) ? 14 : 0) : pairs.has(`${e.to}>${e.from}`) ? 22 : 0;
      const cx = (ax + bx) / 2 + uy * bend * 2, cy = (ay + by) / 2 - (v.line ? Math.abs(ux) : ux) * bend * 2;
      const toward = (px, py) => { const d = Math.hypot(cx - px, cy - py) || 1; return [px + ((cx - px) / d) * gap, py + ((cy - py) / d) * gap]; };
      const [sx, sy] = toward(ax, ay), [ex, ey] = toward(bx, by), t = Math.atan2(ey - cy, ex - cx), wing = s => `${ex - 10 * Math.cos(t + s)} ${ey - 10 * Math.sin(t + s)}`;
      const mx = (sx + 2 * cx + ex) / 4, my = (sy + 2 * cy + ey) / 4;
      return `<g class="edge ${e.st ? `e-${e.st}` : ''}"><path d="M${sx} ${sy}Q${cx} ${cy} ${ex} ${ey}M${wing(0.5)}L${ex} ${ey}L${wing(-0.5)}"/>${e.w === undefined ? '' : `<circle cx="${mx}" cy="${my}" r="11"/><text x="${mx}" y="${my + 4.5}">${e.w}</text>`}</g>`;
    }).join('');
    return `<div class="graph${v.line ? ' line' : ''}" style="aspect-ratio:${W}/${H}"><svg viewBox="0 0 ${W} ${H}" aria-hidden="true">${arrows}</svg>${v.nodes.map((n, i) =>
      `<div class="spot${spots[i][1] < 30 ? ' up' : ''}" style="left:${spots[i][0]}%;top:${spots[i][1]}%">${tile(n.v, n.st, n.k)}${n.sub ? `<span>${esc(n.sub)}</span>` : ''}</div>`).join('')}</div>`;
  },
  /** Letters branching out from a root. `all` fixes every letter's place, so nothing moves as words are added. */
  trie(v) {
    const kids = id => v.all.filter(x => x.length === id.length + 1 && x.startsWith(id)), place = new Map(), H = 56;
    let leaves = 0;
    const put = id => { const ks = kids(id).map(put); const x = ks.length ? (ks[0] + ks.at(-1)) / 2 : leaves++ + 0.5; place.set(id, x); return x; };
    put('');
    const x = id => (place.get(id) / leaves) * 100, y = id => id.length * H + 4, height = (Math.max(...v.all.map(s => s.length)) + 1) * H;
    return `<div class="tree trie" style="height:${height}px;max-width:${Math.max(200, leaves * 96)}px"><svg viewBox="0 0 100 ${height}" preserveAspectRatio="none">${v.nodes.filter(n => n.id).map(n => { const p = n.id.slice(0, -1); return `<line x1="${x(p)}" y1="${y(p) + 20}" x2="${x(n.id)}" y2="${y(n.id) + 20}"/>`; }).join('')}</svg>${v.nodes.map(n =>
      `<div style="position:absolute;left:${x(n.id)}%;top:${y(n.id)}px">${tile(n.v, `${n.st || ''}${n.end ? ' ends' : ''}${n.id ? '' : ' rootnode'}`, n.k)}</div>`).join('')}</div>`;
  },
  flow: v => drawFlow(v),
  chat: v => drawChat(v),
  levels(v) {
    const total = v.n > 1 ? Math.ceil(Math.log2(v.n)) + 1 : 1;
    return `<div class="levels">${range(total).map(d => `<div class="level" style="grid-template-columns:repeat(${v.n},minmax(34px,62px))">${(v.rows[d] || []).map(s =>
      `<div class="seg" style="grid-column:${s.lo + 1} / span ${s.cells.length}">${s.cells.map(c => (c ? tile(c.v, c.st, c.k) : tile('', 'flat'))).join('')}</div>`).join('')}</div>`).join('')}</div>`;
  },
};
const GRAPH_SPOTS = [[8, 49], [33, 20], [33, 78], [67, 20], [67, 78], [92, 49]];
const viewHtml = (step, ctx) => step.view.map(v => `<div>${v.label ? `<div class="vlabel">${esc(v.label)}</div>` : ''}${DRAW[v.t](v, ctx)}</div>`).join('');

/** Swap in the new picture, then slide every tile from where it was to where it is now. */
function paint(el, html) {
  const old = new Map($$('[data-k]', el).map(e => {
    const cs = getComputedStyle(e);
    return [e.dataset.k, { r: e.getBoundingClientRect(), bg: cs.backgroundColor, rot: cs.rotate }];
  }));
  el.innerHTML = html;
  if (calm.matches || !old.size) return;
  for (const e of $$('[data-k]', el)) {
    const o = old.get(e.dataset.k);
    if (!o) { e.animate([{ offset: 0, opacity: 0, transform: 'scale(.5) translateY(-14px)' }], { duration: 300, easing: 'cubic-bezier(.3,1.5,.6,1)' }); continue; }
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    if (e.classList.contains('lane')) {              // bars keep their left edge and stretch
      e.animate([{ transform: `translate(${o.r.left - r.left}px, ${o.r.top - r.top}px)`, width: `${o.r.width}px`, backgroundColor: o.bg }, { transform: 'none', width: `${r.width}px`, backgroundColor: cs.backgroundColor }], { duration: 420, easing: 'cubic-bezier(.3,1.25,.6,1)' });
      continue;
    }
    const dx = o.r.left + o.r.width / 2 - r.left - r.width / 2, dy = o.r.top + o.r.height / 2 - r.top - r.height / 2, far = Math.hypot(dx, dy);
    if (far < 1 && o.bg === cs.backgroundColor) continue;
    const from = { transform: `translate(${dx}px, ${dy}px)`, backgroundColor: o.bg }, to = { transform: 'none', backgroundColor: cs.backgroundColor };
    if (o.rot !== cs.rotate) { from.rotate = o.rot === 'none' ? '0deg' : o.rot; to.rotate = cs.rotate === 'none' ? '0deg' : cs.rotate; }
    const lift = far > 24 && e.classList.contains('tile');
    if (lift) e.style.zIndex = 2;
    e.animate(lift ? [from, { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - 16}px) scale(1.1)`, offset: 0.45 }, to] : [from, to],
      { duration: lift ? 460 : 340, easing: lift ? 'ease-in-out' : 'cubic-bezier(.3,1.35,.6,1)' });
  }
}

// ---------- Python colouring ----------
const PY = /(#.*)|("[^"]*"|'[^']*')|\b(def|class|return|if|elif|else|while|for|in|not|and|or|is|from|import|continue|break|pass|lambda|try|except|raise|with|as|nonlocal|global|yield|async|await|None|True|False)\b|\b(\d+)\b|\b(len|range|enumerate|min|max|set|deque|sorted|float|sum|reversed|print|list|dict|int|str|abs|any|all|zip|map|OrderedDict)\b/g;
const color = line => {
  let out = '', at = 0;
  for (const m of line.matchAll(PY)) {
    out += esc(line.slice(at, m.index)) + `<span class="${['com', 'str', 'kw', 'num', 'fn'][m.slice(1).findIndex(Boolean)]}">${esc(m[0])}</span>`;
    at = m.index + m[0].length;
  }
  return out + esc(line.slice(at));
};

// ---------- sidebar ----------
const inPath = page => page === '' || page === 'learn' || page === 'favorites';
const trackTabs = now => `<div class="tracks" role="group" aria-label="Section">${[['', 'Start'], ['coding', 'Coding'], ['agents', 'AI agents']].map(([p, t]) => `<a href="#${p}"${p === now ? ' aria-current="true"' : ''}>${t}</a>`).join('')}</div>`;
/** The start section lists every lesson of the path, with a mark for done. */
function drawPathSide(scrolled) {
  const [page, at] = route(), fav = page === 'favorites', key = fav ? '' : at, item = s => `<a href="#${partHash(s, stepDone(s.key) ? 0 : placeIn(s))}"${s.key === key ? ' aria-current="page"' : ''}>${esc(stepName(s))}<b class="mark">${stepDone(s.key) ? '✓' : ''}</b></a>`;
  $('#side').innerHTML = `<a class="brand" href="#"><i></i><i></i> <span>Interview path</span></a>
    ${trackTabs('')}
    <nav class="pathnav" aria-label="Pages"><a href="#"${key || fav ? '' : ' aria-current="page"'}>Start</a><a href="#favorites"${fav ? ' aria-current="page"' : ''}>Favorites<b class="mark">${favorites().length || ''}</b></a>${PHASES.map(([title], p) => `<h2>${esc(title)}</h2>${PATH.filter(s => s.phase === p).map(item).join('')}`).join('')}</nav>
    <select aria-label="Go to page"><option value="">Start</option><option value="favorites">Favorites (${favorites().length})</option>${PATH.map(s => `<option value="learn/${s.key}">${stepDone(s.key) ? '✓ ' : ''}${esc(stepName(s))}</option>`).join('')}</select>
    <button class="soundbtn" aria-pressed="${store.sound}">Sound: ${store.sound ? 'on' : 'off'}</button>`;
  wireSide(scrolled, fav ? 'favorites' : key ? `learn/${key}` : '');
}
function drawSide() {
  const [page] = route(), scrolled = $('#side nav')?.parentNode.scrollTop || 0, cur = id => (page === id ? ' aria-current="page"' : ''), agents = inAgents(page);
  const lessons = list => list.map(a => `<a href="#${a.id}"${cur(a.id)}>${a.track ? a.name : LESSONS[a.id].name}${pips(a.id)}</a>`).join('');
  if (inPath(page)) return drawPathSide(scrolled);
  const extra = agents ? [['agents', 'All lessons'], ['pick', 'What does it need?']] : [['coding', 'All patterns'], ['patterns', 'Name the pattern'], ['code', 'Write your own code'], ['list', 'Question list']];
  const groups = agents ? AGENT_PARTS.map(([title], i) => [title, AGENTS.filter(a => a.part === i)]) : [[`First ${CORE}`, ALGOS.slice(0, CORE)], [`Then these ${ALGOS.length - CORE}`, ALGOS.slice(CORE)]];
  $('#side').innerHTML = `<a class="brand" href="#"><i></i><i></i> <span>${agents ? 'AI Agents' : 'DSA Visualizer'}</span></a>
    ${trackTabs(agents ? 'agents' : 'coding')}
    <nav aria-label="Pages">${extra.map(([p, t]) => `<a href="#${p}"${cur(p)}>${t}</a>`).join('')}${groups.map(([title, list]) => `<h2>${title}</h2>${lessons(list)}`).join('')}</nav>
    <select aria-label="Go to page">${extra.map(([p, t]) => `<option value="${p}">${t}</option>`).join('')}${(agents ? AGENTS : ALGOS).map((a, i) => `<option value="${a.id}">${i + 1}. ${a.track ? '' : `${LESSONS[a.id].name}: `}${a.title}</option>`).join('')}</select>
    <button class="soundbtn" aria-pressed="${store.sound}">Sound: ${store.sound ? 'on' : 'off'}</button>`;
  wireSide(scrolled, page);
}
function wireSide(scrolled, page) {
  $('#side').scrollTop = scrolled;
  $('#side select').value = page;
  $('#side select').onchange = e => { location.hash = e.target.value; };
  $('.soundbtn').onclick = () => { store.sound = !store.sound; save(); drawSide(); goodSound(); $('.soundbtn').focus(); };
}

// ---------- home ----------
function homePage() {
  const due = ALGOS.filter(a => isDue(a.id)), next = ALGOS.find(a => nextStage(a.id));
  const stage = next && nextStage(next.id), finished = ALGOS.filter(a => !nextStage(a.id)).length;
  $('#main').innerHTML = `
    <p class="sidenote">🧭 This section is for <b>coding rounds</b>. You don't need it for the path. <a href="#">Go to your next step</a></p>
    <h1>Most interview questions are a few patterns in disguise</h1>
    <p class="lead">You don't need to memorise hundreds of answers. Learn the first ${CORE} patterns one at a time, in this order. Then add the other ${ALGOS.length - CORE}. Together they touch every topic in Blind 75 and NeetCode 150.</p>
    <div class="board" style="margin-top:22px">
      <div class="pathhead"><p>${finished} of ${ALGOS.length} patterns finished</p>
        ${next ? `<a class="key main" href="#${next.id}/${stage}">${finished || stage !== 'watch' ? 'Continue' : 'Start'} with ${LESSONS[next.id].name}</a>` : '<p>All done. Keep the reviews going.</p>'}</div>
      ${[[0, CORE, 'Start with these'], [CORE, ALGOS.length, 'Then add these']].map(([from, to, title]) => `<h2 class="pathtitle">${title}</h2><div class="path">${ALGOS.slice(from, to).map((a, i) => `<a class="tile ${a === next ? 'cur' : nextStage(a.id) ? '' : 'good'}" href="#${a.id}"><span>${from + i + 1}. ${LESSONS[a.id].name}<small>${a.title}</small></span>${pips(a.id)}</a>`).join('')}</div>`).join('')}
    </div>
    <div class="notes">
      ${due.length ? `<section class="wide2"><h2>🔁 Build these again today</h2><p>You built them a few days ago. Doing it again now is what makes it stick.</p><div class="opts">${due.map(a => `<a class="key" href="#${a.id}/build">${LESSONS[a.id].name}</a>`).join('')}</div></section>` : ''}
      <section><h2>🗺️ How to use this</h2>
        <ol class="steps">
          <li><strong>Watch.</strong> See the answer move, one line of code at a time.</li>
          <li><strong>Predict.</strong> Run it again, but say what happens next before it does.</li>
          <li><strong>Build.</strong> Put the code lines in order. No typing yet.</li>
          <li><strong>Solve.</strong> Write it from a blank page, with no AI. You can <a href="#code">write it here</a> and watch your own code run.</li>
        </ol>
        <p style="margin-top:12px">Do one pattern a day. Build it again two days later, and once more a week after that. This page reminds you. In between, use <a href="#patterns">Name the pattern</a> for five minutes.</p><p style="margin-top:12px">After a lesson, open the <a href="#list">Question list</a> and do the easy and medium questions on that topic. Leave the hard ones for last.</p></section>
      <section><h2>🎤 When you see a question in an interview</h2>
        <ol class="steps">
          <li>Say the question back in your own words.</li>
          <li>Ask what could be odd: an empty list? repeats? negative numbers? how big?</li>
          <li>Do one tiny example by hand, out loud.</li>
          <li>Name the pattern, and say which words gave it away.</li>
          <li>Say the slow way first and what it costs. Then the better way.</li>
          <li>Write it, walk through your example, and state the cost.</li>
        </ol></section>
      <section class="wide2"><h2>⏱️ What O(n) means</h2>
        <p style="max-width:66ch">It answers one question: if the list gets bigger, how much more work is it? <strong>n</strong> is the size of the list. Pick a size and see how many steps each kind takes.</p>
        <div class="sizes" role="group" aria-label="List size">${[10, 1000, 1000000].map(n => `<button class="key" data-n="${n}">${n.toLocaleString('en')} items</button>`).join('')}</div>
        <div style="overflow-x:auto"><table><thead><tr><th>Name</th><th>Steps</th><th>What it looks like in code</th></tr></thead><tbody id="bigo"></tbody></table></div></section>
    </div>`;
  const rows = [
    ['O(1)', () => 1, 'Looking up a key in a dict'],
    ['O(log n)', n => Math.log2(n), 'Halving the list each time, like binary search'],
    ['O(n)', n => n, 'One loop over the list'],
    ['O(n log n)', n => n * Math.log2(n), 'Sorting'],
    ['O(n²)', n => n * n, 'A loop inside a loop. Usually the slow answer they want you to improve'],
  ];
  const fill = n => {
    $('#bigo').innerHTML = rows.map(([name, f, what]) => `<tr><td class="n">${name}</td><td class="n">${Math.round(f(n)).toLocaleString('en')}</td><td>${what}</td></tr>`).join('');
    $$('.sizes button').forEach(b => { const on = +b.dataset.n === n; b.classList.toggle('main', on); b.setAttribute('aria-pressed', on); });
  };
  $$('.sizes button').forEach(b => { b.onclick = () => fill(+b.dataset.n); });
  fill(1000);
  if (!calm.matches) $$('.path a').forEach((e, i) => e.animate([{ offset: 0, opacity: 0, transform: 'translateY(-22px)' }], { duration: 380, delay: i * 32, fill: 'backwards', easing: 'cubic-bezier(.3,1.4,.6,1)' }));
}

// ---------- lesson page ----------
let stopPlayer = () => {};
function lessonPage(a, stage) {
  const L = LESSONS[a.id], [num, slug] = a.lc;
  $('#main').innerHTML = `
    <div class="titleline"><h1>${a.title}</h1><span>${L.name} · ${a.level} · LeetCode ${num}</span></div>
    ${learnFirst(a)}
    <div class="intro">
      <div><h2>❓ The question</h2><p>${md(L.ask)}</p><p class="ex">${esc(L.ex[0])} <span>gives</span> <b>${esc(L.ex[1])}</b> <span>(${esc(L.ex[2])})</span></p></div>
      <div><h2>🧒 The idea in plain words</h2><p>${md(a.plain)}</p></div>
    </div>
    <nav class="tabs" aria-label="Steps of this lesson">${STAGES.map(([s, name], i) => `<a href="#${a.id}/${s}" data-s="${s}" class="${isDone(a.id, s) ? 'done' : ''}"${s === stage ? ' aria-current="page"' : ''}><b>${i + 1}</b>${name}</a>`).join('')}</nav>
    <div id="stage"></div>
    <div class="notes">
      <section><h2>🔎 How to recognise it</h2><p>Think of this pattern when you see:</p><ul>${a.spot.map(s => `<li>${md(s)}</li>`).join('')}</ul></section>
      <section><h2>⚖️ Why this way and not another?</h2><dl>${a.why.map(([k, v]) => `<dt>${md(k)}</dt><dd>${md(v)}</dd>`).join('')}</dl></section>
      <section><h2>⏱️ What it costs</h2><div class="costs"><div><span>Time</span><strong>${esc(a.cost[0])}</strong><span>${esc(a.cost[1])}</span></div><div><span>Memory</span><strong>${esc(a.cost[2])}</strong><span>${esc(a.cost[3])}</span></div></div></section>
      <section><h2>🔥 Common mistakes</h2><ul>${a.burns.map(s => `<li>${md(s)}</li>`).join('')}</ul></section>
      <section><h2>💼 In normal programming</h2><p>${md(L.real)}</p></section>
    </div>`;
  if (stage === 'build') return buildStage(a);
  if (stage === 'solve') return solveStage(a, slug);
  player(a, stage === 'predict');
}

// ---------- Watch and Predict ----------
function player(a, predict) {
  let steps = [], at = 0, timer = null, playing = false, asking = false, answers = {}, ctx = { rows: {} };
  const stage = $('#stage');
  stage.innerHTML = `<div class="work">
    <div><div class="board"><div class="views"></div>
      <div class="legend">${Object.entries(a.legend).map(([k, v]) => `<span><i class="${k}"></i>${esc(v)}</span>`).join('')}</div>
      <div class="say" aria-live="polite"></div>
      <div class="controls"><button class="key" data-a="back">Back</button><button class="key main" data-a="next">Next</button><button class="key" data-a="play">Play</button>
        <input type="range" min="0" value="0" aria-label="Step"><span class="count"></span><button class="plainbtn" data-a="speed"></button></div></div>
      <form class="inputs"${a.fields.length ? '' : ' hidden'}>${a.fields.map(f => `<label class="${['int', 'select'].includes(f.kind) ? '' : 'wide'}">${esc(f.label)}${f.kind === 'select' ? `<select name="${f.id}">${f.options.map(o => `<option>${o}</option>`).join('')}</select>` : `<input name="${f.id}" autocomplete="off" spellcheck="false"${f.kind === 'int' ? ' inputmode="numeric"' : ''}>`}</label>`).join('')}
        ${a.track ? '' : '<button class="key">Run</button><button class="key" type="button" data-a="random">Random</button>'}<p class="err" role="alert"></p></form></div>
    <div class="code${a.track ? ' long' : ''}"><div class="codescroll"${a.track ? ' tabindex="0" aria-label="The code"' : ''}><div class="lines"></div></div><div class="vars" aria-label="${a.track ? 'The state' : 'Variables'}"></div></div></div>`;
  const views = $('.views', stage), say = $('.say', stage), slider = $('input[type=range]', stage), form = $('form', stage), lines = $('.lines', stage), btn = n => $(`[data-a=${n}]`, stage);
  let marks = {};

  const question = i => `<p>🤔 ${md(steps[i].ask.q)}</p><div class="opts">${steps[i].ask.o.map((o, j) => `<button class="key" data-o="${j}">${md(o)}</button>`).join('')}</div>`;
  const outro = () => {
    if (a.mine) return '';
    if (!predict) return ` <a href="#${a.id}/predict">Next: predict the moves yourself</a>`;
    const all = Object.values(answers), right = all.filter(Boolean).length;
    return ` You got <b>${right} of ${all.length}</b>. ${right === all.length ? `<a href="#${a.id}/build">Next: build the code</a>` : `${a.track ? 'Watch it once more' : 'Try another with Random'}, or <a href="#${a.id}/build">go on to Build</a>.`}`;
  };
  const caption = i => {
    const ok = answers[i];
    return `<p>${ok === undefined ? '' : `<span class="verdict ${ok ? 'right' : 'wrong'}">${ok ? 'Right.' : 'Not this time.'}</span>`}${steps[i].error ? `<span class="verdict wrong">${esc(steps[i].error)}.</span>` : ''}${md(steps[i].say)}${i === steps.length - 1 ? outro() : ''}</p>`;
  };
  const blocked = i => predict && steps[i].ask && !(i in answers);
  const reach = () => { const i = steps.findIndex((_, j) => blocked(j)); return i < 0 ? steps.length - 1 : i - 1; };

  function show(i) {
    const prev = steps[at], s = steps[i];
    at = i;
    asking = false;
    paint(views, viewHtml(s, ctx));
    const wide = $('.flowbox', views), now = wide && $('.cur, .bad', wide);   // on a phone the picture is wider than the screen: follow the action
    if (now) wide.scrollLeft += now.getBoundingClientRect().left + now.offsetWidth / 2 - wide.getBoundingClientRect().left - wide.clientWidth / 2;
    say.innerHTML = caption(i);
    slider.value = i;
    $('.count', stage).textContent = `${i + 1} / ${steps.length}`;
    btn('back').disabled = i === 0;
    btn('next').disabled = i === steps.length - 1;
    const on = [...new Set(s.line.flatMap(m => marks[m]))].sort((x, y) => x - y), runs = [];
    on.forEach(n => (runs.at(-1)?.[1] === n - 1 ? (runs.at(-1)[1] = n) : runs.push([n, n])));
    $$('.bar', lines).forEach((b, j) => { const r = runs[j]; b.style.opacity = r ? 1 : 0; if (r) { b.style.top = `${r[0] * 23}px`; b.style.height = `${(r[1] - r[0] + 1) * 23}px`; } });
    if (a.track && on.length) {                      // long file: keep the marked lines in view, without moving the page
      const box = $('.codescroll', stage), top = on[0] * 23 + 16, end = (on.at(-1) + 1) * 23 + 16;
      if (top < box.scrollTop + 23 || end > box.scrollTop + box.clientHeight - 23) box.scrollTo({ top: Math.max(0, top - box.clientHeight / 3), behavior: calm.matches ? 'auto' : 'smooth' });
    }
    const text = v => (v && v.raw !== undefined ? v.raw : py(v));
    $('.vars', stage).innerHTML = Object.entries(s.vars).map(([k, v]) => `<span class="${prev && prev !== s && (!(k in prev.vars) || text(prev.vars[k]) !== text(v)) ? 'changed' : ''}"><b>${esc(k)}</b> ${esc(text(v))}</span>`).join('');
    if (i === steps.length - 1) finish();
  }
  function finish() {
    pause();
    if (steps.length > 1 && !a.mine) markDone(a.id, predict ? 'predict' : 'watch');
    if (steps.at(-1).error) return badSound();
    goodSound();
    if (!calm.matches) $$('.tile.good', views).slice(0, 24).forEach((e, i) => e.animate([{ transform: 'none' }, { transform: 'translateY(-15px)' }, { transform: 'none' }], { duration: 420, delay: 380 + i * 65, easing: 'ease-in-out' }));
    if (predict && Object.values(answers).length && Object.values(answers).every(Boolean)) confetti(views);
  }
  function next() {
    if (asking || at >= steps.length - 1) return;
    if (blocked(at + 1)) {
      asking = true;
      clearTimeout(timer);
      say.innerHTML = question(at + 1);
      btn('next').disabled = true;
      $$('[data-o]', say).forEach(b => { b.onclick = () => answer(+b.dataset.o); });
      return;
    }
    show(at + 1);
    tone(note(Math.floor((at / steps.length) * 10)));
    if (playing) tick();
  }
  function answer(j) {
    const i = at + 1, a1 = steps[i].ask.a, ok = j === a1, buttons = $$('[data-o]', say);
    if (!buttons.length || buttons[0].disabled) return;
    buttons.forEach((b, x) => { b.disabled = true; if (x === a1) b.classList.add('is-right'); else if (x === j) b.classList.add('is-wrong'); });
    ok ? goodSound() : (badSound(), shake(buttons[j]));
    timer = setTimeout(() => {
      answers[i] = ok;
      show(i);
      if (i < steps.length - 1) btn('next').focus({ preventScroll: true });
      if (playing) tick();
    }, ok ? 420 : 1000);
  }
  // leave longer sentences on screen for longer
  const tick = () => { clearTimeout(timer); timer = setTimeout(next, (900 + steps[at].say.length * 26) / store.speed); };
  const play = () => { if (at >= steps.length - 1) { answers = {}; show(0); } playing = true; btn('play').textContent = 'Pause'; tick(); };
  const pause = () => { playing = false; clearTimeout(timer); btn('play').textContent = 'Play'; };
  const back = () => { pause(); if (asking) show(at); else if (at > 0) show(at - 1); };

  /** Reserve space for the tallest step, so the buttons never jump around. */
  function reserve() {
    if (!stage.isConnected || !steps.length) return;
    const tallest = (el, htmls) => {
      const box = el.cloneNode(false);
      box.removeAttribute('aria-live');
      box.style.cssText = `position:absolute;visibility:hidden;width:${el.getBoundingClientRect().width}px;min-height:0`;
      el.parentNode.append(box);
      box.style.display = 'block';
      box.style.padding = 0;                         // draw every step at once, so the browser measures only one time
      box.innerHTML = htmls.map(h => `<div class="${el.className}" style="min-height:0">${h}</div>`).join('');
      el.style.minHeight = `${Math.max(...[...box.children].map(c => c.getBoundingClientRect().height))}px`;
      box.remove();
    };
    tallest(views, steps.map(s => viewHtml(s, ctx)));
    tallest(say, steps.flatMap((s, i) => (predict && s.ask ? [caption(i), question(i)] : [caption(i)])));
  }
  function load(values) {
    Object.entries(values).forEach(([k, v]) => { form.elements[k].value = v; });
    $('.err', form).textContent = '';
    let input;
    try { input = parseInput(a, values); } catch (e) { $('.err', form).textContent = e.message; return; }
    pause();
    const code = splitCode(codeOf(a, input));
    marks = a.mine || a.track ? Object.fromEntries(code.lines.map((_, i) => [i + 1, [i]])) : code.marks;
    lines.innerHTML = '<div class="bar"></div>'.repeat(3) + code.lines.map((l, i) => `<div class="ln" data-n="${i + 1}">${color(l)}</div>`).join('');
    steps = a.run(input).steps;
    answers = {};
    ctx = { rows: {} };
    steps.forEach(s => s.view.forEach(v => {
      if (v.t !== 'array') return;
      const used = Object.values(v.ptr), most = Math.max(0, ...used.map(p => used.filter(q => q === p).length));
      ctx.rows[v.id] = Math.max(ctx.rows[v.id] || 0, most);
    }));
    slider.max = steps.length - 1;
    at = 0;
    views.innerHTML = '';
    show(0);
    reserve();
  }

  const actions = {
    back, next: () => { const was = playing; if (was) pause(); next(); },
    play: () => (playing ? pause() : play()),
    speed: () => { store.speed = { 1: 2, 2: 0.5, 0.5: 1 }[store.speed] || 1; save(); label(); },
    random: () => load(a.rand()),
  };
  const label = () => { btn('speed').textContent = `${store.speed}×`; btn('speed').setAttribute('aria-label', `Speed ${store.speed} times. Change speed`); btn('speed').title = 'Playback speed'; };
  label();
  stage.onclick = e => actions[e.target.closest('[data-a]')?.dataset.a]?.();
  slider.oninput = () => { pause(); const i = Math.min(+slider.value, reach()); show(i); };
  if (a.track) form.onchange = () => form.requestSubmit();
  form.onsubmit = e => { e.preventDefault(); load(Object.fromEntries(new FormData(form))); };
  document.onkeydown = e => {
    if (e.target.closest('input, select, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowRight') actions.next();
    else if (e.key === 'ArrowLeft') back();
    else if (e.key === ' ' && !e.target.closest('button, a')) actions.play();
    else if (asking && /^[1-4]$/.test(e.key)) $$('[data-o]', say)[e.key - 1]?.click();
    else return;
    e.preventDefault();
  };
  let resizing;
  window.onresize = () => { clearTimeout(resizing); resizing = setTimeout(reserve, 150); };
  document.fonts?.ready.then(reserve);
  stopPlayer = () => { clearTimeout(timer); clearTimeout(resizing); document.onkeydown = window.onresize = null; };
  load(Object.fromEntries(a.fields.map(f => [f.id, f.val])));
}

// ---------- Build: put the lines in order ----------
/** Turn code into pieces: a condition spread over several lines stays together as one piece. */
function piecesOf(a) {
  const input = parseInput(a, Object.fromEntries(a.fields.map(f => [f.id, f.val])));
  const out = [];
  let open = 0;
  for (const l of splitCode(codeOf(a, input)).lines) {
    if (open > 0 && !a.split) out.at(-1).text += `\n${l}`; else out.push({ text: l });
    const bare = l.replace(/"[^"]*"/g, '');
    open += (bare.match(/[([{]/g) || []).length - (bare.match(/[)\]}]/g) || []).length;
  }
  // the player starts with imports, blank lines, comments and the first line already in place
  let started = false, demo = false;
  return out.map(p => {
    const t = p.text.trim(), first = !started && /^(def|class) /.test(t);
    if (a.track) return { text: p.text, key: t, given: (demo ||= t.startsWith('if __name__')) || AGENT_GIVEN.test(t) };
    if (first) started = true;
    return { text: p.text, key: t, given: !t || /^(#|from |import )/.test(t) || first };
  });
}
function buildStage(a) {
  const pieces = piecesOf(a), groups = a.track ? agentGroups(a, pieces) : LESSONS[a.id].anyOrder || [], CHUNK = 6;
  let slips = 0, missed = 0, shown = 0;
  $('#stage').innerHTML = `<div class="work">
    <div class="board"><div class="say"></div><div class="pool"></div><div class="controls"><button class="plainbtn" data-b="hint">Place the next line for me</button><button class="plainbtn" data-b="again">Start over</button></div></div>
    <div class="code"><div class="codescroll"><div class="lines slots"></div></div></div></div>`;
  const pool = $('.pool'), slots = $('.slots'), say = $('.say');
  const pending = () => pieces.findIndex(p => !p.given && !p.placed);
  const tell = html => { say.innerHTML = `<p>${html}</p>`; };
  const drawSlots = fresh => {
    const next = pending();
    let n = 0;
    slots.innerHTML = pieces.map((p, i) => p.text.split('\n').map(l => `<div class="ln ${p.given || p.placed ? '' : `todo${i === next ? ' next' : ''}`}" data-n="${++n}" data-i="${i}">${p.given || p.placed ? color(l) : '&nbsp;'}</div>`).join('')).join('');
    if (fresh !== undefined && !calm.matches) $$(`[data-i="${fresh}"]`, slots).forEach(e => e.animate([{ transform: 'translateX(-34px)', backgroundColor: 'var(--done)' }, { transform: 'none', backgroundColor: 'transparent' }], { duration: 480, easing: 'cubic-bezier(.3,1.4,.6,1)' }));
  };
  function deal() {
    const waiting = pieces.filter(p => !p.given && !p.placed), take = waiting.length <= CHUNK + 2 ? waiting : waiting.slice(0, CHUNK);
    pool.innerHTML = '';
    shown = take.length;
    for (const p of shuffled(take)) {
      const b = document.createElement('button');
      b.className = 'key';
      b.textContent = p.key.replace(/\n\s+/g, '\n  ');
      b.onclick = () => tap(b, p.key);
      pool.append(b);
    }
    if (!calm.matches) $$('.key', pool).forEach((e, i) => e.animate([{ offset: 0, opacity: 0, transform: 'translateY(-16px)' }], { duration: 300, delay: i * 45, fill: 'backwards', easing: 'cubic-bezier(.3,1.4,.6,1)' }));
  }
  function tap(b, key) {
    const i = pending(), want = pieces[i].key;
    if (key !== want) {
      // some neighbouring lines are fine in either order: move the chosen one up
      const group = groups.find(g => g.includes(want) && g.includes(key)), j = pieces.findIndex((p, x) => x > i && p.key === key);
      if (group && j > 0 && pieces.slice(i, j + 1).every(p => group.includes(p.key))) pieces.splice(i, 0, pieces.splice(j, 1)[0]);
      else {
        slips++;
        missed++;
        badSound();
        shake(b);
        tell(missed > 1 ? `Still not that one. This line is indented by <b>${pieces[i].text.search(/\S/)} spaces</b> and starts with <b>${esc(want.split(/[\s(.[=]/)[0])}</b>.` : 'Not yet. What has to be true or exist <b>before</b> that line can run?');
        return;
      }
    }
    place(b, i);
  }
  function place(b, i) {
    pieces[i].placed = true;
    missed = 0;
    b.remove();
    shown--;
    drawSlots(i);
    tone(note(pieces.filter(p => p.placed).length % 12), 0.16);
    if (pending() < 0) return finish();
    if (!shown) deal();
    tell(pick(['Good. What comes next?', 'Yes. And then?', 'That fits. Next line?', 'Right. Keep going.']));
    $('.key', pool)?.focus({ preventScroll: true });
  }
  function finish() {
    const b = store.builds[a.id] ||= { n: 0, last: 0 };
    if (!b.n || isDue(a.id)) { b.n++; b.last = Date.now(); }
    markDone(a.id, 'build');
    goodSound();
    confetti($('.board'));
    pool.innerHTML = `<a class="key main" style="font-family:inherit" href="#${a.id}/solve">${a.track ? 'Next: run it for real' : 'Next: write it yourself'}</a>`;
    $('[data-b=hint]').hidden = true;
    tell(`<b>Built.</b> ${slips ? `${plural(slips, 'slip')} on the way. Start over and see if you can do it with fewer.` : 'Not a single slip.'}`);
  }
  $('[data-b=hint]').onclick = () => { const i = pending(); if (i < 0) return; slips++; place($$('.key', pool).find(b => b.textContent === pieces[i].key.replace(/\n\s+/g, '\n  ')), i); };
  $('[data-b=again]').onclick = () => buildStage(a);
  tell('Tap the lines in the order they belong. Start with the <b>first line after the ones already in place</b>.');
  drawSlots();
  deal();
}

// ---------- Solve ----------
function solveStage(a, slug) {
  const L = LESSONS[a.id], lc = s => `https://leetcode.com/problems/${s}/`;
  const item = ([num, s, title, level]) => `<label class="check"><input type="checkbox" value="${s}" ${store.solved[s] ? 'checked' : ''}><a href="${lc(s)}" target="_blank" rel="noopener">${esc(title)}</a><span>${level} · ${num}</span></label>`;
  $('#stage').innerHTML = `<div class="work"><div class="panel"><h2>Now write it from a blank page</h2>
      <ol class="steps"><li>Set a timer for 25 minutes. No AI. Write it here, where you can watch your code run, or on LeetCode.</li><li>Talk out loud while you write, as if someone is listening.</li><li>Stuck for 5 minutes? Come back to Watch, look at <strong>one</strong> step, and close it again.</li><li>Finished or out of time? Then watch the video.</li></ol>
      ${L.tip ? `<p style="margin-top:14px">${md(L.tip)}</p>` : ''}
      ${a.drill ? `<p style="margin-top:14px">Your own drill <code>drills/${a.drill}</code> uses this same idea.</p>` : ''}
      <div class="opts"><a class="key main" href="#code/${a.id}">Write it here</a><a class="key" href="${lc(slug)}" target="_blank" rel="noopener">Open on LeetCode</a><a class="key" href="https://www.youtube.com/watch?v=${L.video}" target="_blank" rel="noopener">NeetCode video</a></div></div>
    <div class="panel"><h2>Tick them off</h2><div>${item([a.lc[0], slug, L.lcTitle || a.title, a.level])}${L.practice.map(item).join('')}</div>
      <p style="margin-top:12px;color:var(--muted)">The first one finishes this lesson. The rest are the same pattern in new clothes.</p></div></div>`;
  $$('#stage input').forEach(box => {
    box.onchange = () => {
      tick(box.value, box.checked);
      if (box.checked) { goodSound(); confetti(box); }
    };
  });
}

// ---------- Question list ----------
function listPage() {
  const S = store.list, lc = s => `https://leetcode.com/problems/${s}/`, topics = [...new Set(PROBLEMS.map(p => p[4]))], lessonOf = Object.fromEntries(ALGOS.map(a => [a.lc[1], a.id]));
  $('#main').innerHTML = `<h1>Question list</h1>
    <p class="lead">Every question in the two famous lists. Do <strong>Blind 75</strong> first: it is the shorter list, and all 75 are also part of NeetCode 150.</p>
    <div class="listbar"><div class="opts" style="margin:0" role="group" aria-label="Which list"><button class="key" data-all="">Blind 75</button><button class="key" data-all="1">NeetCode 150</button></div>
      <label><input type="checkbox" data-f="noHard"> Hide the hard ones</label><label><input type="checkbox" data-f="noDone"> Hide what I finished</label></div>
    <div class="meter"><div><i></i></div><p></p></div><div id="topics"></div>`;
  const draw = () => {
    const inList = PROBLEMS.filter(p => S.all || p[5]), done = inList.filter(p => store.solved[p[1]]).length;
    $$('[data-all]').forEach(b => { const on = !!b.dataset.all === S.all; b.classList.toggle('main', on); b.setAttribute('aria-pressed', on); });
    $$('[data-f]').forEach(b => { b.checked = S[b.dataset.f]; });
    $('.meter i').style.width = `${(done / inList.length) * 100}%`;
    $('.meter p').textContent = `${done} of ${inList.length} solved`;
    $('#topics').innerHTML = topics.map(t => {
      const mine = inList.filter(p => p[4] === t), show = mine.filter(p => !(S.noHard && p[3] === 'Hard') && !(S.noDone && store.solved[p[1]]));
      if (!show.length) return '';
      return `<section class="topic"><div class="topichead"><h2>${esc(t)}</h2><span>${mine.filter(p => store.solved[p[1]]).length} of ${mine.length}</span><p>Learn it first: ${TOPIC_LESSONS[t].map(id => `<a href="#${id}">${LESSONS[id].name}</a>`).join(', ')}</p></div>
        <div class="panel">${show.map(([num, slug, title, level, , , video, paid, free]) => `<div class="check"><input type="checkbox" id="q-${slug}" value="${slug}" aria-label="${esc(title)} solved"${store.solved[slug] ? ' checked' : ''}>
          <div><a href="${lc(slug)}" target="_blank" rel="noopener">${esc(title)}</a>${lessonOf[slug] ? ` <a class="tag" href="#${lessonOf[slug]}">See it move</a>` : ''}${paid ? `<small>Needs a paid LeetCode account. <a href="${free}" target="_blank" rel="noopener">Free copy on LintCode</a></small>` : ''}</div>
          <span><b class="lv-${level}">${level}</b> · ${num} · <a href="https://www.youtube.com/watch?v=${video}" target="_blank" rel="noopener">Video</a></span></div>`).join('')}</div></section>`;
    }).join('') || '<p class="lead">Nothing left to show with these filters. 🎉</p>';
    $$('#topics input').forEach(box => { box.onchange = () => { tick(box.value, box.checked); if (box.checked) { goodSound(); confetti(box); } draw(); $(`#q-${box.value}`)?.focus({ preventScroll: true }); }; });
  };
  $$('[data-all]').forEach(b => { b.onclick = () => { S.all = !!b.dataset.all; save(); draw(); }; });
  $$('[data-f]').forEach(b => { b.onchange = () => { S[b.dataset.f] = b.checked; save(); draw(); }; });
  draw();
}

// ---------- Name the pattern ----------
const PATTERN_DECK = () => ({
  title: 'Name the pattern', lead: 'Spotting the pattern is half the interview. Read the question, look for the giveaway words, and pick. You don\'t have to solve it.',
  questions: QUESTIONS, items: ALGOS, name: id => LESSONS[id].name, score: 'You named', head: ['If the question says…', 'Think of'],
});
function trainerPage({ title, lead, questions, items, name, score: scored, head }) {
  const ROUND = 8;
  let deck, at, marks, missed;
  $('#main').innerHTML = `<h1>${title}</h1>
    <p class="lead">${lead}</p>
    <div class="board trainer"></div>
    <div class="notes"><section class="wide2"><h2>🔎 Cheat sheet: words that give it away</h2><div style="overflow-x:auto"><table><thead><tr><th>${head[0]}</th><th>${head[1]}</th></tr></thead><tbody>
      ${items.map(a => `<tr><td>${a.spot.slice(0, 2).map(md).join('<br>')}</td><td><a href="#${a.id}">${name(a.id)}</a></td></tr>`).join('')}</tbody></table></div></section></div>`;
  const box = $('.trainer');
  const start = () => { deck = shuffled(questions).slice(0, ROUND); at = 0; marks = []; missed = new Set(); draw(); };
  const dots = () => `<div class="dots" aria-label="Question ${Math.min(at + 1, ROUND)} of ${ROUND}">${deck.map((_, i) => `<i class="${marks[i] === undefined ? (i === at ? 'c' : '') : marks[i] ? 'r' : 'w'}"></i>`).join('')}</div>`;
  function draw() {
    const [q, right, wrong, why] = deck[at], opts = shuffled([right, ...wrong]);
    box.innerHTML = `${dots()}<p class="q">${esc(q).replace(/==(.+?)==/g, (_, t) => `<mark>${md(t)}</mark>`)}</p><div class="say foot" aria-live="polite"><div class="opts" style="margin-top:0">${opts.map(o => `<button class="key" data-o="${o}">${name(o)}</button>`).join('')}</div><div class="why"></div></div>`;
    const buttons = $$('[data-o]', box);
    buttons.forEach(b => {
      b.onclick = () => {
        const ok = b.dataset.o === right;
        marks[at] = ok;
        if (!ok) missed.add(right);
        buttons.forEach(x => { x.disabled = true; if (x.dataset.o === right) x.classList.add('is-right'); });
        if (ok) goodSound(); else { b.classList.add('is-wrong'); badSound(); shake(b); }
        $('.q', box).classList.add('shown');
        $('.dots', box).outerHTML = dots();
        $('.why', box).innerHTML = `<p style="margin-top:14px"><span class="verdict ${ok ? 'right' : 'wrong'}">${ok ? 'Yes.' : `It's ${name(right)}.`}</span>${md(why)} <a href="#${right}">See it move</a></p><div class="opts"><button class="key main">${at === ROUND - 1 ? 'See my score' : 'Next question'}</button></div>`;
        const go = $('.why .key', box);
        go.onclick = () => { at++; at < ROUND ? draw() : score(); };
        go.focus({ preventScroll: true });
      };
    });
  }
  function score() {
    const n = marks.filter(Boolean).length;
    box.innerHTML = `${dots()}<p class="q">${scored} <strong>${n} of ${ROUND}</strong>.${missed.size ? ' Take another look at the ones you missed:' : ' Every single one. Try the next set.'}</p>
      <div class="say foot"><div class="opts" style="margin-top:0">${[...missed].map(id => `<a class="key" href="#${id}">${name(id)}</a>`).join('')}<button class="key main">Play again</button></div></div>`;
    $('button', box).onclick = start;
    if (n === ROUND) confetti(box);
  }
  document.onkeydown = e => { if (/^[1-4]$/.test(e.key) && !e.target.closest('input, select')) $$('[data-o]', box)[e.key - 1]?.click(); };
  stopPlayer = () => { document.onkeydown = null; };
  start();
}

// ---------- routing ----------
function route() {
  const hash = location.hash.slice(1), [page, stage, part] = hash.split('/');
  if (page === 'learn') { const s = stepByKey(stage); return s ? [page, stage, part ? Math.min(Math.max(1, parseInt(part, 10) || 1), s.parts.length) - 1 : placeIn(s)] : ['', '']; }
  if (page === 'favorites') {     // one favorite, or the list when that part isn't a favorite
    const s = stepByKey(stage), i = parseInt(part, 10) - 1;
    return s?.parts[i] && isFav(s, i) ? [page, stage, i] : [page, ''];
  }
  if (page === 'code') return ['code', byId(stage) ? stage : ''];
  if (page === 'coding') return [page, ''];
  return ['patterns', 'list', 'agents', 'pick'].includes(page) || byId(page) ? [page, STAGES.some(s => s[0] === stage) ? stage : 'watch'] : ['', ''];
}
function go() {
  stopPlayer();
  stopPlayer = () => {};
  const old = OLD[location.hash.slice(1)];
  if (old) return location.replace(`#learn/${old}/1`);
  const [page, stage, part] = route();
  document.body.classList.toggle('reading', page === 'learn' || (page === 'favorites' && !!stage));
  drawSide();
  if (stage) $('#side nav a[aria-current]')?.scrollIntoView({ block: 'nearest' });
  if (page === 'patterns') trainerPage(PATTERN_DECK()); else if (page === 'pick') trainerPage(AGENT_DECK()); else if (page === 'agents') agentsHome(); else if (page === 'learn') readPage(stepByKey(stage), part); else if (page === 'favorites') { if (stage) readPage(stepByKey(stage), part, true); else favoritesPage(); } else if (page === 'coding') homePage(); else if (byId(page)?.track) agentPage(byId(page), stage); else if (page === 'list') listPage(); else if (page === 'code') codePage(byId(stage)); else if (page) lessonPage(byId(page), stage); else pathPage();
  document.title = { patterns: 'Name the pattern', list: 'Question list', code: 'Write your own code', agents: 'AI Agents', pick: 'What does it need?', coding: 'DSA Visualizer', favorites: 'Favorites', learn: stepByKey(stage)?.title }[page] || (page ? `${byId(page).title} | ${byId(page).track ? 'AI Agents' : 'DSA Visualizer'}` : 'Interview path');
}
let lastPage;
const pageKey = () => { const [p, s, i] = route(); return p === 'learn' || p === 'favorites' ? `${p}/${s}/${i}` : p; };   // every part of a lesson is a page of its own
window.onhashchange = () => { go(); const p = pageKey(); if (p !== lastPage) scrollTo(0, 0); lastPage = p; };
lastPage = pageKey();
go();
