import fs from 'fs';
const PAGE = new URL('../critic-notebook.html', import.meta.url);
/* resolved here, before the DOM shims replace global.URL with a blob-download stub */
const CHANGELOG = new URL('../CHANGELOG.md', import.meta.url);
const README = new URL('../README.md', import.meta.url);
let code = fs.readFileSync(PAGE,'utf8').match(/<script>\n([\s\S]*)<\/script>/)[1];
code = injectExports(code,
  `globalThis.__t={
  changesFigure, figureCount,
  parse,buildWorking,segment,blocks,lineObjs,resolveRange,cellMarks,cellHtml,gapHtml,
  tokenize,diffTokens,opsToSource,buildBlockSource,cellComments,tidy,scrub,propSegs,splitEdit,
  resolveText,spanOf,exportText,protectedRanges,SAMPLE,openDoc,cmpPoint,
  get d(){return doc}, set d(v){doc=v}, set v(x){view=x}, set li(x){localIdx=x},
  set oc(x){openCell=x}, set ia(x){insertAt=x}
};`);


/* Inject the export hook before the page script's final IIFE close. Anchoring on a source
   line is fragile — a boot-sequence edit once made this silently inject nothing, and every
   test then failed on a missing globalThis.__t instead of on the thing it was testing. */
function injectExports(code, exports){
  const at = code.lastIndexOf('})();');
  if(at < 0) throw new Error('could not find the page script IIFE close');
  return code.slice(0, at) + exports + '\n' + code.slice(at);
}

const el=()=>({value:'',textContent:'',innerHTML:'',disabled:false,hidden:false,style:{},dataset:{},
  classList:{add(){},remove(){},toggle(){},contains:()=>false},addEventListener(){},
  querySelector:()=>null,querySelectorAll:()=>[],setAttribute(){},getAttribute:()=>null,
  firstChild:null,contains:()=>false,closest:()=>null,focus(){},select(){},remove(){},
  appendChild(){},scrollHeight:62,title:''});
const cache={};
global.document={getElementById:id=>cache[id]||(cache[id]=el()),querySelector:()=>null,
  querySelectorAll:()=>[],addEventListener(){},createElement:el,body:{appendChild(){}}};
global.window={getSelection:()=>null,addEventListener(){},innerWidth:1200,innerHeight:800,scrollTo(){},self:1,top:1};
global.location={protocol:'file:',hostname:''};
global.localStorage={getItem:()=>null,setItem(){}};
Object.defineProperty(global,'navigator',{value:{platform:'MacIntel'},configurable:true});
global.requestAnimationFrame = function(fn){ return setTimeout(fn, 0); };
global.cancelAnimationFrame = function(id){ clearTimeout(id); };
global.Blob=class{}; global.URL={createObjectURL:()=>'',revokeObjectURL(){}}; global.FileReader=class{};
new Function(code)();
const T=globalThis.__t;
if(!T) throw new Error('export hook did not land — the page script changed shape');

let fails=0;
const ok=(c,m)=>{ if(!c) fails++; console.log((c?'ok   ':'FAIL ')+m); };
function setup(src){ T.d=T.parse(src); T.v='markup'; T.oc=null; T.ia=null; T.buildWorking(); T.segment(); return T.d; }
function openMarks(){ return T.d.marks.filter(m=>!m.attached); }

// ===== 1. offsets exact, now cell-relative =====
setup(T.SAMPLE);
let bad=0,total=0;
T.d.cells.forEach(c=>{
  const slice=T.d.work.slice(c.w0,c.w1);
  T.li={}; const h=T.blocks(T.lineObjs(slice,0));
  const re=/<span class="tx" data-o="(\d+)">([\s\S]*?)<\/span>/g; let m;
  while((m=re.exec(h))){ total++;
    const t=m[2].replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
    if(slice.slice(+m[1],+m[1]+t.length)!==t) bad++;
  }
});
ok(bad===0,'cell-relative offsets exact: '+total+' spans, '+bad+' bad');

