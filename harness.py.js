/* The Python side of "Write your own": runs the user's code line by line and records what every variable holds. */
const HARNESS = String.raw`
import sys, json, traceback
from collections import deque
from browser import window

FILE = '<mine>'

class Stop(BaseException):
    pass

class ListNode:
    def __init__(self, val=0, next=None):
        self.val, self.next = val, next
    def __repr__(self):
        return 'node ' + str(self.val)

class TreeNode:
    def __init__(self, val=0, left=None, right=None):
        self.val, self.left, self.right = val, left, right
    def __repr__(self):
        return 'node ' + str(self.val)

def make_list(values):
    head = None
    for v in reversed(values):
        head = ListNode(v, head)
    return head

def make_tree(values):
    if not values or values[0] is None:
        return None
    root = TreeNode(values[0])
    queue, i = deque([root]), 1
    while queue and i < len(values):
        node = queue.popleft()
        for side in ('left', 'right'):
            if i < len(values):
                if values[i] is not None:
                    child = TreeNode(values[i])
                    setattr(node, side, child)
                    queue.append(child)
                i += 1
    return root

def run_ops(obj, text):
    names, out = {'add': 'insert', 'find': 'search', 'starts': 'startsWith'}, []
    for part in text.split(','):
        op, *args = part.split()
        got = getattr(obj, names.get(op, op))(*[int(a) if a.isdigit() else a for a in args])
        if op not in ('put', 'add'):
            out.append(got)
    return out

def changed(fn, grid):
    got = fn(grid)
    return grid if got is None else got

def is_list_node(v):
    return hasattr(v, 'val') and hasattr(v, 'next')

def is_tree_node(v):
    return hasattr(v, 'val') and hasattr(v, 'left') and hasattr(v, 'right')

class Out:
    def __init__(self):
        self.text = ''
    def write(self, s):
        self.text += str(s)
    def flush(self):
        pass

class Recorder:
    def __init__(self, limit, record):
        self.limit, self.record, self.count = limit, record, 0
        self.events, self.ids, self.keep = [], {}, []

    def node_id(self, v):
        if id(v) not in self.ids:
            self.ids[id(v)] = len(self.ids)
            self.keep.append(v)
        return self.ids[id(v)]

    def enc(self, v, nodes, depth=0):
        if v is None or isinstance(v, (bool, float)):
            return {'t': 'num', 'r': repr(v)}
        if isinstance(v, int):
            return {'t': 'num', 'r': repr(v), 'v': int(v)}
        if isinstance(v, str):
            return {'t': 'str', 'r': repr(v)[:70], 'v': v[:60]}
        if is_list_node(v) or is_tree_node(v):
            todo = [v]
            while todo and len(nodes) < 40:
                n = todo.pop(0)
                i = self.node_id(n)
                if i in nodes:
                    continue
                links = {}
                for side in ('next', 'left', 'right'):
                    to = getattr(n, side, None)
                    if to is not None:
                        links[side] = self.node_id(to)
                        todo.append(to)
                nodes[i] = {'val': str(n.val), 'tree': is_tree_node(v), 'links': links}
            return {'t': 'node', 'r': 'node ' + str(v.val), 'id': self.node_id(v)}
        try:
            r = repr(v)[:90]
        except Exception:
            r = type(v).__name__
        if depth < 3:
            if isinstance(v, (list, tuple, deque)):
                return {'t': 'list', 'k': type(v).__name__, 'r': r, 'n': len(v), 'items': [self.enc(x, nodes, depth + 1) for x in list(v)[:40]]}
            if isinstance(v, (set, frozenset)):
                return {'t': 'set', 'r': r, 'n': len(v), 'items': [self.enc(x, nodes, depth + 1) for x in list(v)[:40]]}
            if isinstance(v, dict):
                return {'t': 'dict', 'r': r, 'n': len(v), 'items': [[self.enc(k, nodes, depth + 1), self.enc(x, nodes, depth + 1)] for k, x in list(v.items())[:40]]}
        return {'t': 'obj', 'r': r}

    def variables(self, frame, nodes):
        out = {}
        for name, v in list(frame.f_locals.items()):
            kind = type(v).__name__
            if name.startswith('_') or name in HELPERS or kind in ('module', 'type', 'function', 'method', 'builtin_function_or_method') or isinstance(v, type):
                continue
            if name == 'self':
                for k, x in list(getattr(v, '__dict__', {}).items()):
                    if not callable(x):
                        out['self.' + k] = self.enc(x, nodes)
                continue
            if callable(v) and not isinstance(v, (list, dict, set)):
                continue
            out[name] = self.enc(v, nodes)
        return out

    def trace(self, frame, event, arg):
        code = frame.f_code
        if code.co_filename != FILE or (code.co_name.startswith('<') and code.co_name != '<module>'):
            return None
        self.count += 1
        if self.count > self.limit:
            raise Stop()
        if self.record and event in ('line', 'call', 'return'):
            nodes, frames, f = {}, [], frame
            while f is not None and len(frames) < 14:
                c = f.f_code
                if c.co_filename == FILE and (c.co_name == '<module>' or not c.co_name.startswith('<')):
                    frames.append({'name': c.co_name, 'line': f.f_lineno, 'vars': self.variables(f, nodes)})
                f = f.f_back
            e = {'e': event, 'line': frame.f_lineno, 'frames': frames, 'out': len(sys.stdout.text)}
            if event == 'return':
                e['ret'] = self.enc(arg, nodes)
            e['nodes'] = nodes
            self.events.append(e)
        return True

def tracer(rec):
    # a plain function: this Python does not accept a method here
    def trace(frame, event, arg):
        return trace if rec.trace(frame, event, arg) else None
    return trace

HELPERS = {'ListNode': ListNode, 'TreeNode': TreeNode, 'make_list': make_list, 'make_tree': make_tree, 'run_ops': run_ops, 'changed': changed}

def plain(v, depth=0):
    if v is None or isinstance(v, (bool, int, str)):
        return v
    if is_list_node(v):
        out = []
        while v is not None and len(out) < 50:
            out.append(v.val)
            v = v.next
        return out
    if isinstance(v, (list, tuple, deque)) and depth < 5:
        return [plain(x, depth + 1) for x in v]
    if isinstance(v, float) and v == int(v):
        return int(v)
    return repr(v)

def explain(e):
    line = getattr(e, 'lineno', None) if isinstance(e, SyntaxError) else None
    if line is None:
        for t in traceback.extract_tb(e.__traceback__):
            if t.filename == FILE:
                line = t.lineno
    text = str(getattr(e, 'msg', '') or e) if isinstance(e, SyntaxError) else str(e)
    return {'type': type(e).__name__, 'text': text, 'line': line}

def alias(ns, name):
    # accept LeetCode's "class Solution", or a function with another name if it is the only one
    if not name or name in ns:
        return
    if 'Solution' in ns:
        made = ns['Solution']()
        found = [k for k in vars(ns['Solution']) if not k.startswith('_')]
        if found:
            ns[name] = getattr(made, found[0])
        return
    mine = [k for k, v in ns.items() if type(v).__name__ == 'function' and k not in HELPERS and not k.startswith('_')]
    if len(mine) == 1:
        ns[name] = ns[mine[0]]

def fresh():
    return dict(HELPERS, __name__='__main__')

def watch(job):
    rec, old, out = Recorder(job['limit'], True), sys.stdout, Out()
    sys.stdout, answer = out, {'error': None, 'stopped': False}
    try:
        ns = fresh()
        code = compile(job['code'], FILE, 'exec')
        call = compile('\n' * job['callAt'] + 'result = ' + job['call'], FILE, 'exec') if job['call'] else None
        sys.settrace(tracer(rec))
        exec(code, ns)
        if call:
            alias(ns, job['name'])
            exec(call, ns)
    except Stop:
        answer['stopped'] = True
    except BaseException as e:
        sys.settrace(None)
        answer['error'] = explain(e)
    finally:
        sys.settrace(None)
        sys.stdout = old
    answer['events'], answer['out'] = rec.events, out.text
    return answer

def check(job):
    results, old = [], sys.stdout
    for call in job['calls']:
        rec = Recorder(job['limit'], False)
        sys.stdout = Out()
        try:
            ns = fresh()
            code = compile(job['code'], FILE, 'exec')
            sys.settrace(tracer(rec))
            exec(code, ns)
            alias(ns, job['name'])
            got = eval(call, ns)
            sys.settrace(None)
            results.append({'got': plain(got)})
        except Stop:
            results.append({'stopped': True})
        except BaseException as e:
            sys.settrace(None)
            results.append({'error': explain(e)})
        finally:
            sys.settrace(None)
            sys.stdout = old
    return {'results': results}

job = json.loads(window.PY_JOB)
window.PY_ANSWER = json.dumps(watch(job) if job['mode'] == 'watch' else check(job))
`;
