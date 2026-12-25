/* "Write your own": an editor, a Python runner, and a translator from "what the variables hold" to tiles on the board. */

const STEP_LIMIT = 1200;
let pythonReady;
/** Load the in-page Python the first time it is needed (about 6 MB, from the vendor folder). */
function loadPython() {
  const add = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(Error(`Could not load ${src}`)); document.head.append(s); });
  return pythonReady ||= add('vendor/brython.min.js').then(() => add('vendor/brython_stdlib.js')).catch(e => { pythonReady = null; throw e; });
}
let jobs = 0;
async function runPython(job) {
  await loadPython();
  window.PY_JOB = JSON.stringify(job);
  window.PY_ANSWER = '';
  __BRYTHON__.runPythonSource(HARNESS, `harness${++jobs}`);
  if (!window.PY_ANSWER) throw Error('Python did not answer. Reload the page and try again.');
  return JSON.parse(window.PY_ANSWER);
}

// ---------- errors in plain words ----------
const NEEDS_IMPORT = { deque: 'from collections import deque', Counter: 'from collections import Counter', defaultdict: 'from collections import defaultdict', OrderedDict: 'from collections import OrderedDict', heapq: 'import heapq', math: 'import math', bisect: 'import bisect', cache: 'from functools import cache', lru_cache: 'from functools import lru_cache', List: 'from typing import List', Optional: 'from typing import Optional' };
function plainError(e) {
  const missing = e.type === 'NameError' && (e.text.match(/'(\w+)'/) || [])[1];
  if (missing && NEEDS_IMPORT[missing]) return `\`${missing}\` has to be imported. Put \`${NEEDS_IMPORT[missing]}\` at the top.`;
  const hint = {
    IndexError: 'You asked for a position that isn\'t there. Check the first and last index.',
    KeyError: 'That key isn\'t in the dict. Check with `in` first, or use `.get()`.',
    NameError: 'Python doesn\'t know that name. Is it spelled right, and set before this line?',
    TypeError: 'Two things don\'t fit together, like adding a number to text, or using None as a list.',
    AttributeError: 'That object doesn\'t have this. If it says NoneType, the variable is None here.',
    ZeroDivisionError: 'You divided by zero.',
    RecursionError: 'The function keeps calling itself. Check the case where it should stop.',
    UnboundLocalError: 'This variable is used before it gets a value. Inside a nested function you may need `nonlocal`.',
    IndentationError: 'The spaces at the start of a line don\'t line up.',
    SyntaxError: 'Python can\'t read this line. Look for a missing colon, bracket or quote, here or one line above.',
  }[e.type] || '';
  return `${e.text ? `${e.text[0].toUpperCase()}${e.text.slice(1)}. ` : ''}${hint}`;
}

// ---------- from recorded events to steps ----------
/** Shorten a value for a sentence. The invisible joiner stops `**` in code from turning into bold text. */
const cut = (s, n = 46) => (s.length > n ? `${s.slice(0, n - 1)}…` : s).replace(/\*\*/g, '*\u2060*');
const isSmall = x => ['num', 'str'].includes(x.t);
const faceOf = x => (x.t === 'str' ? x.v || '""' : x.r === 'inf' ? '∞' : x.r);