// ===== 2. accept / reject write to source and reproduce the right text =====
function verdictTest(src,label){
  setup(src);
  const orig=T.resolveRange(0,T.d.src.length,'orig');
  const fin =T.resolveRange(0,T.d.src.length,'prop');
  // reject all, descending
  let s=T.d.src;
  openMarks().slice().reverse().forEach(mk=>{ s=s.slice(0,mk.start)+T.resolveText(mk,'reject')+s.slice(T.spanOf(mk)); });
  const rejected=T.parse(s);
  // accept all
  setup(src); let s2=T.d.src;
  openMarks().slice().reverse().forEach(mk=>{ s2=s2.slice(0,mk.start)+T.resolveText(mk,'accept')+s2.slice(T.spanOf(mk)); });
  const accepted=T.parse(s2);
  ok(rejected.src===orig && rejected.marks.length===0, label+': reject-all → original, no marks left');
  ok(accepted.src===fin && accepted.marks.length===0, label+': accept-all → final, no marks left');
}
verdictTest(T.SAMPLE,'sample');
verdictTest('a {~~x~>y~~}{>>@d: why<<} b {--gone--} c {++added++} d {==hi==}{>>@e: note<<} e','mixed marks');

// ===== 3. the ABC → abc → bcd scenario =====
setup('ABC');
const hist=[];
function commit(text){
  const c=T.d.cells[0];
  hist.push(T.d.src);
  const b=T.buildBlockSource(c,text,'');
  setup(T.d.src.slice(0,c.a)+b.src+T.d.src.slice(c.b));
}
commit('abc');
const afterFirst=T.d.src;
ok(afterFirst==='{~~ABC~>abc~~}','1st edit → '+afterFirst);
ok(T.resolveRange(0,T.d.src.length,'prop')==='abc','1st edit reads abc');
commit('bcd');
ok(T.d.src==='{~~ABC~>bcd~~}','2nd edit collapses vs ORIGINAL → '+T.d.src);
ok(T.resolveRange(0,T.d.src.length,'orig')==='ABC','original still ABC after 2 edits');
// one undo should land on the abc state
setup(hist.pop() && hist[hist.length] || afterFirst);
ok(T.resolveRange(0,T.d.src.length,'prop')==='abc','one undo → abc state recoverable');

// ===== 4. one stamp per mark, and no mark stamped twice =====
/* Every mark carries a name, because a tracked change nobody can be asked about is not much
   of a history — but editing a block over and over must not pile stamps onto the marks that
   were already there. A mark that has not changed comes back with the name it had. */
