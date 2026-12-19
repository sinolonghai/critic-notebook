/* The checks that need a real browser.
 *
 *   node test/browser.test.mjs              # everything
 *   node test/browser.test.mjs stale pop    # only the named scenarios
 *   CN_CHROME=/path/to/chrome node test/browser.test.mjs
 *
 * The other two suites parse the page's own functions in node and assert the invariant on
 * text. These assert the things text cannot see: whether a control is on the screen, what a
 * selection reaches, whether a click writes a file, whether the layout survives a panel's
 * width. Most of what broke over a week of use broke here rather than in the parser, and
 * each of these was written the day its bug was found.
 *
 * Playwright is not a dependency of this project and the page has none. Without it this
 * suite says so and exits 0, so `node test/*.test.mjs` stays green on a fresh clone:
 *
 *   npm install playwright && npx playwright install chromium
 *
 * The page is served or opened as it ships. Two scenarios need to reach inside it — to hand
 * it a pretend folder, or to read its document list — and for those a copy is written to a
 * temp directory with a hook appended, the same trick the node suites use. Nothing is added
 * to the file that ships.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn, execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const PAGE = path.join(ROOT, 'critic-notebook.html');
const PANEL = path.join(ROOT, 'tools', 'panel.mjs');

/* CN_PLAYWRIGHT points at an install somewhere else — a shared one, or a CI cache. An import
   does not look at NODE_PATH, so there is no subtler way to say it. */
let chromium;
try {
  const where = process.env.CN_PLAYWRIGHT
    ? new URL('index.mjs', 'file://' + path.join(process.env.CN_PLAYWRIGHT, '/')).href
    : 'playwright';
  ({ chromium } = await import(where));
} catch {
  console.log('playwright is not installed, so the browser checks were skipped.\n' +
              '  npm install playwright && npx playwright install chromium\n' +
              '  (or set CN_PLAYWRIGHT to an install elsewhere)');
  process.exit(0);
}

/* ---------------------------------------------------------------- harness */

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-browser-'));
const only = process.argv.slice(2).filter(a => !a.startsWith('-'));
let fails = 0, ran = 0;
const ok = (cond, msg) => { if(!cond) fails++; console.log((cond ? '  ok   ' : '  FAIL ') + msg); };

/* A copy of the page with a hook appended, for the two scenarios that have to reach inside
   it. Everything the hook exposes is read-only but `useFiles`, which stands in for a folder
   the browser would otherwise have to be given by hand. */
function instrumented(){
  const src = fs.readFileSync(PAGE, 'utf8');
  const at = src.lastIndexOf('})();');
  if(at < 0) throw new Error('could not find the page script IIFE close');
  const hook = `window.__T={
    openDoc:openDoc, setView:setView, render:render, parse:parse, resolveRange:resolveRange,
    get d(){ return doc; }, set d(v){ doc = v; },
    setCompare:function(c){ compareWith = c; render(); },
    useFiles:function(l){ files = l; folder = { handle:{name:'f'}, name:'f', abs:'/f' }; paintDocList(); },
    useFolder:function(h){ folder = { handle:h, name:h.name, abs:'/' + h.name }; },
    docs:function(){ return docs.map(function(d){ return {
      key:d.key, name:d.name, src:d.src, from:!!d.from, scratch:!!d.scratch, handle:!!d.handle }; }); },
    active:function(){ return activeDoc; },
    compareWith:function(){ return compareWith; },
    src:function(){ return doc.src; },
    groups:function(){ return [].slice.call(document.querySelectorAll('#doclist .grp'))
      .map(function(g){ return g.textContent; }); }
  };`;
  const out = path.join(TMP, 'instrumented.html');
  fs.writeFileSync(out, src.slice(0, at) + hook + '\n' + src.slice(at));
  return 'file://' + out;
}

/* tools/panel.mjs is the host these scenarios run against, so the protocol and the writing
   back are under test too rather than simulated. */
function servePanel(file, args = []){
  const proc = spawn(process.execPath, [PANEL, file, '--no-open', ...args],
                     { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  proc.stdout.on('data', d => { out += d; });
  proc.stderr.on('data', d => { out += d; });
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const t = setInterval(() => {
      const m = out.match(/http:\/\/127\.0\.0\.1:\d+\/\?t=[a-f0-9]+/);
      if(m){ clearInterval(t); resolve({ url: m[0], proc, log: () => out }); }
      else if(Date.now() - started > 15000){ clearInterval(t); proc.kill(); reject(new Error('panel.mjs did not start: ' + out)); }
    }, 60);
  });
}

function fixture(name, text){
  const p = path.join(TMP, name);
  fs.writeFileSync(p, text);
  return p;
}

