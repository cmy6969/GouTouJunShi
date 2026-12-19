/*
 * Lumen page probe.
 *
 * Injected into every WebView page of the host app.  It is completely passive until the native side
 * (or the floating button) asks it to do something:
 *
 *   ping()  -> 'QUESTIONS' | 'NONE'          cheap structural check
 *   scan()  -> JSON {ok, url, items:[...]}   full extraction
 *   fill()  -> JSON {ok, res:[...]}          apply answers + read back the result
 *   next()  -> 'next' | 'topreview' | 'click' | 'none'
 *   save()  -> 'submitForm' | 'click' | 'none'
 *
 * The DOM contract mirrors the question pages of the host app (container classes, hidden inputs
 * named questionId / type<id> / blankNum<id> / answer<id>, and the page's own helper functions such
 * as questionWrapSynFormAnswer / getTheNextQuestion / submitForm).  All of it is treated as
 * best-effort: every entry point is wrapped so a page change can never throw into the page.
 */
(function () {
    'use strict';
    if (window.__lumen && window.__lumen.v >= 5) {
        return 'ok';
    }

    var L = {v: 5, lastError: ''};
    /** Scroll target remembered by L.frame and used by L.scrollTo (may live in an iframe). */
    var shotCtx = null;
    /** Read-back of the last fill(); kept in this closure so it never becomes a global marker. */
    var verifiedText = '';

    /**
     * Selector rules.
     *
     * Class names of the host app change between releases, so these selectors are only one of
     * several signals: containers() / optionsOf() first try stable anchors (hidden questionId or
     * type fields, native radio / checkbox / textarea controls) and fall back to the rules below.
     * The rules can be extended at runtime without rebuilding the module:
     *
     *     window.__lumenRules = {roots: [...], options: [...], stems: [...], selected: [...]}
     *     __lumen.setRules({...})  /  __lumen.setRules('{"roots":[...]}')
     *
     * The native side injects `answer.probe_rules` (a JSON string) before probe injection.
     * Entries are appended to the built-in list.
     */
    var DEFAULT_RULES = {
        roots: [
            '.questionWrap', '.TiMu', '.tiMu', '.singleQuesId', '.questionLi', '.queBox',
            '.mark_item', '.questionItem', '.exam-item', '.pad_question', '.subjectDet',
            '.mark_itemBox', '.topic-item', '.question-item'
        ],
        options: [
            '.singleChoice', '.mulChoice', '.trueOrFalse', '.judgeoption',
            '.child-singleChoice', '.child-mulChoice', 'li[choice_name]',
            '.optionItem', '.option_li', '.radio_option', '.checkbox_option',
            '.radioItemCont', '.checkItemCont', '.option-item', '.optionUl li', '.answerBg li',
            '.choose[orichoice]', '.choose',
            '.dxcheck[orichoice]', '.dxcheck',
            '.check[data]', '.Answer .check',
            // 手机端考试 (exm-mayuan-ans / reVersionTestStartNew): prettyCheckboxes-style option rows
            '.zm_key li label', 'ul.zm_key li label'
        ],
        stems: [
            '.Zy_TItle', '.tit', '.mark_name', '.mark_name_one', '.stem', '.q-title',
            'h3.tit', '.Cy_TItle', '.question-title', '.que-title',
            '.timuStyle'
        ],
        selected: [
            '.dxchecked', '.checked', '.on', '.cur', '.selected',
            '[aria-checked="true"]', '[aria-selected="true"]',
            '[data-selected="true"]', '[data-checked="true"]',
            // prettyCheckboxes (手机端考试) marks the selected label with this class
            '.zpchecked'
        ]
    };
    var RULES = {roots: [], options: [], stems: [], selected: []};
    var ROOT_SEL = '';
    var OPT_SEL = '';
    var STEM_SEL = '';
    var SEL_SEL = '';
    /** Class names the page was observed to toggle on an option when it got selected. */
    var LEARNED_SELECTED = [];

    function mergeRules(rules) {
        var keys = ['roots', 'options', 'stems', 'selected'];
        for (var i = 0; i < keys.length; i++) {
            var key = keys[i];
            var out = [];
            var seen = {};
            var sources = [DEFAULT_RULES[key], RULES[key] || [], (rules && rules[key]) || []];
            for (var s = 0; s < sources.length; s++) {
                var src = sources[s];
                if (!src || typeof src.length !== 'number') continue;
                for (var j = 0; j < src.length; j++) {
                    var v = src[j];
                    if (typeof v !== 'string' || !v || seen[v]) continue;
                    seen[v] = 1;
                    out.push(v);
                }
            }
            RULES[key] = out;
        }
        rebuildSelectors();
    }

    function rebuildSelectors() {
        ROOT_SEL = RULES.roots.join(',');
        OPT_SEL = RULES.options.join(',');
        STEM_SEL = RULES.stems.join(',');
        var sel = RULES.selected.slice(0);
        for (var i = 0; i < LEARNED_SELECTED.length; i++) {
            sel.push('.' + LEARNED_SELECTED[i]);
        }
        sel.push('input:checked');
        SEL_SEL = sel.join(',');
    }

    function rulesFromWindow() {
        try {
            var ext = window.__lumenRules;
            if (typeof ext === 'string') {
                ext = JSON.parse(ext);
            }
            return ext && typeof ext === 'object' ? ext : null;
        } catch (e) {
            return null;
        }
    }

    mergeRules(rulesFromWindow());

    /** Extends the selector rules (JSON string or object) and rebuilds the live selectors. */
    L.setRules = function (rules) {
        try {
            if (typeof rules === 'string') {
                rules = JSON.parse(rules);
            }
            if (!rules || typeof rules !== 'object') return false;
            mergeRules(rules);
            return true;
        } catch (e) {
            return false;
        }
    };

    function txt(el) {
        if (!el) return '';
        var s = (el.innerText !== undefined ? el.innerText : el.textContent) || '';
        return String(s).replace(/\s+/g, ' ').trim();
    }

    function attr(el, name) {
        if (!el || !el.getAttribute) return '';
        var v = el.getAttribute(name);
        return v === null || v === undefined ? '' : String(v);
    }

    /** The <label for="id"> of an input, looked up in the input's own document (iframes included). */
    function labelFor(input) {
        if (!input || !input.id) return null;
        try {
            var doc = input.ownerDocument || document;
            var labs = doc.getElementsByTagName('label');
            for (var i = 0; i < labs.length; i++) {
                if (attr(labs[i], 'for') === input.id) return labs[i];
            }
        } catch (e) { /* ignore */ }
        return null;
    }

    function nodes(parent, sel) {
        try {
            if (!parent || !parent.querySelectorAll) return [];
            return Array.prototype.slice.call(parent.querySelectorAll(sel));
        } catch (e) {
            return [];
        }
    }

    function docs() {
        var out = [document];
        nodes(document, 'iframe,frame').forEach(function (f) {
            try {
                if (f.contentDocument) out.push(f.contentDocument);
            } catch (e) { /* cross origin frame */ }
        });
        return out;
    }

    function valueOf(el) {
        if (!el) return '';
        if (el.value !== undefined && el.value !== null) return String(el.value);
        return txt(el);
    }

    function qidOf(el) {
        var input = el.querySelector && el.querySelector('input[name="questionId"],input[name="qid"]');
        if (input) {
            var v = valueOf(input);
            if (v) return v;
        }
        var direct = attr(el, 'data-qid') || attr(el, 'data-questionid') || attr(el, 'qid');
        if (direct) return direct;
        var id = attr(el, 'id');
        if (id) {
            var m = id.match(/(\d{3,})/);
            if (m) return m[1];
        }
        var hidden = el.querySelector && el.querySelector('input[name^="type"]');
        if (hidden) {
            var mm = attr(hidden, 'name').match(/^type(\d+)$/);
            if (mm) return mm[1];
        }
        return '';
    }

    /** True when the two options read like 对/错 (or true/false). */
    function looksLikeJudge(el, qid) {
        var opts = optionsOf(el, qid);
        if (opts.length !== 2) return false;
        var a = String(opts[0].t || '').replace(/\s+/g, '');
        var b = String(opts[1].t || '').replace(/\s+/g, '');
        return /^(对|正确|是|√|✓|true|t|yes|y)$/i.test(a)
            && /^(错|错误|否|×|✗|false|f|no|n)$/i.test(b);
    }

    /**
     * Question type of one block.
     *
     * Ordered from the most stable signal to the least: hidden type field, data attribute, the
     * type words in the block's own text, then the controls the page renders (radio / checkbox /
     * text surface).  Only the last step is used when the page was redesigned and no known field
     * name exists.
     */
    function typeOf(el, qid) {
        var t = el.querySelector && el.querySelector('input[name="type' + qid + '"]');
        if (t) {
            var v = parseInt(valueOf(t), 10);
            if (!isNaN(v)) return v;
        }
        var dt = attr(el, 'data-type');
        if (dt) {
            var d = parseInt(dt, 10);
            if (!isNaN(d)) return d;
        }
        var name = txt(el.querySelector && el.querySelector(
            '.newZy_TItle,.typeName,.mark_name,.question-type,.type'));
        if (!name) {
            name = txt(el).slice(0, 80);
        }
        if (/多选/.test(name)) return 1;
        if (/判断/.test(name)) return 3;
        if (/填空/.test(name)) return 2;
        if (/简答|问答|论述|名词解释|计算/.test(name)) return 4;
        if (/单选/.test(name)) return 0;
        // No words to go by: infer the type from the controls the page actually renders.
        var radios = 0;
        var checks = 0;
        var texts = 0;
        var essay = false;
        try {
            radios = el.querySelectorAll('input[type="radio"]').length;
            checks = el.querySelectorAll('input[type="checkbox"]').length;
            texts = el.querySelectorAll('textarea,[contenteditable="true"],iframe,[role="radio"],[role="checkbox"]').length;
            essay = !!el.querySelector('iframe[id^="ueditor_"],[contenteditable="true"],.edui-editor,.editorItem');
        } catch (e) { /* ignore */ }
        if (checks >= 2) return 1;
        if (radios >= 2) {
            return looksLikeJudge(el, qid) ? 3 : 0;
        }
        if (el.querySelector && el.querySelectorAll('[role="radio"]').length >= 2) {
            return 0;
        }
        if (texts > 0) {
            return essay ? 4 : 2;
        }
        return -1;
    }

    function cleanStem(s) {
        var out = String(s || '').replace(/\s+/g, ' ').trim();
        out = out.replace(/^(?:标记|已标记|收藏|已收藏)\s*/, '');
        out = out.replace(/^(单选题|多选题|判断题|填空题|简答题|问答题|论述题|名词解释|计算题)\s*/, '');
        out = out.replace(/^\d+\s*[\.、:：)]\s*/, '');
        out = out.replace(/^[\[【(（]\s*(单选题|多选题|判断题|填空题|简答题|问答题|论述题|名词解释|计算题)\s*[\]】)）]\s*/, '');
        out = out.replace(/^[\(\（]\s*\d+(\.\d+)?\s*分\s*[\)\）]\s*/, '');
        return out.trim();
    }

    function stemOf(el) {
        var node = el.querySelector(STEM_SEL);
        var text = '';
        if (node) {
            // Clone and drop the badge ("标记"/"已收藏") and the type header ("单选题"), which the
            // page renders inside the same title block as the stem.
            var clone = node.cloneNode(true);
            var drops = clone.querySelectorAll(
                '.asFlagBtn,.lb,.mark_name,.newZy_TItle,.typeName,h1,h2,svg,script,style');
            for (var i = 0; i < drops.length; i++) {
                if (drops[i].parentNode) {
                    drops[i].parentNode.removeChild(drops[i]);
                }
            }
            text = cleanStem(txt(clone));
        }
        if (!text) {
            // Unknown structure: take the block text without the answer surfaces and options, so
            // the stem does not drag option texts along.
            var clean = '';
            try {
                var copy = el.cloneNode(true);
                var junk = copy.querySelectorAll(
                    'input,textarea,select,button,script,style,svg,iframe,label,'
                    + '.answerInfo,.option,.option-item,.options');
                for (var j = 0; j < junk.length; j++) {
                    if (junk[j].parentNode) junk[j].parentNode.removeChild(junk[j]);
                }
                clean = String(copy.textContent || '');
            } catch (e) { clean = txt(el); }
            text = cleanStem(clean);
            var cut = text.search(/[A-D]\s*[\.、．]/);
            if (cut > 12) text = text.slice(0, cut).trim();
            if (!text) text = cleanStem(txt(el));
        }
        if (text.length > 900) text = text.slice(0, 900);
        return text;
    }

    function keyOf(n) {
        if (!n) return '';
        if (n.tagName === 'INPUT') {
            var iv = String(n.value || '').trim();
            var il = iv.toLowerCase();
            if (/^[A-Ha-h]$/.test(iv)) return iv.toUpperCase();
            if (il === 'true' || iv === '对') return 'A';
            if (il === 'false' || iv === '错') return 'B';
        }
        // `orichoice` first: the phone homework page uses data="answer<qid>" on every option, which
        // is not a key at all.
        var k = attr(n, 'orichoice') || attr(n, 'choice_name') || attr(n, 'name');
        if (!k) {
            var d = attr(n, 'data');
            if (d && !/^answer\d+$/i.test(d)) {
                k = d;
            }
        }
        if (k) {
            // True/false options carry the value in data="true|false"; the pipeline speaks A/B.
            var low = String(k).toLowerCase();
            if (low === 'true' || low === '对' || low === '正确') {
                return 'A';
            }
            if (low === 'false' || low === '错' || low === '错误') {
                return 'B';
            }
            var letters = k.replace(/[^A-Za-z]{1,}$/, '').replace(/^[^A-Za-z]+/, '');
            if (letters) return letters;
        }
        var inner = n.querySelector && n.querySelector('input[type="hidden"],.No,.num,.check,.option-key');
        if (inner) {
            var v = attr(inner, 'choice_name') || valueOf(inner);
            if (v) return String(v).replace(/[^A-Za-z]/g, '').slice(0, 3);
        }
        var label = n.querySelector && n.querySelector('.num,.No,.letter,.holder');
        if (label) {
            var lv = txt(label).replace(/[^A-Za-z]/g, '');
            if (lv) return lv.slice(0, 3);
        }
        // Last resort: the option text itself starts with "A." / "A、" / "A ".
        var own = txt(n);
        var m = own.match(/^\s*([A-H])(?:\s*[\.、．:：\)）]|\s)\s*\S/);
        if (m) return m[1];
        return '';
    }

    function optionText(n) {
        var info = n.querySelector && n.querySelector('.answerInfo,.info,.aBox,.ansBox,.option-text,.text');
        var s = txt(info || n);
        // The phone homework page keeps only the letter in the option element and the text in the
        // next sibling (or in an element whose id is that letter).
        if (s.replace(/[^A-Za-z]/g, '').length >= s.replace(/\s+/g, '').length - 1 && s.length <= 3) {
            var key = keyOf(n);
            var sib = n.nextElementSibling;
            var sibText = sib ? txt(sib) : '';
            if (sibText) {
                s = sibText;
            } else if (key && document.getElementById(key)) {
                s = txt(document.getElementById(key));
            }
        }
        return s.replace(/^\s*[A-Za-z](?:\s*[\.、．:：\)）]\s*|\s+)/, '').replace(/\s+/g, ' ').trim();
    }

    /** Closest element that represents one option of a native radio/checkbox input. */
    function closestOptionHolder(node) {
        var el = node;
        for (var i = 0; el && el.nodeType === 1 && i < 6; i++, el = el.parentElement) {
            var tag = el.tagName;
            if (tag === 'LABEL' || tag === 'LI') return el;
            var role = attr(el, 'role');
            if (role === 'radio' || role === 'checkbox' || role === 'option') return el;
            var cls = ' ' + String(el.className || '') + ' ';
            if (/ Answer | option | optionItem | singleChoice | mulChoice | trueOrFalse | judgeoption | choose | dxcheck /.test(cls)) {
                return el;
            }
        }
        return node && node.parentElement ? node.parentElement : node;
    }

    /** A/B/C… by position among the sibling items that hold a control. */
    function indexKeyOf(node) {
        try {
            var holder = closestOptionHolder(node);
            var parent = holder && holder.parentElement;
            if (!parent) return '';
            var kids = [];
            for (var i = 0; i < parent.children.length; i++) {
                var c = parent.children[i];
                if (c.querySelector && c.querySelector(
                        'input[type="radio"],input[type="checkbox"],[role="radio"],[role="checkbox"]')) {
                    kids.push(c);
                }
            }
            var at = kids.indexOf(holder);
            if (kids.length >= 2 && at >= 0 && at < 10) return String.fromCharCode(65 + at);
        } catch (e) { /* ignore */ }
        return '';
    }

    /** Letter key of one native radio / checkbox input. */
    function keyForInput(inp) {
        if (!inp) return '';
        var raw = String(inp.value || '').trim();
        if (/^[A-Ha-h]$/.test(raw)) return raw.toUpperCase();
        if (/^true$/i.test(raw) || raw === '对') return 'A';
        if (/^false$/i.test(raw) || raw === '错') return 'B';
        var holder = closestOptionHolder(inp);
        if (holder && holder !== inp) {
            var k = keyOf(holder);
            if (k && /^[A-H]$/i.test(k)) return k.toUpperCase();
            var t = txt(holder);
            var m = t.match(/^\s*([A-H])\s*[\.、．:：\)）]/);
            if (m) return m[1];
        }
        return indexKeyOf(inp);
    }

    /** Text of a native option: holder text minus key / badges, label[for], aria-label. */
    function optionTextOf(inp, holder, key) {
        var text = '';
        try {
            var scope = (holder && holder !== inp) ? holder : inp;
            var clone = scope.cloneNode(true);
            var drop = clone.querySelectorAll(
                'input,textarea,select,script,style,svg,.num,.No,.letter,.option-key,.key,.holder,.holderWrap');
            for (var i = 0; i < drop.length; i++) {
                if (drop[i].parentNode) drop[i].parentNode.removeChild(drop[i]);
            }
            text = String(clone.textContent || '').replace(/\s+/g, ' ').trim();
        } catch (e) { /* ignore */ }
        if (!text) {
            try {
                var lf = labelFor(inp);
                if (lf) text = txt(lf);
            } catch (e1) { /* ignore */ }
        }
        if (!text) {
            text = attr(inp, 'aria-label') || attr(inp, 'title') || attr(holder || inp, 'aria-label') || '';
        }
        if (text && key) {
            try {
                var re = new RegExp('^\\s*' + key + '(?:\\s*[\\.、．:：\\)）]\\s*|\\s+)');
                var cut = text.replace(re, '');
                if (cut && cut !== text) text = cut;
                else if (text.replace(/\\s+/g, '') === key) text = '';
            } catch (e2) { /* ignore */ }
        }
        return text.replace(/\s+/g, ' ').trim();
    }

    /** Native radio / checkbox options of a question, in DOM order. */
    function nativeOptions(el) {
        var inputs = [];
        try {
            inputs = Array.prototype.slice.call(
                el.querySelectorAll('input[type="radio"],input[type="checkbox"]'));
        } catch (e) { inputs = []; }
        if (inputs.length < 2) return [];
        var out = [];
        for (var i = 0; i < inputs.length; i++) {
            var inp = inputs[i];
            var holder = closestOptionHolder(inp);
            var key = keyForInput(inp) || String.fromCharCode(65 + i);
            var t = optionTextOf(inp, holder, key);
            if (!t) continue;
            var src = '';
            try {
                var img = holder && holder.querySelector && holder.querySelector('img');
                if (img) src = String(img.getAttribute('src') || img.src || '').slice(0, 300);
            } catch (e2) { /* ignore */ }
            out.push({k: key.toUpperCase(), t: t, src: src});
        }
        return out;
    }

    /**
     * Option-like sibling groups whose text starts with a letter: "A. final" / "A、final" / "A final".
     * Returns the deepest matching group only: [{el, key, text}].
     */
    function letterItems(el) {
        var parents = [];
        try {
            parents = Array.prototype.slice.call(el.querySelectorAll('div,ul,ol,dl,section,table,span,p'));
        } catch (e) { parents = []; }
        for (var p = parents.length - 1; p >= 0; p--) {
            var kids = parents[p].children || [];
            if (kids.length < 2 || kids.length > 8) continue;
            var items = [];
            var seen = {};
            var ok = true;
            for (var i = 0; i < kids.length; i++) {
                var m = txt(kids[i]).match(/^\s*([A-H])\s*(?:[\.、．:：\)）]|\s)\s*(\S.*)$/);
                if (!m || seen[m[1]]) { ok = false; break; }
                seen[m[1]] = 1;
                items.push({el: kids[i], key: m[1], text: m[2].trim()});
            }
            if (ok && items.length >= 2) return items;
        }
        return [];
    }

    /**
     * Extracts the options of one question.
     *
     * Strategy cascade, most stable first:
     *   1. native radio / checkbox inputs (value, holder text — no class names involved);
     *   2. rule selectors (DEFAULT_RULES.options + runtime rules: orichoice / choice_name / …);
     *   3. ARIA radio / checkbox / option roles;
     *   4. list items whose text starts with "A." / "A、".
     */
    function optionsOf(el, qid) {
        var out = [];
        var seen = {};
        function add(k, t, src) {
            if (!k) return;
            var up = String(k).toUpperCase();
            if (!/^[A-H]$/.test(up) || seen[up]) return;
            if (!t) {
                if (!src) return;
                // Image options (very common in physics/maths papers): keep the image URL.
                t = '[图片]';
            }
            seen[up] = 1;
            out.push({k: up, t: t.length > 300 ? t.slice(0, 300) : t, src: src || ''});
        }
        // 1) native controls
        nativeOptions(el).forEach(function (o) { add(o.k, o.t, o.src); });
        // 2) rule selectors
        if (out.length < 2) {
            var list = nodes(el, OPT_SEL + (qid ? ',.choice' + qid + ' li,.choice' + qid : ''));
            list.forEach(function (n) {
                var k = keyOf(n);
                if (!k) return;
                var t = optionText(n);
                var src = '';
                var img = n.querySelector && n.querySelector('img');
                if (img) {
                    src = String(img.getAttribute('src') || img.src || '').slice(0, 300);
                }
                add(k, t, src);
            });
        }
        // 3) ARIA roles
        if (out.length < 2) {
            nodes(el, '[role="radio"],[role="checkbox"],[role="option"]').forEach(function (n) {
                var k = keyOf(n);
                if (!k) k = indexKeyOf(n) || (out.length < 10 ? String.fromCharCode(65 + out.length) : '');
                var img = n.querySelector && n.querySelector('img');
                add(k, optionText(n), img ? String(img.getAttribute('src') || img.src || '').slice(0, 300) : '');
            });
        }
        // 4) text-prefixed items ("A. 选项文字")
        if (out.length < 2) {
            var items = [];
            try {
                items = Array.prototype.slice.call(el.querySelectorAll('li,p,div,label,span'));
            } catch (e) { items = []; }
            // deepest first: an outer wrapper that starts with "A." normally just contains the list
            items.reverse();
            items.forEach(function (n) {
                var t = txt(n);
                var m = t.match(/^([A-H])\s*[\.、．:：\)）]\s*(.+)$/);
                if (!m) return;
                var img = n.querySelector && n.querySelector('img');
                add(m[1], m[2].trim(), img ? String(img.getAttribute('src') || img.src || '').slice(0, 300) : '');
            });
        }
        // 5) letter-prefixed sibling items ("A. final")
        if (out.length < 2) {
            letterItems(el).forEach(function (it) {
                var img = it.el.querySelector && it.el.querySelector('img');
                add(it.key, it.text, img ? String(img.getAttribute('src') || img.src || '').slice(0, 300) : '');
            });
        }
        if (out.length === 0) {
            if (/^(对|错)$/.test(txt(el.querySelector('.judgeoption,.trueOrFalse')) || '')) {
                out.push({k: 'A', t: '对'});
                out.push({k: 'B', t: '错'});
            }
        }
        out.sort(function (a, b) { return a.k < b.k ? -1 : (a.k > b.k ? 1 : 0); });
        return out;
    }

    /**
     * One entry per blank, in page order.
     *
     * <p>学习通 renders each blank as {@code .editorItem[blankobj=N][data-editorindex=N-1]} holding a
     * rich-text editor; that editor also contains a hidden textarea, so counting both surfaces
     * reported a five-blank question as ten and the answer was split wrongly.</p>
     */
    function blankHosts(el, qid) {
        var wraps = nodes(el, '.editorItem,[data-itemid],[data-editorindex],[blankobj]');
        var out = [];
        for (var i = 0; i < wraps.length; i++) {
            var nested = false;
            for (var j = 0; j < wraps.length; j++) {
                if (i !== j && wraps[j].contains && wraps[j].contains(wraps[i])) {
                    nested = true;
                    break;
                }
            }
            if (!nested) {
                out.push(wraps[i]);
            }
        }
        if (out.length > 0) {
            out.sort(function (a, b) {
                var ia = parseInt(attr(a, 'data-editorindex') || attr(a, 'blankobj'), 10);
                var ib = parseInt(attr(b, 'data-editorindex') || attr(b, 'blankobj'), 10);
                if (isNaN(ia) || isNaN(ib) || ia === ib) {
                    return 0;
                }
                return ia - ib;
            });
            return out;
        }
        var areas = nodes(el, 'textarea[id^="my-content' + (qid || '') + '-"],'
            + 'textarea[name^="answer' + (qid || '') + '"]');
        if (areas.length > 0) {
            return areas;
        }
        return nodes(el, 'textarea');
    }

    /** How many blanks currently hold text, for the verify log. */
    function blanksFilled(el, qid) {
        var hosts = blankHosts(el, qid);
        var filled = 0;
        for (var i = 0; i < hosts.length; i++) {
            if (readEditorText(hosts[i])) {
                filled++;
            }
        }
        return filled + '/' + hosts.length;
    }

    function blanksOf(el, qid) {
        var count = 0;
        var bn = el.querySelector('input[name="blankNum' + qid + '"]');
        if (bn) {
            var raw = valueOf(bn).trim();
            if (raw) {
                var parts = raw.split(/[,，、]/).filter(function (x) { return x.trim().length > 0; });
                if (parts.length > 1) {
                    count = parts.length;
                } else {
                    var n = parseInt(parts[0], 10);
                    if (!isNaN(n) && n > 0) count = n;
                }
            }
        }
        // One host per blank: the editor wrapper already contains the textarea it renders into.
        var hosts = blankHosts(el, qid);
        if (hosts.length > count) count = hosts.length;
        return count;
    }

    /** Number of answer surfaces (controls / editors) inside an element. */
    function countSurfaces(el) {
        try {
            return el.querySelectorAll(
                'input[type="radio"],input[type="checkbox"],textarea,select,'
                + '[contenteditable="true"],[role="radio"],[role="checkbox"],iframe').length;
        } catch (e) {
            return 0;
        }
    }

    /** How much an element reads like one question block (type words, numbering). */
    function blockScore(el) {
        var t = '';
        try { t = txt(el); } catch (e) { return 0; }
        var score = 0;
        if (/单选题|多选题|判断题|填空题|简答题|问答题|论述题|名词解释|计算题/.test(t)) score += 2;
        if (/(^|\s)\d+\s*[\.、．:：)）]/.test(t)) score += 1;
        if (/[【\[]\s*(单选|多选|判断|填空|简答|问答|论述)/.test(t)) score += 1;
        return score;
    }

    /** Lowest common ancestor of two elements. */
    function lca(a, b) {
        var seen = [];
        for (var x = a; x; x = x.parentElement) seen.push(x);
        for (var y = b; y; y = y.parentElement) {
            if (seen.indexOf(y) >= 0) return y;
        }
        return null;
    }

    /** True when el is inside (or is) any element of the list. */
    function insideAny(el, list) {
        for (var i = 0; i < list.length; i++) {
            try {
                if (list[i] === el || (list[i].contains && list[i].contains(el))) return true;
            } catch (e) { /* ignore */ }
        }
        return false;
    }

    /** Number of distinct radio / checkbox name groups inside an element. */
    function groupCount(el) {
        var names = {};
        var n = 0;
        try {
            var list = el.querySelectorAll('input[type="radio"],input[type="checkbox"]');
            for (var i = 0; i < list.length; i++) {
                var nm = attr(list[i], 'name') || '';
                if (!names[nm]) { names[nm] = 1; n++; }
            }
        } catch (e) { /* ignore */ }
        return n;
    }

    /**
     * Nearest ancestor of an anchor input that looks like one complete question block.
     *
     * Climbs until the ancestor holds an answer surface and some text, and stops before an
     * ancestor that already contains a second questionId input (that would be the whole paper).
     */
    function blockFromAnchor(anchor) {
        var el = anchor.parentElement;
        var fallback = null;
        for (var d = 0; el && d < 12; d++, el = el.parentElement) {
            var tag = el.tagName;
            if (!tag || tag === 'BODY' || tag === 'HTML') break;
            var ids = 0;
            try { ids = el.querySelectorAll('input[name="questionId"]').length; } catch (e) { ids = 0; }
            if (ids > 1) break;
            if (countSurfaces(el) > 0) {
                if (!fallback) fallback = el;
                if (txt(el).length >= 8 && blockScore(el) > 0) return el;
            }
            if (tag === 'FORM') break;
        }
        if (!fallback) {
            // No answer surface in sight (pure text question): fall back to the page's own
            // wrappers around the questionId field, like before the structural rewrite.
            try {
                fallback = anchor.closest('form,#question,.pad_h1,.questionDetail,.subject_det');
            } catch (e) { fallback = null; }
        }
        return fallback;
    }

    /**
     * Question blocks recognised from the controls they hold — no class names, no hidden ids.
     * Used when neither the rule selectors nor the questionId anchors find anything.
     */
    function structuralBlocks(d) {
        var out = [];
        // a) radio / checkbox groups: the block is the common ancestor of one group, climbed
        //    until it carries stem-like text (but never into a neighbour's group).
        var inputs = [];
        try {
            inputs = Array.prototype.slice.call(
                d.querySelectorAll('input[type="radio"],input[type="checkbox"]'));
        } catch (e) { inputs = []; }
        var groups = {};
        var order = [];
        inputs.forEach(function (inp, idx) {
            var name = attr(inp, 'name') || ('#' + idx);
            if (!groups[name]) { groups[name] = []; order.push(name); }
            groups[name].push(inp);
        });
        order.forEach(function (name) {
            var g = groups[name];
            if (g.length < 2) return;
            var block = g[0];
            for (var i = 1; i < g.length; i++) {
                block = lca(block, g[i]);
                if (!block) return;
            }
            var cur = block;
            var best = block;
            for (var depth = 0; cur && depth < 5; depth++, cur = cur.parentElement) {
                var tag = cur.tagName;
                if (!tag || tag === 'BODY' || tag === 'HTML' || tag === 'FORM') break;
                if (cur !== block && groupCount(cur) > 1) break;
                best = cur;
                if (txt(cur).length >= 12 && blockScore(cur) > 0) break;
            }
            out.push(best);
        });
        // b) text surfaces (textarea / contenteditable / editor wrappers)
        var areas = [];
        try {
            areas = Array.prototype.slice.call(d.querySelectorAll(
                'textarea,[contenteditable="true"],iframe[id^="ueditor_"],.editorItem,[data-editorindex]'));
        } catch (e2) { areas = []; }
        areas.forEach(function (a) {
            if (insideAny(a, out)) return;
            var cur = a.parentElement;
            var best = null;
            for (var depth = 0; cur && depth < 8; depth++, cur = cur.parentElement) {
                var tag = cur.tagName;
                if (!tag || tag === 'BODY' || tag === 'HTML' || tag === 'FORM') break;
                best = cur;
                if (countSurfaces(cur) > 1 && txt(cur).length < 20) continue;
                if (txt(cur).length >= 12 && blockScore(cur) > 0) break;
            }
            if (best) out.push(best);
        });
        // c) option-like sibling groups whose text starts with a letter ("A.…", "B.…")
        var parents = [];
        try {
            parents = Array.prototype.slice.call(d.querySelectorAll('div,ul,ol,dl,section,table'));
        } catch (e4) { parents = []; }
        parents.forEach(function (p) {
            var kids = p.children || [];
            if (kids.length < 2 || kids.length > 8) return;
            var seenLetters = {};
            var count = 0;
            for (var i = 0; i < kids.length; i++) {
                var m = txt(kids[i]).match(/^\s*([A-H])\s*(?:[\.、．:：\)）]|\s)\s*\S/);
                if (!m || seenLetters[m[1]]) return;
                seenLetters[m[1]] = 1;
                count++;
            }
            if (count < 2) return;
            // climb from the option list to the block that carries the stem
            var cur = p;
            var best = p;
            for (var depth = 0; cur && depth < 5; depth++, cur = cur.parentElement) {
                var tag = cur.tagName;
                if (!tag || tag === 'BODY' || tag === 'HTML' || tag === 'FORM') break;
                best = cur;
                if (txt(cur).length >= 12 && blockScore(cur) > 0) break;
            }
            out.push(best);
        });
        // dedupe: when one candidate contains another, keep only the outer one
        var final = [];
        for (var i = 0; i < out.length; i++) {
            var el = out[i];
            var dup = false;
            for (var j = 0; j < out.length; j++) {
                if (i === j) continue;
                var o = out[j];
                if (o === el) {
                    if (j < i) { dup = true; break; }
                    continue;
                }
                try { if (o.contains && o.contains(el)) { dup = true; break; } } catch (e3) { /* ignore */ }
            }
            if (!dup && final.indexOf(el) < 0) final.push(el);
        }
        return final;
    }

    /**
     * All question containers of the page, in document order.
     *
     * Signals, in order: rule selectors (class names), hidden questionId inputs (anchor), and —
     * only when nothing else matched — the structural heuristics above.
     */
    function containers() {
        var out = [];
        var seenQid = {};
        var seq = 0;
        docs().forEach(function (d) {
            var candidates = [];
            // 1) class / attribute selectors
            try {
                candidates = candidates.concat(Array.prototype.slice.call(d.querySelectorAll(ROOT_SEL)));
            } catch (e) { /* ignore */ }
            // 2) anchors: hidden questionId inputs → the block around each one
            var anchors = [];
            try {
                anchors = Array.prototype.slice.call(
                    d.querySelectorAll('input[name="questionId"],input[name="qid"]'));
            } catch (e1) { anchors = []; }
            anchors.forEach(function (input) {
                var block = blockFromAnchor(input);
                if (block && candidates.indexOf(block) < 0) candidates.push(block);
            });
            // 3) structure-only fallback when no class name and no anchor matched
            if (candidates.length === 0) {
                candidates = structuralBlocks(d);
            }
            // drop candidates nested inside another candidate (the outer block is the question)
            var top = [];
            for (var i = 0; i < candidates.length; i++) {
                var c = candidates[i];
                var inner = false;
                for (var j = 0; j < candidates.length; j++) {
                    if (i === j) continue;
                    var o = candidates[j];
                    if (o === c) {
                        if (j < i) { inner = true; break; }
                        continue;
                    }
                    try { if (o.contains && o.contains(c)) { inner = true; break; } } catch (e2) { /* ignore */ }
                }
                if (!inner) top.push(c);
            }
            top.forEach(function (el) {
                var qid = qidOf(el);
                if (!qid) {
                    // Pages without a questionId field: synthesise a stable id so the answer can
                    // still be applied by position.
                    seq++;
                    qid = '@' + seq;
                }
                if (seenQid[qid]) return;
                seenQid[qid] = 1;
                out.push({el: el, qid: qid, doc: d});
            });
        });
        return out;
    }

    L.ping = function () {
        try {
            var list = containers();
            if (list.length > 0) return 'QUESTIONS';
            var body = document.body ? String(document.body.innerText || '') : '';
            if (/单选题|多选题|判断题|填空题|简答题|共\s*\d+\s*题|答题卡/.test(body)) {
                return 'QUESTIONS';
            }
        } catch (e) {
            L.lastError = String(e && e.message || e);
        }
        return 'NONE';
    };

    /**
     * True when the question (stem or options) really carries a picture.
     *
     * <p>Not "any image element": every question's title block also holds the 标记 badge with an
     * inline {@code <svg>} flag, and the page background carries watermarks.  Those made every
     * question look like a picture question, so the vision model was used even for plain text.</p>
     */
    function hasPicture(el, opts) {
        try {
            if (opts && opts.length) {
                for (var i = 0; i < opts.length; i++) {
                    if (opts[i].src) return 1;
                    if (opts[i].t === '[图片]') return 1;
                }
            }
            var pics = el.querySelectorAll('img,canvas,math,[style*="background-image"]');
            for (var j = 0; j < pics.length; j++) {
                var n = pics[j];
                // Skip icons/badges: they live in the title block and are tiny.
                var badge = null;
                try {
                    badge = n.closest && n.closest(
                        '.asFlagBtn,.lb,.mark_name,.newZy_TItle,.typeName,h1,h2,h3,svg,button');
                } catch (e1) { badge = null; }
                if (badge) continue;
                var r = n.getBoundingClientRect();
                if (r.width >= 60 && r.height >= 20) {
                    return 1;
                }
                // The page may not have laid the image out yet; an <img> with a real source counts.
                if (n.tagName === 'IMG' && (r.width === 0 || r.height === 0)) {
                    var src = n.getAttribute('src') || '';
                    if (src && src.indexOf('data:image') !== 0 && src.length > 24) {
                        return 1;
                    }
                }
            }
            return 0;
        } catch (e) {
            return 0;
        }
    }

    /** Page-coordinate box of a question container. */
    function boxOf(el) {
        try {
            var r = el.getBoundingClientRect();
            var top = r.top + (window.pageYOffset || document.documentElement.scrollTop || 0);
            var sc = scrollerOf(el);
            return {
                top: Math.round(top),
                h: Math.round(r.height),
                vh: window.innerHeight,
                dpr: window.devicePixelRatio || 1,
                y: Math.round(window.pageYOffset || 0),
                max: Math.max(0, (document.documentElement.scrollHeight || 0) - window.innerHeight),
                // Diagnostics for pages that scroll an inner container instead of the window.
                eh: Math.round(el.scrollHeight || 0),
                ch: Math.round(el.clientHeight || 0),
                sc: sc === (document.scrollingElement || document.documentElement) ? 'window'
                    : (sc.className ? String(sc.className).slice(0, 40) : sc.tagName),
                sh: Math.round(sc.scrollHeight || 0),
                chh: Math.round(sc.clientHeight || 0),
                sy: Math.round(sc.scrollTop || 0),
                sh_rect: Math.round(sc.getBoundingClientRect().height),
                sy_win: Math.round(window.pageYOffset || 0),
                diag: diagOf(el)
            };
        } catch (e) {
            return null;
        }
    }

    /** Compact description of the scroll situation, used while tuning the capture. */
    function diagOf(el) {
        try {
            var parts = [];
            parts.push('win=' + Math.round(window.innerHeight) + '/' + Math.round(window.pageYOffset));
            parts.push('body=' + Math.round(document.body.scrollHeight) + '/'
                + Math.round(document.body.clientHeight) + '/' + Math.round(document.body.scrollTop));
            parts.push('html=' + Math.round(document.documentElement.scrollHeight) + '/'
                + Math.round(document.documentElement.clientHeight));
            parts.push('iframes=' + document.querySelectorAll('iframe').length);
            var node = el;
            var depth = 0;
            while (node && depth < 8) {
                var cls = String(node.className || '').split(' ')[0].slice(0, 18);
                parts.push('<' + (node.tagName || '?').toLowerCase() + (cls ? '.' + cls : '') + ' '
                    + Math.round(node.scrollHeight) + '/' + Math.round(node.clientHeight) + '>');
                node = node.parentElement;
                depth++;
            }
            return parts.join(' ');
        } catch (e) {
            return '';
        }
    }

    /**
     * Nearest scrollable ancestor of an element.
     *
     * <p>Accepts {@code overflow:hidden} boxes as well: 学习通's exam page scrolls
     * {@code div.answerCon} from JavaScript, so its computed overflow is hidden even though it has a
     * real scroll offset and a taller scrollHeight.</p>
     */
    function scrollerOf(el) {
        try {
            var node = el;
            while (node && node !== document.body && node !== document.documentElement) {
                if (node.scrollHeight > node.clientHeight + 8 && node.clientHeight > 0) {
                    var oy = window.getComputedStyle(node).overflowY;
                    if (oy !== 'visible') {
                        return node;
                    }
                }
                node = node.parentElement;
            }
        } catch (e) { /* ignore */ }
        return document.scrollingElement || document.documentElement;
    }

    /** Element rect in top-document CSS pixels (accumulates iframe offsets). */
    function rectInTop(node) {
        var r = node.getBoundingClientRect();
        var out = {left: r.left, top: r.top, width: r.width, height: r.height};
        try {
            var w = node.ownerDocument.defaultView;
            var guard = 0;
            while (w && w !== w.parent && guard < 6) {
                var fe = w.frameElement;
                if (!fe) break;
                var fr = fe.getBoundingClientRect();
                out.left += fr.left;
                out.top += fr.top;
                w = w.parent;
                guard++;
            }
            var tw = w || window;
            out.top += tw.pageYOffset || 0;
            out.left += tw.pageXOffset || 0;
        } catch (e) { /* ignore */ }
        return out;
    }

    /** Diagnostic: which elements currently hold a scroll offset (used to find the real scroller). */
    L.scrollables = function () {
        try {
            var out = [];
            var nodes = document.querySelectorAll('*');
            for (var i = 0; i < nodes.length && out.length < 8; i++) {
                var n = nodes[i];
                if (n.scrollTop > 0 && n.scrollHeight > n.clientHeight + 8) {
                    out.push((n.tagName || '?') + '.' + String(n.className || '').split(' ')[0]
                        + '=' + Math.round(n.scrollTop) + '/' + Math.round(n.scrollHeight)
                        + '/' + Math.round(n.clientHeight));
                }
            }
            if (window.pageYOffset > 0) {
                out.push('window=' + Math.round(window.pageYOffset));
            }
            return out.join(' | ') || 'none';
        } catch (e) {
            return 'err ' + e;
        }
    };

    /** First ancestor that clips its content (学习通 uses overflow:hidden + JS scrolling). */
    function clipBoxOf(el) {
        try {
            var node = el.parentElement;
            while (node && node !== document.body && node !== document.documentElement) {
                var oy = window.getComputedStyle(node).overflowY;
                if (oy !== 'visible' && node.clientHeight > 0) {
                    return node;
                }
                node = node.parentElement;
            }
        } catch (e) { /* ignore */ }
        return null;
    }

    /** Real content height of a container (its own scrollHeight can lie when it is height:100%). */
    function contentHeightOf(el) {
        try {
            var r0 = el.getBoundingClientRect();
            var bottom = r0.top;
            var kids = el.querySelectorAll('*');
            for (var i = 0; i < kids.length; i++) {
                var r = kids[i].getBoundingClientRect();
                if (r.height > 0.5) {
                    bottom = Math.max(bottom, r.bottom);
                }
            }
            return Math.max(0, bottom - r0.top);
        } catch (e) {
            return 0;
        }
    }

    /**
     * Picks the scroll box that shows the question and reports it as the camera frame.
     *
     * <p>学习通's exam page scrolls {@code div.answerCon} with JavaScript and clips it with
     * {@code overflow:hidden}, so the box is found by looking for the element with the largest
     * hidden scroll range rather than by walking up from the question.</p>
     */
    L.shotBox = function () {
        try {
            var best = null;
            var bestDelta = 24;
            var nodes = document.querySelectorAll('div, section, main');
            for (var i = 0; i < nodes.length; i++) {
                var n = nodes[i];
                var delta = n.scrollHeight - n.clientHeight;
                if (delta > bestDelta && n.clientHeight >= 200
                        && n.getBoundingClientRect().width >= 200) {
                    best = n;
                    bestDelta = delta;
                }
            }
            if (best) {
                shotCtx = best;
                var r = rectInTop(best);
                return JSON.stringify({
                    mode: 'box',
                    x: Math.round(r.left),
                    y: Math.round(r.top),
                    w: Math.round(r.width),
                    h: Math.round(best.clientHeight),
                    max: Math.round(bestDelta),
                    scrollY: Math.round(best.scrollTop || 0),
                    dpr: window.devicePixelRatio || 1
                });
            }
            // Nothing scrolls: frame the question itself so page chrome stays out of the picture.
            var list = containers();
            if (list.length) {
                var qr = rectInTop(list[0].el);
                if (qr.width > 100 && qr.height > 100) {
                    shotCtx = null;
                    return JSON.stringify({
                        mode: 'question',
                        x: Math.round(qr.left),
                        y: Math.round(qr.top),
                        w: Math.round(qr.width),
                        h: Math.round(Math.min(qr.height, window.innerHeight - Math.max(0, qr.top))),
                        max: 0,
                        scrollY: 0,
                        dpr: window.devicePixelRatio || 1
                    });
                }
            }
            var de = document.documentElement;
            var vh = window.innerHeight;
            shotCtx = null;
            return JSON.stringify({
                mode: 'window',
                x: 0,
                y: 0,
                w: Math.round(de.clientWidth),
                h: Math.round(vh),
                max: Math.max(0, (de.scrollHeight || 0) - vh),
                scrollY: Math.round(window.pageYOffset || 0),
                dpr: window.devicePixelRatio || 1
            });
        } catch (e) {
            return '{}';
        }
    };

    /** Scrolls the camera frame chosen by {@link L.shotBox}. */
    L.shotScroll = function (y) {
        try {
            var target = Math.max(0, Math.round(y));
            if (shotCtx) {
                shotCtx.scrollTop = target;
                return String(Math.round(shotCtx.scrollTop || 0));
            }
            window.scrollTo(0, target);
            return String(Math.round(window.pageYOffset || 0));
        } catch (e) {
            return '-1';
        }
    };

    /** Where the question sits **inside its own scroller** (that scroll box is the camera frame). */
    L.frame = function (index) {
        try {
            var list = containers();
            var entry = list[index || 0];
            if (!entry) return '{}';
            var el = entry.el;
            var doc = el.ownerDocument || document;
            var win = doc.defaultView || window;
            var sc = scrollerOf(el);
            var isDoc = sc === (doc.scrollingElement || doc.documentElement);
            var scroll, vh, max, rect;
            if (isDoc) {
                scroll = win.pageYOffset || 0;
                vh = doc.documentElement.clientHeight;
                max = Math.max(0, (doc.documentElement.scrollHeight || 0) - vh);
                rect = rectInTop(doc.documentElement);
            } else {
                scroll = sc.scrollTop || 0;
                vh = sc.clientHeight;
                max = Math.max(0, sc.scrollHeight - vh);
                rect = rectInTop(sc);
            }
            var er = el.getBoundingClientRect();
            var sr = isDoc ? {top: 0} : sc.getBoundingClientRect();
            var topInScroll = isDoc ? (er.top + scroll) : (er.top - sr.top + scroll);
            shotCtx = {doc: isDoc, sc: sc, win: win};
            return JSON.stringify({
                qid: entry.qid,
                top: Math.round(topInScroll),
                h: Math.round(er.height),
                viewH: Math.round(vh),
                max: Math.round(max),
                scrollY: Math.round(scroll),
                dpr: win.devicePixelRatio || 1,
                x: Math.round(rect.left),
                y: Math.round(rect.top),
                w: Math.round(rect.width),
                hh: Math.round(rect.height),
                count: list.length
            });
        } catch (e) {
            return '{}';
        }
    };

    /** Scrolls the scroll box that holds the question (see L.frame). */
    L.scrollTo = function (y) {
        try {
            var target = Math.max(0, Math.round(y));
            var ctx = shotCtx;
            var sc = ctx && ctx.sc ? ctx.sc : null;
            if (sc && !ctx.doc) {
                sc.scrollTop = target;
                return String(Math.round(sc.scrollTop || 0));
            }
            var win = ctx && ctx.win ? ctx.win : window;
            win.scrollTo(0, target);
            var doc = win.document;
            return String(Math.round(win.pageYOffset
                || (doc && doc.documentElement && doc.documentElement.scrollTop) || 0));
        } catch (e) {
            return '-1';
        }
    };

    L.scan = function () {        try {
            var list = containers();
            var items = [];
            list.forEach(function (entry) {
                var el = entry.el;
                var qid = entry.qid;
                var type = typeOf(el, qid);
                var opts = optionsOf(el, qid);
                var blanks = blanksOf(el, qid);
                var stem = stemOf(el);
                if (!stem && opts.length === 0 && blanks === 0) return;
                if (type < 0) {
                    if (opts.length === 2 && /^(对|错|正确|错误|是|否|true|false)$/i.test(opts[0].t) ) {
                        type = 3;
                    } else if (opts.length >= 2) {
                        type = 0;
                    } else if (blanks > 0) {
                        type = 2;
                    }
                }
                items.push({
                    qid: qid,
                    type: type,
                    stem: stem,
                    options: opts,
                    blanks: blanks,
                    img: hasPicture(el, opts),
                    box: boxOf(el)
                });
            });
            return JSON.stringify({
                ok: 1,
                url: String(location.href).slice(0, 300),
                items: items.slice(0, 60)
            });
        } catch (e) {
            return JSON.stringify({ok: 0, err: String(e && e.message || e)});
        }
    };

    function fire(el, type) {
        try {
            var ev = new Event(type, {bubbles: true, cancelable: true});
            el.dispatchEvent(ev);
        } catch (e) {
            try {
                var legacy = document.createEvent('HTMLEvents');
                legacy.initEvent(type, true, true);
                el.dispatchEvent(legacy);
            } catch (e2) { /* ignore */ }
        }
    }

    function mouse(el) {
        if (!el) return false;
        // Clicking the real form control fires the page's own handlers exactly once; dispatching a
        // synthetic sequence on top of that would toggle check boxes twice.
        var control = null;
        try {
            control = el.querySelector && el.querySelector('input[type="radio"],input[type="checkbox"]');
        } catch (e) {
            control = null;
        }
        var target = control || el;
        try {
            if (typeof target.click === 'function') {
                target.click();
                return true;
            }
        } catch (e2) { /* fall through to the synthetic path */ }
        var done = false;
        ['mousedown', 'mouseup', 'click'].forEach(function (name) {
            try {
                var ev = new MouseEvent(name, {bubbles: true, cancelable: true, view: window});
                el.dispatchEvent(ev);
                done = true;
            } catch (e) {
                try {
                    var legacy = document.createEvent('MouseEvents');
                    legacy.initEvent(name, true, true);
                    el.dispatchEvent(legacy);
                    done = true;
                } catch (e2) { /* ignore */ }
            }
        });
        return done;
    }

    /** Scrolls an element into view when the engine supports it (jsdom does not). */
    function reveal(el) {
        try {
            if (el && typeof el.scrollIntoView === 'function') {
                el.scrollIntoView({block: 'center', inline: 'center'});
            }
        } catch (e) { /* ignore */ }
    }

    /** Centre point of an element; falls back to 0,0 when there is no layout. */
    function centerOf(el) {
        try {
            var b = el.getBoundingClientRect();
            if (b && (b.width || b.height)) {
                return {x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2)};
            }
        } catch (e) { /* ignore */ }
        return {x: 0, y: 0};
    }

    function pointerLike(el, type, x, y, touch) {
        try {
            var init = {
                bubbles: true, cancelable: true, composed: true, view: window,
                clientX: x, clientY: y, screenX: x, screenY: y, button: 0,
                buttons: type === 'pointerdown' || type === 'mousedown' ? 1 : 0
            };
            var ev;
            if (type.indexOf('pointer') === 0 && typeof PointerEvent === 'function') {
                init.pointerId = 1;
                init.pointerType = touch ? 'touch' : 'mouse';
                init.isPrimary = true;
                init.width = 1;
                init.height = 1;
                ev = new PointerEvent(type, init);
            } else {
                ev = new MouseEvent(type, init);
            }
            el.dispatchEvent(ev);
        } catch (e) { /* ignore */ }
    }

    function touchLike(el, type, x, y) {
        try {
            if (typeof Touch !== 'function' || typeof TouchEvent !== 'function') return false;
            var t = new Touch({
                identifier: (Date.now() % 100000) + 1,
                target: el, clientX: x, clientY: y, screenX: x, screenY: y,
                pageX: x + (window.pageXOffset || 0), pageY: y + (window.pageYOffset || 0)
            });
            var active = type === 'touchend' || type === 'touchcancel' ? [] : [t];
            el.dispatchEvent(new TouchEvent(type, {
                bubbles: true, cancelable: true, composed: true,
                touches: active, targetTouches: active, changedTouches: [t]
            }));
            return true;
        } catch (e) {
            return false;
        }
    }

    /**
     * Simulates one finger tap on an element: pointer/touch/mouse down+up followed by a click.
     *
     * <p>Answers are no longer written into the page state directly.  Options are chosen and
     * editors are focused through the same event sequence a real tap produces, so the page's own
     * handlers run exactly as they do for a user.  {@code touch} swaps the movement events to
     * touch events; it is used as a retry for pages that only listen to touchstart/touchend.</p>
     */
    function tap(el, touch) {
        if (!el) return false;
        reveal(el);
        var c = centerOf(el);
        pointerLike(el, 'pointerover', c.x, c.y, touch);
        pointerLike(el, 'pointerenter', c.x, c.y, touch);
        if (touch) {
            touch = touchLike(el, 'touchstart', c.x, c.y);
        }
        pointerLike(el, 'pointerdown', c.x, c.y, touch);
        pointerLike(el, 'mousedown', c.x, c.y, touch);
        if (touch) {
            touchLike(el, 'touchend', c.x, c.y);
        }
        pointerLike(el, 'pointerup', c.x, c.y, touch);
        pointerLike(el, 'mouseup', c.x, c.y, touch);
        try {
            if (typeof el.click === 'function') {
                el.click();
                return true;
            }
        } catch (e1) { /* fall through to the synthetic click */ }
        try {
            el.dispatchEvent(new MouseEvent('click', {
                bubbles: true, cancelable: true, composed: true, view: window,
                clientX: c.x, clientY: c.y, button: 0
            }));
            return true;
        } catch (e2) {
            return false;
        }
    }

    /** Dispatches an InputEvent (an edit notification) into the right document realm. */
    function fireInput(doc, el, text) {
        try {
            var view = (doc && doc.defaultView) || window;
            var Ctor = view.InputEvent || window.InputEvent;
            if (typeof Ctor === 'function') {
                el.dispatchEvent(new Ctor('input', {
                    bubbles: true, cancelable: false, composed: true,
                    inputType: 'insertText', data: text
                }));
                return;
            }
        } catch (e) { /* ignore */ }
        fire(el, 'input');
    }

    /** Types into a plain input/textarea the way a keyboard edit does: focus, select, input. */
    function typeIntoField(field, value) {
        var text = String(value === undefined || value === null ? '' : value);
        tap(field, false);
        try { if (typeof field.focus === 'function') field.focus(); } catch (e) { /* ignore */ }
        try { if (typeof field.select === 'function') field.select(); } catch (e1) { /* ignore */ }
        // A real editing command updates the value and fires the page's own input listeners.
        try {
            if (field.ownerDocument && typeof field.ownerDocument.execCommand === 'function') {
                field.ownerDocument.execCommand('insertText', false, text);
            }
        } catch (e2) { /* ignore */ }
        if (String(field.value || '') !== text) {
            // Fallback when execCommand is unavailable (older engines / jsdom): native value setter
            // plus an InputEvent, which is what a typed edit looks like to page listeners.
            try {
                var proto = field.tagName === 'TEXTAREA'
                    ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
                var desc = Object.getOwnPropertyDescriptor(proto, 'value');
                if (desc && desc.set) {
                    desc.set.call(field, text);
                } else {
                    field.value = text;
                }
            } catch (e3) {
                try { field.value = text; } catch (e4) { return false; }
            }
            fireInput(field.ownerDocument, field, text);
        }
        try { fire(field, 'change'); } catch (e5) { /* ignore */ }
        return String(field.value || '') === text;
    }

    function optionByKey(el, key) {
        var want = String(key).toUpperCase();
        var found = null;
        var list = nodes(el, OPT_SEL);
        list.forEach(function (n) {
            if (found) return;
            var k = keyOf(n);
            if (k && k.toUpperCase() === want) found = n;
        });
        if (found) return found;
        // Native controls: the input value / holder text decides the letter (no class names).
        var inputs = [];
        try {
            inputs = Array.prototype.slice.call(
                el.querySelectorAll('input[type="radio"],input[type="checkbox"]'));
        } catch (e) { inputs = []; }
        for (var i = 0; i < inputs.length; i++) {
            if (keyForInput(inputs[i]) === want) {
                return closestOptionHolder(inputs[i]);
            }
        }
        // Letter-prefixed sibling items (no class names involved).
        var items = letterItems(el);
        for (var li = 0; li < items.length; li++) {
            if (items[li].key === want) return items[li].el;
        }
        // ARIA radio / checkbox / option roles.
        var aria = nodes(el, '[role="radio"],[role="checkbox"],[role="option"]');
        for (var ai = 0; ai < aria.length; ai++) {
            var ak = keyOf(aria[ai]) || indexKeyOf(aria[ai]);
            if (ak && ak.toUpperCase() === want) return aria[ai];
        }
        // Judgment pages that use true/false instead of letters.
        var truthy = want === 'A' || want === 'T' || want === 'Y';
        var names = truthy ? ['true', '1', 'yes', '对', '正确']
            : ['false', '0', 'no', '错', '错误'];
        list.forEach(function (n) {
            if (found) return;
            var k = (attr(n, 'name') || attr(n, 'choice_name') || attr(n, 'orichoice') || '').toLowerCase();
            if (names.indexOf(k) >= 0) found = n;
        });
        if (found) return found;
        // Last resort: index based (A -> first option).
        if (/^[A-H]$/.test(want)) {
            var idx = want.charCodeAt(0) - 65;
            if (list[idx]) return list[idx];
        }
        return null;
    }

    /** The hidden answer field of a question: some pages give it an id, others only a name. */
    function answerField(qid) {
        // Only a real answer slot: never a radio/checkbox (phone exam pages name their option
        // radios answer<qid>, which used to make this return the first option's input).
        function usable(el) {
            return !!el && el.tagName === 'INPUT' && el.type !== 'radio' && el.type !== 'checkbox';
        }
        var byId = document.getElementById('answers' + qid) || document.getElementById('answer' + qid);
        if (usable(byId)) return byId;
        var hidden = document.querySelector('input[type="hidden"][name="answer' + qid
            + '"],input[type="hidden"][name="answers' + qid + '"]');
        return usable(hidden) ? hidden : null;
    }

    /** Option key of a node, looking at the option container it belongs to. */
    function keyFromNode(n) {
        if (!n) return '';
        var box = null;
        try {
            box = (n.matches && OPT_SEL && n.matches(OPT_SEL)) ? n : (n.closest ? n.closest(OPT_SEL) : null);
        } catch (e) { /* ignore */ }
        if (box) {
            var k = keyOf(box);
            if (k && /^[A-H]$/i.test(k)) return k.toUpperCase();
        }
        if (n.tagName === 'INPUT') {
            var ik = keyForInput(n);
            if (ik) return ik;
        }
        var holder = null;
        try {
            holder = n.closest
                ? n.closest('label,li,[role="radio"],[role="checkbox"],[role="option"],.Answer') : null;
        } catch (e1) { holder = null; }
        if (holder && holder !== n) {
            var hk = keyOf(holder);
            if (hk && /^[A-H]$/i.test(hk)) return hk.toUpperCase();
            var ht = txt(holder);
            var m = ht.match(/^\s*([A-H])\s*[\.、．:：\)）]/);
            if (m) return m[1];
            var inp = holder.querySelector && holder.querySelector('input[type="radio"],input[type="checkbox"]');
            if (inp) return keyForInput(inp);
        }
        var own = keyOf(n);
        if (own && /^[A-H]$/i.test(own)) return own.toUpperCase();
        // Unknown structure: fall back to the position of this item among its siblings.
        var idx = indexKeyOf(n);
        return idx ? idx.toUpperCase() : '';
    }

    /** Only what the page shows as selected: classes, ARIA states and checked inputs. */
    function readVisibleChoice(el) {
        var picked = {};
        var checked = nodes(el, SEL_SEL);
        for (var i = 0; i < checked.length; i++) {
            var n = checked[i];
            var k = '';
            if (n.tagName === 'INPUT') {
                k = keyForInput(n);
            } else {
                k = keyFromNode(n);
                if (!k) {
                    var input = n.querySelector && n.querySelector('input');
                    if (input) k = keyForInput(input);
                }
            }
            if (k && /^[A-Z]$/.test(k)) picked[k] = 1;
        }
        return Object.keys(picked).sort().join('');
    }

    /** Class / aria marks only (no native input:checked) — what the page *paints* as selected. */
    function readVisualMarks(el) {
        var picked = {};
        var checked = nodes(el, SEL_SEL);
        for (var i = 0; i < checked.length; i++) {
            var n = checked[i];
            if (n.tagName === 'INPUT') continue;
            var k = keyFromNode(n);
            if (!k && n.querySelector) {
                var input = n.querySelector('input');
                if (input) k = keyForInput(input);
            }
            if (k && /^[A-Z]$/.test(k)) picked[k] = 1;
        }
        return Object.keys(picked).sort().join('');
    }

    /** True when the option for key is a native radio (re-tapping it can never unselect it). */
    function isRadioOption(el, key) {
        try {
            var ins = el.querySelectorAll('input[type="radio"],input[type="checkbox"]');
            for (var i = 0; i < ins.length; i++) {
                if (keyForInput(ins[i]) === String(key).toUpperCase()) {
                    return ins[i].type === 'radio';
                }
            }
        } catch (e) { /* ignore */ }
        return false;
    }

    function readChoiceState(el, qid) {
        var picked = readVisibleChoice(el);
        if (picked) return picked;
        var hidden = answerField(qid);
        if (hidden && hidden.value) {
            var raw = String(hidden.value).trim();
            // True/false pages store the option value, not the letter.
            if (/^true$/i.test(raw)) return 'A';
            if (/^false$/i.test(raw)) return 'B';
            return raw;
        }
        return '';
    }

    /** Upper-case, de-duplicated and sorted answer letters ({@code "ba"} -> {@code "AB"}). */
    function normalizeLetters(raw) {
        var s = String(raw === undefined || raw === null ? '' : raw).toUpperCase().replace(/[^A-Z]/g, '');
        var seen = {};
        for (var i = 0; i < s.length; i++) {
            seen[s.charAt(i)] = 1;
        }
        return Object.keys(seen).sort().join('');
    }

    /** Nearest ancestor that looks interactive for an unknown structure. */
    function interactiveAncestor(node, stopAt) {
        var el = node;
        for (var d = 0; el && el.nodeType === 1 && d < 5 && el !== stopAt; d++, el = el.parentElement) {
            var tag = el.tagName;
            if (tag === 'LABEL' || tag === 'BUTTON' || tag === 'LI' || tag === 'A') return el;
            var role = attr(el, 'role');
            if (role === 'radio' || role === 'checkbox' || role === 'button' || role === 'option') return el;
            try {
                if (el.hasAttribute && (el.hasAttribute('onclick') || el.hasAttribute('tabindex'))) return el;
            } catch (e) { /* ignore */ }
            try {
                var cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
                if (cs && cs.cursor === 'pointer') return el;
            } catch (e1) { /* ignore */ }
        }
        return null;
    }

    /** Elements a real finger might land on for one option, most likely first. */
    function clickTargetsFor(node) {
        var out = [];
        function add(el) {
            if (el && out.indexOf(el) < 0) out.push(el);
        }
        try {
            if (node.closest) add(node.closest('.Answer'));
        } catch (e) { /* ignore */ }
        add(node);
        try {
            if (node.closest) add(node.closest('label,li'));
        } catch (e1) { /* ignore */ }
        // Custom-styled checkboxes (prettyCheckboxes & co): the visible control is the <label>;
        // its click handler adds the selected class and the label activates the hidden input.
        try {
            var inp = node.tagName === 'INPUT' ? node : (node.querySelector && node.querySelector(
                'input[type="radio"],input[type="checkbox"]'));
            if (inp) {
                try { add(labelFor(inp)); } catch (e4) { /* ignore */ }
                try { if (inp.closest) add(inp.closest('label')); } catch (e5) { /* ignore */ }
            }
        } catch (e0) { /* ignore */ }
        try {
            add(node.tagName === 'INPUT' ? node : (node.querySelector && node.querySelector(
                'input[type="radio"],input[type="checkbox"]')));
        } catch (e2) { /* ignore */ }
        try {
            add(interactiveAncestor(node, null));
        } catch (e3) { /* ignore */ }
        return out;
    }

    /** Snapshot of class names inside el; used to learn what a tap changes on an option. */
    function snapshotTree(el) {
        var list = [];
        try { list = Array.prototype.slice.call(el.querySelectorAll('*')); } catch (e) { list = []; }
        var snap = [];
        for (var i = 0; i < list.length && i < 400; i++) {
            snap.push([list[i], String(list[i].className || '')]);
        }
        return snap;
    }

    /**
     * Unknown selection style: after a tap, registers the classes that appeared uniquely inside
     * the block as selection signals, so readVisibleChoice() sees them from now on.
     */
    function learnSelection(el, snap) {
        var learned = 0;
        for (var i = 0; i < snap.length; i++) {
            var node = snap[i][0];
            var before = snap[i][1];
            var after = String(node.className || '');
            if (after === before) continue;
            var was = before.split(/\s+/);
            var now = after.split(/\s+/);
            for (var j = 0; j < now.length; j++) {
                var cls = now[j];
                if (!cls || was.indexOf(cls) >= 0) continue;
                if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(cls)) continue;
                if (LEARNED_SELECTED.indexOf(cls) >= 0) continue;
                var count = 0;
                try { count = el.querySelectorAll('.' + cls).length; } catch (e) { count = 99; }
                if (count < 1 || count > 2) continue;
                LEARNED_SELECTED.push(cls);
                learned++;
            }
        }
        if (learned > 0) rebuildSelectors();
        return learned;
    }

    /**
     * Taps one option until the page reports the wanted selection state.
     *
     * Targets are tried in order (see clickTargetsFor); a second pass sends touch events for
     * pages whose handlers only listen to touchstart/touchend.  When the page shows selection with
     * a class name we have not seen before, that class is learnt from the DOM change the tap
     * caused (learnSelection) — no hard-coded list of "selected" classes can cover a redesign.
     */
    function clickOption(el, key, wantSelected) {
        var node = optionByKey(el, key);
        if (!node) return false;
        var upper = String(key).toUpperCase();
        var targets = clickTargetsFor(node);
        var snap = snapshotTree(el);
        var was = readVisibleChoice(el).indexOf(upper) >= 0;
        // A tap counts as success when the state matches and, for selecting, the page also shows
        // it (class mark) or at least the tap itself changed the state.  With a stale checked
        // input and no visual mark, the loop keeps trying the remaining targets — the label.
        var okNow = function () {
            var cur = readVisibleChoice(el).indexOf(upper) >= 0;
            if (cur !== wantSelected) return false;
            if (!wantSelected) return true;
            if (readVisualMarks(el).indexOf(upper) >= 0) return true;
            return !was;
        };
        for (var pass = 0; pass < 2; pass++) {
            var touch = pass === 1;
            for (var i = 0; i < targets.length; i++) {
                tap(targets[i], touch);
                if (okNow()) return true;
                if (!touch && learnSelection(el, snap) > 0) {
                    snap = snapshotTree(el);
                    if (okNow()) return true;
                }
            }
        }
        return false;
    }

    /**
     * Selects an answer purely by simulated taps on the option elements.
     *
     * <p>Nothing is written into hidden fields or CSS classes from here: the page's own click
     * handlers update its state, exactly as they do for a user.  Already selected options are not
     * tapped again (that would toggle a checkbox off); leftovers from an earlier answer are
     * tapped off first.</p>
     */
    function applyChoice(el, qid, answer) {
        var letters = normalizeLetters(answer);
        if (!letters) return false;
        var current = normalizeLetters(readVisibleChoice(el));
        for (var i = 0; i < current.length; i++) {
            var extra = current.charAt(i);
            if (letters.indexOf(extra) < 0) {
                // A radio cannot be unselected by tapping it: choosing another option is what
                // moves the group.  Tapping it anyway only fires a burst of dead touch events.
                if (isRadioOption(el, extra)) continue;
                clickOption(el, extra, false);
            }
        }
        for (var j = 0; j < letters.length; j++) {
            var want = letters.charAt(j);
            if (normalizeLetters(readVisibleChoice(el)).indexOf(want) >= 0) {
                // A hidden native radio can be checked while the page's own visual control was never
                // told (prettyCheckboxes marks the label, not the input).  For a radio a retap is
                // free — sync the painted state instead of trusting input:checked alone.
                if (normalizeLetters(readVisualMarks(el)).indexOf(want) >= 0) continue;
                if (!isRadioOption(el, want)) continue;
            }
            clickOption(el, want, true);
        }
        return normalizeLetters(readVisibleChoice(el)) === letters;
    }

    /**
     * Types an answer into a text surface with simulated focus/click and editing commands.
     *
     * <p>简答/计算题 in 学习通 are rendered with UEditor-style iframes: the editable body lives in
     * {@code iframe#ueditor_N}.  The answer is entered the way a user would — tap into the editor,
     * select what is there and insert text — so the editor's own listeners update its internal
     * value.  No {@code setContent}/{@code sync} API calls and no direct hidden-field writes.</p>
     */
    function applyBlanks(el, qid, answer, essay) {
        var text = String(answer === undefined || answer === null ? '' : answer);
        if (!text) return false;
        var parts = essay ? [text] : text.split('|');
        var areas = essay
            ? nodes(el, '.editorItem,[data-itemid],iframe[id^="ueditor_"],div[contenteditable="true"],textarea')
            : blankHosts(el, qid);
        var okCount = 0;
        for (var i = 0; i < parts.length && i < areas.length; i++) {
            if (writeIntoEditor(areas[i], parts[i])) {
                okCount++;
            }
        }
        // The page re-renders the placeholder after our write, so sweep now and again a few times.
        nukePlaceholder(el);
        killPlaceholderPseudo();
        [250, 700, 1400].forEach(function (delay) {
            setTimeout(function () {
                try {
                    nukePlaceholder(el);
                } catch (e11) { /* ignore */ }
            }, delay);
        });
        return okCount > 0;
    }

    /**
     * Hides the placeholder text wherever it lives.
     *
     * <p>学习通 paints 「请输入答案」 behind the editable area; because the answer is drawn on top and
     * starts at the same x, only the placeholder's tail stays visible ("传染源" + "答案"). Removing
     * every leaf whose text is exactly the placeholder covers all the shapes seen so far.</p>
     */
    /** Drops ::before/::after placeholder content that a DOM sweep cannot reach. */
    function killPlaceholderPseudo() {
        try {
            if (document.getElementById('lumen-ph-style')) {
                return;
            }
            var st = document.createElement('style');
            st.id = 'lumen-ph-style';
            // 学习通 paints 「请输入答案」 with a ::before on the editor wrapper, so the text is not in
            // the DOM at all and every node-based sweep missed it.
            st.textContent = '.ans-editor-body::before,.ans-editor-body::after,'
                + '[class*="ans-editor"]::before,[class*="ans-editor"]::after,'
                + '.editorItem::before,.editorItem::after,'
                + '[class*="placeholder"]::before,[class*="placeholder"]::after,'
                + '[class*="Placeholder"]::before,[class*="Placeholder"]::after{content:none!important}';
            (document.head || document.documentElement).appendChild(st);
        } catch (e) { /* ignore */ }
    }

    /** The editor iframe paints 「请输入答案」 with body::before; a stylesheet there removes it. */
    function killIframePseudo(idoc) {
        try {
            if (!idoc || !idoc.head) {
                return;
            }
            if (idoc.getElementById('lumen-ph-style')) {
                return;
            }
            var st = idoc.createElement('style');
            st.id = 'lumen-ph-style';
            st.textContent = 'body::before,body::after,html::before,html::after{content:none!important;'
                + 'display:none!important}';
            idoc.head.appendChild(st);
        } catch (e) { /* ignore */ }
        try {
            if (idoc && idoc.body) {
                var cls = String(idoc.body.className || '');
                if (/empty|placeholder|blank|show/i.test(cls)) {
                    var keep = cls.split(/\s+/).filter(function (c) {
                        return c && !/empty|placeholder|blank|show/i.test(c);
                    });
                    idoc.body.className = keep.join(' ');
                }
            }
        } catch (e2) { /* ignore */ }
    }

    function nukePlaceholder(host) {
        var marks = ['\u8bf7\u8f93\u5165\u7b54\u6848'];
        function sweep(root) {
            if (!root || !root.querySelectorAll) {
                return;
            }
            var all = root.querySelectorAll('*');
            for (var i = 0; i < all.length; i++) {
                var el = all[i];
                if (el.children && el.children.length > 0) {
                    continue;
                }
                var tx = String(el.textContent || '').replace(/\s+/g, '');
                if (marks.indexOf(tx) >= 0) {
                    try {
                        el.style.display = 'none';
                        el.style.visibility = 'hidden';
                    } catch (e1) { /* ignore */ }
                }
            }
        }
        try {
            sweep(host);
            // Every iframe, not just the first: the placeholder can live in a second, hidden editor.
            var frames = host.querySelectorAll ? host.querySelectorAll('iframe') : [];
            for (var f = 0; f < frames.length; f++) {
                var doc = null;
                try {
                    doc = frames[f].contentDocument;
                } catch (e2) {
                    doc = null;
                }
                if (doc) {
                    sweep(doc.documentElement);
                }
            }
        } catch (e3) { /* ignore */ }
    }

    /** Hides UEditor's own placeholder layer, which otherwise floats above the written text. */
    function scrubPlaceholder(host) {
        try {
            var nodes = host.querySelectorAll('.edui-placeholder,.edui-editor-placeholder,'
                + '[class*="placeholder"]');
            for (var i = 0; i < nodes.length; i++) {
                if (nodes[i].className && /place/i.test(String(nodes[i].className))) {
                    nodes[i].style.display = 'none';
                }
            }
        } catch (e) { /* ignore */ }
    }

    /**
     * Replaces the content of a rich-text editable the way typing would.
     *
     * <p>First choice is the document's own editing command ({@code insertText}) after focusing and
     * selecting the existing content: that is what a user typing produces, and it fires a native
     * input event the editor listens to.  When the engine has no editing command (older WebView,
     * jsdom), the content is replaced and announced with an InputEvent carrying
     * {@code inputType=insertText}, which is the closest equivalent a script can produce.</p>
     */
    function typeIntoEditable(doc, editable, value) {
        var text = String(value === undefined || value === null ? '' : value);
        if (!editable) return false;
        doc = doc || editable.ownerDocument || document;
        try { if (typeof editable.focus === 'function') editable.focus(); } catch (e0) { /* ignore */ }
        var edited = false;
        try {
            if (typeof doc.execCommand === 'function') {
                var sel = doc.getSelection ? doc.getSelection() : null;
                if (sel && doc.createRange) {
                    var range = doc.createRange();
                    range.selectNodeContents(editable);
                    sel.removeAllRanges();
                    sel.addRange(range);
                }
                doc.execCommand('insertText', false, text);
                var got = String(editable.textContent || '').replace(/\s+/g, '');
                edited = got.indexOf(text.replace(/\s+/g, '')) >= 0;
            }
        } catch (e1) {
            edited = false;
        }
        if (!edited) {
            try {
                editable.innerHTML = toHtml(text);
            } catch (e2) {
                try {
                    editable.textContent = text;
                } catch (e3) {
                    return false;
                }
            }
            fireInput(doc, editable, text);
        }
        return true;
    }

    /**
     * Enters one answer part into a text surface: editor iframe, contenteditable, textarea/input.
     *
     * <p>All three paths start with a tap/focus on the surface and then simulate typing.  Hidden
     * mirrors and the page's answer fields are left to the page's own input handlers.</p>
     */
    function writeIntoEditor(host, value) {
        var text = String(value === undefined || value === null ? '' : value);
        if (!text) return false;
        try {
            // 1) Editor iframe (UEditor & friends): tap into the body, then insert text.
            var ifr = host.tagName === 'IFRAME' ? host : (host.querySelector && host.querySelector('iframe'));
            if (ifr) {
                var idoc = null;
                try { idoc = ifr.contentDocument; } catch (e2) { idoc = null; }
                if (idoc && idoc.body) {
                    tap(ifr, false);
                    try { if (typeof ifr.focus === 'function') ifr.focus(); } catch (e7) { /* ignore */ }
                    try { if (typeof idoc.body.focus === 'function') idoc.body.focus(); } catch (e8) { /* ignore */ }
                    tap(idoc.body, false);
                    killIframePseudo(idoc);
                    var typed = typeIntoEditable(idoc, idoc.body, text);
                    scrubPlaceholder(host);
                    nukePlaceholder(host);
                    return typed;
                }
            }
            // 2) Inline contenteditable (.ans-editor-body, UEditor's editable div, …).
            var editable = null;
            try {
                if (host.matches && host.matches('[contenteditable="true"]')) {
                    editable = host;
                }
            } catch (e9) { editable = null; }
            if (!editable && host.querySelector) {
                editable = host.querySelector('[contenteditable="true"],.edui-body,.edui-body-container,.ans-editor-body');
            }
            if (editable) {
                tap(editable, false);
                var ok = typeIntoEditable(host.ownerDocument || document, editable, text);
                killPlaceholderPseudo();
                nukePlaceholder(host);
                scrubPlaceholder(host);
                return ok;
            }
            // 3) Plain textarea / input.
            if (host.tagName === 'TEXTAREA' || host.tagName === 'INPUT') {
                return typeIntoField(host, text);
            }
            return false;
        } catch (e) {
            return false;
        }
    }

    /**
     * Finds the UEditor instance that owns {@code host}.
     *
     * <p>学习通 uses two registries: {@code window.$EDITORUI} on the self-test pages and the stock
     * {@code UE.instants} (keyed by the {@code edui<N>} container id) on exam papers.</p>
     */
    function ueditorOf(host) {
        var stock = window.UE && window.UE.instants;
        if (stock) {
            for (var id in stock) {
                if (!Object.prototype.hasOwnProperty.call(stock, id)) continue;
                var inst = stock[id];
                if (!inst) continue;
                try {
                    if (inst.container && (host === inst.container || host.contains(inst.container))) {
                        return inst;
                    }
                } catch (e1) { /* ignore */ }
                try {
                    if (inst.iframe && host.contains(inst.iframe)) {
                        return inst;
                    }
                } catch (e2) { /* ignore */ }
            }
        }
        try {
            var map = window.$EDITORUI;
            if (!map) return null;
            for (var k in map) {
                if (!Object.prototype.hasOwnProperty.call(map, k)) continue;
                var ed = map[k];
                if (!ed) continue;
                try {
                    if (ed.container && host.contains(ed.container)) return ed;
                } catch (e1) { /* ignore */ }
                try {
                    if (ed.iframe && host.contains(ed.iframe)) return ed;
                } catch (e2) { /* ignore */ }
            }
        } catch (e) { /* ignore */ }
        return null;
    }

    function toHtml(value) {
        var s = String(value);
        var out = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        var lines = out.split(/\n+/);
        var html = '';
        for (var i = 0; i < lines.length; i++) {
            if (lines[i].trim() === '') continue;
            html += '<p>' + lines[i] + '</p>';
        }
        return html || '<p></p>';
    }

    /** Text currently inside the essay editor (used by verify). */
    function readEditorText(el) {
        try {
            // The editor container differs per page (.editorItem on self-tests, a bare UEditor on
            // homework papers), so look for any editable surface inside the question.
            var host = el.querySelector && el.querySelector('.editorItem')
                || el.querySelector && el.querySelector('.edui-editor, iframe[id^="ueditor_"],'
                    + '[contenteditable="true"], textarea, .edui-body');
            if (!host) return '';
            var ed = ueditorOf(host);
            if (!ed) {
                ed = ueditorOf(el);
            }
            if (ed && typeof ed.getContent === 'function') {
                return String(ed.getContent() || '').replace(/<[^>]+>/g, '').trim();
            }
            var ifr = host.tagName === 'IFRAME' ? host : (host.querySelector && host.querySelector('iframe'));
            if (ifr) {
                var doc = null;
                try { doc = ifr.contentDocument; } catch (e) { doc = null; }
                if (doc && doc.body) return String(doc.body.textContent || '').trim();
            }
            var ta = host.tagName === 'TEXTAREA' ? host : (host.querySelector && host.querySelector('textarea'));
            if (ta) return String(ta.value || '').trim();
            return String(host.textContent || '').trim();
        } catch (e) {
            return '';
        }
    }

    /** True when the block renders no usable choice controls and only text surfaces. */
    function looksLikeTextQuestion(el) {
        try {
            var choices = el.querySelectorAll(
                'input[type="radio"],input[type="checkbox"],[role="radio"],[role="checkbox"]').length;
            if (choices >= 2) return false;
            return el.querySelectorAll('textarea,[contenteditable="true"],iframe').length > 0;
        } catch (e) {
            return false;
        }
    }

    /** True when the block holds a rich-text editor (essay answer) rather than plain blanks. */
    function looksLikeEssay(el) {
        try {
            return !!el.querySelector(
                'iframe[id^="ueditor_"],[contenteditable="true"],.edui-editor,.editorItem');
        } catch (e) {
            return false;
        }
    }

    /** Native option inputs of the whole page (single-question fallback for unknown layouts). */
    function blindOptions() {
        var inputs = [];
        try {
            inputs = Array.prototype.slice.call(
                document.querySelectorAll('input[type="radio"],input[type="checkbox"]'));
        } catch (e) { inputs = []; }
        var out = [];
        for (var i = 0; i < inputs.length; i++) {
            var key = keyForInput(inputs[i]) || String.fromCharCode(65 + i);
            out.push({key: key.toUpperCase(), input: inputs[i]});
        }
        return out;
    }

    /** Common ancestor of the blind option inputs: the block blindFill reads state from. */
    function blindRoot(options) {
        if (!options || !options.length) return document.body;
        var block = options[0].input;
        for (var i = 1; i < options.length; i++) {
            block = lca(block, options[i].input);
            if (!block) return document.body;
        }
        return block;
    }

    /**
     * Structure report used by the failure dump and by double-press on the volume key.
     *
     * Reuses the exact same recognition code as scan()/fill() (containers, options, type,
     * selected marks) so the report always says why a page failed — the old Java-side DUMP
     * snippet kept its own copy of the selectors and went stale.
     */
    L.diag = function () {
        try {
            var list = containers();
            var out = {
                url: String(location.href).slice(0, 200),
                rules: {
                    roots: RULES.roots.length,
                    options: RULES.options.length,
                    selected: RULES.selected.length,
                    learned: LEARNED_SELECTED.slice(0, 12)
                },
                containers: list.length,
                items: []
            };
            for (var i = 0; i < list.length && i < 6; i++) {
                var e = list[i];
                var opts = optionsOf(e.el, e.qid);
                var keys = [];
                for (var k = 0; k < opts.length; k++) keys.push(opts[k].k);
                out.items.push({
                    qid: e.qid,
                    cls: String(e.el.className || '').slice(0, 60),
                    type: typeOf(e.el, e.qid),
                    stem: String(stemOf(e.el) || '').slice(0, 60),
                    opts: keys.join(''),
                    sel: readVisibleChoice(e.el),
                    marks: readVisualMarks(e.el),
                    html: String(e.el.innerHTML || '').replace(/\s+/g, ' ').slice(0, 320)
                });
            }
            if (list.length === 0) {
                var ins = [];
                try {
                    var fields = document.querySelectorAll('input,textarea,[contenteditable="true"]');
                    for (var f = 0; f < fields.length && f < 16; f++) {
                        var n = fields[f];
                        ins.push((n.tagName || '?').toLowerCase() + ':' + (n.type || '')
                            + ':' + (n.name || n.id || ''));
                    }
                } catch (e2) { /* ignore */ }
                out.inputs = ins.join(' | ');
                var body = document.body ? String(document.body.innerHTML || '') : '';
                out.html = body.replace(/\s+/g, ' ').slice(0, 500);
            }
            return JSON.stringify(out);
        } catch (e) {
            return JSON.stringify({err: String(e && e.message || e)});
        }
    };

    /**
     * Describes what a page with an unknown structure exposes: one choice group or a text
     * surface.  The native side uses this for the screenshot-vision fallback.
     */
    L.blind = function () {
        try {
            // Only pages that read like a quiz qualify: a form full of radios on some other page
            // must not cost a screenshot + vision request.
            var body = document.body ? txt(document.body) : '';
            if (!/单选题|多选题|判断题|填空题|简答题|问答题|论述题|名词解释|计算题|不定项|【.{0,6}题】/.test(body)) {
                return JSON.stringify({kind: 'none'});
            }
            var opts = blindOptions();
            if (opts.length >= 2) {
                var keys = [];
                for (var i = 0; i < opts.length; i++) keys.push(opts[i].key);
                return JSON.stringify({
                    kind: 'choice',
                    keys: keys,
                    multi: opts[0].input.type === 'checkbox'
                });
            }
            var texts = document.querySelectorAll('textarea,[contenteditable="true"],iframe[id^="ueditor_"]');
            if (texts.length > 0) {
                return JSON.stringify({kind: 'text', count: texts.length});
            }
            return JSON.stringify({kind: 'none'});
        } catch (e) {
            return JSON.stringify({kind: 'none', err: String(e && e.message || e)});
        }
    };

    /** Applies a vision answer by tapping the options of the blind choice group. */
    L.blindFill = function (answer) {
        try {
            var info = JSON.parse(L.blind());
            if (info.kind === 'choice') {
                var letters = normalizeLetters(answer);
                if (!letters) return JSON.stringify({ok: 0, err: 'no_letters'});
                var allowed = '';
                for (var i = 0; i < info.keys.length; i++) {
                    if (letters.indexOf(info.keys[i]) >= 0) allowed += info.keys[i];
                }
                if (!allowed) return JSON.stringify({ok: 0, err: 'letters_not_in_group'});
                var root = blindRoot(blindOptions());
                var done = applyChoice(root, '', allowed);
                return JSON.stringify({ok: 1, filled: done, state: readVisibleChoice(root)});
            }
            if (info.kind === 'text') {
                var ok = writeIntoEditor(document.body, String(answer));
                return JSON.stringify({ok: 1, filled: ok});
            }
            return JSON.stringify({ok: 0, err: 'none'});
        } catch (e) {
            return JSON.stringify({ok: 0, err: String(e && e.message || e)});
        }
    };

    /**
     * Viewport-relative box (CSS px) of the element a finger should land on for an option.
     *
     * Scrolls the element into view first; returns the first click target that actually has a
     * layout box (the visible label/row, never the off-screen native input).
     */
    function tapBox(node) {
        if (!node) return null;
        var targets = clickTargetsFor(node);
        for (var i = 0; i < targets.length; i++) {
            var el = targets[i];
            try { reveal(el); } catch (e0) { /* ignore */ }
            var r = null;
            try { r = el.getBoundingClientRect(); } catch (e1) { r = null; }
            if (r && r.width > 0 && r.height > 0) {
                return {
                    x: r.left + r.width / 2,
                    y: r.top + r.height / 2,
                    w: r.width,
                    h: r.height
                };
            }
        }
        return null;
    }

    /**
     * Plan of native (touch-screen) taps for the choice part of a fill payload.
     *
     * The native side dispatches real MotionEvent DOWN/UP at these viewport coordinates, so the
     * page receives trusted touch events instead of script-generated clicks.  Text questions are
     * left to fill() (typed input).  Returns {ok, dpr, taps:[{qid,key,x,y,w,h}]} in CSS pixels.
     */
    L.tapPlan = function (payload) {
        try {
            var data = payload;
            if (typeof payload === 'string') data = JSON.parse(payload);
            var list = containers();
            var taps = [];
            (data.answers || []).forEach(function (a) {
                var entry = null;
                for (var i = 0; i < list.length; i++) {
                    if (String(list[i].qid) === String(a.qid)) { entry = list[i]; break; }
                }
                if (!entry) return;
                // Mirror fill(): the type field decides; only an unknown type falls back to
                // inspecting the controls.
                var tq = a.type === 2 || a.type === 4 || a.type === 5 || a.type === 6
                    || (a.type < 0 && looksLikeTextQuestion(entry.el));
                if (tq) return;
                var letters = normalizeLetters(a.answer);
                if (!letters) return;
                var current = normalizeLetters(readVisibleChoice(entry.el));
                function plan(key) {
                    var node = optionByKey(entry.el, key);
                    var box = tapBox(node);
                    if (!box) return;
                    taps.push({qid: String(a.qid), key: key, x: box.x, y: box.y, w: box.w, h: box.h});
                }
                // Options selected earlier that are not part of the answer (checkboxes only;
                // a radio cannot be unselected by tapping it).
                for (var e = 0; e < current.length; e++) {
                    var extra = current.charAt(e);
                    if (letters.indexOf(extra) < 0 && !isRadioOption(entry.el, extra)) plan(extra);
                }
                // Options that still have to be selected (same rules as applyChoice).
                for (var j = 0; j < letters.length; j++) {
                    var want = letters.charAt(j);
                    if (current.indexOf(want) >= 0) {
                        if (normalizeLetters(readVisualMarks(entry.el)).indexOf(want) >= 0) continue;
                        if (!isRadioOption(entry.el, want)) continue;
                    }
                    plan(want);
                }
            });
            return JSON.stringify({
                ok: 1,
                dpr: window.devicePixelRatio || 1,
                taps: taps
            });
        } catch (e) {
            return JSON.stringify({ok: 0, err: String(e && e.message || e)});
        }
    };

    L.fill = function (payload) {
        var data = payload;
        try {
            if (typeof payload === 'string') data = JSON.parse(payload);
        } catch (e) {
            return JSON.stringify({ok: 0, err: 'bad_payload'});
        }
        var res = [];
        var pending = [];
        try {
            var list = containers();
            (data.answers || []).forEach(function (a) {
                var entry = null;
                for (var i = 0; i < list.length; i++) {
                    if (String(list[i].qid) === String(a.qid)) {
                        entry = list[i];
                        break;
                    }
                }
                if (!entry) {
                    res.push(a.qid + ':no_container');
                    return;
                }
                var written;
                // Unknown type (-1) is decided from the block itself: controls mean choice,
                // a text surface means blanks/essay.
                var textQ = a.type === 2 || a.type === 4 || a.type === 5 || a.type === 6
                    || (a.type < 0 && looksLikeTextQuestion(entry.el));
                var essay = a.type === 4 || a.type === 5 || a.type === 6
                    || (a.type < 0 && looksLikeEssay(entry.el));
                if (textQ) {
                    // 4/5/6 are essay-like: the whole text goes into one editor (no '|' splitting).
                    written = applyBlanks(entry.el, entry.qid, a.answer, essay);
                } else {
                    written = applyChoice(entry.el, entry.qid, a.answer);
                }
                var state = textQ ? '' : readChoiceState(entry.el, entry.qid);
                var extra = '';
                if (textQ) {
                    extra = '[' + blanksFilled(entry.el, entry.qid) + ']';
                }
                res.push(a.qid + ':' + (written ? 'written' : 'fail') + extra
                    + (state ? '/' + state : ''));
                pending.push(a.qid);
            });
        } catch (e) {
            return JSON.stringify({ok: 0, err: String(e && e.message || e)});
        }
        // Re-read after the page's own handlers had a chance to run, so the log shows the real state.
        verifiedText = '';
        setTimeout(function () {
            try {
                var list2 = containers();
                var out = [];
                pending.forEach(function (qid) {
                    for (var i = 0; i < list2.length; i++) {
                        if (String(list2[i].qid) === String(qid)) {
                            var st = readChoiceState(list2[i].el, qid);
                            if (!st) {
                                // Essay questions have no choice state: report the editor content.
                                var t = readEditorText(list2[i].el);
                                st = t ? ('editor:' + t.length + '字') : 'editor:空';
                                // Blank questions are several editors: report how many are filled.
                                var bf = blanksFilled(list2[i].el, qid);
                                if (bf.indexOf('/') > 0 && bf.charAt(0) !== '0') {
                                    st = 'blanks:' + bf;
                                }
                            }
                            out.push(qid + ':' + st);
                            return;
                        }
                    }
                    out.push(qid + ':gone');
                });
                verifiedText = out.join(',');
            } catch (e2) { /* ignore */ }
        }, 700);
        return JSON.stringify({ok: 1, res: res});
    };

    L.verify = function () {
        return verifiedText || '(pending)';
    };

    L.next = function () {
        try {
            var nx = document.getElementById('nextQuestion');
            if (nx && typeof window.getTheNextQuestion === 'function' && nx.offsetParent !== null) {
                window.getTheNextQuestion(nx, 1);
                return 'next';
            }
            var tp = document.getElementById('topreview2') || document.getElementById('topreview');
            if (tp && typeof window.topreview === 'function') {
                window.topreview();
                return 'topreview';
            }
            var btn = document.querySelector('#nextBtn,.nextBtn,.next-btn,.btn-next,.pad_next,.next');
            if (btn) {
                mouse(btn);
                return 'click';
            }
        } catch (e) { /* ignore */ }
        return 'none';
    };

    L.save = function () {
        try {
            var submit = document.getElementById('submitTest') || document.querySelector('.completeBtn,.submitBtn');
            if (submit) {
                mouse(submit);
                return 'click';
            }
            if (typeof window.submitForm === 'function') {
                window.submitForm(true, function () { }, window.jQuery ? window.jQuery(document) : document);
                return 'submitForm';
            }
        } catch (e) { /* ignore */ }
        return 'none';
    };

    // Non-enumerable so a page-wide key scan does not stumble over the helper object.
    try {
        Object.defineProperty(window, '__lumen', {
            value: L,
            enumerable: false,
            configurable: true,
            writable: false
        });
    } catch (e) {
        window.__lumen = L;
    }
    return 'ok';
})();
