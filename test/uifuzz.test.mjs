/* The fuzzer beside this one drives the functions; this one drives the page. The difference
 * matters, because half of what a reviewer does is not a function call: an editor is opened
 * and holds a draft taken from the document as it was, a popover acts on a selection, a row
 * button settles a mark, a view changes, something is undone — and any of those can move the
 * ground under an editor that is still open. A bug there loses work that was already
 * recorded, which is the worst kind this tool has.
 *
 *   node test/uifuzz.test.mjs                  # a handful of sessions
 *   node test/uifuzz.test.mjs --runs 40        # longer
 *   node test/uifuzz.test.mjs --seed 7         # replay one
 *   node test/uifuzz.test.mjs --steps 14 --show # watch what it is doing
 *
 * It needs the browser the other browser suite needs, and skips with a note when there is
 * none. Every step is checked the same way: the document must still reject back to the
 * original byte for byte, the marks must be well formed, and nothing already recorded may
 * quietly disappear — the count of suggestions only moves when a step is meant to move it.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PAGE = path.join(HERE, '..', 'critic-notebook.html');

const PW = process.env.CN_PLAYWRIGHT;
let chromium = null;
try { ({ chromium } = await import(PW ? PW + '/index.mjs' : 'playwright')); }
catch { console.log('playwright is not installed, so the page was not fuzzed.'); process.exit(0); }

/* the page with a hook on the inside, the same trick the other suites use */
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-uifuzz-'));
const src = fs.readFileSync(PAGE, 'utf8');
const at = src.lastIndexOf('})();');
if(at < 0) throw new Error('could not find the page script IIFE close');
const hook = `window.__F={
  src:function(){ return doc.src; },
  orig:function(){ return resolveRange(0, doc.src.length, 'orig'); },
  prop:function(){ return resolveRange(0, doc.src.length, 'prop'); },
  open:function(){ return doc.marks.filter(function(m){ return !m.attached; }).length; },
  cells:function(){ return doc.cells.length; },
  editing:function(){ return openCell; },
  paste:function(t){ openDoc(t, 'fuzz.md', null, '', 'fuzz'); }
};`;
const file = path.join(TMP, 'page.html');
fs.writeFileSync(file, src.slice(0, at) + hook + '\n' + src.slice(at));

/* ------------------------------------------------------------------ dice */
function rng(seed){
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const WORDS = ['alpha','beta','gamma','delta','epsilon','report','figure','method','result',
  'however','table','sample','value','three','nineteen','水分','含量','试验'];
const sentence = (r, n) => Array.from({length:n}, () => WORDS[Math.floor(r()*WORDS.length)]).join(' ') + '.';
function document_(r){
  const out = [];
  for(let i = 0, n = 2 + Math.floor(r()*3); i < n; i++){
    const k = r();
    out.push(k < 0.6 ? sentence(r, 6 + Math.floor(r()*6))
           : k < 0.8 ? '## ' + sentence(r, 3).replace(/\.$/, '')
           : '- ' + sentence(r, 3) + '\n- ' + sentence(r, 3));
  }
  return out.join('\n\n') + '\n';
}

/* --------------------------------------------------------------- checks */
function wellFormed(s){
  const re = /\{(\+\+|--|~~|==|>>)|(\+\+|--|~~|==|<<)\}/g;
  let m, depth = 0, opened = -1;
  while((m = re.exec(s))){
    if(m[1]){
      if(depth) return 'a mark opens inside another at ' + m.index;
      depth = 1; opened = m.index + m[0].length;
    } else {
      if(!depth) return 'a mark closes without opening at ' + m.index;
      if(m.index === opened) return 'an empty mark at ' + m.index;
      depth = 0;
    }
  }
  return depth ? 'a mark is never closed' : null;
}

/* ---------------------------------------------------------------- a run */
let fails = 0, ran = 0;
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? +argv[i+1] : d; };
const SHOW = argv.includes('--show');
const RUNS = arg('runs', 8), STEPS = arg('steps', 12), ONE = arg('seed', 0);

const browser = await chromium.launch(process.env.CN_CHROME ? { executablePath: process.env.CN_CHROME } : {});