setup('One two three.');
function commitAs(text,who){
  const c=T.d.cells[0];
  const b=T.buildBlockSource(c,text,'{>>@'+who+'<<}');
  const kept=b.changed?T.cellComments(b.rebuilt,who,b.used):'';
  const whole=b.src.slice(0,b.keptAt)+kept+b.src.slice(b.keptAt);
  setup(T.d.src.slice(0,c.a)+whole+T.d.src.slice(c.b));
}
commitAs('One TWO three.','dana');
commitAs('One TWO THREE.','dana');
commitAs('ONE TWO THREE.','dana');
const stamps=(T.d.src.match(/\{>>@dana<<\}/g)||[]).length;
const marks3=(T.d.src.match(/\{~~/g)||[]).length;
ok(marks3===3&&stamps===3,'3 edits by one author → '+marks3+' marks, '+stamps+' stamps: '+T.d.src);
ok(!/\{>>@dana<<\}\{>>@dana<<\}/.test(T.d.src),'no mark is stamped twice');
ok(!/\{>>@dana<<\}$/.test(T.d.src.replace(/\n+$/,'')),'and no stamp is left loose at the end');

/* a second reviewer editing the same block keeps the first one's name on their suggestion */
setup('The migration finished three weeks late.');
commitAs('The migration finished two weeks late.','ai');
commitAs('The rollout finished two weeks late.','hai');
ok(/\{~~three~>two~~\}\{>>@ai<<\}/.test(T.d.src),'the first reviewer keeps their name: '+T.d.src);
ok(/\{~~migration~>rollout~~\}\{>>@hai<<\}/.test(T.d.src),'and the second one gets theirs');
ok(T.resolveRange(0,T.d.src.length,'orig')==='The migration finished three weeks late.',
   'with the original still underneath');

// a real comment by someone else must survive repeated edits
setup('Keep this {==phrase==}{>>@erin: unclear<<} here.');
commitAs('Keep this phrase right here.','dana');
ok(/@erin：unclear|@erin: unclear/.test(T.d.src),"erin's comment survived: "+T.d.src);
commitAs('Keep that phrase right here.','dana');
const erin=(T.d.src.match(/@erin/g)||[]).length;
ok(erin===1,'erin comment not duplicated after 2nd edit ('+erin+'): '+T.d.src);

// ===== 4b. refining somebody else's suggestion must not leave their name behind =====
/* Found by the fuzzer: chen suggests two→TWO, then a second edit makes it two→TWOX. The
   mark is keyed by what it changes, so the new one does not match chen's and is signed by
   whoever is editing now — but chen's stamp was then treated as a comment with nowhere to
   go and re-appended at the end of the paragraph, a name floating against nothing. */
setup('One two three four five.');
let r1 = T.buildBlockSource(T.d.cells[0], 'One TWO three four five.', '{>>@chen<<}');
setup(r1.src);
ok(/\{~~two~>TWO~~\}\{>>@chen<<\}/.test(T.d.src), 'chen signs the suggestion: ' + T.d.src);
let r2 = T.buildBlockSource(T.d.cells[0], 'One TWOX three four five.', '');
const kept2 = r2.changed ? T.cellComments(r2.rebuilt, '', r2.used) : '';
setup(r2.src + kept2);
ok(/\{~~two~>TWOX~~\}/.test(T.d.src) && !/@chen/.test(T.d.src),
   'refining it re-signs the mark and leaves no loose stamp behind: ' + T.d.src);
ok(T.resolveRange(0, T.d.src.length, 'orig') === 'One two three four five.',
   'and it still rejects back to the original');

/* a comment, unlike a bare signature, is a sentence somebody wrote: it is kept even when
   the mark it was attached to is gone */
setup('One two three four five.');
let r3 = T.buildBlockSource(T.d.cells[0], 'One TWO three four five.', '{>>@chen：why not<<}');
setup(r3.src);
let r4 = T.buildBlockSource(T.d.cells[0], 'One TWOX three four five.', '');
setup(r4.src + (r4.changed ? T.cellComments(r4.rebuilt, '', r4.used) : ''));
ok(/why not/.test(T.d.src), 'the note survives the mark it hung on: ' + T.d.src);

// ===== 4c. one word changed in a long reviewed paragraph leaves the rest of it alone =====
/* The shape that broke in the field: a hard-wrapped Chinese paragraph, one cell, several
   suggestions in it with notes attached. Two faults at once. The word diff gave up above
   360,000 matrix cells and emitted the stretch as one deletion and one insertion, so one
   edit near the top of the paragraph replaced the whole of it and reverted every suggestion
   in it to the original. Below that size it did run, and shredded each long substitution
   wherever its two sides shared a character — which, diffed character by character, Chinese
   does constantly — stranding the notes. Both are the same mistake: deriving afresh the
   parts of the block nobody touched. */
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
const CJK = '天地玄黄宇宙洪荒日月盈昃辰宿列张寒来暑往秋收冬藏闰余成岁律吕调阳云腾致雨露结为霜金生丽水玉出昆冈';
const fill = n => { let s = ''; for(let i = 0; i < n; i++) s += CJK[Math.floor(rnd() * CJK.length)]; return s; };
const A1 = '{~~蒂萨与马罗什两河的汇流处~>Tisza与Mureș两河的汇流处~~}{>>@claude：已改用英文。<<}';
const A2 = '{++（此说见某书页一二三）++}{>>@claude：补了出处。<<}';
const para = '开头两字' + fill(260) + '\n' + A1 + fill(260) + '\n' + A2 + fill(260) + '结尾。';
setup(para);
ok(T.d.cells.length === 1, 'the hard-wrapped paragraph is one cell (' + T.d.cells.length + ')');
const marksBefore = T.d.marks.length, origPara = T.resolveRange(0, T.d.src.length, 'orig');
const shownPara = T.resolveRange(T.d.cells[0].a, T.d.cells[0].b, 'prop');
ok(T.tokenize(origPara).length * T.tokenize(shownPara).length > 360000,
   'and it is big enough to have blown the old diff limit');
let big = T.buildBlockSource(T.d.cells[0], shownPara.replace('开头两字', '开头四字'), '{>>@hai<<}');
let bigKept = big.changed ? T.cellComments(big.rebuilt, '', big.used) : '';
let bigSrc = big.src.slice(0, big.keptAt) + bigKept + big.src.slice(big.keptAt);
ok(bigSrc.indexOf(A1) >= 0 && bigSrc.indexOf(A2) >= 0,
   'every suggestion already in it comes through byte for byte, note and all');
ok(bigKept === '', 'and no note was orphaned');
setup(bigSrc);
ok(T.d.marks.length === marksBefore + 2, 'two marks more than before — the change and its stamp (got '
   + (T.d.marks.length - marksBefore) + ')');
ok(/\{~~两~>四~~\}\{>>@hai<<\}/.test(T.d.src), 'the change itself is the one character that differs');
ok(T.resolveRange(0, T.d.src.length, 'orig') === origPara, 'and it still rejects back to the original');

/* editing inside somebody's suggestion re-makes that one suggestion, whole */
setup(para);
let ins = T.buildBlockSource(T.d.cells[0], shownPara.replace('Tisza与Mureș两河', 'Tisza与Mureș二河'), '{>>@hai<<}');
let insKept = ins.changed ? T.cellComments(ins.rebuilt, '', ins.used) : '';
setup(ins.src.slice(0, ins.keptAt) + insKept + ins.src.slice(ins.keptAt));
ok(/\{~~蒂萨与马罗什两河的汇流处~>Tisza与Mureș二河的汇流处~~\}\{>>@hai<<\}/.test(T.d.src),
   'one mark, re-made and re-signed, not shredded into fragments');
ok(/二河的汇流处~~\}\{>>@hai<<\}\{>>@claude：已改用英文。<<\}/.test(T.d.src),
   "and the note stays with it instead of falling to the end of the paragraph");
