/*
 * Offline harness for the injected page scripts.
 *
 * Loads assets/js/probe.js and assets/js/stealth.js into a jsdom page that mimics the question
 * pages of the host app, then exercises ping/scan/fill/next and asserts the resulting DOM state.
 *
 * Run:  node test/probe.test.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {JSDOM} from 'jsdom';

const here = path.dirname(fileURLToPath(import.meta.url));
const assets = path.resolve(here, '..', 'app', 'src', 'main', 'assets', 'js');
const probe = fs.readFileSync(path.join(assets, 'probe.js'), 'utf8');
const stealth = fs.readFileSync(path.join(assets, 'stealth.js'), 'utf8');

let failures = 0;
function check(name, condition, detail) {
    if (condition) {
        console.log('  ok   ' + name);
    } else {
        failures++;
        console.log('  FAIL ' + name + (detail === undefined ? '' : ' -> ' + detail));
    }
}

const PAGE = `<!DOCTYPE html><html><body>
<div class="questionLi" id="question881">
  <input type="hidden" name="questionId" value="881"/>
  <input type="hidden" name="type881" value="0"/>
  <h3 class="tit">1.【单选题】下列哪个是 Java 的访问修饰符？</h3>
  <ul>
    <li class="singleChoice" name="A"><span class="num">A</span><input type="radio" name="r881" value="A"/><div class="answerInfo">final</div></li>
    <li class="singleChoice" name="B"><span class="num">B</span><input type="radio" name="r881" value="B"/><div class="answerInfo">static</div></li>
    <li class="singleChoice" name="C"><span class="num">C</span><input type="radio" name="r881" value="C"/><div class="answerInfo">private</div></li>
    <li class="singleChoice" name="D"><span class="num">D</span><input type="radio" name="r881" value="D"/><div class="answerInfo">extends</div></li>
  </ul>
  <input type="hidden" id="answer881" value=""/>
</div>

<div class="questionLi" id="question882">
  <input type="hidden" name="questionId" value="882"/>
  <input type="hidden" name="type882" value="2"/>
  <h3 class="tit">2.【填空题】面向对象的三大特性是____、____、____</h3>
  <input type="hidden" name="blankNum882" value="3"/>
  <textarea id="my-content882-1"></textarea>
  <textarea id="my-content882-2"></textarea>
  <textarea id="my-content882-3"></textarea>
  <input type="hidden" id="answer882" value=""/>
</div>


<div class="questionLi" id="question886">
  <input type="hidden" name="questionId" value="886"/>
  <input type="hidden" name="type886" value="2"/>
  <h3 class="tit">5.【填空题】传染病流行的三个基本环节是（）、（）和（），预防措施包括管理（）、切断（）</h3>
  <input type="hidden" name="blankNum886" value="5"/>
  <div class="completionList">
    <div><span class="grayTit">第1空</span>
      <div class="jdt editorItem" data-itemid="886-1" blankobj="1" data-editorindex="0">
        <div id="ananas-editor-answer886-1"><div contenteditable="true" class="ans-editor-body"></div></div>
        <textarea id="my-content886-1" style="display:none"></textarea>
      </div>
    </div>
    <div><span class="grayTit">第2空</span>
      <div class="jdt editorItem" data-itemid="886-2" blankobj="2" data-editorindex="1">
        <div id="ananas-editor-answer886-2"><div contenteditable="true" class="ans-editor-body"></div></div>
        <textarea id="my-content886-2" style="display:none"></textarea>
      </div>
    </div>
    <div><span class="grayTit">第3空</span>
      <div class="jdt editorItem" data-itemid="886-3" blankobj="3" data-editorindex="2">
        <div id="ananas-editor-answer886-3"><div contenteditable="true" class="ans-editor-body"></div></div>
        <textarea id="my-content886-3" style="display:none"></textarea>
      </div>
    </div>
    <div><span class="grayTit">第4空</span>
      <div class="jdt editorItem" data-itemid="886-4" blankobj="4" data-editorindex="3">
        <div id="ananas-editor-answer886-4"><div contenteditable="true" class="ans-editor-body"></div></div>
        <textarea id="my-content886-4" style="display:none"></textarea>
      </div>
    </div>
    <div><span class="grayTit">第5空</span>
      <div class="jdt editorItem" data-itemid="886-5" blankobj="5" data-editorindex="4">
        <div id="ananas-editor-answer886-5"><div contenteditable="true" class="ans-editor-body"></div></div>
        <textarea id="my-content886-5" style="display:none"></textarea>
      </div>
    </div>
  </div>
  <input type="hidden" id="answer886" value=""/>
</div>
<div class="questionLi" id="question883">
  <input type="hidden" name="questionId" value="883"/>
  <input type="hidden" name="type883" value="3"/>
  <h3 class="tit">3.【判断题】HTTP 是无状态协议。</h3>
  <ul>
    <li class="trueOrFalse" name="true"><div class="answerInfo">对</div></li>
    <li class="trueOrFalse" name="false"><div class="answerInfo">错</div></li>
  </ul>
  <input type="hidden" id="answer883" value=""/>
</div>

<div class="questionLi" id="question884">
  <input type="hidden" name="questionId" value="884"/>
  <input type="hidden" name="type884" value="1"/>
  <h3 class="tit">4.【多选题】以下属于 JVM 垃圾回收器的有？</h3>
  <ul>
    <li class="mulChoice" name="A"><input type="checkbox" name="c884" value="A"/><div class="answerInfo">G1</div></li>
    <li class="mulChoice" name="B"><input type="checkbox" name="c884" value="B"/><div class="answerInfo">CMS</div></li>
    <li class="mulChoice" name="C"><input type="checkbox" name="c884" value="C"/><div class="answerInfo">ZGC</div></li>
    <li class="mulChoice" name="D"><input type="checkbox" name="c884" value="D"/><div class="answerInfo">javac</div></li>
  </ul>
  <input type="hidden" id="answers884" value=""/>
</div>

<div class="questionLi" id="question885">
  <input type="hidden" name="questionId" value="885"/>
  <input type="hidden" name="type885" value="0"/>
  <h3 class="tit">5.【单选题】如图所示，两个同心均匀带电球面之间的电势为：</h3>
  <div class="stem"><img src="http://p.ananas.chaoxing.com/star3/origin/d47af5adab301dc7a006e47c62eb4576.png"/></div>
  <ul>
    <li class="singleChoice" name="A"><div class="answerInfo"><img src="http://p.ananas.chaoxing.com/star3/origin/aaaa1111.png"/></div></li>
    <li class="singleChoice" name="B"><div class="answerInfo"><img src="http://p.ananas.chaoxing.com/star3/origin/bbbb2222.png"/></div></li>
  </ul>
</div>

<a id="nextQuestion" style="display:block">下一题</a>
</body></html>`;

const dom = new JSDOM(PAGE, {url: 'https://mooc1.chaoxing.com/mooc2/work/dohomework?index=1', runScripts: 'outside-only', pretendToBeVisual: true});
const {window} = dom;
const {document} = window;

// Stand-in for the host page's own handlers: 学习通 records a choice when the user taps an
// option (class + hidden field) and syncs blank answers from input events.  probe.js has to
// drive these handlers only through simulated clicks/typing — it no longer writes state itself.
window.__pageTaps = 0;
document.addEventListener('click', (event) => {
    const target = event.target;
    const opt = target && target.closest
        ? target.closest('.singleChoice,.mulChoice,.trueOrFalse') : null;
    if (!opt) return;
    const box = opt.closest('.questionLi');
    if (!box) return;
    window.__pageTaps++;
    const qidEl = box.querySelector('input[name="questionId"]');
    const qid = qidEl ? qidEl.value : '';
    const typeEl = qid ? box.querySelector('input[name="type' + qid + '"]') : null;
    const type = typeEl ? typeEl.value : '0';
    const raw = opt.getAttribute('orichoice') || opt.getAttribute('choice_name')
        || opt.getAttribute('name') || '';
    const low = raw.toLowerCase();
    const key = low === 'true' ? 'A' : low === 'false' ? 'B' : raw.toUpperCase();
    const field = box.querySelector('#answer' + qid + ',#answers' + qid
        + ',input[name="answer' + qid + '"],input[name="answers' + qid + '"]');
    const input = opt.querySelector('input[type="radio"],input[type="checkbox"]');
    if (type === '1') {
        opt.classList.toggle('checked');
        if (input) input.checked = !input.checked;
        const picked = [...box.querySelectorAll('.mulChoice.checked')]
            .map(el => String(el.getAttribute('name') || '').toUpperCase())
            .sort().join('');
        if (field) field.value = picked;
    } else {
        box.querySelectorAll('.singleChoice,.trueOrFalse')
            .forEach((el) => el.classList.remove('checked', 'on'));
        opt.classList.add(low === 'true' || low === 'false' ? 'on' : 'checked');
        if (input) input.checked = true;
        if (field) field.value = (low === 'true' || low === 'false') ? low : key;
    }
});
document.addEventListener('input', (event) => {
    const target = event.target;
    const box = target && target.closest ? target.closest('.questionLi') : null;
    if (!box) return;
    const qidEl = box.querySelector('input[name="questionId"]');
    const qid = qidEl ? qidEl.value : '';
    const field = box.querySelector('#answer' + qid + ',#answers' + qid
        + ',input[name="answer' + qid + '"],input[name="answers' + qid + '"]');
    if (!field) return;
    if (box.querySelectorAll('.ans-editor-body').length > 0) {
        field.value = [...box.querySelectorAll('.ans-editor-body')]
            .map(el => el.textContent.trim()).join('|');
    } else if (box.querySelectorAll('textarea').length > 0) {
        field.value = [...box.querySelectorAll('textarea')].map(el => el.value).join('|');
    }
});

window.eval(stealth);
window.eval(probe);

console.log('probe: injection');
check('__lumen defined', !!window.__lumen);
check('stealth masks navigator.webdriver', window.navigator.webdriver === false);
check('stealth hides its own marker', window.__lumenStealth === 1
    && !Object.keys(window).includes('__lumenStealth'));
check('injected helper is non-enumerable', !Object.keys(window).includes('__lumen')
    && Object.getOwnPropertyDescriptor(window, '__lumen').enumerable === false);
check('stealth leaves visibility untouched',
    !Object.prototype.hasOwnProperty.call(document, 'hidden')
    && typeof Object.getOwnPropertyDescriptor(window.Document.prototype, 'hidden').get === 'function');
check('stealth leaves blur listeners working', (() => {
    let seen = false;
    const fn = () => { seen = true; };
    window.addEventListener('blur', fn);
    window.dispatchEvent(new window.Event('blur'));
    window.removeEventListener('blur', fn);
    return seen;
})());

console.log('probe: ping');
check('ping sees questions', window.__lumen.ping() === 'QUESTIONS', window.__lumen.ping());

console.log('probe: scan');
const scan = JSON.parse(window.__lumen.scan());
check('scan ok', scan.ok === 1, JSON.stringify(scan).slice(0, 200));
check('scan found 6 questions', scan.items.length === 6, scan.items.length);
const byId = Object.fromEntries(scan.items.map(q => [q.qid, q]));
check('q881 stem cleaned', /访问修饰符/.test(byId['881'].stem), byId['881'].stem);
check('q881 type 0', byId['881'].type === 0, byId['881'].type);
check('q881 has 4 options', byId['881'].options.length === 4, byId['881'].options.length);
check('q881 option text', byId['881'].options[2].t === 'private', byId['881'].options[2].t);
check('q882 blanks = 3', byId['882'].blanks === 3, byId['882'].blanks);
check('q886 blanks = 5 (editorItem owns its inner textarea)', byId['886'].blanks === 5, byId['886'].blanks);
check('q883 judge type', byId['883'].type === 3, byId['883'].type);
check('q884 multi type', byId['884'].type === 1, byId['884'].type);
check('text question has no image flag', !byId['881'].img, byId['881'].img);

console.log('probe: picture question + frame box');
check('scan reports a picture question', scan.items.some(q => q.img === 1),
    JSON.stringify(scan.items.map(q => [q.qid, q.img])));
const pic = scan.items.find(q => q.img === 1);
check('picture question keeps an option image src', /^https?:/.test(pic.options[0].src || ''),
    JSON.stringify(pic.options[0]));
// jsdom has no layout engine, so heights are always 0 here; only the shape is asserted.
check('picture question has a page box',
    pic.box && typeof pic.box.h === 'number' && typeof pic.box.vh === 'number' && pic.box.vh > 0,
    JSON.stringify(pic.box));
const frame = JSON.parse(window.__lumen.frame(0));
check('frame reports the first question box',
    frame.qid === '881' && typeof frame.h === 'number' && typeof frame.viewH === 'number',
    JSON.stringify(frame));
check('scrollTo moves the page', window.__lumen.scrollTo(40) !== '-1', 'scrollTo failed');

console.log('probe: fill');
const payload = JSON.stringify({
    answers: [
        {qid: '881', type: 0, answer: 'C'},
        {qid: '882', type: 2, answer: '封装|继承|多态'},
        {qid: '883', type: 3, answer: 'A'},
        {qid: '884', type: 1, answer: 'ABC'},
        {qid: '886', type: 2, answer: '传染源|传播途径|易感人群|传染源|传播途径'}
    ]
});
const filled = JSON.parse(window.__lumen.fill(payload));
check('fill ok', filled.ok === 1, JSON.stringify(filled).slice(0, 200));
check('fill wrote 5', filled.res.length === 5, JSON.stringify(filled.res));
check('single choice checked', document.querySelector('input[value="C"]').checked === true);
check('single answer field', document.getElementById('answer881').value === 'C',
    document.getElementById('answer881').value);
check('blanks written', document.getElementById('my-content882-2').value === '继承',
    document.getElementById('my-content882-2').value);

// Each blank is its own editor: the five parts must land in five different editors, in order.
const editors886 = [...document.querySelectorAll('#question886 .ans-editor-body')]
    .map(el => el.textContent.trim());
check('q886 five editors filled in order',
    JSON.stringify(editors886) === JSON.stringify(['传染源', '传播途径', '易感人群', '传染源', '传播途径']),
    JSON.stringify(editors886));
check('q886 blank summary', filled.res.some(r => r.indexOf('886:written[5/5]') === 0),
    JSON.stringify(filled.res));
check('blank answer field', document.getElementById('answer882').value === '封装|继承|多态',
    document.getElementById('answer882').value);
check('judge true picked', document.getElementById('answer883').value === 'true',
    document.getElementById('answer883').value);
check('judge option marked',
    !!(document.querySelector('#question883 .trueOrFalse')
       && document.querySelector('#question883 .trueOrFalse').className.indexOf('on') >= 0),
    String(document.querySelector('#question883 .trueOrFalse') && document.querySelector('#question883 .trueOrFalse').className));
check('multi A checked', document.querySelector('input[name="c884"][value="A"]').checked === true);
check('multi C checked', document.querySelector('input[name="c884"][value="C"]').checked === true);
check('multi D unchecked', document.querySelector('input[name="c884"][value="D"]').checked === false);
check('multi answer field', document.getElementById('answers884').value === 'ABC',
    document.getElementById('answers884').value);
check('choices were made through page click handlers', window.__pageTaps >= 5,
    'taps=' + window.__pageTaps);

console.log('probe: multi deselect via click');
const refill = JSON.parse(window.__lumen.fill(JSON.stringify({
    answers: [{qid: '884', type: 1, answer: 'A'}]
})));
check('refill ok', refill.ok === 1, JSON.stringify(refill));
check('extra options tapped off',
    document.querySelector('input[name="c884"][value="B"]').checked === false
    && document.querySelector('input[name="c884"][value="C"]').checked === false
    && document.querySelector('input[name="c884"][value="A"]').checked === true,
    [...document.querySelectorAll('input[name="c884"]')].map(el => el.value + ':' + el.checked).join(','));
check('multi field after deselect', document.getElementById('answers884').value === 'A',
    document.getElementById('answers884').value);

console.log('probe: next');
window.getTheNextQuestion = () => { window.__nextCalled = true; };
// jsdom has no layout engine, so offsetParent is always null; fake it like a visible button.
Object.defineProperty(document.getElementById('nextQuestion'), 'offsetParent',
    {value: document.body, configurable: true});
window.__lumen.next();
check('next calls page function', window.__nextCalled === true);

// ------------------------------------------------------- redesigned page (structure anchors)
// The host renamed every class and dropped the hidden questionId / type / answer fields.
// The probe has to find the questions from the native controls and from the text structure.
console.log('probe: redesigned page (no known class, no hidden fields)');
const REDESIGN = `<!DOCTYPE html><html><body>
<section class="card">
  <h3>1. 下列哪个是 Java 的访问修饰符？</h3>
  <div class="choices">
    <label><input type="radio" name="a1" value="A"> final</label>
    <label><input type="radio" name="a1" value="B"> static</label>
    <label><input type="radio" name="a1" value="C"> private</label>
    <label><input type="radio" name="a1" value="D"> extends</label>
  </div>
</section>
<section class="card">
  <h3>2. 以下属于垃圾回收器的有？</h3>
  <div class="choices">
    <label><input type="checkbox" name="a2" value="A"> G1</label>
    <label><input type="checkbox" name="a2" value="B"> CMS</label>
    <label><input type="checkbox" name="a2" value="C"> ZGC</label>
    <label><input type="checkbox" name="a2" value="D"> javac</label>
  </div>
</section>
<section class="card">
  <h3>3. 面向对象的三大特性是____、____、____</h3>
  <div><textarea></textarea><textarea></textarea><textarea></textarea></div>
</section>
</body></html>`;
const domR = new JSDOM(REDESIGN, {url: 'https://mooc1.chaoxing.com/redesign', runScripts: 'outside-only', pretendToBeVisual: true});
const rw = domR.window;
const rd = rw.document;
let rChanges = 0;
rd.addEventListener('change', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') rChanges++;
});
rw.eval(probe);
check('redesign: ping sees questions', rw.__lumen.ping() === 'QUESTIONS', rw.__lumen.ping());
const rScan = JSON.parse(rw.__lumen.scan());
check('redesign: 3 questions found without any known selector', rScan.items.length === 3, rScan.items.length);
const rItems = rScan.items;
if (rItems.length === 3) {
    check('redesign: q1 inferred single choice', rItems[0].type === 0, rItems[0].type);
    check('redesign: q1 options from labels',
        rItems[0].options.map(o => o.k + ':' + o.t).join('|') === 'A:final|B:static|C:private|D:extends',
        rItems[0].options.map(o => o.k + ':' + o.t).join('|'));
    check('redesign: q1 stem without options text',
        rItems[0].stem.indexOf('访问修饰符') >= 0 && rItems[0].stem.indexOf('final') < 0, rItems[0].stem);
    check('redesign: q2 inferred multiple choice', rItems[1].type === 1, rItems[1].type);
    check('redesign: q2 four options', rItems[1].options.length === 4, rItems[1].options.length);
    check('redesign: q3 inferred blanks', rItems[2].type === 2, rItems[2].type);
    check('redesign: q3 blanks = 3', rItems[2].blanks === 3, rItems[2].blanks);
    const rFill = JSON.parse(rw.__lumen.fill(JSON.stringify({
        answers: [
            {qid: rItems[0].qid, type: rItems[0].type, answer: 'C'},
            {qid: rItems[1].qid, type: rItems[1].type, answer: 'AB'},
            {qid: rItems[2].qid, type: rItems[2].type, answer: '封装|继承|多态'}
        ]
    })));
    check('redesign: fill reports written for all three', rFill.ok === 1 && rFill.res.every(r => r.indexOf(':written') > 0),
        JSON.stringify(rFill));
    check('redesign: single choice C checked',
        rd.querySelector('input[name="a1"][value="C"]').checked === true);
    check('redesign: multi A and B checked, C and D not',
        rd.querySelector('input[name="a2"][value="A"]').checked === true
        && rd.querySelector('input[name="a2"][value="B"]').checked === true
        && rd.querySelector('input[name="a2"][value="C"]').checked === false
        && rd.querySelector('input[name="a2"][value="D"]').checked === false);
    check('redesign: three textareas filled',
        [...rd.querySelectorAll('textarea')].map(x => x.value).join('|') === '封装|继承|多态',
        [...rd.querySelectorAll('textarea')].map(x => x.value).join('|'));
    check('redesign: all input came through real change events', rChanges >= 6, 'changes=' + rChanges);
    check('redesign: nothing written into hidden fields', rd.querySelectorAll('input[type="hidden"]').length === 0);
}

// ---------------------------------------------------- unknown selection class gets learned
console.log('probe: selection class learnt from the tap itself');
const UNKNOWN_CLASS = `<!DOCTYPE html><html><body>
<div class="q-card">
  <div class="q-title">1.【单选题】下列哪个是 Java 的访问修饰符？</div>
  <div class="q-opts">
    <div class="row"><span>A.</span><em>final</em></div>
    <div class="row"><span>B.</span><em>static</em></div>
    <div class="row"><span>C.</span><em>private</em></div>
    <div class="row"><span>D.</span><em>extends</em></div>
  </div>
</div>
</body></html>`;
const domU = new JSDOM(UNKNOWN_CLASS, {url: 'https://mooc1.chaoxing.com/unknown', runScripts: 'outside-only', pretendToBeVisual: true});
const uw = domU.window;
const ud = uw.document;
ud.addEventListener('click', (e) => {
    const row = e.target.closest ? e.target.closest('.row') : null;
    if (!row) return;
    [...ud.querySelectorAll('.row')].forEach((r) => r.classList.remove('is-picked'));
    row.classList.add('is-picked');
});
uw.eval(probe);
const uScan = JSON.parse(uw.__lumen.scan());
check('unknown class: structural scan finds one question', uScan.items.length === 1, uScan.items.length);
if (uScan.items.length === 1) {
    check('unknown class: options from "A." text', uScan.items[0].options.length === 4
        && uScan.items[0].options[2].t === 'private', JSON.stringify(uScan.items[0].options));
    check('unknown class: type inferred single choice', uScan.items[0].type === 0, uScan.items[0].type);
    const uFill = JSON.parse(uw.__lumen.fill(JSON.stringify({
        answers: [{qid: uScan.items[0].qid, type: uScan.items[0].type, answer: 'C'}]
    })));
    check('unknown class: fill succeeded after learning is-picked', uFill.ok === 1
        && uFill.res[0].indexOf(':written') > 0, JSON.stringify(uFill));
    check('unknown class: the third row is the picked one',
        [...ud.querySelectorAll('.row')].map(r => r.className.indexOf('is-picked') >= 0).join(',') === 'false,false,true,false',
        [...ud.querySelectorAll('.row')].map(r => r.className).join(' / '));
}

// ------------------------------------------------------------ runtime selector rules
console.log('probe: runtime selector rules');
const RULES_PAGE = `<!DOCTYPE html><html><body>
<div class="myq"><h3 class="tit">1. 只有类名的题目块</h3></div>
</body></html>`;
const domQ = new JSDOM(RULES_PAGE, {url: 'https://mooc1.chaoxing.com/rules', runScripts: 'outside-only', pretendToBeVisual: true});
const qw = domQ.window;
qw.eval(probe);
check('rules: nothing matched before setRules', JSON.parse(qw.__lumen.scan()).items.length === 0);
check('rules: setRules accepts an object', qw.__lumen.setRules({roots: ['.myq']}) === true);
check('rules: the block is found after setRules', JSON.parse(qw.__lumen.scan()).items.length === 1,
    qw.__lumen.scan());
const domQ2 = new JSDOM(RULES_PAGE, {url: 'https://mooc1.chaoxing.com/rules2', runScripts: 'outside-only', pretendToBeVisual: true});
domQ2.window.__lumenRules = {roots: ['.myq']};
domQ2.window.eval(probe);
check('rules: window.__lumenRules is read at injection time', JSON.parse(domQ2.window.__lumen.scan()).items.length === 1,
    domQ2.window.__lumen.scan());
check('rules: setRules rejects garbage', domQ2.window.__lumen.setRules('not json') === false);

// ---------------------------------------------------------------- blind fallback
console.log('probe: blind fallback (unknown single choice group)');
const BLIND_PAGE = `<!DOCTYPE html><html><body>
<div>1.【单选题】甲还是乙？</div>
<div><div>
  <label><input type="radio" name=""> 甲</label>
  <label><input type="radio" name=""> 乙</label>
</div></div>
</body></html>`;
const domB = new JSDOM(BLIND_PAGE, {url: 'https://mooc1.chaoxing.com/blind', runScripts: 'outside-only', pretendToBeVisual: true});
const bw = domB.window;
const bd = bw.document;
bw.eval(probe);
check('blind: scan alone finds nothing', JSON.parse(bw.__lumen.scan()).items.length === 0);
check('blind: blind() reports a two-key choice group', (() => {
    const info = JSON.parse(bw.__lumen.blind());
    return info.kind === 'choice' && info.multi === false && info.keys.join('') === 'AB';
})(), bw.__lumen.blind());
const bFill = JSON.parse(bw.__lumen.blindFill('B'));
check('blind: blindFill(B) taps the second option', bFill.ok === 1 && bFill.filled === true && bFill.state === 'B',
    JSON.stringify(bFill));
check('blind: only the second radio ends up checked',
    bd.querySelectorAll('input')[1].checked === true && bd.querySelectorAll('input')[0].checked === false);
const domPlain = new JSDOM('<!DOCTYPE html><html><body><p>普通设置页</p>'
    + '<input type="radio" name="x" value="A"><input type="radio" name="x" value="B"></body></html>',
    {url: 'https://mooc1.chaoxing.com/plain', runScripts: 'outside-only', pretendToBeVisual: true});
domPlain.window.eval(probe);
check('blind: a page without quiz words is not treated as blind',
    JSON.parse(domPlain.window.__lumen.blind()).kind === 'none', domPlain.window.__lumen.blind());

// ------------------------------------------- 手机端考试 (prettyCheckboxes, native radios)
// Structure of exm-mayuan-ans.chaoxing.com/exam/test/reVersionTestStartNew ("手机端考试"):
//   <ul class="zm_key"><li><input type=radio id=answer887516B value=B><label for=answer887516B>…
// The native radio is moved off-screen; the visible control is the label, and the page's own
// click handler (prettyCheckboxes) adds the class "zpchecked" to the label.
console.log('probe: 手机端考试 (prettyCheckboxes)');
const PHONE_PAGE = `<!DOCTYPE html><html><body>
<div class="zm_box">
  <h1 class="zm_title">一.单选题</h1>
  <form id="submitTest">
    <div class="zm_questions"><div class="zm_ask"><span>2、</span>资本-帝国主义侵略、压迫中国人民的过程是（）。
      <ul class="zm_key">
        <li><input type="radio" name="answer887516" id="answer887516A" value="A" /><label for="answer887516A"><span class="holderWrap"><span class="holder">A</span></span><em><cc>太平天国抗击洋枪队斗争</cc></em></label></li>
        <li><input type="radio" name="answer887516" id="answer887516B" value="B" /><label for="answer887516B"><span class="holderWrap"><span class="holder">B</span></span><em><cc>台湾高山族人民抵抗美军</cc></em></label></li>
        <li><input type="radio" name="answer887516" id="answer887516C" value="C" /><label for="answer887516C"><span class="holderWrap"><span class="holder">C</span></span><em><cc>义和团抗击八国联军</cc></em></label></li>
        <li><input type="radio" name="answer887516" id="answer887516D" value="D" /><label for="answer887516D"><span class="holderWrap"><span class="holder">D</span></span><em><cc>三元里人民抗英斗争</cc></em></label></li>
      </ul>
    </div></div>
    <input type="hidden" name="type887516" value="0" />
    <input type="hidden" name="questionId" value="887516" />
  </form>
</div>
</body></html>`;

function phoneDom() {
    const dom = new JSDOM(PHONE_PAGE, {url: 'https://exm-mayuan-ans.chaoxing.com/exam/test/reVersionTestStartNew', runScripts: 'outside-only', pretendToBeVisual: true});
    const pw = dom.window;
    const pd = pw.document;
    // prettyCheckboxes behaviour: click on the label marks that label zpchecked and checks the radio
    pd.querySelectorAll('label[for]').forEach((lab) => {
        lab.addEventListener('click', () => {
            const inp = pd.getElementById(lab.getAttribute('for'));
            if (inp && inp.type === 'radio') {
                pd.querySelectorAll('label[for]').forEach((x) => x.classList.remove('zpchecked'));
                lab.classList.add('zpchecked');
                inp.checked = true;
            }
        });
    });
    pw.eval(probe);
    return {pw, pd};
}

{
    const {pw, pd} = phoneDom();
    const pScan = JSON.parse(pw.__lumen.scan());
    check('phone: scan finds the question', pScan.items.length === 1, pScan.items.length);
    if (pScan.items.length === 1) {
        check('phone: type 0 and 4 options', pScan.items[0].type === 0 && pScan.items[0].options.length === 4,
            pScan.items[0].type + '/' + pScan.items[0].options.length);
        check('phone: option text from label', pScan.items[0].options[1].t === '台湾高山族人民抵抗美军',
            pScan.items[0].options[1].t);
        const pFill = JSON.parse(pw.__lumen.fill(JSON.stringify({answers: [{qid: '887516', type: 0, answer: 'B'}]})));
        check('phone: fill reports written/B', pFill.res[0].indexOf('written') > 0, JSON.stringify(pFill));
        check('phone: the label is visually marked zpchecked',
            pd.querySelector('label[for="answer887516B"]').className.indexOf('zpchecked') >= 0,
            [...pd.querySelectorAll('label')].map((l) => l.getAttribute('for') + '=' + l.className).join(' | '));
        check('phone: radio B is checked', pd.getElementById('answer887516B').checked === true);
    }
}

{
    // Stale state: a previous (wrong) click checked the hidden radio without marking the label.
    const {pw, pd} = phoneDom();
    pd.getElementById('answer887516B').checked = true;
    const pFill = JSON.parse(pw.__lumen.fill(JSON.stringify({answers: [{qid: '887516', type: 0, answer: 'B'}]})));
    check('phone: fill repairs a visually-unmarked selection', pFill.res[0].indexOf('written') > 0
        && pd.querySelector('label[for="answer887516B"]').className.indexOf('zpchecked') >= 0,
        JSON.stringify(pFill) + ' / ' + pd.querySelector('label[for="answer887516B"]').className);
}

// ------------------------------------------- Js.DUMP is valid JS and diag() works on the page
console.log('probe: Js.DUMP expression + __lumen.diag');
const javaSrc = fs.readFileSync(path.join(here, '..', 'app', 'src', 'main', 'java', 'com', 'goutou', 'junshi', 'answer', 'Js.java'), 'utf8');
const dumpAssign = javaSrc.match(/DUMP\s*=\s*([\s\S]*?);\s*\r?\n\}/);
check('Js.java has a DUMP constant', !!dumpAssign);
if (dumpAssign) {
    const literals = [...dumpAssign[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(m => JSON.parse('"' + m[1] + '"'));
    const dumpJs = literals.join('');
    let parsed = true;
    try {
        new vm.Script(dumpJs);
    } catch (e) {
        parsed = false;
        check('Js.DUMP parses as JavaScript', false, e.message);
    }
    if (parsed) {
        check('Js.DUMP parses as JavaScript', true);
    }
    let diagText = '';
    try {
        diagText = String(window.eval(dumpJs));
    } catch (e) {
        diagText = 'THREW ' + e.message;
    }
    let diag = null;
    try { diag = JSON.parse(diagText); } catch (e) { diag = null; }
    check('Js.DUMP returns JSON from a live page', !!diag, diagText.slice(0, 120));
    if (diag) {
        check('diag reports the 6 containers of the harness page', diag.containers === 6, diag.containers);
        check('diag items carry type/options/stem fields',
            diag.items.length > 0 && diag.items[0].opts && typeof diag.items[0].type === 'number'
            && typeof diag.items[0].stem === 'string', JSON.stringify(diag.items[0] || {}).slice(0, 200));
    }
}

// --------------------------------------- instrumented probe: answerField must ignore radios
console.log('probe: answerField only returns answer slots, not option radios');
const probeDebug = probe.replace('    // Non-enumerable so a page-wide key scan',
    '    window.__dbg = {answerField: answerField, labelFor: labelFor, readChoiceState: readChoiceState, clickTargetsFor: clickTargetsFor};\n'
    + '    // Non-enumerable so a page-wide key scan');
{
    // phone-style page: the option radios are named answer887516
    const domA = new JSDOM(`<!DOCTYPE html><html><body>
<input type="hidden" name="questionId" value="1" />
<ul class="zm_key">
  <li><input type="radio" name="answer1" id="answer1A" value="A" /><label for="answer1A">A 甲</label></li>
  <li><input type="radio" name="answer1" id="answer1B" value="B" /><label for="answer1B">B 乙</label></li>
</ul></body></html>`, {url: 'https://x.test/phone', runScripts: 'outside-only', pretendToBeVisual: true});
    domA.window.eval(probeDebug);
    check('answerField skips radios named answer<qid>', domA.window.__dbg.answerField('1') === null,
        String(domA.window.__dbg.answerField('1')));
    check('labelFor resolves the label in the same document',
        domA.window.__dbg.labelFor(domA.window.document.getElementById('answer1B')).getAttribute('for') === 'answer1B');
}
{
    // iframe: the question block lives in a frame document, labelFor must use that document
    const domB = new JSDOM('<!DOCTYPE html><html><body></body></html>', {url: 'https://x.test/frame', runScripts: 'outside-only', pretendToBeVisual: true});
    const ifr = domB.window.document.createElement('iframe');
    domB.window.document.body.appendChild(ifr);
    const idoc = ifr.contentDocument;
    idoc.body.innerHTML = '<div class="zm_key"><input type="radio" name="answer9" id="answer9B" value="B" /><label for="answer9B">B 乙</label></div>';
    const inp = idoc.getElementById('answer9B');
    domB.window.eval(probeDebug);
    const lab = domB.window.__dbg.labelFor(inp);
    check('labelFor finds a label inside an iframe document', !!lab && lab.getAttribute('for') === 'answer9B');
    check('clickTargetsFor includes the iframe label',
        domB.window.__dbg.clickTargetsFor(inp).indexOf(lab) >= 0);
}
{
    // original harness page: #answer881 is still an answer slot
    check('answerField still finds the hidden answer field', (() => {
        const dbgProbe = probeDebug;
        const domC = new JSDOM(PAGE, {url: 'https://mooc1.chaoxing.com/mooc2/work/dohomework?index=1', runScripts: 'outside-only', pretendToBeVisual: true});
        domC.window.eval(dbgProbe);
        const f = domC.window.__dbg.answerField('881');
        return !!f && f.id === 'answer881';
    })());
}

// ------------------------------------------------- radio re-answer must not tap the old option
console.log('probe: changing a single-choice answer');
{
    const domD = new JSDOM(PAGE, {url: 'https://mooc1.chaoxing.com/mooc2/work/dohomework?index=1', runScripts: 'outside-only', pretendToBeVisual: true});
    const dw = domD.window;
    const dd = dw.document;
    let oldOptionClicks = 0;
    dd.addEventListener('click', (e) => {
        const li = e.target.closest ? e.target.closest('li[name="C"]') : null;
        if (li && li.closest('#question881')) oldOptionClicks++;
    }, true);
    dw.eval(probe);
    const f1 = JSON.parse(dw.__lumen.fill(JSON.stringify({answers: [{qid: '881', type: 0, answer: 'C'}]})));
    check('first answer C written', f1.res[0].indexOf('written') > 0 && dd.querySelector('#question881 input[value="C"]').checked, JSON.stringify(f1));
    oldOptionClicks = 0;
    const f2 = JSON.parse(dw.__lumen.fill(JSON.stringify({answers: [{qid: '881', type: 0, answer: 'D'}]})));
    check('re-answer to D written', f2.res[0].indexOf('written') > 0, JSON.stringify(f2));
    check('D is now the checked radio', dd.querySelector('#question881 input[value="D"]').checked === true
        && dd.querySelector('#question881 input[value="C"]').checked === false);
    check('the old radio option was not tapped while changing the answer', oldOptionClicks === 0,
        'clicks on old option = ' + oldOptionClicks);
}

// -------------------------------------------------------------- native touch tap plan
console.log('probe: tapPlan (native touch coordinates)');
{
    const domT = new JSDOM(PHONE_PAGE, {url: 'https://exm-mayuan-ans.chaoxing.com/exam/test/reVersionTestStartNew', runScripts: 'outside-only', pretendToBeVisual: true});
    const tw = domT.window;
    const td = domT.window.document;
    // fake layout: give each label a real box (jsdom has no layout engine)
    const boxes = {'answer887516A': [100, 300, 600, 100], 'answer887516B': [100, 420, 600, 100],
        'answer887516C': [100, 540, 600, 100], 'answer887516D': [100, 660, 600, 100]};
    td.querySelectorAll('label[for]').forEach((lab) => {
        const b = boxes[lab.getAttribute('for')];
        lab.getBoundingClientRect = () => ({left: b[0], top: b[1], width: b[2], height: b[3],
            right: b[0] + b[2], bottom: b[1] + b[3], x: b[0], y: b[1]});
    });
    td.querySelectorAll('label[for]').forEach((lab) => {
        lab.addEventListener('click', () => {
            const inp = td.getElementById(lab.getAttribute('for'));
            if (inp && inp.type === 'radio') {
                td.querySelectorAll('label[for]').forEach((x) => x.classList.remove('zpchecked'));
                lab.classList.add('zpchecked');
                inp.checked = true;
            }
        });
    });
    tw.eval(probe);
    const plan = JSON.parse(tw.__lumen.tapPlan(JSON.stringify({answers: [{qid: '887516', type: 0, answer: 'B'}]})));
    check('tapPlan ok', plan.ok === 1, JSON.stringify(plan).slice(0, 120));
    check('tapPlan one tap for single choice B', plan.taps.length === 1 && plan.taps[0].key === 'B',
        JSON.stringify(plan.taps));
    if (plan.taps.length === 1) {
        const tp = plan.taps[0];
        check('tap point is the centre of the option label box',
            Math.round(tp.x) === 400 && Math.round(tp.y) === 470 && tp.w === 600 && tp.h === 100,
            JSON.stringify(tp));
    }
    // simulate the native touch having selected B (prettyCheckboxes click handler) -> plan is empty
    td.querySelector('label[for="answer887516B"]').click();
    const plan2 = JSON.parse(tw.__lumen.tapPlan(JSON.stringify({answers: [{qid: '887516', type: 0, answer: 'B'}]})));
    check('tapPlan skips an option already selected with a visual mark', plan2.taps.length === 0,
        JSON.stringify(plan2.taps));
    // stale state: radio checked but no visual mark -> one repair tap
    const domU = new JSDOM(PHONE_PAGE, {url: 'https://exm-mayuan-ans.chaoxing.com/x', runScripts: 'outside-only', pretendToBeVisual: true});
    const uw = domU.window;
    const ud = domU.window.document;
    ud.querySelectorAll('label[for]').forEach((lab) => {
        const b = boxes[lab.getAttribute('for')];
        lab.getBoundingClientRect = () => ({left: b[0], top: b[1], width: b[2], height: b[3], right: b[0] + b[2], bottom: b[1] + b[3], x: b[0], y: b[1]});
    });
    ud.getElementById('answer887516B').checked = true;
    uw.eval(probe);
    const plan3 = JSON.parse(uw.__lumen.tapPlan(JSON.stringify({answers: [{qid: '887516', type: 0, answer: 'B'}]})));
    check('tapPlan repairs a checked radio without a visual mark', plan3.taps.length === 1 && plan3.taps[0].key === 'B',
        JSON.stringify(plan3.taps));
    // text questions are left to fill() and produce no taps
    const plan4 = JSON.parse(uw.__lumen.tapPlan(JSON.stringify({answers: [{qid: '887516', type: 2, answer: 'a|b'}]})));
    check('tapPlan leaves text questions alone', plan4.taps.length === 0, JSON.stringify(plan4.taps));
}

console.log('');
if (failures === 0) {
    console.log('ALL CHECKS PASSED');
    process.exit(0);
} else {
    console.log(failures + ' CHECK(S) FAILED');
    process.exit(1);
}