async function session(seed){
  const r = rng(seed);
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto('file://' + file); await p.waitForTimeout(700);
  const gone = await p.$('.veil[data-draft] [data-x="drop"]'); if(gone) await gone.click();

  const start = document_(r);
  await p.evaluate(t => window.__F.paste(t), start);
  await p.waitForTimeout(400);
  await p.fill('#author', ['hai','ann','bo'][Math.floor(r()*3)]);

  let original = start, trace = [], marks = await p.evaluate(() => window.__F.open());
  let before = start;

  const commit = async () => {
    await p.evaluate(() => document.querySelector('.status .txt')
      .dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    await p.waitForTimeout(260);
  };
  /* the dice are rolled out here, never in the page: a session has to replay exactly from
     its seed, or a failure cannot be looked at twice */
  const selectSpan = async () => p.evaluate(dice => {
    const outs = [].slice.call(document.querySelectorAll('.out[data-cell]'));
    if(!outs.length) return false;
    const out = outs[Math.floor(dice[0] * outs.length)];
    const texts = [];
    const w = document.createTreeWalker(out, NodeFilter.SHOW_TEXT);
    let n; while((n = w.nextNode())) if(/\S/.test(n.data) && n.parentNode.classList.contains('tx')) texts.push(n);
    if(!texts.length) return false;
    const t = texts[Math.floor(dice[1] * texts.length)];
    const words = []; const re = /[^\s]+/g; let m;
    while((m = re.exec(t.data))) words.push([m.index, m.index + m[0].length]);
    if(!words.length) return false;
    const i = Math.floor(dice[2] * words.length);
    const j = Math.min(words.length - 1, i + Math.floor(dice[3] * 2));
    const rg = document.createRange(); rg.setStart(t, words[i][0]); rg.setEnd(t, words[j][1]);
    const s = getSelection(); s.removeAllRanges(); s.addRange(rg);
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    return true;
  }, [r(), r(), r(), r()]);

  for(let step = 0; step < STEPS; step++){
    const pick = r();
    /* With tracking off an edit goes into the text itself, so the document it should reject
       back to moves with it — as it is meant to. Anything that writes while it is off takes
       the baselines again rather than being called a failure. */
    const tracking = await p.evaluate(() =>
      document.getElementById('btn-track').textContent.trim() === 'Tracking on');
    let what = '', rebase = !tracking;

    if(pick < 0.4){                                   /* open a block, retype a word, commit */
      const n = await p.evaluate(() => document.querySelectorAll('.out[data-cell]').length);
      if(!n) continue;
      const i = Math.floor(r() * n);
      await p.evaluate(i => { const o = document.querySelector('.out[data-cell="' + i + '"]'); if(o) o.click(); }, i);
      await p.waitForTimeout(260);
      const box = await p.$('#edbox');
      if(!box){ what = 'block ' + i + ' would not open'; trace.push(what); continue; }
      const was = await p.evaluate(() => document.getElementById('edbox').value);
      const words = was.split(/\s+/).filter(w => /\w|[一-鿿]/.test(w));
      if(!words.length){ await p.keyboard.press('Escape'); continue; }
      const word = words[Math.floor(r() * words.length)];
      const typed = was.replace(word, WORDS[Math.floor(r() * WORDS.length)]);
      await p.fill('#edbox', typed);
      if(r() < 0.12){ await p.keyboard.press('Escape'); what = 'opened block ' + i + ' and pressed Esc'; }
      else { await commit(); what = 'edited block ' + i + ', ' + JSON.stringify(word) + ' → something else'; }
    } else if(pick < 0.55){                           /* comment on a phrase */
      if(!(await selectSpan())) continue;
      await p.waitForTimeout(250);
      const btn = await p.$('.pop [data-x="comment"]');
      if(!btn){ await p.keyboard.press('Escape'); continue; }
      await btn.click(); await p.waitForTimeout(250);
      await p.fill('#pn', 'note at step ' + step);
      await p.press('#pn', 'Enter'); await p.waitForTimeout(300);
      what = 'commented on a phrase';
    } else if(pick < 0.68){                           /* delete a phrase */
      if(!(await selectSpan())) continue;
      await p.waitForTimeout(250);
      const btn = await p.$('.pop [data-x="del"]');
      if(!btn){ await p.keyboard.press('Escape'); continue; }
      await btn.click(); await p.waitForTimeout(300);
      what = 'deleted a phrase';
    } else if(pick < 0.78){                           /* rewrite a phrase in the small box */
      if(!(await selectSpan())) continue;
      await p.waitForTimeout(250);
      const btn = await p.$('.pop [data-x="edit"]');
      if(!btn){ await p.keyboard.press('Escape'); continue; }
      await btn.click(); await p.waitForTimeout(250);
      const pe = await p.$('#pe');
      if(!pe){ await p.keyboard.press('Escape'); continue; }
      await p.fill('#pe', WORDS[Math.floor(r() * WORDS.length)]);
      await p.press('#pe', 'Enter'); await p.waitForTimeout(300);
      what = 'rewrote a phrase in place';
    } else if(pick < 0.88){                           /* settle one mark with ✓ or ✕ */
      const rows = await p.evaluate(() => document.querySelectorAll('.mk .ops button[data-act]').length);
      if(!rows) continue;
      const i = Math.floor(r() * rows);
      await p.evaluate(i => { const b = document.querySelectorAll('.mk .ops button[data-act]')[i];
        if(b) b.click(); }, i);
      await p.waitForTimeout(350);
      what = 'settled a mark from its row'; rebase = true;
    } else if(pick < 0.90){                           /* join two blocks, or add one */
      const gaps = await p.evaluate(() => document.querySelectorAll('.gap button[data-join]').length);
      const adds = await p.evaluate(() => document.querySelectorAll('.gap button[data-ins]').length);
      if(r() < 0.5 && gaps){
        const i = Math.floor(r() * gaps);
        await p.evaluate(i => document.querySelectorAll('.gap button[data-join]')[i].click(), i);
        await p.waitForTimeout(300);
        const go = await p.$('.veil [data-x="go"]');
        if(go){ await go.click(); await p.waitForTimeout(350); }
        what = 'joined two blocks';
      } else if(adds){
        const i = Math.floor(r() * adds);
        await p.evaluate(i => document.querySelectorAll('.gap button[data-ins]')[i].click(), i);
        await p.waitForTimeout(300);
        const box = await p.$('#edbox');
        if(!box){ what = 'tried to add a block'; trace.push(what); continue; }
        await p.fill('#edbox', sentence(r, 5));
        await commit();
        what = 'added a block';
      } else continue;
    } else if(pick < 0.95){                           /* tracking on or off */
      await p.click('#btn-track'); await p.waitForTimeout(250);
      what = 'toggled tracking'; rebase = true;
    } else {                                          /* look at another view and come back */
      const v = ['original','final','markup'][Math.floor(r() * 3)];
      await p.evaluate(v => { const b = document.querySelector('[data-view="' + v + '"]'); if(b) b.click(); }, v);
      await p.waitForTimeout(250);
      await p.evaluate(() => { const b = document.querySelector('[data-view="markup"]'); if(b) b.click(); });
      await p.waitForTimeout(250);
      what = 'looked at ' + v + ' and came back';
    }
    trace.push(what);
    if(SHOW) console.log('   ' + (step + 1) + '. ' + what);

    const now = await p.evaluate(() => ({ src: window.__F.src(), orig: window.__F.orig(),
                                          open: window.__F.open(), editing: window.__F.editing() }));
    const shape = wellFormed(now.src);
    const lost = !rebase && now.editing === null && now.open < marks &&
                 !/settled|deleted|Esc|toggled/.test(what);
    let why = shape ? shape
            : (!rebase && now.orig !== original) ? 'the document no longer rejects back to the original'
            : lost ? 'suggestions went missing: ' + marks + ' before this step, ' + now.open + ' after'
            : errs.length ? 'the page threw: ' + errs[0]
            : null;
    if(why){
      console.log('\nFAIL seed ' + seed + ' — ' + why);
      console.log('  replay: node test/uifuzz.test.mjs --seed ' + seed + ' --steps ' + (step + 1) + ' --show');
      console.log('  started from: ' + JSON.stringify(original));
      trace.forEach((t, i) => console.log('    ' + (i + 1) + '. ' + t));
      console.log('  before this step: ' + JSON.stringify(before));
      console.log('  after:            ' + JSON.stringify(now.src));
      await ctx.close();
      return false;
    }
    if(rebase){ original = now.orig; }
    marks = now.open; before = now.src;
  }
  await ctx.close();
  return true;
}

const seeds = ONE ? [ONE] : Array.from({ length: RUNS }, (_, i) => i + 1);
for(const seed of seeds){
  ran++;
  const good = await session(seed);
  if(!good){ fails++; if(fails >= 3) break; }
}
await browser.close();
fs.rmSync(TMP, { recursive: true, force: true });

console.log('\n' + ran + ' session(s) in the page, up to ' + STEPS + ' actions each — ' +
  (fails ? fails + ' FAILED' : 'ALL PASS'));
process.exit(fails ? 1 : 0);
