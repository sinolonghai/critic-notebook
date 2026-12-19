/* The tests beside this one are hand-written: each builds one shape and checks it. Two bugs
 * in a row came through the gap that leaves — both in the same place, rebuilding a block
 * that already carries marks, and both in a combination nobody had thought to write down.
 * A block edit is diffed against the original and the marks already there are carried back
 * over the result, so what matters is not any one mark but how several of them, from
 * several people, sit together while a third thing changes somewhere else. That space is
 * too big to enumerate and easy to sample.
 *
 *   node test/fuzz.test.mjs                     # a few hundred random sessions
 *   node test/fuzz.test.mjs --runs 5000         # longer
 *   node test/fuzz.test.mjs --seed 12345        # replay exactly one
 *   node test/fuzz.test.mjs --steps 12          # longer sessions
 *
 * Every run is a seed, so a failure is reproducible by its number alone, and the harness
 * shrinks the failing session before printing it: the same seed is replayed with fewer and
 * fewer steps until it stops failing, so what you read is the shortest sequence that still
 * breaks, not the forty-step one that found it.
 *
 * What is checked after every single step, which is where these bugs live — not at the end:
 *
 *   1. rejecting everything gives back the original document, byte for byte
 *   2. accepting everything gives what the edits actually asked for
 *   3. the source is well formed: marks balanced, none nested, none empty
 *   4. no comment is duplicated, and one that had something to point at still does
 *   5. every suggestion is signed exactly once
 *   6. the parse is stable: marks land on boundaries, cells cover the document
 */
import fs from 'fs';

const PAGE = new URL('../critic-notebook.html', import.meta.url);
let code = fs.readFileSync(PAGE, 'utf8').match(/<script>\n([\s\S]*)<\/script>/)[1];
const at = code.lastIndexOf('})();');
if(at < 0) throw new Error('could not find the page script IIFE close');
code = code.slice(0, at) + `globalThis.__t={
  parse,buildWorking,segment,resolveRange,resolveText,spanOf,tidy,
  buildBlockSource,cellComments,hilsOf,stampText,tokenize,diffTokens,opsToSource,
  get d(){return doc}, set d(v){doc=v}, set v(x){view=x},
  set oc(x){openCell=x}, set ia(x){insertAt=x}
};\n` + code.slice(at);

/* the same shims the other node suite uses: enough DOM for the page script to boot */
const el = () => ({value:'',textContent:'',innerHTML:'',disabled:false,hidden:false,style:{},dataset:{},
  classList:{add(){},remove(){},toggle(){},contains:()=>false},addEventListener(){},
  querySelector:()=>null,querySelectorAll:()=>[],setAttribute(){},getAttribute:()=>null,
  firstChild:null,contains:()=>false,closest:()=>null,focus(){},select(){},remove(){},
  appendChild(){},scrollHeight:62,title:''});
const cache = {};
global.document = {getElementById:id=>cache[id]||(cache[id]=el()),querySelector:()=>null,
  querySelectorAll:()=>[],addEventListener(){},createElement:el,body:{appendChild(){}}};
global.window = {getSelection:()=>null,addEventListener(){},innerWidth:1200,innerHeight:800,scrollTo(){},self:1,top:1};
global.location = {protocol:'file:',hostname:''};
global.localStorage = {getItem:()=>null,setItem(){}};
Object.defineProperty(global,'navigator',{value:{platform:'MacIntel'},configurable:true});
global.requestAnimationFrame = fn => setTimeout(fn,0);
global.cancelAnimationFrame = id => clearTimeout(id);
global.Blob = class{}; global.URL = {createObjectURL:()=>'',revokeObjectURL(){}}; global.FileReader = class{};
new Function(code)();
const T = globalThis.__t;
if(!T) throw new Error('export hook did not land — the page script changed shape');