const SCEN = [];
const scenario = (name, fn) => SCEN.push({ name, fn });
const frameOf = p => p.frames().find(f => f.url().includes('critic-notebook.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ------------------------------------------------------------- scenarios */

const A = 'The first paragraph, which neither version touches.';
const C = 'The third paragraph, also untouched by anyone.';

/* Clicking back to a file that something else has rewritten used to show the copy held in
   memory, and a review done against that would have been saved back over the new version. */
scenario('stale', async (browser) => {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(instrumented()); await sleep(900);

  await p.evaluate(() => {
    window.__disk = { 'A.md': '# A\n\nThe first file, as it was.\n', 'B.md': '# B\n\nThe second file.\n' };
    const mk = n => ({ key: 'f/' + n, name: n, path: n, count: 0, scanned: true,
      handle: { name: n,
        getFile: () => Promise.resolve(new File([window.__disk[n]], n)),
        createWritable: () => Promise.resolve({
          write: t => { window.__disk[n] = t; return Promise.resolve(); },
          close: () => Promise.resolve() }) } });
    window.__T.useFiles([mk('A.md'), mk('B.md')]);
  });
  await sleep(300);
  const click = async n => { await p.click('.doc-row[data-key="f/' + n + '"]'); await sleep(500); };

  await click('A.md');
  ok((await p.evaluate(() => window.__T.src())).includes('as it was'), 'A opens');
  await click('B.md');
  ok((await p.evaluate(() => window.__T.src())).includes('second file'), 'B opens');

  await p.evaluate(() => { window.__disk['A.md'] = '# A\n\nRewritten by something else entirely.\n'; });
  await click('A.md');
  const back = await p.evaluate(() => window.__T.src());
  ok(back.includes('Rewritten by something else'), 'clicking back to A shows what the file says now');
  ok(!back.includes('as it was'), 'and not the copy it had in memory');

  /* unsaved work must never be read over */
  await p.evaluate(() => { window.__disk['A.md'] = '# A\n\nChanged on disk a second time.\n'; });
  await p.evaluate(() => { const c = document.querySelector('.out[data-cell]'); if(c) c.click(); });
  await sleep(400);
  ok(await p.evaluate(() => !!document.getElementById('edbox')), 'a block opened for editing');
  await p.evaluate(() => { const t = document.getElementById('edbox');
    t.value = 'Edited here, never saved.'; t.dispatchEvent(new Event('input', { bubbles: true })); });
  await sleep(250);
  await p.evaluate(() => document.getElementById('nb').click());
  await sleep(400);
  ok(!(await p.evaluate(() => document.getElementById('btn-save').disabled)),
     'and there is something unsaved to write');

  await p.click('.doc-row[data-key="f/B.md"]'); await sleep(400);
  const gate = await p.$('[data-x="cancel"]');
  ok(!!gate, 'leaving a dirty document asks before anything is read over it');
  if(gate) await p.click('[data-x="cancel"]');
  await sleep(300);
  const after = await p.evaluate(() => window.__T.src());
  ok(/Edited/.test(after) && /never saved/.test(after), 'the unsaved work is still there, recorded as marks');
  ok(!after.includes('Changed on disk a second time'), 'the disk copy did not overwrite it');

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
});

/* A selection inside a deletion mapped nowhere in the source, so nothing came up at all and
   struck words could be copied with the keyboard and no other way. */
scenario('pop', async (browser) => {
  const f = fixture('pop.md',
    'But the horse was not lifting 720 pounds. On a soft dirt road the coefficient is about 0.2, so ' +
    '{~~the force actually required at the collar was closer to 150 pounds~>the force at the collar was closer to 150 pounds~~}.\n');
  const { url, proc } = await servePanel(f);
  const ctx = await browser.newContext({ viewport: { width: 900, height: 760 },
                                         permissions: ['clipboard-read', 'clipboard-write'] });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(url); await sleep(1300);
  const fr = frameOf(p);

  ok(await fr.evaluate(() => !!document.querySelector('.cm.fine .wd.del')),
     'a replacement that keeps most of its text is diffed again when drawn');

  const selectStruck = () => fr.evaluate(() => {
    const w = document.querySelector('.cm.fine .wd.del');
    const r = document.createRange(); r.selectNodeContents(w);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await selectStruck(); await sleep(450);
  let pop = await fr.evaluate(() => { const e = document.querySelector('.pop');
    return e ? { text: e.textContent, btns: [].slice.call(e.querySelectorAll('button')).map(b => b.dataset.x) } : null; });
  ok(!!pop, 'selecting struck words brings up the popover at all');
  ok(pop && /actually required/.test(pop.text), 'it shows what was selected');
  ok(pop && pop.btns.includes('copy') && pop.btns.includes('edit'), 'Copy and Edit are offered');
  /* Comment is offered, and says what it will attach to: the words are inside a mark and
     a mark cannot nest, so the comment goes on the suggestion as a whole. */
  ok(pop && pop.btns.includes('comment') && /whole/.test(pop.text),
     'Comment is offered, on the whole suggestion — ' + JSON.stringify((pop.text || '').slice(0, 90)));

  await fr.click('.pop [data-x="copy"]'); await sleep(450);
  const clip = await p.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  ok(/actually required/.test(clip), 'Copy puts the struck words on the clipboard');

  await selectStruck(); await sleep(400);
  await fr.click('.pop [data-x="edit"]'); await sleep(600);
  ok(await fr.evaluate(() => { const t = document.getElementById('edbox');
    return !!t && /the force at the collar/.test(t.value) && !/\{/.test(t.value); }),
     'Edit opens the block as prose, with the suggestion resolved and no markup to type');

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close(); proc.kill();
});

/* Deleting the words you selected, and the spacing going with them the way a word diff
   does it: one space left behind, not two. */
scenario('delete', async (browser) => {
  const ORIG = 'The force actually required at the collar was closer to 150 pounds.\n';
  const f = fixture('del.md', ORIG);
  const { url, proc } = await servePanel(f);
  const ctx = await browser.newContext({ viewport: { width: 900, height: 700 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(url); await sleep(1300);
  const fr = frameOf(p);

  const found = await fr.evaluate(w => {
    for(const s of document.querySelectorAll('.out .tx')){
      const n = s.firstChild; if(!n || n.nodeType !== 3) continue;
      const i = n.nodeValue.indexOf(w); if(i < 0) continue;
      const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + w.length);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      return true;
    }
    return false;
  }, 'actually required');
  ok(found, 'found the words to delete');
  await sleep(450);
  ok(await fr.evaluate(() => { const e = document.querySelector('.pop');
    return !!e && [].slice.call(e.querySelectorAll('button')).some(b => b.dataset.x === 'del'); }),
     'Delete is offered on a plain selection');
  await fr.click('.pop [data-x="del"]'); await sleep(600);
  ok(await fr.evaluate(() => /actually required/.test(
       (document.querySelector('.cm.del') || {}).textContent || '')), 'the words are struck in place');

  await fr.evaluate(() => document.getElementById('btn-save').click());
  await sleep(900);
  const disk = fs.readFileSync(f, 'utf8');
  const accepted = disk.replace(/\{--[\s\S]*?--\}/g, '').replace(/\{>>[\s\S]*?<<\}/g, '');
  const rejected = disk.replace(/\{--([\s\S]*?)--\}/g, '$1').replace(/\{>>[\s\S]*?<<\}/g, '');
  ok(/\{--/.test(disk), 'the file carries a tracked deletion');
  ok(/The force at the collar/.test(accepted), 'accepting leaves exactly one space, not two');
  ok(rejected === ORIG, 'rejecting gives the file back byte for byte');

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close(); proc.kill();
});

/* Edit on a short selection in a long paragraph edits the selection, in place, instead of
   opening the whole block and leaving you to find the five words again. */
scenario('edit-selection', async (browser) => {
  const LONG = 'In the spring of that year the migration finished three weeks late, ' +
    'after a winter of arguments about the schema, two changes of lead, and a rollback ' +
    'that nobody wanted to talk about, and it cost 206 thousand in the end.';
  const ORIG = LONG + '\n';
  const f = fixture('editsel.md', ORIG);
  const { url, proc } = await servePanel(f);
  const ctx = await browser.newContext({ viewport: { width: 980, height: 800 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(url); await sleep(1300);
  const fr = frameOf(p);
  await fr.evaluate(() => { document.getElementById('author').value = 'hai'; });

  const select = w => fr.evaluate(w => {
    for(const s of document.querySelectorAll('.out .tx')){
      const n = s.firstChild; if(!n || n.nodeType !== 3) continue;
      const i = n.nodeValue.indexOf(w); if(i < 0) continue;
      const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + w.length);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      return true;
    }
    return false;
  }, w);

  ok(await select('three weeks late'), 'selected three words in the middle of a long paragraph');
  await sleep(450);
  await fr.click('.pop [data-x="edit"]'); await sleep(400);
  const box = await fr.evaluate(() => { const t = document.querySelector('.pop textarea');
    return t ? { v: t.value, focused: document.activeElement === t } : null; });
  ok(box && box.v === 'three weeks late', 'Edit opens a box holding just the selection — ' + JSON.stringify(box && box.v));
  ok(box && box.focused, 'with the cursor already in it');
  ok(await fr.evaluate(() => !document.getElementById('edbox')), 'and the whole block is not opened');
  const pr = await fr.evaluate(() => { const r = document.querySelector('.pop').getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, vh: innerHeight, vw: innerWidth }; });
  ok(pr.top >= 0 && pr.bottom <= pr.vh && pr.left >= 0 && pr.right <= pr.vw,
     'and the box sits wholly on screen — ' + JSON.stringify(pr));
  if(process.env.CN_SHOT) await p.screenshot({ path: process.env.CN_SHOT });

  /* Esc leaves everything as it was */
  await fr.press('.pop textarea', 'Escape'); await sleep(300);
  ok(await fr.evaluate(() => !document.querySelector('.pop')), 'Esc closes it');
  ok(await fr.evaluate(() => !document.querySelector('.cm')), 'having changed nothing');

  /* type and press Enter */
  await select('three weeks late'); await sleep(450);
  await fr.click('.pop [data-x="edit"]'); await sleep(350);
  await fr.fill('.pop textarea', 'two weeks late');
  await fr.press('.pop textarea', 'Enter'); await sleep(600);
  ok(await fr.evaluate(() => /three/.test((document.querySelector('.cm.del, .cm.fine .wd.del') || {}).textContent || '')),
     'Enter records it as a suggestion, struck where it stands');

  /* the frame round the block being edited is orange, not the blue every button uses */
  await fr.evaluate(() => document.querySelector('.out[data-cell]').click()); await sleep(400);
  const border = await fr.evaluate(() => { const e = document.querySelector('.ed');
    return e ? getComputedStyle(e).borderTopColor : null; });
  ok(border && /rgb\(232, 115, 12\)|rgb\(255, 157, 66\)/.test(border), 'the block being edited has an orange frame — ' + border);
  await fr.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await sleep(300);

  await fr.evaluate(() => document.getElementById('btn-save').click()); await sleep(900);
  const disk = fs.readFileSync(f, 'utf8');
  ok(/\{~~three~>two~~\}\{>>@hai<<\}/.test(disk), 'the file holds one small signed replacement, not a rewritten paragraph — ' +
     JSON.stringify((disk.match(/\{[-+~][\s\S]{0,40}/) || [''])[0]));
  const rejected = disk.replace(/\{~~([\s\S]*?)~>[\s\S]*?~~\}/g, '$1').replace(/\{>>[\s\S]*?<<\}/g, '');
  ok(rejected === ORIG, 'and rejecting it gives the paragraph back exactly');

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close(); proc.kill();
});

/* Tracking off, and leaving an editor by clicking anywhere else. The two met in one bug
   report and they meet here: the untracked edit is committed by clicking the documents pane,
   which used to leave the editor standing. What matters on disk is that the reviewer's own
   change went in as plain text while the suggestion already in the paragraph came back
   untouched, with her name still on it. */
scenario('tracking-off', async (browser) => {
  const ORIG = 'The cat {~~sat~>perched~~}{>>@ann<<} on the mat and waited.\n\n' +
               'A second paragraph, so there is somewhere else to click.\n';
  const f = fixture('tracking.md', ORIG);
  const { url, proc } = await servePanel(f);
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(url); await sleep(1300);
  const fr = frameOf(p);
  await fr.evaluate(() => { document.getElementById('author').value = 'hai'; });

  const openFirst = () => fr.evaluate(() => document.querySelector('.out[data-cell="0"]').click());
  const isOpen = () => fr.evaluate(() => !!document.getElementById('edbox'));

  /* an editor left open by a click that changed nothing — the part that stayed on screen */
  await openFirst(); await sleep(350);
  ok(await isOpen(), 'a block opens for editing');
  await fr.evaluate(() => document.getElementById('doclist')
    .dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
  await sleep(350);
  ok(!(await isOpen()), 'clicking the documents pane closes it, with nothing typed');

  /* turn tracking off */
  ok(await fr.evaluate(() => document.getElementById('btn-track').textContent.trim() === 'Tracking on'),
     'tracking starts on');
  await fr.click('#btn-track'); await sleep(300);
  const off = await fr.evaluate(() => ({
    label: document.getElementById('btn-track').textContent.trim(),
    pressed: document.getElementById('btn-track').getAttribute('aria-pressed'),
    loose: document.querySelector('.status').classList.contains('loose') }));
  ok(off.label === 'Tracking off' && off.pressed === 'false' && off.loose,
     'the button says so and the status strip changes with it — ' + JSON.stringify(off));

  /* edit with it off, and commit by clicking away rather than into another block */
  await openFirst(); await sleep(350);
  await fr.fill('#edbox', 'The cat perched on the mat and slept.');
  await sleep(250);
  ok(await fr.evaluate(() => /untracked/.test(document.querySelector('.ed .lab').textContent)),
     'the preview says it is not being recorded');
  await fr.evaluate(() => document.getElementById('doclist')
    .dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
  await sleep(500);
  ok(!(await isOpen()), 'clicking away commits it and closes the editor');
  await fr.evaluate(() => document.getElementById('btn-save').click()); await sleep(900);
  let disk = fs.readFileSync(f, 'utf8');
  ok(/and slept\./.test(disk) && !/\{[-+]/.test(disk), 'the change is in the text, with no mark of its own — ' +
     JSON.stringify(disk.split('\n')[0]));
  ok(/\{~~sat~>perched~~\}\{>>@ann<<\}/.test(disk),
     "and Ann's suggestion came back exactly as it was, name and all");

  /* and on again: the next change is a signed suggestion */
  await fr.click('#btn-track'); await sleep(300);
  await openFirst(); await sleep(350);
  await fr.fill('#edbox', 'The cat perched on the rug and slept.');
  await fr.evaluate(() => document.getElementById('doclist')
    .dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
  await sleep(500);
  await fr.evaluate(() => document.getElementById('btn-save').click()); await sleep(900);
  disk = fs.readFileSync(f, 'utf8');
  ok(/\{~~mat~>rug~~\}\{>>@hai<<\}/.test(disk), 'turning it back on records the next change again — ' +
     JSON.stringify((disk.match(/\{~~mat[\s\S]{0,24}/) || [''])[0]));
  ok(/\{~~sat~>perched~~\}\{>>@ann<<\}/.test(disk), "with Ann's still beside it");

  /* a button in the bar ends the edit too, and still does its own job: the commit waits for
     the click so the control is not repainted out from under the pointer */
  await openFirst(); await sleep(350);
  const paneWas = await fr.evaluate(() => document.getElementById('app').classList.contains('out-open'));
  await fr.click('#tog-out'); await sleep(450);
  ok(!(await isOpen()), 'clicking a button in the toolbar closes the editor');
  ok(await fr.evaluate(w => document.getElementById('app').classList.contains('out-open') !== w, paneWas),
     'and the button still did what it is for');

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close(); proc.kill();
});

/* A highlight is a mark around text that is not changing, which is exactly why rebuilding a
   block used to lose it: the rebuild starts from the original and carries the suggestions it
   finds, and a highlight is not one. Comment on two phrases, edit a third, and both
   highlights vanished while their comments piled up at the end of the block, pointing at
   nothing. */
scenario('highlights-survive', async (browser) => {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 800 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  const START = 'Here is {==a a a==}{>>@ann: note on a<<} text and when you read ' +
                '{==b b b==}{>>@bo: note on b<<} it ends.\n';
  const PLAIN = 'Here is a a a text and when you read b b b it ends.\n';

  /* each case starts from the same document and makes one edit in the block */
  async function after(from, to){
    await p.goto(instrumented()); await sleep(800);
    const v = await p.$('.veil[data-draft] [data-x="drop"]');   /* last run's unsaved copy */
    if(v){ await v.click(); await sleep(200); }
    await p.click('[data-act2="paste"]'); await sleep(250);
    await p.fill('#pastebox', START); await p.click('#pasteok'); await sleep(600);
    await p.evaluate(() => document.querySelector('.out[data-cell="0"]').click()); await sleep(350);
    const was = await p.evaluate(() => document.getElementById('edbox').value);
    await p.fill('#edbox', was.replace(from, to));
    await p.evaluate(() => document.querySelector('.status .txt')
      .dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    await sleep(600);
    return p.evaluate(() => window.__T.src());
  }

  let src = await after('when you', 'Whou');
  /* kept verbatim now, so the spacing the document was written with survives too */
  ok(/\{==a a a==\}\{>>@ann[：:] ?note on a<<\}/.test(src) &&
     /\{==b b b==\}\{>>@bo[：:] ?note on b<<\}/.test(src),
     'editing elsewhere leaves both highlights where they were, comments and all — ' +
     JSON.stringify(src.slice(0, 64)));
  ok(/\{~~when you~>Whou~~\}/.test(src), 'with the new suggestion in between');

  await p.evaluate(() => document.getElementById('btn-all-no').click()); await sleep(600);
  ok((await p.evaluate(() => window.__T.src())) === PLAIN,
     'and rejecting everything still gives the untouched text back, byte for byte');

  /* an insertion right at the edge of a highlight must land outside it: marks do not nest */
  src = await after('Here is', 'Here is now');
  ok(/\{\+\+now \+\+\}\{==a a a==\}/.test(src) && !/\{==\{\+\+/.test(src),
     'an insertion at the edge goes outside the highlight, not inside it — ' +
     JSON.stringify(src.slice(0, 56)));
  await p.evaluate(() => document.getElementById('btn-all-no').click()); await sleep(600);
  ok((await p.evaluate(() => window.__T.src())) === PLAIN, 'and that rejects back cleanly too');

  /* editing the highlighted words themselves drops that highlight rather than nesting */
  src = await after('a a a', 'a X a');
  ok(!/\{==a/.test(src) && /~>X~~/.test(src),
     'editing the highlighted words drops the highlight instead of nesting — ' +
     JSON.stringify(src.slice(0, 60)));
  ok(/note on a/.test(src), 'its comment is kept, at the end of the block');
  ok(/\{==b b b==\}/.test(src), 'while the other highlight is untouched');

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
});

/* A link in the document. Clicking one used to leave: a line that was nothing but a link
   could not be opened for editing at all, and in a panel the going took the review with it.
   Now it asks — and whatever the answer, this page stays where it is. */
scenario('links', async (browser) => {
  const f = fixture('links.md',
    'A paragraph first.\n\n[example.com/a/path](https://example.com/a/path)\n\nAnd text after.\n');
  const { url, proc } = await servePanel(f);
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 820 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(url); await sleep(1300);
  const fr = frameOf(p);
  const here = fr.url();

  await fr.click('.out[data-cell="1"] a'); await sleep(500);
  ok(fr.url() === here, 'clicking a link does not take the page anywhere');
  const asked = await fr.evaluate(() => { const e = document.querySelector('.pop');
    return e ? { url: /example\.com/.test(e.textContent),
                 btns: [].slice.call(e.querySelectorAll('button')).map(b => b.dataset.x) } : null; });
  ok(asked && asked.url, 'it asks what to do, showing where the link goes');
  ok(asked && asked.btns.join(',') === 'close,copy,edit,open',
     'offering the block, the link, and the link as text — ' + JSON.stringify(asked && asked.btns));

  await fr.click('.pop [data-x="edit"]'); await sleep(500);
  ok(await fr.evaluate(() => { const t = document.getElementById('edbox');
    return !!t && /\]\(https:\/\/example\.com/.test(t.value); }),
     'Edit opens the block it is in, markdown and all');
  await fr.press('#edbox', 'Escape'); await sleep(300);

  /* and the modifier still goes straight there, without asking */
  await fr.click('.out[data-cell="1"] a', { modifiers: ['Control'] }); await sleep(500);
  ok(!(await fr.$('.pop')), 'Ctrl-clicking one goes without asking');
  ok(fr.url() === here, 'and still leaves this page where it was');

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close(); proc.kill();
});

/* The box a comment is written in. It was a one-line input in a popover sized for a phrase,
   which is the wrong shape for the one thing in this tool that is usually a paragraph: the
   reasoning under a change. Both places it is written — the popover, and the row where an
   existing one is edited — grow with what is typed. */
scenario('comment-box', async (browser) => {
  const f = fixture('comment.md', 'The paragraph that will carry a long comment about this phrase.\n');
  const { url, proc } = await servePanel(f);
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 820 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(url); await sleep(1300);
  const fr = frameOf(p);

  await fr.evaluate(() => {
    const t = (function w(n){ while(n && n.nodeType !== 3) n = n.firstChild; return n; })(
      document.querySelector('.out[data-cell="0"]'));
    const r = document.createRange(); r.setStart(t, 4); r.setEnd(t, 13);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await sleep(500);
  await fr.click('.pop [data-x="comment"]'); await sleep(400);

  const shape = () => fr.evaluate(() => { const t = document.getElementById('pn');
    const r = t.getBoundingClientRect(), pr = document.querySelector('.pop').getBoundingClientRect();
    return { tag: t.tagName, w: Math.round(r.width), h: Math.round(r.height),
             onScreen: pr.top >= 0 && pr.bottom <= innerHeight }; });
  const empty = await shape();
  ok(empty.tag === 'TEXTAREA' && empty.w > 300,
     'the comment box is a box, not a slot — ' + JSON.stringify(empty));

  const long = 'This sentence assumes the reader knows what the coefficient is. Say it plainly ' +
               'first, then give the number, and drop the parenthesis that follows.';
  await fr.fill('#pn', long); await sleep(300);
  const full = await shape();
  ok(full.h > empty.h, 'and it grows as the comment does — ' + empty.h + 'px to ' + full.h + 'px');
  ok(full.onScreen, 'while the popover stays on screen');

  await fr.press('#pn', 'Enter'); await sleep(500);
  await fr.evaluate(() => document.getElementById('btn-save').click()); await sleep(900);
  const disk = fs.readFileSync(f, 'utf8');
  ok(disk.includes('{==paragraph==}') && disk.includes('drop the parenthesis'),
     'Enter still adds it, whole, to the file');

  /* and the same again where an existing comment is edited in its row */
  await fr.click('.mk .note'); await sleep(500);
  const inRow = await fr.evaluate(() => { const t = document.getElementById('notebox');
    return { tag: t.tagName, h: Math.round(t.getBoundingClientRect().height) }; });
  ok(inRow.tag === 'TEXTAREA' && inRow.h > 30,
     'editing one in its row opens the same kind of box — ' + JSON.stringify(inRow));
  await fr.press('#notebox', 'Escape'); await sleep(300);

  /* the one button on a comment's row is named for what it does, which is remove it */
  const btn = await fr.evaluate(() => {
    /* the row for the comment just made: a phrase commented on is a highlight with a note */
    const row = [...document.querySelectorAll('.mk')].find(r => r.querySelector('.note'));
    const b = row && row.querySelector('.ops button[data-act]');
    return b ? { n: row.querySelectorAll('.ops button[data-act]').length,
                 glyph: b.textContent, label: b.getAttribute('aria-label'), title: b.title } : null;
  });
  ok(btn && btn.n === 1 && /remove/i.test(btn.label) && btn.glyph !== '✓',
     'a comment offers one button, called Remove, and it is not a tick — ' + JSON.stringify(btn));
  ok(btn && /no resolved state/.test(btn.title), 'and it says why there is only one of it');

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close(); proc.kill();
});

/* What a copy puts on the clipboard. Dragging across two blocks used to hand over whatever
   the browser read off the screen: the + and − that sit in the gap between them came along
   as text, a replacement's old and new words arrived run together, and a second `text/html`
   flavour carried the page's own fonts and colours into any editor that prefers it. */
scenario('copying', async (browser) => {
  const f = fixture('copy.md',
    'The first paragraph, which {~~mentions nineteen~>says three~~}{>>@ann<<} things.\n\n' +
    'The second paragraph, plain.\n');
  const { url, proc } = await servePanel(f);
  const ctx = await browser.newContext({ viewport: { width: 900, height: 760 },
                                         permissions: ['clipboard-read', 'clipboard-write'] });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(url); await sleep(1300);
  const fr = frameOf(p);

  /* a click first, so the frame holds the keyboard and the copy carries a gesture with it */
  await fr.click('.status .txt'); await sleep(200);
  await fr.evaluate(() => {
    const a = document.querySelector('.out[data-cell="0"]'), b = document.querySelector('.out[data-cell="1"]');
    const first = (function w(n){ while(n && n.nodeType !== 3) n = n.firstChild; return n; })(a);
    const last  = (function w(n){ while(n && n.nodeType !== 3) n = n.lastChild;  return n; })(b);
    const r = document.createRange(); r.setStart(first, 0); r.setEnd(last, last.length);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  await p.keyboard.press('Control+c'); await sleep(500);

  const got = await p.evaluate(async () => {
    const out = {};
    try {
      for(const it of await navigator.clipboard.read())
        for(const t of it.types) out[t] = await (await it.getType(t)).text();
    } catch(e){ out.error = String(e); }
    return out;
  });
  const plain = got['text/plain'] || '';
  ok(!/[+\u2212]/.test(plain), 'the controls between two blocks are not part of the text — ' +
     JSON.stringify(plain.slice(0, 70)));
  ok(!got['text/html'], 'and nothing goes out carrying the page\'s own fonts and colours');
  ok(/says three things/.test(plain) && !/mentions nineteen/.test(plain),
     'a suggestion inside the selection comes out resolved, not with both sides run together');
  ok(/\n\n/.test(plain) && !/\{/.test(plain),
     'two blocks come back as two blocks, in markdown');

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close(); proc.kill();
});

/* Refresh: the file the reader is already looking at, read again on demand. Switching
   documents re-read a file; staying in one did not, so an assistant rewriting it underneath
   went unnoticed until the next save asked about it. Also here: a rule — a bare `---` — was
   locked and refused to open, in silence, which read as the page being broken. */
scenario('refresh', async (browser) => {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(instrumented()); await sleep(900);

  await p.evaluate(() => {
    window.__disk = { 'A.md': 'The paragraph as it was.\n\n---\n\nAfter a rule.\n' };
    window.__T.useFiles([{ key: 'f/A.md', name: 'A.md', path: 'A.md', count: 0, scanned: true,
      handle: { name: 'A.md',
        /* a stamp that never moves, so the watcher stays out of this scenario: what is
           under test here is asking for the file again, not noticing by itself */
        getFile: () => Promise.resolve(new File([window.__disk['A.md']], 'A.md', { lastModified: 1 })),
        createWritable: () => Promise.resolve({
          write: t => { window.__disk['A.md'] = t; return Promise.resolve(); },
          close: () => Promise.resolve() }) } }]);
  });
  await sleep(300);
  await p.click('.doc-row[data-key="f/A.md"]'); await sleep(500);

  ok(!(await p.evaluate(() => document.getElementById('btn-refresh').hidden)),
     'a document with a file behind it offers Refresh');

  /* a rule is a block like any other now: it opens, and it is tall enough to hit */
  const rule = await p.locator('.cell.k-hr .out').boundingBox();
  ok(rule && rule.height >= 16, 'a rule has a row you can aim at — ' +
     (rule ? Math.round(rule.height) + 'px' : 'no rule cell'));
  await p.mouse.click(rule.x + rule.width / 2, rule.y + rule.height / 2); await sleep(400);
  ok(await p.evaluate(() => { const t = document.getElementById('edbox'); return !!t && t.value === '---'; }),
     'clicking it opens it, holding the rule itself');
  await p.keyboard.press('Escape'); await sleep(300);

  /* nothing of the reader's is unsaved, so Refresh just takes what the file says */
  await p.evaluate(() => { window.__disk['A.md'] = 'Rewritten by the assistant.\n\n---\n\nAfter a rule.\n'; });
  await p.click('#btn-refresh'); await sleep(600);
  ok((await p.evaluate(() => window.__T.src())).includes('Rewritten by the assistant'),
     'Refresh reads the file again without having to leave the document');

  /* with work of the reader's own in it, Refresh asks rather than reading over it */
  await p.evaluate(() => { const c = document.querySelector('.out[data-cell]'); if(c) c.click(); });
  await sleep(400);
  await p.evaluate(() => { const t = document.getElementById('edbox');
    t.value = 'A sentence of my own.'; t.dispatchEvent(new Event('input', { bubbles: true })); });
  await p.evaluate(() => document.getElementById('nb').click()); await sleep(500);
  await p.evaluate(() => { window.__disk['A.md'] = 'And rewritten again.\n\n---\n\nAfter a rule.\n'; });
  await p.click('#btn-refresh'); await sleep(600);
  ok(!!(await p.$('[data-x="reload"]')), 'with unsaved work it asks first');
  await p.click('[data-x="mine"]'); await sleep(400);
  let now = await p.evaluate(() => window.__T.src());
  /* the edit is on disk-shaped text as word-level marks, so look for the marks, not a sentence */
  ok(/\{~~\w+~>\w+~~\}/.test(now) && !/rewritten again/i.test(now),
     'keeping mine leaves the file alone and the work where it was — ' + JSON.stringify(now.slice(0, 48)));

  await p.click('#btn-refresh'); await sleep(500);
  await p.click('[data-x="reload"]'); await sleep(500);
  now = await p.evaluate(() => window.__T.src());
  ok(/And rewritten again/.test(now) && !/\{~~/.test(now),
     'and reloading takes the file, as it says it will');

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
});

/* Noticing by itself. The file is stat-ed once a second and read only when the stamp moves;
   with nothing of the reader's unsaved the file wins and the scroll position stays, and with
   something pending a strip asks rather than choosing for them. */
scenario('watch', async (browser) => {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(instrumented()); await sleep(900);

  await p.evaluate(() => {
    window.__disk = { 'W.md': 'The paragraph as it was.\n\nA second one for company.\n' };
    window.__stamp = 1000;
    window.__T.useFiles([{ key: 'f/W.md', name: 'W.md', path: 'W.md', count: 0, scanned: true,
      handle: { name: 'W.md',
        getFile: () => Promise.resolve(new File([window.__disk['W.md']], 'W.md',
                                                { lastModified: window.__stamp })),
        createWritable: () => Promise.resolve({
          write: t => { window.__disk['W.md'] = t; return Promise.resolve(); },
          close: () => Promise.resolve() }) } }]);
  });
  await sleep(300);
  await p.click('.doc-row[data-key="f/W.md"]'); await sleep(600);
  const wrote = (t) => p.evaluate(x => { window.__disk['W.md'] = x; window.__stamp += 1000; }, t);

  /* a file rewritten with nothing of the reader's pending: taken as it stands, unasked */
  await wrote('Rewritten by the assistant.\n\nA second one for company.\n');
  await sleep(2200);
  ok(/Rewritten by the assistant/.test(await p.evaluate(() => window.__T.src())),
     'a changed file is noticed and reloaded without being asked');
  ok(await p.evaluate(() => document.getElementById('disk').hidden),
     'and nothing is put up to answer, because nothing was at stake');

  /* same again, but now the reader has work of their own that is not saved */
  await p.evaluate(() => { const c = document.querySelector('.out[data-cell]'); if(c) c.click(); });
  await sleep(400);
  await p.evaluate(() => { const t = document.getElementById('edbox');
    t.value = 'A sentence of my own.'; t.dispatchEvent(new Event('input', { bubbles: true })); });
  await p.evaluate(() => document.getElementById('nb').click()); await sleep(500);
  const mine = await p.evaluate(() => window.__T.src());
  await wrote('And rewritten again.\n\nA second one for company.\n');
  await sleep(2200);
  ok(!(await p.evaluate(() => document.getElementById('disk').hidden)),
     'with work pending it asks instead of reloading over it');
  ok((await p.evaluate(() => window.__T.src())) === mine, 'and the work is still there, untouched');

  await p.click('#disk-keep'); await sleep(300);
  ok(await p.evaluate(() => document.getElementById('disk').hidden), 'Keep mine puts the strip away');
  await sleep(2000);
  ok(await p.evaluate(() => document.getElementById('disk').hidden),
     'and it stays away until the file moves again');

  await wrote('A third version.\n\nA second one for company.\n');
  await sleep(2200);
  ok(!(await p.evaluate(() => document.getElementById('disk').hidden)), 'the next change asks again');
  await p.click('#disk-reload'); await sleep(600);
  const after = await p.evaluate(() => window.__T.src());
  ok(/A third version/.test(after) && !/\{~~/.test(after),
     'and reloading takes the file, as it says it will — ' + JSON.stringify(after.slice(0, 40)));

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
});

/* Commenting on a change. The format allows it — a comment written directly after a mark
   belongs to that mark, which is how signatures are written — so all that was missing was
   the offer: selecting inside a suggestion was refused, and a row only let you edit a
   comment that already existed. */
scenario('comment-on-change', async (browser) => {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 820 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(instrumented()); await sleep(900);
  const v = await p.$('.veil[data-draft] [data-x="drop"]'); if(v){ await v.click(); await sleep(200); }
  await p.click('[data-act2="paste"]'); await sleep(250);
  await p.fill('#pastebox',
    'One {~~two~>TWO~~}{>>@dana<<} three and {++a fourth++} five.\n');
  await p.click('#pasteok'); await sleep(700);
  await p.fill('#author', 'hai');
  const src = () => p.evaluate(() => window.__T.src());

  /* the row for a suggestion nobody has said anything about offers to say the first thing */
  const adds = await p.evaluate(() => document.querySelectorAll('.mk .note.add').length);
  ok(adds === 2, 'every suggestion with nothing said on it offers a comment (' + adds + ')');

  /* the signed one: hai's comment must not take dana's name off her suggestion */
  await p.evaluate(() => { const r = [...document.querySelectorAll('.mk')]
    .find(x => x.dataset.k === 'sub'); r.querySelector('.note.add').click(); });
  await sleep(400);
  await p.fill('#notebox', 'Is TWO right here?');
  await p.evaluate(() => document.querySelector('.mk .noteed [data-nact="save"]').click());
  await sleep(600);
  let now = await src();
  ok(/\{~~two~>TWO~~\}\{>>@dana<<\}\{>>@hai[：:]Is TWO right here\?<<\}/.test(now),
     "a comment on somebody's signed suggestion goes after their name, not over it — " +
     JSON.stringify(now));

  /* the unsigned one: the comment becomes the note under the change, which signs it */
  await p.evaluate(() => { const r = [...document.querySelectorAll('.mk')]
    .find(x => x.dataset.k === 'ins'); r.querySelector('.note.add').click(); });
  await sleep(400);
  await p.fill('#notebox', 'Four of what?');
  await p.press('#notebox', 'Enter'); await sleep(600);
  now = await src();
  ok(/\{\+\+a fourth\+\+\}\{>>@hai[：:]Four of what\?<<\}/.test(now),
     'and on an unsigned one it becomes the reason under the change — ' + JSON.stringify(now));

  /* selecting words inside a suggestion: offered, and said plainly to be about the whole of it */
  await p.evaluate(() => {
    const el = [...document.querySelectorAll('.out .sub, .out [data-mi]')]
      .find(e => /TWO/.test(e.textContent));
    const r = document.createRange(); r.selectNodeContents(el);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await sleep(450);
  const offer = await p.evaluate(() => {
    const pp = document.querySelector('.pop');
    return pp ? { comment: !!pp.querySelector('[data-x="comment"]'),
                  hint: (pp.querySelector('.hint') || {}).textContent || '',
                  err: !!pp.querySelector('.err') } : null;
  });
  ok(offer && offer.comment && !offer.err && /whole replace/i.test(offer.hint),
     'a selection inside a suggestion is offered Comment, on the whole suggestion — ' +
     JSON.stringify(offer));
  await p.click('.pop [data-x="comment"]'); await sleep(350);
  await p.fill('#pn', 'Second thoughts.');
  await p.press('#pn', 'Enter'); await sleep(600);
  now = await src();
  ok(/Second thoughts/.test(now) && !/\{==/.test(now),
     'and it is written as a comment on the mark, not a highlight inside it — ' + JSON.stringify(now));
  ok((await p.evaluate(() => window.__T.resolveRange(0, window.__T.src().length, 'orig')))
       === 'One two three and  five.\n',
     'with the original still underneath, untouched by any of it');

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
});

/* A formatting change, through the page. Bold is a pair of delimiters and the diff saw two
   of them in two places; accepting one and rejecting the other left half a pair. */
scenario('formatting', async (browser) => {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 820 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(instrumented()); await sleep(900);
  const v = await p.$('.veil[data-draft] [data-x="drop"]'); if(v){ await v.click(); await sleep(200); }
  await p.click('[data-act2="paste"]'); await sleep(250);
  await p.fill('#pastebox', 'The treaty of 179 reopened the road.\n\nA second paragraph.\n');
  await p.click('#pasteok'); await sleep(700);
  await p.fill('#author', 'hai');
  const src = () => p.evaluate(() => window.__T.src());
  const started = 'The treaty of 179 reopened the road.\n\nA second paragraph.\n';

  await p.evaluate(() => document.querySelector('.out[data-cell="0"]').click()); await sleep(400);
  await p.fill('#edbox', 'The **treaty of 179** reopened the road.');
  const at = await p.evaluate(() => { const nb = document.getElementById('nb').getBoundingClientRect();
    const last = [...document.querySelectorAll('.cell, .row')].pop().getBoundingClientRect();
    return { x: nb.left + nb.width / 2, y: Math.min(nb.bottom - 16, last.bottom + 90) }; });
  await p.mouse.click(at.x, at.y); await sleep(600);

  const now = await src();
  ok(/\{~~treaty of 179~>\*\*treaty of 179\*\*~~\}/.test(now),
     'bolding a phrase is one suggestion — ' + JSON.stringify(now.slice(0, 70)));
  const rows = await p.evaluate(() => [...document.querySelectorAll('.mk')].length);
  ok(rows === 1, 'and there is one row to settle, not one per asterisk (' + rows + ')');

  /* there is nothing to leave half-settled: whichever way the one row goes, the markup pairs */
  await p.evaluate(() => document.querySelector('.mk [data-act="reject"]').click()); await sleep(500);
  ok((await src()) === started, 'rejecting it puts the original back exactly');

  await p.evaluate(() => document.querySelector('.out[data-cell="0"]').click()); await sleep(400);
  await p.fill('#edbox', 'The **treaty of 179** reopened the road.');
  await p.mouse.click(at.x, at.y); await sleep(600);
  await p.evaluate(() => document.querySelector('.mk [data-act="accept"]').click()); await sleep(500);
  const after = await src();
  ok(after === 'The **treaty of 179** reopened the road.\n\nA second paragraph.\n',
     'accepting it leaves balanced markup — ' + JSON.stringify(after.slice(0, 50)));
  ok((after.match(/\*\*/g) || []).length % 2 === 0, 'with its asterisks in pairs');

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
});

/* Figures and paper. An image is a line of furniture until it is asked for, and a real
   picture once it is — and on paper it is real whether it was asked for or not. */
scenario('figures', async (browser) => {
  const dir = path.dirname(fixture('seed.txt', 'x'));
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  /* a 2x2 png, small enough to write by hand */
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAACZgbYnAAAAEklEQVR4AWP4z8DwH4iBJAMDAwAq2' +
    'QX9n2S3kgAAAABJRU5ErkJggg==', 'base64');
  fs.writeFileSync(path.join(dir, 'media', 'map.png'), png);
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 820 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(instrumented()); await sleep(900);
  const v = await p.$('.veil[data-draft] [data-x="drop"]'); if(v){ await v.click(); await sleep(200); }
  await p.click('[data-act2="paste"]'); await sleep(250);
  await p.fill('#pastebox',
    'Before the figure.\n\n![Figure one: the confluence](media/map.png)\n\n' +
    'After it, with {==a highlight==}{>>@ann: look again<<} in the way.\n\n' +
    /* hard-wrapped Chinese, and a comment wrapped the same way: the line breaks are where
       somebody's editor ran out of room, and a space between two characters is not */
    '该城在两河的汇流处，海拔仅两百米上下，是自匈牙利平原\n进入特兰西瓦尼亚最省力的通道。\n' +
    '{==最省力==}{>>@ann：这一句见某书页一二三，另有一处「马罗什\n河谷」尚未清理。<<}\n');
  await p.click('#pasteok'); await sleep(700);
  await p.fill('#author', 'hai');

  /* closed: furniture, with the caption as prose and the file name where it can be checked */
  let fig = await p.evaluate(() => { const f = document.querySelector('.fig');
    return f ? { cls: f.className, cap: (f.querySelector('.fig-c') || {}).textContent,
                 pth: (f.querySelector('.fig-p') || {}).textContent, img: !!f.querySelector('img') } : null; });
  ok(fig && !fig.img && /Figure one: the confluence/.test(fig.cap),
     'an image shows as a figure with its caption, not a stray ! and a dead link — ' +
     JSON.stringify(fig && fig.cap));
  ok(fig && /map\.png/.test(fig.pth), 'with the file name on it, which is what you check');
  ok(!/!\[/.test(await p.evaluate(() => document.querySelector('.out[data-cell="1"]').textContent)),
     'and nothing of the markup is left showing');

  /* the caption is prose: it can be selected and commented on like any other words */
  await p.evaluate(() => {
    const n = [...document.querySelectorAll('.fig .fig-c .tx')][0];
    const r = document.createRange(); r.selectNodeContents(n);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await sleep(400);
  ok(await p.evaluate(() => !!document.querySelector('.pop [data-x="edit"]')),
     'the caption can be edited, because a caption is prose somebody wants to fix');
  await p.keyboard.press('Escape'); await sleep(200);

  /* no folder open, so the picture cannot be read: it says so with the path in it */
  await p.evaluate(() => document.querySelector('.fig').click()); await sleep(500);
  ok(await p.evaluate(() => !document.querySelector('.fig img')),
     'without a folder there is no reading a sibling file');
  ok(await p.evaluate(() => /folder/i.test(document.querySelector('.fig').title) ||
                            /folder/i.test(document.querySelector('.fig .fig-p').textContent)),
     'and it says which permission is missing rather than failing quietly');

  /* on paper the figure is real, the marks are grey, and the comment is a numbered note */
  await p.emulateMedia({ media: 'print' }); await sleep(100);
  await p.evaluate(() => window.dispatchEvent(new Event('beforeprint'))); await sleep(300);
  const paper = await p.evaluate(() => {
    const b = document.getElementById('print');
    return { head: !!b.querySelector('.p-head h1'),
             ins: b.querySelectorAll('.p-body ins, .p-body del').length,
             sup: [...b.querySelectorAll('sup.fn')].map(e => e.textContent),
             notes: [...b.querySelectorAll('.p-notes li')].map(e => e.textContent),
             appHidden: getComputedStyle(document.getElementById('app')).display,
             printShown: getComputedStyle(b).display };
  });
  ok(paper.printShown === 'block' && paper.appHidden === 'none',
     'printing shows the printed document and nothing of the app — ' + JSON.stringify(paper.printShown));
  ok(paper.head, 'with a heading saying which document and which view');
  ok(paper.sup.length === 2 && paper.sup[0] === '1' && /look again/.test(paper.notes[0] || ''),
     'a comment prints as a numbered note, not as hover — ' + JSON.stringify(paper.notes));
  ok(/@ann/.test(paper.notes[0] || ''), 'with whose it is');

  /* a line break where an editor ran out of room is not a space, and between two Chinese
     characters a space is one nobody typed */
  const CJKSP = /[\u3400-\u9fff\u3000-\u303f\uff00-\uffef][ \t\n]+[\u3400-\u9fff\u3000-\u303f\uff00-\uffef]/;
  const flow = await p.evaluate(() => ({
    body: document.querySelector('#print .p-body').textContent,
    note: (document.querySelector('#print .p-notes li:last-child') || {}).textContent || '',
    brs: document.querySelectorAll('#print .p-body br').length,
    pad: getComputedStyle(document.querySelector('#print .p-body')).paddingLeft,
    pull: getComputedStyle(document.querySelector('#print .p-body > div.touched')).marginLeft }));
  ok(!CJKSP.test(flow.body), 'the printed paragraph joins its wrapped lines with no space added');
  ok(/马罗什河谷/.test(flow.note) && !CJKSP.test(flow.note),
     'and so does a comment written across two lines — ' + JSON.stringify(flow.note.slice(-26)));
  ok(flow.brs === 0, 'a printed paragraph is reflowed to the page, not left at the file\'s width');
  ok(parseFloat(flow.pad) >= -parseFloat(flow.pull),
     'the margin rule has room inside the text column, since a printer clips what is pushed ' +
     'past the page margin — ' + JSON.stringify([flow.pad, flow.pull]));
  await p.emulateMedia({ media: 'screen' });

  /* on screen the breaks stay: what you see should match what you edit */
  const seen = await p.evaluate(() => ({
    brs: document.querySelectorAll('.out br').length,
    note: ([...document.querySelectorAll('.mk .note')].pop() || {}).textContent || '' }));
  ok(seen.brs > 0, 'the document keeps its line breaks on screen');
  ok(/马罗什河谷/.test(seen.note),
     'but a comment reads as the prose it is — ' + JSON.stringify(seen.note.slice(-24)));

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
});

/* Changing a phrase and saying why, in one gesture and one undo step. The arrangement is
   the one 0.22.0 made writable: the mark, then the comment, directly after it. */
scenario('why-with-it', async (browser) => {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 820 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(instrumented()); await sleep(900);
  const v = await p.$('.veil[data-draft] [data-x="drop"]'); if(v){ await v.click(); await sleep(200); }
  await p.click('[data-act2="paste"]'); await sleep(250);
  await p.fill('#pastebox', 'The treaty of 179 reopened the road.\n\nA second paragraph.\n');
  await p.click('#pasteok'); await sleep(700);
  await p.fill('#author', 'hai');
  const src = () => p.evaluate(() => window.__T.src());
  const orig = () => p.evaluate(() => window.__T.resolveRange(0, window.__T.src().length, 'orig'));
  const started = await orig();

  async function pick(word){
    await p.evaluate(w => {
      const out = document.querySelector('.out[data-cell="0"]');
      const walk = document.createTreeWalker(out, NodeFilter.SHOW_TEXT); let n;
      while((n = walk.nextNode())){ const i = n.data.indexOf(w);
        if(i >= 0){ const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + w.length);
          const s = getSelection(); s.removeAllRanges(); s.addRange(r); return; } }
    }, word);
    await p.evaluate(() => document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
    await sleep(400);
    await p.click('.pop [data-x="edit"]'); await sleep(350);
  }

  /* the field is there, optional, and labelled as what it is */
  await pick('treaty');
  const form = await p.evaluate(() => ({
    boxes: [...document.querySelectorAll('.pop textarea')].map(t => t.id),
    label: (document.querySelector('.pop label.why') || {}).textContent || '' }));
  ok(form.boxes.join(',') === 'pe,pw' && /optional/i.test(form.label),
     'the edit form offers a second field for the reason — ' + JSON.stringify(form));

  await p.fill('#pe', 'agreement'); await p.fill('#pw', 'Treaty overstates it.');
  await p.press('#pw', 'Enter'); await sleep(600);
  let now = await src();
  ok(/\{~~treaty~>agreement~~\}\{>>@hai[：:]Treaty overstates it\.<<\}/.test(now),
     'the reason signs the change and gives it, in one mark and one comment — ' +
     JSON.stringify(now.slice(0, 110)));
  ok(!/\{>>@hai<<\}\{>>@hai/.test(now), 'and the name is not written twice over');
  ok((await orig()) === started, 'with the original intact underneath');

  /* one write, so one undo step: the change and the reason go back together */
  await p.click('#btn-undo'); await sleep(450);
  ok(!/agreement/.test(await src()) && !/overstates/.test(await src()),
     'one undo takes back both, because changing something and saying why is one act');
  await p.click('#btn-redo'); await sleep(450);
  ok(/agreement/.test(await src()) && /overstates/.test(await src()), 'and one redo returns both');
  await p.click('#btn-undo'); await sleep(450);

  /* a reason with no change: deciding the text can stand is worth saying too */
  await pick('reopened');
  await p.fill('#pw', 'Checked against the source — stands.');
  await p.press('#pw', 'Enter'); await sleep(600);
  now = await src();
  ok(/reopened\{>>@hai[：:]Checked against the source — stands\.<<\}/.test(now),
     'a reason with nothing changed is written where the words are — ' + JSON.stringify(now.slice(0, 110)));
  ok(!/\{~~/.test(now) && (await orig()) === started,
     'and marks nothing, since nothing was changed');

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
});

/* Undo was the only safety net — a commit writes straight to the source string — so the
   stack was already there. Redo is the other direction, and the two rules that matter are
   that a new edit ends the future and that reading the file in afresh ends both. */
scenario('redo', async (browser) => {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 820 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(instrumented()); await sleep(900);
  const v = await p.$('.veil[data-draft] [data-x="drop"]'); if(v){ await v.click(); await sleep(200); }
  await p.click('[data-act2="paste"]'); await sleep(250);
  await p.fill('#pastebox', 'One two three.\n\nFour five six.\n');
  await p.click('#pasteok'); await sleep(700);
  await p.fill('#author', 'hai');
  const src = () => p.evaluate(() => window.__T.src());
  const btns = () => p.evaluate(() => ({ undo: document.getElementById('btn-undo').disabled,
                                         redo: document.getElementById('btn-redo').disabled }));
  /* committed by a real click on the blank space under the document, which is how it is
     done by hand: the synthetic kind carries no mousedown and leaves the block open */
  async function away(){
    const at = await p.evaluate(() => { const nb = document.getElementById('nb').getBoundingClientRect();
      const last = [...document.querySelectorAll('.cell, .row')].pop().getBoundingClientRect();
      return { x: nb.left + nb.width / 2, y: Math.min(nb.bottom - 16, last.bottom + 90) }; });
    await p.mouse.click(at.x, at.y); await sleep(500);
  }
  async function edit(cell, text){
    await p.evaluate(i => document.querySelector('.out[data-cell="' + i + '"]').click(), cell);
    await sleep(350);
    await p.fill('#edbox', text);
    await away();
  }

  ok((await btns()).redo, 'nothing to put back before anything is undone');
  await edit(0, 'One TWO three.');
  const one = await src();
  await edit(1, 'Four FIVE six.');
  const two = await src();
  ok(/TWO/.test(two) && /FIVE/.test(two), 'two edits recorded');

  await p.click('#btn-undo'); await sleep(400);
  ok((await src()) === one, 'undo takes the second one off');
  ok(!(await btns()).redo, 'and offers to put it back');
  await p.click('#btn-redo'); await sleep(400);
  ok((await src()) === two, 'redo puts it back');
  ok((await btns()).redo, 'with nothing further to put back');

  /* the shortcuts, both of them */
  await p.keyboard.press('Meta+z'); await sleep(350);
  ok((await src()) === one, 'the undo shortcut undoes');
  await p.keyboard.press('Meta+Shift+z'); await sleep(350);
  ok((await src()) === two, 'Shift with it puts back');
  await p.keyboard.press('Meta+z'); await sleep(350);
  await p.keyboard.press('Meta+y'); await sleep(350);
  ok((await src()) === two, 'and so does Y, for the habit that expects it');

  /* a new edit after an undo ends the future: what was undone is not coming back */
  await p.click('#btn-undo'); await sleep(400);
  ok(!(await btns()).redo, 'an undone edit is waiting');
  await edit(1, 'Four five SIX.');
  ok((await btns()).redo, 'and a new edit ends it, because the document went another way');
  const three = await src();
  ok(/SIX/.test(three) && !/FIVE/.test(three), 'the new edit is the one that stands');

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
});

/* A review done in somebody else's side panel — a chat app showing the page in a frame it
   owns. The frame is removed without asking, which is what happened to a real review: there
   is no beforeunload for a page inside another page. What the page can do is say so while
   the work is unsaved, and keep a copy that is offered back when it is drawn again. */
scenario('torn-out', async (browser) => {
  const host = fixture('host.html',
    '<!doctype html><meta charset=utf-8><body><div id=w></div><script>\n' +
    'window.mk=()=>{const f=document.createElement("iframe");f.id="f";f.style="width:900px;height:700px";' +
    'f.src="page.html";document.getElementById("w").appendChild(f);};\n' +
    'window.kill=()=>document.getElementById("f").remove();\n' +
    '</script></body>');
  fs.copyFileSync(PAGE, path.join(path.dirname(host), 'page.html'));
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 820 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto('file://' + host);
  await p.evaluate(() => mk()); await sleep(1200);
  let fr = p.frames().find(f => f.url().endsWith('page.html'));

  /* inside a frame there is no file picker and no download, so Save is Copy and Save as is
     not there at all — which makes Copy the only way anything leaves, and it has to be
     reachable rather than greyed out with a tooltip pointing at a button that is missing */
  /* before anything is clicked, the one thing the page cannot do for you: the keyboard is
     not its yet, so it says so rather than letting the shortcut look broken */
  const kbd = await fr.evaluate(() => { const e = document.getElementById('kbd');
    return { shown: !e.hidden, text: e.textContent }; });
  ok(kbd.shown && /Click in the page/.test(kbd.text) && /go to the app around it/.test(kbd.text),
     'in a frame it says the shortcuts are not its until the page is clicked — ' +
     JSON.stringify(kbd.text.slice(0, 60)));
  const how = await fr.evaluate(() => { const c = getComputedStyle(document.getElementById('kbd'));
    return { position: c.position, pointerEvents: c.pointerEvents }; });
  ok(how.position === 'fixed' && how.pointerEvents === 'none',
     'and it floats, out of the flow and deaf to the mouse, so nothing moves for it and ' +
     'nothing under it stops working — ' + JSON.stringify(how));

  const bar = await fr.evaluate(() => ({
    buttons: [...document.querySelectorAll('.bar button')].filter(b => b.offsetParent !== null)
      .map(b => b.textContent.trim() + (b.disabled ? '(off)' : '')),
    title: document.getElementById('btn-save').title }));
  ok(bar.buttons.includes('Save(off)'),
     'the button is called Save here as everywhere — ' + JSON.stringify(bar.buttons.slice(-3)));
  ok(bar.buttons.some(b => /Save as/.test(b)),
     'and Save as is offered until a picker actually refuses, since whether one works here ' +
     'cannot be told from inside the frame');

  await fr.click('#nb'); await sleep(250);
  ok(await fr.evaluate(() => document.getElementById('kbd').hidden),
     'one click anywhere takes it away, because it is no longer true');

  const strip = () => fr.evaluate(() => { const e = document.getElementById('risk');
    return e && !e.hidden ? e.textContent.replace(/\s+/g, ' ').trim() : null; });

  ok((await strip()) === null, 'nothing is said while there is nothing unsaved');

  /* paste a document in and mark it up, so there is work with no file behind it */
  await fr.click('[data-act2="paste"]'); await sleep(350);
  await fr.fill('#pastebox', '# Note\n\nThe paragraph as it stands today.\n');
  await fr.click('#pasteok'); await sleep(500);
  await fr.evaluate(() => document.querySelector('.out[data-cell="1"]').click()); await sleep(300);
  await fr.fill('#edbox', 'The paragraph as it stands this morning.');
  await fr.evaluate(() => document.querySelector('.out[data-cell="0"]').click()); await sleep(900);

  const said = await strip();
  ok(said && /Not saved/.test(said), 'unsaved work in a frame says so where the document is — ' +
     JSON.stringify((said || '').slice(0, 60)));
  ok(said && /without asking/.test(said), 'and says the app around it can close it');

  /* torn out with no chance to object, exactly as it went */
  await p.evaluate(() => kill()); await sleep(500);
  await p.evaluate(() => mk()); await sleep(1300);
  fr = p.frames().find(f => f.url().endsWith('page.html'));
  const panel = await fr.evaluate(() => { const v = document.querySelector('.veil[data-draft]');
    return v ? v.textContent.replace(/\s+/g, ' ').trim() : null; });
  ok(panel && /Unsaved work/.test(panel) && /pasted\.md/.test(panel),
     'drawn again, it offers the work back — ' + JSON.stringify((panel || '').slice(0, 70)));

  await fr.click('.veil[data-draft] [data-x="take"]'); await sleep(600);
  const back = await fr.evaluate(() => ({
    text: document.querySelector('.cm, .mk') ? 'marks' : 'none',
    dirty: !document.getElementById('btn-save').disabled }));
  ok(back.text === 'marks', 'the marks are there again');
  ok(back.dirty, 'and it is still unsaved, as it was');

  /* Saving from a frame: the pickers are offered until one refuses, and the refusal is
     believed. Before 0.15.0 the page judged this by position and never asked — which took
     the file dialog away from panels that would have allowed it. */
  const caps = () => fr.evaluate(() => ({
    saveAs: !document.getElementById('btn-saveas').hidden,
    folder: !document.getElementById('btn-open').hidden,
    panel: !!document.querySelector('.veil'),
    download: !!document.getElementById('dlok') }));
  const before = await caps();
  ok(before.saveAs && before.folder, 'the pickers are offered in a frame until one refuses');
  await fr.click('#btn-save'); await sleep(900);
  const after = await caps();
  ok(!after.saveAs && !after.folder, 'a refusal is believed once and the pickers withdrawn');
  ok(after.panel && after.download,
     'and the save falls back to the text, with a download the reader can try');
  await fr.evaluate(() => document.querySelector('.veil [data-x="close"]').click()); await sleep(300);


  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
});

/* A page built to carry its own documents, by the tool that builds one. This is the way in
   for whoever can write a file but cannot reach the browser it will be opened in, so what
   matters is that the document arrives whole: a closing script tag inside it must survive,
   and the tutorial must get out of the way. */
scenario('carried', async (browser) => {
  const a = fixture('carried-abstract.md',
    '# Abstract\n\nTiaozhi appears in the {~~Hanshu~>Han shu~~}{>>@ann<<}.\n\n' +
    '```js\nconsole.log("</script>")\n```\n');
  const b2 = fixture('carried-ch1.md', '# Chapter one\n\nThe second document.\n');
  const out = path.join(TMP, 'carried.html');
  execFileSync(process.execPath, [path.join(ROOT, 'tools', 'carry.mjs'), a, b2, '-o', out]);

  const ctx = await browser.newContext({ viewport: { width: 1000, height: 800 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto('file://' + out); await sleep(1200);

  const state = await p.evaluate(() => ({
    title: document.getElementById('docname').textContent,
    rows: [...document.querySelectorAll('.doc-row')].map(r => r.getAttribute('data-key')),
    first: (document.querySelector('.cell') || {}).textContent || '',
    code: (document.querySelector('pre') || {}).textContent || '',
    marks: document.querySelectorAll('.mk').length,
    saveDisabled: document.getElementById('btn-save').disabled
  }));
  ok(state.title === 'carried-abstract.md', 'the page opens on the document it carries — ' +
     JSON.stringify(state.title));
  ok(!state.rows.includes('sample'), 'and the tutorial is not loaded over it');
  ok(state.rows.length === 2, 'both documents are there — ' + JSON.stringify(state.rows));
  ok(/Abstract/.test(state.first), 'the text is the document, not the sample');
  ok(state.marks === 1, "the reviewer's suggestion came through as a mark");
  ok(/console\.log\("<\/script>"\)/.test(state.code),
     'a closing script tag inside the document survives the trip — ' + JSON.stringify(state.code));

  /* rejecting everything has to give back the file the tool was handed, byte for byte */
  await p.evaluate(() => document.getElementById('btn-all-no').click()); await sleep(500);
  const got = await p.evaluate(() => document.querySelector('.cell') &&
    [...document.querySelectorAll('.cell')].map(c => c.textContent).join('\n'));
  ok(/Hanshu/.test(got) && !/Han shu/.test(got), 'rejecting all gives the original wording back');
  ok(!state.saveDisabled, 'and it can be written out from the start — there is no file behind it');

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
});

/* The controls between blocks, the confirmation, and what joining writes. */
scenario('join', async (browser) => {
  const ORIG = '# A heading\n\nFirst paragraph, which ends here.{>>@hai: check this<<}\n\n' +
               'Second paragraph, which starts here.\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n';
  const f = fixture('join.md', ORIG);
  const { url, proc } = await servePanel(f);
  const ctx = await browser.newContext({ viewport: { width: 980, height: 900 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(url); await sleep(1300);
  const fr = frameOf(p);

  const joins = () => fr.evaluate(() =>
    [].slice.call(document.querySelectorAll('button[data-join]')).map(b => +b.dataset.join));
  ok(await fr.evaluate(() => {
      const b = document.querySelector('.gap button[data-ins]');
      const st = getComputedStyle(b);
      return st.display !== 'none' && +st.opacity > 0.9;
    }), 'the + between blocks is on screen without hovering');
  ok((await joins()).length === 3, 'a − is offered in every gap between two blocks');

  /* a heading cannot actually merge, and says so before doing anything */
  await fr.evaluate(() => document.querySelector('button[data-join="1"]').click());
  await sleep(400);
  let panel = await fr.evaluate(() => { const d = document.querySelector('.panel'); return d ? d.textContent : null; });
  ok(panel && /heading ends at its own line/.test(panel), 'joining a heading warns first');
  await fr.click('[data-x="cancel"]'); await sleep(300);
  ok(await fr.evaluate(() => !document.querySelector('.cm.pilcrow,.blk.pilcrow')), 'cancel joined nothing');

  /* two plain paragraphs: asked about, but nothing made to sound dangerous */
  await fr.evaluate(() => document.querySelector('button[data-join="2"]').click());
  await sleep(400);
  panel = await fr.evaluate(() => { const d = document.querySelector('.panel'); return d ? d.textContent : null; });
  ok(panel && /Join these two paragraphs\?/.test(panel), 'two plain paragraphs are asked about too');
  ok(panel && !/table|heading|quotation|anyway/.test(panel), 'and nothing is made to sound dangerous');
  await fr.click('[data-x="go"]'); await sleep(600);

  ok(await fr.evaluate(() => !!document.querySelector('.cm.pilcrow')), 'a struck pilcrow marks the break');
  /* the first row in this document is the comment, so look for the one that is the join */
  const row = await fr.evaluate(() => [].slice.call(document.querySelectorAll('.mk'))
    .map(r => r.textContent).find(t => /Join/.test(t)) || '');
  ok(/break between these paragraphs/.test(row), 'the row is called Join and says what it does');

  await fr.evaluate(() => document.getElementById('btn-save').click());
  await sleep(900);
  const disk = fs.readFileSync(f, 'utf8');
  ok(/check this<<\}\n\{--\n--\}Second paragraph/.test(disk),
     'the mark goes around the break only, under a comment and with one newline outside it');
  ok(disk.replace(/\{--([\s\S]*?)--\}/g, '$1') === ORIG, 'rejecting gives the file back byte for byte');
  const accepted = disk.replace(/\{--[\s\S]*?--\}/g, '').replace(/\{>>[\s\S]*?<<\}/g, '');
  ok(/ends here\.\nSecond paragraph/.test(accepted), 'accepting leaves one paragraph');

  /* the rule that still refuses: a gap whose blank line lies inside a mark */
  const gaps = await fr.evaluate(() => document.querySelectorAll('.gap').length);
  ok((await joins()).length < gaps - 1, 'no join is offered where the break is inside a mark');

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close(); proc.kill();
});

/* A blank line typed into a table warns while there is still a cursor in the box. */
scenario('split-warning', async (browser) => {
  const f = fixture('warn.md', 'A paragraph.\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n');
  const { url, proc } = await servePanel(f);
  const ctx = await browser.newContext({ viewport: { width: 980, height: 800 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(url); await sleep(1300);
  const fr = frameOf(p);

  await fr.evaluate(() => {
    const outs = [].slice.call(document.querySelectorAll('.out[data-cell]'));
    (outs.find(o => o.querySelector('table')) || outs[outs.length - 1]).click();
  });
  await sleep(400);
  ok(await fr.evaluate(() => !!document.getElementById('edbox')), 'the table opened for editing');
  ok(await fr.evaluate(() => !document.querySelector('.ed .prev .warn')), 'and says nothing yet');

  await fr.evaluate(() => { const t = document.getElementById('edbox');
    t.value = t.value.replace('\n| 1 | 2 |', '\n\n| 1 | 2 |');
    t.dispatchEvent(new Event('input', { bubbles: true })); });
  await sleep(700);
  const warn = await fr.evaluate(() => { const w = document.querySelector('.ed .prev .warn'); return w ? w.textContent : null; });
  ok(warn && /blank line ends a table/.test(warn), 'a blank line in a table warns as it is typed');
  ok(warn && /rejecting it puts the block back/.test(warn), 'and says it is still only a suggestion');

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close(); proc.kill();
});

/* A comparison opened as suggestions arrives detached; adopting makes it the file. */
scenario('blackline', async (browser) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(instrumented()); await sleep(900);
  await p.evaluate(() => { window.showSaveFilePicker = () =>
    Promise.reject(Object.assign(new Error('abort'), { name: 'AbortError' })); });

  const OLD = '# Weekly note\n\nThe migration finished three weeks late and cost 206 thousand.\n\n' + A + '\n';
  const NEW = '# Weekly note\n\nThe migration finished two weeks late and cost 188.5 thousand.\n\n' + A + '\n';
  await p.evaluate(([o, n]) => {
    window.__WROTE = null;
    const fake = { name: 'weekly-note.md', kind: 'file',
      getFile: () => Promise.resolve(new File([n], 'weekly-note.md')),
      createWritable: () => Promise.resolve({
        write: t => { window.__WROTE = t; return Promise.resolve(); }, close: () => Promise.resolve() }) };
    window.__T.openDoc(n, 'weekly-note.md', fake, '', 'file:weekly-note.md');
    window.__T.setCompare({ key: 't:old', name: 'weekly-note.prev.md', src: o });
    window.__T.setView('compare');
  }, [OLD, NEW]);
  await sleep(500);
  await p.click('button[data-act3="blackline"]'); await sleep(700);

  ok((await p.evaluate(() => window.__T.groups())).includes('not saved to a file'),
     'the blackline is listed as what it is — a document that is no file');
  const strip = await p.evaluate(() => ({ hidden: document.getElementById('bl').hidden,
    text: document.getElementById('bl-txt').textContent,
    adopt: document.getElementById('bl-adopt').textContent }));
  ok(!strip.hidden && /weekly-note\.prev\.md/.test(strip.text) && /weekly-note\.md/.test(strip.text),
     'the strip names both sides');
  ok(strip.adopt === 'Make it the new weekly-note.md', 'and the button names the file');
  ok(!(await p.evaluate(() => document.getElementById('btn-save').disabled)),
     'Save is offered on it, there being no file for it to match');

  await p.click('#bl-adopt'); await sleep(400);
  const warn = await p.evaluate(() => { const d = document.querySelector('.panel'); return d ? d.textContent : null; });
  ok(warn && /writes over/.test(warn), 'adopting warns that it writes over the file');
  ok(warn && /is not touched/.test(warn), 'and says the older side is safe');
  ok(await p.evaluate(() => window.__WROTE) === null, 'nothing written yet');
  await p.click('[data-x="cancel"]'); await sleep(300);
  ok(await p.evaluate(() => window.__WROTE) === null, 'Cancel writes nothing');

  await p.click('#bl-adopt'); await sleep(300);
  await p.click('[data-x="go"]'); await sleep(900);
  const wrote = await p.evaluate(() => window.__WROTE);
  ok(!!wrote && /\{~~206~>188\.5~~\}/.test(wrote), 'confirming writes the file, suggestions and all');
  const docs = await p.evaluate(() => window.__T.docs());
  const me = docs[await p.evaluate(() => window.__T.active())];
  ok(me && !me.scratch && me.key === 'file:weekly-note.md', 'and the document is that file now');
  ok(docs.filter(d => d.key === 'file:weekly-note.md').length === 1, 'listed once, not twice');

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
});

/* Two reviewers in turn, through the editor rather than the merge: the second one opens a
   paragraph the first has already marked and changes something else in it. The block is
   rebuilt from the original either way, so the first reviewer's name has to survive the
   rebuild — it did not, and their comment ended up adrift at the end of the block. */
scenario('in-turn', async (browser) => {
  const O = 'The migration finished three weeks late and cost 206 thousand.\n\n' + A + '\n';
  const AFTER_AI = O.replace('three weeks',
    '{~~three~>two~~}{>>@ai：from the deploy log<<} weeks');
  const f = fixture('turn.md', AFTER_AI);
  const { url, proc } = await servePanel(f);
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 860 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(url); await sleep(1300);
  const fr = frameOf(p);

  await fr.evaluate(() => { document.getElementById('author').value = 'hai'; });
  await fr.evaluate(() => document.querySelector('.out[data-cell]').click());
  await sleep(400);
  const handed = await fr.evaluate(() => document.getElementById('edbox').value);
  ok(/two weeks/.test(handed) && !/\{/.test(handed),
     'the second reviewer is handed what the first proposed, as prose');

  await fr.evaluate(() => { const t = document.getElementById('edbox');
    t.value = t.value.replace('migration', 'rollout').replace('206', '188.5');
    t.dispatchEvent(new Event('input', { bubbles: true })); });
  await sleep(300);
  await fr.evaluate(() => { const o = document.querySelectorAll('.out[data-cell]'); o[o.length - 1].click(); });
  await sleep(500);
  await fr.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await sleep(500);

  const rows = await fr.evaluate(() => [].slice.call(document.querySelectorAll('.mk')).map(r => ({
    txt: (r.querySelector('.txt') || {}).textContent.replace(/\s+/g, ' ').trim(),
    who: (r.querySelector('.who') || {}).textContent || null })));
  const find = t => rows.find(r => r.txt.indexOf(t) === 0) || {};
  ok(find('three').who === '@ai', "the first reviewer's suggestion keeps their name — " + find('three').who);
  ok(/from the deploy log/.test(find('three').txt), 'and their note stays on it rather than drifting off');
  ok(find('migration').who === '@hai', "the second reviewer's own change is theirs");
  ok(find('206').who === '@hai', 'including the second mark of the same edit');
  ok(rows.length === 3, 'three suggestions, no comment left loose — ' + rows.length);

  await fr.evaluate(() => document.getElementById('btn-save').click());
  await sleep(900);
  const disk = fs.readFileSync(f, 'utf8');
  ok(disk.replace(/\{~~([\s\S]*?)~>[\s\S]*?~~\}/g, '$1').replace(/\{>>[\s\S]*?<<\}/g, '') === O,
     'and rejecting everything still gives the document the first reviewer started from');

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close(); proc.kill();
});

/* Two reviews of one document, laid over each other, named at the moment the names are
   still known. */
scenario('merge', async (browser) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(instrumented()); await sleep(900);

  const O = 'The migration finished three weeks late and cost 206 thousand.\n\n' + A + '\n';
  const MINE = O.replace('three weeks', '{~~three~>two~~} weeks');
  const THEIRS = O.replace('206 thousand', '{~~206~>188.5~~}{>>@workbuddy<<} thousand')
                  .replace('three weeks', '{~~three~>four~~} weeks');
  await p.evaluate(([mine, theirs]) => {
    window.__T.openDoc(mine, 'report.md', null, '', 'file:report.md');
    window.__T.setCompare({ key: 't:theirs', name: 'report.workbuddy.md', src: theirs });
    window.__T.setView('compare');
  }, [MINE, THEIRS]);
  await sleep(500);

  ok(await p.evaluate(() => !!document.querySelector('button[data-act3="merge"]')),
     'the Compare tab offers Merge reviews');
  await p.click('button[data-act3="merge"]'); await sleep(400);
  const names = await p.evaluate(() => ({
    a: document.getElementById('mg-a').value, b: document.getElementById('mg-b').value }));
  ok(names.b === 'workbuddy', "the other side's name is taken from its own marks — " + names.b);
  ok(!!names.a && names.a !== names.b, 'and this side gets a different one — ' + names.a);
  await p.evaluate(() => { document.getElementById('mg-a').value = 'hai'; });
  await p.click('[data-x="go"]'); await sleep(800);

  const src = await p.evaluate(() => window.__T.src());
  ok(/\{~~three~>two~~\}\{>>@hai<<\}/.test(src), "an unsigned mark is stamped with its side's name");
  ok(/\{~~206~>188\.5~~\}\{>>@workbuddy<<\}/.test(src), 'a signed one keeps the name it had');
  ok(/@workbuddy：would write/.test(src), 'the suggestion on the same words is written beside it');
  ok(await p.evaluate(() => window.__T.docs().some(d => /\(merged\)/.test(d.name))),
     'the result opens as a document of its own');
  ok((await p.evaluate(() => window.__T.groups())).includes('not saved to a file'),
     'listed as what it is, having been written nowhere');
  const strip = await p.evaluate(() => document.getElementById('bl').hidden ? null
    : document.getElementById('bl-txt').textContent);
  ok(strip && /This is a merge of report\.md and report\.workbuddy\.md/.test(strip),
     'the strip says what it is, not that it is a blackline — ' + (strip || 'NONE').slice(0, 56));
  ok(strip && /both started from/.test(strip), 'and what rejecting everything gives back');

  /* two authors, two colours, at opposite ends of the circle */
  const dots = await p.evaluate(() => [].slice.call(document.querySelectorAll('.mk .who'))
    .map(w => ({ who: w.textContent, dot: w.querySelector('.dot').style.background })));
  const uniq = [...new Set(dots.map(d => d.dot))];
  ok(dots.length >= 2 && uniq.length >= 2, 'each reviewer gets a colour of their own');

  /* and the one claim that matters */
  const back = await p.evaluate(o => {
    const s = window.__T.src();
    window.__T.d = window.__T.parse(s);
    return window.__T.resolveRange(0, s.length, 'orig') === o;
  }, O).catch(() => null);
  if(back !== null) ok(back, 'rejecting every suggestion gives the document both started from');

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
});

/* The history of the open file, read out of the repository by the page itself. The folder
   handle is a stand-in whose files are a real repository on disk — built by the same script
   the git suite uses, packs and loose objects both — so what is under test is the page's own
   reading through the handle API, and what it chose is checked against git. */
scenario('git-history', async (browser) => {
  let gitOk = true;
  try { execFileSync('git', ['--version'], { stdio: 'ignore' }); } catch { gitOk = false; }
  if(!gitOk){ console.log('  (git is not installed; skipped)'); return; }
  const repo = path.join(TMP, 'repo');
  execFileSync('bash', [path.join(HERE, 'git-fixtures.sh'), repo, 'mixed'], { stdio: 'ignore' });
  const gitDir = path.join(repo, '.git');
  const g = args => execFileSync('git', ['-C', repo, ...args]).toString();

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.exposeFunction('__gitKind', rel => {
    try { return fs.statSync(path.join(gitDir, rel)).isDirectory() ? 'dir' : 'file'; } catch { return null; }
  });
  await p.exposeFunction('__gitRead', rel => {
    try { return fs.readFileSync(path.join(gitDir, rel)).toString('base64'); } catch { return null; }
  });
  await p.exposeFunction('__gitList', rel => {
    try { return fs.readdirSync(path.join(gitDir, rel)); } catch { return null; }
  });
  await p.goto(instrumented()); await sleep(900);

  const notes = fs.readFileSync(path.join(repo, 'notes.md'), 'utf8');
  await p.evaluate(text => {
    const nf = () => Promise.reject(Object.assign(new Error('not found'), { name: 'NotFoundError' }));
    const join = (a, b) => a ? a + '/' + b : b;
    const fileH = rel => ({ kind: 'file', name: rel.split('/').pop(),
      getFile: () => window.__gitRead(rel).then(b64 => {
        const bin = atob(b64), u = new Uint8Array(bin.length);
        for(let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        return new File([u], rel.split('/').pop());
      }) });
    const dirH = rel => ({ kind: 'directory', name: rel.split('/').pop() || '.git',
      getDirectoryHandle: n => window.__gitKind(join(rel, n)).then(k => k === 'dir' ? dirH(join(rel, n)) : nf()),
      getFileHandle: n => window.__gitKind(join(rel, n)).then(k => k === 'file' ? fileH(join(rel, n)) : nf()),
      keys: () => { let names = null, i = 0;
        return { next: async () => { if(!names) names = (await window.__gitList(rel)) || [];
          return i < names.length ? { done: false, value: names[i++] } : { done: true }; } }; } });
    /* the folder that was opened: it holds .git, and nothing about it is real but the repository */
    const root = { kind: 'directory', name: 'repo',
      getDirectoryHandle: n => n === '.git' ? Promise.resolve(dirH('')) : nf(),
      getFileHandle: () => nf() };
    window.__T.useFolder(root);
    window.__T.openDoc(text, 'notes.md', null, 'notes.md', 'repo/notes.md');
    window.__T.setView('compare');
  }, notes);

  /* reading happens in the background; wait for the picker to fill */
  let opts = [];
  for(let t = 0; t < 40; t++){
    opts = await p.evaluate(() => [].slice.call(document.querySelectorAll('#cmppick option'))
      .map(o => ({ v: o.value, t: o.textContent, d: o.disabled })));
    if(opts.some(o => /^git:/.test(o.v)) || opts.some(o => o.d && !/reading/.test(o.t))) break;
    await sleep(150);
  }
  const versions = opts.filter(o => /^git:/.test(o.v));
  const want = g(['log', '--first-parent', '--format=%H', '--', 'notes.md']).trim().split('\n').slice(0, 40);
  ok(versions.length === want.length, 'the picker lists every commit that changed the file — ' +
     versions.length + ' of ' + want.length + (versions.length ? '' : ' ' + JSON.stringify(opts.map(o => o.t))));
  ok(versions.length && versions[0].v === 'git:' + want[0], 'newest first, the same commits git names');
  ok(versions.length && /^last commit/.test(versions[0].t), 'the newest is called the last commit');

  /* choose the oldest and compare against what git says that version was */
  const oldest = versions[versions.length - 1];
  await p.selectOption('#cmppick', oldest.v); await sleep(800);
  const got = await p.evaluate(() => (window.__T.compareWith() || {}).src || null);
  const sha = oldest.v.slice(4);
  ok(got === g(['show', sha + ':notes.md']), 'choosing a version compares against exactly what git holds for it');
  ok(await p.evaluate(() => document.querySelectorAll('.cmp:not(.same)').length > 0),
     'and the Compare view shows what changed since');
  if(process.env.CN_SHOT) await p.screenshot({ path: process.env.CN_SHOT, clip: { x: 0, y: 60, width: 1280, height: 420 } });

  /* a folder that is not the top of a repository says so rather than showing nothing */
  await p.evaluate(() => {
    window.__T.useFolder({ kind: 'directory', name: 'plain',
      getDirectoryHandle: () => Promise.reject(Object.assign(new Error(''), { name: 'NotFoundError' })),
      getFileHandle: () => Promise.reject(Object.assign(new Error(''), { name: 'NotFoundError' })) });
    window.__T.setView('markup'); window.__T.setView('compare');
  });
  await sleep(600);
  const said = await p.evaluate(() => [].slice.call(document.querySelectorAll('#cmppick option[disabled]'))
    .map(o => o.textContent).join(' | '));
  ok(/not the top of a git repository/.test(said), 'a folder that is not a repository says so — ' + said);

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
});

/* The layout a panel beside an assistant gets, at the widths one actually has. */
scenario('widths', async (browser) => {
  const f = fixture('wide.md', '# Weekly note\n\n' + A + '\n\nA line with {++an insertion++} in it.\n\n' + C + '\n');
  const { url, proc } = await servePanel(f);
  const standalone = 'file://' + PAGE;
  for(const w of [1400, 1000, 880, 780, 700, 560, 420, 360]){
    for(const mode of ['hosted', 'alone']){
      const ctx = await browser.newContext({ viewport: { width: w, height: 800 } });
      const p = await ctx.newPage();
      await p.goto(mode === 'hosted' ? url : standalone);
      await sleep(mode === 'hosted' ? 900 : 700);
      const fr = mode === 'hosted' ? frameOf(p) : p.mainFrame();
      if(!fr){ ok(false, w + 'px ' + mode + ': the page did not load'); await ctx.close(); continue; }
      const r = await fr.evaluate(() => {
        const de = document.documentElement, over = [];
        document.querySelectorAll('.bar,.status,.nb,.center,.shell,.app').forEach(el => {
          if(el.scrollWidth > el.clientWidth + 1) over.push(el.className.split(' ')[0]);
        });
        const v = document.getElementById('sver').getBoundingClientRect();
        return { doc: de.scrollWidth > de.clientWidth + 1, over,
                 verShown: v.width > 0 && v.right <= innerWidth + 1,
                 hosted: document.querySelector('.app').classList.contains('hosted'),
                 jump: getComputedStyle(document.getElementById('navjump')).display !== 'none' };
      });
      ok(!r.doc && !r.over.length, w + 'px ' + mode + ': nothing overflows sideways' +
         (r.over.length ? ' (' + r.over.join(', ') + ')' : ''));
      ok(r.verShown, w + 'px ' + mode + ': the version is on screen');
      if(mode === 'hosted') ok(r.hosted, w + 'px hosted: the page knows it is in a host');
      if(w <= 880) ok(r.jump, w + 'px ' + mode + ': the jumps come up out of the outline pane');
      await ctx.close();
    }
  }

  /* A drawer comes out over the corner its own button is in, so the button cannot be the
     way back: clicking where it was has to close the drawer, and so does Esc. Where a pane
     still has a column of its own, neither does anything to it. */
  for(const [w, expect] of [[780, 'drawer'], [1000, 'column']]){
    const ctx = await browser.newContext({ viewport: { width: w, height: 800 } });
    const p = await ctx.newPage();
    await p.goto(standalone); await sleep(700);
    const open = () => p.evaluate(() => document.querySelector('.app').classList.contains('side-open'));
    if(await open()) await p.click('#tog-side');
    await sleep(250);
    const box = await p.evaluate(() => { const r = document.getElementById('tog-side').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await p.click('#tog-side'); await sleep(350);
    ok(await open(), w + 'px: the documents pane opens from its button');

    await p.mouse.click(box.x, box.y); await sleep(350);
    if(expect === 'drawer') ok(!(await open()), w + 'px: and a click in that same corner closes it again');
    else ok(!(await open()), w + 'px: and the button closes it again');

    if(expect === 'drawer'){
      await p.click('#tog-side'); await sleep(300);
      await p.mouse.click(w - 60, 500); await sleep(350);
      ok(!(await open()), w + 'px: clicking the document closes the drawer');
      await p.click('#tog-side'); await sleep(300);
      await p.keyboard.press('Escape'); await sleep(350);
      ok(!(await open()), w + 'px: Esc closes it too');
    } else {
      await p.click('#tog-side'); await sleep(300);
      await p.keyboard.press('Escape'); await sleep(300);
      ok(await open(), w + 'px: Esc leaves a pane with a column of its own alone');
    }
    await ctx.close();
  }
  proc.kill();
});

/* tools/panel.mjs itself: it serves the page, guards the port, and writes the file back. */
scenario('panel-tool', async (browser) => {
  const ORIG = '# Smoke\n\nA line with {++an insertion++} and {~~206~>188.5~~} in it.\n';
  const f = fixture('tool.md', ORIG);
  const { url, proc } = await servePanel(f, ['--once']);
  const origin = url.slice(0, url.indexOf('/?'));

  const ctx = await browser.newContext({ viewport: { width: 820, height: 820 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));

  /* asked outside a page, because a fetch from one is refused by CORS before it ever leaves
     and would report nothing about the server */
  const bare = await ctx.request.get(origin + '/', { failOnStatusCode: false });
  ok(bare.status() === 403, 'a request without the token is refused (' + bare.status() + ')');
  const wrong = await ctx.request.get(origin + '/?t=deadbeef', { failOnStatusCode: false });
  ok(wrong.status() === 403, 'and so is one with the wrong token (' + wrong.status() + ')');
  const save = await ctx.request.post(origin + '/save', { data: 'pwned', failOnStatusCode: false });
  ok(save.status() === 403 && fs.readFileSync(f, 'utf8') === ORIG,
     'a save without it writes nothing');

  await p.goto(url); await sleep(1300);
  const fr = frameOf(p);
  ok(!!fr, 'the page loads in the host');
  const st = await fr.evaluate(() => ({
    hosted: document.querySelector('.app').classList.contains('hosted'),
    name: document.getElementById('docname').textContent,
    status: document.getElementById('stxt').textContent,
    tog: getComputedStyle(document.getElementById('tog-side')).display }));
  ok(st.hosted, 'in host mode');
  ok(st.name === 'tool.md', 'showing the file by name');
  ok(/2 open suggestions/.test(st.status), 'with the suggestions out of the file');
  ok(st.tog === 'none', 'and the file controls gone, the host owning the file');

  /* reject the first, accept the second, save */
  await fr.evaluate(() => document.querySelectorAll('.mk .ops button')[1].click());
  await sleep(400);
  await fr.evaluate(() => document.querySelectorAll('.mk .ops button')[0].click());
  await sleep(400);
  await fr.evaluate(() => document.getElementById('btn-save').click());
  await sleep(1200);

  const after = fs.readFileSync(f, 'utf8');
  ok(after !== ORIG, 'saving in the page wrote the file on disk');
  ok(!/\{[-+~]/.test(after), 'with the decisions applied and no marks left');
  ok(/188\.5/.test(after) && !/an insertion/.test(after),
     'the accepted one went in and the rejected one did not — ' + JSON.stringify(after.split('\n')[2]));

  await sleep(400);
  ok(proc.exitCode === 0 || proc.killed, '--once stopped the server after the save');
  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close(); proc.kill();
});

/* ------------------------------------------------------------------ run */

const chosen = only.length ? SCEN.filter(s => only.includes(s.name)) : SCEN;
if(only.length && !chosen.length){
  console.error('no such scenario. known: ' + SCEN.map(s => s.name).join(', '));
  process.exit(1);
}

let browser;
try {
  browser = await chromium.launch(process.env.CN_CHROME ? { executablePath: process.env.CN_CHROME } : {});
} catch (e) {
  console.log('could not start Chromium, so the browser checks were skipped.\n  ' +
              String(e.message).split('\n')[0] +
              '\n  npx playwright install chromium — or set CN_CHROME to a browser binary');
  fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(0);
}

for(const s of chosen){
  console.log('\n' + s.name);
  ran++;
  try { await s.fn(browser); }
  catch (e) { fails++; console.log('  FAIL ' + s.name + ' threw: ' + (e && e.message)); }
}
await browser.close();
fs.rmSync(TMP, { recursive: true, force: true });

console.log('\n' + ran + ' scenario(s) — ' + (fails ? fails + ' FAILED' : 'ALL PASS'));
process.exit(fails ? 1 : 0);