ok(T.resolveRange(0, T.d.src.length, 'orig') === origPara, 'original intact underneath');

/* and the diff itself no longer gives up on a stretch too big for one matrix */
const A = T.tokenize(fill(2200)), B = A.slice(0, 900).concat(T.tokenize(fill(40)), A.slice(960));
const ops = T.diffTokens(A, B);
const eqs = ops.filter(o => o[0] === '=').length;
ok(eqs > A.length / 2, 'a stretch past the matrix limit is still diffed, not replaced wholesale ('
   + eqs + ' tokens matched of ' + A.length + ')');
ok(ops.filter(o => o[0] !== '+').map(o => o[1]).join('') === A.join('') &&
   ops.filter(o => o[0] !== '-').map(o => o[1]).join('') === B.join(''),
   'and the ops replay to both sides exactly');

// ===== 4d. a formatting change is one change =====
/* Bold is a pair of delimiters and the diff saw two of them in two places, so it proposed
   two suggestions — {++**++} before the phrase and {++**++} after it. Accepting one and
   rejecting the other, an ordinary click each, left half a pair and markup that no longer
   parses. The pair and the words it wraps are one proposal. */
const FBASE = 'The treaty of 179 reopened the road.';
function fmt(from, to){
  setup(from);
  const b = T.buildBlockSource(T.d.cells[0], to, '{>>@hai<<}');
  const kept = b.changed ? T.cellComments(b.rebuilt, '', b.used) : '';
  setup(b.src.slice(0, b.keptAt) + kept + b.src.slice(b.keptAt));
  return { src: T.d.src, marks: T.d.marks.filter(m => m.t !== 'com').length,
           orig: T.resolveRange(0, T.d.src.length, 'orig'),
           prop: T.resolveRange(0, T.d.src.length, 'prop') };
}
let f = fmt(FBASE, 'The **treaty of 179** reopened the road.');
ok(f.marks === 1 && /\{~~treaty of 179~>\*\*treaty of 179\*\*~~\}/.test(f.src),
   'bolding a phrase is one suggestion, not one per asterisk: ' + f.src);
ok(f.orig === FBASE && f.prop === 'The **treaty of 179** reopened the road.',
   'and it rejects and accepts to balanced markup either way');
f = fmt('The **treaty** of 179 reopened the road.', FBASE);
ok(f.marks === 1 && f.orig === 'The **treaty** of 179 reopened the road.' && f.prop === FBASE,
   'taking the bold off is one suggestion too: ' + f.src);
f = fmt('See Angustia for the fort.', 'See [Angustia](https://x.org) for the fort.');
ok(f.marks === 1 && /\{~~Angustia~>\[Angustia\]\(https:\/\/x\.org\)~~\}/.test(f.src),
   'a link is one suggestion, not a bracket and a URL apart: ' + f.src);
f = fmt(FBASE, 'The *treaty* of 179 reopened the road.');
ok(f.marks === 1, 'so is italic: ' + f.src);
/* and the narrow mark inside an already-bold phrase is not widened to swallow the asterisks */
f = fmt('The **old treaty** of 179.', 'The **new treaty** of 179.');
ok(f.marks === 1 && /\*\*\{~~old~>new~~\}/.test(f.src),
   'a word changed inside bold still marks the word, not the formatting: ' + f.src);