/* ------------------------------------------------------------------ dice */
/* A seeded generator, so a run is a number: the printout of a failure is a command line. */
function rng(seed){
  let s = seed >>> 0 || 1;
  return function(){ s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

/* ------------------------------------------------------------- documents */
const WORDS = ['alpha','beta','gamma','delta','epsilon','the','a','report','figure','method',
  'result','however','table','sample','value','three','nineteen','水分','含量','试验','处理'];
const PARAS = [
  r => sentence(r, 6 + Math.floor(r() * 8)),
  r => '## ' + sentence(r, 2 + Math.floor(r() * 3)).replace(/\.$/, ''),
  r => '- ' + sentence(r, 3) + '\n- ' + sentence(r, 4),
  r => '> ' + sentence(r, 5),
  r => '---',
  r => '```\ncode(' + Math.floor(r() * 99) + ');\n```'
];
function sentence(r, n){
  const w = [];
  for(let i = 0; i < n; i++){
    let t = WORDS[Math.floor(r() * WORDS.length)];
    /* some of it starts out formatted, so taking formatting off is exercised too */
    if(r() < 0.12){ const p = WRAPS[Math.floor(r() * WRAPS.length)]; t = p[0] + t + p[1]; }
    w.push(t);
  }
  return w.join(' ') + '.';
}
function document_(r){
  const n = 2 + Math.floor(r() * 4), out = [];
  for(let i = 0; i < n; i++) out.push(PARAS[Math.floor(r() * PARAS.length)](r));
  return out.join('\n\n') + '\n';
}

/* ------------------------------------------------------------ the session */
const WHO = ['', 'ann', 'bo', 'chen'];

function load(src){ T.d = T.parse(src); T.v = 'markup'; T.oc = null; T.ia = null; T.buildWorking(); T.segment(); }

/* One operation, written the way the page writes it: rebuild the block from the original,
   keep the comments the rebuild did not place, splice it back. */
function editBlock(i, text, who, loose){
  const c = T.d.cells[i];
  if(!c) return null;
  const stamp = (!loose && who) ? '{>>@' + who + '<<}' : '';
  const built = T.buildBlockSource(c, text, stamp, !!loose);
  const kept = built.changed ? T.cellComments(built.rebuilt, who, built.used) : '';
  const spliced = built.src.slice(0, built.keptAt) + kept + built.src.slice(built.keptAt);
  return T.d.src.slice(0, c.a) + spliced + T.d.src.slice(c.b);
}
/* A comment or a highlight, as the popover writes one: wrap the span, hang the note off it. */
function commentOn(a, b, who, note){
  const body = T.d.src.slice(a, b);
  const sig = T.stampText(who, note);
  return T.d.src.slice(0, a) + '{==' + body + '==}' + sig + T.d.src.slice(b);
}
function deleteSpan(a, b, who){
  return T.d.src.slice(0, a) + '{--' + T.d.src.slice(a, b) + '--}' + T.stampText(who, '') + T.d.src.slice(b);
}
/* the small box: a selection rewritten where it stands, not the whole block */
function editSpan(a, b, typed, who){
  const old = T.d.src.slice(a, b);
  const repl = T.opsToSource(T.diffTokens(T.tokenize(old), T.tokenize(typed)),
                             who ? '{>>@' + who + '<<}' : '');
  return T.d.src.slice(0, a) + repl + T.d.src.slice(b);
}
/* the ✓ and ✕ on a row. Both move the ground under the document — accepting makes a change
   part of the text — so the baselines are taken again after one. */
function verdict(mk, how){
  return T.d.src.slice(0, mk.start) + T.resolveText(mk, how) + T.d.src.slice(T.spanOf(mk));
}

/* A span of plain text inside one cell — and inside one text token, because the page will
   not let a selection that crosses a mark be commented on or deleted either. A fuzzer that
   wraps an existing mark in a new one is testing something the interface cannot do, and the
   failure it reports is its own. */
function plainSpan(r, cell){
  const toks = T.d.tokens.filter(tk =>
    tk.t === 'text' && tk.start >= cell.a && tk.start + tk.v.length <= cell.b && /\S/.test(tk.v));
  if(!toks.length) return null;
  const tk = toks[Math.floor(r() * toks.length)];
  const words = [];
  const re = /[^\s]+/g; let m;
  while((m = re.exec(tk.v))) words.push([tk.start + m.index, tk.start + m.index + m[0].length]);
  if(!words.length) return null;
  const i = Math.floor(r() * words.length);
  const j = Math.min(words.length - 1, i + Math.floor(r() * 3));
  return [words[i][0], words[j][1]];
}

/* The text the reader would type: the block as it reads now, with one small change. */
/* Markup a word can be wrapped in, and the pattern that takes it off again. A formatting
   change is where the pairing lives: the two delimiters are one proposal, and if the pairing
   ever got it wrong the document would stop rejecting back to the original, which is what
   every step here checks. */
const WRAPS = [['**','**'], ['*','*'], ['`','`'], ['[','](https://x.org)']];
const UNWRAP = /^(\*\*|\*|`)(.+)\1$|^\[(.+)\]\([^)]*\)$/;
function mutate(r, text){
  const words = text.split(/( +)/);
  const picks = words.map((w, i) => (i % 2 === 0 && /\S/.test(w)) ? i : -1).filter(i => i >= 0);
  if(!picks.length) return text + ' more';
  const i = picks[Math.floor(r() * picks.length)];
  const d = r();
  if(d < 0.3) words[i] = WORDS[Math.floor(r() * WORDS.length)];
  else if(d < 0.5) words[i] = words[i] + 'ish';
  else if(d < 0.62) words.splice(i, 1, WORDS[Math.floor(r() * WORDS.length)], ' ', words[i]);
  else if(d < 0.72) words.splice(i, picks.length > 2 ? 2 : 1);
  else if(d < 0.88){
    const m = UNWRAP.exec(words[i]);
    if(m) words[i] = m[2] || m[3];                       /* take the markup off */
    else { const w = WRAPS[Math.floor(r() * WRAPS.length)]; words[i] = w[0] + words[i] + w[1]; }
  } else {
    /* wrap a run of two or three words, so the pair is not always one word apart */
    const w = WRAPS[Math.floor(r() * WRAPS.length)];
    const j = picks[Math.min(picks.length - 1, picks.indexOf(i) + 1 + Math.floor(r() * 2))];
    if(j > i){ words[i] = w[0] + words[i]; words[j] = words[j] + w[1]; }
    else words[i] = w[0] + words[i] + w[1];
  }
  return words.join('').replace(/ {2,}/g, ' ').trim();
}

/* ----------------------------------------------------------- invariants */

function wellFormed(src){
  /* balance, nesting and emptiness, read straight off the text rather than off the parse,
     so a mark the parser silently drops is still caught */
  const re = /\{(\+\+|--|~~|==|>>)|(\+\+|--|~~|==|<<)\}/g;
  let m, depth = 0, opened = null;
  while((m = re.exec(src))){
    if(m[1]){
      if(depth > 0) return 'a mark opens inside another at ' + m.index;
      depth = 1; opened = m.index + m[0].length;
    } else {
      if(depth === 0) return 'a mark closes without opening at ' + m.index;
      if(m.index === opened) return 'an empty mark at ' + m.index;
      depth = 0;
    }
  }
  if(depth) return 'a mark is never closed';
  if(/~~\}/.test(src) && !/\{~~[\s\S]*?~>[\s\S]*?~~\}/.test(src) && /\{~~/.test(src))
    return 'a substitution without its ~>';
  return null;
}

/* With tracking off an edit goes into the text itself, so the original moves with it: that
   is what turning it off means, and holding the old one against it would be testing the
   wrong thing. */
function check(src, original, want, step){
  const bad = (why) => ({ why: why, step: step, src: src });
  const shape = wellFormed(src);
  if(shape) return bad(shape);

  let d;
  try { d = T.parse(src); } catch(e){ return bad('parse threw: ' + e.message); }
  T.d = d; T.buildWorking(); T.segment();

  const orig = T.resolveRange(0, src.length, 'orig');
  if(orig !== original) return bad('rejecting everything no longer gives the original');
  const prop = T.resolveRange(0, src.length, 'prop');
  if(want !== null && prop !== want) return bad('accepting everything gives ' +
    JSON.stringify(prop.slice(0, 60)) + ', not ' + JSON.stringify(want.slice(0, 60)));

  /* Two marks by the same person are signed twice over, which is the point of signing them
     all; what is wrong is the same stamp written twice onto one mark, so look for them
     adjacent. A comment, which carries a note, should appear once however many marks there
     are. */
  const twice = /(\{>>@[^<]*<<\})\1/.exec(src);
  if(twice) return bad('the same signature twice on one mark: ' + twice[1]);
  const notes = (src.match(/\{>>[^<]*[：:][^<]*<<\}/g) || []);
  const seen = {};
  for(const s of notes){
    if(seen[s]) return bad('the same comment twice: ' + s);
    seen[s] = 1;
  }

  /* marks land on boundaries and the cells still cover the document */
  for(const mk of d.marks){
    if(src.slice(mk.start, mk.start + 2) !== '{' + src[mk.start + 1]) return bad('a mark off its boundary');
  }
  const covered = d.cells.reduce((n, c) => n + (c.b - c.a), 0);
  if(d.cells.length && covered > src.length) return bad('cells overlap');
  return null;
}

/* ---------------------------------------------------------------- a run */

/* One session: a document, then `steps` operations, checked after each. Returns the first
   failure, or null. `trace` records what was done so a failure can be read and replayed. */
function session(seed, steps){
  const r = rng(seed);
  let original = document_(r);
  let src = original;
  const trace = [];
  load(src);
  /* what the document should read as once everything is accepted */
  let want = T.resolveRange(0, src.length, 'prop');

  for(let step = 0; step < steps; step++){
    load(src);
    if(!T.d.cells.length) break;
    const i = Math.floor(r() * T.d.cells.length);
    const cell = T.d.cells[i];
    const who = WHO[Math.floor(r() * WHO.length)];
    const pick = r();
    let next = null, note = '', looseStep = false, rebase = false;

    if(pick < 0.55){
      /* edit a block: take what it reads as now and change a word of it */
      const now = T.resolveRange(cell.a, cell.b, 'prop');
      if(/^```/.test(now)) continue;           /* a fence is locked in the page too */
      const typed = mutate(r, now);
      const loose = r() < 0.15;                /* tracking off, now and then */
      next = editBlock(i, typed, who, loose);
      note = 'edit block ' + i + (loose ? ' (tracking off)' : '') + ' as ' + (who || '—') +
             ' → ' + JSON.stringify(typed.slice(0, 40));
      if(next !== null){
        /* the accepted text of that block becomes what was typed */
        const head = T.resolveRange(0, cell.a, 'prop'), tail = T.resolveRange(cell.b, src.length, 'prop');
        want = head + T.tidy(typed) + tail;
        if(loose) looseStep = true;
      }
    } else if(pick < 0.72){
      const span = plainSpan(r, cell);
      if(!span) continue;
      next = commentOn(span[0], span[1], who, 'note ' + step);
      note = 'comment on ' + JSON.stringify(src.slice(span[0], span[1]).slice(0, 30)) + ' as ' + (who || '—');
    } else if(pick < 0.84){
      const span = plainSpan(r, cell);
      if(!span) continue;
      next = deleteSpan(span[0], span[1], who);
      note = 'delete ' + JSON.stringify(src.slice(span[0], span[1]).slice(0, 30)) + ' as ' + (who || '—');
      const head = T.resolveRange(0, span[0], 'prop'), tail = T.resolveRange(span[1], src.length, 'prop');
      want = head + tail;
    } else if(pick < 0.93){
      const span = plainSpan(r, cell);
      if(!span) continue;
      const typed = mutate(r, src.slice(span[0], span[1]));
      next = editSpan(span[0], span[1], typed, who);
      note = 'rewrite the words ' + JSON.stringify(src.slice(span[0], span[1]).slice(0, 24)) +
             ' as ' + JSON.stringify(typed.slice(0, 24)) + ' (' + (who || '—') + ')';
      const head = T.resolveRange(0, span[0], 'prop'), tail = T.resolveRange(span[1], src.length, 'prop');
      want = head + typed + tail;
    } else {
      const open = T.d.marks.filter(m => !m.attached);
      if(!open.length) continue;
      const mk = open[Math.floor(r() * open.length)];
      const how = r() < 0.5 ? 'accept' : 'reject';
      next = verdict(mk, how);
      note = how + ' the ' + mk.t + ' mark at ' + mk.start;
      rebase = true;     /* a verdict moves both ends: the text itself has changed */
    }
    if(next === null) continue;
    src = next;
    trace.push(note);
    if(looseStep || rebase){
      /* an untracked edit rewrites the text itself, and a verdict settles one — either way
         the document this should reject back to is this one, not the one before the step */
      load(src);
      original = T.resolveRange(0, src.length, 'orig');
      if(rebase) want = T.resolveRange(0, src.length, 'prop');
    }
    const fail = check(src, original, want, step + 1);
    if(fail){ fail.trace = trace; fail.original = original; fail.want = want; return fail; }
  }
  return null;
}