/** Read the source once, to learn which variables are used as indexes into which lists. */
function studySource(code) {
  const lists = new Map();
  const note = (list, name) => { if (!lists.has(list)) lists.set(list, new Set()); if (name) lists.get(list).add(name); };
  for (const m of code.matchAll(/([A-Za-z_][\w.]*)\[([^[\]]*)\]/g)) { note(m[1]); if (!m[2].includes(':')) for (const v of m[2].matchAll(/[A-Za-z_]\w*/g)) note(m[1], v[0]); }
  for (const m of code.matchAll(/for\s+(\w+)\s*,\s*\w+\s+in\s+enumerate\(\s*([\w.]+)/g)) note(m[2], m[1]);
  for (const m of code.matchAll(/\bin\s+([A-Za-z_][\w.]*)\s*:/g)) note(m[1]);
  const heaps = new Set([...code.matchAll(/heap(?:push|pop|ify|replace|pushpop)\(\s*([\w.]+)/g)].map(m => m[1]));
  const cells = new Map([...code.matchAll(/([A-Za-z_][\w.]*)\[(\w+)\]\[(\w+)\]/g)].map(m => [m[1], [m[2], m[3]]]));
  // function name -> its argument names, without type hints and defaults
  const args = new Map([...code.matchAll(/def\s+(\w+)\s*\(([^)]*)\)/g)].map(m => [m[1], m[2].split(',').map(x => x.split(/[:=]/)[0].replace(/\*/g, '').trim()).filter(x => x && x !== 'self')]));
  return { lists, heaps, cells, args };
}
const POINTER_NAMES = new Set(['left', 'right', 'mid', 'lo', 'hi', 'low', 'high', 'l', 'r', 'slow', 'fast', 'i', 'j']);

function drawState(snap, before, study) {
  const view = [], chips = {}, frames = snap.frames.filter(f => f.name !== '<module>'), top = snap.frames[0];
  const old = before?.frames.find(f => f.name === top.name)?.vars || {};
  const vars = Object.entries(top.vars).map(([name, x]) => [name, x, old[name]]);
  // a nested function also uses the variables of the function around it
  for (const f of snap.frames.slice(1)) {
    if (f.name === '<module>' || f.name === top.name) continue;
    const was = before?.frames.find(g => g.name === f.name)?.vars || {};
    for (const [name, x] of Object.entries(f.vars)) if (!isSmall(x) && !vars.some(v => v[0] === name)) vars.push([name, x, was[name]]);
  }
  const ints = Object.fromEntries(vars.filter(([, x]) => x.v !== undefined && x.t === 'num').map(([n, x]) => [n, x.v]));
  const drawNodes = new Map();                       // node id -> names of the variables that point at it
  let firstList = true;
  const row2 = (name, x, was, items, extra) => view.push({ ...row(name, items.map((v, i) => ({ v: cut(v, 22), k: `${name}-${extra?.keys ? extra.keys[i] : i}`, st: was && !(was.items || []).some(o => JSON.stringify(o) === JSON.stringify(x.items[i])) ? 'cur' : '' }))), ends: extra?.ends });

  for (const [name, x, was] of vars) {
    if (x.t === 'node') { drawNodes.set(x.id, [...(drawNodes.get(x.id) || []), name]); continue; }
    const letters = x.t === 'str' && study.lists.has(name) && x.v.length > 0 && x.v.length <= 14;
    if (isSmall(x) && !letters) { chips[name] = raw(cut(x.r)); continue; }
    if (x.t === 'obj' || (x.n ?? 0) > 24) { chips[name] = raw(cut(x.r, 70)); continue; }
    if (x.t === 'dict') { row2(name, x, was, x.items.map(([k, v]) => `${faceOf(k)} → ${v.t === 'str' ? v.v : v.r}`), { keys: x.items.map(([k]) => k.r) }); continue; }
    if (x.t === 'set') { row2(name, x, was, x.items.map(faceOf), { keys: x.items.map(v => v.r) }); continue; }
    const items = letters ? [...x.v].map(c => ({ t: 'str', v: c, r: c })) : x.items;
    if (x.k === 'deque') { row2(name, x, was, items.map(faceOf), { ends: ['front', 'back'] }); continue; }
    const wide = items.length && items.every(v => v.t === 'list' && v.items.length && v.items.length === items[0].items.length && v.items.every(isSmall));
    if (wide && (items.length > 1 || study.cells.has(name)) && items.length <= 8 && items[0].items.length <= 8) {
      const st = {}, at = study.cells.get(name);
      if (at && ints[at[0]] !== undefined && ints[at[1]] !== undefined) st[`${ints[at[0]]},${ints[at[1]]}`] = 'win';
      if (was?.t === 'list') items.forEach((r, y) => r.items.forEach((c, z) => { const o = was.items[y]?.items?.[z]; if (o && o.r !== c.r) st[`${y},${z}`] = 'cur'; }));
      view.push({ t: 'grid', label: name, plain: true, name, cells: items.map(r => r.items.map(faceOf)), st });
      continue;
    }
    if (study.heaps.has(name) && items.length <= 15 && items.every(v => v.t === 'num')) {
      view.push({ t: 'tree', label: `${name} (a heap)`, small: true, cap: 1, nodes: items.map((v, i) => ({ i, v: faceOf(v), k: `${name}-${i}`, st: was && was.items?.[i]?.r !== v.r ? 'cur' : '' })) });
      continue;
    }
    if (items.length && items.length <= 14 && items.every(v => isSmall(v) && faceOf(v).length <= 5)) {
      const names = Object.keys(ints).filter(v => study.lists.get(name)?.has(v) || (firstList && POINTER_NAMES.has(v))), ptr = {}, st = {};
      names.forEach(v => { if (ints[v] >= 0 && ints[v] < items.length) { ptr[v] = ints[v]; st[ints[v]] = 'win'; } });
      const prev = was?.t === 'str' ? [...was.v].map(c => ({ r: c })) : was?.items;
      items.forEach((v, i) => { if (prev && prev[i]?.r !== v.r) st[i] = 'cur'; });
      view.push(arr(name, name, items.map(faceOf), st, ptr));
      firstList = false;
      continue;
    }
    row2(name, x, was, items.map(faceOf));
  }

  if (frames.length > 1) {
    const calls = [...frames].reverse().map((f, i) => { const a = (study.args.get(f.name) || []).map(n => f.vars[n]?.r).filter(Boolean).join(', '); return { v: `${f.name}(${a.length > 16 ? '…' : a})`, k: `call-${i}`, st: i === frames.length - 1 ? 'cur' : 'win' }; });
    view.unshift(row('call stack', calls, { ends: ['first call', 'running now'] }));
  }
  const nodes = Object.entries(snap.nodes || {});
  if (nodes.length) view.push(...drawObjects(nodes, drawNodes, before?.nodes || {}));
  if (!view.length) view.push(row('variables', Object.entries(chips).map(([k, v]) => ({ v: cut(`${k} = ${v.raw}`, 34), k: `chip-${k}`, st: old[k]?.r !== top.vars[k]?.r ? 'cur' : '' }))));
  return { view, chips };
}

/** Linked lists become a row with arrows; trees become a tree. */
function drawObjects(nodes, names, was) {
  const label = id => (names.get(+id) || []).join(', '), state = (id, n) => (was[id] && JSON.stringify(was[id].links) !== JSON.stringify(n.links) ? 'cur' : names.has(+id) ? 'win' : '');
  if (!nodes[0][1].tree) {
    const ids = nodes.map(([id]) => +id).sort((a, b) => a - b).slice(0, 8), place = new Map(ids.map((id, i) => [id, [((i + 0.5) / ids.length) * 100, 42]]));
    const byNumber = Object.fromEntries(nodes);
    return [{ t: 'graph', label: 'linked list', line: true, spots: ids.map(id => place.get(id)), nodes: ids.map(id => ({ id, v: byNumber[id].val, k: `node-${id}`, st: state(id, byNumber[id]), sub: label(id) })),
      edges: ids.filter(id => place.has(byNumber[id].links.next)).map(id => ({ from: id, to: byNumber[id].links.next })) }];
  }
  const all = Object.fromEntries(nodes), children = new Set(nodes.flatMap(([, n]) => Object.values(n.links))), out = [];
  const root = nodes.map(([id]) => +id).find(id => !children.has(id));
  const walk = (id, i) => {
    if (id === undefined || !all[id] || i > 30) return;
    out.push({ i, v: all[id].val, k: `node-${id}`, st: state(id, all[id]) });
    walk(all[id].links.left, 2 * i + 1);
    walk(all[id].links.right, 2 * i + 2);
  };
  walk(root, 0);
  return out.length ? [{ t: 'tree', label: 'tree', nodes: out }] : [];
}

function changesBetween(a, b, nodesA, nodesB) {
  const out = [], show = x => cut(x.t === 'node' ? x.r : x.r);
  for (const [name, x] of Object.entries(b)) {
    const o = a[name];
    if (!o) out.push(x.t === 'node' ? `\`${name}\` points at **${show(x)}**` : `\`${name}\` starts as **${show(x)}**`);
    else if (x.t === 'node' ? o.id !== x.id : o.r !== x.r) out.push(x.t === 'node' ? `\`${name}\` now points at **${show(x)}**` : isSmall(x) && isSmall(o) ? `\`${name}\` goes from ${show(o)} to **${show(x)}**` : `\`${name}\` is now **${show(x)}**`);
  }
  for (const [id, n] of Object.entries(nodesB || {})) {
    const o = nodesA?.[id];
    if (!o) continue;
    for (const side of ['next', 'left', 'right']) if (o.links[side] !== n.links[side]) out.push(`the ${side} of node ${n.val} is now **${n.links[side] === undefined ? 'None' : `node ${nodesB[n.links[side]]?.val ?? '?'}`}**`);
  }
  if (!out.length) return '';
  const text = out.slice(0, 3).join(', and ');
  return `${text[0] === '`' ? text : text[0].toUpperCase() + text.slice(1)}.`;
}

function toSteps(answer, lines) {
  const ev = answer.events, steps = [], study = studySource(lines.join('\n'));
  let shown = null;
  const push = (line, say, snap, extra) => {
    const { view, chips } = drawState(snap, shown, study);
    if (answer.out && snap.out) view.push(row('printed', answer.out.slice(0, snap.out).trimEnd().split('\n').slice(-3).map((t, i) => ({ v: cut(t, 50) || ' ', k: `print-${i}-${t}` }))));
    steps.push({ line: [line], say, vars: chips, view, ...extra });
    shown = snap;
  };
  /** The first line inside an if, for or while, to see whether the program went in. */
  const bodyOf = n => {
    let i = n - 1;
    while (i < lines.length && !/:\s*(#.*)?$/.test(lines[i])) { if (i > n + 5) return null; i++; }
    if (i >= lines.length) return null;
    for (i++; i < lines.length; i++) if (lines[i].trim() && !lines[i].trim().startsWith('#')) return i + 1;
    return null;
  };
  ev.forEach((e, k) => {
    const next = ev[k + 1], me = e.frames[0], text = (lines[e.line - 1] || '').trim(), word = (text.match(/^\w+/) || [''])[0], where = me.name;
    if (e.e === 'call') return;
    if (e.e === 'return') {
      if (where !== '<module>' && word === 'return') push(e.line, `\`${where}\` returns **${cut(e.ret.r)}**.`, e);
      const back = e.frames[1];
      if (back && next && next.frames[0].name === back.name) {
        const news = changesBetween(back.vars, next.frames[0].vars, e.nodes, next.nodes);
        if (news) push(back.line, `Back on line ${back.line}. ${news}`, next);
      }
      return;
    }
    if (where === '<module>' && /^(def|class|import|from|@|"""|''')/.test(text)) return;
    if (!next) { if (!answer.error) push(e.line, 'This line was about to run.', e); return; }
    if (next.e === 'call') {
      const f = next.frames[0], args = (study.args.get(f.name) || []).filter(n => f.vars[n]).map(n => `${n} = ${cut(f.vars[n].r, 30)}`).join(', ');
      push(e.line, `Call **${f.name}**${args ? ` with ${args}` : ''}.`, next);
      return;
    }
    if (word === 'return' && next.e === 'return') return;
    const news = changesBetween(me.vars, next.frames[0].vars, e.nodes, next.nodes), body = ['if', 'elif', 'while', 'for'].includes(word) ? bodyOf(e.line) : null;
    const went = body && next.e === 'line' && next.line === body, cond = text.replace(/^(if|elif|while)\s+/, '').replace(/:\s*(#.*)?$/, '');
    let say = news;
    if (body && word === 'for') say = went ? `Next round. ${news}` : 'Nothing left to go through. **The loop is finished.**';
    else if (body) say = `\`${cut(cond, 60)}\` is **${went ? 'true' : 'false'}**${went ? ', so go inside.' : word === 'while' ? ', so the loop is finished.' : ', so skip it.'}`;
    else if (!say && next.out > e.out) say = `Prints **${cut(answer.out.slice(e.out, next.out).trim())}**.`;
    else if (!say) say = { break: 'Leave the loop now.', continue: 'Skip to the next round.', pass: 'Do nothing.' }[word] || 'This line runs, and no variable changes.';
    push(e.line, say, next);
  });
  const last = ev.at(-1);
  if (answer.error && last) push(answer.error.line || last.line, plainError(answer.error), { ...last, frames: last.frames }, { error: answer.error.type });
  else if (answer.stopped && last) push(last.line, last.frames.length > 12 ? `\`${last.frames[0].name}\` keeps calling itself and never stops. **When should it stop?** Check that case first, before it calls itself again.` : `I stopped after ${STEP_LIMIT} steps. If you didn't expect that, look for a **loop that never ends**: does something change every round?`, last, { error: 'Stopped' });
  else if (steps.length) {
    const r = last.frames[0].vars.result;
    if (r) steps.at(-1).say = `Back on line ${last.line}. ${r.t === 'node' && !last.nodes[r.id].tree ? `The answer is **${chainText(r.id, last.nodes)}**.` : `The answer is **${cut(r.r, 70)}**.`}`;
  }
  return steps;
}
const chainText = (id, nodes) => { const out = []; for (; id !== undefined && nodes[id] && out.length < 12; id = nodes[id].links.next) out.push(nodes[id].val); return out.join(' → '); };

// ---------- lesson problems: starter code, example calls, answer checking ----------
const fnName = a => codeOf(a, { order: 'inorder' }).match(/^(?:def|class) (\w+)/m)[1];
function starterFor(a) {
  const out = [];
  for (const l of splitCode(codeOf(a, { order: 'inorder' })).lines) {
    if (/^class /.test(l)) out.push(l);
    else if (/^def /.test(l) || (out[0]?.startsWith('class') && /^ {4}def /.test(l) && !/def walk/.test(l))) out.push(l, `${l.match(/^ */)[0]}    pass`, '');
  }
  return `${out.join('\n').trimEnd()}\n`;
}
function callFor(a, values) {
  const input = parseInput(a, values), name = fnName(a), tree = () => `make_tree([${values.root.split(/[\s,]+/).filter(Boolean).map(v => (/^\d|^-/.test(v) ? v : 'None')).join(', ')}])`;
  const lit = v => (typeof v === 'string' ? JSON.stringify(v) : Array.isArray(v) ? `[${v.map(lit).join(', ')}]` : py(v));
  switch (a.id) {
    case 'linked-list': return `${name}(make_list(${py(input.nodes)}))`;
    case 'tree-dfs': case 'tree-bfs': return `${name}(${tree()})`;
    case 'lru-cache': return `run_ops(${name}(${input.capacity}), ${JSON.stringify(values.ops)})`;
    case 'trie': return `run_ops(${name}(), ${JSON.stringify(values.ops)})`;
    case 'matrix': return `changed(${name}, ${lit(input.grid)})`;
    default: return `${name}(${a.fields.map(f => lit(input[f.id])).join(', ')})`;
  }
}
const defaultsOf = a => Object.fromEntries(a.fields.map(f => [f.id, f.val]));
function sameAnswer(a, input, got, want) {
  if (JSON.stringify(got) === JSON.stringify(want)) return true;
  if (['two-sum', 'two-pointers'].includes(a.id) && want && Array.isArray(got) && got.length === 2) {
    const off = a.id === 'two-pointers' ? 1 : 0, [i, j] = got.map(x => x - off);
    return i !== j && input.nums[i] + input.nums[j] === input.target;      // any correct pair counts
  }
  if (a.id === 'backtracking' && Array.isArray(got) && got.every(Array.isArray)) {
    const tidy = xs => JSON.stringify(xs.map(x => [...x].sort((p, q) => p - q).join(',')).sort());
    return tidy(got) === tidy(want);
  }
  return false;
}

// ---------- the page ----------
const EXAMPLE = {
  code: `def second_biggest(nums):
    best = nums[0]
    second = None
    for n in nums[1:]:
        if n > best:
            second = best
            best = n
        elif second is None or n > second:
            second = n
    return second
`,
  call: 'second_biggest([4, 9, 2, 12, 7])',
};
function codePage(a) {
  const id = a ? a.id : 'free', first = a ? { code: starterFor(a), call: callFor(a, defaultsOf(a)) } : EXAMPLE;
  const draft = { ...first, ...store.drafts[id] }, L = a && LESSONS[a.id];
  $('#main').innerHTML = `<h1>Write your own code</h1>
    <p class="lead">Type Python, press Run, and watch your own variables move. Real errors, real loops, nothing to install.</p>
    <div id="edit"><div class="work" style="margin-top:20px">
      <div class="code editor"><div class="ed"><div class="gutter" aria-hidden="true"></div><textarea spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off" aria-label="Your Python code"></textarea></div>
        <label class="callrow"><span>Try it with</span><input spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="The call to run"></label></div>
      <div class="panel"><label class="pickrow">Problem <select>${`<option value="">My own code</option>${ALGOS.map(x => `<option value="${x.id}"${x === a ? ' selected' : ''}>${LESSONS[x.id].name}: ${x.title}</option>`).join('')}`}</select></label>
        ${a ? `<p>${md(L.ask)}</p><p class="ex">${esc(L.ex[0])} <span>gives</span> <b>${esc(L.ex[1])}</b> <span>(${esc(L.ex[2])})</span></p><p style="margin-top:12px"><a href="#${a.id}/watch">Forgot how it works? Watch it again</a></p>`
      : `<p>Paste any LeetCode answer too, even with <code>class Solution</code>. Put a call in the box under the code, like <code>Solution().twoSum([2, 7], 9)</code>.</p>`}
        <ul class="tips"><li>Lists, strings, dicts, sets, queues, heaps, grids, linked lists and trees are drawn as tiles.</li><li>Index variables such as <code>i</code>, <code>left</code> and <code>mid</code> point at their tile.</li>${a && !['linked-list', 'tree-dfs', 'tree-bfs'].includes(a.id) ? '' : '<li><code>make_list([1, 2, 3])</code> and <code>make_tree([4, 2, 6])</code> build test data for you.</li>'}</ul>
        <div class="opts"><button class="key main" data-c="run">Run and watch</button>${a ? '<button class="key" data-c="check">Check my answer</button>' : ''}<button class="key" data-c="reset">Start over</button></div>
        <div class="result" role="status"></div></div>
    </div></div>
    <div id="show" hidden><p class="showbar"><button class="key" data-c="edit">Edit the code</button><span></span></p><div id="stage"></div></div>`;
  const text = $('.ed textarea'), call = $('.callrow input'), gutter = $('.gutter'), result = $('.result'), say = html => { result.innerHTML = html; };
  text.value = draft.code;
  call.value = draft.call;
  const lineUp = () => { const n = text.value.split('\n').length; gutter.textContent = range(n).map(i => i + 1).join('\n'); text.rows = Math.max(14, n + 1); };
  const keep = () => { store.drafts[id] = { code: text.value, call: call.value }; save(); lineUp(); };
  text.oninput = call.oninput = keep;
  lineUp();
  $('.pickrow select').onchange = e => { location.hash = e.target.value ? `code/${e.target.value}` : 'code'; };
  // Tab indents, Enter keeps the indent. Escape lets Tab leave the box, for keyboard users.
  let tabLeaves = false;
  text.onkeydown = e => {
    const put = s => { e.preventDefault(); document.execCommand('insertText', false, s); };
    const before = text.value.slice(text.value.lastIndexOf('\n', text.selectionStart - 1) + 1, text.selectionStart);
    if (e.key === 'Escape') { tabLeaves = true; return; }
    if (e.key === 'Tab' && !tabLeaves && !e.shiftKey) put('    ');
    else if (e.key === 'Tab' && !tabLeaves) { e.preventDefault(); const at = text.selectionStart, from = at - before.length, strip = (text.value.slice(from).match(/^ {1,4}/) || [''])[0].length; text.setSelectionRange(from, from + strip); if (strip) document.execCommand('delete'); text.setSelectionRange(at - strip, at - strip); }
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); run(); }
    else if (e.key === 'Enter') put(`\n${before.match(/^ */)[0]}${/:\s*$/.test(before) ? '    ' : ''}`);
    tabLeaves = false;
  };
  const showError = e => say(`<p><span class="badword">${esc(e.type)}${e.line ? ` on line ${e.line}` : ''}</span> ${md(plainError(e))}</p>`);
  const busy = async fn => {
    const buttons = $$('[data-c]', $('#edit'));
    buttons.forEach(b => { b.disabled = true; });
    if (!pythonReady) say('<p>Starting Python. The first time takes a few seconds.</p>');
    await new Promise(r => setTimeout(r, 30));       // let the message appear before the page gets busy
    try { await fn(); } catch (e) { say(`<p>${esc(e.message || e.args?.[0] || 'Something went wrong.')}</p>`); }
    buttons.forEach(b => { b.disabled = false; });
  };
  const run = () => busy(async () => {
    keep();
    const code = text.value.replace(/\t/g, '    ').trimEnd(), lines = code.split('\n'), extra = call.value.trim();
    const answer = await runPython({ mode: 'watch', code, call: extra, callAt: lines.length + 1, name: a ? fnName(a) : '', limit: STEP_LIMIT });
    if (!text.isConnected) return;                   // the user moved to another page meanwhile
    const all = extra ? [...lines, '', `result = ${extra}`] : lines;
    if (answer.error && !answer.events.length) return showError(answer.error);
    const steps = toSteps(answer, all);
    if (!steps.length) return say('<p>Nothing ran. Put a call to your function in the box under the code.</p>');
    say('');
    $('#edit').hidden = true;
    $('#show').hidden = false;
    $('.showbar span').innerHTML = answer.error ? `<span class="badword">${esc(answer.error.type)} on line ${answer.error.line ?? '?'}.</span> Play it to see how it got there.` : answer.stopped ? '<span class="badword">It never finished.</span> Watch the first rounds to see why.' : `${plural(steps.length, 'step')}.`;
    player({ id, mine: true, fields: [], legend: { cur: 'just changed', win: 'a variable points here' }, code: all.join('\n'), run: () => ({ steps }) }, false);
    $('#show').scrollIntoView({ block: 'nearest' });
  });
  const check = () => busy(async () => {
    keep();
    const tricky = L.tests.map(t => Object.fromEntries(a.fields.map((f, i) => [f.id, t[i]])));
    const cases = [defaultsOf(a), ...tricky, ...range(20).map(() => a.rand())].map(v => (a.id === 'tree-dfs' ? { ...v, order: 'inorder' } : v)).map(v => { const input = parseInput(a, v); return { call: callFor(a, v), input, want: a.run(input).result }; });
    const { results } = await runPython({ mode: 'check', code: text.value.replace(/\t/g, '    '), calls: cases.map(c => c.call), name: fnName(a), limit: 60000 });
    if (!text.isConnected) return;
    const bad = results.findIndex((r, i) => r.error || r.stopped || !sameAnswer(a, cases[i].input, r.got, cases[i].want)), passed = results.filter((r, i) => !r.error && !r.stopped && sameAnswer(a, cases[i].input, r.got, cases[i].want)).length;
    if (bad < 0) {
      tick(a.lc[1], true);
      goodSound();
      confetti(result);
      say(`<p><span class="goodword">All ${cases.length} tests pass.</span> You wrote it yourself. This lesson's Solve step is ticked. Paste it into <a href="https://leetcode.com/problems/${a.lc[1]}/" target="_blank" rel="noopener">LeetCode</a> to try their harder tests.</p>`);
      return;
    }
    const r = results[bad], c = cases[bad];
    badSound();
    if (r.error && ['SyntaxError', 'IndentationError'].includes(r.error.type)) return showError(r.error);
    say(`<p><span class="badword">${passed} of ${cases.length} tests pass.</span> This one doesn't:</p><p class="ex">${esc(c.call)}</p><p>Expected <b>${esc(py(c.want))}</b>, but ${r.stopped ? 'it never finished' : r.error ? `it crashed with <b>${esc(r.error.type)}</b>${r.error.line ? ` on line ${r.error.line}` : ''}` : `yours gave <b>${esc(py(r.got))}</b>`}.</p><div class="opts"><button class="key main" data-c="watchbad">Watch this one</button></div>`);
    $('[data-c=watchbad]').onclick = () => { call.value = c.call; run(); };
  });
  $('[data-c=run]').onclick = run;
  if (a) $('[data-c=check]').onclick = check;
  $('[data-c=reset]').onclick = () => { text.value = first.code; call.value = first.call; keep(); say(''); text.focus(); };
  $('[data-c=edit]').onclick = () => { stopPlayer(); stopPlayer = () => {}; $('#show').hidden = true; $('#edit').hidden = false; lineUp(); text.focus({ preventScroll: true }); };
}