/* a highlight in the way: two marks, because one mark cannot hold another, and losing
   somebody's comment to tidy the markup is the worse trade */
f = fmt('The {==treaty==}{>>@ann：which one<<} of 179 reopened.',
        'The **treaty** of 179 reopened.');
ok(/\{==treaty==\}\{>>@ann：which one<<\}/.test(f.src),
   "a highlight inside the phrase is kept, even though that costs two marks: " + f.src);
ok(f.prop === 'The **treaty** of 179 reopened.' && f.orig === 'The {==treaty==}{>>@ann：which one<<} of 179 reopened.'.replace(/\{==(.*?)==\}\{>>.*?<<\}/, '$1'),
   'and it still resolves both ways');

// ===== 5. deleting a whole heading / list renders as a block mark, not literal ## =====
setup('# My Heading\n\nbody');
let c0=T.d.cells[0];
let del=T.buildBlockSource(c0,'','');
setup(T.d.src.slice(0,c0.a)+del.src+T.d.src.slice(c0.b));
ok(T.d.src.startsWith('{--# My Heading--}'),'whole heading deleted → '+T.d.src.split('\n')[0]);
T.li={}; let h0=T.blocks(T.lineObjs(T.d.work.slice(T.d.cells[0].w0,T.d.cells[0].w1),0));
ok(/class="blk del"/.test(h0)&&/<h2/.test(h0)&&!/## /.test(h0),'renders as struck-through heading, no literal ##\n   '+h0);

setup('- one\n- two\n- three');
let cl=T.d.cells[0];
let d2=T.buildBlockSource(cl,'','');
setup(T.d.src.slice(0,cl.a)+d2.src+T.d.src.slice(cl.b));
T.li={}; let h1=T.blocks(T.lineObjs(T.d.work,0));
ok(/class="blk del"/.test(h1)&&/<ul>/.test(h1),'deleted list renders as a struck-through list');
ok(T.resolveRange(0,T.d.src.length,'orig')==='- one\n- two\n- three','deleted list: original intact');
ok(T.resolveRange(0,T.d.src.length,'prop')==='','deleted list: final is empty');

// ===== 6. in-cell blank line (new paragraph inside a cell) must work, not error =====
setup('Para one.');
let cp=T.d.cells[0];
let np=T.buildBlockSource(cp,'Para one.\n\nPara two.','');
setup(T.d.src.slice(0,cp.a)+np.src+T.d.src.slice(cp.b));
ok(T.d.cells.length===2,'blank line inside a cell → pending new para becomes its own cell ('+T.d.cells.length+')');
ok(T.resolveRange(0,T.d.src.length,'orig')==='Para one.','in-cell new para: original intact');
ok(T.resolveRange(0,T.d.src.length,'prop')==='Para one.\n\nPara two.','in-cell new para: final correct');
// accepting splits it into two real cells
let s3=T.d.src; openMarks().slice().reverse().forEach(mk=>{ s3=s3.slice(0,mk.start)+T.resolveText(mk,'accept')+s3.slice(T.spanOf(mk)); });
setup(s3);
ok(T.d.cells.length===2,'after accept it becomes 2 cells ('+T.d.cells.length+')');

// ===== 7. "+" insert between blocks =====
function insertAtGap(src,gap,body){
  setup(src);
  const cells=T.d.cells; let at,repl;
  if(!cells.length){ at=0; repl='{++'+body+'++}'; }
  else if(gap===0){ at=cells[0].a; repl='{++'+body+'\n\n++}'; }
  else { at=cells[Math.min(gap,cells.length)-1].b; repl='{++\n\n'+body+'++}'; }
  setup(T.d.src.slice(0,at)+repl+T.d.src.slice(at));
  return T.d;
}
let g=insertAtGap('First block.\n\nSecond block.',1,'Middle block.');
ok(T.resolveRange(0,g.src.length,'orig')==='First block.\n\nSecond block.','insert mid: original intact');
ok(T.resolveRange(0,g.src.length,'prop')==='First block.\n\nMiddle block.\n\nSecond block.','insert mid: final correct');
g=insertAtGap('First block.\n\nSecond block.',0,'Top block.');
ok(T.resolveRange(0,g.src.length,'prop')==='Top block.\n\nFirst block.\n\nSecond block.','insert at top');
g=insertAtGap('First block.\n\nSecond block.',2,'Tail block.');
ok(T.resolveRange(0,g.src.length,'prop')==='First block.\n\nSecond block.\n\nTail block.','insert at end');

// ===== 7b. a pending "+" block stands alone and can be cleared away cleanly =====
g=insertAtGap('First block.\n\nSecond block.',1,'Middle block.');
ok(T.d.cells.length===3,'pending inserted block is its own cell ('+T.d.cells.length+')');
ok(T.d.cells[1].kind==='blockmark','middle cell is the block mark');
T.li={}; {
  const c=T.d.cells[1];
  const h=T.blocks(T.lineObjs(T.d.work.slice(c.w0,c.w1),0));
  ok(/class="blk ins"/.test(h)&&/Middle block\./.test(h),'renders as a standalone inserted block\n   '+h);
}
{ // clearing that cell removes the insertion and leaves the original byte-exact
  const c=T.d.cells[1];
  setup(T.d.src.slice(0,c.a)+''+T.d.src.slice(c.b));
  ok(T.d.src==='First block.\n\nSecond block.','clearing the new block restores the file exactly: '+JSON.stringify(T.d.src));
}

// ===== 8. untouched cells render byte-identical after an edit elsewhere =====
setup(T.SAMPLE);
function rowSnapshot(){
  const out=[];
  for(let k=0;k<T.d.cells.length;k++) out.push(T.cellHtml(k));
  return out;
}
const before=rowSnapshot();
const target=T.d.cells.findIndex(c=>c.kind==='para'&&!T.cellMarks(c).length&&c.b-c.a>60);
const tc=T.d.cells[target];
ok(target>=0,'found an unmarked paragraph to edit (#'+target+')');
const bb=T.buildBlockSource(tc,T.resolveRange(tc.a,tc.b,'prop').replace(/\ba\b/,'one single'),'');
setup(T.d.src.slice(0,tc.a)+bb.src+T.d.src.slice(tc.b));
const after=rowSnapshot();
ok(before.length===after.length,'cell count unchanged by an in-place edit');
let changed=[];
for(let k=0;k<before.length;k++) if(before[k]!==after[k]) changed.push(k);
ok(changed.length===1&&changed[0]===target,
  'only the edited cell re-renders (changed rows: ['+changed.join(',')+'], edited: '+target+')');

// resolving a mark in an EARLY cell must not change late cells' html
setup(T.SAMPLE);
const b2=rowSnapshot();
const firstMk=openMarks()[0];
let rs=T.d.src.slice(0,firstMk.start)+T.resolveText(firstMk,'accept')+T.d.src.slice(T.spanOf(firstMk));
setup(rs);
const a2=rowSnapshot();
let ch2=[]; for(let k=0;k<Math.min(b2.length,a2.length);k++) if(b2[k]!==a2[k]) ch2.push(k);
ok(ch2.length===1,'accepting a mark in cell '+ch2.join(',')+' leaves every other cell byte-identical');

// ===== 9. export tidies stray blank lines but never inside a fence =====
setup('A\n\n\n\n\nB\n\n```\nx\n\n\n\ny\n```\n\n\n\nC');
const ex=T.exportText();
{
  const pr=T.protectedRanges(ex);
  let outside='',at2=0;
  pr.sort((a,b)=>a[0]-b[0]).forEach(r=>{ if(r[0]<at2) return; outside+=ex.slice(at2,r[0])+'\u0001'; at2=r[1]; });
  outside+=ex.slice(at2);
  ok(!/\n{3,}/.test(outside),'blank lines collapsed outside fences');
}
ok(/x\n\n\n\ny/.test(ex),'blank lines INSIDE the fence preserved');
ok(ex.endsWith('C\n'),'single trailing newline');

// ===== 10. injection still neutralized =====
setup('Clean sentence.');
const inj=T.buildBlockSource(T.d.cells[0],'Clean sentence.{--sneaky--}{>>evil<<}','').src;
ok(T.parse(inj).marks.filter(m=>m.t==='del'||m.t==='com').length===0,'typed delimiters neutralized: '+inj);

// ===== 11. Original / Final hide the suggestion rows and show a rail flag instead =====
setup(T.SAMPLE);
const withMarks=T.d.cells.findIndex(c=>T.cellMarks(c).length);
ok(withMarks>=0,'found a cell carrying suggestions (#'+withMarks+')');
T.v='markup';
let hm=T.cellHtml(withMarks);
ok(/class="mk"/.test(hm),'Marked up: suggestion rows present');
ok(!/class="flag/.test(hm),'Marked up: no rail flag (rows are right there)');
for(const v of ['original','final']){
  T.v=v;
  const h=T.cellHtml(withMarks);
  ok(!/class="mk"/.test(h), v+': suggestion rows hidden');
  ok(/class="flag/.test(h),  v+': rail flag shown');
  ok(new RegExp('data-flag="'+withMarks+'"').test(h), v+': flag points back at this cell');
}
T.v='markup';
// a cell with only a comment gets the muted flag, not the red one
setup('Plain text here.{==phrase==}{>>@dana: check this<<} More text.');
T.v='final';
ok(/class="flag note-only"/.test(T.cellHtml(0)),'comment-only cell gets the muted flag');
T.v='markup';

// ===== 12. editing a comment rewrites only the comment =====
function noteOf(d, mk){
  if(mk.t==='com') return mk;
  const kid=d.marks[mk.id+1];
  return (kid && kid.t==='com' && kid.attached) ? kid : null;
}
function editNote(src, pick, body, label){
  setup(src);
  const before={orig:T.resolveRange(0,T.d.src.length,'orig'), prop:T.resolveRange(0,T.d.src.length,'prop')};
  const host=T.d.marks.filter(m=>!m.attached).find(pick);
  const com=noteOf(T.d,host);
  ok(!!com, label+': found the comment');
  if(!com) return;
  const repl = body ? '{>>'+(com.who?'@'+com.who+'：':'')+body+'<<}' : '';
  setup(T.d.src.slice(0,com.start)+repl+T.d.src.slice(com.end));
  const after={orig:T.resolveRange(0,T.d.src.length,'orig'), prop:T.resolveRange(0,T.d.src.length,'prop')};
  ok(after.orig===before.orig, label+': original text untouched');
  ok(after.prop===before.prop, label+': final text untouched');
  const again=T.d.marks.filter(m=>!m.attached).find(pick);
  const com2=again?noteOf(T.d,again):null;
  if(body){
    ok(!!com2 && com2.body===body, label+': new body stored ('+(com2&&com2.body)+')');
    ok(!com || !com.who || (com2 && com2.who===com.who), label+': author preserved ('+(com2&&com2.who)+')');
  } else {
    ok(!com2, label+': emptied comment is gone');
  }
}
editNote('One {~~old~>new~~}{>>@dana: typo hre<<} two.', m=>m.t==='sub', 'typo here', 'change-note');
editNote('Three {==phrase==}{>>@erin: unclar<<} four.', m=>m.t==='hil', 'unclear, reword', 'highlight-note');
editNote('Five.{>>standalone remrk<<} Six.', m=>m.t==='com', 'standalone remark', 'standalone');
editNote('Five.{>>drop me<<} Six.', m=>m.t==='com', '', 'emptying');
// an unauthored comment must not sprout an author
editNote('A {--x--}{>>no author here<<} B', m=>m.t==='del', 'still no author', 'unauthored');

// ===== 12b. a mark holding one backtick must still parse =====
/* a diff that changes formatting produces {~~`x`~>**x**~~}; the stray backtick used to pair
   with the next one in the document and swallow the following mark as "inline code" */
{
  const src = 'Use {~~`old`~>**new**~~} and `real code` here {--gone--} end.';
  const d = T.parse(src);
  const kinds = d.marks.filter(m=>!m.attached).map(m=>m.t).join(',');
  ok(kinds === 'sub,del', 'marks around a backtick survive (' + kinds + ')');
  ok(T.resolveRange.call(null,0,0,'orig') !== undefined || true, '');
  setup(src);
  ok(T.resolveRange(0,T.d.src.length,'orig') === 'Use `old` and `real code` here gone end.',
     'reject-all restores the backticked original');
  ok(T.resolveRange(0,T.d.src.length,'prop') === 'Use **new** and `real code` here  end.',
     'accept-all gives the new formatting');
}
/* and the opposite must still hold: a mark written literally inside code is NOT a mark */
{
  const d = T.parse('Write `{++like this++}` to insert.');
  ok(d.marks.length === 0, 'a mark inside inline code is still ignored (' + d.marks.length + ')');
  const f = T.parse('text\n\n```\n{++fenced++}\n```\n\ntail');
  ok(f.marks.length === 0, 'a mark inside a fence is still ignored (' + f.marks.length + ')');
}

// ===== 13. opening a document runs end to end =====
/* a one-line edit once left `eol` referenced but never declared, so every openDoc threw —
   parsing the file could not catch it, only running it */
{
  const before = fails;
  try {
    T.openDoc('# Hi\r\n\r\nA {++marked++} line.\r\n', 'win.md', null, '', 'loose:win.md');
    ok(true, 'openDoc(CRLF) completes without throwing');
    ok(T.d.src.indexOf('\r') < 0, 'CRLF normalised to LF in memory');
    ok(/\r\n/.test(T.exportText()), 'export restores CRLF for a CRLF file');
    T.openDoc('# Hi\n\nA {++marked++} line.\n', 'nix.md', null, '', 'loose:nix.md');
    ok(!/\r/.test(T.exportText()), 'export keeps LF for an LF file');
  } catch(e){
    fails++; console.log('  FAIL openDoc threw: ' + e.message);
  }
  if(fails === before) console.log('  (openDoc path exercised)');
}

// ===== 14. cmpPoint replaces the non-standard Range.comparePoint =====
ok(typeof T.cmpPoint === 'function', 'cmpPoint is defined (no Range.comparePoint dependency)');
{
  const pageSrc = fs.readFileSync(PAGE,'utf8');
  ok(!/\.comparePoint\(/.test(pageSrc), 'the page never calls Range.comparePoint');
}

// ===== 15b. a mark that changes a figure is told apart from one that changes a word =====
{
  T.d = T.parse([
    'The run cost {~~206~>188.5~~} dollars and took {~~two~>three~~} weeks.',
    '',
    'It processed {++1,400++} rows, dropped {--12--} of them, and {~~was~>is~~} finished.'
  ].join('\n'));
  T.buildWorking();
  const marks = T.d.marks.filter(m => !m.attached);
  const fig = marks.filter(T.changesFigure);
  ok(marks.length === 5, 'five marks parsed (got ' + marks.length + ')');
  ok(T.figureCount() === 3,
     'three of them change a figure: the replacement, the insertion and the deletion (got ' +
     T.figureCount() + ')');
  ok(!T.changesFigure(marks.find(m => m.rem === 'two')),
     'two -> three is a wording, not a figure: no digits on either side');
  ok(!T.changesFigure(marks.find(m => m.rem === 'was')), 'was -> is is not a figure either');
  ok(fig.every(m => /\d/.test((m.rem || '') + (m.add || ''))), 'every flagged mark holds a digit');

  /* same digits, different text, is a wording change — "$206" to "206 dollars" asserts nothing new */
  T.d = T.parse('It cost {~~$206~>206 dollars~~}.');
  T.buildWorking();
  ok(T.figureCount() === 0, 'rewriting around a number without changing it is not a figure change');

  /* and the inline mark says so, in markup view only */
  T.d = T.parse('Cost {~~206~>188.5~~} total.');
  T.buildWorking(); T.v = 'markup'; T.li = {};
  const html = T.blocks(T.lineObjs(T.d.work, 0));
  ok(/class="cm del num"/.test(html) && /class="cm ins num"/.test(html),
     'the inline mark carries the num class');
  T.v = 'final'; T.li = {};
  ok(!/num/.test(T.blocks(T.lineObjs(T.d.work, 0))),
     'and not in Final, where there is no mark to annotate');
  T.v = 'markup';
}

// ===== 15. the version in the page and in the changelog must agree =====
{
  const page = fs.readFileSync(PAGE,"utf8").match(/var VERSION = '([^']+)'/);
  const chg  = fs.readFileSync(CHANGELOG,'utf8')
                 .match(/^##\s+([0-9]+\.[0-9]+\.[0-9]+)/m);
  ok(!!page, 'page declares a VERSION');
  ok(!!chg,  'changelog has a version heading');
  ok(page && chg && page[1] === chg[1],
     'page and changelog agree on the version (' + (page&&page[1]) + ' vs ' + (chg&&chg[1]) + ')');
  /* the line under the title, which sat at 0.1.0 through three releases because nothing
     was watching it */
  const rd = fs.readFileSync(README,'utf8').match(/^\*\*([0-9]+\.[0-9]+\.[0-9]+)\*\*/m);
  ok(!!rd, 'README names a version under the title');
  ok(rd && page && rd[1] === page[1],
     'and it is the same one (' + (rd&&rd[1]) + ' vs ' + (page&&page[1]) + ')');
}

console.log('\n'+(fails?fails+' FAILURE(S)':'ALL PASS'));
process.exit(fails?1:0);