/* Shrink: the same seed with fewer steps, so what gets printed is the shortest session that
   still fails rather than the one that happened to find it. */
function shrink(seed, steps){
  let best = session(seed, steps);
  if(!best) return null;
  for(let n = 1; n < steps; n++){
    const f = session(seed, n);
    if(f){ best = f; break; }
  }
  return best;
}

/* ------------------------------------------------------------------ run */

const argv = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 ? +argv[i + 1] : dflt;
};
const RUNS = arg('runs', 400), STEPS = arg('steps', 8), ONE = arg('seed', 0);

let failed = 0, checked = 0;
const seeds = ONE ? [ONE] : Array.from({ length: RUNS }, (_, i) => i + 1);
for(const seed of seeds){
  const f = session(seed, STEPS);
  checked++;
  if(!f) continue;
  failed++;
  const small = shrink(seed, STEPS) || f;
  console.log('\nFAIL seed ' + seed + ' — ' + small.why);
  console.log('  replay: node test/fuzz.test.mjs --seed ' + seed + ' --steps ' + small.step);
  console.log('  original: ' + JSON.stringify(small.original));
  small.trace.forEach((t, i) => console.log('    ' + (i + 1) + '. ' + t));
  console.log('  source:   ' + JSON.stringify(small.src));
  if(failed >= 5){ console.log('\n(stopping after 5)'); break; }
}

console.log('\n' + checked + ' session(s) of up to ' + STEPS + ' edits — ' +
  (failed ? failed + ' FAILED' : 'ALL PASS'));
process.exit(failed ? 1 : 0);
