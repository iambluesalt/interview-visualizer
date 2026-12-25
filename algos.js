/* The algorithms behind the DSA visualizer.
 *
 * Each entry has:
 *   code    Python shown on the page. "#@name" marks a line so a step can point at it (stripped before display).
 *   fields  the inputs you can edit; `rand` makes a random set of them.
 *   run     plays the algorithm and records one entry per step: {line, say, vars, view, ask}.
 *           `ask` is the quiz question shown BEFORE that step is revealed.
 *
 * check.py runs the Python shown here against the JavaScript below, so the two can't drift apart.
 */

// ---------- helpers ----------
const py = v => {
  if (v === null || v === undefined) return 'None';
  if (v === true) return 'True';
  if (v === false) return 'False';
  if (v === Infinity) return 'inf';
  if (Array.isArray(v)) return '[' + v.map(py).join(', ') + ']';
  if (typeof v === 'string') return `"${v}"`;
  return String(v);
};
const raw = s => ({ raw: s });                       // show text in the variables panel without quotes
const minus = (a, b) => `${a} - ${b < 0 ? `(${b})` : b}`;
const plus = (a, b) => `${a} + ${b < 0 ? `(${b})` : b}`;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const ri = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = xs => xs[ri(0, xs.length - 1)];
const range = n => Array.from({ length: n }, (_, i) => i);
const shuffled = xs => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = ri(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const uniqueInts = (n, lo, hi) => {
  const s = new Set();
  while (s.size < n) s.add(ri(lo, hi));
  return [...s];
};

function recorder() {
  const steps = [];
  const add = (line, say, vars, view, ask) => steps.push({ line: [].concat(line), say, vars, view, ask });
  return { steps, add };
}

// view builders: each returns a plain snapshot that index.html knows how to draw
const arr = (id, label, items, st = {}, ptr = {}, opt = {}) =>
  ({ t: 'array', id, label, items: [...items], st: { ...st }, ptr: { ...ptr }, ...opt });
const row = (label, items, opt = {}) => ({ t: 'row', label, items: items.map(x => ({ ...x })), ...opt });

// ---------- input parsing ----------
const parsers = {
  ints(text, f) {
    const parts = text.split(/[\s,]+/).filter(Boolean);
    const out = parts.map(p => {
      if (!/^-?\d+$/.test(p)) throw Error(`${f.label}: "${p}" is not a whole number.`);
      const n = Number(p);
      if (n < (f.lo ?? -99) || n > (f.hi ?? 999)) throw Error(`${f.label}: keep each number between ${f.lo ?? -99} and ${f.hi ?? 999}.`);
      return n;
    });
    if (out.length < (f.min ?? 1) || out.length > f.max) throw Error(`${f.label}: enter ${f.min ?? 1} to ${f.max} numbers.`);
    return f.sort ? out.sort((a, b) => a - b) : out;
  },
  int(text, f) {
    const lo = f.lo ?? -999, hi = f.hi ?? 1998;
    if (!/^-?\d+$/.test(text.trim())) throw Error(`${f.label}: enter a whole number.`);
    const n = Number(text);
    if (n < lo || n > hi) throw Error(`${f.label}: use a number from ${lo} to ${hi}.`);
    return n;
  },
  word(text, f) {
    const s = text.trim();
    if (!s.length || s.length > f.max) throw Error(`${f.label}: enter 1 to ${f.max} characters.`);
    return s;
  },
  brackets(text, f) {
    const s = text.replace(/\s/g, '');
    if (!s.length || s.length > f.max || /[^()[\]{}]/.test(s)) throw Error(`${f.label}: use 1 to ${f.max} of the characters ( ) [ ] { }.`);
    return s;
  },
  tree(text, f) {
    const vals = text.split(/[\s,]+/).filter(Boolean).map(p => {
      if (/^(null|none)$/i.test(p)) return null;
      if (!/^-?\d+$/.test(p) || Math.abs(Number(p)) > 999) throw Error(`${f.label}: use whole numbers up to 999, or null for a gap.`);
      return Number(p);
    });
    if (!vals.length || vals[0] === null) throw Error(`${f.label}: the first value is the root, so it can't be empty.`);
    // LeetCode order: each real node takes the next two values as its children
    const nodes = { 0: vals[0] }, queue = [0];
    let p = 1;
    while (queue.length && p < vals.length) {
      const i = queue.shift();
      for (const c of [2 * i + 1, 2 * i + 2]) {
        if (p >= vals.length) break;
        const v = vals[p++];
        if (v === null) continue;
        if (c > 14) throw Error(`${f.label}: keep the tree to 4 levels.`);
        nodes[c] = v;
        queue.push(c);
      }
    }
    if (p < vals.length) throw Error(`${f.label}: there are extra values with no parent to hang from.`);
    return nodes;                                    // position -> value; children of i sit at 2i+1 and 2i+2
  },
  grid(text, f) {
    const g = text.trim().split(/[\s,/]+/);
    if (g.some(r => /[^01]/.test(r) || r.length !== g[0].length)) throw Error(`${f.label}: use rows of 0 and 1 that are all the same length.`);
    if (!g[0].length || g.length > 6 || g[0].length > 7) throw Error(`${f.label}: use at most 6 rows and 7 columns.`);
    return g.map(r => [...r]);
  },
  ops(text, f) {
    const ops = text.split(',').map(s => s.trim()).filter(Boolean).map(s => {
      const m = s.match(/^(?:(get)\s+(\w{1,4})|(put)\s+(\w{1,4})\s+(\d{1,3}))$/i);
      if (!m) throw Error(`${f.label}: "${s}" should look like "put a 1" or "get a".`);
      return m[1] ? ['get', m[2]] : ['put', m[4], Number(m[5])];
    });
    if (!ops.length || ops.length > 10) throw Error(`${f.label}: enter 1 to 10 operations.`);
    return ops;
  },
  intervals(text, f) {
    const out = text.split(',').map(s => s.trim()).filter(Boolean).map(s => {
      const m = s.match(/^(\d{1,2})\s*-\s*(\d{1,2})$/);
      if (!m || +m[1] >= +m[2] || +m[2] > 24) throw Error(`${f.label}: "${s}" should look like 9-11, with the start before the end, up to 24.`);
      return [+m[1], +m[2]];
    });
    if (!out.length || out.length > 6) throw Error(`${f.label}: enter 1 to 6 meetings.`);
    return out;
  },
  edges(text, f) {
    const seen = new Set(), out = text.split(',').map(s => s.trim()).filter(Boolean).map(s => {
      const m = s.match(f.cost ? /^(\d)\s*>\s*(\d)\s*:\s*(\d{1,2})$/ : /^(\d)\s*>\s*(\d)$/);
      if (!m) throw Error(`${f.label}: "${s}" should look like ${f.cost ? '1>2:4' : '0>2'}.`);
      if (m[1] === m[2]) throw Error(`${f.label}: "${s}" points at itself.`);
      if (seen.has(m[1] + m[2])) throw Error(`${f.label}: ${m[1]}>${m[2]} is there twice.`);
      seen.add(m[1] + m[2]);
      return f.cost ? [+m[1], +m[2], +m[3]] : [+m[2], +m[1]];   // LeetCode's course pairs are [course, what it needs first]
    });
    if (out.length > 10) throw Error(`${f.label}: use at most 10 arrows.`);
    return out;
  },
  words(text, f) {
    const out = text.split(',').map(s => s.trim()).filter(Boolean).map(s => {
      const m = s.match(/^(add|find|starts)\s+([a-z]{1,4})$/i);
      if (!m) throw Error(`${f.label}: "${s}" should look like "add cat", "find ca" or "starts ca", with words of 1 to 4 letters.`);
      return [m[1].toLowerCase(), m[2].toLowerCase()];
    });
    if (!out.length || out.length > 8) throw Error(`${f.label}: enter 1 to 8 operations.`);
    return out;
  },
  square(text, f) {
    const n = parsers.int(text, f);
    return range(n).map(r => range(n).map(c => r * n + c + 1));
  },
  select: text => text,
};
function parseInput(algo, rawValues) {
  const input = Object.fromEntries(algo.fields.map(f => [f.id, parsers[f.kind](String(rawValues[f.id]), f)]));
  algo.check?.(input);
  return input;
}

const codeOf = (algo, input) => (typeof algo.code === 'function' ? algo.code(input) : algo.code).trim();
/** Split code into display lines plus a lookup of marker -> line numbers. */
function splitCode(text) {
  const marks = {};
  const lines = text.split('\n').map((l, i) => {
    const m = l.match(/\s*#@(\w+)\s*$/);
    if (!m) return l;
    (marks[m[1]] ||= []).push(i);
    return l.slice(0, m.index);
  });
  return { lines, marks };
}

// ---------- the algorithms, in study order ----------
const ALGOS = [
  {
    id: 'two-sum', group: 'Arrays & hashing', title: 'Two Sum', level: 'Easy', lc: [1, 'two-sum'],
    plain: 'Find two numbers that add up to the target. As you walk along, write down every number you pass. For each new number, check your notes for the partner it needs.',
    legend: { cur: 'looking at now', good: 'the answer' },
    fields: [
      { id: 'nums', label: 'Numbers', kind: 'ints', val: '8, 3, 11, 5, 6, 2', min: 2, max: 10 },
      { id: 'target', label: 'Target', kind: 'int', val: '9' },
    ],
    rand() {
      const nums = range(ri(5, 8)).map(() => ri(1, 20)), i = ri(0, nums.length - 2);
      return { nums: nums.join(', '), target: Math.random() < 0.85 ? nums[i] + nums[ri(i + 1, nums.length - 1)] : 99 };
    },
    code: `
def two_sum(nums, target):
    seen = {}                       #@init
    for i, n in enumerate(nums):
        need = target - n           #@need
        if need in seen:            #@found
            return [seen[need], i]  #@found
        seen[n] = i                 #@store
    return None                     #@none`,
    run({ nums, target }) {
      const { steps, add } = recorder(), seen = new Map();
      const view = (st, ptr, hi) => [
        arr('nums', 'nums', nums, st, ptr),
        row('seen (number → index)', [...seen].map(([k, v]) => ({ v: `${k} → ${v}`, k: `seen-${k}`, st: k === hi ? 'good' : '' }))),
      ];
      add('init', 'Start with an empty dict called `seen`. It will remember each number we pass and where it was.', { target }, view());
      for (let i = 0; i < nums.length; i++) {
        const n = nums[i], need = target - n;
        add('need', `Look at **${n}**. To reach ${target} it needs a partner of ${minus(target, n)} = **${need}**.`, { target, i, n, need }, view({ [i]: 'cur' }, { i }));
        const hit = seen.has(need);
        const ask = { q: `Is ${need} in \`seen\`?`, o: ['Yes: we have a pair', 'No: store this number and move on'], a: hit ? 0 : 1 };
        if (hit) {
          const j = seen.get(need);
          add('found', `**${need}** is in \`seen\`, at index ${j}. So \`nums[${j}] + nums[${i}]\` is ${target}. Return both indexes.`,
            { target, i, n, need, returns: [j, i] }, view({ [i]: 'good', [j]: 'good' }, { i }, need), ask);
          return { steps, result: [j, i] };
        }
        seen.set(n, i);
        add('store', `${need} is not in \`seen\`. Save **${n} → ${i}**, so a later number can find it.`, { target, i, n, need }, view({ [i]: 'cur' }, { i }), ask);
      }
      add('none', 'We reached the end and no pair adds up to the target.', { target, returns: null }, view());
      return { steps, result: null };
    },
    spot: ['"Find two things that match" and the list is **not sorted**', 'You keep asking "have I seen this before?"', 'A nested loop works but feels slow'],
    why: [
      ['Dict (this one)', 'One pass. Each "have I seen it?" check is O(1).'],
      ['Two nested loops', 'No extra memory, but O(n²). Mention it first, then improve it.'],
      ['Sort + two pointers', 'O(n log n), and sorting loses the original indexes you must return.'],
    ],
    cost: ['O(n)', 'one walk through the list', 'O(n)', 'the dict can hold every number'],
    burns: ['Storing the number **before** checking. With target 6, a single 3 would pair with itself.', 'Returning the values when the question asks for the indexes.'],
  },

  {
    id: 'two-pointers', group: 'Two pointers', title: 'Two Sum in a sorted list', level: 'Medium', lc: [167, 'two-sum-ii-input-array-is-sorted'],
    plain: 'The list is sorted, so put one finger on each end. If the sum is too small, move the left finger up to a bigger number. If it is too big, move the right finger down to a smaller one.',
    legend: { cur: 'the two we are adding', dim: 'ruled out', good: 'the answer' },
    fields: [
      { id: 'nums', label: 'Numbers (sorted for you)', kind: 'ints', val: '1, 3, 4, 6, 8, 11, 15', min: 2, max: 10, sort: true },
      { id: 'target', label: 'Target', kind: 'int', val: '14' },
    ],
    rand() {
      const nums = uniqueInts(ri(6, 9), 1, 30).sort((a, b) => a - b), i = ri(0, nums.length - 2);
      return { nums: nums.join(', '), target: Math.random() < 0.85 ? nums[i] + nums[ri(i + 1, nums.length - 1)] : 2 };
    },
    code: `
def two_sum_sorted(nums, target):
    left, right = 0, len(nums) - 1        #@init
    while left < right:
        total = nums[left] + nums[right]  #@sum
        if total == target:               #@found
            return [left + 1, right + 1]  #@found
        if total < target:                #@left
            left += 1                     #@left
        else:                             #@right
            right -= 1                    #@right
    return None                           #@none`,
    run({ nums, target }) {
      const { steps, add } = recorder();
      let left = 0, right = nums.length - 1;
      const view = (state = 'cur') => {
        const st = {};
        nums.forEach((_, i) => { if (i < left || i > right) st[i] = 'dim'; });
        if (left < right) st[left] = st[right] = state;
        return [arr('nums', 'nums (sorted)', nums, st, { left, right })];
      };
      add('init', 'Put `left` on the smallest number and `right` on the biggest.', { target, left, right }, view());
      while (left < right) {
        const total = nums[left] + nums[right], v = { target, left, right, total };
        add('sum', `Add the two ends: ${plus(nums[left], nums[right])} = **${total}**. The target is ${target}.`, v, view());
        const ask = {
          q: `The total is ${total} and the target is ${target}. What happens?`,
          o: ['Move left up', 'Move right down', 'Return the pair'], a: total === target ? 2 : total < target ? 0 : 1,
        };
        if (total === target) {
          const result = [left + 1, right + 1];
          add('found', 'The total matches the target. LeetCode counts positions from 1 in this problem, so add 1 to each.', { ...v, returns: result }, view('good'), ask);
          return { steps, result };
        }
        if (total < target) {
          left++;
          add('left', `${total} is too small. ${nums[left - 1]} already had the biggest partner available, so it can never work. Drop it and move \`left\` up.`, { target, left, right }, view(), ask);
        } else {
          right--;
          add('right', `${total} is too big. ${nums[right + 1]} already had the smallest partner available, so it can never work. Drop it and move \`right\` down.`, { target, left, right }, view(), ask);
        }
      }
      add('none', 'The pointers met, so every pair is ruled out.', { target, left, right, returns: null }, view());
      return { steps, result: null };
    },
    spot: ['The list is **sorted** and you need a pair', 'Palindromes, or comparing both ends of something', 'The question asks for O(1) extra memory'],
    why: [
      ['Two pointers (this one)', 'One pass and no extra memory. Works only because the list is sorted.'],
      ['Dict of seen numbers', 'Also O(n), but uses O(n) memory and ignores the sorted order you were given.'],
      ['Binary search per number', 'O(n log n). Correct, just slower.'],
    ],
    cost: ['O(n)', 'every step removes one number', 'O(1)', 'only two indexes'],
    burns: ['Using it on an unsorted list.', 'Writing `left <= right`, which pairs a number with itself.', "Not being able to say **why** it is safe to drop a number. That is the interviewer's favourite follow-up."],
  },

  {
    id: 'sliding-window', group: 'Sliding window', title: 'Longest substring without repeats', level: 'Medium', lc: [3, 'longest-substring-without-repeating-characters'],
    plain: 'Slide a window along the text. Let new letters in on the right. If a letter is already inside, let letters out on the left until the repeat is gone. Remember the widest the window ever got.',
    legend: { cur: 'letter coming in', win: 'inside the window', good: 'the longest run' },
    fields: [{ id: 's', label: 'Text', kind: 'word', val: 'abcabcbb', max: 12 }],
    rand: () => ({ s: range(ri(7, 10)).map(() => pick([...'abcde'])).join('') }),
    code: `
def longest_unique(s):
    window = set()                          #@init
    left = best = 0                         #@init
    for right, ch in enumerate(s):          #@next
        while ch in window:                 #@shrink
            window.remove(s[left])          #@shrink
            left += 1                       #@shrink
        window.add(ch)                      #@add
        best = max(best, right - left + 1)  #@add
    return best                             #@ret`,
    run({ s }) {
      const { steps, add } = recorder(), win = new Set();
      let left = 0, best = 0, bestAt = 0;
      const view = (right, coming) => {
        const st = {};
        for (let i = left; i < left + win.size; i++) st[i] = 'win';
        if (coming) st[right] = 'cur';
        return [arr('s', 's', [...s], st, right === undefined ? {} : { left, right }),
          row('window (a set)', [...win].map(c => ({ v: c, k: `w-${c}`, st: 'win' })))];
      };
      add('init', 'The window starts empty.', { left, best }, view());
      for (let right = 0; right < s.length; right++) {
        const ch = s[right];
        add('next', `The next letter is **${ch}**.`, { left, right, ch, best }, view(right, true));
        const ask = () => ({ q: `Is "${ch}" already in the window?`, o: ['Yes: drop a letter from the left', 'No: let it in'], a: win.has(ch) ? 0 : 1 });
        while (win.has(ch)) {
          const a = ask(), out = s[left];
          win.delete(out);
          left++;
          add('shrink', `**${ch}** is already inside, so drop **${out}** from the left. ${out === ch ? 'That was the repeat, so the window is clean again.' : 'The repeat is still inside, so keep going.'}`,
            { left, right, ch, best }, view(right, true), a);
        }
        const a = ask(), size = right - left + 1, better = size > best;
        win.add(ch);
        if (better) { best = size; bestAt = left; }
        add('add', `Let **${ch}** in. The window is ${plural(size, 'letter')} wide. ${better ? `That's a **new best**.` : `The best is still ${best}.`}`, { left, right, ch, best }, view(right), a);
      }
      const st = {};
      for (let i = bestAt; i < bestAt + best; i++) st[i] = 'good';
      add('ret', `Done. The longest run without a repeat is "${s.slice(bestAt, bestAt + best)}", so the answer is **${best}**.`, { returns: best }, [arr('s', 's', [...s], st)]);
      return { steps, result: best };
    },
    spot: ['"Longest / shortest **substring** or **subarray** that…"', 'The items must be next to each other', 'Adding or removing one item is cheap to check'],
    why: [
      ['Sliding window (this one)', 'Each letter enters once and leaves once, so it stays O(n) even with a loop inside a loop.'],
      ['Check every substring', 'O(n²) substrings, and checking each one costs more. Good to name as the starting point.'],
      ['Dict of last positions', 'Lets `left` jump instead of stepping. Same O(n), but easier to get wrong.'],
    ],
    cost: ['O(n)', 'each letter goes in once and out once', 'O(k)', 'k = number of different letters'],
    burns: ['Using `if` instead of `while` to shrink. One removal is often not enough.', 'Forgetting the `+ 1` in `right - left + 1`.', 'Calling it O(n²) because of the nested loop.'],
  },

  {
    id: 'stack', group: 'Stack', title: 'Valid parentheses', level: 'Easy', lc: [20, 'valid-parentheses'],
    plain: 'Think of a pile of plates. Every opening bracket goes on top of the pile. Every closing bracket must match the plate on top, and takes it away. At the end the pile must be empty.',
    legend: { cur: 'reading now', dim: 'already read', good: 'matched', bad: 'no match' },
    fields: [{ id: 's', label: 'Brackets', kind: 'brackets', val: '{[()]}()', max: 12 }],
    rand() {
      let s = '';
      const open = [];
      while (s.length < 8) {
        if (open.length && (Math.random() < 0.5 || open.length >= 8 - s.length)) s += open.pop();
        else { const [a, b] = pick(['()', '[]', '{}']); s += a; open.push(b); }
      }
      if (Math.random() < 0.4) { const i = ri(1, 7); s = s.slice(0, i) + pick([...')]}(']) + s.slice(i + 1); }
      return { s };
    },
    code: `
def is_valid(s):
    pairs = {")": "(", "]": "[", "}": "{"}      #@init
    stack = []                                  #@init
    for ch in s:
        if ch not in pairs:                     #@push
            stack.append(ch)                    #@push
        elif stack and stack[-1] == pairs[ch]:  #@pop
            stack.pop()                         #@pop
        else:                                   #@bad
            return False                        #@bad
    return not stack                            #@ret`,
    run({ s }) {
      const { steps, add } = recorder(), stack = [], pairs = { ')': '(', ']': '[', '}': '{' };
      const view = (i, state, topState) => {
        const st = {};
        range(i).forEach(j => { st[j] = 'dim'; });
        if (i < s.length) st[i] = state;
        return [arr('s', 's', [...s], st, i < s.length ? { ch: i } : {}),
          row('stack', stack.map((x, j) => ({ v: x.c, k: `st-${x.i}`, st: j === stack.length - 1 ? topState || '' : '' })), { ends: ['bottom', 'top'] })];
      };
      add('init', 'Start with an empty stack. `pairs` tells us which opener each closer needs.', { stack: [] }, view(0, ''));
      for (let i = 0; i < s.length; i++) {
        const ch = s[i], top = stack.at(-1)?.c ?? null, opener = !(ch in pairs), match = !opener && top === pairs[ch];
        const ask = { q: `The next character is \`${ch}\` and the top of the stack is ${top ? `\`${top}\`` : 'empty'}. What happens?`, o: ['Push it', 'Pop the match', 'Return False'], a: opener ? 0 : match ? 1 : 2 };
        const now = () => ({ ch, stack: stack.map(x => x.c) });
        if (opener) {
          stack.push({ c: ch, i });
          add('push', `**${ch}** opens something. Put it on top of the stack until its partner arrives.`, now(), view(i, 'cur', 'cur'), ask);
        } else if (match) {
          stack.pop();
          add('pop', `**${ch}** closes, and the top of the stack was **${top}**. They match, so take it off.`, now(), view(i, 'good'), ask);
        } else {
          add('bad', top ? `**${ch}** needs **${pairs[ch]}** on top, but the top is **${top}**. Not valid.` : `**${ch}** closes something, but the stack is empty. Nothing was opened, so it's not valid.`,
            { ...now(), returns: false }, view(i, 'bad', 'bad'), ask);
          return { steps, result: false };
        }
      }
      const ok = !stack.length;
      add('ret', ok ? 'The stack is empty, so every bracket found its partner. **Valid.**' : `We ran out of characters but ${plural(stack.length, 'bracket')} never closed. **Not valid.**`,
        { stack: stack.map(x => x.c), returns: ok }, view(s.length, '', ok ? '' : 'bad'),
        { q: 'No characters are left. What does `not stack` give?', o: ['True: everything closed', 'False: something is still open'], a: ok ? 0 : 1 });
      return { steps, result: ok };
    },
    spot: ['Matching or nested things: brackets, HTML tags, folders', '"The **most recent** one matters first"', 'Undo, or "next greater element"'],
    why: [
      ['Stack (this one)', 'The last bracket opened must be the first one closed. That is exactly what a stack does.'],
      ['Counting openers and closers', 'Fails on `([)]`: the counts match but the order is wrong.'],
      ['Removing `()` again and again', 'Works, but O(n²).'],
    ],
    cost: ['O(n)', 'one push or pop per character', 'O(n)', 'all openers in the worst case'],
    burns: ['Reading `stack[-1]` when the stack is empty: IndexError.', 'Returning `True` at the end instead of `not stack`. Try the input `((`.'],
  },

  {
    id: 'binary-search', group: 'Binary search', title: 'Binary search', level: 'Easy', lc: [704, 'binary-search'],
    plain: 'Like finding a word in a dictionary: open it in the middle, see if you went too far, and throw away the half that can\'t contain it. Repeat with what is left.',
    legend: { cur: 'the middle', win: 'still possible', dim: 'thrown away', good: 'found' },
    fields: [
      { id: 'nums', label: 'Numbers (sorted for you)', kind: 'ints', val: '2, 5, 8, 12, 16, 23, 38, 56, 72, 91', max: 12, sort: true },
      { id: 'target', label: 'Target', kind: 'int', val: '23' },
    ],
    rand() {
      const nums = uniqueInts(ri(9, 12), 1, 99).sort((a, b) => a - b);
      return { nums: nums.join(', '), target: Math.random() < 0.7 ? pick(nums) : ri(1, 99) };
    },
    code: `
def binary_search(nums, target):
    left, right = 0, len(nums) - 1  #@init
    while left <= right:
        mid = (left + right) // 2   #@mid
        if nums[mid] == target:     #@found
            return mid              #@found
        if nums[mid] < target:      #@right
            left = mid + 1          #@right
        else:                       #@left
            right = mid - 1         #@left
    return -1                       #@none`,
    run({ nums, target }) {
      const { steps, add } = recorder();
      let left = 0, right = nums.length - 1;
      const view = (mid, state = 'cur') => {
        const st = {};
        nums.forEach((_, i) => { st[i] = i < left || i > right ? 'dim' : 'win'; });
        const ptr = { left, right };
        if (mid !== undefined) { st[mid] = state; ptr.mid = mid; }
        return [arr('nums', 'nums (sorted)', nums, st, ptr)];
      };
      add('init', `The target **${target}** could be anywhere, so the search area is the whole list.`, { target, left, right }, view());
      while (left <= right) {
        const mid = (left + right) >> 1, n = nums[mid];
        add('mid', `Look in the middle: index (${left} + ${right}) // 2 = ${mid}, which holds **${n}**.`, { target, left, right, mid }, view(mid));
        const ask = { q: `The middle is ${n} and the target is ${target}. What now?`, o: ['Keep the left half', 'Keep the right half', 'Return mid'], a: n === target ? 2 : n < target ? 1 : 0 };
        if (n === target) {
          add('found', `Found it at index **${mid}**.`, { target, left, right, mid, returns: mid }, view(mid, 'good'), ask);
          return { steps, result: mid };
        }
        const before = right - left + 1;
        if (n < target) left = mid + 1; else right = mid - 1;
        const now = right - left + 1;
        add(n < target ? 'right' : 'left', `${n} is too ${n < target ? 'small, so everything up to it' : 'big, so everything from it onwards'} is out. ${before} candidates became **${now}**.`, { target, left, right }, view(), ask);
      }
      add('none', `\`left\` passed \`right\`, so nothing is left to check. ${target} isn't in the list.`, { target, left, right, returns: -1 }, view());
      return { steps, result: -1 };
    },
    spot: ['The data is **sorted**', 'The question demands O(log n)', '"Find the smallest value that works": you can binary search the answer itself'],
    why: [
      ['Binary search (this one)', 'Halves the list each time. A million items take about 20 looks.'],
      ['`target in nums`', 'O(n). Perfectly fine if the list is small or not sorted.'],
      ['A set', 'O(1) lookups, but O(n) to build, and it can\'t find the "nearest" value.'],
    ],
    cost: ['O(log n)', 'the area halves every time', 'O(1)', 'three indexes'],
    burns: ['`left < right` instead of `<=`. It skips the last remaining item.', '`left = mid` instead of `mid + 1`. That can loop forever.', "In real Python code, know that the `bisect` module exists."],
  },

  {
    id: 'linked-list', group: 'Linked list', title: 'Reverse a linked list', level: 'Easy', lc: [206, 'reverse-linked-list'],
    plain: 'Each node only knows who comes next. Walk along and turn each arrow around, one at a time. Before you turn an arrow, write down who was next, or you lose the rest of the list.',
    legend: { cur: 'curr', good: 'already reversed' },
    fields: [{ id: 'nodes', label: 'Node values', kind: 'ints', val: '1, 2, 3, 4', max: 6 }],
    rand: () => ({ nodes: uniqueInts(ri(3, 6), 1, 30).join(', ') }),
    code: `
def reverse_list(head):
    prev, curr = None, head  #@init
    while curr:
        nxt = curr.next      #@save
        curr.next = prev     #@flip
        prev = curr          #@move
        curr = nxt           #@move
    return prev              #@ret`,
    run({ nodes }) {
      const { steps, add } = recorder(), n = nodes.length;
      const name = i => (i < 0 || i >= n ? null : nodes[i]);
      const show = i => raw(name(i) === null ? 'None' : `node ${name(i)}`);
      let flipped = 0;                               // nodes before this index already point left
      const view = ptr => [{ t: 'linked', label: 'the list', items: [...nodes], flipped, ptr: { ...ptr }, cur: ptr.curr }];
      add('init', '`prev` starts as None, because the first node will become the **last** one. `curr` starts at the head.', { prev: show(-1), curr: show(0) }, view({ prev: -1, curr: 0 }));
      for (let i = 0; i < n; i++) {
        const rest = name(i + 1) === null ? 'None' : `node ${name(i + 1)}`, back = name(i - 1) === null ? 'None' : `node ${name(i - 1)}`;
        add('save', `Save the next one first: \`nxt\` = ${rest}. We are about to overwrite the only arrow that leads there.`, { prev: show(i - 1), curr: show(i), nxt: show(i + 1) }, view({ prev: i - 1, curr: i, nxt: i + 1 }),
          { q: `\`curr\` is node ${nodes[i]}. What must happen first?`, o: ['Turn its arrow around', 'Save `curr.next`', 'Move `curr` forward'], a: 1 });
        flipped = i + 1;
        add('flip', `Turn the arrow around: node ${nodes[i]} now points to **${back}**.`, { prev: show(i - 1), curr: show(i), nxt: show(i + 1) }, view({ prev: i - 1, curr: i, nxt: i + 1 }),
          { q: `Where will node ${nodes[i]} point now?`, o: [`To \`prev\` (${back})`, `To \`nxt\` (${rest})`], a: 0 });
        add('move', 'Step forward: `prev` takes this node, and `curr` takes the one we saved.', { prev: show(i), curr: show(i + 1) }, view({ prev: i, curr: i + 1 }));
      }
      add('ret', `\`curr\` is None, so we are done. \`prev\` is sitting on the new head: **node ${nodes[n - 1]}**.`, { returns: show(n - 1) }, view({ prev: n - 1 }),
        { q: '`curr` is None and the loop ends. Which one is the new head?', o: ['`curr`', '`head`', '`prev`'], a: 2 });
      return { steps, result: [...nodes].reverse() };
    },
    spot: ['Any question with `ListNode` and `.next`', 'A step inside bigger ones: "reorder list", "is it a palindrome?"', 'Asked to work **in place**'],
    why: [
      ['Three pointers (this one)', 'O(1) memory. The answer interviewers expect.'],
      ['Recursion', 'Short to write, but uses O(n) call stack. Python stops at about 1000 calls by default.'],
      ['Copy into a list, then rebuild', 'Easy, but O(n) memory. It dodges the point of the question.'],
    ],
    cost: ['O(n)', 'one visit per node', 'O(1)', 'three variables'],
    burns: ['Turning the arrow before saving `nxt`. The rest of the list is gone.', 'Returning `head`. After reversing, that is the tail.', 'Drawing it is allowed. Say "let me sketch this" and draw three boxes.'],
  },

  {
    id: 'tree-dfs', group: 'Trees', title: 'Tree traversal (DFS)', level: 'Easy', lc: [94, 'binary-tree-inorder-traversal'],
    plain: 'Go as deep as you can down one side before trying the other. Each node waits on the call stack while its children are handled. The only thing that changes between the three orders is **when** you write the node down.',
    legend: { cur: 'running now', win: 'waiting on the call stack', good: 'written to out' },
    fields: [
      { id: 'root', label: 'Tree (level by level, null = gap)', kind: 'tree', val: '4, 2, 6, 1, 3, null, 7' },
      { id: 'order', label: 'Order', kind: 'select', val: 'inorder', options: ['preorder', 'inorder', 'postorder'] },
    ],
    rand() {
      const v = uniqueInts(7, 1, 40);
      if (Math.random() < 0.6) v[ri(3, 5)] = 'null';
      return { root: v.join(', '), order: pick(['preorder', 'inorder', 'postorder']) };
    },
    code({ order }) {
      const parts = { left: ['        visit(node.left)      #@left'], add: ['        out.append(node.val)  #@add'], right: ['        visit(node.right)     #@right'] };
      return `
def ${order}(root):
    out = []                  #@init
    def visit(node):          #@init
        if not node:          #@null
            return            #@null
${DFS_ORDER[order].map(p => parts[p]).join('\n')}
    visit(root)               #@init
    return out                #@ret`;
    },
    run({ root, order }) {
      const { steps, add } = recorder(), out = [], stack = [], done = new Set();
      const view = () => [
        { t: 'tree', nodes: Object.entries(root).map(([i, v]) => ({ i: +i, v, k: `n-${i}`, st: +i === stack.at(-1) ? 'cur' : stack.includes(+i) ? 'win' : done.has(+i) ? 'good' : '', ring: done.has(+i) })) },
        row('call stack', stack.map(i => ({ v: `visit(${root[i]})`, k: `call-${i}`, st: i === stack.at(-1) ? 'cur' : 'win' })), { ends: ['first call', 'running now'] }),
        row('out', out.map(i => ({ v: root[i], k: `out-${i}`, st: 'good' }))),
      ];
      const vars = () => ({ node: stack.length ? root[stack.at(-1)] : null, out: out.map(i => root[i]) });
      stack.push(0);
      add('init', `Start at the root, **${root[0]}**.`, vars(), view());
      const visit = i => {
        for (const part of DFS_ORDER[order]) {
          if (part === 'add') {
            const left = Object.keys(root).map(Number).filter(j => !done.has(j) && root[j] !== root[i]);
            const opts = [...new Set([root[i], ...left.slice(0, 2).map(j => root[j])])].sort((a, b) => a - b);
            done.add(i);
            out.push(i);
            const reason = { preorder: 'Preorder writes the node before its children.', inorder: 'Everything on its left is done, so it is this node\'s turn.', postorder: 'Both children are done, so the node goes last.' }[order];
            add('add', `Write down **${root[i]}**. ${reason}`, vars(), view(), opts.length > 1 && { q: 'Which value is written to `out` next?', o: opts.map(String), a: opts.indexOf(root[i]) });
            continue;
          }
          const c = 2 * i + (part === 'left' ? 1 : 2);
          if (!(c in root)) {
            add([part, 'null'], `${root[i]} has no ${part} child. \`visit(None)\` returns straight away.`, vars(), view());
            continue;
          }
          stack.push(c);
          add(part, `Go ${part} to **${root[c]}**. Node ${root[i]} waits on the stack until this call finishes.`, vars(), view());
          visit(c);
          stack.pop();
        }
      };
      visit(0);
      stack.pop();
      add('ret', `Every call has finished. ${order[0].toUpperCase() + order.slice(1)} gives **${out.map(i => root[i]).join(', ')}**.`, { returns: out.map(i => root[i]) }, view());
      return { steps, result: out.map(i => root[i]) };
    },
    spot: ['Anything about **depth**, paths, or subtrees', 'A node\'s answer depends on its children\'s answers', 'Inorder on a binary search tree gives **sorted** values'],
    why: [
      ['DFS with recursion (this one)', 'Shortest code. Python\'s call stack does the remembering.'],
      ['DFS with your own stack', 'Same idea, no recursion limit. A common follow-up: "now do it without recursion".'],
      ['BFS', 'Better for level-by-level or shortest-path questions.'],
    ],
    cost: ['O(n)', 'one visit per node', 'O(h)', 'h = height of the tree, the deepest the stack gets'],
    burns: ['Forgetting `if not node: return`.', 'Saying memory is O(log n). That is only true for a balanced tree. A long chain is O(n).', 'Mixing up the names: **pre**, **in** and **post** say when the node itself is written down.'],
  },

  {
    id: 'tree-bfs', group: 'Trees', title: 'Level by level (BFS)', level: 'Medium', lc: [102, 'binary-tree-level-order-traversal'],
    plain: 'Visit the tree one floor at a time. Use a queue, like a line at a shop: take people from the front, and send their children to the back.',
    legend: { cur: 'just left the queue', win: 'waiting in the queue', good: 'done' },
    fields: [{ id: 'root', label: 'Tree (level by level, null = gap)', kind: 'tree', val: '3, 9, 20, null, 8, 15, 7' }],
    rand() {
      const v = uniqueInts(7, 1, 40);
      if (Math.random() < 0.6) v[ri(3, 5)] = 'null';
      return { root: v.join(', ') };
    },
    code: `
from collections import deque

def level_order(root):
    if not root:
        return []
    levels, queue = [], deque([root])  #@init
    while queue:
        level = []                     #@size
        for _ in range(len(queue)):    #@size
            node = queue.popleft()     #@pop
            level.append(node.val)     #@pop
            if node.left:              #@kids
                queue.append(node.left)   #@kids
            if node.right:             #@kids
                queue.append(node.right)  #@kids
        levels.append(level)           #@level
    return levels                      #@ret`,
    run({ root }) {
      const { steps, add } = recorder(), levels = [], queue = [0], done = new Set();
      let level = [];
      const view = cur => [
        { t: 'tree', nodes: Object.entries(root).map(([i, v]) => ({ i: +i, v, k: `n-${i}`, st: +i === cur ? 'cur' : queue.includes(+i) ? 'win' : done.has(+i) ? 'good' : '' })) },
        row('queue', queue.map(i => ({ v: root[i], k: `q-${i}`, st: 'win' })), { ends: ['front', 'back'] }),
        row('levels', levels.map((l, i) => ({ v: py(l), k: `lv-${i}`, st: 'good' }))),
      ];
      const vars = x => ({ ...x, level: [...level], queue: queue.map(i => root[i]) });
      add('init', `Put the root, **${root[0]}**, in the queue.`, { queue: [root[0]] }, view());
      while (queue.length) {
        level = [];
        const size = queue.length;
        add('size', `The queue holds ${plural(size, 'node')}. That is exactly one level, so repeat ${size === 1 ? 'once' : `${size} times`}.`, vars(), view());
        for (let j = 0; j < size; j++) {
          const opts = [...new Set([root[queue[0]], root[queue.at(-1)]])];
          const i = queue.shift();
          done.add(i);
          level.push(root[i]);
          add('pop', `Take **${root[i]}** from the front and write it in this level.`, vars({ node: root[i] }), view(i),
            opts.length > 1 && { q: 'Which node leaves the queue next?', o: opts.slice().sort((a, b) => a - b).map(String), a: opts.slice().sort((a, b) => a - b).indexOf(root[i]) });
          const kids = [2 * i + 1, 2 * i + 2].filter(c => c in root);
          queue.push(...kids);
          add('kids', kids.length ? `Send its ${kids.length > 1 ? 'children' : 'child'}, **${kids.map(c => root[c]).join(' and ')}**, to the back of the queue. They belong to the next level.` : `${root[i]} has no children, so nothing joins the queue.`,
            vars({ node: root[i] }), view(i));
        }
        levels.push(level);
        add('level', `This level is finished: **${py(level)}**.`, vars(), view());
      }
      add('ret', 'The queue is empty, so every level is done.', { returns: raw(py(levels)) }, view());
      return { steps, result: levels };
    },
    spot: ['"Level by level", "right side view", "minimum depth"', '**Shortest path** when every step costs the same', 'Things spreading outward, one ring at a time'],
    why: [
      ['BFS with a deque (this one)', 'Reaches the closest nodes first, and `popleft()` is O(1).'],
      ['A normal list as the queue', '`list.pop(0)` shifts every item, so it is O(n) each time. Say this out loud: it is an easy point.'],
      ['DFS that carries the depth', 'Also O(n), and fine here. Less natural for shortest path.'],
    ],
    cost: ['O(n)', 'each node joins and leaves once', 'O(w)', 'w = the widest level'],
    burns: ['Reading `len(queue)` inside a `while`. It changes as children join. `range(len(queue))` reads it once.', 'Forgetting the empty tree.'],
  },

  {
    id: 'islands', group: 'Graphs', title: 'Number of islands', level: 'Medium', lc: [200, 'number-of-islands'],
    plain: 'Scan the map square by square. When you hit land you haven\'t seen, that is a new island. Spread out from it like water to mark the whole island, so you never count it twice.',
    legend: { land: 'land, not seen yet', cur: 'looking at now', win: 'in the queue', good: 'seen' },
    fields: [{ id: 'grid', label: 'Map rows (1 = land)', kind: 'grid', val: '1100 1001 0011 0100' }],
    rand: () => ({ grid: range(4).map(() => range(5).map(() => (Math.random() < 0.45 ? 1 : 0)).join('')).join(' ') }),
    code: `
from collections import deque

def num_islands(grid):
    rows, cols = len(grid), len(grid[0])            #@init
    sides = [(1, 0), (-1, 0), (0, 1), (0, -1)]      #@init
    seen, count = set(), 0                          #@init

    def is_new_land(r, c):
        return (0 <= r < rows and 0 <= c < cols
                and grid[r][c] == "1"
                and (r, c) not in seen)

    for r in range(rows):
        for c in range(cols):
            if not is_new_land(r, c):               #@skip
                continue                            #@skip
            count += 1                              #@new
            seen.add((r, c))                        #@new
            queue = deque([(r, c)])                 #@new
            while queue:
                y, x = queue.popleft()              #@pop
                for dy, dx in sides:
                    spot = (y + dy, x + dx)
                    if is_new_land(*spot):          #@spread
                        seen.add(spot)              #@spread
                        queue.append(spot)          #@spread
    return count                                    #@ret`,
    run({ grid }) {
      const { steps, add } = recorder(), R = grid.length, C = grid[0].length, seen = new Set();
      let queue = [], count = 0;
      const key = (r, c) => `${r},${c}`;
      const view = cur => {
        const st = {};
        seen.forEach(k => { st[k] = 'good'; });
        queue.forEach(([r, c]) => { st[key(r, c)] = 'win'; });
        if (cur) st[cur] = 'cur';
        return [{ t: 'grid', cells: grid, st }, row('queue', queue.map(([r, c]) => ({ v: `(${r}, ${c})`, k: `q-${r}-${c}`, st: 'win' })), { ends: ['front', 'back'] })];
      };
      add('init', 'Nothing seen yet, and no islands counted.', { rows: R, cols: C, count }, view());
      for (let r = 0; r < R; r++) {
        for (let c = 0; c < C; c++) {
          const land = grid[r][c] === '1', isNew = land && !seen.has(key(r, c));
          const ask = land && { q: `(${r}, ${c}) is land. New island?`, o: ['Yes: count it', 'No: we have already seen it'], a: isNew ? 0 : 1 };
          if (!isNew) {
            add('skip', land ? `(${r}, ${c}) is land, but we have **already seen** it. Skip.` : `(${r}, ${c}) is water. Skip.`, { r, c, count }, view(key(r, c)), ask);
            continue;
          }
          count++;
          seen.add(key(r, c));
          queue = [[r, c]];
          add('new', `(${r}, ${c}) is land we haven't seen: **island number ${count}**. Start spreading from here.`, { r, c, count }, view(), ask);
          while (queue.length) {
            const [y, x] = queue.shift(), found = [];
            for (const [ny, nx] of [[y + 1, x], [y - 1, x], [y, x + 1], [y, x - 1]]) {
              if (ny >= 0 && ny < R && nx >= 0 && nx < C && grid[ny][nx] === '1' && !seen.has(key(ny, nx))) {
                seen.add(key(ny, nx));
                queue.push([ny, nx]);
                found.push(`(${ny}, ${nx})`);
              }
            }
            add(found.length ? ['pop', 'spread'] : 'pop', found.length ? `Take (${y}, ${x}). New land next to it: **${found.join(' and ')}**. Mark as seen and queue.` : `Take (${y}, ${x}). No new land next to it.${queue.length ? '' : ' The queue is empty, so this island is done.'}`,
              { y, x, count }, view(key(y, x)));
          }
        }
      }
      add('ret', `The whole map is scanned: **${plural(count, 'island')}**.`, { returns: count }, view());
      return { steps, result: count };
    },
    spot: ['A **grid** where neighbours are connected', '"How many groups / regions / components?"', '"Spreading": rotting fruit, flood fill, fire'],
    why: [
      ['BFS with a queue (this one)', 'No recursion limit. Swap the start and you have shortest path in a grid.'],
      ['DFS with recursion', 'Fewer lines, but one big island can go past Python\'s recursion limit.'],
      ['Union-find', 'Worth it when land keeps being **added** over time. Too much for this version.'],
    ],
    cost: ['O(rows × cols)', 'each square is handled once', 'O(rows × cols)', 'the seen set'],
    burns: ['Marking a square as seen when it **leaves** the queue. It can join twice before that. Mark it when it joins.', 'Mixing up row and column.', 'Counting diagonal squares as neighbours when the question doesn\'t.'],
  },

  {
    id: 'top-k', group: 'Heap', title: 'Top K largest', level: 'Medium', lc: [215, 'kth-largest-element-in-an-array'], drill: 'd04_vector_search.py',
    plain: 'Keep a small club with room for K members. The weakest member stands at the door. A new number gets in only if it beats the one at the door, who then leaves.',
    legend: { cur: 'coming in or moving', win: 'smallest in the heap', good: 'the answer' },
    fields: [
      { id: 'nums', label: 'Numbers', kind: 'ints', val: '4, 9, 2, 7, 11, 5, 8', max: 10 },
      { id: 'k', label: 'K', kind: 'int', val: '3', lo: 1, hi: 5 },
    ],
    rand: () => ({ nums: uniqueInts(ri(7, 9), 1, 50).join(', '), k: ri(3, 4) }),
    code: `
import heapq

def top_k(nums, k):
    heap = []                           #@init
    for n in nums:                      #@next
        if len(heap) < k:               #@push
            heapq.heappush(heap, n)     #@push
        elif n > heap[0]:               #@replace
            heapq.heapreplace(heap, n)  #@replace
        # else: too small, ignore it    #@skip
    return sorted(heap, reverse=True)   #@ret`,
    run({ nums, k }) {
      const { steps, add } = recorder(), heap = [];   // heap of indexes into nums
      const val = p => nums[heap[p]];
      const view = (i, movers = []) => [
        arr('nums', 'nums', nums, i === undefined ? {} : { ...Object.fromEntries(range(i).map(j => [j, 'dim'])), [i]: 'cur' }, i === undefined ? {} : { n: i }),
        { t: 'tree', label: `heap (room for ${k})`, small: true, cap: k, nodes: heap.map((id, p) => ({ i: p, v: nums[id], k: `h-${id}`, st: movers.includes(p) ? 'cur' : p === 0 ? 'win' : '' })) },
      ];
      const vars = n => ({ k, n, heap: heap.map(id => nums[id]) });
      const swap = (a, b) => { [heap[a], heap[b]] = [heap[b], heap[a]]; };
      add('init', `Start with an empty heap. It will never hold more than ${k}.`, { k, heap: [] }, view());
      nums.forEach((n, i) => {
        const full = heap.length === k;
        add('next', `Next number: **${n}**. ${full ? `The heap is full and its smallest is ${val(0)}.` : `The heap has ${heap.length} of ${k}.`}`, vars(n), view(i));
        if (!full) {
          heap.push(i);
          let p = heap.length - 1;
          add('push', `There is room, so add **${n}** at the bottom of the heap.`, vars(n), view(i, [p]), { q: `The heap has ${heap.length - 1} of ${k}. What happens to ${n}?`, o: ['It goes in', 'It is ignored'], a: 0 });
          while (p > 0 && val(p) < val((p - 1) >> 1)) {
            const up = (p - 1) >> 1;
            swap(p, up);
            add('push', `${n} is smaller than its parent ${val(p)}, so they **swap**. Small numbers float up.`, vars(n), view(i, [p, up]));
            p = up;
          }
          return;
        }
        const wins = n > val(0);
        const ask = { q: `The smallest in the heap is ${val(0)}. Does ${n} get in?`, o: ['Yes: it replaces the smallest', 'No: ignore it'], a: wins ? 0 : 1 };
        if (!wins) {
          add('skip', `${n} doesn't beat ${val(0)}, so ${k} numbers are already at least as good. **Ignore it.**`, vars(n), view(i), ask);
          return;
        }
        const out = val(0);
        heap[0] = i;
        add('replace', `${n} beats ${out}. **${out} leaves**, and ${n} takes its place at the top for now.`, vars(n), view(i, [0]), ask);
        for (let p = 0; ;) {
          let c = 2 * p + 1;
          if (c >= heap.length) break;
          if (c + 1 < heap.length && val(c + 1) <= val(c)) c++;
          if (val(c) >= n) break;
          swap(p, c);
          add('replace', `${n} is bigger than its child ${val(p)}, so they **swap**. The smallest must be on top.`, vars(n), view(i, [p, c]));
          p = c;
        }
      });
      const result = heap.map(id => nums[id]).sort((a, b) => b - a);
      add('ret', `Whatever is left in the heap is the answer: **${result.join(', ')}**.`, { returns: result },
        [arr('nums', 'nums', nums, Object.fromEntries(nums.map((_, i) => [i, heap.includes(i) ? 'good' : 'dim']))), { t: 'tree', label: `heap (room for ${k})`, small: true, cap: k, nodes: heap.map((id, p) => ({ i: p, v: nums[id], k: `h-${id}`, st: 'good' })) }]);
      return { steps, result };
    },
    spot: ['"Top K", "K closest", "K most frequent", "Kth largest"', 'Data arrives as a **stream** and you can\'t keep it all', 'Vector search: keep the K best-matching chunks (your drill d04)'],
    why: [
      ['Min-heap of size K (this one)', 'Best when K is small, or the data is a stream. Only K items in memory.'],
      ['`sorted(nums)[-k:]`', 'O(n log n), one line. For small lists this is the honest answer. Say so.'],
      ['Quickselect', 'O(n) on average, but O(n²) at worst, and easy to get wrong on a whiteboard.'],
    ],
    cost: ['O(n log k)', 'each number costs at most one heap move', 'O(k)', 'the heap never grows past K'],
    burns: ['Using a **max**-heap for the largest K. You need the *smallest* member at the door, so it is a min-heap.', 'Forgetting that Python\'s `heapq` is min-only. For a max-heap, push `-n`.', 'Thinking a heap list is fully sorted. Only `heap[0]` is guaranteed.'],
  },

  {
    id: 'lru-cache', group: 'Design', title: 'LRU cache', level: 'Medium', lc: [146, 'lru-cache'], drill: 'd13_ttl_lru_cache.py',
    plain: 'A small shelf that keeps your most recently used things. Every time you touch something, it moves to the fresh end. When the shelf is full, throw out whatever is at the old end.',
    legend: { cur: 'used just now', good: 'hit', bad: 'miss' },
    fields: [
      { id: 'capacity', label: 'Capacity', kind: 'int', val: '3', lo: 1, hi: 5 },
      { id: 'ops', label: 'Operations', kind: 'ops', val: 'put a 1, put b 2, put c 3, get a, put d 4, get b, put c 9, put e 5' },
    ],
    rand: () => ({ capacity: ri(2, 3), ops: range(8).map(i => (i < 2 || Math.random() < 0.55 ? `put ${pick([...'abcd'])} ${ri(1, 9)}` : `get ${pick([...'abcd'])}`)).join(', ') }),
    code: `
from collections import OrderedDict

class LRUCache:
    def __init__(self, capacity):
        self.capacity = capacity           #@init
        self.data = OrderedDict()          #@init

    def get(self, key):
        if key not in self.data:           #@miss
            return -1                      #@miss
        self.data.move_to_end(key)         #@hit
        return self.data[key]              #@hit

    def put(self, key, value):
        self.data[key] = value             #@put
        self.data.move_to_end(key)         #@fresh
        if len(self.data) > self.capacity:  #@evict
            self.data.popitem(last=False)  #@evict`,
    run({ capacity, ops }) {
      const { steps, add } = recorder(), result = [];
      let data = [];                                 // [key, value], oldest first
      const text = o => (o[0] === 'get' ? `get(${o[1]})` : `put(${o[1]}, ${o[2]})`);
      const view = (i, key, st = 'cur') => [
        row('calls', ops.map((o, j) => ({ v: text(o), k: `op-${j}`, st: j === i ? 'cur' : j < i ? 'dim' : '' }))),
        row(`cache (room for ${capacity})`, data.map(([k, v]) => ({ v: `${k}: ${v}`, k: `c-${k}`, st: k === key ? st : '' })), { ends: ['oldest', 'newest'], big: true }),
        row('get returned', result.map((v, j) => ({ v, k: `r-${j}`, st: v === -1 ? 'bad' : 'good' }))),
      ];
      const has = key => data.some(d => d[0] === key);
      const vars = o => ({ capacity, key: o[1], ...(o[0] === 'put' && { value: o[2] }), size: data.length });
      add('init', `An empty cache with room for ${capacity}. An OrderedDict remembers the order, so the front is always the oldest.`, { capacity }, view(-1));
      ops.forEach((o, i) => {
        const [op, key, value] = o;
        if (op === 'get') {
          const hit = has(key), ask = { q: `\`get(${key})\`: is it in the cache?`, o: ['Hit', 'Miss: return -1'], a: hit ? 0 : 1 };
          if (!hit) {
            result.push(-1);
            add('miss', `**${key}** isn't in the cache. Return -1.`, { ...vars(o), returns: -1 }, view(i), ask);
            return;
          }
          const entry = data.find(d => d[0] === key);
          data = [...data.filter(d => d !== entry), entry];
          result.push(entry[1]);
          add('hit', `**Hit.** Reading counts as using, so **${key}** moves to the newest end. Return ${entry[1]}.`, { ...vars(o), returns: entry[1] }, view(i, key, 'good'), ask);
          return;
        }
        if (has(key)) {
          data = data.map(d => (d[0] === key ? [key, value] : d));
          add('put', `**${key}** is already here, so update its value to ${value}. Its place in line hasn't changed yet.`, vars(o), view(i, key));
          data = [...data.filter(d => d[0] !== key), [key, value]];
          add('fresh', `Writing counts as using too. Move **${key}** to the newest end.`, vars(o), view(i, key));
          return;
        }
        data = [...data, [key, value]];
        const over = data.length > capacity;
        add(['put', 'fresh'], `Add **${key}: ${value}** at the newest end.${over ? ` That makes ${data.length}, but there is only room for ${capacity}.` : ''}`, vars(o), view(i, key));
        if (over) {
          const old = data[0][0], keys = data.map(d => d[0]).sort();
          data = data.slice(1);
          add('evict', `Over capacity. Throw out the oldest, **${old}**.`, vars(o), view(i, key), { q: 'The cache is over capacity. Which key gets thrown out?', o: keys, a: keys.indexOf(old) });
        }
      });
      return { steps, result };
    },
    spot: ['"Design a cache", or "get and put in O(1)"', '"Recently used", "keep the last N"', 'Cutting LLM cost: "how would you avoid paying twice for the same prompt?"'],
    why: [
      ['OrderedDict (this one)', 'O(1) for everything and quick to write. Ask if it is allowed.'],
      ['Dict + doubly linked list', 'What OrderedDict does inside. Be ready to write it if they say no to OrderedDict.'],
      ['Dict + timestamps', 'Finding the oldest means scanning everything: O(n) for each eviction.'],
    ],
    cost: ['O(1)', 'per get and per put', 'O(capacity)', 'only what fits'],
    burns: ['Forgetting that a **get** also makes a key fresh.', 'Updating an existing key without moving it. OrderedDict keeps the old position.', '`popitem()` with no argument removes the **newest**. You need `last=False`.'],
  },

  {
    id: 'merge-sort', group: 'Sorting', title: 'Merge sort', level: 'Medium', lc: [912, 'sort-an-array'],
    plain: 'Sorting a big pile is hard, but joining two sorted piles is easy: keep taking the smaller front card. So split until each pile has one card, then join them back up.',
    legend: { win: 'waiting to be merged', cur: 'front of each half', good: 'merged, in order' },
    fields: [{ id: 'nums', label: 'Numbers', kind: 'ints', val: '7, 2, 9, 4, 3, 8', max: 8 }],
    rand: () => ({ nums: uniqueInts(ri(5, 8), 1, 50).join(', ') }),
    code: `
def merge_sort(nums):
    if len(nums) <= 1:                       #@base
        return nums                          #@base
    mid = len(nums) // 2                     #@split
    left = merge_sort(nums[:mid])            #@split
    right = merge_sort(nums[mid:])           #@split

    merged, i, j = [], 0, 0                  #@start
    while i < len(left) and j < len(right):
        if left[i] <= right[j]:              #@takeL
            merged.append(left[i])           #@takeL
            i += 1                           #@takeL
        else:                                #@takeR
            merged.append(right[j])          #@takeR
            j += 1                           #@takeR
    return merged + left[i:] + right[j:]     #@rest`,
    run({ nums }) {
      const { steps, add } = recorder(), n = nums.length;
      const segs = [{ d: 0, lo: 0, cells: nums.map((v, id) => ({ v, id })) }];
      // a cell is an item, a ghost (the item has moved to another row), or null (empty slot)
      const view = (states = {}) => {
        const rows = [];
        segs.forEach(s => (rows[s.d] ||= []).push({ lo: s.lo, cells: s.cells.map(c => c && { v: c.v, k: c.ghost ? undefined : `m-${c.id}`, st: c.ghost ? 'ghost' : states[c.id] || s.st || '' }) }));
        return [{ t: 'levels', n, rows }];
      };
      let saidBase = false;
      const sort = seg => {
        const items = seg.cells.slice(), len = items.length, list = items.map(c => c.v);
        if (len <= 1) return items;
        const mid = len >> 1;
        const L = { d: seg.d + 1, lo: seg.lo, cells: items.slice(0, mid) }, R = { d: seg.d + 1, lo: seg.lo + mid, cells: items.slice(mid) };
        segs.push(L, R);
        seg.cells = items.map(c => ({ ...c, ghost: true }));
        add('split', `Split ${py(list)} into **${py(list.slice(0, mid))}** and **${py(list.slice(mid))}**. Sort the left half first.`, { nums: list, mid }, view());
        if (mid === 1 && !saidBase) {
          saidBase = true;
          add('base', 'A list with one number is already sorted. This is where the splitting stops.', { nums: [list[0]] }, view({ [items[0].id]: 'win' }));
        }
        const left = sort(L);
        L.cells = left; L.st = 'win';
        const right = sort(R);
        R.cells = right; R.st = 'win';
        const out = [];
        let i = 0, j = 0;
        const draw = () => {
          L.cells = left.map((c, x) => (x < i ? { ...c, ghost: true } : c));
          R.cells = right.map((c, x) => (x < j ? { ...c, ghost: true } : c));
          seg.cells = items.map((_, x) => out[x] || null);
          seg.st = 'good';
          return view(i < left.length && j < right.length ? { [left[i].id]: 'cur', [right[j].id]: 'cur' } : {});
        };
        const vars = () => ({ left: left.map(c => c.v), right: right.map(c => c.v), i, j, merged: out.map(c => c.v) });
        add('start', `Both halves are sorted. Now merge **${py(left.map(c => c.v))}** and **${py(right.map(c => c.v))}** by comparing the front of each.`, vars(), draw());
        while (i < left.length && j < right.length) {
          const a = left[i], b = right[j], useL = a.v <= b.v;
          const ask = { q: `The fronts are ${a.v} (left) and ${b.v} (right). Which one goes next?`, o: [`${a.v} from the left`, `${b.v} from the right`], a: useL ? 0 : 1 };
          out.push(useL ? left[i++] : right[j++]);
          add(useL ? 'takeL' : 'takeR', a.v === b.v ? `Both are ${a.v}. On a tie take the **left** one, which keeps equal items in their original order.` : `**${Math.min(a.v, b.v)}** is smaller than ${Math.max(a.v, b.v)}, so it goes next.`, vars(), draw(), ask);
        }
        const rest = [...left.slice(i), ...right.slice(j)], side = i < left.length ? 'right' : 'left';
        out.push(...rest);
        i = left.length; j = right.length;
        const drawn = draw();
        add('rest', `The ${side} half is used up. What remains (**${rest.map(c => c.v).join(', ')}**) is already in order, so copy it across.`, { returns: out.map(c => c.v) }, drawn);
        segs.splice(segs.indexOf(L), 1);
        segs.splice(segs.indexOf(R), 1);
        return out;
      };
      const sorted = sort(segs[0]).map(c => c.v);
      if (n === 1) add('base', 'One number is already sorted.', { returns: sorted }, view());
      return { steps, result: sorted };
    },
    spot: ['"Sort this without using `sorted`"', 'Merging sorted lists, or sorting data too big for memory', '"Divide and conquer"'],
    why: [
      ['Merge sort (this one)', 'Always O(n log n), and **stable**: equal items keep their order. Needs extra memory.'],
      ['Quicksort', 'Sorts in place and is usually fast, but O(n²) on unlucky input.'],
      ['`sorted()`', 'Python uses Timsort, which builds on merging. In real code, always use this.'],
    ],
    cost: ['O(n log n)', 'log n levels, n work on each', 'O(n)', 'the merged lists'],
    burns: ['Using `<` instead of `<=` when comparing. The sort still works, but it is no longer stable.', 'Forgetting the leftovers at the end.', 'Writing your own sort when the question only needs `sorted()`.'],
  },

  {
    id: 'coin-change', group: 'Dynamic programming', title: 'Coin change', level: 'Medium', lc: [322, 'coin-change'],
    plain: 'What is the fewest coins that make 6? Solve 1 first, then 2, then 3, and write each answer down. Every bigger amount is just "one coin, plus an answer I already have".',
    legend: { cur: 'amount being solved', win: 'answer being reused', good: 'solved' },
    fields: [
      { id: 'coins', label: 'Coins', kind: 'ints', val: '1, 3, 4', max: 4, lo: 1, hi: 20 },
      { id: 'amount', label: 'Amount', kind: 'int', val: '6', lo: 0, hi: 12 },
    ],
    rand: () => ({ coins: uniqueInts(ri(2, 3), 1, 6).sort((a, b) => a - b).join(', '), amount: ri(6, 10) }),
    code: `
def coin_change(coins, amount):
    INF = float("inf")                               #@init
    dp = [0] + [INF] * amount                        #@init
    for a in range(1, amount + 1):                   #@next
        for coin in coins:
            if coin <= a:                            #@fits
                dp[a] = min(dp[a], dp[a - coin] + 1)  #@try
    return dp[amount] if dp[amount] != INF else -1   #@ret`,
    run({ coins, amount }) {
      const { steps, add } = recorder(), dp = [0, ...Array(amount).fill(Infinity)];
      const sym = x => (x === Infinity ? '∞' : x);
      const view = (a, from, coin) => {
        const st = {};
        range(Math.min(a, amount + 1)).forEach(i => { st[i] = 'good'; });
        if (a <= amount) st[a] = 'cur';
        if (from !== undefined) st[from] = 'win';
        return [arr('dp', 'dp (fewest coins for each amount)', dp.map(sym), st, from === undefined ? (a <= amount ? { a } : {}) : { a, 'a - coin': from }),
          row('coins', coins.map((c, i) => ({ v: c, k: `coin-${i}`, st: i === coin ? 'cur' : '' })))];
      };
      add('init', '`dp[a]` will hold the fewest coins that make `a`. Making 0 takes 0 coins. The rest start at ∞, meaning "no way found yet".', { amount }, view(0));
      for (let a = 1; a <= amount; a++) {
        add('next', `Now solve amount **${a}**. Try each coin as the last one we add.`, { a }, view(a));
        coins.forEach((coin, ci) => {
          if (coin > a) {
            add('fits', `Coin ${coin} is bigger than ${a}, so it can't be used.`, { a, coin }, view(a, undefined, ci));
            return;
          }
          const before = dp[a], from = a - coin, cand = dp[from] + 1, better = cand < before;
          dp[a] = Math.min(before, cand);
          add(['fits', 'try'], dp[from] === Infinity ? `Use coin ${coin}, and ${from} is left. We found no way to make ${from}, so this doesn't help.`
            : `Use coin ${coin}, and ${from} is left. \`dp[${from}]\` is ${dp[from]}, so that is ${dp[from]} + 1 = **${cand}**. ${better ? `Better than ${sym(before)}, so keep it.` : `Not better than ${before}.`}`,
            { a, coin, 'dp[a - coin] + 1': raw(sym(cand)), 'dp[a]': raw(sym(dp[a])) }, view(a, from, ci),
            { q: `\`dp[${a}]\` is ${sym(before)} so far. Using coin ${coin} costs \`dp[${from}]\` + 1. Is that better?`, o: ['Yes: update dp', 'No: keep what we have'], a: better ? 0 : 1 });
        });
      }
      const result = dp[amount] === Infinity ? -1 : dp[amount];
      add('ret', result === -1 ? `\`dp[${amount}]\` is still ∞, so these coins can't make ${amount}. Return -1.` : `\`dp[${amount}]\` holds the answer: **${plural(result, 'coin')}**.`, { returns: result }, view(amount + 1));
      return { steps, result };
    },
    spot: ['"Fewest", "most", or "how many ways"', 'You make a choice, then face a **smaller version** of the same problem', 'A greedy guess gives wrong answers'],
    why: [
      ['Bottom-up table (this one)', 'Simple loops, no recursion limit.'],
      ['Greedy: always take the biggest coin', '**Wrong here.** For 6 with coins 1, 3, 4 it picks 4+1+1 (3 coins). The best is 3+3 (2 coins).'],
      ['Recursion + `@cache`', 'Same cost and often easier to think of first. Start there if you are stuck.'],
      ['Plain recursion', 'Solves the same amounts again and again. Exponential time.'],
    ],
    cost: ['O(amount × coins)', 'try every coin for every amount', 'O(amount)', 'the table'],
    burns: ['Filling the table with 0 instead of infinity. `min` then always picks 0.', 'Forgetting to return -1 when there is no way.', 'Starting to code before saying in words what `dp[a]` means. Say it first.'],
  },

  // ---------- after the core 13 ----------
  {
    id: 'intervals', group: 'Intervals', title: 'Merge overlapping meetings', level: 'Medium', lc: [56, 'merge-intervals'],
    plain: 'Sort the meetings by start time. Now anything that overlaps is sitting right next to each other. Walk along: if the next one starts before the last one ends, stretch the last one. If not, start a new block.',
    legend: { cur: 'looking at now', dim: 'already handled', win: 'merged so far', good: 'the answer' },
    fields: [{ id: 'intervals', label: 'Meetings (start-end)', kind: 'intervals', val: '8-10, 1-4, 15-18, 3-6, 9-12' }],
    rand: () => ({ intervals: range(ri(4, 6)).map(() => { const a = ri(0, 16); return `${a}-${a + ri(1, 5)}`; }).join(', ') }),
    code: `
def merge(intervals):                    #@start
    intervals.sort()                     #@sort
    merged = [intervals[0]]              #@first
    for start, end in intervals[1:]:     #@next
        last = merged[-1]                #@next
        if start <= last[1]:             #@join
            last[1] = max(last[1], end)  #@join
        else:                            #@new
            merged.append([start, end])  #@new
    return merged                        #@ret`,
    run({ intervals }) {
      const { steps, add } = recorder(), merged = [], max = Math.max(...intervals.map(x => x[1]));
      let items = intervals.map(([lo, hi], id) => ({ lo, hi, id }));
      const view = (i, state = 'win') => [
        { t: 'lanes', label: 'meetings', max, bars: items.map((x, j) => ({ ...x, lane: j, k: `iv-${x.id}`, st: j === i ? 'cur' : j < i ? 'dim' : '' })) },
        { t: 'lanes', label: 'merged', max, bars: merged.map(([lo, hi], j) => ({ lo, hi, lane: 0, k: `mg-${j}`, st: state })) },
      ];
      add('start', 'Here are the meetings in the order they arrived. Hard to see what overlaps.', { intervals }, view(-1));
      items = [...items].sort((a, b) => a.lo - b.lo || a.hi - b.hi);
      add('sort', '**Sort by start time.** Now each meeting can only overlap the ones right next to it.', { intervals: items.map(x => [x.lo, x.hi]) }, view(-1),
        intervals.length > 1 && { q: 'The meetings are in a random order. What makes overlaps easy to find?', o: ['Compare every pair', 'Sort by start time', 'Sort by length'], a: 1 });
      merged.push([items[0].lo, items[0].hi]);
      add('first', `The first meeting, ${items[0].lo} to ${items[0].hi}, goes straight into \`merged\`.`, { merged }, view(0));
      for (let i = 1; i < items.length; i++) {
        const { lo: start, hi: end } = items[i], last = merged.at(-1), v = () => ({ start, end, merged: merged.map(m => [...m]) });
        add('next', `Next: **${start} to ${end}**. The last merged block ends at **${last[1]}**.`, v(), view(i));
        const joins = start <= last[1], before = last[1];
        const ask = { q: `This one starts at ${start}. The last block ends at ${before}. What now?`, o: ['They overlap: stretch the last block', 'There is a gap: start a new block'], a: joins ? 0 : 1 };
        if (joins) {
          last[1] = Math.max(before, end);
          add('join', `${start} is not after ${before}, so they overlap. ${end > before ? `Stretch the block to end at **${end}**.` : `This meeting ends at ${end}, inside the block, so the end stays at **${before}**.`}`, v(), view(i), ask);
        } else {
          merged.push([start, end]);
          add('new', `${start} is after ${before}, so there is a gap. **Start a new block.**`, v(), view(i), ask);
        }
      }
      add('ret', `Done. ${plural(intervals.length, 'meeting')} became **${plural(merged.length, 'block')}**.`, { returns: merged.map(m => [...m]) }, view(items.length, 'good'));
      return { steps, result: merged };
    },
    spot: ['Every item has a **start and an end**: meetings, bookings, time ranges', '"Overlap", "conflict", "merge", "free time"', '"How many rooms do we need?"'],
    why: [
      ['Sort by start, then walk (this one)', 'After sorting, you only ever compare with the last block.'],
      ['Compare every pair', 'O(n²), and merging two can create a new overlap with a third. Messy.'],
      ['Mark every minute on a timeline', 'Works only when times are small whole numbers.'],
    ],
    cost: ['O(n log n)', 'the sort. The walk after it is O(n)', 'O(n)', 'the merged list'],
    burns: ['Setting the new end to `end` instead of `max(last[1], end)`. A short meeting inside a long one would shrink it.', 'Not asking if touching counts: do 1-4 and 4-5 overlap? On LeetCode 56 they do.', 'Forgetting to sort.'],
  },

  {
    id: 'greedy', group: 'Greedy', title: 'Best run of days', level: 'Medium', lc: [53, 'maximum-subarray'],
    plain: 'Walk along adding up as you go. If your running total ever drops below zero, throw it away and start fresh, because carrying a minus only makes things worse. Remember the best total you ever had.',
    legend: { cur: 'adding now', win: 'in the current run', dim: 'dropped', good: 'the best run' },
    fields: [{ id: 'nums', label: 'Profit per day (can be negative)', kind: 'ints', val: '-2, 3, -1, 4, -7, 2, 3', max: 10 }],
    rand: () => ({ nums: range(ri(6, 9)).map(() => ri(-7, 7)).join(', ') }),
    code: `
def max_subarray(nums):
    best = current = nums[0]       #@init
    for n in nums[1:]:             #@next
        if current < 0:            #@drop
            current = 0            #@drop
        current += n               #@add
        best = max(best, current)  #@add
    return best                    #@ret`,
    run({ nums }) {
      const { steps, add } = recorder();
      let current = nums[0], best = nums[0], from = 0, bestRun = [0, 0];
      const view = (i, inRun) => {
        const st = {};
        nums.forEach((_, j) => { if (j < from) st[j] = 'dim'; else if (j < i || (j === i && inRun)) st[j] = 'win'; });
        st[i] = 'cur';
        return [arr('nums', 'nums', nums, st, { n: i }), row('totals', [{ v: `current: ${current}`, k: 'cur-total', st: current < 0 ? 'bad' : 'win' }, { v: `best: ${best}`, k: 'best-total', st: 'good' }])];
      };
      add('init', `Start with the first day: **${nums[0]}**. It is the current total and the best so far.`, { current, best }, view(0, true));
      for (let i = 1; i < nums.length; i++) {
        const n = nums[i], drop = current < 0;
        add('next', `Next day: **${n}**. The running total is ${current}.`, { n, current, best }, view(i));
        const ask = { q: `The running total is ${current}. Carry it into the next day?`, o: ['Yes: keep adding', 'No: drop it and start fresh'], a: drop ? 1 : 0 };
        if (drop) {
          const was = current;
          current = 0;
          from = i;
          add('drop', `The running total is ${was}. A minus can only drag the next days down, so **drop it** and start again from here.`, { n, current, best }, view(i), ask);
        }
        const before = current;
        current += n;
        const better = current > best;
        if (better) { best = current; bestRun = [from, i]; }
        add('add', `${plus(before, n)} = **${current}**. ${better ? 'That is a **new best**.' : `The best is still ${best}.`}`, { n, current, best }, view(i, true), drop ? undefined : ask);
      }
      const st = {};
      nums.forEach((_, j) => { st[j] = j >= bestRun[0] && j <= bestRun[1] ? 'good' : 'dim'; });
      add('ret', `The best run of days adds up to **${best}**.`, { returns: best }, [arr('nums', 'nums', nums, st), row('totals', [{ v: `best: ${best}`, k: 'best-total', st: 'good' }])]);
      return { steps, result: best };
    },
    spot: ['You can decide **right now** and never need to change your mind', '"Best total in a row" when numbers can be **negative**', '"Can you reach the end?", "fewest jumps"'],
    why: [
      ['Greedy, one pass (this one)', 'Also called **Kadane\'s algorithm**. Say that name in the interview.'],
      ['Sliding window', 'Does not work here. With negative numbers, a longer window can have a smaller total, so you never know when to shrink.'],
      ['Every start and every end', 'O(n²). Good to name as the slow way.'],
    ],
    cost: ['O(n)', 'one walk through the list', 'O(1)', 'two numbers'],
    burns: ['Starting `best` at 0. If every number is negative, the answer must be negative too.', 'Trusting a greedy idea without testing it. In Coin change the greedy answer is wrong. Always try to break it with a small example.'],
  },

  {
    id: 'backtracking', group: 'Backtracking', title: 'All subsets', level: 'Medium', lc: [78, 'subsets'],
    plain: 'Like packing a bag: for each item you either take it or leave it. Try taking it and see everything that leads to. Then take it back out, and try leaving it. That "take it back out" step is backtracking.',
    legend: { cur: 'we are here', win: 'the choices that led here', dim: 'finished', good: 'saved' },
    fields: [{ id: 'nums', label: 'Items (up to 3 different, 0 to 9)', kind: 'ints', val: '1, 2, 3', max: 3, lo: 0, hi: 9 }],
    check({ nums }) { if (new Set(nums).size < nums.length) throw Error('Items: use different numbers, so every subset is different.'); },
    rand: () => ({ nums: uniqueInts(ri(2, 3), 1, 9).join(', ') }),
    code: `
def subsets(nums):
    out, path = [], []         #@init

    def explore(i):
        if i == len(nums):     #@save
            out.append(path[:])  #@save
            return             #@save

        path.append(nums[i])   #@take
        explore(i + 1)         #@take
        path.pop()             #@undo
        explore(i + 1)         #@skip

    explore(0)                 #@init
    return out                 #@ret`,
    run({ nums }) {
      const { steps, add } = recorder(), out = [], path = [], seen = new Map(), saved = new Set(), n = nums.length;
      let undos = 0;
      const view = at => {
        const above = new Set();
        for (let i = at; i > 0; i = (i - 1) >> 1) above.add((i - 1) >> 1);
        return [
          { t: 'tree', label: 'left = take it, right = leave it', wide: true, cap: 2 ** (n + 1) - 1, nodes: [...seen].map(([i, v]) => ({ i, v, k: `b-${i}`, st: i === at ? 'cur' : above.has(i) ? 'win' : saved.has(i) ? 'good' : 'dim' })) },
          row('path', path.map((v, j) => ({ v, k: `p-${j}`, st: 'win' }))),
          row('out', out.map((o, j) => ({ v: py(o), k: `o-${j}`, st: 'good' }))),
        ];
      };
      const label = () => (path.length ? path.join(' ') : '[ ]');
      const vars = i => ({ i, path: [...path] });
      seen.set(0, label());
      add('init', `Start with an empty path and look at the first item, **${nums[0]}**.`, vars(0), view(0));
      const explore = (i, at) => {
        if (i === n) {
          const other = path.at(-1) === nums[n - 1] ? path.slice(0, -1) : [...path, nums[n - 1]];
          const opts = [path, other].sort((a, b) => a.length - b.length).map(py), a = opts.indexOf(py(path));
          out.push([...path]);
          saved.add(at);
          add('save', `Every item is decided. Save a **copy** of the path: **${py(path)}**.`, vars(i), view(at), { q: 'Every item is decided. What gets saved?', o: opts, a });
          return;
        }
        const x = nums[i];
        path.push(x);
        seen.set(2 * at + 1, label());
        add('take', `**Take ${x}.** The path is now ${py(path)}. Go deeper.`, vars(i + 1), view(2 * at + 1));
        explore(i + 1, 2 * at + 1);
        path.pop();
        add('undo', `Everything with ${x} on this branch is done. **Take ${x} back out**, so the path is ${py(path)} again.`, vars(i), view(at),
          undos++ < 3 && { q: `We tried everything that includes ${x} here. What comes next?`, o: [`Take ${x} back out of the path`, 'Go straight to the next item', 'Stop'], a: 0 });
        seen.set(2 * at + 2, label());
        add('skip', `Now try **leaving ${x} out**. The path stays ${py(path)}.`, vars(i + 1), view(2 * at + 2));
        explore(i + 1, 2 * at + 2);
      };
      explore(0, 0);
      add('ret', `Every choice has been tried. ${plural(n, 'item')} give 2 to the power of ${n} = **${out.length} subsets**.`, { returns: raw(`${out.length} lists`) }, view(-1));
      return { steps, result: out };
    },
    spot: ['"**List all** possible…", "every combination", "every arrangement"', 'Puzzles: Sudoku, N-Queens, finding a word in a grid', 'The input is **small** (often 20 items or fewer)'],
    why: [
      ['Backtracking (this one)', 'One shared path, changed and changed back. The same skeleton solves combinations, permutations and puzzles.'],
      ['Dynamic programming', 'Use it when they ask **how many**, not **which ones**.'],
      ['`itertools.combinations`', 'Fine in real code. In an interview they want to see the take, explore, undo steps.'],
    ],
    cost: ['O(n × 2ⁿ)', '2ⁿ subsets, and each one is copied', 'O(n)', 'the path and the call stack, not counting the answer'],
    burns: ['Saving `path` instead of `path[:]`. Every saved entry is then the same list, and it ends up empty.', 'Forgetting `path.pop()`.', 'Worrying that it is slow. There really are 2ⁿ answers, so it can\'t be faster.'],
  },

  {
    id: 'topo-sort', group: 'Graphs', title: 'Course schedule', level: 'Medium', lc: [207, 'course-schedule'],
    plain: 'Some courses must come before others. Count how many each one is still waiting for. Take any course that waits for nothing, cross it off, and see who that unlocks. If you get stuck before the end, there is a circle.',
    legend: { cur: 'taking now', win: 'ready, in the queue', good: 'done' },
    fields: [
      { id: 'n', label: 'Courses', kind: 'int', val: '6', lo: 2, hi: 6 },
      { id: 'needs', label: 'Order (0>2 means 0 before 2)', kind: 'edges', val: '0>1, 0>2, 1>3, 2>3, 2>4, 3>5' },
    ],
    check({ n, needs }) {
      if (needs.some(e => Math.max(...e) >= n)) throw Error(`Order: with ${n} courses, use numbers from 0 to ${n - 1}.`);
    },
    rand() {
      const n = ri(5, 6), es = new Set();
      for (let j = 1; j < n; j++) es.add(`${ri(0, j - 1)}>${j}`);
      const [a, b] = uniqueInts(2, 0, n - 1).sort((x, y) => x - y);
      if (!es.has(`${a}>${b}`)) es.add(Math.random() < 0.4 ? `${b}>${a}` : `${a}>${b}`);
      return { n, needs: [...es].join(', ') };
    },
    code: `
from collections import deque

def can_finish(n, needs):
    unlocks = [[] for _ in range(n)]       #@init
    waiting = [0] * n                      #@init
    for course, first in needs:            #@count
        unlocks[first].append(course)      #@count
        waiting[course] += 1               #@count

    queue = deque()                        #@ready
    for c in range(n):                     #@ready
        if waiting[c] == 0:                #@ready
            queue.append(c)                #@ready

    done = 0                               #@ready
    while queue:
        course = queue.popleft()           #@take
        done += 1                          #@take
        for nxt in unlocks[course]:        #@unlock
            waiting[nxt] -= 1              #@unlock
            if waiting[nxt] == 0:          #@unlock
                queue.append(nxt)          #@unlock
    return done == n                       #@ret`,
    run({ n, needs }) {
      const { steps, add } = recorder(), unlocks = range(n).map(() => []), waiting = Array(n).fill(0), order = [];
      let queue = [], counted = false;
      const names = xs => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : `${xs[0]}`);
      const view = cur => [
        { t: 'graph', nodes: range(n).map(i => ({ v: i, k: `c-${i}`, st: i === cur ? 'cur' : queue.includes(i) ? 'win' : order.includes(i) ? 'good' : '', sub: !counted || order.includes(i) ? '' : waiting[i] ? `waits for ${waiting[i]}` : 'ready' })),
          edges: needs.map(([to, from]) => ({ from, to, st: from === cur ? 'cur' : order.includes(from) ? 'dim' : '' })) },
        row('queue', queue.map(i => ({ v: i, k: `q-${i}`, st: 'win' })), { ends: ['front', 'back'] }),
        row('order taken', order.map(i => ({ v: i, k: `o-${i}`, st: 'good' }))),
      ];
      add('init', 'An arrow means "do this one first". `unlocks` will hold where the arrows go, and `waiting` counts the arrows coming **in**.', { n }, view());
      needs.forEach(([course, first]) => { unlocks[first].push(course); waiting[course]++; });
      counted = true;
      add('count', 'Count the arrows pointing at each course. That is how many others it waits for.', { waiting: [...waiting] }, view());
      queue = range(n).filter(c => !waiting[c]);
      add('ready', queue.length ? `Courses that wait for nothing can start now: **${names(queue)}**. Put them in the queue.` : 'Every course is waiting for another one. Nobody can start.', { waiting: [...waiting], done: 0 }, view(),
        { q: 'Which courses can go in the queue first?', o: ['The ones with no arrows coming in', 'The ones with no arrows going out', 'Always course 0'], a: 0 });
      while (queue.length) {
        const c = queue.shift(), vars = () => ({ course: c, waiting: [...waiting], done: order.length });
        order.push(c);
        add('take', `Take course **${c}** from the front. That is ${order.length} done.`, vars(), view(c));
        const ready = [], still = [];
        unlocks[c].forEach(x => { waiting[x]--; (waiting[x] ? still : ready).push(x); });
        queue.push(...ready);
        if (unlocks[c].length) {
          add('unlock', `Cross out the arrows leaving ${c}. ${ready.length ? `**${names(ready)}** ${ready.length > 1 ? 'wait' : 'waits'} for nothing now, so ${ready.length > 1 ? 'they join' : 'it joins'} the queue. ` : ''}${still.length ? `${names(still)} still ${still.length > 1 ? 'have' : 'has'} to wait.` : ''}`, vars(), view(c),
            { q: `Course ${c} is done. Does that make any new course ready?`, o: ['Yes', 'Not yet'], a: ready.length ? 0 : 1 });
        }
      }
      const ok = order.length === n;
      add('ret', ok ? `All ${n} courses are done, so **True**. The order we took them in is a valid plan.` : `The queue is empty but only ${order.length} of ${n} are done. The rest wait for each other **in a circle**, so **False**.`, { done: order.length, returns: ok }, view(),
        { q: `The queue is empty and ${order.length} of ${n} courses are done. Can all be finished?`, o: ['Yes', 'No: there is a circle'], a: ok ? 0 : 1 });
      return { steps, result: ok };
    },
    spot: ['"**Must come before**", "depends on", "prerequisite"', '"Find a valid order" for tasks, builds or packages', '"Is there a **circle** (cycle)?" when arrows have a direction'],
    why: [
      ['Count and queue (this one)', 'Called **Kahn\'s algorithm**. Finds an order and spots circles at the same time.'],
      ['DFS with three colours', 'Same cost. Shorter for some people, but easier to get wrong.'],
      ['Normal sorting', 'Does not work. Most pairs have no order between them, so there is nothing to compare.'],
    ],
    cost: ['O(V + E)', 'V = courses, E = arrows. Each is handled once', 'O(V + E)', 'the lists of arrows'],
    burns: ['Reading the pair the wrong way round. On LeetCode `[a, b]` means b comes **before** a.', 'Forgetting courses with no arrows at all. They are ready from the start.', 'Returning True when the queue empties, without checking the count.'],
  },

  {
    id: 'grid-dp', group: 'Dynamic programming', title: 'Unique paths', level: 'Medium', lc: [62, 'unique-paths'],
    plain: 'A robot can only move right or down. So it can enter a square from just two places: above or from the left. The number of ways into a square is those two numbers added together. Fill the grid square by square.',
    legend: { cur: 'working out now', win: 'the two we add', good: 'finished' },
    fields: [{ id: 'rows', label: 'Rows', kind: 'int', val: '3', lo: 1, hi: 5 }, { id: 'cols', label: 'Columns', kind: 'int', val: '4', lo: 1, hi: 6 }],
    rand: () => ({ rows: ri(3, 4), cols: ri(3, 5) }),
    code: `
def unique_paths(rows, cols):
    ways = [[1] * cols for _ in range(rows)]  #@init
    for r in range(1, rows):
        for c in range(1, cols):
            above = ways[r - 1][c]            #@fill
            left = ways[r][c - 1]             #@fill
            ways[r][c] = above + left         #@fill
    return ways[-1][-1]                       #@ret`,
    run({ rows, cols }) {
      const { steps, add } = recorder(), ways = range(rows).map(() => Array(cols).fill(1));
      const view = (r, c) => {
        const st = {};
        ways.forEach((line, y) => line.forEach((_, x) => { st[`${y},${x}`] = y === 0 || x === 0 || (r !== undefined && (y < r || (y === r && x < c))) || r === rows ? 'good' : 'dim'; }));
        if (r !== undefined && r < rows) { st[`${r},${c}`] = 'cur'; st[`${r - 1},${c}`] = st[`${r},${c - 1}`] = 'win'; }
        return [{ t: 'grid', label: 'ways (how many routes reach each square)', plain: true, cells: ways.map(l => [...l]), st }];
      };
      add('init', 'Put 1 everywhere. The top row and the left column are already right: the only way there is **straight along the edge**.', { rows, cols }, view());
      for (let r = 1; r < rows; r++) {
        for (let c = 1; c < cols; c++) {
          const above = ways[r - 1][c], left = ways[r][c - 1], sum = above + left;
          const opts = [...new Set([sum, Math.max(above, left), sum + 1])].sort((a, b) => a - b);
          ways[r][c] = sum;
          add('fill', `Square (${r}, ${c}): ${above} from above + ${left} from the left = **${sum}**.`, { r, c, above, left, 'ways[r][c]': sum }, view(r, c),
            { q: `${plural(above, 'route')} from above, ${left} from the left. How many reach (${r}, ${c})?`, o: opts.map(String), a: opts.indexOf(sum) });
        }
      }
      const result = ways[rows - 1][cols - 1];
      add('ret', `The bottom-right corner holds the answer: **${plural(result, 'route')}**.`, { returns: result }, view(rows, 0));
      return { steps, result };
    },
    spot: ['A grid where you may only move **right or down**', '**Two words** compared letter by letter: put one along the top, one down the side', '"How many ways", "smallest cost" with **two things** changing'],
    why: [
      ['Fill a table (this one)', 'Each square is worked out once, from two neighbours.'],
      ['Recursion without memory', 'Walks the same squares again and again. A 15 × 15 grid already has over 40 million routes.'],
      ['One row instead of a grid', 'You only ever look one row up, so one row is enough. A good follow-up to offer.'],
    ],
    cost: ['O(rows × cols)', 'each square once', 'O(rows × cols)', 'or O(cols) if you keep one row'],
    burns: ['Not saying what one square **means** before you code. Say: "ways[r][c] is the number of routes to that square."', 'Forgetting the edges, so you read row -1. In Python that quietly reads the last row.', 'Using `[[1] * cols] * rows`. Every row is then the same list.'],
  },

  {
    id: 'trie', group: 'Tries', title: 'Word tree (trie)', level: 'Medium', lc: [208, 'implement-trie-prefix-tree'],
    plain: 'Store words letter by letter, like paths in a forest. Words that start the same way share the same path. To look something up, follow the letters. If the path runs out, it isn\'t there.',
    legend: { cur: 'this letter', win: 'path so far', good: 'a word ends here' },
    fields: [{ id: 'ops', label: 'Operations (add, find, starts)', kind: 'words', val: 'add cat, add car, add do, find ca, starts ca, find car, find dot' }],
    rand() {
      const words = shuffled(['cat', 'car', 'can', 'do', 'dog', 'dot', 'cow', 'ten', 'tea', 'to']).slice(0, 3);
      const ask = [pick(words), words[0].slice(0, 2), pick(['cab', 'cop', 'dig', 'toe'])];
      return { ops: [...words.map(w => `add ${w}`), `find ${ask[0]}`, `${pick(['find', 'starts'])} ${ask[1]}`, `${pick(['find', 'starts'])} ${ask[2]}`].join(', ') };
    },
    code: `
class Trie:
    def __init__(self):
        self.root = {}                 #@init

    def insert(self, word):
        node = self.root               #@add
        for ch in word:
            if ch not in node:         #@new
                node[ch] = {}          #@new
            node = node[ch]            #@old
        node["end"] = True             #@end

    def walk(self, text):
        node = self.root               #@walk
        for ch in text:
            if ch not in node:         #@lost
                return None            #@lost
            node = node[ch]            #@follow
        return node

    def search(self, word):
        node = self.walk(word)
        return node is not None and "end" in node  #@search

    def startsWith(self, prefix):
        return self.walk(prefix) is not None  #@prefix`,
    run({ ops }) {
      const { steps, add } = recorder(), nodes = new Map([['', false]]), result = [];
      const all = [...new Set(ops.filter(o => o[0] === 'add').flatMap(([, w]) => range(w.length + 1).map(i => w.slice(0, i))))];
      let now = -1;
      const view = at => [
        row('calls', ops.map(([op, w], j) => ({ v: `${op} ${w}`, k: `op-${j}`, st: j === now ? 'cur' : j < now ? 'dim' : '' }))),
        { t: 'trie', all: all.length ? all : [''], nodes: [...nodes].map(([id, end]) => ({ id, v: id ? id.at(-1) : 'root', end, k: `t-${id}`, st: id === at ? 'cur' : at !== undefined && at.startsWith(id) ? 'win' : end ? 'good' : '' })) },
        row('answers', result.map((v, j) => ({ v: py(v), k: `r-${j}`, st: v ? 'good' : 'bad' }))),
      ];
      add('init', 'The tree starts as one empty dict: the root.', {}, view());
      ops.forEach(([op, word], i) => {
        now = i;
        if (op === 'add') {
          add('add', `Add **${word}**. Start at the root.`, { word }, view(''));
          range(word.length).forEach(j => {
            const ch = word[j], from = word.slice(0, j), id = word.slice(0, j + 1), had = nodes.has(id);
            const ask = { q: `Is there already a \`${ch}\` ${from ? `after \`${from}\`` : 'at the start'}?`, o: ['Yes: reuse it', 'No: make a new one'], a: had ? 0 : 1 };
            if (!had) nodes.set(id, false);
            add(had ? 'old' : ['new', 'old'], had ? `There is already a **${ch}** here. **Share it** and move on.` : `No **${ch}** here yet, so make one and step into it.`, { word, ch }, view(id), ask);
          });
          nodes.set(word, true);
          add('end', `Mark this spot: a whole word, **${word}**, ends here.`, { word }, view(word));
          return;
        }
        const starts = op === 'starts';
        add('walk', starts ? `Does any word **start with** "${word}"? Follow the letters.` : `Is **${word}** a stored word? Follow the letters.`, { text: word }, view(''));
        for (let j = 0; j < word.length; j++) {
          const ch = word[j], from = word.slice(0, j), id = word.slice(0, j + 1), there = nodes.has(id);
          const ask = { q: `Can we follow \`${ch}\` ${from ? `after \`${from}\`` : 'from the root'}?`, o: ['Yes', 'No: the path runs out'], a: there ? 0 : 1 };
          if (!there) {
            result.push(false);
            add('lost', `There is no **${ch}** here. The path runs out, so the answer is **False**.`, { text: word, ch, returns: false }, view(from), ask);
            return;
          }
          add('follow', `Follow **${ch}**.`, { text: word, ch }, view(id), ask);
        }
        const ok = starts || nodes.get(word);
        result.push(ok);
        add(starts ? 'prefix' : 'search', starts ? `We got to the end of "${word}", so some word starts with it. **True.**` : ok ? `We got to the end, and a word ends here. **True.**` : `We got to the end, but **no word ends here**. "${word}" is only the start of longer words. **False.**`,
          { text: word, returns: ok }, view(word), !starts && { q: `We followed every letter of \`${word}\`. Is it a stored word?`, o: ['Yes: a word ends here', 'No: it is only the start of longer words'], a: ok ? 0 : 1 });
      });
      return { steps, result };
    },
    spot: ['"**Starts with**", autocomplete, search suggestions', 'Many words, checked letter by letter', 'Finding lots of words in a grid of letters at once'],
    why: [
      ['Trie (this one)', 'Finding words by their first letters depends only on the length of what you typed, not on how many words you stored.'],
      ['A set of words', 'Perfect for "is this exact word here?". Useless for "what starts with ca?".'],
      ['Sorted list + binary search', 'Handles prefixes too and uses less memory, but adding a word is O(n).'],
    ],
    cost: ['O(L)', 'L = length of the word, for every call', 'O(all letters)', 'less when words share a start'],
    burns: ['Forgetting the end mark. Then "ca" looks like a word just because "cat" is there.', 'Mixing up `search` and `startsWith`. Only `search` needs the end mark.', 'Using a list of 26 slots without asking if the words are only a to z.'],
  },

  {
    id: 'bits', group: 'Bit manipulation', title: 'Count the 1 bits', level: 'Easy', lc: [191, 'number-of-1-bits'],
    plain: 'Computers store numbers as rows of 0s and 1s. Look at the last one: is it a 1? Count it. Then slide the whole row one place to the right, so the next one becomes the last. Stop when only zeros are left.',
    legend: { cur: 'the last bit', good: 'a 1 we counted', dim: 'a 0 we dropped' },
    fields: [{ id: 'n', label: 'Number (0 to 255)', kind: 'int', val: '44', lo: 0, hi: 255 }],
    rand: () => ({ n: ri(9, 255) }),
    code: `
def count_ones(n):
    count = 0       #@init
    while n:
        count += n & 1  #@look
        n >>= 1     #@shift
    return count    #@ret`,
    run({ n }) {
      const { steps, add } = recorder(), dropped = [], start = n;
      let bits = range(8).map(i => ({ b: (n >> (7 - i)) & 1, id: 7 - i })), count = 0;
      const view = look => [
        arr('n', `n = ${n} in binary`, bits.map(x => x.b), Object.fromEntries(bits.map((x, i) => [i, look && i === 7 ? 'cur' : x.b ? '' : 'dim'])), {}, { heads: range(8).map(i => 2 ** (7 - i)), keys: bits.map(x => `b-${x.id}`) }),
        row('dropped off the end', dropped.map(x => ({ v: x.b, k: `b-${x.id}`, st: x.b ? 'good' : 'dim' }))),
      ];
      const parts = bits.map((x, i) => (x.b ? 2 ** (7 - i) : 0)).filter(Boolean);
      add('init', `**${n}** in binary. The small numbers on top say what each place is worth${parts.length > 1 ? `: ${parts.join(' + ')} = ${n}` : ''}.`, { n, count }, view());
      for (let round = 0; n; round++) {
        const last = n & 1;
        count += last;
        add('look', `\`n & 1\` looks at only the **last bit**. It is **${last}**, so the count ${last ? `goes up to **${count}**` : `stays at ${count}`}.`, { n, 'n & 1': last, count }, view(true));
        const opts = [...new Set([n >> 1, n - 1, n * 2])].sort((a, b) => a - b), was = n;
        n >>= 1;
        dropped.push(bits[7]);
        bits = [{ b: 0, id: `new${round}` }, ...bits.slice(0, 7)];
        add('shift', `\`n >>= 1\` slides everything one place right. The last bit falls off, and ${was} becomes **${n}**. That is the same as halving and dropping any remainder.`, { n, count }, view(),
          { q: `n is ${was}. What is it after sliding one place right?`, o: opts.map(String), a: opts.indexOf(n) });
      }
      add('ret', `Only zeros are left, so stop. ${start} has **${plural(count, 'bit')}** set to 1.`, { returns: count }, view());
      return { steps, result: count };
    },
    spot: ['The question says **binary**, **bits** or **XOR**', '"Every number appears twice **except one**", with no extra memory', 'Powers of two, on/off flags, permissions'],
    why: [
      ['Look and slide (this one)', 'Teaches the two moves you need: `& 1` reads the last bit, `>> 1` moves along.'],
      ['`n & (n - 1)`', 'Removes the lowest 1 in one go, so it only loops once per 1. The follow-up they hope you know.'],
      ['`bin(n).count("1")`', 'One line, and fine at work. Mention it, then show the bit version.'],
    ],
    cost: ['O(log n)', 'one loop per bit: 32 at most for a normal integer', 'O(1)', 'one counter'],
    burns: ['Forgetting the other key trick, **XOR**: `x ^ x` is 0, so pairs cancel out. That solves "every number twice except one".', 'Negative numbers in Python never reach 0 when you shift right, so this loop would not end.', 'Mixing up `&` (works on bits) with `and` (works on True and False).'],
  },

  {
    id: 'matrix', group: 'Math & matrix', title: 'Rotate a picture', level: 'Medium', lc: [48, 'rotate-image'],
    plain: 'Turning a square a quarter turn sounds hard, but it is two easy moves. Flip it upside down. Then swap each number with its mirror partner across the diagonal. Done.',
    legend: { cur: 'swapping now', win: 'on the diagonal, stays put', good: 'in its final place' },
    fields: [{ id: 'grid', label: 'Size of the square', kind: 'square', val: '3', lo: 2, hi: 4 }],
    rand: () => ({ grid: ri(2, 4) }),
    code: `
def rotate(grid):                      #@start
    grid.reverse()                     #@flip
    for r in range(len(grid)):
        for c in range(r):
            keep = grid[r][c]          #@swap
            grid[r][c] = grid[c][r]    #@swap
            grid[c][r] = keep          #@swap
    # nothing to return: the grid itself has changed  #@ret`,
    run({ grid }) {
      const { steps, add } = recorder(), n = grid.length, done = new Set();
      let g = grid.map(r => [...r]);
      const view = (cur = [], diag = false) => {
        const st = {};
        done.forEach(k => { st[k] = 'good'; });
        if (diag) range(n).forEach(i => { st[`${i},${i}`] = 'win'; });
        cur.forEach(k => { st[k] = 'cur'; });
        return [{ t: 'grid', plain: true, cells: g.map(r => [...r]), keys: g.map(r => r.map(v => `m-${v}`)), st }];
      };
      const corner = n * n - n + 1, corners = [...new Set([1, n, corner, n * n])];
      add('start', 'We want to turn this square a quarter turn to the right, **without a second grid**.', { size: raw(`${n} × ${n}`) }, view());
      g.reverse();
      add('flip', 'Move one: **flip it upside down**. The bottom row is now on top.', { 'grid[0]': [...g[0]] }, view(), { q: 'First we flip the square upside down. Which number lands in the top-left corner?', o: corners.map(String), a: corners.indexOf(corner) });
      const off = grid.flat().filter(v => range(n).every(i => g[i][i] !== v));
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < r; c++) {
          const a = g[r][c], b = g[c][r], opts = [b, ...off.filter(v => v !== a && v !== b).slice(0, 2)].sort((x, y) => x - y);
          g[r][c] = b;
          g[c][r] = a;
          add('swap', `Move two: swap across the diagonal. **${a}** and **${b}** trade places.`, { r, c, keep: a }, view([`${r},${c}`, `${c},${r}`], true),
            opts.length > 1 && { q: `${a} is at row ${r}, column ${c}. Which number is its mirror partner, at row ${c}, column ${r}?`, o: opts.map(String), a: opts.indexOf(b) });
          done.add(`${r},${c}`).add(`${c},${r}`);
        }
      }
      g.forEach((r, y) => r.forEach((_, x) => done.add(`${y},${x}`)));
      add('ret', 'Every pair is swapped. The picture has made a **quarter turn to the right**.', { 'grid[0]': [...g[0]] }, view());
      return { steps, result: g };
    },
    spot: ['Rotate, spiral, or "do it **in place**" on a grid', 'The hard part is **indexes**, not a clever idea', 'Draw a 3 × 3 square and number it 1 to 9. Always.'],
    why: [
      ['Flip, then swap (this one)', 'Two simple steps you can explain out loud. No extra grid.'],
      ['Copy into a new grid', 'Easiest: the value at row r, column c goes to row c, column n-1-r. Costs O(n²) memory.'],
      ['Move four corners at a time', 'Also in place, but the indexes are easy to get wrong under pressure.'],
    ],
    cost: ['O(n²)', 'each square is touched a couple of times', 'O(1)', 'one kept value'],
    burns: ['Using `range(n)` for the inner loop. Every pair is then swapped twice, which undoes it. It must be `range(r)`.', 'Turning left by accident. For a left turn, swap first and flip after.', 'Writing `grid = something`. That makes a new list and leaves the original unchanged.'],
  },

  {
    id: 'dijkstra', group: 'Advanced graphs', title: 'Fastest route (Dijkstra)', level: 'Medium', lc: [743, 'network-delay-time'],
    plain: 'A message spreads from one computer, and each link takes a different time. Always go next to the closest computer you haven\'t reached yet. Once you arrive there, that time is final, because every other way round is longer.',
    legend: { cur: 'reached now', win: 'seen, time may improve', good: 'final time', dim: 'old entry' },
    fields: [
      { id: 'times', label: 'Links (1>2:4 means 1 to 2 takes 4)', kind: 'edges', cost: true, val: '1>2:4, 1>3:1, 3>2:2, 2>4:1, 3>5:6, 4>5:2, 4>6:5, 5>6:1' },
      { id: 'n', label: 'Computers', kind: 'int', val: '6', lo: 2, hi: 6 },
      { id: 'start', label: 'Start', kind: 'int', val: '1', lo: 1, hi: 6 },
    ],
    check({ times, n, start }) {
      if (start > n || times.some(([a, b]) => a < 1 || b < 1 || Math.max(a, b) > n)) throw Error(`With ${n} computers, use numbers from 1 to ${n}.`);
    },
    rand() {
      const n = ri(5, 6), es = new Map();
      for (let j = 2; j <= n; j++) es.set(`${ri(Math.max(1, j - 2), j - 1)}>${j}`, ri(1, 9));
      for (let x = 0; x < 3; x++) { const [a, b] = uniqueInts(2, 1, n).sort((p, q) => p - q); es.set(`${a}>${b}`, ri(1, 9)); }
      return { times: [...es].map(([k, c]) => `${k}:${c}`).join(', '), n, start: 1 };
    },
    code: `
import heapq

def network_delay(times, n, start):
    links = {i: [] for i in range(1, n + 1)}  #@init
    for a, b, cost in times:                  #@init
        links[a].append((b, cost))            #@init

    final = {}                                #@init
    heap = [(0, start)]                       #@init
    while heap:
        time, node = heapq.heappop(heap)      #@pop
        if node in final:                     #@old
            continue                          #@old
        final[node] = time                    #@pop
        for nxt, cost in links[node]:         #@push
            if nxt not in final:              #@push
                total = time + cost           #@push
                heapq.heappush(heap, (total, nxt))  #@push

    if len(final) < n:                        #@ret
        return -1                             #@ret
    return max(final.values())                #@ret`,
    run({ times, n, start }) {
      const { steps, add } = recorder(), final = new Map();
      let heap = [{ t: 0, node: start, id: 0 }], ids = 1;
      const best = i => Math.min(...heap.filter(h => h.node === i).map(h => h.t));
      const sorted = () => [...heap].sort((a, b) => a.t - b.t || a.node - b.node || a.id - b.id);
      const view = (cur, looking) => [
        { t: 'graph', nodes: range(n).map(j => j + 1).map(i => ({ v: i, k: `n-${i}`, st: i === cur ? 'cur' : final.has(i) ? 'good' : best(i) < Infinity ? 'win' : '', sub: final.has(i) ? `time ${final.get(i)}` : best(i) < Infinity ? `${best(i)}?` : '' })),
          edges: times.map(([from, to, w]) => ({ from, to, w, st: looking && from === cur ? 'cur' : final.has(from) && final.has(to) ? 'dim' : '' })) },
        row('heap (smallest time comes out first)', sorted().map(h => ({ v: `${h.t} → ${h.node}`, k: `h-${h.id}`, st: final.has(h.node) ? 'dim' : 'win' }))),
      ];
      const vars = x => ({ ...x, final: raw(`{${[...final].map(([k, v]) => `${k}: ${v}`).join(', ')}}`) });
      add('init', `Start at **${start}**, which takes 0. The heap always hands us the smallest time.`, vars({ start }), view());
      while (heap.length) {
        const [top, ...rest] = sorted(), { t: time, node } = top;
        const opts = [...new Map(sorted().map(h => [`${h.t} → ${h.node}`, h])).keys()].slice(0, 3);
        const ask = opts.length > 1 && { q: 'Which one comes out of the heap next?', o: [...opts].sort((a, b) => a.split(' ')[2] - b.split(' ')[2]), a: 0 };
        if (ask) ask.a = ask.o.indexOf(opts[0]);
        heap = rest;
        if (final.has(node)) {
          add('old', `Out comes ${time} → ${node}, but ${node} already has a faster time (${final.get(node)}). This is an **old entry**, so ignore it.`, vars({ time, node }), view(), ask);
          continue;
        }
        final.set(node, time);
        add('pop', `The smallest is **${time} → ${node}**. Nothing else can reach ${node} faster, so its time is **final**.`, vars({ time, node }), view(node), ask);
        const next = times.filter(e => e[0] === node && !final.has(e[1]));
        if (!next.length) continue;
        const notes = next.map(([, b, c]) => { const old = best(b), now = time + c; heap.push({ t: now, node: b, id: ids++ }); return `${b} in ${time} + ${c} = **${now}**${old < Infinity ? (now < old ? ` (better than ${old})` : ` (not better than ${old})`) : ''}`; });
        add('push', `From ${node} we can reach ${notes.join(', and ')}.`, vars({ time, node }), view(node, true));
      }
      const ok = final.size === n, result = ok ? Math.max(...final.values()) : -1;
      add('ret', ok ? `Everyone has the message. The last one got it at time **${result}**.` : `The heap is empty, but only ${final.size} of ${n} were reached. Return **-1**.`, vars({ returns: result }), view());
      return { steps, result };
    },
    spot: ['**Cheapest** or **fastest** route, and every step has a **different cost**', 'Maps, networks, flight prices', 'BFS would work, except the steps are not equal'],
    why: [
      ['Dijkstra with a heap (this one)', 'Always finishes the closest place next, so each time is final the moment you arrive.'],
      ['BFS', 'Only right when every step costs the same. It counts steps, not cost.'],
      ['Bellman-Ford', 'Slower, but works when some costs are **negative**. Dijkstra doesn\'t.'],
    ],
    cost: ['O(E log E)', 'E = links. Each one goes through the heap at most once', 'O(V + E)', 'links, times and the heap'],
    burns: ['Forgetting to skip old entries. The same place can be in the heap several times.', 'Putting `(node, time)` in the heap. The time must come first, because that is what the heap compares.', 'Using it with negative costs.'],
  },
];
const DFS_ORDER = { preorder: ['add', 'left', 'right'], inorder: ['left', 'add', 'right'], postorder: ['left', 'right', 'add'] };

if (typeof module !== 'undefined') module.exports = { ALGOS, parseInput, codeOf, splitCode };
