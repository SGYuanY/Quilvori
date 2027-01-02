/* Generated from src/creation/writing-*, src/authoring/authoring-presets* and src/creation/world-blueprint*. */
"use strict";
/// <reference lib="dom" />
// Each checkbox addresses one piece of one edition of the author's file.
(() => {
    const categories = ['appearance', 'personality', 'style', 'world', 'other'];
    const limits = Object.freeze({ bytes: 2 * 1024 * 1024, parts: 4096 });
    const maxAddress = 4096, maxDepth = 64, maxDecoded = 8 * limits.bytes;
    const encodings = ['utf-8', 'utf-16le', 'utf-16be', 'gb18030'];
    const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
    function fail(reason) {
        const code = 'writing.' + reason;
        throw Object.assign(new Error(code), { code });
    }
    function encodingOf(bytes, requested) {
        if (requested === 'auto') {
            if (bytes[0] === 0xff && bytes[1] === 0xfe)
                return 'utf-16le';
            if (bytes[0] === 0xfe && bytes[1] === 0xff)
                return 'utf-16be';
            return 'utf-8';
        }
        const label = requested.toLowerCase();
        if (label === 'gbk')
            return 'gb18030';
        if (!encodings.includes(label))
            fail('encoding');
        return label;
    }
    function decode(bytes, encoding) {
        let source;
        try {
            source = new TextDecoder(encoding, { fatal: true }).decode(bytes);
        }
        catch {
            return fail('encoding');
        }
        // A BOM-less UTF-16 file can look like valid UTF-8 interspersed with NULs.
        if (/[\x00-\x08\x0e-\x1f]/.test(source))
            fail('encoding');
        return source;
    }
    function address(format, tokens) {
        const key = format + ':' + JSON.stringify(tokens);
        if (key.length > maxAddress || tokens.length > maxDepth + 2)
            fail('limit');
        return key;
    }
    function pathLabel(path) {
        return path.map(key => typeof key === 'number' ? '[' + key + ']' :
            key === '' || /[→\[\]\r\n\t]|^\d+$/.test(key) ? JSON.stringify(key) : key).join(' → ') || '$';
    }
    function partsOf(key, format) {
        if (!key.startsWith(format + ':') || key.length > maxAddress)
            return null;
        try {
            const p = JSON.parse(key.slice(format.length + 1));
            if (!Array.isArray(p) || p.length > maxDepth + 2 || key !== format + ':' + JSON.stringify(p))
                return null;
            if (format === 'json' && p.every(v => typeof v === 'string' || Number.isSafeInteger(v) && v >= 0))
                return p;
            if (format === 'txt' && p.length >= 2 && p.slice(0, -2).every(v => typeof v === 'string') &&
                (p.at(-2) === null || typeof p.at(-2) === 'string') && Number.isSafeInteger(p.at(-1)) && p.at(-1) !== 0)
                return p;
        }
        catch { /* Invalid stored address. */ }
        return null;
    }
    function textLabel(path) {
        const group = path.slice(0, -2), field = path.at(-2), paragraph = Number(path.at(-1));
        if (typeof field === 'string')
            group.push(field);
        if (field === null || paragraph !== 1)
            group.push('¶' + Math.abs(paragraph));
        return pathLabel(group);
    }
    function add(list, key, label, text) {
        if (list.length >= limits.parts || label.length > maxAddress)
            fail('limit');
        list.push({ key, label, text });
    }
    const female = /女(?:主角?|主人公|一号|一號)|\b(?:heroine|female (?:lead|protagonist|main character))\b/i;
    const male = /男(?:主角?|主人公|一号|一號)|\b(?:hero|male (?:lead|protagonist|main character))\b/i;
    const exactRole = /^(?:[女男](?:主角?|主人公|一[号號])|(?:the )?(?:heroine|hero|(?:female|male) (?:lead|protagonist|main character)))$/i;
    function heading(line) {
        const s = line.trim();
        const md = /^(#{1,6})[ \t]*(\S.*)$/.exec(s);
        if (md)
            return { title: md[2].replace(/\s+#+$/, '').trim(), level: md[1].length };
        const bracket = /^(?:【([^【】]+)】|\[([^\[\]]+)\])$/.exec(s);
        const colon = /^([^:：。！？!?]{1,80})[:：]\s*$/.exec(s);
        if (bracket || colon) {
            const title = (bracket?.[1] || bracket?.[2] || colon?.[1] || '').trim();
            if (title)
                return { title, level: female.test(title) || male.test(title) ? 1 : bracket ? 2 : 3 };
        }
        if (/^(?:第[一二三四五六七八九十百千零〇\d]+[章节節卷幕]|chapter\s+\d+\b).{0,50}$/i.test(s) ||
            /^(?:[男女]主(?:角)?(?:外貌|人物|角色)?(?:档案|檔案)?|(?:female|male) lead(?: profile)?)$/i.test(s))
            return { title: s, level: 1 };
        return null;
    }
    function textParts(source, spans) {
        const list = [], stack = [], counts = new Map();
        let start = -1, end = 0, field = null;
        function flush() {
            if (start < 0)
                return;
            const path = [...stack.map(v => v.title), field], parent = JSON.stringify(path);
            const n = (counts.get(parent) || 0) + 1;
            counts.set(parent, n);
            const location = [...path, n];
            add(list, address('txt', location), textLabel(location), source.slice(start, end));
            spans?.push([start, end]);
            start = -1;
            field = null;
        }
        // Track offsets in the original string so multi-line quotations retain CRLF and indentation.
        for (const m of source.matchAll(/[^\r\n]+|\r\n|\r|\n/g)) {
            const line = m[0];
            if (line === '\n' || line === '\r' || line === '\r\n') {
                if (start >= 0 && m.index !== end)
                    flush();
                continue;
            }
            if (!line.trim()) {
                flush();
                continue;
            }
            const h = heading(line);
            if (h) {
                flush();
                while (stack.length && stack.at(-1).level >= h.level)
                    stack.pop();
                stack.push(h);
                continue;
            }
            const named = /^\s*(?:[-*•]\s+)?([^:\uFF1A。！？!?]{1,60})[:：][ \t]*(?!\/\/)(\S.*)$/.exec(line);
            if (named) {
                flush();
                field = named[1].trim();
            }
            if (start < 0)
                start = m.index;
            end = m.index + line.length;
        }
        flush();
        if (!list.length && source.trim())
            add(list, address('txt', [null, 1]), '¶1', source);
        for (const p of list) {
            const path = partsOf(p.key, 'txt');
            if (path.at(-2) !== null && Number(counts.get(JSON.stringify(path.slice(0, -1)))) > 1) {
                // A negative ordinal marks an explicitly repeated field, including its first
                // occurrence. Later editions must not reuse it solely by field name.
                path[path.length - 1] = -Number(path.at(-1));
                p.key = address('txt', path);
                p.label = textLabel(path);
            }
        }
        return list;
    }
    const nameField = /^(?:name|full[_ ]?name|character[_ ]?name|display[_ ]?name|姓名|名字|名称|角色名|人物名)$/i;
    const roleField = /^(?:role|character[_ ]?role|角色|定位|身份)$/i;
    const identityField = (key) => typeof key === 'string' && (nameField.test(key) || roleField.test(key));
    function identityText(value) {
        return value.trim().length > 0 && value.length <= 80 && !/[\r\n\t→]/.test(value);
    }
    function jsonParts(source) {
        // Native JSON validation also rejects trailing prose. Walk its tokens to retain the
        // exact spelling of numeric values (timestamps and IDs may exceed JS integer precision).
        try {
            JSON.parse(source);
        }
        catch {
            return fail('json');
        }
        const tokens = source.matchAll(/"(?:\\[\s\S]|[^"\\])*"|[{}\[\],:]|[^\s{}\[\],:"]+/g);
        const next = () => tokens.next().value?.[0] ?? fail('json');
        const list = [], paths = [], names = new Map();
        function visit(path, token) {
            if (path.length > maxDepth)
                fail('limit');
            if (token === '{' || token === '[') {
                const array = token === '[', close = array ? ']' : '}', seen = new Set();
                let current = next(), index = 0;
                while (current !== close) {
                    const key = array ? index++ : JSON.parse(current);
                    if (!array) {
                        if (seen.has(String(key)))
                            fail('json');
                        seen.add(String(key));
                        next(); // colon
                    }
                    visit([...path, key], array ? current : next());
                    current = next();
                    if (current === ',')
                        current = next();
                }
                return;
            }
            const value = token[0] === '"' ? JSON.parse(token) : token;
            if (!value.trim())
                return;
            const parent = path.slice(0, -1), key = path.at(-1);
            if (typeof parent.at(-1) === 'number' && identityField(key) && typeof key === 'string' && identityText(value)) {
                const id = JSON.stringify(parent), labels = names.get(id) || [];
                if (!labels.includes(value) && labels.length < 3)
                    labels.push(value);
                names.set(id, labels);
            }
            add(list, address('json', path), pathLabel(path), value);
            paths.push(path);
        }
        visit([], next());
        // Only the local picker annotates an array index with its character's name or role.
        for (const [i, path] of paths.entries()) {
            const label = path.map((segment, n) => {
                const namesAt = typeof segment === 'number' && names.get(JSON.stringify(path.slice(0, n + 1)));
                return pathLabel([segment]) + (namesAt ? ' (' + namesAt.join(' · ') + ')' : '');
            }).join(' → ') || '$';
            if (label.length > maxAddress)
                fail('limit');
            list[i].label = label;
        }
        return list;
    }
    function categoryOf(value) {
        const key = typeof value === 'string' ? value.trim().toLowerCase() : '';
        return categories.find(category => category === key);
    }
    function valid(value) {
        if (!object(value) || typeof value.name !== 'string' || !value.name.trim() || value.name.length > 255 || /[\\/\x00-\x1f]/.test(value.name) ||
            (value.format !== 'txt' && value.format !== 'json') ||
            (value.body === undefined && !(value.format === 'txt' ? /\.(?:md|txt)$/i : /\.json$/i).test(value.name)) ||
            (value.body != null && (typeof value.body !== 'string' || value.body.length > limits.bytes || !value.body.trim())) ||
            (value.category !== undefined && categoryOf(value.category) !== value.category) ||
            !encodings.includes(value.encoding) || !Array.isArray(value.parts) || !value.parts.length || value.parts.length > limits.parts)
            return false;
        const seen = new Set();
        let size = 0;
        for (const p of value.parts) {
            if (!object(p) || typeof p.key !== 'string' || !partsOf(p.key, value.format) || seen.has(p.key) ||
                typeof p.label !== 'string' || !p.label || p.label.length > maxAddress || typeof p.text !== 'string' || !p.text.trim())
                return false;
            seen.add(p.key);
            size += p.key.length + p.label.length + p.text.length;
            if (size > maxDecoded)
                return false;
        }
        return true;
    }
    function parse(filename, input, encoding = 'auto', keepBody = false) {
        const name = typeof filename === 'string' ? filename.split(/[\\/]/).at(-1)?.trim() || '' : '';
        const extension = name.toLowerCase().split('.').at(-1);
        if (!name.includes('.') || (extension !== 'txt' && extension !== 'md' && extension !== 'json') || name.length > 255 || /[\x00-\x1f]/.test(name))
            fail('fileType');
        if (input.byteLength > limits.bytes)
            fail('limit');
        const bytes = ArrayBuffer.isView(input) ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength) : new Uint8Array(input);
        const used = encodingOf(bytes, encoding), source = decode(bytes, used);
        if (!source.trim())
            fail('empty');
        const format = extension === 'md' ? 'txt' : extension;
        const parts = format === 'txt' ? textParts(source) : jsonParts(source);
        if (!parts.length)
            fail('empty');
        const doc = { name, format, encoding: used, parts, ...(keepBody ? { body: source } : {}) };
        if (!valid(doc))
            fail('limit');
        return doc;
    }
    function editorSource(doc) {
        // A backup can edit the authoritative parts without updating the optional
        // source. Never display stale text or restore it over those edited parts.
        if (doc.body != null) {
            try {
                const parsed = doc.format === 'json' ? jsonParts(doc.body) : textParts(doc.body);
                if (parsed.length === doc.parts.length && parsed.every((p, i) => p.key === doc.parts[i].key && p.text === doc.parts[i].text))
                    return { body: doc.body, legacy: false };
            }
            catch { /* Use the saved passages below. */ }
        }
        // Legacy JSON can lack scalar types and empty fields. Only show the saved
        // path and quotation, without any of the picker's added cast annotations.
        const body = select(doc, doc.parts.map(p => p.key)).map(p => p.label === '¶1' ? p.text : '# ' + p.label + '\n' + p.text).join('\n\n');
        return { body, legacy: true };
    }
    function fromText(title, body, category, prior) {
        const name = typeof title === 'string' ? title.trim() : '';
        if (!name || name.length > 255 || /[\\/\x00-\x1f]/.test(name))
            fail('titleRequired');
        if (typeof body !== 'string' || !body.trim())
            fail('empty');
        const normalized = categoryOf(category);
        // Textareas normalize CRLF. Renaming alone must not re-encode the file,
        // flatten its hierarchy or change its paragraph addresses.
        const lines = (value) => value.replace(/\r\n?/g, '\n');
        const original = prior && editorSource(prior);
        const format = prior && !original?.legacy ? prior.format : 'txt';
        const source = prior && original && lines(original.body) === lines(body)
            ? { format: prior.format, encoding: prior.encoding, parts: prior.parts, body: original.legacy ? null : original.body }
            : parse('reference.' + format, new TextEncoder().encode(body), 'utf-8', true);
        const doc = { ...source, name, ...(normalized ? { category: normalized } : {}) };
        if (!valid(doc))
            fail('limit');
        return doc;
    }
    function select(doc, keys) {
        if (!valid(doc) || !Array.isArray(keys))
            return [];
        const chosen = new Set(keys);
        return doc.parts.filter(p => chosen.has(p.key)).map(p => {
            const location = partsOf(p.key, doc.format);
            return { key: p.key, label: doc.format === 'json' ? pathLabel(location) : textLabel(location), text: p.text };
        });
    }
    const normalize = (s) => s.normalize('NFKC').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase().trim();
    function roles(s) {
        return [...(female.test(s) ? ['@female'] : []), ...(male.test(s) ? ['@male'] : [])];
    }
    const topics = {
        appearance: /外貌|外观|外觀|容貌|相貌|长相|長相|\b(?:appearance|looks|physical description)\b/,
        eyes: /眼睛|双眼|雙眼|眼眸|瞳色|瞳孔|眼色|\b(?:eyes?|irises|eyecolor)\b/,
        hair: /发型|髮型|发色|髮色|头发|頭髮|发式|髮式|\b(?:hair|hairstyles?|haircuts?)\b/,
        attire: /衣着|衣著|服装|服裝|服饰|服飾|穿着|穿搭|穿著|衣服|\b(?:attire|outfits?|clothes|clothing|costumes?|dress)\b/,
        skin: /肤色|膚色|皮肤|皮膚|\b(?:skin|complexion)\b/,
        build: /体型|體型|身形|身材|身高|\b(?:build|height|physique)\b/,
        relationship: /关系|關係|交情|羁绊|羈絆|\b(?:relationships?|bonds?|ties|connections?)\b/,
        personality: /性格|脾气|脾氣|\b(?:personality|temperament|disposition)\b/,
        voice: /文风|文風|语气|語氣|口吻|行文|笔调|筆調|\b(?:style|voice|tone|prose)\b/,
        name: /姓名|名字|称呼|稱呼|\b(?:names?|nickname)\b/,
        history: /身世|背景故事|经历|經歷|过去|過去|\b(?:backstory|history|background)\b/,
    };
    const appearance = new Set(['appearance', 'eyes', 'hair', 'attire', 'skin', 'build']);
    const tags = (s) => new Set(Object.keys(topics).filter(k => topics[k].test(s)));
    const negative = /不要|不用|不必|不取|别用|別用|不(?:要)?参[考照]|不(?:使用|采用|採用|包括)|忽略|排除|除外|除了|以外|舍弃|捨棄|自由发挥|自由發揮|自行(?:创作|設計|设计|发挥)|另行(?:设计|設計)|\b(?:not|never|ignore|skip|avoid|omit|exclude|except|without|invent|improvise|freestyle|make up|leave out|leave .{0,20} open)\b/;
    const scene = /开场|開場|舞台|场景|場景|世界设定|世界設定|地点|地點|\b(?:opening|scene|setting|location|world)\b/;
    const stop = new Set(('the and of to a an it for in with only use take keep instead where include select set from his her their they him them he she this that as write using part file character card profile text author notes reference follow also place all information field exactly strictly new old give draft heroine hero female male lead protagonist appearance eyes hair appearance personality relationship style setting scene opening' +
        ' 沿用 参考 參考 档案 檔案 设定 設定 资料 資料 角色 人物 角色卡 男主 女主 男主角 女主角 开场 開場 两人 兩人 其中 中的 使用 选取 選取 保留 提供 创作 創作 自行 其他 其它 原文 关于 關於 新增').split(/\s+/));
    const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', { granularity: 'word' }) : null;
    function keywords(s, knownNames) {
        const words = segmenter ? Array.from(segmenter.segment(s), v => v.segment) : s.match(/[\p{L}\d]+/gu) || [];
        return [...new Set(words.filter(v => v.length >= 2 && /[\p{L}\d]/u.test(v) && !stop.has(v) && !negative.test(v) && !knownNames.has(v) && !tags(v).size))];
    }
    function wordAt(s, word) {
        let i = s.indexOf(word);
        if (!/^[a-z\d ]+$/i.test(word))
            return i;
        while (i >= 0) {
            if (!/[a-z\d]/.test(s[i - 1] || '') && !/[a-z\d]/.test(s[i + word.length] || ''))
                return i;
            i = s.indexOf(word, i + 1);
        }
        return -1;
    }
    function sharedSubjects(s) {
        const compact = /(?:男女|女男)主(?:角|人公)?|\b(?:female and male|male and female|both) leads?\b/.exec(s);
        if (compact)
            return { start: compact.index, end: compact.index + compact[0].length };
        const f = female.exec(s), m = male.exec(s);
        if (!f || !m)
            return null;
        const [first, second] = f.index < m.index ? [f, m] : [m, f];
        const join = s.slice(first.index + first[0].length, second.index);
        return /^\s*(?:和|与|與|及|以及|跟|、|and|plus|as well as|&)\s*(?:the\s+)?$/i.test(join)
            ? { start: first.index, end: second.index + second[0].length } : null;
    }
    function statements(brief) {
        const oneActor = [];
        const normalized = normalize(brief).replace(/\(([^()\n]*)\)/g, (original, contents) => negative.test(contents) ? '，' + contents + '，' : original);
        for (const phrase of normalized.split(/[。！？!?;；,，\n]+|\.(?=\s|$)|\bbut\b|但是|但(?=[^，。]{1,16}除外)/)) {
            // "her eyes and hair and the hero's relationship" has two subjects.
            // "the hero and heroine's relationship" is one relationship with two participants.
            const separators = /以及|和|与|與|\b(?:and|plus|while)\b|(?=[男女]主(?:只|仅|僅|则|則|请|要))|(?=不要|不用|不参考|忽略|排除|\b(?:except|without|instead of|not)\b)/g;
            const shared = sharedSubjects(phrase);
            let start = 0;
            for (const match of phrase.matchAll(separators)) {
                const tail = phrase.slice(match.index + match[0].length).trimStart();
                const head = phrase.slice(start, match.index);
                if (shared && match.index >= shared.start && match.index < shared.end)
                    continue;
                if (!tags(head).size)
                    continue;
                const switchesActor = /^(?:the |from (?:the )?|参[考照]|使用)?(?:[男女]主|hero(?:ine)?\b|(?:fe)?male lead\b)/i.test(tail);
                if (switchesActor || (!match[0] && negative.test(tail) && (tags(tail).size || roles(tail).length))) {
                    oneActor.push(head);
                    start = match.index + match[0].length;
                }
            }
            oneActor.push(phrase.slice(start));
        }
        return oneActor;
    }
    function possessive(statement) {
        const en = statement.match(/\b([a-z]{2,40})['’]s\s+(?:eyes?|hair|appearance|role|relationship|skin|outfit|personality)/);
        if (en && !stop.has(en[1]))
            return en[1];
        const zh = /(?:只(?:参考|采用|用|取)|参考|选取|采用|沿用|不要|不用|忽略|排除|^)([\p{Script=Han}]{2,8})的(?=眼睛|瞳色|发型|头发|外貌|衣着|性格|关系|肤色)/u.exec(statement.trim());
        const name = zh?.[1]?.replace(/^(?:只(?:参考|采用|用|取)|参考|选取|采用|沿用|不要|不用|忽略|排除)/, '') || '';
        return name && !roles(name).length && !/(?:她|他|档案|资料|两人|角色|这次|人物|里)/.test(name) ? name : '';
    }
    function clauses(brief, knownNames) {
        let active = [];
        const result = [];
        for (const statement of statements(brief)) {
            if (!statement.trim())
                continue;
            const files = [];
            const content = statement.replace(/《([^》]+)》|[“"]([^"”]+\.(?:txt|md|json))[”"]|([^\s《》“”",，]+\.(?:txt|md|json))\b/g, (_m, a, b, c) => {
                if (a || b) {
                    files.push(a || b);
                    return ' ';
                }
                const prefix = c.match(/^(?:请)?(?:参考|使用|选用|采用|导入|排除|忽略|不用|不要)/)?.[0] || '';
                files.push(c.slice(prefix.length));
                return prefix + ' ';
            });
            const hits = [];
            const f = content.search(female), m = content.search(male);
            if (f >= 0)
                hits.push([f, '@female']);
            if (m >= 0)
                hits.push([m, '@male']);
            for (const name of knownNames) {
                const i = wordAt(content, name);
                if (i >= 0)
                    hits.push([i, name]);
            }
            hits.sort(([a], [b]) => a - b);
            const explicit = hits[0]?.[1] || possessive(content);
            const personal = /她(?:的|档案|檔案)|\bher\b/.test(content) ? '@female' :
                /他(?:的|档案|檔案)|\bhis\b/.test(content) ? '@male' : '';
            const wanted = tags(content);
            if ([...wanted].some(k => k !== 'appearance' && appearance.has(k)))
                wanted.delete('appearance');
            // Two adjacent leads can share a field. A relationship *between* them
            // refers to the first subject unless the brief asks for each perspective.
            const shared = sharedSubjects(content) && (wanted.size !== 1 || !wanted.has('relationship') || /都|各自|分别|分別|\b(?:both|each|respective)\b/.test(content));
            const subject = shared ? ['@female', '@male'] : explicit ? [explicit] : [];
            const owners = subject.length ? subject : scene.test(content) || files.length ? [] :
                personal && (!active.length || active[0].startsWith('@')) ? [personal] : active;
            if (subject.length)
                active = subject;
            result.push({ owners, explicit: !!subject.length, exclude: negative.test(content), wanted, words: keywords(content, knownNames), files, statement,
                all: /整份|整篇|全文|全部|所有(?:文件|字段|欄位|栏位|资料)|\b(?:entire|whole|all (?:fields|files|sources))\b/.test(content),
                strict: /只(?:要|用|取|选|选取|参[考照])|仅|僅|\bonly\b/.test(content) });
        }
        return result;
    }
    function documentSubjects(doc) {
        const paths = doc.parts.map(p => partsOf(p.key, doc.format));
        const namedOwners = new Map(), knownNames = new Set(), repeated = new Set();
        if (doc.format === 'json') {
            for (const [index, path] of paths.entries()) {
                const field = path.at(-1), original = doc.parts[index].text;
                if (typeof field !== 'string' || !identityField(field) || !identityText(original))
                    continue;
                const value = normalize(original), id = JSON.stringify(path.slice(0, -1)), actors = namedOwners.get(id) || new Set();
                if (nameField.test(field)) {
                    if (knownNames.has(value) && !actors.has(value))
                        repeated.add(value);
                    actors.add(value);
                    knownNames.add(value);
                }
                if (exactRole.test(value))
                    for (const role of roles(value))
                        actors.add(role);
                namedOwners.set(id, actors);
            }
        }
        const structuralRoles = (s) => /^(?:与|與|和|给|給|关于|關於)|(?:的(?:母亲|母親|父亲|父親|姐姐|哥哥|朋友|好友|同学|同學))|\b(?:of|with|to|friend|sister|brother|mother|father)\b/.test(s) ? [] : roles(s);
        const fileRoles = structuralRoles(normalize(doc.name));
        const ownersAt = (index) => {
            const path = paths[index];
            const addressParts = doc.format === 'txt' ? path.slice(0, -1) : path;
            const parents = addressParts.slice(0, -1);
            const owners = new Set();
            // A relationship field can mention another character. Its enclosing character owns it.
            for (let n = parents.length; n >= 0; n--) {
                const prefix = parents.slice(0, n);
                const identity = namedOwners.get(JSON.stringify(prefix));
                const named = typeof prefix.at(-1) === 'string' ? structuralRoles(normalize(String(prefix.at(-1)))) : [];
                if (identity)
                    for (const actor of identity)
                        owners.add(actor);
                for (const role of named)
                    owners.add(role);
                if (owners.size)
                    break;
            }
            if (!owners.has('@female') && !owners.has('@male')) {
                const leaf = addressParts.at(-1);
                const scopeRoles = fileRoles.length === 1 ? fileRoles : typeof leaf === 'string' ? structuralRoles(normalize(leaf)) : [];
                for (const role of scopeRoles)
                    owners.add(role);
            }
            return owners;
        };
        return { paths, ownersAt, knownNames, repeated, namedOwners };
    }
    function roleHints(doc, keys, brief) {
        const hints = new Map();
        if (!valid(doc) || !Array.isArray(keys) || !keys.length || typeof brief !== 'string' || !brief.trim() || brief.length > 32000)
            return hints;
        const { ownersAt, knownNames, repeated } = documentSubjects(doc), selected = new Set(keys);
        const requested = new Set(clauses(brief, knownNames).filter(q => q.explicit && !q.exclude).flatMap(q => q.owners));
        for (const [i, p] of doc.parts.entries()) {
            if (!selected.has(p.key))
                continue;
            const owners = ownersAt(i), female = owners.has('@female'), male = owners.has('@male');
            if (female === male || ![...owners].some(owner => requested.has(owner) && !repeated.has(owner)))
                continue;
            hints.set(p.key, female ? 'female_lead' : 'male_lead');
        }
        return hints;
    }
    function matchesSelection(doc, parts) {
        if (!Array.isArray(parts))
            return false;
        const current = select(doc, parts.map(p => p.key));
        if (current.length !== parts.length || !current.every((p, i) => {
            const old = parts[i];
            return old.key === p.key && old.label === p.label && old.text === p.text;
        }))
            return false;
        if (!parts.some(p => p.subject))
            return true;
        const saved = new Map(parts.filter(p => p.subject).map(p => [p.key, p.subject]));
        const { ownersAt } = documentSubjects(doc);
        return doc.parts.every((p, i) => {
            const subject = saved.get(p.key);
            if (!subject)
                return true;
            const owners = ownersAt(i), f = owners.has('@female'), m = owners.has('@male');
            return f !== m && subject === (f ? 'female_lead' : 'male_lead');
        });
    }
    function matchingParts(doc, previous) {
        const kept = new Map(), ambiguous = new Set();
        if (!valid(doc) || !Array.isArray(previous) || previous.length > limits.parts)
            return kept;
        const { paths, ownersAt, namedOwners } = documentSubjects(doc);
        const families = new Map();
        // Match the field names and enclosing array structure, but never use an old
        // array index or paragraph ordinal as evidence that the subject is unchanged.
        const family = (path) => JSON.stringify(doc.format === 'txt' ? path.slice(0, -1) :
            path.map(element => typeof element === 'number' ? null : element));
        const hasRoles = previous.some(p => p?.subject);
        // Count people independently of the fields they still have. A second
        // heroine with no eye colour is still a second possible owner.
        const cast = new Map();
        if (hasRoles)
            for (const [address, actors] of namedOwners) {
                const path = JSON.parse(address);
                if (typeof path.at(-1) !== 'number')
                    continue;
                for (const role of ['@female', '@male'])
                    if (actors.has(role)) {
                        const key = family(path) + role;
                        cast.set(key, cast.has(key) ? null : address);
                    }
            }
        function addCandidate(id, i, text) {
            let group = families.get(id);
            if (!group) {
                group = { count: 0, first: i, sameText: new Map() };
                families.set(id, group);
            }
            group.count++;
            group.sameText.set(text, group.sameText.has(text) ? -1 : i);
        }
        for (const [i, path] of paths.entries()) {
            const id = family(path), text = doc.parts[i].text;
            addCandidate(id, i, text);
            if (hasRoles) {
                const actors = ownersAt(i), f = actors.has('@female'), m = actors.has('@male');
                if (f !== m)
                    addCandidate(id + (f ? '@female' : '@male'), i, text);
            }
        }
        for (const old of previous) {
            if (!old || typeof old.key !== 'string' || typeof old.text !== 'string')
                continue;
            const path = partsOf(old.key, doc.format);
            if (!path)
                continue;
            if (old.subject !== undefined && old.subject !== 'female_lead' && old.subject !== 'male_lead')
                continue;
            const role = old.subject === 'female_lead' ? '@female' : old.subject === 'male_lead' ? '@male' : '';
            const group = families.get(family(path) + role);
            if (!group)
                continue;
            // An ordinal is not an identity. Multiple cast members with the same
            // role can trade values too, so an exact text hit cannot resolve a tie.
            let ordinal = -1, owner = -1;
            if (doc.format === 'json')
                for (let i = path.length - 1; i >= 0; i--) {
                    if (typeof path[i] !== 'number')
                        continue;
                    if (ordinal < 0)
                        ordinal = i;
                    if (role && cast.has(family(path.slice(0, i + 1)) + role)) {
                        owner = i;
                        break;
                    }
                }
            if (role && ordinal >= 0 && owner < 0 && group.count > 1)
                continue;
            const exact = group.sameText.get(old.text);
            let match;
            if (exact !== undefined && exact >= 0)
                match = exact;
            else if (exact === undefined && group.count === 1) {
                const candidate = paths[group.first];
                if (doc.format === 'txt') {
                    if (path.at(-2) !== null && path.at(-1) === 1 && candidate.at(-1) === 1)
                        match = group.first;
                }
                else if (ordinal < 0 || owner === ordinal && typeof path.at(-1) === 'string')
                    match = group.first;
            }
            if (match !== undefined) {
                if (owner >= 0 && cast.get(family(path.slice(0, owner + 1)) + role) !== JSON.stringify(paths[match].slice(0, owner + 1)))
                    continue;
                const key = doc.parts[match].key;
                // An unlabelled legacy excerpt cannot acquire a new cast owner from
                // a single same-text hit. Plain arrays without identities still match.
                if (!role && ordinal >= 0 && ownersAt(match).size)
                    continue;
                if (kept.has(key))
                    ambiguous.add(key);
                kept.set(key, old);
            }
        }
        for (const key of ambiguous)
            kept.delete(key);
        return kept;
    }
    function reselect(doc, previous, _brief = '') {
        const matches = matchingParts(doc, previous);
        return matches.size ? doc.parts.filter(p => matches.has(p.key)).map(p => p.key) : [];
    }
    function recommend(doc, brief) {
        if (!valid(doc) || typeof brief !== 'string' || !brief.trim())
            return [];
        if (brief.length > 32000)
            fail('limit');
        const { paths, ownersAt, knownNames } = documentSubjects(doc);
        const query = clauses(brief, knownNames), allowed = query.filter(q => !q.exclude), denied = query.filter(q => q.exclude);
        if (!allowed.length)
            return [];
        const filename = normalize(doc.name), stem = filename.replace(/\.(?:txt|md|json)$/, '');
        return doc.parts.flatMap((p, index) => {
            const addressParts = doc.format === 'txt' ? paths[index].slice(0, -1) : paths[index];
            const leaf = addressParts.at(-1), parents = addressParts.slice(0, -1);
            const owners = ownersAt(index), body = normalize(p.text), field = typeof leaf === 'string' ? normalize(leaf) : '';
            if (!field && !owners.size)
                for (const role of roles(body))
                    owners.add(role);
            const ownTags = tags(field), bodyTags = tags(body);
            const local = ownTags.size ? ownTags : bodyTags;
            const headingTags = tags(normalize(parents.filter(v => typeof v === 'string').join(' ')));
            const label = normalize(addressParts.filter(v => typeof v === 'string').join(' '));
            function matches(q) {
                if (q.files.length && !q.files.some(file => file === filename || file === stem))
                    return false;
                if (q.owners.length && !q.owners.some(owner => owners.has(owner)))
                    return false;
                if (q.all)
                    return q.files.length > 0 || q.explicit || wordAt(q.statement, stem) >= 0 || /所有文件|全部文件|\ball (?:files|sources)\b/.test(q.statement);
                if (q.files.length && !q.wanted.size && !q.words.length)
                    return true;
                if (q.wanted.size) {
                    const match = [...q.wanted].some(k => local.has(k) || (k === 'appearance' && ([...local].some(v => appearance.has(v)) || headingTags.has(k))));
                    // Do not volunteer a multi-person paragraph for a single person's traits.
                    if (q.owners.length === 1 && owners.has('@male') && owners.has('@female') && !q.wanted.has('relationship'))
                        return false;
                    if (match && q.strict && !q.exclude && !ownTags.size && [...local].some(k => !q.wanted.has(k) && !(q.wanted.has('appearance') && appearance.has(k))))
                        return false;
                    return match;
                }
                if (q.words.some(word => wordAt(label, word) >= 0 || wordAt(body, word) >= 0))
                    return true;
                return q.exclude && q.explicit && !q.words.length;
            }
            return allowed.some(matches) && !denied.some(matches) ? [p.key] : [];
        });
    }
    const validString = (value) => typeof value === 'string' && !/[\ud800-\udfff]/u.test(value);
    const priority = (row) => row.priority ?? (row.anchor === true ? 'anchor' : 'normal');
    const isPin = (row) => priority(row) === 'verbatim' || priority(row) === 'verbatim-patch';
    function validOptions(row) {
        return (row.priority === undefined || ['verbatim', 'verbatim-patch', 'anchor', 'normal'].includes(row.priority)) &&
            (row.targetSlot === undefined || ['auto', 'card:description', 'world:new-entry'].includes(row.targetSlot)) &&
            (row.patchedText === undefined || priority(row) === 'verbatim-patch' && validString(row.patchedText) &&
                !!row.patchedText.trim() && row.patchedText.length <= maxDecoded) &&
            (row.replacements === undefined || Array.isArray(row.replacements) && row.replacements.length <= 128 &&
                row.replacements.every(r => object(r) && validString(r.from) && r.from.length <= 256 && validString(r.to) && r.to.length <= 256));
    }
    // Literal matching is left-to-right and longest-first. The callback's result
    // cannot match again or interpret '$&' and other substitution syntax.
    function mapping(rows) {
        const values = new Map();
        for (const { from, to } of rows)
            if (from && !values.has(from))
                values.set(from, to);
        return values;
    }
    function replaceNames(source, rows = []) {
        const pairs = mapping(rows);
        if (!pairs.size)
            return source;
        const pattern = [...pairs.keys()].sort((a, b) => b.length - a.length)
            .map(s => s.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&')).join('|');
        let length = source.length;
        return source.replace(new RegExp(pattern, 'gu'), key => {
            const value = pairs.get(key);
            length += value.length - key.length;
            if (length > maxDecoded)
                fail('limit');
            return value;
        });
    }
    function scanOldNames(source, rows = [], limit = Infinity) {
        const hits = [];
        // Scan each old spelling independently. Even overlapping nicknames are
        // useful evidence when the author's destination contains an old name.
        for (const from of mapping(rows).keys()) {
            for (let at = source.indexOf(from); at >= 0 && hits.length < limit; at = source.indexOf(from, at + 1))
                hits.push({ from, start: at, end: at + from.length });
        }
        return hits.sort((a, b) => a.start - b.start || b.end - a.end);
    }
    function pinParts(doc, selected) {
        if (!doc.body || !selected.length || doc.format !== 'txt')
            return selected;
        // Reuse the parser's exact offsets. Searching strings would match a
        // repeated line in a heading before its actual selected paragraph.
        const spans = [], items = textParts(doc.body, spans);
        if (items.length !== spans.length || items.length !== doc.parts.length ||
            items.some((p, i) => p.key !== doc.parts[i]?.key || p.text !== doc.parts[i]?.text))
            return selected;
        const rows = new Map(selected.map(p => [p.key, { ...p }]));
        let prior = 0, previous = false;
        for (const [i, [start, end]] of spans.entries()) {
            const gap = doc.body.slice(prior, start), part = rows.get(items[i].key);
            if (part && /^\s+$/u.test(gap)) {
                if (i === 0)
                    part.leading = gap;
                else if (previous)
                    part.separator = gap;
            }
            if (part && end < doc.body.length && i === spans.length - 1) {
                const rest = doc.body.slice(end);
                if (/^\s+$/u.test(rest))
                    part.trailing = rest;
            }
            previous = !!part;
            prior = end;
        }
        return [...rows.values()];
    }
    function pinSource(row) {
        return replaceNames(row.parts.map((p, i) => (i ? p.separator ?? '\n\n' : p.leading ?? '') + p.text +
            (i === row.parts.length - 1 ? p.trailing ?? '' : '')).join(''), row.replacements);
    }
    function pinText(row) {
        return priority(row) === 'verbatim-patch' && row.patchedText !== undefined ? row.patchedText : pinSource(row);
    }
    // Both the initial note and later cross-document masking can put a marker
    // across the excerpt boundary. Cut before that marker, not inside it.
    function trimPinSummary(value, limit = 200) {
        if (value.length > limit)
            for (const match of value.matchAll(/\[\[QV_PIN:\d+\]\]/g)) {
                if (match.index >= limit)
                    break;
                if (match.index + match[0].length > limit) {
                    limit = match.index;
                    break;
                }
            }
        return value.slice(0, limit).replace(/[\ud800-\udbff]$/u, '');
    }
    function pinSummary(body, note = '') {
        // Include the author's anchor first. Never give the generator the whole
        // passage even for short excerpts, and never split a surrogate pair.
        const visible = body.replace(/\s+/gu, ' ').trim(), chars = Array.from(visible);
        const end = chars.slice(0, Math.min(180, Math.floor(chars.length / 2))).join('').length;
        const sample = trimPinSummary(visible, end).trim();
        const summary = trimPinSummary([note.trim(), sample].filter(Boolean).join(' · '));
        return visible && summary.replace(/\s+/gu, ' ').includes(visible) ? sample : summary;
    }
    const ai = () => globalThis.NIJANAI;
    // Reject broad edits, ambiguously quoted text and overlapping ranges. A
    // malformed sibling never authorizes rewriting a valid neighbour.
    function validatePatches(source, raw) {
        if (!object(raw) || !validString(raw.summary) || !Array.isArray(raw.patches) ||
            Object.keys(raw).some(k => k !== 'summary' && k !== 'patches'))
            return fail('badPatches');
        const candidates = [], overlaps = new Set();
        for (const row of raw.patches.slice(0, 24)) {
            if (!object(row) || Object.keys(row).some(k => !['quote', 'replace', 'reason'].includes(k)) ||
                !validString(row.quote) || row.quote.length > 160 || !validString(row.replace) || row.replace.length > 240 ||
                !row.replace.trim() || !validString(row.reason) || !row.reason.trim() || row.reason.length > 800)
                continue;
            const hit = ai().matchQuote(source, row.quote, true);
            if (!hit || hit.omitted || hit.text !== row.quote || hit.text === row.replace)
                continue;
            const start = source.indexOf(hit.text), end = start + hit.text.length;
            if (start < 0 || end > source.length || start !== source.lastIndexOf(hit.text))
                continue;
            const patch = { start, end, quote: hit.text, replace: row.replace, reason: row.reason };
            for (const prior of candidates)
                if (start < prior.end && end > prior.start) {
                    overlaps.add(prior);
                    overlaps.add(patch);
                }
            candidates.push(patch);
        }
        const patches = [];
        // A short sentence may need a word or two. For long references the total
        // editable span is capped at five percent of the original manuscript.
        let budget = Math.max(Math.floor(source.length / 20), Math.min(24, Math.floor(source.length / 4)));
        for (const p of candidates) {
            if (overlaps.has(p) || p.quote.length > budget || patches.length >= 8 ||
                p.replace.length > Math.max(32, p.quote.length * 3))
                continue;
            patches.push(p);
            budget -= p.quote.length;
        }
        return { summary: raw.summary, patches, omitted: raw.patches.length - patches.length };
    }
    function applyPatches(source, patches, selected) {
        const picks = new Set(selected);
        const changes = patches.filter((_, i) => picks.has(i));
        if (changes.length !== picks.size)
            return fail('badPatches');
        // Re-check offsets against the current in-memory source before splicing.
        const checked = validatePatches(source, { summary: '', patches: changes.map(({ quote, replace, reason }) => ({ quote, replace, reason })) });
        if (checked.omitted || checked.patches.some((p, i) => p.start !== changes[i].start || p.end !== changes[i].end))
            return fail('badPatches');
        let start = 0, body = '';
        for (const p of checked.patches.sort((a, b) => a.start - b.start)) {
            body += source.slice(start, p.start) + p.replace;
            start = p.end;
        }
        return body + source.slice(start);
    }
    Object.assign(globalThis, { TAWritingReferences: { limits, parse, valid, fromText, editorSource, categoryOf, select, recommend, roleHints, reselect, matchingParts, matchesSelection,
            priority, isPin, validOptions, replaceNames, scanOldNames, pinParts, pinSource, pinText, pinSummary, trimPinSummary, validatePatches, applyPatches } });
})();
/* A draft carries only the selected text. Its sources may later be revised or removed. */
(function(root){
  'use strict';
  const core=()=>root.TAWritingReferences;
  const id=value=>typeof value==='string' && value.trim().length>0 || Number.isSafeInteger(value);
  const same=(a,b)=>root.TAStore?.sameId?.(a,b) ?? (id(a) && id(b) && String(a)===String(b));
  const filename=value=>typeof value==='string' && value.trim() && !/[\\/]/.test(value);
  const text=value=>typeof value==='string' && value.trim().length>0;
  function valid(list){
    if(!Array.isArray(list))return false;
    const ids=new Set();
    return list.every(row=>{
      if(!row || !id(row.id) || ids.has(String(row.id)) || !text(row.edition) || !filename(row.name) ||
         !['facts','style'].includes(row.use) || typeof row.note!=='string' || !Array.isArray(row.parts) ||
         (row.anchor!==undefined && typeof row.anchor!=='boolean') || !core().validOptions(row) ||
         row.parts.length>core().limits.parts)return false;
      ids.add(String(row.id));
      const seen=new Set();
      return row.parts.every(p=>{
        if(!p || !text(p.key) || seen.has(p.key) || !text(p.label) || typeof p.text!=='string' ||
           [p.leading,p.separator,p.trailing].some(gap=>gap!==undefined && (typeof gap!=='string' || !/^\s+$/u.test(gap))) ||
           (p.subject!==undefined && !['female_lead','male_lead'].includes(p.subject)))return false;
        seen.add(p.key);return true;
      });
    });
  }
  function options(row){
    if(!row)return {};
    return {...(row.priority!==undefined?{priority:row.priority}:{}),
      ...(row.anchor===true && core().priority(row)==='anchor'?{anchor:true}:{}),
      ...(row.targetSlot!==undefined?{targetSlot:row.targetSlot}:{}),
      ...(row.replacements?{replacements:row.replacements.map(({from,to})=>({from,to}))}:{}),
      ...(row.patchedText!==undefined?{patchedText:row.patchedText}:{})};
  }
  function snapshot(list=[]){
    if(!valid(list))throw Error('writing.invalidSelection');
    return list.filter(row=>row.parts.length).map(row=>{
      const {id,edition,name,use,note}=row;
      return {id,edition,name,use,note,...options(row),
        parts:row.parts.map(({key,label,text,subject,separator,leading,trailing})=>({key,label,text,...(subject?{subject}:{}),
          ...(leading?{leading}:{}),...(trailing?{trailing}:{}),
          ...(separator!==undefined?{separator}:{})}))};
    });
  }
  function pins(rows){
    return rows.filter(core().isPin).map((row,i)=>{
      const body=core().pinText(row);
      if(!text(body))throw Error('writing.invalidSelection');
      return {row,body,placeholder:'[[QV_PIN:'+(i+1)+']]',targetSlot:row.targetSlot || 'auto'};
    });
  }
  function request(list){
    const rows=snapshot(list),items=pins(rows),ordered=pinVariants(items);
    let n=0;
    const references=rows.map(row=>{
      const {name:file,use,note}=row;
      if(core().isPin(row)){
        const {body,placeholder,targetSlot}=items[n++];
        const summary=core().pinSummary(body,maskText(note,ordered));
        return {file,use,note:'',priority:row.priority,placeholder,targetSlot,excerpts:[{location:targetSlot,text:summary}]};
      }
      return {file,use,note,...(core().priority(row)==='anchor'?{priority:'anchor'}:{}),
        excerpts:row.parts.map(p=>({location:p.label,text:p.text,...(p.subject?{subject:p.subject}:{})}))};
    });
    return maskReferences(references,ordered);
  }
  // Separate previously expanded passages before inspecting placeholders.
  // A literal marker inside an author's text is data, even on a later pass.
  function fragments(value,ordered){
    const found=ordered.filter(item=>value.includes(item.body));
    const markers=value.matchAll(marker);
    let token=markers.next().value;
    if(!found.length && !token)return [value];
    const parts=[];let start=0;
    while(start<value.length){
      let next=null,at=value.length;
      for(const item of found){
        const i=value.indexOf(item.body,start);
        if(i>=0 && i<at){next=item;at=i;}
      }
      // A short pin such as "1" must not split a returned marker. A longer
      // literal passage can itself contain a quoted marker and wins first.
      while(token && token.index<start)token=markers.next().value;
      const end=next?at+next.body.length:at;
      if(token && (token.index<at || token.index<end && token.index+token[0].length>end)){
        // Only expanded passages have a body. A raw token is still awaiting
        // expansion, even if the selected manuscript is a single digit.
        next={placeholder:token[0]};at=token.index;
      }
      if(!next)break;
      if(at>start)parts.push(value.slice(start,at));
      parts.push(next);start=at+(next.body ?? next.placeholder).length;
    }
    if(start<value.length)parts.push(value.slice(start));
    return parts;
  }
  const longest=items=>items.toSorted((a,b)=>b.body.length-a.body.length);
  const marker=/\[\[QV_PIN:\d+\]\]/g;
  const combine=(parts,expand)=>parts.map(part=>typeof part==='string'?part:part.body ?? expand(part.placeholder)).join('');
  // Textareas normalize newlines, instructions trim white space, and earlier
  // drafts can still contain the source before a rename or an accepted patch.
  function pinVariants(items){
    return longest(items.flatMap(({row,body,placeholder})=>{
      const seeds=new Set([body]),variants=new Set();
      if(row.patchedText!==undefined)seeds.add(core().pinSource(row));
      if(row.replacements?.length)seeds.add(core().pinSource({parts:row.parts}));
      for(const seed of seeds){
        const lf=seed.replace(/\r\n?/g,'\n');
        for(const value of new Set([seed,lf,lf.replace(/\n/g,'\r\n')])){
          variants.add(value).add(value.trimStart()).add(value.trimEnd()).add(value.trim());
        }
        variants.add(lf.replace(/\s+/gu,' ').trim());
      }
      return [...variants].filter(text).map(body=>({body,placeholder}));
    }));
  }
  function maskText(value,ordered){
    if(!ordered.length || !value)return value;
    return fragments(value,ordered).map(part=>typeof part==='string'?part:part.placeholder).join('');
  }
  // A note, a partial sample or an ordinary excerpt can contain a different
  // pin. Check the visible text too, preserving unrelated formatting.
  function maskReferences(refs,ordered){
    if(!ordered.length)return refs;
    const hide=value=>{
      if(typeof value!=='string')return value;
      const masked=maskText(value,ordered),visible=masked.replace(/\s+/gu,' ');
      if(visible===masked)return masked;
      const checked=maskText(visible,ordered);
      return checked===visible?masked:checked;
    };
    return refs.map(ref=>{
      if(!Array.isArray(ref?.excerpts))return ref;
      const copy={...ref};
      if(ref.file)copy.file=hide(ref.file);
      if(ref.note)copy.note=hide(ref.note);
      copy.excerpts=ref.excerpts.map(p=>{
        let text=hide(p.text);
        if(ref.placeholder && typeof text==='string')text=core().trimPinSummary(text);
        return {...p,text,...(!ref.placeholder && p.location?{location:hide(p.location)}:{})};
      });
      return copy;
    });
  }
  // A targeted revision cannot add a passage to another field. Keep both
  // the stored operation and its preview expanded, even if the marker is lost.
  function restoreEdits(operations,inputs){
    if(!inputs?.writingSelections?.length)return;
    const ordered=pinVariants(pins(snapshot(inputs.writingSelections)));
    if(!ordered.length)return;
    const values=v=>Array.isArray(v)?v:typeof v==='string'?[v]:[];
    for(const op of operations){
      if(op.kind!=='set')continue;
      // Each alternate greeting owns its own occurrences. Moving a token to
      // another item must not make up for an omission in the original item.
      const before=values(op.before),after=values(op.after),restored=after.slice();
      for(let i=0;i<Math.max(before.length,after.length);i++){
        const needed=new Map();
        for(const part of fragments(typeof before[i]==='string'?before[i]:'',ordered)){
          if(typeof part==='string' || part.body===undefined)continue;
          // The same token can stand for several spellings in one field.
          const slot=needed.get(part.placeholder) ?? {bodies:[],used:0};
          slot.bodies.push(part.body);needed.set(part.placeholder,slot);
        }
        const take=token=>{
          const slot=needed.get(token);
          if(!slot || slot.used>=slot.bodies.length)throw Error('writing.invalidSelection');
          return slot.bodies[slot.used++];
        };
        if(typeof after[i]!=='string'){
          if(needed.size)throw Error('writing.invalidSelection');
          continue;
        }
        let value=fragments(after[i],ordered).map(item=>typeof item==='string'?item:take(item.placeholder)).join('');
        for(const slot of needed.values()){
          if(slot.used===slot.bodies.length)continue;
          // Keep the existing single-passage fallback. Repeated passages
          // cannot be safely reconstructed at an arbitrary position.
          if(slot.bodies.length>1 || Array.isArray(op.before))throw Error('writing.invalidSelection');
          value=[value,slot.bodies[0]].filter(Boolean).join('\n\n');
        }
        restored[i]=value;
      }
      if(Array.isArray(op.after))op.after=restored;
      else if(typeof op.after==='string')op.after=restored[0];
    }
  }
  const protocolKeys=new Set(['writingReferences','pinnedVerbatim','modules','intent','language','page','selectedCast',
    'writeScope','lockedFields','lockedCardFields','lockedEntryIds','characterPass']);
  const routingKeys=new Set(['id','ids','stUid','uid','field','fields','cardFields','target','role','lockedFields',
    'lockedCardFields','kind','mode','position','updatedAt','createdAt','length','stage','source','task','intent','language',
    'status','priority','targetSlot','placeholder','use','action','activation','modules','page']);
  function maskPins(input,list){
    // A later task can see a previously expanded draft three times. Only
    // replace text in outgoing copies, never in the local revision or receipt.
    const raw=key=>Array.isArray(input[key]) && input[key].some(row=>Array.isArray(row?.parts));
    const selected=list?.length?list:input.writingSelections ??
      (raw('writingReferences')?input.writingReferences:raw('pinnedVerbatim')?input.pinnedVerbatim:[]);
    if(!Array.isArray(selected) || !selected.length || !selected.some(core().isPin))return input;
    const items=pins(snapshot(selected));
    if(!items.length)return input;
    const output={...input};
    if(!input.writingReferences && input.writingSelections?.length)output.writingReferences=request(selected);
    delete output.writingSelections;
    const ordered=pinVariants(items);
    // A continuation may carry an older, already serialized summary.
    for(const key of ['writingReferences','pinnedVerbatim']){
      if(Array.isArray(input[key]))output[key]=maskReferences(raw(key)?request(input[key]):input[key],ordered);
    }
    // Only a script beat can use a speaker as a cast ID or narrator token.
    // A name typed in place of an ID is still authored text.
    const speaker=value=>value==='narrator' || value==='旁白' ||
      Array.isArray(input.availableCharacters) && input.availableCharacters.some(card=>same(card?.id,value));
    function mask(value,key,beat=false){
      // Lists of field names and IDs are protocol data. A fields object,
      // however, carries authored values and needs the same protection.
      if(Array.isArray(value))return value.map(item=>mask(item,key,key==='beats'));
      if(value && typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>
        [k,beat && k==='speaker' && speaker(v)?v:mask(v,k)]));
      if(typeof value!=='string' || routingKeys.has(key) || /Ids?$/.test(key))return value;
      return maskText(value,ordered);
    }
    for(const key of Object.keys(output)){
      if(!protocolKeys.has(key))output[key]=mask(output[key],key);
    }
    return output;
  }
  function restorePins(plan,inputs=plan.creationInput,context={},appendFrom=0){
    const kind=plan.task?.slice(7);
    if(!['character','world'].includes(kind) || !inputs?.writingSelections?.length)return plan;
    const items=pins(snapshot(inputs.writingSelections));
    if(!items.length)return plan;
    const op=plan.operations.find(item=>item.kind==='add'),work=op.value;
    const both=inputs.modules?.includes('character') && inputs.modules.includes('world');
    const world=kind==='world',byToken=new Map(items.map(item=>[item.placeholder,item]));
    const destination=item=>!both || (item.targetSlot==='world:new-entry')===world;
    const ordered=longest(items);
    const allowed=(item,field)=>destination(item) && (world?field==='content':
      field==='description' || item.targetSlot==='auto' &&
        ['personality','scenario','first_mes','mes_example','creator_notes','alternate_greetings'].includes(field));
    const done=new Set(),pinnedEntries=new Map(),locked=new Set((plan.lockedEntryIds || []).map(root.TAStore.idKey));
    const entries=world?work.entries:[work],slots=[];
    for(const [position,row] of entries.entries()){
      const fields=world?root.NIJANAI.ENTRY_FIELDS:root.NIJANAI.CARD_FIELDS;
      for(const field of Object.keys(fields)){
        const value=row[field],array=Array.isArray(value);
        for(const [index,body] of (array?value:[value]).entries()){
          if(typeof body!=='string')continue;
          const slot={row,field,index,parts:fragments(body,ordered),array,protected:world?position<appendFrom || row.locked===true || locked.has(root.TAStore.idKey(row.id)):
            plan.lockedFields?.includes(field) || work.lockedFields?.includes(field)};
          slots.push(slot);
          for(const item of slot.parts)if(typeof item!=='string' && item.body!==undefined && allowed(item,field))done.add(item);
        }
      }
    }
    function pinEntry(entry,item){
      entry.locked=true;
      const renamed=item.row.replacements?.filter(r=>r.from && r.to.trim() && item.body.includes(r.to))
        .sort((a,b)=>b.from.length-a.from.length)[0];
      const hero=[context.created?.character?.name,context.previousDrafts?.character?.name,renamed?.to,
        context.reference?.card?.name].find(text);
      if(hero)entry.keys=[...new Set([hero,...(entry.keys || [])])];
      if(!locked.has(root.TAStore.idKey(entry.id))){
        locked.add(root.TAStore.idKey(entry.id));
        (plan.lockedEntryIds??=[]).push(entry.id);
      }
    }
    for(const slot of slots){
      if(slot.protected)continue;
      const {row,field,index,parts,array}=slot;
      // A single expansion pass preserves literal dollar signs and even other
      // placeholder-looking strings inside the author's own manuscript.
      const expanded=combine(parts,token=>{
        const item=byToken.get(token);
        if(!item || !allowed(item,field) || done.has(item))return '';
        done.add(item);
        if(world)pinnedEntries.set(row,item);
        return item.body;
      });
      if(array)row[field][index]=expanded;
      else row[field]=expanded;
    }
    for(const [entry,item] of pinnedEntries)pinEntry(entry,item);
    for(const item of items){
      if(!destination(item) || done.has(item))continue;
      if(!world){
        if(plan.lockedFields?.includes('description') || work.lockedFields?.includes('description'))throw Error('只读锁已开启');
        work.description=[work.description,item.body].filter(Boolean).join('\n\n');
      }else{
        const entry={id:root.TAStore.uid('lore'),comment:item.row.name,content:item.body,keys:[],secondaryKeys:[],
          enabled:true,constant:false,selective:false,position:'before_char',depth:4,order:100,outletName:''};
        pinEntry(entry,item);work.entries.push(entry);
      }
    }
    if(world)work.entries=work.entries.filter((entry,index)=>index<appendFrom || entry.locked===true || text(entry.content));
    const result=root.NIJANCreation.draftResult({...plan,result:undefined});
    root.NIJANAI.validate(plan.task,result,context);
    plan.result=result;
    plan.pinWarnings=pinWarnings(plan,inputs.writingSelections);
    return plan;
  }
  function pinWarnings(plan,list=plan.creationInput?.writingSelections || []){
    const mappings=list.filter(core().isPin).flatMap(row=>row.replacements || []);
    if(!mappings.length)return [];
    const hits=[],world=plan.task==='create:world',work=plan.operations.find(item=>item.kind==='add')?.value;
    if(!work)return [];
    for(const row of world?work.entries:[work]){
      for(const field of Object.keys(world?root.NIJANAI.ENTRY_FIELDS:root.NIJANAI.CARD_FIELDS)){
        const values=row[field];
        for(const [index,body] of (Array.isArray(values)?values:[values]).entries()){
          if(typeof body!=='string')continue;
          for(const hit of core().scanOldNames(body,mappings,100-hits.length)){
            hits.push({...hit,field,name:world?row.comment:work.name,...(world?{entryId:row.id}:{}),
              ...(Array.isArray(values)?{index}:{})});
          }
          if(hits.length>=100)return hits;
        }
      }
    }
    return hits;
  }
  // Retain exact separators between adjacent TXT passages. Never insert the
  // headings or unselected paragraphs that lie between two selected parts.
  function withParts(row,parts,doc){
    const next={...row,parts};
    if(next.patchedText!==undefined && (row.parts.length!==parts.length || parts.some((p,i)=>
        p.key!==row.parts[i].key || p.text!==row.parts[i].text)))delete next.patchedText;
    if(core().isPin(next) && doc)next.parts=core().pinParts(doc,parts);
    return next;
  }
  function select(doc,keys,prior,brief,matched){
    const roles=core().roleHints(doc,keys,brief || '');
    // Ownership was confirmed when the passage was chosen. A later instruction
    // may omit the role, but must not detach or reassign that passage.
    if(same(doc.id,prior?.id) && prior?.parts?.some(p=>p.subject)){
      const confirmed=matched ?? (doc.edition===prior.edition && core().matchesSelection(doc,prior.parts)
        ? new Map(prior.parts.map(p=>[p.key,p])) : core().matchingParts(doc,prior.parts));
      for(const [key,part] of confirmed)if(part.subject)roles.set(key,part.subject);
    }
    const current={id:doc.id,edition:doc.edition,name:doc.name,use:prior?.use || (doc.category==='style'?'style':'facts'),note:prior?.note || '',
      ...options(prior),parts:prior?.parts || []};
    if(doc.edition!==prior?.edition)delete current.patchedText;
    return withParts(current,core().select(doc,keys).map(p=>roles.has(p.key)?{...p,subject:roles.get(p.key)}:p),doc);
  }
  function reselect(doc,prior,brief){
    const matched=core().matchingParts(doc,prior.parts);
    return select(doc,[...matched.keys()],prior,brief,matched);
  }
  // File imports and in-app edits use the same optimistic update. An imported
  // backup might reuse an edition token, so compare the entire previous row.
  function updateDocuments(documents,changes){
    const store=root.TAStore,next=documents.slice(),changed=[];
    for(const {prior,doc,category} of changes){
      const live=prior && store.byId(next,prior.id);
      if(prior && (!live || !store.sameValue(live,{...prior,id:live.id})))throw Error('writing.stale');
      const row={...live,...doc,id:live?.id ?? store.uid('source'),edition:store.uid('edition')};
      const normalized=core().categoryOf(category);
      if(normalized)row.category=normalized;else delete row.category;
      if(!core().valid(row))throw Error('writing.invalidSelection');
      if(live)next[next.indexOf(live)]=row;
      else next.push(row);
      changed.push(row);
    }
    const scopes=changes.every(p=>p.prior)?changed.map(row=>['writingReferences',row.id]):undefined;
    return {next,changed,scopes};
  }
  function frozen(plan){return plan.creationInput?.writingSelections || [];}
  function edited(state,plan){
    if(plan && same(state.writingDraftId,plan.id) && state.writingDraftRevision===(plan.draftRevision??null)){
      state.writingSelectionEdited=!root.TAStore.sameValue(snapshot(state.writingSelections),frozen(plan));
    }
  }
  function attach(state,plan,keepWindow=false){
    state.writingDraftId=plan.id;
    state.writingDraftRevision=plan.draftRevision??null;
    if(keepWindow)edited(state,plan);
    else{state.writingSelections=snapshot(frozen(plan));state.writingSelectionEdited=false;}
  }
  // Return false only when adopting a newer revision would discard an author's pending choices.
  function reconcile(state,plan,previous){
    if(!same(state.writingDraftId,plan.id)){attach(state,plan);return true;}
    if(state.writingDraftRevision===(plan.draftRevision??null))return true;
    if(state.writingSelectionEdited && !root.TAStore.sameValue(snapshot(state.writingSelections),frozen(plan))){
      if(!same(previous?.id,plan.id) || previous.draftRevision!==state.writingDraftRevision ||
          !root.TAStore.sameValue(frozen(previous),frozen(plan)))return false;
      attach(state,plan,true);return true;
    }
    attach(state,plan);return true;
  }
  root.TAWritingSourceSession={valid,snapshot,request,select,reselect,updateDocuments,edited,attach,reconcile,
    maskPins,restorePins,restoreEdits,pinWarnings,withParts};
})(globalThis);
(function(root){
  if(!root.TAI18n)return;
  const languages=['zh','en','ja','ru','ko','th'];
  const phrases=[
    ["只读锁已开启","Read-only lock is on","読み取り専用に固定されています","Включён режим только для чтения","읽기 전용 잠금이 설정되었습니다","ล็อกให้อ่านอย่างเดียวอยู่"],
    ["批量上锁","Lock selected","選択項目をロック","Заблокировать выбранные","선택 항목 잠그기","ล็อกรายการที่เลือก"],
    ["批量解锁","Unlock selected","選択項目をロック解除","Разблокировать выбранные","선택 항목 잠금 해제","ปลดล็อกรายการที่เลือก"],
    ["普通参考","Standard reference","通常の参考資料","Обычный материал","일반 참고","อ้างอิงทั่วไป"],
    ["原文直插","Insert verbatim","原文をそのまま挿入","Вставить дословно","원문 그대로 삽입","แทรกต้นฉบับตามเดิม"],
    ["原文直插 · 局部校准","Insert with local edits","原文を部分調整して挿入","Вставить с точечными правками","부분 교정 후 원문 삽입","แทรกต้นฉบับพร้อมแก้เฉพาะจุด"],
    ["插入与优先级","Insertion and priority","挿入と優先度","Вставка и приоритет","삽입 및 우선순위","การแทรกและลำดับความสำคัญ"],
    ["换名后原文","Text after replacements","置換後の原文","Текст после замены","이름을 바꾼 원문","ต้นฉบับหลังเปลี่ยนคำ"],
    ["已确认的直插定稿","Approved text for insertion","挿入する確定稿","Текст, утверждённый для вставки","삽입할 최종 원고","ข้อความที่ยืนยันให้แทรก"],
    ["仍有旧名，请核对高亮处。","Old names remain. Check the highlights.","旧名が残っています。強調箇所を確認してください。","Прежние имена ещё встречаются. Проверьте выделенные места.","이전 이름이 남아 있습니다. 강조된 부분을 확인하세요.","ยังมีชื่อเดิมอยู่ โปรดตรวจส่วนที่ไฮไลต์"],
    ["自动选择位置","Automatic placement","挿入先を自動選択","Выбрать место автоматически","위치 자동 선택","เลือกตำแหน่งอัตโนมัติ"],
    ["角色卡描述","Character description","キャラクターの説明","Описание персонажа","캐릭터 설명","คำอธิบายตัวละคร"],
    ["世界书独立条目","Dedicated world-book entry","世界設定集の専用項目","Отдельная запись книги мира","세계관 책 전용 항목","รายการเฉพาะในสมุดโลก"],
    ["直插位置","Insert into","挿入先","Куда вставить","삽입 위치","ตำแหน่งแทรก"],
    ["旧名或旧词","Old name or term","旧名・置換前の語","Прежнее имя или слово","기존 이름 또는 단어","ชื่อหรือคำเดิม"],
    ["新名或新词","New name or term","新名・置換後の語","Новое имя или слово","새 이름 또는 단어","ชื่อหรือคำใหม่"],
    ["添加换名规则","Add replacement","置換ルールを追加","Добавить замену","치환 규칙 추가","เพิ่มกฎการแทนที่"],
    ["新作品的世界观、时代与身份","New setting, era and character role","新作の世界観、時代、人物の立場","Мир, эпоха и роль героя в новой истории","새 작품의 세계관, 시대, 인물 설정","โลก ยุคสมัย และบทบาทตัวละครของเรื่องใหม่"],
    ["生成局部逻辑校准补丁","Suggest local continuity edits","設定に合う部分修正を提案","Предложить точечные правки по логике мира","설정에 맞는 부분 교정 제안","เสนอการแก้ความสอดคล้องเฉพาะจุด"],
    ["请先填写新作品的设定。","Enter the new setting first.","先に新作の設定を入力してください。","Сначала опишите мир новой истории.","먼저 새 작품의 설정을 입력하세요.","โปรดกรอกฉากหลังของเรื่องใหม่ก่อน"],
    ["正在生成补丁…","Preparing local edits…","部分修正を作成中…","Подготовка правок…","부분 교정안 생성 중…","กำลังเตรียมรายการแก้ไข…"],
    ["没有可用的局部补丁。","No local edits are available.","適用できる部分修正はありません。","Нет доступных точечных правок.","적용할 부분 교정안이 없습니다.","ไม่มีรายการแก้เฉพาะจุดที่ใช้ได้"],
    ["仅采用勾选的补丁","Apply checked edits only","チェックした修正のみ適用","Применить только отмеченные правки","선택한 교정안만 적용","ใช้เฉพาะรายการแก้ไขที่เลือก"],
    ["直插后仍有旧名","Old names remain in the draft","挿入後も旧名が残っています","В черновике остались прежние имена","삽입 후에도 이전 이름이 남아 있습니다","ยังมีชื่อเดิมหลังแทรกข้อความ"],
    ["直插原文与锚点","Inserted text and anchor","挿入した原文と要点","Вставленный текст и ориентир","삽입한 원문과 핵심 단서","ข้อความที่แทรกและใจความสำคัญ"],
    ["仅向主模型发送摘要与占位符。","Only the summary and placeholder go to the drafting model.","執筆モデルには要約とプレースホルダーだけを送ります。","Модель для черновика получит только краткое содержание и метку.","초안 모델에는 요약과 자리표시자만 보냅니다.","โมเดลร่างงานจะได้รับเพียงสรุปและตัวแทนข้อความ"],
    ['新建档案','New reference','資料を作成','Создать материал','새 자료 만들기','สร้างเอกสาร'],
    ['编辑档案','Edit reference','資料を編集','Изменить материал','자료 편집','แก้ไขเอกสาร'],
    ['保存档案','Save reference','資料を保存','Сохранить материал','자료 저장','บันทึกเอกสาร'],
    ['档案标题','Reference title','資料名','Название материала','자료 제목','ชื่อเอกสาร'],
    ['档案分类','Reference category','資料の分類','Категория материала','자료 분류','หมวดหมู่เอกสาร'],
    ['按档案分类筛选','Filter by category','分類で絞り込む','Фильтр по категории','분류별 필터','กรองตามหมวดหมู่'],
    ['外貌档案','Appearance','外見の設定','Внешность','외모 설정','รูปลักษณ์'],
    ['性格底稿','Personality','性格の設定','Характер','성격 설정','บุคลิก'],
    ['文风规范','Style guide','文体の指針','Стиль письма','문체 지침','แนวทางการเขียน'],
    ['世界观铁律','World rules','世界の法則','Законы мира','세계관의 규칙','กฎของโลก'],
    ['硬锚点','Locked','固定','Закреплено','고정됨','ล็อกแล้ว'],
    ['锁定为高优先级硬锚点','Lock selected passages as high-priority constraints','選んだ箇所を最優先の制約として固定','Закрепить выбранные отрывки как приоритетные требования','선택한 부분을 최우선 제약 조건으로 고정','ล็อกข้อความที่เลือกเป็นข้อกำหนดสำคัญ'],
    ['JSON 正文','JSON content','JSON 本文','Содержимое JSON','JSON 본문','เนื้อหา JSON'],
    ['旧档案仅保存了片段。修改正文后将按纯文本重新分段。','This older reference only saved passages. Editing the body will split it into plain-text passages.','以前の資料には抜粋のみ保存されています。本文を編集するとプレーンテキストとして分割し直します。','В старом материале сохранены только отрывки. При изменении текста он будет заново разбит на фрагменты как обычный текст.','이전 자료에는 발췌문만 저장되어 있습니다. 본문을 수정하면 일반 텍스트로 다시 나뉩니다.','เอกสารเก่าบันทึกไว้เฉพาะข้อความบางส่วน เมื่อแก้ไขเนื้อหา ระบบจะแบ่งข้อความใหม่เป็นข้อความธรรมดา'],
  ];
  const rows={
    pinHelp:["换名在本机完成。建卡、建书时只发送至多 200 字的摘要与占位符，收到草稿后在本机插入原文。","Names are replaced on this device. Card and book requests use a summary of up to 200 characters and a placeholder. The full text is inserted locally when the draft arrives.","置換は端末内で行います。カードや世界設定集の作成時は最大200文字の要約とプレースホルダーを送り、草稿の受信後に端末内で原文を挿入します。","Замены выполняются на устройстве. Для создания карточки или книги отправятся краткое содержание до 200 знаков и метка. Исходный текст вставляется на устройстве после получения черновика.","이름은 기기에서 바꿉니다. 카드나 세계관 책을 만들 때는 200자 이내의 요약과 자리표시자만 보내며 초안을 받으면 기기에서 원문을 삽입합니다.","เปลี่ยนชื่อบนอุปกรณ์นี้ เมื่อสร้างการ์ดหรือสมุดโลก จะส่งสรุปไม่เกิน 200 ตัวอักษรพร้อมตัวแทนข้อความ แล้วแทรกต้นฉบับบนอุปกรณ์หลังได้รับฉบับร่าง"],
    patchHelp:["生成补丁会将换名后的所选原文和新设定发给本次模型。你可以逐条核对并勾选。","Requesting edits sends the selected text after replacements and the new setting to this model. Review and choose each edit.","修正案の生成時に、置換後の選択箇所と新設定を今回のモデルに送ります。提案ごとに確認して選択できます。","Для правок выбранная модель получит отрывки после замены и новое описание мира. Просмотрите и отметьте нужные предложения.","교정안을 요청하면 치환한 선택 원문과 새 설정을 이번 모델에 보냅니다. 제안을 하나씩 확인하고 선택하세요.","การขอรายการแก้ไขจะส่งข้อความที่เลือกหลังแทนคำและฉากหลังใหม่ให้โมเดลนี้ ตรวจและเลือกได้ทีละข้อ"],
    patchOmitted:["有 {count} 处引文无法唯一定位、互相重叠或超出局部修改范围，已跳过。","Skipped {count} edits with ambiguous, overlapping or oversized quotations.","引用の位置が不明確、重複、または修正範囲が広すぎるため、{count} 件を除外しました。","Пропущено правок из-за неоднозначных, пересекающихся или слишком длинных цитат – {count}.","위치가 모호하거나 겹치거나 범위가 너무 넓은 교정안 {count}개를 건너뛰었습니다.","ข้าม {count} รายการที่ระบุตำแหน่งไม่ได้แน่ชัด ซ้อนกัน หรือยาวเกินขอบเขต"],
    badPatches:["补丁格式无效或原文已变化，请重新生成。","The edits are invalid or the source has changed. Request edits again.","修正案が無効か原文が変更されました。もう一度生成してください。","Формат правок неверен или исходный текст изменился. Запросите правки ещё раз.","교정안 형식이 올바르지 않거나 원문이 변경되었습니다. 다시 생성하세요.","รูปแบบรายการแก้ไขไม่ถูกต้องหรือต้นฉบับเปลี่ยนแล้ว โปรดขอใหม่"],
    titleRequired:['请填写不含斜杠的档案标题，最长 255 个字符。','Enter a title of up to 255 characters without slashes.','スラッシュを含まない 255 文字以内の資料名を入力してください。','Укажите название длиной до 255 символов без косых черт.','슬래시 없이 255자 이내로 자료 제목을 입력하세요.','ตั้งชื่อไม่เกิน 255 ตัวอักษรโดยไม่ใช้เครื่องหมายทับ'],
    outsideFilter:['其他分类中另有 {count} 个已选片段，会一起发送。','{count} selected passages from other categories will also be sent.','他の分類で選択した {count} 件も送信されます。','Также будут отправлены выбранные отрывки из других категорий ({count}).','다른 분류에서 선택한 {count}개도 함께 전송됩니다.','ระบบจะส่งข้อความที่เลือกไว้อีก {count} ส่วนจากหมวดหมู่อื่นด้วย'],
    editDraftSources:['为这份草稿选择资料','Choose references for this draft','この草稿の資料を選ぶ','Выбрать материалы для черновика','이 초안의 자료 선택','เลือกเอกสารสำหรับฉบับร่างนี้'],
    editingFor:['正在为「{name}」选择资料。','Selecting references for “{name}”.','「{name}」の資料を選択中。','Выбор материалов для «{name}».','“{name}” 초안에 사용할 자료를 선택합니다.','กำลังเลือกเอกสารสำหรับ “{name}”'],
    reviseFrom:['参照片段「{source}」，检查草稿中的「{draft}」。{note}','Use the source “{source}” to revise “{draft}” in the draft. {note}','資料の「{source}」に照らして草稿の「{draft}」を確認。{note}','Сверь фразу «{draft}» с цитатой «{source}». {note}','참고 원문 “{source}”에 맞춰 초안의 “{draft}”를 점검하세요. {note}','เทียบ “{draft}” ในฉบับร่างกับต้นฉบับ “{source}” {note}'],
    female_lead:['女主','Female lead','女性主人公','Главная героиня','여주인공','ตัวเอกหญิง'],
    male_lead:['男主','Male lead','男性主人公','Главный герой','남주인공','ตัวเอกชาย'],
    tooMuch:['本轮参考和稿件超过请求上限。请减少勾选的片段再试。','The selected passages and draft exceed the request limit. Choose fewer passages.','資料と草稿が上限を超えています。選択箇所を減らしてください。','Объём материалов и черновика превышает лимит. Выберите меньше отрывков.','자료와 초안의 크기가 한도를 넘습니다. 선택한 부분을 줄이세요.','เอกสารกับฉบับร่างยาวเกินกำหนด โปรดเลือกให้น้อยลง'],
    reviewReady:['已核对草稿，可查看下方原文对照。','Check complete. The passages are shown with the draft.','照合しました。草稿の下で原文を確認できます。','Сверка завершена. Цитаты показаны под черновиком.','대조했습니다. 초안 아래에서 원문을 확인하세요.','ตรวจเสร็จแล้ว ดูข้อความเทียบกันใต้ฉบับร่าง'],
    title:['写卡参考资料','Writing references','執筆用の参考資料','Материалы для написания','창작 참고 자료','เอกสารอ้างอิงสำหรับเขียน'],
    selected:['写卡参考资料 · 已选 {count} 段','Writing references · {count} selected','執筆資料 · {count} 件選択','Материалы · выбрано {count}','참고 자료 · {count}개 선택','เอกสารอ้างอิง · เลือก {count} ส่วน'],
    help:['可拖入 TXT、MD 或 JSON。只发送已勾选的片段，锁定后要求模型优先遵守。','Drop TXT, MD or JSON files here. Only checked passages are sent. Lock them to give them priority.','TXT・MD・JSON を追加できます。選択した箇所だけを送信し、固定した箇所を優先します。','Перетащите TXT, MD или JSON. Отправляются только отмеченные отрывки. Закреплённые имеют приоритет.','TXT, MD 또는 JSON 파일을 놓으세요. 선택한 부분만 전송하며 고정한 부분을 우선합니다.','วางไฟล์ TXT, MD หรือ JSON ส่งเฉพาะข้อความที่เลือกและให้ความสำคัญกับส่วนที่ล็อกไว้'],
    import:['导入参考文件','Import references','参考資料を読み込む','Добавить файлы','참고 파일 가져오기','นำเข้าไฟล์อ้างอิง'],
    recommend:['按要求选取','Select for my brief','依頼に合わせて選ぶ','Подобрать по заданию','요구에 맞춰 선택','เลือกตามโจทย์'],
    keep:['保存到参考资料','Save references','参考資料に保存','Сохранить материалы','참고 자료 저장','บันทึกเอกสารอ้างอิง'],
    decode:['文本编码','Text encoding','文字コード','Кодировка','문자 인코딩','การเข้ารหัสข้อความ'],
    auto:['自动识别','Auto-detect','自動判定','Автоматически','자동 감지','ตรวจหาอัตโนมัติ'],
    previewCount:['共 {count} 个片段 · 原文预览','{count} passages · Preview','全 {count} 件 · プレビュー','Отрывков: {count} · Предпросмотр','총 {count}개 · 미리보기','ทั้งหมด {count} ส่วน · ตัวอย่าง'],
    saved:['已保存 {count} 份资料，可选择本轮要用的片段。','Saved {count} files. Select the passages for this request.','{count} 件保存しました。使う箇所を選んでください。','Сохранено файлов: {count}. Отметьте нужные отрывки.','자료 {count}개를 저장했습니다. 사용할 부분을 선택하세요.','บันทึกแล้ว {count} ไฟล์ เลือกส่วนที่จะใช้ในรอบนี้'],
    needBrief:['先写下本次创作要求。','Enter a writing brief first.','先に今回の依頼を書いてください。','Сначала опишите задачу.','먼저 창작 요구를 입력하세요.','เขียนโจทย์ก่อนเลือก'],
    picked:['已按要求选取 {count} 个片段，可继续调整。','Selected {count} passages for your brief. You can adjust them.','依頼に沿って {count} 件選びました。変更できます。','По заданию выбрано отрывков: {count}. Выбор можно изменить.','요구에 맞는 {count}개를 선택했습니다. 변경할 수 있어요.','เลือก {count} ส่วนตามโจทย์แล้ว ปรับได้ตามต้องการ'],
    noMatches:['没有找到明确匹配的片段。可展开文件手动选择。','No clear matches. Open a file to select passages.','一致する箇所が見つかりません。ファイルを開いて選べます。','Явных совпадений нет. Откройте файл и выберите отрывки.','일치하는 부분이 없습니다. 파일에서 직접 선택하세요.','ไม่พบส่วนที่ตรงชัดเจน เปิดไฟล์เพื่อเลือกเอง'],
    count:['已选 {count} 段','{count} selected','{count} 件選択','Выбрано: {count}','{count}개 선택','เลือก {count} ส่วน'],
    use:['参考方式','Use as','資料の用途','Назначение','참고 방식','วิธีใช้อ้างอิง'],
    facts:['严格遵循设定','Established facts','確定設定を守る','Факты канона','설정 엄수','ยึดตามข้อเท็จจริง'],
    style:['只参考文风','Style sample only','文体のみ参照','Только образец стиля','문체만 참고','อ้างอิงเฉพาะสำนวน'],
    note:['用途说明（可选）','Instructions for this source (optional)','用途の補足（任意）','Указание для источника (необязательно)','용도 설명 (선택)','คำกำกับเอกสาร (ไม่บังคับ)'],
    update:['更新文件','Update file','ファイルを更新','Обновить файл','파일 업데이트','อัปเดตไฟล์'],
    delete:['从可复用资料中删除「{name}」？已有草稿仍保有选中过的原文。','Remove “{name}” from reusable references? Drafts keep their selected passages.','「{name}」を資料から削除しますか？草稿には選択した原文が残ります。','Удалить «{name}» из материалов? Выбранные цитаты останутся в черновиках.','참고 자료에서 “{name}”을 삭제할까요? 초안에는 선택한 원문이 남습니다.','ลบ “{name}” จากคลังอ้างอิงไหม ส่วนที่เลือกไว้ยังอยู่ในฉบับร่าง'],
    archived:['此文件已移除，本稿仍使用上次选中的原文。','This file was removed. The draft keeps its selected text.','削除された資料の選択済み原文です。','Файл удалён. В черновике сохранены выбранные цитаты.','삭제된 파일입니다. 선택한 원문을 유지합니다.','ไฟล์ถูกลบแล้ว ฉบับร่างยังใช้ข้อความเดิม'],
    changed:['文件已有新版，本稿仍使用原先选中的片段。','A newer file is available. This draft still uses its original passages.','資料に新版があります。草稿には以前選んだ原文を使用中です。','Есть новая версия. Черновик использует прежние отрывки.','새 파일이 있습니다. 현재 초안은 기존 부분을 사용합니다.','มีไฟล์รุ่นใหม่ ฉบับร่างยังใช้ข้อความที่เคยเลือก'],
    adoptVersion:['改用新版对应片段','Use matching passages from new file','新版の対応箇所を使う','Выбрать соответствующие места новой версии','새 버전의 해당 부분 사용','ใช้ส่วนที่ตรงกันจากไฟล์ใหม่'],
    updated:['已切换新版，保留 {count} 个对应片段。请核对选择。','Updated the selection to {count} matching passages. Review the text.','新版の {count} 箇所に更新しました。内容を確認してください。','В новой версии найдено отрывков: {count}. Проверьте выбор.','새 버전의 {count}개로 변경했습니다. 선택을 확인하세요.','เลือกส่วนที่ตรงกัน {count} ส่วนจากรุ่นใหม่ โปรดตรวจสอบ'],
    unmatched:['新版保留了 {count} 个片段。另有 {missing} 个片段无法确认对应关系，已取消勾选，请手动核对。',
      'Kept {count} passages in the new edition. Left {missing} uncertain matches unchecked. Please review them.',
      '新版で {count} 件を保持しました。対応を確認できない {missing} 件は選択を解除しました。手動で確認してください。',
      'В новой версии сохранено отрывков: {count}. Для {missing} отрывков соответствие не подтверждено, поэтому выбор снят. Проверьте их вручную.',
      '새 버전에서 {count}개를 유지했습니다. 일치 여부가 불분명한 {missing}개는 선택을 해제했습니다. 직접 확인해 주세요.',
      'เก็บข้อความที่ตรงกันในฉบับใหม่ไว้ {count} ส่วน ยกเลิกการเลือกอีก {missing} ส่วนที่ยืนยันไม่ได้ โปรดตรวจสอบด้วยตนเอง'],
    clearFile:['取消选用这份文件','Clear this selection','この資料の選択を解除','Снять выбор файла','이 파일 선택 해제','ยกเลิกเลือกไฟล์นี้'],
    find:['查找字段或原文','Find a field or passage','項目や原文を検索','Найти поле или текст','필드 또는 원문 검색','ค้นหาช่องหรือข้อความ'],
    noParts:['没有匹配的片段','No matching passages','一致する箇所なし','Нет подходящих отрывков','일치하는 부분 없음','ไม่พบส่วนที่ตรงกัน'],
    fileType:['请选择 TXT、MD 或 JSON 文件。','Choose a TXT, MD or JSON file.','TXT、MD または JSON を選んでください。','Выберите файл TXT, MD или JSON.','TXT, MD 또는 JSON 파일을 선택하세요.','เลือกไฟล์ TXT, MD หรือ JSON'],
    encoding:['无法用所选编码读取文字。请切换编码后查看预览。','This encoding could not read the file. Change it and check the preview.','文字コードを切り替えて確認してください。','Смените кодировку и проверьте текст.','인코딩을 변경한 뒤 미리보기를 확인하세요.','ลองเปลี่ยนการเข้ารหัสและตรวจตัวอย่าง'],
    json:['JSON 结构不完整或有歧义。请检查文件。','Check the JSON structure for invalid or ambiguous fields.','JSON の構造を確認してください。','Проверьте структуру JSON.','JSON 구조를 확인하세요.','ตรวจสอบโครงสร้าง JSON'],
    empty:['这份文件没有可选取的文字。','This file has no selectable text.','選べる本文がありません。','В файле нет текста для выбора.','선택할 텍스트가 없습니다.','ไฟล์ไม่มีข้อความให้เลือก'],
    limit:['文件或字段过多，请拆分后导入（每份最多 2 MiB、4096 段）。','Split large files before import (2 MiB and 4,096 passages per file).','分割して読み込んでください（各 2 MiB、4096 箇所まで）。','Разделите файл (лимит 2 МиБ и 4096 отрывков).','파일을 나누세요 (파일당 2 MiB, 4096개 부분).','โปรดแบ่งไฟล์ (ไม่เกิน 2 MiB และ 4096 ส่วนต่อไฟล์)'],
    stale:['参考资料已在其他操作中更新，请重新打开。','This reference changed. Reopen it before updating.','資料が変更されました。開き直してください。','Источник изменился. Откройте его заново.','자료가 변경됐습니다. 다시 여세요.','เอกสารเปลี่ยนแปลงแล้ว โปรดเปิดใหม่'],
    invalidSelection:['所选参考片段无法读取，请重新选择。','The saved selection is unreadable. Select the passages again.','保存された選択を読み取れません。選び直してください。','Не удалось прочитать выбор. Укажите отрывки заново.','저장된 선택을 읽을 수 없습니다. 다시 선택하세요.','อ่านส่วนที่เลือกไม่ได้ โปรดเลือกใหม่'],
    sentSources:['本稿采用的参考原文','Reference passages sent for this draft','この草稿に添付した原文','Материалы, переданные для черновика','초안에 보낸 참고 원문','ข้อความอ้างอิงที่ส่งให้ฉบับร่างนี้'],
    review:['核对草稿与参考资料','Check draft against references','草稿と参考資料を照合','Сверить черновик с источниками','초안과 참고 자료 대조','เทียบฉบับร่างกับเอกสารอ้างอิง'],
    badEvidence:['模型未给出能同时在参考资料和草稿中核实的原文。','The model did not supply verifiable quotations from both the draft and its sources.','資料と草稿の両方で引用を確認できません。','Не удалось подтвердить цитаты из источника и черновика.','원문과 초안 양쪽에서 인용을 확인할 수 없습니다.','ตรวจสอบข้อความอ้างอิงทั้งสองฝั่งไม่ได้'],
    omitted:['有 {count} 项引文未通过核对，已略过。','Skipped {count} findings with unverifiable citations.','照合できない引用 {count} 件を除外しました。','Пропущено замечаний без подтверждённых цитат: {count}.','확인할 수 없는 인용 {count}개를 제외했습니다.','ข้าม {count} ข้อที่ตรวจสอบคำอ้างอิงไม่ได้'],
    noDifferences:['本次核对没有返回有依据的差异。','This check returned no supported differences.','根拠のある相違点は報告されませんでした。','Подтверждённых расхождений не найдено.','근거가 있는 차이가 보고되지 않았습니다.','รอบนี้ไม่พบข้อแตกต่างที่มีหลักฐาน'],
    useFinding:['带入定向改稿','Use in targeted revision','部分修正に使う','Передать в правку поля','필드 수정에 사용','ใช้ในการแก้เฉพาะช่อง'],
    conflictTitle:['这份草稿在另一个窗口更新了','This draft changed in another window','別のウィンドウで草稿が更新されました','Черновик изменён в другом окне','다른 창에서 초안이 변경되었습니다','ฉบับร่างนี้ถูกแก้ไขในหน้าต่างอื่น'],
    conflictDetail:['本窗还有尚未采用的参考选取。可展开对照，再选择本次使用哪一份。','This window has unsaved reference choices. Compare the passages and choose which set to use.','このウィンドウには未採用の選択があります。引用を比較して使う方を選んでください。','В этом окне остался свой выбор материалов. Сравните отрывки и выберите нужные.','이 창에 아직 반영하지 않은 선택이 있습니다. 발췌문을 비교하고 사용할 쪽을 고르세요.','หน้าต่างนี้มีรายการที่เลือกค้างไว้ เปิดเปรียบเทียบข้อความแล้วเลือกชุดที่จะใช้'],
    savedSources:['使用草稿已存的选取','Use saved draft selections','草稿に保存した選択を使用','Использовать сохранённый выбор','초안에 저장한 선택 사용','ใช้รายการที่บันทึกกับฉบับร่าง'],
    windowSources:['保留本窗的选取','Keep this window’s selections','このウィンドウの選択を保持','Оставить выбор этого окна','이 창의 선택 유지','เก็บรายการที่เลือกในหน้าต่างนี้'],
    noSources:['未选取参考片段','No passages selected','選択した引用はありません','Отрывки не выбраны','선택한 발췌문 없음','ยังไม่ได้เลือกข้อความอ้างอิง'],
    checkedSources:['核对时使用的参考原文','Passages used for this check','照合に使った引用','Источники этой сверки','이번 대조에 사용한 원문','ข้อความที่ใช้ตรวจครั้งนี้'],
    selectToCheck:['请在写卡参考资料中勾选要核对的原文。','Choose passages in Writing references to check this draft.','執筆資料で照合する引用を選んでください。','Выберите в материалах отрывки для сверки.','창작 참고 자료에서 대조할 원문을 선택하세요.','เลือกข้อความในเอกสารอ้างอิงที่จะใช้ตรวจร่างนี้'],
    useReportSources:['采用核对时的选取','Use the checked passages','照合時の選択を使用','Использовать отрывки из сверки','대조할 때의 선택 사용','ใช้รายการที่เลือกตอนตรวจ'],
    reportSelectionTitle:['这条建议对应另一份参考选取','This finding uses different passages','この指摘は別の引用に基づいています','Замечание относится к другим отрывкам','이 제안은 다른 발췌문에 근거합니다','ข้อเสนอนี้อ้างถึงข้อความอีกชุด'],
    reportSelectionHelp:['展开两份选取后，可以采用核对时的原文继续改稿。取消会保留本窗选取。','Compare the selections, then use the passages behind this finding to revise. Cancel to keep your current choices.','選択を比較して、指摘の根拠となった引用を修正に使えます。キャンセルすると現在の選択を保持します。','Сравните выборки и используйте материалы сверки для правки. Отмена сохранит текущий выбор.','선택을 비교한 뒤 제안의 근거가 된 원문으로 수정할 수 있습니다. 취소하면 현재 선택을 유지합니다.','เปรียบเทียบทั้งสองชุด แล้วใช้ข้อความที่รองรับข้อเสนอเพื่อแก้ไข กดยกเลิกเพื่อเก็บรายการที่เลือกอยู่'],
    reviewOutdated:['草稿正文或参考原文已有改动，请重新核对。','The draft or its references changed. Run the check again.','草稿または資料が変更されました。もう一度照合してください。','Черновик или источники изменились. Повторите сверку.','초안 또는 참고 원문이 달라졌습니다. 다시 대조하세요.','ฉบับร่างหรือข้อความอ้างอิงเปลี่ยนแล้ว โปรดตรวจอีกครั้ง'],
    reviewNotSaved:['核对结果仅保存在本窗，请重试保存。','The check is available in this window. Retry saving it.','照合結果はこのウィンドウ内にあります。保存を再試行してください。','Результат сверки доступен в этом окне. Повторите сохранение.','대조 결과는 이 창에 있습니다. 다시 저장하세요.','ผลตรวจอยู่ในหน้าต่างนี้ โปรดลองบันทึกอีกครั้ง'],
    saveReview:['重试保存核对结果','Retry saving the check','照合結果の保存を再試行','Повторить сохранение сверки','대조 결과 다시 저장','ลองบันทึกผลตรวจอีกครั้ง'],
  };
  const translated=values=>Object.fromEntries(languages.map((lang,i)=>[lang,values[i]]));
  root.TAI18n.add(Object.fromEntries(phrases.map(values=>[values[0],translated(values)])),
    Object.fromEntries(Object.entries(rows).map(([key,values])=>['writing.'+key,translated(values)])));
})(globalThis);
/* Evidence addresses refer to the exact excerpts and draft fields in this request. */
(function(root){
  'use strict';
  const tr=k=>root.TAUI.t(k);
  const fields=['name','description','personality','scenario','first_mes','alternate_greetings','mes_example','system_prompt','post_history_instructions','creator_notes'];
  const prompt=[
    '【本次任务：草稿与参考源一致性核对（source-review）】',
    '核对 fields 中的角色草稿与 writingReferences 中明确选取的片段。',
    '【核对与边界要求】',
    '- facts 核对角色归属和设定；style 仅检查语气节奏，不把其中人物或事件当事实。',
    '- 遵守每个片段所属文件的用途与作者 note；只列有两处原文支持的差异。',
    '【输出 JSON 契约】',
    '只返回：{"findings":[{"source":0,"excerpt":0,"sourceQuote":"参考片段中连续原文","field":"description","draftQuote":"草稿该栏位中连续原文","note":"解释差异与修改建议"}]}',
    '没有差异时返回空 findings。',
  ].join('\n');
  function context(card,selections){
    const values={};
    for(const field of fields){
      if(typeof card[field]==='string')values[field]=card[field];
      else if(Array.isArray(card[field]))values[field]=card[field].filter(v=>typeof v==='string');
    }
    // Source review sends this context directly, without separate selections.
    const session=root.TAWritingSourceSession;
    return session.maskPins({fields:values,writingReferences:session.request(selections)},selections);
  }
  function validate(raw,input){
    if(!Array.isArray(raw.findings))throw Error('writing.badEvidence');
    const findings=[],seen=new Set();
    const {matchQuote}=root.NIJANAI;
    for(const item of raw.findings){
      const src=Number.isSafeInteger(item?.source) && input.writingReferences[item.source];
      const excerpt=src && Number.isSafeInteger(item.excerpt) && src.excerpts[item.excerpt];
      const field=fields.includes(item?.field) && input.fields[item.field];
      if(!excerpt || !field || ![item.sourceQuote,item.draftQuote,item.note].every(x=>typeof x==='string' && x.trim()))continue;
      const source=matchQuote(excerpt.text,item.sourceQuote);
      if(!source)continue;
      let draft;
      for(const value of Array.isArray(field)?field:[field]){
        draft=matchQuote(value,item.draftQuote);
        if(draft)break;
      }
      if(!draft)continue;
      // A reused finding must quote actual manuscript text, including its original punctuation.
      const sourceQuote=source.text,draftQuote=draft.text;
      const key=JSON.stringify([item.source,item.excerpt,item.field,sourceQuote,draftQuote]);
      if(seen.has(key))continue;
      seen.add(key);
      findings.push({source:item.source,excerpt:item.excerpt,field:item.field,sourceQuote,draftQuote,note:item.note});
    }
    if(raw.findings.length && !findings.length)throw Error('writing.badEvidence');
    return {findings,omitted:raw.findings.length-findings.length};
  }
  // A freshness marker covers the full supplied wording. Readback also rechecks both quotations.
  function stamp(input){
    const bytes=new TextEncoder().encode(JSON.stringify(input));
    return bytes.length+':'+root.TAPng.crc32(bytes);
  }
  function forPlan(plan){
    const card=plan.operations.find(op=>op.kind==='add' && op.path[0]==='characters')?.value;
    const report=plan.writingReport;
    if(!report || report.stale || !card)return {stale:true};
    const selections=report.writingSelections??plan.creationInput?.writingSelections;
    if(!root.TAWritingSourceSession.valid(selections) || !selections.length)return {stale:true};
    const input=context(card,selections);
    if(report.stamp!==stamp(input) || !Number.isSafeInteger(report.omitted) || report.omitted<0)return {stale:true};
    try{
      const clean=validate(report,input);
      if(!clean.omitted)return {stamp:report.stamp,findings:clean.findings,omitted:report.omitted,
        ...(report.writingSelections?{writingSelections:root.TAWritingSourceSession.snapshot(selections)}:{})};
    }catch{/* An older or invalid report must not block access to the manuscript. */}
    return {stale:true};
  }
  function afterRevision(previous,next){
    const report=forPlan(previous);
    if(report.stale)return report;
    const checked=report.writingSelections || previous.creationInput.writingSelections;
    const received=next.creationInput?.writingSelections || [];
    if(!root.TAStore.sameValue(root.TAWritingSourceSession.request(checked),root.TAWritingSourceSession.request(received)))return {stale:true};
    // These excerpts now belong to the revision itself; a second copy is unnecessary.
    const {writingSelections:_sources,...result}=report;
    return forPlan({...next,writingReport:result});
  }
  function mount(host,plan,busy,check,revise,retry){
    const selections=plan.creationInput?.writingSelections;
    const card=plan.operations.find(op=>op.kind==='add' && op.path[0]==='characters')?.value;
    const node=(tag,content,authored=false)=>{
      const el=document.createElement(tag);if(content!=null)el.textContent=content;if(authored)el.dataset.noTranslate='';return el;
    };
    const session=root.TAWritingSourceSession,core=root.TAWritingReferences;
    function evidence(sources,key,attribute){
      const details=node('details');details.className='writing-evidence';details.dataset[attribute]='';
      const pinned=sources.some(core.isPin);
      const sent=pinned?session.request(sources):null;
      details.append(node('summary',tr(pinned?'直插原文与锚点':key)));
      for(const [i,source] of sources.filter(row=>row.parts.length).entries()){
        details.append(node('strong',source.name,true),node('small',tr('writing.'+source.use)));
        if(source.note)details.append(node('p',source.note,true));
        if(core.isPin(source)){
          const body=core.pinText(source);
          details.append(node('small',tr('仅向主模型发送摘要与占位符。')),node('blockquote',sent[i].excerpts[0].text,true),
            node('strong',tr(source.patchedText===undefined?'换名后原文':'已确认的直插定稿')),node('blockquote',body,true));
          continue;
        }
        for(const p of source.parts)details.append(node('small',(p.subject?tr('writing.'+p.subject)+' · ':'')+p.label,true),node('blockquote',p.text,true));
      }
      return details;
    }
    if(selections?.length){
      const warnings=session.pinWarnings(plan,selections);
      if(warnings.length){
        const banner=node('details'),work=plan.operations.find(op=>op.kind==='add').value;
        banner.dataset.writingResidue='';banner.className='writing-evidence';
        banner.setAttribute('role','status');
        banner.append(node('summary',tr('直插后仍有旧名')+' · '+warnings.length+(warnings.length===100?'+':'')));
        for(const hit of warnings){
          const row=hit.entryId==null?work:root.TAStore.byId(work.entries,hit.entryId);
          const value=hit.index==null?row[hit.field]:row[hit.field][hit.index];
          const sample=node('blockquote','',true);
          sample.append(value.slice(Math.max(0,hit.start-30),hit.start),node('mark',hit.from,true),value.slice(hit.end,hit.end+30));
          const labels=hit.entryId==null?root.NIJANAI.CARD_FIELDS:root.NIJANAI.ENTRY_FIELDS;
          banner.append(node('small',hit.name+' · '+tr(labels[hit.field])+' · '+(hit.start+1),true),sample);
        }
        host.append(banner);
      }
      host.append(evidence(selections,'writing.sentSources','writingDraftSources'));
    }
    if(!card || plan.operations.some(op=>op.applied))return;
    const button=node('button',tr('writing.review'));button.type='button';button.className='btn btn-small';
    button.dataset.writingReview='';button.disabled=busy;button.onclick=()=>check(plan);host.append(button);
    if(!plan.writingReport)return;
    const report=forPlan(plan);
    if(report.stale){host.append(node('p',tr('writing.reviewOutdated')));return;}
    const result=node('section');result.dataset.writingReport='';result.className='writing-evidence';
    const checkedSources=report.writingSelections || selections;
    if(report.writingSelections)result.append(evidence(checkedSources,'writing.checkedSources','writingReportSources'));
    if(plan.writingReportUnsaved){
      result.append(node('p',tr('writing.reviewNotSaved')));
      const save=node('button',tr('writing.saveReview'));save.type='button';save.className='btn btn-small';
      save.disabled=busy;save.dataset.writingRetryReview='';save.onclick=()=>{save.disabled=true;void retry(plan);};result.append(save);
    }
    if(report.omitted)result.append(node('p',root.TAUI.t('writing.omitted',{count:report.omitted})));
    if(!report.findings.length)result.append(node('p',tr('writing.noDifferences')));
    for(const item of report.findings){
      const source=checkedSources[item.source],part=source?.parts[item.excerpt];
      if(!part)continue;
      const article=node('article');article.className='paper writing-finding';
      article.append(node('strong',source.name+' · '+part.label,true),node('blockquote',item.sourceQuote,true),
        node('strong',tr(root.NIJANAI.CARD_FIELDS[item.field])),node('blockquote',item.draftQuote,true),node('p',item.note,true));
      const use=node('button',tr('writing.useFinding'));use.type='button';use.className='btn btn-small';use.disabled=busy;
      use.dataset.writingUseFinding='';use.onclick=()=>revise(item);article.append(use);result.append(article);
    }
    host.append(result);
  }
  root.TAWritingSourceReview={context,validate,stamp,forPlan,afterRevision,prompt,mount};
})(globalThis);
(function(root){
  'use strict';
  const transient=new WeakMap(), pageSize=28;
  const ui=()=>root.TAUI, tr=(key,vars)=>ui().t(key,vars), core=()=>root.TAWritingReferences;
  const same=(a,b)=>root.TAStore.sameId(a,b);
  const categories={appearance:'外貌档案',personality:'性格底稿',style:'文风规范',world:'世界观铁律',other:'其他'};
  function categoryPicker(value,all=false){
    const select=el('select');
    select.add(new Option(tr(all?'全部':'未分类'),''));
    for(const [key,label] of Object.entries(categories))select.add(new Option(tr(label),key));
    select.value=core().categoryOf(value) || '';
    return select;
  }
  function el(tag,content,cls){
    const node=document.createElement(tag);
    if(content!=null)node.textContent=content;
    if(cls)node.className=cls;
    return node;
  }
  function authored(tag,text){const node=el(tag,text);node.dataset.noTranslate='';return node;}
  function btn(key,action,primary=false){
    const node=el('button',tr(key),'btn btn-small'+(primary?' btn-primary':''));
    node.type='button';node.onclick=action;return node;
  }
  function field(key,control){
    const label=el('label',null,'field');label.append(el('span',tr(key),'field-label'),control);return label;
  }
  const priorities={normal:'普通参考',anchor:'硬锚点',verbatim:'原文直插','verbatim-patch':'原文直插 · 局部校准'};
  function pinPreview(container,row){
    container.replaceChildren();
    if(!row.parts.length)return;
    try{
      const text=core().pinText(row),hits=core().scanOldNames(text,row.replacements,100);
      const preview=el('details',null,'writing-file-preview'),body=authored('pre','');
      preview.append(el('summary',tr(row.patchedText===undefined?'换名后原文':'已确认的直插定稿')),body);
      let at=0;
      for(const {start,end} of hits){
        if(start<at)continue;
        body.append(text.slice(at,start),authored('mark',text.slice(start,end)));at=end;
      }
      body.append(text.slice(at));
      if(hits.length){
        const warning=el('p',tr('仍有旧名，请核对高亮处。'),'help');
        warning.setAttribute('role','status');container.append(warning);preview.open=true;
      }
      container.append(preview);
    }catch(e){container.append(el('p',tr(e.message),'help'));}
  }
  function pinControls({host,get,replace,local,key,brief,live,s}){
    const initial=get(),slots=el('select'),names=el('div',null,'stack'),preview=el('div'),patches=el('div',null,'stack');
    slots.dataset.writingSlot=key;
    for(const [value,label] of Object.entries({auto:'自动选择位置','card:description':'角色卡描述','world:new-entry':'世界书独立条目'}))
      slots.add(new Option(tr(label),value));
    slots.value=initial.targetSlot || 'auto';
    slots.onchange=()=>replace({...get(),targetSlot:slots.value});
    host.append(el('p',tr('writing.pinHelp'),'help'),field('直插位置',slots),names,preview,patches);
    const memo=local.patches.get(key) || {profileId:'',setting:brief(),picked:new Set()};
    local.patches.set(key,memo);
    if(memo.edition!==initial.edition || memo.source!==undefined && memo.source!==core().pinSource(initial)){
      memo.controller?.abort();memo.report=null;memo.error='';memo.edition=initial.edition;
    }
    function invalidate(){
      memo.controller?.abort();memo.report=null;memo.error='';memo.picked.clear();
    }
    function mappings(){
      names.replaceChildren();
      const current=get().replacements || [],rows=current.length?current.slice():[{from:'',to:''}];
      function update(list){
        const next={...get(),replacements:list};
        delete next.patchedText;
        invalidate();replace(next);pinPreview(preview,next);drawPatch();
      }
      for(const [i,pair] of rows.entries()){
        const from=el('input'),to=el('input'),line=el('div',null,'row');
        from.dataset.writingFrom=key;to.dataset.writingTo=key;
        for(const input of [from,to]){input.maxLength=256;input.dataset.noTranslate='';}
        from.value=pair.from;to.value=pair.to;
        from.oninput=to.oninput=()=>{rows[i]={from:from.value,to:to.value};update(rows.slice());};
        const remove=btn('删除',()=>{update(rows.filter((_,n)=>n!==i));mappings();});
        line.append(field('旧名或旧词',from),field('新名或新词',to),remove);names.append(line);
      }
      const add=btn('添加换名规则',()=>{update([...rows,{from:'',to:''}]);mappings();names.querySelectorAll('[data-writing-from]')[rows.length]?.focus();});
      add.disabled=rows.length>=128;names.append(add);
    }
    function drawPatch(){
      patches.replaceChildren();
      if(get().priority!=='verbatim-patch' || !get().parts.length)return;
      const settings=el('textarea'),status=el('p',null,'help');
      settings.dataset.writingSetting=key;settings.dataset.noTranslate='';settings.rows=3;settings.maxLength=4000;
      settings.value=memo.setting;settings.disabled=!!memo.controller;
      settings.oninput=()=>{memo.setting=settings.value;invalidate();patches.querySelector('[data-writing-proposals]')?.remove();};
      status.setAttribute('role','status');
      patches.append(field('新作品的世界观、时代与身份',settings));
      if(root.TAProfilePicker)patches.append(root.TAProfilePicker.create({profileId:memo.profileId,disabled:!!memo.controller,
        onChange:id=>{memo.profileId=id;}}));
      const ask=btn('生成局部逻辑校准补丁',async()=>{
        if(memo.controller || s.busy)return;
        if(!memo.setting.trim()){status.textContent=tr('请先填写新作品的设定。');settings.focus();return;}
        const controller=new AbortController();
        try{
          live();
          const row=get(),source=core().pinSource(row),setting=memo.setting;
          if(!source.trim())throw Error('writing.invalidSelection');
          memo.source=source;memo.controller=controller;memo.report=null;memo.picked.clear();memo.error='';drawPatch();
          const raw=await root.NIJANModel.askJson(root.NIJANAI.prompt('verbatim-patch'),{source,setting},controller.signal,
            {profileId:memo.profileId,task:'verbatim-patch',label:tr('生成局部逻辑校准补丁')});
          live();
          const current=get();
          if(controller.signal.aborted || current.edition!==row.edition || current.priority!=='verbatim-patch' ||
             memo.setting!==setting || core().pinSource(current)!==source)throw Error('writing.stale');
          memo.report=core().validatePatches(source,raw);
        }catch(e){
          memo.error=controller.signal.aborted?'':tr(e.message);
        }finally{
          if(memo.controller===controller)memo.controller=null;
          if(patches.isConnected)drawPatch();else local.repaint?.();
        }
      },true);
      ask.dataset.writingPatch=key;ask.disabled=!!s.busy || !!memo.controller;
      patches.append(el('p',tr('writing.patchHelp'),'help'),ask,status);
      if(memo.controller)patches.append(btn('取消',()=>memo.controller?.abort()));
      status.textContent=memo.controller?tr('正在生成补丁…'):memo.error;
      const result=memo.report;
      if(!result)return;
      const box=el('section',null,'writing-evidence stack');box.dataset.writingProposals=key;patches.append(box);
      box.append(authored('p',result.summary));
      if(result.omitted)box.append(el('p',tr('writing.patchOmitted',{count:result.omitted}),'help'));
      if(!result.patches.length){box.append(el('p',tr('没有可用的局部补丁。'),'help'));return;}
      const confirm=btn('仅采用勾选的补丁',()=>{
        try{
          live();
          const row=get(),source=core().pinSource(row);
          if(memo.report!==result || source!==memo.source || row.priority!=='verbatim-patch')throw Error('writing.stale');
          const patchedText=core().applyPatches(source,result.patches,memo.picked);
          const updated={...row,patchedText};replace(updated);invalidate();drawPatch();pinPreview(preview,updated);
          preview.querySelector('details').open=true;
        }catch(e){status.textContent=tr(e.message);}
      },true);
      confirm.dataset.writingConfirmPatch=key;confirm.disabled=!memo.picked.size || !!s.busy;
      result.patches.forEach((item,i)=>{
        const card=el('label',null,'paper writing-finding'),checkbox=el('input'),diff=authored('blockquote','');
        checkbox.type='checkbox';checkbox.checked=memo.picked.has(i);checkbox.dataset.writingPatchPick=i;
        checkbox.onchange=()=>{if(checkbox.checked)memo.picked.add(i);else memo.picked.delete(i);confirm.disabled=!memo.picked.size || !!s.busy;};
        const del=authored('del',item.quote),ins=authored('ins',item.replace);
        del.style.color='var(--danger)';ins.style.color='var(--ok)';
        diff.append(del,' → ',ins);card.append(checkbox,authored('span',item.reason),diff);box.append(card);
      });
      box.append(confirm);
    }
    mappings();pinPreview(preview,initial);drawPatch();
  }
  function mount(anchor,s,persist){
    const panel=el('details',null,'writing-references');panel.dataset.writingReferences='';
    if(s.writingDraftId!=null)panel.dataset.writingFor=s.writingDraftId;
    const heading=el('summary'),body=el('div',null,'writing-reference-body');
    panel.append(heading,body);panel.open=!!s.writingPanelOpen;
    anchor.after(panel);
    const activeLibrary=()=>root.TALibraryDB?.identity?.() ?? null;
    const identity=activeLibrary();
    if(transient.get(s)?.identity!==identity)transient.set(s,{identity,pending:[],patches:new Map(),expanded:new Set(),query:new Map(),pages:new Map(),message:'',filter:'',form:null});
    const local=transient.get(s);
    const docs=()=>ui().state.lib.writingReferences || [];
    const brief=()=>s.mode==='pair'?s.pairSelection?.note || s.instruction:[s.brief,s.creationMessage].filter(Boolean).join('\n');
    const selected=id=>root.TAStore.byId(s.writingSelections,id);
    const defaults=doc=>({id:doc.id,edition:doc.edition,name:doc.name,use:doc.category==='style'?'style':'facts',note:'',parts:[],
      ...(doc.priority==='verbatim'?{priority:'verbatim',targetSlot:'card:description'}:{})});
    const changed=(doc,row)=>!!row?.parts.length &&
      (doc.edition!==row.edition || doc.name!==row.name || !core().matchesSelection(doc,row.parts));
    function replace(row){
      const index=s.writingSelections.findIndex(item=>same(item.id,row.id));
      if(index<0)s.writingSelections.push(row);else s.writingSelections[index]=row;
      persist();count();
    }
    function count(){
      const n=s.writingSelections.reduce((sum,r)=>sum+r.parts.length,0);
      heading.textContent=n?tr('writing.selected',{count:n}):tr('writing.title');
    }
    const feedback=e=>{local.message=tr(e.message || String(e));local.repaint?.();};
    function live(){
      if(identity!==activeLibrary() || !ui().state.lib)throw Error('资料库已变化，请重新打开。');
    }
    async function add(files,prior=null){
      if(local.saving || local.reading)return;
      local.reading=true;
      try{
        for(const file of files){
          const pending={name:file.name,encoding:'auto',file:null,doc:null,error:'',prior:prior && structuredClone(prior),category:prior?prior.category:local.filter};
          if(file.size>core().limits.bytes)pending.error='writing.limit';
          else {
            try{pending.file=await file.arrayBuffer();pending.doc=core().parse(file.name,pending.file,'auto',true);}
            catch(error){pending.error=error.code || error.message;}
          }
          live();local.pending.push(pending);
        }
        local.message='';panel.open=true;
      }catch(error){feedback(error);}
      finally{local.reading=false;local.repaint?.();}
    }
    async function save(form){
      if(local.saving || local.reading || (!form && (!local.pending.length || local.pending.some(p=>!p.doc))))return;
      local.saving=true;local.repaint?.();
      try{
        live();const lib=ui().state.lib;
        const changes=form?[{...form,doc:core().fromText(form.title,form.body,form.category,form.prior)}]:local.pending;
        const {next,changed,scopes}=root.TAWritingSourceSession.updateDocuments(lib.writingReferences || [],changes);
        await ui().commitLibrary({...lib,writingReferences:next},[],false,null,{scopes});
        if(form)local.form=null;else local.pending=[];
        for(const row of changed){
          const key=String(row.id);
          if(local.filter && (row.category || 'other')!==local.filter)local.filter='';
          local.expanded.add(key);local.query.delete(key);local.pages.delete(key);
        }
        local.message=tr('writing.saved',{count:changed.length});
      }catch(error){feedback(error);}
      finally{local.saving=false;local.repaint?.();}
    }
    function startForm(doc){
      if(local.form || local.saving)return;
      const source=doc && core().editorSource(doc);
      local.form={title:doc?.name || '',category:doc?doc.category:local.filter,
        body:source?.body || '',legacy:source?.legacy,prior:doc && structuredClone(doc)};
      local.message='';redraw();
      body.querySelector('[data-writing-title]')?.focus();
    }
    function editor(form){
      const box=el('section',null,'writing-file-preview stack'),title=el('input'),text=el('textarea'),category=categoryPicker(form.category);
      title.dataset.writingTitle='';title.dataset.noTranslate='';title.maxLength=255;title.value=form.title;
      category.dataset.writingCategory='';
      text.dataset.writingBody='';text.dataset.noTranslate='';text.rows=7;text.value=form.body;
      const sync=()=>{form.title=title.value;form.body=text.value;form.category=category.value;};
      title.oninput=text.oninput=category.onchange=sync;
      const saveForm=btn('保存档案',()=>{sync();save(form);},true),cancel=btn('取消',()=>{
        local.form=null;local.message='';redraw();body.querySelector('[data-writing-new]')?.focus();
      });
      saveForm.dataset.writingSaveForm='';
      for(const control of [title,text,category,saveForm,cancel])control.disabled=!!local.saving;
      saveForm.disabled ||= !!local.reading;
      const actions=el('div',null,'row');actions.append(saveForm,cancel);
      box.append(el('strong',tr(form.prior?'编辑档案':'新建档案')),field('档案标题',title),field('档案分类',category));
      if(form.legacy)box.append(el('p',tr('旧档案仅保存了片段。修改正文后将按纯文本重新分段。'),'help'));
      box.append(field(!form.legacy && form.prior?.format==='json'?'JSON 正文':'正文',text),actions);
      return box;
    }
    function picker(prior=null){
      const input=el('input');input.type='file';input.accept='.txt,.md,.json';input.multiple=!prior;input.hidden=true;
      if(prior)input.dataset.writingUpdate=String(prior.id);else input.dataset.writingFiles='';
      input.onchange=()=>{const files=Array.from(input.files || []);input.value='';if(files.length)add(files,prior);};
      return input;
    }
    function pendingRow(p){
      const article=el('section',null,'writing-file-preview');
      article.append(authored('strong',p.name));
      const encoding=el('select');encoding.dataset.writingEncoding='';
      for(const [value,label] of [['auto',tr('writing.auto')],['utf-8','UTF-8'],['utf-16le','UTF-16 LE'],['utf-16be','UTF-16 BE'],['gb18030','GB18030 / GBK']])encoding.add(new Option(label,value));
      encoding.value=p.encoding;encoding.disabled=!p.file || !!local.saving;
      encoding.onchange=()=>{
        p.encoding=encoding.value;p.doc=null;p.error='';
        try{p.doc=core().parse(p.name,p.file,p.encoding,true);}catch(e){p.error=e.code || e.message;}
        redraw();
      };
      const category=categoryPicker(p.category);category.dataset.writingImportCategory='';category.disabled=!!local.saving;
      category.onchange=()=>{p.category=category.value;};
      article.append(field('writing.decode',encoding),field('档案分类',category));
      if(p.doc){
        article.append(el('small',tr('writing.previewCount',{count:p.doc.parts.length})));
        const sample=p.doc.parts.slice(0,3).map(part=>part.label+'\n'+part.text.slice(0,260)).join('\n\n');
        article.append(authored('pre',sample));
      }else article.append(el('p',tr(p.error),'help'));
      const remove=btn('取消',()=>{local.pending=local.pending.filter(row=>row!==p);redraw();});
      remove.disabled=!!local.saving;article.append(remove);return article;
    }
    const visible=doc=>!local.filter || (doc?.category || 'other')===local.filter;
    function recommend(){
      const conditions=brief();
      if(!conditions.trim()){local.message=tr('writing.needBrief');redraw();return;}
      try{
        const rows=[],current=docs();
        for(const doc of current){
          const prior=selected(doc.id);
          if(!visible(doc) || changed(doc,prior))continue;
          rows.push(root.TAWritingSourceSession.select(doc,core().recommend(doc,conditions),prior,conditions));
        }
        for(const old of s.writingSelections){
          if(!visible(root.TAStore.byId(current,old.id))){rows.push(old);continue;}
          if(!old.parts.length || rows.some(row=>same(row.id,old.id)))continue;
          // A draft can keep an older edition even after the reusable file is gone.
          const doc={...old,format:old.parts[0].key.startsWith('json:')?'json':'txt',encoding:'utf-8',body:null};
          const keys=new Set(core().recommend(doc,conditions));
          rows.push(root.TAWritingSourceSession.withParts(old,old.parts.filter(part=>keys.has(part.key))));
        }
        s.writingSelections=rows.filter(row=>row.parts.length || row.anchor || core().isPin(row) || row.note || row.use!=='facts');
        for(const row of rows)if(row.parts.length)local.expanded.add(String(row.id));
        const count=rows.reduce((n,row)=>n+(visible(root.TAStore.byId(current,row.id))?row.parts.length:0),0);
        local.message=count?tr('writing.picked',{count}):tr('writing.noMatches');
        persist();redraw();
      }catch(error){feedback(error);}
    }
    function documentsRow(doc,frozen){
      const key=String(doc.id),group=el('details',null,'writing-source');
      group.dataset.writingDocument=key;group.open=local.expanded.has(key);
      const summary=el('summary'),inside=el('div',null,'writing-source-fields');
      const paintTitle=()=>{
        const row=selected(doc.id),n=row?.parts.length || 0;
        const name=frozen || !changed(doc,row)?doc.name:row.name;
        summary.replaceChildren(authored('strong',name),el('small',tr('writing.count',{count:n})));
        if(!frozen)summary.append(el('small',tr(categories[doc.category || 'other'])));
        if(n && core().priority(row)!=='normal'){
          const badge=el('small',tr(priorities[core().priority(row)]));
          if(core().isPin(row))badge.dataset.verbatimBadge='';
          summary.append(badge);
        }
      };
      group.append(summary,inside);paintTitle();
      const get=()=>selected(doc.id) || defaults(doc);
      function drawFields(){
        inside.replaceChildren();
        const prior=get(),old=!!frozen || changed(doc,prior);
        const controls=el('div',null,'grid-2'),use=el('select'),note=el('input');
        use.add(new Option(tr('writing.facts'),'facts'));use.add(new Option(tr('writing.style'),'style'));use.value=prior.use;
        use.dataset.writingUse=key;note.value=prior.note;note.maxLength=1000;note.dataset.writingNote=key;note.dataset.noTranslate='';
        use.onchange=()=>replace({...get(),use:use.value});note.oninput=()=>replace({...get(),note:note.value});
        controls.append(field('writing.use',use),field('writing.note',note));inside.append(controls);
        const lock=el('label',null,'check'),anchor=el('input'),priority=el('select');
        for(const [value,label] of Object.entries(priorities))priority.add(new Option(tr(label),value));
        priority.dataset.writingPriority=key;priority.value=core().priority(prior);
        anchor.type='checkbox';anchor.dataset.writingAnchor=key;anchor.checked=priority.value==='anchor';
        function choose(value){
          const row={...get(),priority:value};
          if(value==='anchor')row.anchor=true;else delete row.anchor;
          delete row.patchedText;
          local.patches.get(key)?.controller?.abort();local.patches.delete(key);
          replace(root.TAWritingSourceSession.withParts(row,row.parts,old?null:doc));
          paintTitle();drawFields();
        }
        priority.onchange=()=>choose(priority.value);
        anchor.onchange=()=>choose(anchor.checked?'anchor':'normal');
        lock.append(anchor,el('span',tr('锁定为高优先级硬锚点')));
        if(s.mode==='create' || core().isPin(prior))inside.append(field('插入与优先级',priority));
        if(!core().isPin(prior))inside.append(lock);
        const actions=el('div',null,'row');
        if(!frozen){
          const edit=btn('编辑档案',()=>startForm(doc));edit.dataset.writingEdit=key;edit.disabled=!!local.form || !!local.saving;
          const input=picker(doc);actions.append(edit,input,btn('writing.update',()=>input.click()),btn('删除',async()=>{
            const edition=doc.edition;
            const body=authored('p',tr('writing.delete',{name:doc.name}));
            if(await ui().ask({title:tr('writing.title'),body,actions:[{id:'no',label:tr('取消')},{id:'yes',label:tr('删除'),kind:'btn-danger'}]})!=='yes')return;
            try{
              live();const lib=ui().state.lib,existing=lib.writingReferences.find(row=>same(row.id,doc.id));
              if(!existing || existing.edition!==edition)throw Error('writing.stale');
              await ui().commitLibrary({...lib,writingReferences:lib.writingReferences.filter(row=>!same(row.id,doc.id))});
              local.repaint?.();
            }catch(error){feedback(error);}
          }));
        }
        if(old){
          inside.append(el('p',tr(frozen?'writing.archived':'writing.changed'),'help'));
          if(!frozen)actions.append(btn('writing.adoptVersion',()=>{
            const current=get(),row=root.TAWritingSourceSession.reselect(doc,current,brief());
            const missing=current.parts.length-row.parts.length;
            local.message=missing?tr('writing.unmatched',{count:row.parts.length,missing}):tr('writing.updated',{count:row.parts.length});
            replace(row);redraw();
          }));
        }
        if(prior.parts.length)actions.append(btn('writing.clearFile',()=>{
          local.patches.get(key)?.controller?.abort();local.patches.delete(key);
          s.writingSelections=s.writingSelections.filter(row=>!same(row.id,doc.id));persist();redraw();
        }));
        inside.append(actions);
        const parts=old?prior.parts:doc.parts;
        const filter=el('input');filter.type='search';filter.value=local.query.get(key)||'';
        filter.placeholder=tr('writing.find');filter.setAttribute('aria-label',filter.placeholder);
        const rows=el('div',null,'writing-parts'),nav=el('div',null,'row');
        function drawRows(){
          const query=filter.value.trim().toLocaleLowerCase();
          const matches=query?parts.filter(p=>(p.label+' '+p.text).toLocaleLowerCase().includes(query)):parts;
          const last=Math.max(0,Math.ceil(matches.length/pageSize)-1),page=Math.min(local.pages.get(key)||0,last);
          local.pages.set(key,page);rows.replaceChildren();nav.replaceChildren();
          const picked=new Map(get().parts.map(p=>[p.key,p])),badges=new Map();
          function paintBadges(selection){
            for(const [id,badge] of badges){
              const role=selection.get(id)?.subject;
              badge.hidden=!role;badge.textContent=role?tr('writing.'+role):'';
            }
          }
          for(const part of matches.slice(page*pageSize,(page+1)*pageSize)){
            const label=el('label',null,'writing-part'),box=el('input'),copy=el('span');box.type='checkbox';box.checked=picked.has(part.key);
            box.dataset.writingPart=part.key;
            copy.append(authored('strong',part.label),authored('span',part.text));label.append(box,copy);rows.append(label);
            const badge=el('small');copy.append(badge);badges.set(part.key,badge);
            box.onchange=()=>{
              const current=get(),keys=new Set(current.parts.map(p=>p.key));
              if(box.checked)keys.add(part.key);else keys.delete(part.key);
              replace(old?root.TAWritingSourceSession.withParts(current,current.parts.filter(p=>keys.has(p.key))):root.TAWritingSourceSession.select(doc,[...keys],current,brief()));
              paintTitle();
              if(old || !current.parts.length || !keys.size || core().isPin(current))drawFields();
              else paintBadges(new Map(get().parts.map(p=>[p.key,p])));
            };
          }
          paintBadges(picked);
          if(!matches.length)rows.append(el('p',tr('writing.noParts'),'help'));
          if(last){
            const prev=btn('上一页',()=>{local.pages.set(key,page-1);drawRows();});
            const next=btn('下一页',()=>{local.pages.set(key,page+1);drawRows();});
            prev.disabled=!page;next.disabled=page===last;nav.append(prev,el('small',(page+1)+' / '+(last+1)),next);
          }
        }
        filter.oninput=()=>{local.query.set(key,filter.value);local.pages.set(key,0);drawRows();};
        if(parts.length>8)inside.append(filter);
        inside.append(rows,nav);drawRows();
        if(core().isPin(prior))pinControls({host:inside,get,replace,local,key,brief,live,s});
      }
      group.ontoggle=()=>{if(group.open){local.expanded.add(key);if(!inside.childNodes.length)drawFields();}else local.expanded.delete(key);};
      if(group.open)drawFields();return group;
    }
    function redraw(){
      if(!panel.isConnected)return;
      count();body.replaceChildren();
      if(!panel.open)return;
      const bar=el('div',null,'row'),input=picker(),pick=btn('writing.import',()=>input.click()),auto=btn('writing.recommend',recommend,true);
      pick.disabled=!!local.reading || !!local.saving;auto.dataset.writingRecommend='';
      auto.disabled=(!docs().length && !s.writingSelections.some(row=>row.parts.length)) || !!s.busy;
      const create=btn('新建档案',()=>startForm());create.dataset.writingNew='';create.disabled=!!local.form || !!local.saving;
      const filter=categoryPicker(local.filter,true);filter.dataset.writingFilter='';
      filter.onchange=()=>{local.filter=filter.value;local.message='';redraw();body.querySelector('[data-writing-filter]')?.focus();};
      const appearance=btn('从图片拆解外貌与穿搭档案',()=>root.TAVisionCardPanel.openAppearance({opener:appearance,onSaved:doc=>{
        live();
        if(!panel.isConnected)return;
        local.filter='';local.expanded.add(root.TAStore.idKey(doc.id));
        replace(root.TAWritingSourceSession.select(doc,doc.parts.map(part=>part.key),defaults(doc),brief()));
        local.message=tr('writing.saved',{count:1});redraw();
      }}));
      appearance.dataset.writingAppearance='';appearance.disabled=!!local.reading || !!local.saving || !!s.busy;
      bar.append(create,appearance,input,pick,auto);body.append(bar,el('p',tr('writing.help'),'help'),field('按档案分类筛选',filter));
      if(local.filter){
        const hidden=s.writingSelections.reduce((n,row)=>n+(visible(root.TAStore.byId(docs(),row.id))?0:row.parts.length),0);
        if(hidden)body.append(el('p',tr('writing.outsideFilter',{count:hidden}),'help'));
      }
      const owner=s.mode==='create'?root.TAStore.byId(s.plans,s.writingDraftId):null;
      const name=owner?.operations.find(op=>op.kind==='add')?.value.name;
      if(name)body.append(authored('small',tr('writing.editingFor',{name})));
      if(local.form)body.append(editor(local.form));
      if(local.pending.length){
        for(const p of local.pending)body.append(pendingRow(p));
        const saveFiles=btn('writing.keep',()=>save(),true);saveFiles.dataset.writingSave='';saveFiles.disabled=local.saving || local.reading || local.pending.some(p=>!p.doc);
        body.append(saveFiles);
      }
      if(local.message){const status=el('p',local.message,'help');status.setAttribute('role','status');body.append(status);}
      for(const doc of docs())if(visible(doc))body.append(documentsRow(doc,false));
      for(const row of s.writingSelections)if(row.parts.length && visible() && !root.TAStore.byId(docs(),row.id))body.append(documentsRow(row,true));
    }
    panel.ondragover=e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault();};
    panel.ondrop=e=>{if(e.dataTransfer?.files.length){e.preventDefault();e.stopPropagation();panel.open=true;add(Array.from(e.dataTransfer.files));}};
    panel.ontoggle=()=>{if(panel.isConnected){s.writingPanelOpen=panel.open;persist();redraw();}};
    local.repaint=redraw;redraw();
  }
  function chooseDraftSources(windowSelection,savedSelection,fromReport=false){
    if(document.querySelector('#modal-root.show'))return Promise.resolve(null);
    const content=el('div',null,'integrity-content stack');
    const otherLabel=fromReport?'writing.useReportSources':'writing.savedSources';
    for(const [key,selection] of [['writing.windowSources',windowSelection],[otherLabel,savedSelection]]){
      const details=el('details',null,'writing-evidence');
      details.append(el('summary',tr(key)));
      if(!selection.length)details.append(el('p',tr('writing.noSources')));
      for(const source of selection){
        details.append(authored('strong',source.name),el('small',tr('writing.'+source.use)));
        if(core().priority(source)!=='normal')details.append(el('small',tr(priorities[core().priority(source)])));
        if(core().isPin(source))details.append(authored('blockquote',core().pinText(source)));
        if(source.note)details.append(authored('p',source.note));
        for(const part of source.parts)details.append(authored('small',part.label),authored('blockquote',part.text));
      }
      content.append(details);
    }
    const actions=[{id:'cancel',label:tr('取消')},{id:fromReport?'report-sources':'saved-sources',label:tr(otherLabel),kind:'btn-primary'}];
    if(!fromReport)actions.push({id:'window-sources',label:tr('writing.windowSources')});
    return ui().ask({title:tr(fromReport?'writing.reportSelectionTitle':'writing.conflictTitle'),
      body:tr(fromReport?'writing.reportSelectionHelp':'writing.conflictDetail'),content,actions});
  }
  root.TAWritingSourcePanel={mount,chooseDraftSources};
})(globalThis);
"use strict";
/// <reference lib="dom" />
// Author-saved text is separate from the three read-only starting points.
// Resolve browser services at call time: this bundle loads before the store.
(() => {
    const categories = Object.freeze(['narrative_law', 'world_axiom', 'persona_pattern', 'style_guide', 'appearance_anchor', 'other']);
    const fields = Object.freeze(['system_prompt', 'post_history_instructions', 'description', 'personality', 'scenario', 'first_mes', 'mes_example', 'creator_notes']);
    const app = globalThis;
    const store = () => app.TAStore;
    const tr = (key, vars) => app.TAI18n?.t(key, vars) ?? app.TAUI?.t?.(key, vars) ?? key;
    const owner = () => app.TALibraryDB?.identity?.() ?? null;
    const limits = Object.freeze({ bytes: 32 * 1024 * 1024, rows: 4096, content: 2 * 1024 * 1024, names: 128 });
    const builtinIds = ['qv:template:viewpoint', 'qv:template:interaction', 'qv:template:tone'];
    const reserved = (id) => builtinIds.some(key => store().sameId(key, id));
    const positions = ['before_char', 'after_char', 'before_an', 'after_an', 'at_depth', 'before_em', 'after_em', 'outlet'];
    const format = 'quilvori.authoring-presets';
    const unsupported = '文件格式不受支持。请选择叙翎集预设包 JSON、SillyTavern 提示词预设 JSON、世界书 JSON 或纯文本（.txt、.md）。';
    const tooLarge = '预设包过大，请分批导入或导出。';
    const empty = '文件内没有可导入的条目。';
    const badStructure = '预设结构无效，请检查文件中的字段。';
    const badContent = '预设正文过长或含无效字符，请分段或清理后重试。';
    const badNames = '请删除原角色名中的空项，并检查每项不超过 256 个字符、总数不超过 128 项。';
    const missingOutlet = '缺少出口名，请在触发与注入设置中填写出口名称。';
    const badMeta = '世界书触发设置无效，请检查关键词、注入位置、深度和顺序。';
    const badField = '角色卡栏位无效，请重新选择。';
    const badKind = '默认写入位置无效，请选择角色卡栏位或世界书新条目。';
    const badKeys = ['__proto__', 'constructor', 'prototype'];
    const stale = '资料库已变化，请重新打开。';
    const locked = '此栏位已锁定，请先在角色卡中解锁。';
    function fail(key, code = 'invalid', sourceNumber) {
        const number = typeof sourceNumber === 'function' ? sourceNumber() : sourceNumber;
        const reason = tr(key), message = number === undefined ? reason : tr('preset.invalidRow', { number, reason });
        throw Object.assign(new Error(message === 'preset.invalidRow' ? reason : message), { code: 'preset.' + code });
    }
    // Only the schema's own data properties are accepted, including in nested
    // records. Avoid Object.prototype identity checks across Electron realms.
    function record(value, required, optional = []) {
        if (!value || typeof value !== 'object' || Array.isArray(value))
            return false;
        const proto = Object.getPrototypeOf(value);
        if (proto !== null && Object.getPrototypeOf(proto) !== null)
            return false;
        return required.every(key => Object.hasOwn(value, key)) && Reflect.ownKeys(value).every(key => {
            if (typeof key !== 'string' || !(required.includes(key) || optional.includes(key)))
                return false;
            const descriptor = Object.getOwnPropertyDescriptor(value, key);
            return descriptor.enumerable && 'value' in descriptor && descriptor.value !== undefined;
        });
    }
    const text = (value, limit, blank = false) => typeof value === 'string' &&
        value.length <= limit && (blank || !!value.trim()) && !/[\0\ud800-\udfff]/u.test(value);
    // Reject sparse arrays, accessors and extra properties in direct object imports too.
    function dataArray(value) {
        if (Reflect.ownKeys(value).length !== value.length + 1)
            return false;
        for (let i = 0; i < value.length; i++) {
            const field = Object.getOwnPropertyDescriptor(value, i);
            if (!field?.enumerable || !('value' in field))
                return false;
        }
        return true;
    }
    const strings = (value, count = 1024, size = 4096) => Array.isArray(value) && value.length <= count &&
        dataArray(value) && value.every(s => text(s, size));
    const timestamp = (value) => text(value, 64) && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value) &&
        Number.isFinite(Date.parse(value));
    function validMeta(value) {
        return record(value, ['constant', 'position', 'depth', 'order', 'keys', 'secondaryKeys'], ['category', 'enabled', 'selective', 'selectiveLogic', 'caseSensitive', 'matchWholeWords', 'outletName']) &&
            typeof value.constant === 'boolean' && (value.enabled === undefined || typeof value.enabled === 'boolean') &&
            (value.selective === undefined || typeof value.selective === 'boolean') && positions.includes(value.position) &&
            (value.selectiveLogic === undefined || [0, 1, 2, 3].some(logic => logic === value.selectiveLogic)) &&
            (value.caseSensitive == null || typeof value.caseSensitive === 'boolean') &&
            (value.matchWholeWords == null || typeof value.matchWholeWords === 'boolean') &&
            (value.outletName === undefined || text(value.outletName, 4096, true)) &&
            Number.isSafeInteger(value.depth) && Number(value.depth) >= 0 && Number.isSafeInteger(value.order) &&
            strings(value.keys) && strings(value.secondaryKeys) && (value.category === undefined || text(value.category, 1024, true));
    }
    function contentIssue(value) {
        if (text(value, limits.content))
            return '';
        return typeof value === 'string' && value.trim() ? badContent : '请填写预设正文。';
    }
    function presetIssue(value, writing) {
        if (!record(value, [], ['id', 'name', 'category', 'targetKind', 'sourceNames', 'content', 'createdAt', 'updatedAt', 'targetField', 'entryMeta', 'notes']))
            return badStructure;
        if (!Object.hasOwn(value, 'name'))
            return '请填写预设名称。';
        if (!text(value.name, 1024))
            return typeof value.name === 'string' && value.name.trim() ?
                '预设名称无效，请使用不超过 1024 个字符的文本。' : '请填写预设名称。';
        const content = contentIssue(Object.hasOwn(value, 'content') ? value.content : undefined);
        if (content)
            return content;
        if (!Object.hasOwn(value, 'category') || !categories.includes(value.category))
            return '预设分类无效，请重新选择。';
        if (!Object.hasOwn(value, 'targetKind'))
            return badKind;
        if (value.targetKind === 'character_field') {
            if (value.entryMeta !== undefined)
                return badKind;
            if (value.targetField !== undefined && !fields.includes(value.targetField))
                return badField;
        }
        else if (value.targetKind === 'world_entry') {
            if (value.targetField !== undefined)
                return badKind;
            if (value.entryMeta !== undefined) {
                if (!validMeta(value.entryMeta))
                    return badMeta;
                // Older packs may contain an unnamed outlet. Let the editor open it for repair.
                if (writing && value.entryMeta.position === 'outlet' && !value.entryMeta.outletName?.trim())
                    return missingOutlet;
            }
        }
        else
            return badKind;
        if (!Object.hasOwn(value, 'sourceNames') || !strings(value.sourceNames, limits.names, 256))
            return badNames;
        // Legacy records used exact equality. Only normalize for a new write.
        if (new Set(writing ? value.sourceNames.map(s => s.trim()) : value.sourceNames).size !== value.sourceNames.length)
            return '原角色名或昵称重复，请删除重复项。';
        if (!Object.hasOwn(value, 'id') || !Object.hasOwn(value, 'createdAt') || !Object.hasOwn(value, 'updatedAt'))
            return badStructure;
        const id = store().idKey(value.id);
        if (!text(id, 256) || badKeys.includes(id) || (writing && reserved(id)))
            return '预设编号无效，请克隆预设或重新导入。';
        if (!timestamp(value.createdAt) || !timestamp(value.updatedAt))
            return '预设的创建或更新时间无效，请检查原文件。';
        if (value.notes !== undefined && !text(value.notes, 65536, true))
            return '预设备注无效，请使用不超过 65536 个字符的文本。';
        return '';
    }
    function diagnosePreset(value) {
        const issue = presetIssue(value, true);
        return issue ? tr(issue) : '';
    }
    function valid(value) {
        return !presetIssue(value, false);
    }
    function requirePreset(value, writing = false, sourceNumber) {
        const issue = presetIssue(value, writing);
        if (issue)
            fail(issue, issue === missingOutlet ? 'outlet' : 'invalid', sourceNumber);
    }
    function entryMeta(entry = {}) {
        return { constant: entry.constant ?? true, enabled: entry.enabled ?? true, selective: entry.selective ?? true,
            position: entry.position ?? 'before_char', depth: entry.depth ?? 4, order: entry.order ?? 100,
            keys: [...(entry.keys ?? [])], secondaryKeys: [...(entry.secondaryKeys ?? entry.secondary_keys ?? [])],
            // Preserve the shape of legacy packs. Missing switches inherit the same
            // defaults as native entries, while explicit false and null are distinct.
            ...(entry.selectiveLogic !== undefined ? { selectiveLogic: entry.selectiveLogic } : {}),
            ...(entry.caseSensitive !== undefined ? { caseSensitive: entry.caseSensitive } : {}),
            ...(entry.matchWholeWords !== undefined ? { matchWholeWords: entry.matchWholeWords } : {}),
            ...(entry.outletName !== undefined ? { outletName: entry.outletName } : {}),
            ...(entry.category !== undefined ? { category: entry.category } : {}) };
    }
    function requireOutlet(meta) {
        if (meta?.position === 'outlet' && !meta.outletName?.trim())
            fail(missingOutlet, 'outlet');
    }
    function builtins() {
        const createdAt = '2026-01-01T00:00:00.000Z';
        const samples = [
            { id: builtinIds[0], name: tr('叙事视角与感官节奏总纲'), category: 'narrative_law', targetKind: 'world_entry', entryMeta: entryMeta(),
                content: tr('叙事视角与可知范围　____\n主导感官与场景线索　____\n节奏变化与停顿　____'), sourceNames: [], createdAt, updatedAt: createdAt },
            { id: builtinIds[1], name: tr('角色互动层次与情感反应档案'), category: 'persona_pattern', targetKind: 'character_field', targetField: 'personality',
                content: tr('初识时的距离　____\n建立信任的契机　____\n情绪变化与外在反应　____'), sourceNames: [], createdAt, updatedAt: createdAt },
            { id: builtinIds[2], name: tr('题材基调与虚构叙事边界指令'), category: 'style_guide', targetKind: 'character_field', targetField: 'system_prompt',
                content: tr('题材与叙事基调　____\n用词与句式　____\n虚构世界的边界　____'), sourceNames: [], createdAt, updatedAt: createdAt },
        ];
        for (const sample of samples) {
            Object.freeze(sample.sourceNames);
            if (sample.entryMeta) {
                Object.freeze(sample.entryMeta.keys);
                Object.freeze(sample.entryMeta.secondaryKeys);
                Object.freeze(sample.entryMeta);
            }
            Object.freeze(sample);
        }
        return Object.freeze(samples);
    }
    function byId(lib, id) {
        return store().byId(lib.authoringPresets, id) ?? store().byId(builtins(), id) ?? undefined;
    }
    function fresh() {
        const createdAt = new Date().toISOString();
        return { id: store().uid('preset'), createdAt, updatedAt: createdAt };
    }
    function fromCard(card, field) {
        if (!fields.includes(field))
            return fail(badField);
        const name = card.name?.trim() || '';
        const category = field === 'description' ? 'appearance_anchor' : field === 'personality' ? 'persona_pattern' :
            field === 'system_prompt' || field === 'post_history_instructions' ? 'style_guide' : 'other';
        return { ...fresh(), name: [name, tr(app.NIJANAI?.CARD_FIELDS[field] ?? field)].filter(Boolean).join(' · '),
            category, targetKind: 'character_field', targetField: field, sourceNames: name ? [name] : [], content: card[field] ?? '' };
    }
    function fromEntry(entry, sourceNames = []) {
        return { ...fresh(), name: entry.comment?.trim() || tr('世界书独立条目'), category: entry.constant ? 'world_axiom' : 'other',
            targetKind: 'world_entry', entryMeta: entryMeta({ ...entry, constant: entry.constant ?? false }),
            sourceNames: [...new Set(sourceNames.map(s => s.trim()).filter(Boolean))], content: entry.content ?? '' };
    }
    function checkCount(count) {
        if (count > limits.rows)
            fail('预设条目过多，请分批处理，每次最多 4096 条。', 'limit');
    }
    function checkBytes(input) {
        if (input.length > limits.bytes || new TextEncoder().encode(input).length > limits.bytes)
            fail(tooLarge, 'limit');
    }
    function requireRows(rows, writing = false, sourceNumbers) {
        if (!Array.isArray(rows))
            fail(unsupported, 'format');
        checkCount(rows.length);
        if (!rows.length)
            fail(empty, 'empty');
        if (!dataArray(rows))
            fail(badStructure);
        // Count the envelope and commas too. Check each row before cloning, even
        // for direct API callers that supply objects rather than a JSON string.
        const encoder = new TextEncoder();
        let bytes = JSON.stringify({ format, version: 1, presets: [] }).length + rows.length - 1;
        for (const [index, row] of rows.entries()) {
            requirePreset(row, writing, sourceNumbers?.[index] ?? (rows.length > 1 ? index + 1 : undefined));
            bytes += encoder.encode(JSON.stringify(row)).length;
            if (bytes > limits.bytes)
                fail(tooLarge, 'limit');
        }
    }
    function exportPackage(input) {
        const presets = Array.isArray(input) ? input : [input];
        requireRows(presets);
        return { format, version: 1, presets: structuredClone(presets) };
    }
    function parseFile(input) {
        checkBytes(input);
        if (!input.trim())
            fail(empty, 'empty');
        try {
            // Screen every property before native converters can copy extension data.
            return JSON.parse(input.replace(/^\uFEFF/, ''), (key, value) => {
                if (badKeys.includes(key))
                    fail('文件含不安全的字段，已拒绝导入。', 'unsafe');
                return value;
            });
        }
        catch (error) {
            if (error instanceof SyntaxError)
                fail('JSON 语法无效，请检查文件内容。', 'json');
            if (error instanceof RangeError)
                fail(tooLarge, 'limit');
            throw error;
        }
    }
    function readPackage(input, existing = []) {
        const value = typeof input === 'string' ? parseFile(input) : input;
        if (!record(value, ['format', 'version', 'presets']) || value.format !== format)
            fail(unsupported, 'format');
        if (value.version !== 1)
            fail('预设包版本不受支持，请使用第 1 版预设包。', 'version');
        requireRows(value.presets);
        const used = new Set(existing.map(row => store().idKey(row.id)));
        return value.presets.map((row) => {
            const copy = structuredClone(row);
            if (reserved(copy.id) || used.has(store().idKey(copy.id))) {
                copy.id = store().uid('preset');
                if (reserved(copy.id) || used.has(store().idKey(copy.id)))
                    return fail(stale, 'stale');
            }
            used.add(store().idKey(copy.id));
            return copy;
        });
    }
    const object = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
    function textPreset(name, content) {
        return { ...fresh(), name, content, sourceNames: [], category: 'style_guide', targetKind: 'character_field', targetField: 'system_prompt' };
    }
    function promptCandidates(file, rows) {
        checkCount(rows.length);
        // Use the same marker, legacy main-prompt and prompt_order semantics as
        // the prompt editor. Never copy provider settings into a saved preset.
        if (Array.isArray(file.prompt_order)) {
            checkCount(file.prompt_order.length);
            for (const scope of file.prompt_order)
                if (object(scope) && Array.isArray(scope.order))
                    checkCount(scope.order.length);
        }
        // The native reader drops markers and applies prompt_order. Carry the
        // source number in its display name, even for unnamed blocks without IDs.
        // Keep malformed names intact so the reader still reports the field.
        const names = [];
        const numbered = rows.map((row, i) => {
            if (!object(row) || row.name != null && typeof row.name !== 'string')
                return row;
            names[i] = row.name?.trim() ? row.name : store().idKey(row.identifier ?? row.id) ?? tr('未命名提示块');
            return { ...row, name: String(i + 1) };
        });
        const field = rows === file.prompts ? 'prompts' : 'blocks';
        let parsed;
        try {
            parsed = app.TAFormats.presetFromImport({ [field]: numbered, prompt_order: file.prompt_order });
        }
        catch (error) {
            if (object(error) && typeof error.presetField === 'string') {
                const detail = tr('preset.badPromptField', { field: error.presetField });
                const item = /^(?:prompts|blocks)\[(\d+)\]/.exec(error.presetField);
                if (detail !== 'preset.badPromptField')
                    return fail(detail, 'invalid', item ? Number(item[1]) + 1 : undefined);
            }
            return fail('提示词预设有无效字段，请检查提示块及其顺序。');
        }
        const blocks = parsed.blocks.filter(block => block.content.trim());
        const presets = blocks.map(block => textPreset(names[Number(block.name) - 1], block.content));
        requireRows(presets, false, blocks.map(block => Number(block.name)));
        return presets;
    }
    function checkWorldGates(row, sourceNumber) {
        // These conditions have no representation in EntryMeta. In particular,
        // a story's author switch alone must never become a normal enabled entry.
        for (const settings of [row, row.extensions, row.stSettings, row.stExtensions, row.stEmbedded]) {
            if (!object(settings))
                continue;
            if (['quilvori_story', 'quilvori_story_enabled', 'storyRule'].some(key => Object.hasOwn(settings, key)))
                fail('预设无法保留此条目的剧情触发条件，已取消本次导入。', 'story', sourceNumber);
            if (settings.useProbability === false || settings.probability == null)
                continue;
            const p = settings.probability;
            if ((typeof p !== 'number' && typeof p !== 'string') || !Number.isFinite(Number(p)))
                fail(badMeta, 'invalid', sourceNumber);
            if (Number(p) !== 100)
                fail('预设无法保留此条目的触发概率，已取消本次导入。', 'probability', sourceNumber);
        }
    }
    function importBook(file) {
        const wrapped = object(file.character) && object(file.character.data) ? file.character : file;
        const data = object(wrapped.data) ? wrapped.data : {};
        const book = data.character_book ?? wrapped.character_book ?? (data.entries ? data : wrapped);
        if (!object(book) || !Object.hasOwn(book, 'entries'))
            return fail(unsupported, 'format');
        return book;
    }
    function mapSourceNumber(input, uid) {
        // JSON.parse enumerates integer keys numerically. Only for diagnostics
        // after parseFile validated the original, prefix all decimal keys with
        // zero (including escaped digits). "9", "0", "01" become distinct
        // non-index keys "09", "00", "001" in this throwaway copy.
        // Match only an unescaped opening quote and a digit before the closing
        // quote. A single character class keeps long keys off the regex stack.
        const copy = input.replace(/^\uFEFF/, '').replace(/(?<!\\)"[\d\\u]*\d"(?=\s*:)/g, key => /^\d+$/.test(JSON.parse(key)) ? '"0' + key.slice(1) : key);
        const entries = importBook(JSON.parse(copy)).entries;
        return Object.keys(entries).indexOf(/^\d+$/.test(uid) ? '0' + uid : uid) + 1;
    }
    function worldCandidates(file, input) {
        const { entries, originalData } = file;
        if (!object(entries) && !Array.isArray(entries))
            return fail(unsupported, 'format');
        const mapKeys = Array.isArray(entries) ? [] : Object.keys(entries);
        checkCount(Array.isArray(entries) ? entries.length : mapKeys.length);
        const companions = object(originalData) && Array.isArray(originalData.entries) ? originalData.entries : [];
        checkCount(companions.length);
        for (const [i, row] of companions.entries())
            if (object(row))
                checkWorldGates(row, i + 1);
        // The general converter tolerates unknown positions and coerces arbitrary
        // keyword objects to strings. Don't silently change a preset's triggers.
        const rows = Array.isArray(entries) ? entries : Object.values(entries);
        const numeric = (key) => /^(0|[1-9]\d*)$/.test(key);
        const nativeMap = !Array.isArray(entries) && mapKeys.every(numeric);
        const reorder = mapKeys.length > 1 && mapKeys.some(key => numeric(key) && Number(key) < 0xffffffff);
        const sourceAt = (i) => reorder ? () => mapSourceNumber(input, mapKeys[i]) : i + 1;
        const order = [];
        for (const [i, row] of rows.entries()) {
            const sourceNumber = sourceAt(i);
            if (!object(row))
                fail(badMeta, 'invalid', sourceNumber);
            checkWorldGates(row, sourceNumber);
            const extension = object(row.extensions) ? row.extensions : {};
            // Mirror worldInfoToEntries' stable display order without changing
            // native UIDs, authored content or third-party extension fields.
            const hint = nativeMap && row.displayIndex !== undefined ? row.displayIndex : extension.display_index;
            const rank = typeof hint === 'string' && /^(0|[1-9]\d*)$/.test(hint) ? Number(hint) : hint;
            order.push({ sourceNumber, rank: typeof rank === 'number' && Number.isSafeInteger(rank) && rank >= 0 ? rank : i });
            for (const pos of [row.position, extension.position]) {
                if (pos != null && !(typeof pos === 'string' && positions.includes(pos)) &&
                    !((typeof pos === 'number' || typeof pos === 'string') && /^[0-7]$/.test(String(pos))))
                    fail(badMeta, 'invalid', sourceNumber);
            }
            for (const keys of [row.key, row.keys, row.keysecondary, row.secondaryKeys, row.secondary_keys, row['触发关键词']]) {
                if (keys != null && typeof keys !== 'string' &&
                    !(Array.isArray(keys) && keys.length <= 1024 && keys.every(key => typeof key === 'string')))
                    fail(badMeta, 'invalid', sourceNumber);
            }
        }
        // Pass only the checked lists. In particular, another nested book must
        // not override the list after the limit check. Treat array bodies as
        // authored text as well, even when the text itself looks like JSON.
        let book;
        try {
            book = app.TAFormats.worldInfoToBook({ entries, originalData }, '', true);
        }
        catch {
            // Native conversion errors lack a row number. Isolate the bad record
            // only on failure, before any ordering or empty-entry filtering.
            for (const source of [rows, companions])
                for (const [i, row] of source.entries()) {
                    try {
                        app.TAFormats.worldInfoToBook({ entries: [row] }, '', true);
                    }
                    catch {
                        return fail(badMeta, 'invalid', source === rows ? sourceAt(i) : i + 1);
                    }
                }
            return fail(badMeta);
        }
        order.sort((a, b) => a.rank - b.rank);
        const presets = [], sourceNumbers = [];
        for (const [i, entry] of book.entries.entries()) {
            if (!entry.content?.trim())
                continue;
            // The native reader can combine a top-level probability switch with
            // an extension's probability value. Check the effective pair too.
            const { sourceNumber } = order[i];
            checkWorldGates(entry, sourceNumber);
            presets.push(fromEntry(entry));
            sourceNumbers.push(sourceNumber);
        }
        requireRows(presets, false, sourceNumbers);
        return presets;
    }
    function inspectImport(input, filename = '', existing = []) {
        if (typeof input !== 'string')
            return fail(unsupported, 'format');
        const name = filename.split(/[\\/]/).pop() ?? '';
        if (/\.(?:md|txt)$/i.test(name)) {
            checkBytes(input);
            if (input.length > limits.content)
                return fail(badContent, 'limit');
            if (!input.trim())
                return fail(empty, 'empty');
            const preset = textPreset(name.replace(/\.[^.]+$/, '') || tr('未命名预设'), input);
            requirePreset(preset);
            return { kind: 'text', preset };
        }
        if (name.includes('.') && !/\.json$/i.test(name))
            return fail(unsupported, 'format');
        const value = parseFile(input);
        if (object(value) && value.format === format) {
            return { kind: 'package', format, version: 1, presets: readPackage(value, existing) };
        }
        const file = Array.isArray(value) ? { entries: value } : value;
        if (!object(file))
            return fail(unsupported, 'format');
        const prompts = Array.isArray(file.prompts) ? file.prompts : file.blocks;
        if (Array.isArray(prompts))
            return { kind: 'prompts', presets: promptCandidates(file, prompts) };
        return { kind: 'world', presets: worldCandidates(importBook(file), input) };
    }
    function validate(value) {
        const allowed = ['summary', 'adaptedContent', 'adaptedKeys', 'notes'];
        if (!value || typeof value !== 'object' || Array.isArray(value))
            return fail('模型返回的预设改配结果不完整，请重新改配（收到非对象）。', 'output');
        const row = value;
        const extra = Object.keys(row).filter(key => !allowed.includes(key));
        if (extra.length)
            return fail('模型返回的预设改配结果不完整，请重新改配（不支持字段：' + extra.join('、') + '）。', 'output');
        const bad = [];
        if (!text(row.summary, 65536))
            bad.push('summary');
        if (!text(row.adaptedContent, limits.content))
            bad.push('adaptedContent');
        if (!strings(row.adaptedKeys))
            bad.push('adaptedKeys');
        if (!text(row.notes, 65536, true))
            bad.push('notes');
        if (bad.length)
            return fail('模型返回的预设改配结果不完整，请重新改配（字段无效：' + bad.join('、') + '）。', 'output');
        return { summary: row.summary, adaptedContent: row.adaptedContent,
            adaptedKeys: row.adaptedKeys.slice(), notes: row.notes };
    }
    function mappings(pairs) {
        if (!Array.isArray(pairs) || pairs.length > limits.names || !pairs.every(p => p && text(p.from, 256, true) && text(p.to, 256, true)))
            return fail('姓名替换表无效。最多填写 128 组，每个名字不超过 256 个字符。');
        // A blank destination is an unresolved alias, never an instruction to erase it.
        return pairs.filter(p => p.from.trim() && p.to.trim()).map(({ from, to }) => ({ from, to }));
    }
    // Already-complete longer targets are literal matches in their own right.
    // Identity guards participate in the same longest-first pass, so a retry
    // never expands a finished name (including one with a new prefix).
    function replaceNames(source, replacements) {
        const pairs = mappings(replacements);
        const guards = pairs.filter(p => p.to.includes(p.from)).map(({ to }) => ({ from: to, to }));
        return app.TAWritingReferences.replaceNames(source, [...guards, ...pairs]);
    }
    function nameResidues(source, names, replacements, limit = 128) {
        const pairs = mappings(replacements);
        const allowed = new Set(pairs.filter(p => p.from === p.to).map(p => p.from));
        const rows = [...new Set(names)].filter(from => from && !allowed.has(from)).map(from => ({ from, to: '' }));
        if (!rows.length || !source || limit <= 0)
            return [];
        // Scan the uncut source. A completed target shields only names entirely
        // inside it, never a longer name that crosses either edge of the target.
        const targets = pairs.filter(p => p.to.includes(p.from)).map(p => p.to);
        if (!targets.length)
            return app.TAWritingReferences.scanOldNames(source, rows, limit);
        const hits = [];
        for (const { from } of rows) {
            if (hits.length >= limit)
                break;
            const guards = [];
            for (const target of targets) {
                for (let offset = target.indexOf(from); offset >= 0; offset = target.indexOf(from, offset + 1))
                    guards.push({ target, offset });
            }
            for (let start = source.indexOf(from); start >= 0 && hits.length < limit; start = source.indexOf(from, start + 1)) {
                if (!guards.some(({ target, offset }) => start >= offset && source.startsWith(target, start - offset)))
                    hits.push({ from, start, end: start + from.length });
            }
        }
        return hits.sort((a, b) => a.start - b.start || b.end - a.end);
    }
    // Direct callers can pass an unedited preview straight to apply(). Panel
    // edits always supply their current mappings, including an emptied field.
    const previewMappings = new WeakMap();
    function scan(preset, result, kind = preset.targetKind, replacements = previewMappings.get(result) ?? []) {
        const residues = [];
        function check(source, field) {
            for (const hit of nameResidues(source, preset.sourceNames, replacements, 128 - residues.length))
                residues.push({ ...hit, field });
        }
        check(result.adaptedContent, 'content');
        if (kind === 'world_entry') {
            check(result.adaptedName, 'comment');
            result.adaptedKeys.forEach((key, i) => check(key, 'keys.' + i));
            result.adaptedSecondaryKeys.forEach((key, i) => check(key, 'secondaryKeys.' + i));
        }
        return residues;
    }
    function preview(preset, result, kind, pairs) {
        const value = { ...result, residues: scan(preset, result, kind, pairs) };
        previewMappings.set(value, pairs);
        return value;
    }
    function repair(preset, result, replacements, kind = preset.targetKind) {
        const pairs = mappings(replacements), replace = (value) => replaceNames(value, pairs);
        const updated = { ...result, adaptedContent: replace(result.adaptedContent), adaptedName: replace(result.adaptedName),
            adaptedKeys: result.adaptedKeys.map(replace), adaptedSecondaryKeys: result.adaptedSecondaryKeys.map(replace) };
        return preview(preset, updated, kind, pairs);
    }
    function request(preset, options, pairs, targetField) {
        const { card, book, references } = options;
        if (!card || !card.name?.trim())
            return fail('请先选择目标角色卡。', 'card');
        // Keep local notes, images, file links, private IDs and native metadata off the wire.
        const { name, category, entryMeta, content, sourceNames } = preset;
        const targetKind = options.targetKind ?? preset.targetKind;
        return {
            card: { name: card.name, ...Object.fromEntries(fields.filter(key => card[key]).map(key => [key, card[key]])) },
            ...(book ? { book: { name: book.name, description: book.description,
                    entries: book.entries.map(({ comment, content, keys }) => ({ comment, content, keys })) } } : {}),
            ...(references?.length ? { references: references.map(({ name, parts }) => ({ name, parts: parts.map(({ text, label }) => ({ text, label })) })) } : {}),
            preset: { name, category, targetKind, ...targetKind === 'world_entry' ? { entryMeta } : { targetField }, content, sourceNames },
            replacements: pairs, instruction: options.instruction ?? '',
        };
    }
    async function adapt(preset, options = {}) {
        options.signal?.throwIfAborted();
        requirePreset(preset);
        if (!['ai', 'local'].includes(options.mode ?? 'local'))
            return fail('请选择本地变量替换或语义智能改配。');
        const pairs = mappings(options.replacements ?? []), kind = options.targetKind ?? preset.targetKind;
        if (!['character_field', 'world_entry'].includes(kind))
            return fail(badKind);
        if (options.targetField !== undefined && !fields.includes(options.targetField))
            return fail(badField);
        const targetField = kind === 'character_field' ? options.targetField ?? preset.targetField : undefined;
        const keys = preset.entryMeta?.keys ?? [], secondary = preset.entryMeta?.secondaryKeys ?? [];
        const replace = (s) => replaceNames(s, pairs);
        let result;
        if (options.mode === 'ai') {
            const input = request(preset, options, pairs, targetField);
            // This is deliberately resolved from the chosen destination only. The
            // captured preset, its source names and any reference book own no consent.
            const memory = options.followMemory && options.card
                ? await app.TACreationSessions?.exportMemoryDigestFor('character', options.card.id) : null;
            options.signal?.throwIfAborted();
            const raw = await app.NIJANModel.runTask('preset:adapt', memory ? { ...input, sessionMemoryDigest: memory } : input, { profileId: options.profileId, signal: options.signal, label: tr('预设改配') });
            options.signal?.throwIfAborted();
            result = validate(raw);
            if (!result.adaptedKeys.length && keys.length)
                result.adaptedKeys = keys.map(replace);
        }
        else
            result = { summary: '', adaptedContent: replace(preset.content), adaptedKeys: keys.map(replace), notes: '' };
        const copy = { ...result, ...(targetField ? { targetField } : {}), adaptedName: replace(preset.name), adaptedSecondaryKeys: secondary.map(replace) };
        return preview(preset, copy, kind, pairs);
    }
    // A preset is not a versioned card/book. Save its collection in the same
    // transaction API, with a comparison receipt instead of a synthetic work.
    async function commitPresets(next, editId) {
        const lib = app.TAUI.state.lib;
        const receipt = { kind: 'authoringPresets', owner: owner(),
            before: structuredClone(lib.authoringPresets), after: structuredClone(next) };
        await app.TAHistory.commitWorks({ ...lib, authoringPresets: next }, [], { reason: tr('编辑预设前'),
            ...(editId !== undefined ? { scopes: [['authoringPresets', editId]] } : {}) });
        return receipt;
    }
    function matches(row, expected) {
        return !!row && !!expected && store().sameId(row.id, expected.id) && store().sameValue(row, { ...expected, id: row.id });
    }
    async function save(preset, expected) {
        requirePreset(preset, true);
        const rows = app.TAUI.state.lib.authoringPresets, live = store().byId(rows, preset.id);
        if (expected ? !matches(live, expected) : live)
            return fail(stale, 'stale');
        const row = structuredClone(preset);
        if (!live)
            return commitPresets([row, ...rows]);
        row.id = live.id;
        row.createdAt = live.createdAt;
        row.updatedAt = new Date().toISOString();
        return commitPresets(rows.map(item => item === live ? row : item), live.id);
    }
    async function saveBatch(presets) {
        requireRows(presets, true);
        const existing = app.TAUI.state.lib.authoringPresets;
        const used = new Set(existing.map(row => store().idKey(row.id)));
        for (const row of presets) {
            const id = store().idKey(row.id);
            if (used.has(id))
                fail(stale, 'stale');
            used.add(id);
        }
        return commitPresets([...structuredClone(presets), ...existing]);
    }
    async function remove(expected) {
        const rows = app.TAUI.state.lib.authoringPresets, live = store().byId(rows, expected.id);
        if (!matches(live, expected))
            return fail(stale, 'stale');
        return commitPresets(rows.filter(row => row !== live));
    }
    async function importPackage(input) {
        const rows = app.TAUI.state.lib.authoringPresets;
        return commitPresets([...readPackage(input, rows), ...rows]);
    }
    function commitWork(kind, live, after, reason) {
        const lib = app.TAUI.state.lib;
        const next = { ...lib, [kind]: lib[kind].map(row => row === live ? after : row) };
        return app.TAHistory.commitWorks(next, [[kind, live]], { reason: tr(reason), recordChanges: true, scopes: [[kind, live.id]] });
    }
    async function apply(preset, result, to) {
        requirePreset(preset);
        const content = contentIssue(result.adaptedContent);
        if (content)
            return fail(content);
        if (!['character_field', 'world_entry'].includes(to.targetKind))
            return fail(badKind);
        const lib = app.TAUI.state.lib, isCard = to.targetKind === 'character_field';
        const kind = isCard ? 'characters' : 'worldBooks', field = to.targetField ?? result.targetField ?? preset.targetField;
        if (!isCard)
            requireOutlet(preset.entryMeta);
        const live = isCard ? store().byId(lib.characters, to.cardId) : store().byId(lib.worldBooks, to.bookId);
        if (!live)
            return fail(isCard ? '请先选择目标角色卡。' : '请先选择目标世界书。', 'target');
        if (isCard && (!field || !fields.includes(field) || (result.targetField && field !== result.targetField)))
            return fail(badField);
        if (isCard && (app.TAWorkLocks?.locked(live, field) || live.lockedFields?.includes(field)))
            return fail(locked, 'locked');
        if (!matches(live, to.expected))
            return fail(stale, 'stale');
        if (!isCard && !text(result.adaptedName, 1024))
            return fail('请填写预设名称。');
        if (!isCard && (!strings(result.adaptedKeys) || !strings(result.adaptedSecondaryKeys)))
            return fail(badMeta);
        if (scan(preset, result, to.targetKind, to.replacements).length)
            return fail('仍有旧名，请更正后再写入。', 'residue');
        const updatedAt = new Date().toISOString();
        let after, entryId;
        if (isCard) {
            const before = live[field] ?? '';
            after = { ...live, [field]: to.append && before ? before + '\n\n' + result.adaptedContent : result.adaptedContent, updatedAt };
        }
        else {
            const book = live;
            entryId = store().uid('lore');
            if (store().byId(book.entries, entryId))
                return fail(stale, 'stale');
            const entry = { ...entryMeta(preset.entryMeta), id: entryId, comment: result.adaptedName, content: result.adaptedContent,
                keys: result.adaptedKeys.slice(), secondaryKeys: result.adaptedSecondaryKeys.slice(), locked: to.locked === true };
            after = { ...book, entries: [...book.entries, entry], updatedAt };
        }
        const receipt = { kind, owner: owner(), before: structuredClone(live), after: structuredClone(after), entryId };
        await commitWork(kind, live, after, '套用预设前');
        return receipt;
    }
    async function undo(receipt) {
        const lib = app.TAUI.state.lib;
        if (receipt.owner !== owner())
            return fail(stale, 'stale');
        if (receipt.kind === 'authoringPresets') {
            if (!store().sameValue(lib.authoringPresets, receipt.after))
                return fail(stale, 'stale');
            await app.TAHistory.commitWorks({ ...lib, authoringPresets: structuredClone(receipt.before) }, [], { reason: tr('回滚前') });
            return;
        }
        const live = store().byId(lib[receipt.kind], receipt.after.id);
        if (!live || !matches(live, receipt.after))
            return fail(stale, 'stale');
        if (receipt.entryId !== undefined) {
            const statusBarLink = lib.characters.some(card => store().sameId(card.statusBar?.worldEntryId, receipt.entryId) &&
                store().sameId(card.statusBar?.bookId ?? card.embeddedBookId ?? card.source?.embeddedBookId, live.id));
            if (statusBarLink || app.TAEntryImpact?.referencesEntries(lib, live.id, [receipt.entryId], app.TAUI.state.replyReference))
                return fail('新条目已有引用，请先解除引用。', 'referenced');
        }
        await commitWork(receipt.kind, live, { ...structuredClone(receipt.before), id: live.id }, '回滚前');
    }
    Object.assign(globalThis, { TAAuthoringPresets: { categories, fields, limits, valid, diagnosePreset, isBuiltin: reserved, builtins, byId, fresh, entryMeta,
            fromCard, fromEntry, exportPackage, readPackage, inspectImport, validate, adapt, scan, repair, nameResidues, replaceNames,
            save, saveBatch, remove, importPackage, apply, undo } });
})();
(function(root){
  'use strict';
  if(!root.TAI18n)return;
  const languages=['zh','en','ja','ru','ko','th'];
  const rows=[
    ["为缺少出口名的已选条目补填出口名称","Outlet name for selected entries missing one","選択中の未設定項目に補うアウトレット名","Имя выхода для выбранных записей без имени выхода","선택한 항목 중 아웃렛 이름이 없는 항목에 사용할 이름","ชื่อเอาต์เล็ตสำหรับรายการที่เลือกซึ่งยังไม่มีชื่อเอาต์เล็ต"],
    ["姓名替换表无效。最多填写 128 组，每个名字不超过 256 个字符。","Invalid name replacements. Use up to 128 pairs with at most 256 characters per name.","名前の置換表が無効です。最大 128 組まで、各名前は 256 文字以内で入力してください。","Проверьте список замен имён. Допускается до 128 пар, каждое имя до 256 символов.","이름 치환 목록이 올바르지 않습니다. 최대 128쌍까지, 각 이름은 256자 이내로 입력하세요.","รายการแทนที่ชื่อไม่ถูกต้อง ระบุได้สูงสุด 128 คู่ แต่ละชื่อยาวไม่เกิน 256 อักขระ"],
    ["请选择本地变量替换或语义智能改配。","Choose local name replacement or AI adaptation.","端末内での名前の置換か AI による調整を選んでください。","Выберите локальную замену имён или адаптацию с помощью ИИ.","로컬 이름 치환 또는 AI 문맥 조정을 선택하세요.","เลือกการแทนที่ชื่อในเครื่องหรือการปรับตามบริบทด้วย AI"],
    ["请填写预设名称。","Enter a preset name.","プリセット名を入力してください。","Введите название пресета.","프리셋 이름을 입력하세요.","กรุณาใส่ชื่อพรีเซ็ต"],
    ["请填写预设正文。","Enter the preset text.","プリセットの本文を入力してください。","Введите текст пресета.","프리셋 본문을 입력하세요.","กรุณาใส่เนื้อหาพรีเซ็ต"],
    ["预设名称无效，请使用不超过 1024 个字符的文本。","Use a valid preset name of up to 1024 characters.","プリセット名には 1024 文字以内の有効なテキストを使ってください。","Введите допустимое название пресета длиной до 1024 символов.","프리셋 이름은 유효한 문자로 1024자 이내로 입력하세요.","กรุณาใช้ชื่อพรีเซ็ตที่ถูกต้องและยาวไม่เกิน 1024 อักขระ"],
    ["预设正文过长或含无效字符，请分段或清理后重试。","The text is too long or contains invalid characters. Split it or remove the invalid characters and try again.","本文が長すぎるか、無効な文字を含んでいます。分割するか文字を修正してから再試行してください。","Текст слишком длинный или содержит недопустимые символы. Разделите текст или удалите эти символы и повторите попытку.","본문이 너무 길거나 잘못된 문자가 있습니다. 본문을 나누거나 문자를 수정한 뒤 다시 시도하세요.","เนื้อหายาวเกินไปหรือมีอักขระที่ไม่ถูกต้อง โปรดแบ่งเนื้อหาหรือลบอักขระดังกล่าวแล้วลองอีกครั้ง"],
    ["预设分类无效，请重新选择。","Choose a valid preset category.","有効なプリセット分類を選び直してください。","Выберите допустимую категорию пресета.","올바른 프리셋 분류를 다시 선택하세요.","กรุณาเลือกหมวดหมู่พรีเซ็ตที่ถูกต้อง"],
    ["默认写入位置无效，请选择角色卡栏位或世界书新条目。","Choose a character card field or a new world-book entry as the default destination.","既定の書き込み先にキャラクターカードの欄またはワールドブックの新規項目を選んでください。","Для вставки по умолчанию выберите поле карточки персонажа или новую запись книги мира.","기본 적용 위치로 캐릭터 카드 항목 또는 새 세계관 책 항목을 선택하세요.","กรุณาเลือกช่องในการ์ดตัวละครหรือรายการใหม่ในสมุดโลกเป็นตำแหน่งเริ่มต้น"],
    ["角色卡栏位无效，请重新选择。","Choose a valid character card field.","有効なキャラクターカードの欄を選び直してください。","Выберите допустимое поле карточки персонажа.","올바른 캐릭터 카드 항목을 다시 선택하세요.","กรุณาเลือกช่องในการ์ดตัวละครที่ถูกต้อง"],
    ["缺少出口名，请在触发与注入设置中填写出口名称。","Enter an outlet name in Activation and insertion.","「発動と挿入の設定」でアウトレット名を入力してください。","Укажите имя outlet в разделе «Активация и вставка».","발동 및 삽입 설정에서 아웃렛 이름을 입력하세요.","กรุณาใส่ชื่อเอาต์เล็ตในการตั้งค่าการเรียกใช้และการแทรก"],
    ["请删除原角色名中的空项，并检查每项不超过 256 个字符、总数不超过 128 项。","Remove blank original names. Use up to 128 names of at most 256 characters each.","元の名前の空欄を削除してください。最大 128 件、各 256 文字以内です。","Уберите пустые исходные имена. Можно указать до 128 имён длиной до 256 символов каждое.","기존 인물 이름에서 빈 항목을 제거하세요. 최대 128개까지 각 256자 이내로 입력할 수 있습니다.","โปรดลบชื่อเดิมที่ว่าง ระบุได้สูงสุด 128 ชื่อ ชื่อละไม่เกิน 256 อักขระ"],
    ["原角色名或昵称重复，请删除重复项。","Remove duplicate original names or nicknames.","元の名前または愛称に重複があります。重複した項目を削除してください。","Удалите повторяющиеся исходные имена или прозвища.","기존 이름이나 별명에 중복된 항목이 있습니다. 중복 항목을 삭제하세요.","ชื่อเดิมหรือชื่อเล่นซ้ำกัน โปรดลบรายการที่ซ้ำ"],
    ["世界书触发设置无效，请检查关键词、注入位置、深度和顺序。","Invalid world-book activation settings. Check keywords, insertion point, depth and order.","ワールドブックの発動設定が無効です。キーワード、挿入位置、深度、順序を確認してください。","Проверьте настройки активации книги мира, включая ключи, место вставки, глубину и порядок.","세계관 책 발동 설정이 올바르지 않습니다. 키워드, 삽입 위치, 깊이와 순서를 확인하세요.","การตั้งค่าการเรียกใช้สมุดโลกไม่ถูกต้อง โปรดตรวจคีย์เวิร์ด ตำแหน่งแทรก ความลึก และลำดับ"],
    ["预设无法保留此条目的触发概率，已取消本次导入。","Presets cannot preserve this entry’s activation probability. The import was canceled.","この項目の発動確率をプリセットに保持できないため、インポートを中止しました。","Пресет не может сохранить вероятность срабатывания этой записи. Импорт отменён.","프리셋에 이 항목의 발동 확률을 유지할 수 없어 가져오기를 취소했습니다.","พรีเซ็ตไม่สามารถเก็บความน่าจะเป็นในการเรียกใช้รายการนี้ได้ จึงยกเลิกการนำเข้าแล้ว"],
    ["预设无法保留此条目的剧情触发条件，已取消本次导入。","Presets cannot preserve this entry’s story trigger conditions. The import was canceled.","この項目のストーリー発動条件をプリセットに保持できないため、インポートを中止しました。","Пресет не может сохранить сюжетные условия срабатывания этой записи. Импорт отменён.","프리셋에 이 항목의 스토리 발동 조건을 유지할 수 없어 가져오기를 취소했습니다.","พรีเซ็ตไม่สามารถเก็บเงื่อนไขการเรียกใช้รายการนี้ตามเนื้อเรื่องได้ จึงยกเลิกการนำเข้าแล้ว"],
    ["预设结构无效，请检查文件中的字段。","Invalid preset structure. Check the fields in the file.","プリセットの構造が無効です。ファイル内の項目を確認してください。","Неверная структура пресета. Проверьте поля в файле.","프리셋 구조가 올바르지 않습니다. 파일의 항목을 확인하세요.","โครงสร้างพรีเซ็ตไม่ถูกต้อง โปรดตรวจสอบฟิลด์ในไฟล์"],
    ["预设编号无效，请克隆预设或重新导入。","Invalid preset ID. Clone the preset or import it again.","プリセット ID が無効です。複製するか、もう一度読み込んでください。","Неверный идентификатор пресета. Создайте копию пресета или импортируйте его снова.","프리셋 ID가 올바르지 않습니다. 프리셋을 복제하거나 다시 가져오세요.","รหัสพรีเซ็ตไม่ถูกต้อง โปรดทำสำเนาหรือนำเข้าพรีเซ็ตอีกครั้ง"],
    ["预设的创建或更新时间无效，请检查原文件。","The preset creation or update time is invalid. Check the original file.","プリセットの作成日時または更新日時が無効です。元のファイルを確認してください。","Некорректное время создания или изменения пресета. Проверьте исходный файл.","프리셋 생성 또는 수정 시간이 올바르지 않습니다. 원본 파일을 확인하세요.","เวลาสร้างหรือแก้ไขพรีเซ็ตไม่ถูกต้อง โปรดตรวจสอบไฟล์ต้นฉบับ"],
    ["预设备注无效，请使用不超过 65536 个字符的文本。","Use valid text of up to 65536 characters for the preset notes.","プリセットのメモには 65536 文字以内の有効なテキストを使ってください。","Введите допустимый текст заметки длиной до 65536 символов.","프리셋 메모에 유효한 문자로 65536자 이내의 내용을 입력하세요.","กรุณาใช้ข้อความที่ถูกต้องและยาวไม่เกิน 65536 อักขระในหมายเหตุพรีเซ็ต"],
    ["预设条目过多，请分批处理，每次最多 4096 条。","Too many presets. Process up to 4096 entries at a time.","プリセットが多すぎます。1 回につき 4096 件以内に分けてください。","Слишком много пресетов. Разделите их на группы до 4096 записей.","프리셋이 너무 많습니다. 한 번에 최대 4096개씩 나눠 처리하세요.","มีพรีเซ็ตมากเกินไป โปรดแบ่งเป็นชุด ชุดละไม่เกิน 4096 รายการ"],
    ["JSON 语法无效，请检查文件内容。","Invalid JSON syntax. Check the file contents.","JSON の構文が無効です。ファイルの内容を確認してください。","Ошибка синтаксиса JSON. Проверьте содержимое файла.","JSON 구문이 올바르지 않습니다. 파일 내용을 확인하세요.","ไวยากรณ์ JSON ไม่ถูกต้อง โปรดตรวจสอบเนื้อหาไฟล์"],
    ["文件格式不受支持。请选择叙翎集预设包 JSON、SillyTavern 提示词预设 JSON、世界书 JSON 或纯文本（.txt、.md）。","Unsupported file format. Choose a Quilvori preset pack, a SillyTavern prompt preset or a world book in JSON, or a .txt or .md file.","未対応の形式です。叙翎集のプリセット集、SillyTavern のプロンプトプリセット、ワールドブックのいずれかの JSON、またはテキストファイル（.txt、.md）を選んでください。","Формат файла не поддерживается. Выберите пакет пресетов Quilvori, пресет промптов SillyTavern или книгу мира в формате JSON либо текстовый файл .txt или .md.","지원하지 않는 파일 형식입니다. Quilvori 프리셋 묶음, SillyTavern 프롬프트 프리셋 또는 세계관 책의 JSON 파일이나 텍스트 파일(.txt, .md)을 선택하세요.","ไม่รองรับรูปแบบไฟล์นี้ โปรดเลือกชุดพรีเซ็ต Quilvori พรีเซ็ตพรอมต์ SillyTavern หรือสมุดโลกในรูปแบบ JSON หรือไฟล์ข้อความ .txt หรือ .md"],
    ["文件内没有可导入的条目。","The file has no entries to import.","ファイルに読み込める項目がありません。","В файле нет записей для импорта.","파일에 가져올 수 있는 항목이 없습니다.","ไฟล์นี้ไม่มีรายการที่นำเข้าได้"],
    ["文件含不安全的字段，已拒绝导入。","Import blocked because the file contains unsafe fields.","安全でない項目が含まれているため、読み込みを中止しました。","Импорт отменён из-за небезопасных полей в файле.","파일에 안전하지 않은 항목이 있어 가져오기를 중단했습니다.","ยกเลิกการนำเข้าเนื่องจากไฟล์มีฟิลด์ที่ไม่ปลอดภัย"],
    ["预设包版本不受支持，请使用第 1 版预设包。","Unsupported preset pack version. Use a version 1 pack.","このバージョンには対応していません。バージョン 1 のプリセット集を使ってください。","Версия пакета не поддерживается. Используйте пакет пресетов версии 1.","지원하지 않는 프리셋 묶음 버전입니다. 버전 1을 사용하세요.","ไม่รองรับชุดพรีเซ็ตเวอร์ชันนี้ โปรดใช้เวอร์ชัน 1"],
    ["提示词预设有无效字段，请检查提示块及其顺序。","Invalid prompt preset field. Check the prompt blocks and their order.","プロンプトプリセットに無効な項目があります。各ブロックと順序を確認してください。","В пресете промптов есть недопустимое поле. Проверьте блоки и их порядок.","프롬프트 프리셋에 올바르지 않은 항목이 있습니다. 프롬프트 블록과 순서를 확인하세요.","พรีเซ็ตพรอมต์มีฟิลด์ที่ไม่ถูกต้อง โปรดตรวจบล็อกพรอมต์และลำดับ"],
    ["未命名提示块","Untitled prompt","無題のプロンプト","Промпт без названия","제목 없는 프롬프트","พรอมต์ที่ไม่มีชื่อ"],
    ["未命名预设","Untitled preset","無題のプリセット","Пресет без названия","제목 없는 프리셋","พรีเซ็ตที่ไม่มีชื่อ"],
    ["此栏位已锁定，请先在角色卡中解锁。","This field is locked. Unlock it on the character card first.","この欄はロック中です。先にキャラクターカードで解除してください。","Поле заблокировано. Сначала разблокируйте его в карточке персонажа.","잠긴 항목입니다. 먼저 캐릭터 카드에서 잠금을 해제하세요.","ช่องนี้ถูกล็อกอยู่ โปรดปลดล็อกที่การ์ดตัวละครก่อน"],
    ["叙事视角与感官节奏总纲","Point of view and sensory rhythm","語りの視点と感覚描写のリズム","Точка зрения и ритм чувственных описаний","서술 시점과 감각 묘사의 리듬","มุมมองการเล่าเรื่องและจังหวะการรับรู้"],
    ["叙事视角与可知范围　____\n主导感官与场景线索　____\n节奏变化与停顿　____","Point of view and limits of knowledge ____\nPrimary sense and details of the scene ____\nChanges of pace and pauses ____","視点と知り得る範囲　____\n中心となる感覚と場面の手がかり　____\n緩急と間　____","Точка зрения и границы знания ____\nВедущее ощущение и детали сцены ____\nПеремены темпа и паузы ____","시점과 알 수 있는 범위 ____\n중심 감각과 장면의 단서 ____\n속도 변화와 쉼 ____","มุมมองและขอบเขตความรู้ ____\nประสาทสัมผัสหลักและรายละเอียดฉาก ____\nการเปลี่ยนจังหวะและช่วงหยุด ____"],
    ["角色互动层次与情感反应档案","Character interactions and emotional responses","関係の深まりと感情の反応","Развитие отношений и эмоциональные реакции","인물 관계의 변화와 감정 반응","พัฒนาการของความสัมพันธ์และการตอบสนองทางอารมณ์"],
    ["初识时的距离　____\n建立信任的契机　____\n情绪变化与外在反应　____","Initial distance between characters ____\nWhat builds trust ____\nEmotional shifts and outward reactions ____","初対面での距離感　____\n信頼が生まれるきっかけ　____\n感情の変化と表に出る反応　____","Дистанция при знакомстве ____\nЧто помогает доверию расти ____\nСмена эмоций и внешние реакции ____","첫 만남의 거리감 ____\n신뢰를 쌓는 계기 ____\n감정의 변화와 겉으로 드러나는 반응 ____","ระยะห่างเมื่อแรกพบ ____\nจุดเริ่มต้นของความไว้ใจ ____\nการเปลี่ยนแปลงทางอารมณ์และปฏิกิริยาที่แสดงออก ____"],
    ["题材基调与虚构叙事边界指令","Genre, tone and the bounds of the fictional world","ジャンル、基調、物語世界の境界","Жанр, тон и границы вымышленного мира","장르와 분위기, 허구 세계의 경계","แนวเรื่อง น้ำเสียง และขอบเขตของโลกสมมติ"],
    ["题材与叙事基调　____\n用词与句式　____\n虚构世界的边界　____","Genre and narrative tone ____\nDiction and sentence structure ____\nLimits of the fictional world ____","ジャンルと語りの基調　____\n語彙と文体　____\n物語世界の境界　____","Жанр и тон повествования ____\nЛексика и построение фраз ____\nГраницы вымышленного мира ____","장르와 서술 분위기 ____\n어휘와 문장 구조 ____\n허구 세계의 경계 ____","แนวเรื่องและน้ำเสียงการเล่า ____\nการเลือกคำและโครงสร้างประโยค ____\nขอบเขตของโลกสมมติ ____"],
    ["预设包过大，请分批导入或导出。","Preset pack too large. Import or export smaller batches.","プリセット集が大きすぎます。分割して読み込み、または書き出してください。","Пакет пресетов слишком велик. Импортируйте или экспортируйте его по частям.","프리셋 묶음이 너무 큽니다. 나누어 가져오거나 내보내세요.","ชุดพรีเซ็ตใหญ่เกินไป โปรดแบ่งนำเข้าหรือส่งออกเป็นชุดย่อย"],
    ["模型返回的预设改配结果不完整，请重新改配。","The model returned an incomplete preset. Try adapting it again.","モデルの改稿結果が不完全です。もう一度調整してください。","Модель вернула неполный результат. Повторите адаптацию.","모델이 불완전한 결과를 반환했습니다. 다시 조정하세요.","โมเดลส่งผลการปรับพรีเซ็ตมาไม่ครบ โปรดลองปรับอีกครั้ง"],
    ["预设改配","Adapt preset","プリセットを調整","Адаптация пресета","프리셋 조정","ปรับพรีเซ็ต"],
    ["编辑预设前","Before editing a preset","プリセット編集前","До изменения пресета","프리셋 편집 전","ก่อนแก้ไขพรีเซ็ต"],
    ["请先选择目标世界书。","Choose a destination world book first.","書き込み先のワールドブックを選んでください。","Сначала выберите книгу мира для вставки.","먼저 적용할 세계관 책을 선택하세요.","กรุณาเลือกสมุดโลกปลายทางก่อน"],
    ["仍有旧名，请更正后再写入。","Old names remain. Correct them before saving.","旧名が残っています。修正してから書き込んでください。","Остались старые имена. Исправьте их до сохранения.","이전 이름이 남아 있습니다. 수정한 뒤 저장하세요.","ยังมีชื่อเดิมอยู่ โปรดแก้ไขก่อนบันทึก"],
    ["套用预设前","Before applying a preset","プリセット適用前","До применения пресета","프리셋 적용 전","ก่อนใช้พรีเซ็ต"],
    ["新条目已有引用，请先解除引用。","The new entry is in use. Remove its references first.","新しい項目は参照されています。先に参照を解除してください。","На новую запись ссылаются другие материалы. Сначала удалите ссылки.","새 항목이 다른 곳에서 참조되고 있습니다. 먼저 참조를 해제하세요.","มีการอ้างถึงรายการใหม่ โปรดยกเลิกการอ้างอิงก่อน"],
    ["叙事法则","Narrative rules","語りの規則","Правила повествования","서술 규칙","กฎการเล่าเรื่อง"],
    ["世界公理","World axioms","世界の原則","Аксиомы мира","세계관 원칙","สัจพจน์ของโลก"],
    ["人设模式","Character patterns","人物設定の型","Типажи персонажей","인물 설정 유형","แบบแผนตัวละคร"],
    ["文风指南","Style guide","文体ガイド","Руководство по стилю","문체 지침","คู่มือสำนวน"],
    ["外貌锚点","Appearance anchors","外見の要点","Опорные черты внешности","외모 핵심 설정","ลักษณะภายนอกหลัก"],
    ["世界书新条目","New world-book entry","ワールドブックの新規項目","Новая запись книги мира","새 세계관 책 항목","รายการใหม่ในสมุดโลก"],
    ["触发与注入设置","Activation and insertion","発動と挿入の設定","Активация и вставка","발동 및 삽입 설정","การเรียกใช้และการแทรก"],
    ["预设注入位置","Preset insertion point","プリセットの挿入位置","Место вставки пресета","프리셋 삽입 위치","จุดแทรกพรีเซ็ต"],
    ["条目分类","Entry category","項目の分類","Категория записи","항목 분류","หมวดหมู่รายการ"],
    ["主关键词（每行一个）","Primary keywords, one per line","主キーワード（1 行に 1 つ）","Основные ключи, по одному в строке","주요 키워드 (한 줄에 하나씩)","คีย์เวิร์ดหลัก บรรทัดละหนึ่งคำ"],
    ["次关键词（每行一个）","Secondary keywords, one per line","副キーワード（1 行に 1 つ）","Дополнительные ключи, по одному в строке","보조 키워드 (한 줄에 하나씩)","คีย์เวิร์ดรอง บรรทัดละหนึ่งคำ"],
    ["编辑预设","Edit preset","プリセットを編集","Изменить пресет","프리셋 편집","แก้ไขพรีเซ็ต"],
    ["存为预设","Save as preset","プリセットとして保存","Сохранить как пресет","프리셋으로 저장","บันทึกเป็นพรีเซ็ต"],
    ["保存预设","Save preset","プリセットを保存","Сохранить пресет","프리셋 저장","บันทึกพรีเซ็ต"],
    ["预设已保存。","Preset saved.","プリセットを保存しました。","Пресет сохранён.","프리셋을 저장했습니다.","บันทึกพรีเซ็ตแล้ว"],
    ["预设名称","Preset name","プリセット名","Название пресета","프리셋 이름","ชื่อพรีเซ็ต"],
    ["预设分类","Preset category","プリセットの分類","Категория пресета","프리셋 분류","หมวดหมู่พรีเซ็ต"],
    ["默认写入位置","Default destination","既定の書き込み先","Место вставки по умолчанию","기본 적용 위치","ตำแหน่งเริ่มต้น"],
    ["原角色名与昵称（每行一个）","Original name and nicknames, one per line","元の名前と愛称（1 行に 1 つ）","Исходное имя и прозвища, по одному в строке","기존 인물 이름과 별명 (한 줄에 하나씩)","ชื่อเดิมและชื่อเล่นของตัวละคร บรรทัดละหนึ่งชื่อ"],
    ["预设备注","Preset notes","プリセットのメモ","Заметки к пресету","프리셋 메모","หมายเหตุพรีเซ็ต"],
    ["预设正文","Preset text","プリセット本文","Текст пресета","프리셋 본문","เนื้อหาพรีเซ็ต"],
    ["删除预设","Delete preset","プリセットを削除","Удалить пресет","프리셋 삭제","ลบพรีเซ็ต"],
    ["确认删除这条本地预设？","Delete this local preset?","この端末のプリセットを削除しますか？","Удалить этот локальный пресет?","이 로컬 프리셋을 삭제할까요?","ลบพรีเซ็ตนี้ออกจากเครื่องหรือไม่"],
    ["确认删除预设","Confirm preset deletion","プリセットの削除を確定","Подтвердить удаление пресета","프리셋 삭제 확인","ยืนยันการลบพรีเซ็ต"],
    ["预设已删除。","Preset deleted.","プリセットを削除しました。","Пресет удалён.","프리셋을 삭제했습니다.","ลบพรีเซ็ตแล้ว"],
    ["预设已导入，重号项已分配新编号。","Presets imported. Conflicting IDs were reassigned.","プリセットを読み込みました。重複する ID は再割り当てしました。","Пресеты импортированы. Совпадающие идентификаторы заменены.","프리셋을 가져왔습니다. 중복된 ID에는 새 번호가 할당되었습니다.","นำเข้าพรีเซ็ตแล้ว รายการที่มีรหัสซ้ำได้รับรหัสใหม่"],
    ["内置骨架","Built-in template","内蔵テンプレート","Встроенный шаблон","기본 템플릿","แม่แบบที่มีให้"],
    ["本地预设","Local preset","ローカルプリセット","Локальный пресет","로컬 프리셋","พรีเซ็ตในเครื่อง"],
    ["选择此预设","Select this preset","このプリセットを選択","Выбрать этот пресет","이 프리셋 선택","เลือกพรีเซ็ตนี้"],
    ["套用预设","Apply preset","プリセットを適用","Применить пресет","프리셋 적용","ใช้พรีเซ็ต"],
    ["克隆到本地库","Copy to local library","ローカルライブラリに複製","Скопировать в локальную библиотеку","로컬 라이브러리에 복사","คัดลอกไปยังคลังในเครื่อง"],
    ["规则与人设预设库","Rule and character presets","ルールと人物設定のプリセット集","Пресеты правил и персонажей","규칙 및 인물 설정 프리셋","คลังพรีเซ็ตกฎและตัวละคร"],
    ["导出全部预设","Export all presets","すべてのプリセットを書き出す","Экспортировать все пресеты","모든 프리셋 내보내기","ส่งออกพรีเซ็ตทั้งหมด"],
    ["导入预设包","Import preset pack","プリセット集を読み込む","Импортировать пакет пресетов","프리셋 묶음 가져오기","นำเข้าชุดพรีเซ็ต"],
    ["挑选要导入的预设","Choose presets to import","読み込むプリセットを選択","Выбор пресетов для импорта","가져올 프리셋 선택","เลือกพรีเซ็ตที่จะนำเข้า"],
    ["保留各自分类","Keep original categories","元の分類を保持","Сохранить исходные категории","기존 분류 유지","คงหมวดหมู่เดิมของแต่ละรายการ"],
    ["取消全选","Deselect all","すべての選択を解除","Снять выделение","전체 선택 해제","ยกเลิกการเลือกทั้งหมด"],
    ["预览正文","Preview text","本文をプレビュー","Просмотр текста","본문 미리 보기","ดูตัวอย่างเนื้อหา"],
    ["导入选中项","Import selected","選択した項目を読み込む","Импортировать выбранное","선택 항목 가져오기","นำเข้ารายการที่เลือก"],
    ["已导入选中的预设。","Selected presets imported.","選択したプリセットを読み込みました。","Выбранные пресеты импортированы.","선택한 프리셋을 가져왔습니다.","นำเข้าพรีเซ็ตที่เลือกแล้ว"],
    ["撤销上次预设操作","Undo last preset action","直前のプリセット操作を取り消す","Отменить последнее действие с пресетом","마지막 프리셋 작업 실행 취소","เลิกทำการเปลี่ยนพรีเซ็ตครั้งล่าสุด"],
    ["预设操作已撤销。","Preset action undone.","プリセット操作を取り消しました。","Действие с пресетом отменено.","프리셋 작업을 취소했습니다.","เลิกทำการเปลี่ยนพรีเซ็ตแล้ว"],
    ["搜索预设名称、正文或备注","Search names, text or notes","プリセット名、本文、メモを検索","Поиск по названию, тексту или заметкам","프리셋 이름, 본문, 메모 검색","ค้นหาชื่อ เนื้อหา หรือหมายเหตุ"],
    ["没有匹配的预设。","No matching presets.","一致するプリセットはありません。","Подходящих пресетов нет.","일치하는 프리셋이 없습니다.","ไม่พบพรีเซ็ตที่ตรงกัน"],
    ["显示更多预设","Show more presets","プリセットをさらに表示","Показать ещё пресеты","프리셋 더 보기","แสดงพรีเซ็ตเพิ่มเติม"],
    ["附上外貌参考（可选）","Include appearance references (optional)","外見資料を添付（任意）","Добавить описание внешности (необязательно)","외모 참고 자료 첨부 (선택 사항)","แนบข้อมูลรูปลักษณ์ (ไม่บังคับ)"],
    ["查看将发送的片段","Review passages to send","送信する抜粋を確認","Проверить отправляемые фрагменты","보낼 문단 확인","ดูข้อความที่จะส่ง"],
    ["套用与跨主角改配","Apply or adapt for a new protagonist","適用と主人公に合わせた調整","Применение и адаптация под нового героя","다른 주인공에 맞게 조정 및 적용","ใช้หรือปรับให้เข้ากับตัวเอกใหม่"],
    ["追加到末尾","Append to the end","末尾に追加","Добавить в конец","끝에 추가","เพิ่มต่อท้าย"],
    ["覆盖写入","Replace current text","上書きする","Заменить текущий текст","기존 본문 덮어쓰기","แทนที่ข้อความเดิม"],
    ["落盘后立即上只读锁","Lock the entry after saving","保存後すぐに読み取り専用にする","Заблокировать запись после сохранения","저장 직후 읽기 전용으로 잠그기","ล็อกรายการให้อ่านอย่างเดียวหลังบันทึก"],
    ["写入位置","Destination","書き込み先","Место вставки","적용 위치","ตำแหน่งที่จะใช้"],
    ["本地变量替换","Local name replacement","端末内で名前を置換","Локальная замена имён","로컬 이름 치환","แทนที่ชื่อในเครื่อง"],
    ["语义智能改配","AI adaptation","AI で設定に合わせて調整","Адаптация с помощью ИИ","AI 문맥 조정","ปรับตามบริบทด้วย AI"],
    ["附上参考世界书（可选）","Attach a reference world book (optional)","参考ワールドブックを添付（任意）","Добавить справочную книгу мира (необязательно)","참고 세계관 책 첨부 (선택 사항)","แนบสมุดโลกอ้างอิง (ไม่บังคับ)"],
    ["改配批注（可选）","Adaptation notes (optional)","調整についての指示（任意）","Пожелания к адаптации (необязательно)","조정 지침 (선택 사항)","คำแนะนำในการปรับ (ไม่บังคับ)"],
    ["模型将收到预设正文、目标角色卡的文本和你选择的参考资料。","The model receives the preset text, the target card text and the references you select.","モデルにはプリセット本文、対象カードのテキスト、選択した資料を送信します。","Модель получит текст пресета, текст выбранной карточки и отмеченные вами материалы.","모델에 프리셋 본문, 대상 카드의 텍스트와 선택한 참고 자료가 전송됩니다.","โมเดลจะได้รับเนื้อหาพรีเซ็ต ข้อความในการ์ดปลายทาง และข้อมูลอ้างอิงที่เลือก"],
    ["新昵称","New nickname","新しい愛称","Новое прозвище","새 별명","ชื่อเล่นใหม่"],
    ["新主角名","New protagonist name","新しい主人公の名前","Имя нового героя","새 주인공 이름","ชื่อตัวเอกใหม่"],
    ["生成改配预览","Preview adaptation","調整結果をプレビュー","Предпросмотр адаптации","조정 결과 미리 보기","ดูตัวอย่างการปรับ"],
    ["本地替换不消耗 Token，空白映射将保留原词。","Local replacement uses no tokens. Blank mappings leave the original words in place.","端末内での置換はトークンを消費しません。空欄の語は元のまま残ります。","Локальная замена не расходует токены. Пустые подстановки оставят прежние слова.","로컬 치환은 토큰을 소모하지 않습니다. 빈칸은 기존 표현을 유지합니다.","การแทนที่ในเครื่องไม่ใช้โทเคน ช่องที่เว้นว่างจะคงคำเดิมไว้"],
    ["按目标角色设定改配，确认预览后才写入。","Adapt to the target character. Nothing is saved until you confirm the preview.","対象の人物設定に合わせて調整します。プレビューで確定してから書き込みます。","Адаптация учитывает образ нового героя. Сохранение произойдёт после подтверждения.","대상 캐릭터의 설정에 맞게 조정합니다. 미리 보기를 확인한 뒤에만 저장됩니다.","ปรับตามข้อมูลตัวละครปลายทาง ระบบจะบันทึกเมื่อคุณยืนยันตัวอย่างแล้วเท่านั้น"],
    ["改配方式","Adaptation method","調整方法","Способ адаптации","조정 방식","วิธีปรับ"],
    ["返回预设库","Back to presets","プリセット集に戻る","К списку пресетов","프리셋 목록으로 돌아가기","กลับไปยังคลังพรีเซ็ต"],
    ["正在改配预设…","Adapting preset…","プリセットを調整中…","Адаптация пресета…","프리셋 조정 중…","กำลังปรับพรีเซ็ต…"],
    ["重新改配","Adapt again","もう一度調整","Повторить адаптацию","다시 조정","ปรับอีกครั้ง"],
    ["预设原文","Original preset","プリセット原文","Исходный текст пресета","프리셋 원문","ต้นฉบับพรีเซ็ต"],
    ["改配结果（可手改）","Adapted text (editable)","調整結果（編集可）","Результат адаптации (можно править)","조정한 본문 (수정 가능)","ข้อความที่ปรับแล้ว (แก้ไขได้)"],
    ["确认写入","Confirm and save","書き込みを確定","Подтвердить и сохранить","확인 후 저장","ยืนยันและบันทึก"],
    ["预设已写入。","Preset applied.","プリセットを適用しました。","Пресет применён.","프리셋을 적용했습니다.","ใช้พรีเซ็ตแล้ว"],
    ["请先填写新主角名或昵称。","Enter the new protagonist’s name or nickname first.","新しい主人公の名前か愛称を入力してください。","Сначала введите имя или прозвище нового героя.","먼저 새 주인공의 이름이나 별명을 입력하세요.","โปรดกรอกชื่อหรือชื่อเล่นของตัวเอกใหม่ก่อน"],
    ["旧名残留","Old names remaining","残っている旧名","Оставшиеся старые имена","남아 있는 이전 이름","ชื่อเดิมที่ยังเหลืออยู่"],
    ["局部替换为新名","Replace remaining names locally","残った名前を端末内で置換","Заменить оставшиеся имена локально","남은 이름을 로컬에서 치환","แทนที่ชื่อที่เหลือในเครื่อง"],
    ["新条目名称","New entry name","新しい項目名","Название новой записи","새 항목 이름","ชื่อรายการใหม่"],
    ["查看目标栏位当前原文","View the current field text","書き込み先の原文を確認","Показать текущий текст поля","대상 항목의 현재 본문 보기","ดูข้อความปัจจุบันในช่องปลายทาง"],
  ];
  const templates={
    'preset.invalidRow':['第 {number} 条 · {reason}','Entry {number} · {reason}','{number} 件目 · {reason}','Запись {number} · {reason}','{number}번째 항목 · {reason}','รายการที่ {number} · {reason}'],
    'preset.badPromptField':['提示词预设字段 {field} 无效，请检查原文件。','Invalid prompt preset field {field}. Check the source file.','プロンプトプリセットの {field} が無効です。元のファイルを確認してください。','Недопустимое поле {field} в пресете промптов. Проверьте исходный файл.','프롬프트 프리셋의 {field} 항목이 올바르지 않습니다. 원본 파일을 확인하세요.','ฟิลด์ {field} ในพรีเซ็ตพรอมต์ไม่ถูกต้อง โปรดตรวจสอบไฟล์ต้นฉบับ'],
    'preset.importSelection':['已选 {count} / {total} 条','{count} of {total} selected','{total} 件中 {count} 件を選択','Выбрано {count} из {total}','{total}개 중 {count}개 선택','เลือกแล้ว {count} จาก {total} รายการ'],
  };
  const translate=values=>Object.fromEntries(languages.map((lang,i)=>[lang,values[i]]));
  root.TAI18n.add(Object.fromEntries(rows.map(row=>[row[0],translate(row)])),
    Object.fromEntries(Object.entries(templates).map(([key,values])=>[key,translate(values)])));
})(globalThis);
/* One local dialog for library management, field capture and reviewed writes. */
(function(root){
  'use strict';
  const core=()=>root.TAAuthoringPresets,ui=()=>root.TAUI,store=()=>root.TAStore;
  const lib=()=>ui().state.lib,t=(key,vars)=>ui().t(key,vars);
  const owner=()=>root.TALibraryDB?.identity?.() ?? null;
  const categories={narrative_law:'叙事法则',world_axiom:'世界公理',persona_pattern:'人设模式',
    style_guide:'文风指南',appearance_anchor:'外貌锚点',other:'其他'};
  const kinds={character_field:'角色卡栏位',world_entry:'世界书新条目'};
  let active,lastReceipt;
  function rememberReceipt(receipt){
    if(receipt?.kind==='authoringPresets' && receipt.owner===owner())lastReceipt=receipt;
  }
  function node(tag,content,cls){
    const element=document.createElement(tag);
    if(content!=null)element.textContent=content;
    if(cls)element.className=cls;
    return element;
  }
  function authored(tag,text,cls){
    const element=node(tag,text,cls);element.dataset.noTranslate='';return element;
  }
  function mark(element,key,value=''){
    element.setAttribute('data-preset-'+key,String(value));return element;
  }
  function button(key,action,attribute,value='',primary=false){
    const element=mark(node('button',t(key),'btn btn-small'+(primary?' btn-primary':'')),attribute,value);
    element.type='button';element.onclick=action;return element;
  }
  function group(cls,...children){
    const element=node('div',null,cls);element.append(...children);return element;
  }
  const actions=(...children)=>group('row preset-actions',...children);
  const grid=(...children)=>group('preset-grid',...children);
  function field(key,input){
    const label=node('label',null,'field');
    label.append(node('span',t(key),'field-label'),input);return label;
  }
  function check(key,input,raw=false){
    const label=node('label',null,'check');
    label.append(input,raw?authored('span',key):node('span',t(key)));return label;
  }
  function edit(key,value,rows=0){
    const control=mark(authored(rows?'textarea':'input'),key);
    if(rows)control.rows=rows;else control.type='text';
    control.value=value ?? '';return control;
  }
  const lines=s=>s.replace(/\r\n?/g,'\n');
  const exact=(control,original)=>lines(original ?? '')===control.value?original ?? '':control.value;
  const list=(control,original=[])=>lines(original.join('\n'))===control.value?original.slice():
    control.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  function checkbox(key,checked=false,value=''){
    const control=mark(node('input'),key,value);control.type='checkbox';control.checked=checked;return control;
  }
  function select(key,choices,selected){
    const control=mark(node('select'),key);
    for(const [id,label] of Object.entries(choices))control.add(new Option(t(label),id));
    control.value=selected;return control;
  }
  function fieldPicker(value){
    return select('field',Object.fromEntries(core().fields.map(key=>[key,root.NIJANAI.CARD_FIELDS[key]])),value ?? 'system_prompt');
  }
  function workPicker(key,items,id){
    const control=mark(authored('select'),key);
    control.add(new Option(t('不选用'),''));
    const duplicates=root.TAWorkRelations.duplicateNames(items);
    for(const row of items)control.add(new Option(root.TAWorkPage.itemLabel(row,duplicates),store().idKey(row.id)));
    control.value=store().idKey(store().byId(items,id)?.id) ?? '';return control;
  }
  const cardBook=card=>card?.embeddedBookId ?? card?.source?.embeddedBookId;
  const readers=bookId=>lib().characters.filter(card=>store().sameId(cardBook(card),bookId));

  function metadata(source){
    const meta=core().entryMeta(source),host=node('details',null,'stack');
    const constant=checkbox('constant',meta.constant),enabled=checkbox('enabled',meta.enabled),selective=checkbox('selective',meta.selective);
    const pos=select('position',Object.fromEntries(root.TAFormats.POSITIONS.map(p=>[p.id,p.label])),meta.position);
    const depth=edit('depth',meta.depth),order=edit('order',meta.order),category=edit('entry-category',meta.category);
    depth.type=order.type='number';depth.min='0';
    const outlet=edit('outlet',meta.outletName),outletField=field('出口名称',outlet);
    pos.onchange=()=>{outletField.hidden=pos.value!=='outlet';};
    pos.onchange();
    if(pos.value==='outlet' && !outlet.value.trim())host.open=true;
    const keys=edit('keys',meta.keys.join('\n'),3),secondary=edit('secondary',meta.secondaryKeys.join('\n'),3);
    host.append(node('summary',t('触发与注入设置')),
      actions(check('常驻',constant),check('启用',enabled),check('选择性',selective)),
      grid(field('片段注入位置',pos),outletField,field('深度',depth),field('顺序',order),field('条目分类',category)),
      grid(field('主关键词（每行一个）',keys),field('次关键词（每行一个）',secondary)));
    return {host,read:()=>({...meta,constant:constant.checked,enabled:enabled.checked,selective:selective.checked,position:pos.value,
      ...(outlet.value || meta.outletName!==undefined?{outletName:outlet.value}:{}),
      depth:depth.valueAsNumber,order:order.valueAsNumber,keys:list(keys,meta.keys),secondaryKeys:list(secondary,meta.secondaryKeys),
      ...(category.value || meta.category!==undefined?{category:category.value}:{})})};
  }

  function open(options={}){
    if(active?.open)return active;
    return mount(options);
  }
  function renderInline(pane,options={}){
    return mount(options,pane);
  }
  function mount(options,pane){
    const identity=owner(),dialog=node(pane?'section':'dialog',null,'authoring-presets');
    if(!pane)active=dialog;
    if(lastReceipt?.owner!==identity || lastReceipt?.kind==='authoringPresets' &&
      !store().sameValue(lastReceipt.after,lib().authoringPresets))lastReceipt=null;
    let category='',query='',controller=null,busy=false;
    const title=node('h2'),status=mark(authored('p','','help'),'status'),body=node('fieldset',null,'preset-body stack');
    title.id=pane?'fragment-title':'preset-title';dialog.setAttribute('aria-labelledby',title.id);
    status.setAttribute('role','status');status.hidden=true;
    const close=button('关闭',dismiss,'close'),stop=button('停止',()=>controller?.abort(),'stop');
    stop.hidden=true;
    close.hidden=!!pane;
    dialog.append(group('preset-head',title,actions(stop,close)),status,body);
    const live=()=>{
      if(identity!==owner() || (pane?!dialog.isConnected:active!==dialog || !dialog.open))throw Error('资料库已变化，请重新打开。');
    };
    // A hidden window may defer the native close event until it is visible again.
    function dismiss(){
      controller?.abort();
      if(dialog.open)dialog.close();
      dialog.remove();
      if(active===dialog)active=null;
    }
    dialog.oncancel=event=>{
      event.preventDefault();
      if(!busy || controller)dismiss();
    };
    dialog.onclose=dismiss;
    function notice(text='',error=false){
      status.textContent=text;status.hidden=!text;status.classList.toggle('preset-warning',error);
      if(error)status.scrollIntoView({block:'nearest'});
    }
    function failure(error){notice(t(error.message || String(error)),true);}
    function page(key){
      title.textContent=t(key);body.replaceChildren();notice();dialog.scrollTop=0;
    }
    async function transaction(action,message){
      if(busy)return;
      try{
        live();busy=true;close.disabled=body.disabled=true;
        const prior=lastReceipt,receipt=await action();
        const change=receipt ?? prior;
        lastReceipt=receipt;
        if(change?.kind!=='authoringPresets'){
          if(!pane)ui().renderStage();
          options.onApplied?.(change);
        }
        if(pane){
          // This list reads the newly committed library. Rebind the live stage
          // so commitLibrary's deferred refresh won't discard its status.
          live();ui().bindWork();
        }
        category='';query='';browse();notice(t(message));
        if(pane)status.scrollIntoView({block:'nearest'});
      }catch(error){failure(error);}
      finally{busy=false;close.disabled=body.disabled=false;}
    }
    function saveForm(preset,expected,heading='存为片段'){
      page(expected?'编辑片段':heading);
      const name=edit('name',preset.name),cat=select('category',categories,preset.category);
      const target=select('kind',kinds,preset.targetKind),targetField=fieldPicker(preset.targetField);
      const scope=field('角色卡栏位',targetField),meta=metadata(preset.entryMeta);
      const names=edit('source-names',preset.sourceNames.join('\n'),2),notes=edit('notes',preset.notes,2);
      const content=edit('content',preset.content,9);
      name.maxLength=1024;content.maxLength=core().limits.content;notes.maxLength=65536;
      const toggle=()=>{scope.hidden=target.value!=='character_field';meta.host.hidden=!scope.hidden;};
      target.onchange=toggle;toggle();
      const save=button('保存片段',()=>transaction(()=>{
        const row={...preset,name:name.value.trim(),category:cat.value,targetKind:target.value,
          sourceNames:names.value===preset.sourceNames.join('\n')?preset.sourceNames.slice():
            names.value.split(/[\n,，、]/).map(s=>s.trim()).filter(Boolean),content:exact(content,preset.content)};
        if(notes.value || preset.notes!==undefined)row.notes=exact(notes,preset.notes);
        if(target.value==='world_entry'){row.entryMeta=meta.read();delete row.targetField;}
        else{row.targetField=targetField.value;delete row.entryMeta;}
        return core().save(row,expected);
      },'片段已保存。'),'save','',true);
      body.append(grid(field('片段名称',name),field('片段分类',cat),field('默认写入位置',target),scope),meta.host,
        grid(field('原角色名与昵称（每行一个）',names),field('片段备注',notes)),field('片段正文',content),
        actions(button('取消',browse,'back'),save));
      name.focus();
    }
    function discard(preset){
      page('删除片段');body.append(authored('strong',preset.name),node('p',t('确认删除这条本地片段？')),
        actions(button('取消',browse,'back'),button('确认删除片段',()=>transaction(()=>core().remove(preset),'片段已删除。'),'confirm-delete')));
    }
    function download(rows){
      try{
        live();
        const name=Array.isArray(rows)?'quilvori-authoring-presets':ui().safeName(rows.name);
        ui().downloadText(name+'.json',JSON.stringify(core().exportPackage(rows)),'application/json;charset=utf-8');
      }catch(error){failure(error);}
    }
    function chooseImport(presets){
      page('挑选要导入的片段');
      const first=presets[0],selected=presets.map(()=>true);
      const category=select('import-category',{'':'保留各自分类',...categories},
        presets.every(row=>row.category===first.category)?first.category:'');
      const target=select('import-kind',kinds,first.targetKind),targetField=fieldPicker(first.targetField);
      const scope=field('角色卡栏位',targetField),count=mark(node('span',null,'preset-meta'),'import-count');
      const outlet=edit('import-outlet',''),repair=field('为缺少出口名的已选条目补填出口名称',outlet);
      outlet.maxLength=4096;
      outlet.oninput=()=>notice();
      const needsOutlet=row=>row.entryMeta?.position==='outlet' && !row.entryMeta.outletName?.trim();
      count.setAttribute('role','status');
      target.onchange=update;
      const list=node('div',null,'preset-list preset-import-list');
      const confirm=button('导入选中项',()=>{
        if(!repair.hidden && !outlet.value.trim()){
          notice(t('缺少出口名'),true);outlet.focus();return;
        }
        return transaction(saveSelection,'已导入选中的片段。');
      },'import-confirm','',true);
      function saveSelection(){
        const rows=presets.filter((_,i)=>selected[i]).map(source=>{
          const row={...source,category:category.value || source.category,targetKind:target.value};
          if(target.value==='world_entry'){
            row.entryMeta=needsOutlet(source)?{...source.entryMeta,outletName:outlet.value.trim()}:source.entryMeta ?? core().entryMeta();
            delete row.targetField;
          }else{
            row.targetField=targetField.value;delete row.entryMeta;
          }
          return row;
        });
        return core().saveBatch(rows);
      }
      function update(){
        const checked=selected.filter(Boolean).length;
        notice();
        scope.hidden=target.value!=='character_field';
        repair.hidden=target.value!=='world_entry' || !presets.some((row,i)=>selected[i] && needsOutlet(row));
        count.textContent=t('preset.importSelection',{count:checked,total:presets.length});
        confirm.disabled=!checked;
      }
      function toggleAll(checked){
        selected.fill(checked);
        for(const box of list.querySelectorAll('[data-preset-import-row]'))box.checked=checked;
        update();
      }
      let next=0;
      function more(){
        const end=Math.min(next+24,presets.length);
        for(;next<end;next++){
          const i=next,row=presets[i],box=checkbox('import-row',selected[i],i);
          box.onchange=()=>{selected[i]=box.checked;update();};
          const article=node('article',null,'preset-item'),details=node('details');
          details.append(node('summary',t('预览正文')),mark(authored('pre',row.content),'import-preview',i));
          article.append(check(row.name,box,true),details);list.append(article);
        }
        if(next<presets.length){
          const show=button('显示更多片段',()=>{show.remove();more();},'import-more');
          list.append(show);
        }
      }
      body.append(grid(field('片段分类',category),field('默认写入位置',target),scope,repair),
        actions(button('全选',()=>toggleAll(true),'import-all'),button('取消全选',()=>toggleAll(false),'import-none'),count),
        list,actions(button('返回片段库',browse,'back'),confirm));
      more();update();category.focus();
    }
    async function upload(event){
      const opener=event.currentTarget;
      if(busy || opener.disabled)return;
      opener.disabled=true;
      try{
        const file=await ui().pickFile('.json,.txt,.md,application/json,text/plain,text/markdown',false);
        if(!file || !body.contains(opener))return;
        if(file.size>core().limits.bytes)throw Error('片段包过大，请分批导入或导出。');
        const text=await ui().readText(file);
        live();
        if(!body.contains(opener))return;
        const {kind,...result}=core().inspectImport(text,file.name,lib().authoringPresets);
        if(kind==='package')await transaction(()=>core().importPackage(result),'片段已导入，重号项已分配新编号。');
        else if(kind==='text')saveForm(result.preset,null,'新建片段');
        else chooseImport(result.presets);
      }catch(error){if(body.contains(opener))failure(error);}
      finally{opener.disabled=false;}
    }
    function item(row,builtin){
      const preset=structuredClone(row),article=mark(node('article',null,'preset-item'),'item',preset.id);
      const header=node('details'),caption=node('summary');
      caption.append(authored('strong',preset.name));
      header.append(caption);
      const type=preset.targetField?root.NIJANAI.CARD_FIELDS[preset.targetField]:kinds[preset.targetKind];
      const labels=[t(builtin?'内置骨架':'本地片段'),t(categories[preset.category]),t(type)];
      header.append(authored('pre',preset.content));
      if(preset.notes)header.append(authored('p',preset.notes));
      if(preset.sourceNames.length)header.append(authored('p',preset.sourceNames.join(' · ')));
      const tools=actions(button(options.onSelect?'选择此片段':'套用片段',()=>{
        try{
          live();
          if(!store().sameValue(preset,core().byId(lib(),preset.id)))throw Error('资料库已变化，请重新打开。');
          if(options.onSelect){options.onSelect(preset);dismiss();}
          else adaptForm(preset);
        }catch(error){failure(error);}
      },'apply',preset.id,true));
      if(builtin)tools.append(button('克隆到本地库',()=>transaction(
        ()=>core().save({...preset,...core().fresh()}),'片段已保存。'),'clone',preset.id));
      else tools.append(button('编辑',()=>saveForm(preset,preset),'edit',preset.id),
        button('删除',()=>discard(preset),'delete',preset.id));
      tools.append(button('导出 JSON',()=>download(preset),'export',preset.id));
      if(!options.onSelect)tools.append(button('送入积木缝合器',()=>{
        try{
          live();
          if(!store().sameValue(preset,core().byId(lib(),preset.id)))throw Error('资料库已变化，请重新打开。');
          if(!pane)dismiss();
          (options.onSendToStitch ?? root.TAChatPresetPanel.fromFragment)(preset);
        }catch(error){failure(error);}
      },'stitch',preset.id));
      article.append(header,node('small',labels.join(' · '),'preset-meta'),tools);
      return article;
    }
    function browse(){
      page('写卡片段库');
      const search=edit('search',query),filter=select('filter',{'':'全部',...categories},category);
      search.type='search';
      const list=node('div',null,'preset-list'),all=button('导出全部片段',()=>download(lib().authoringPresets),'export-all');
      all.disabled=!lib().authoringPresets.length;
      const tools=actions(button('新建片段',()=>saveForm({...core().fresh(),name:'',category:category || 'other',
        targetKind:options.targetKind ?? 'character_field',sourceNames:[],content:''}),'new','',true),
        button('导入文件',upload,'import'),all);
      if(lastReceipt)tools.append(button('撤销上次片段操作',()=>transaction(()=>core().undo(lastReceipt),
        lastReceipt.kind!=='authoringPresets'?'已撤销上次操作。':'片段操作已撤销。'),'undo'));
      body.append(tools,grid(field('搜索片段名称、正文或备注',search),field('片段分类',filter)),list);
      function render(){
        category=filter.value;query=search.value;list.replaceChildren();
        const needle=query.trim().toLocaleLowerCase();
        const rows=[...lib().authoringPresets,...core().builtins()].filter(p=>
          (!category || p.category===category) && (!needle || [p.name,p.content,p.notes,...p.sourceNames]
            .some(s=>s?.toLocaleLowerCase().includes(needle))));
        if(!rows.length)list.append(node('p',t('没有匹配的片段。'),'help'));
        let count=0;
        function more(){
          const next=rows.slice(count,count+24);count+=next.length;
          for(const row of next)list.append(item(row,core().isBuiltin(row.id)));
          if(count<rows.length){
            const buttonMore=button('显示更多片段',()=>{buttonMore.remove();more();},'more');
            list.append(buttonMore);
          }
        }
        more();
      }
      filter.onchange=search.oninput=render;render();
    }

    function appearance(){
      const host=node('details'),rows=[];
      host.append(node('summary',t('附上外貌参考（可选）')));
      for(const doc of lib().writingReferences || []){
        const selection=store().byId(options.writingSelections,doc.id);
        // A pinned passage is local-only. A checked source sends only those
        // passages, never the rest of the attached document.
        if(selection && (root.TAWritingReferences.isPin(selection) || selection.edition!==doc.edition ||
           !root.TAWritingReferences.matchesSelection(doc,selection.parts)))continue;
        if(doc.category!=='appearance' && !selection?.parts.length)continue;
        const parts=selection?.parts.length?selection.parts:root.TAWritingReferences.select(doc,doc.parts.map(p=>p.key));
        const box=checkbox('reference');box.value=store().idKey(doc.id);
        const details=node('details');details.append(node('summary',t('查看将发送的片段')));
        details.ontoggle=()=>{
          if(details.open && !details.querySelector('pre'))details.append(authored('pre',parts.map(p=>p.text).join('\n\n')));
        };
        host.append(check(doc.name,box,true),details);
        rows.push({doc,parts,box});
      }
      host.hidden=!rows.length;
      return {host,read:()=>rows.filter(row=>row.box.checked).map(({doc,parts})=>{
        const live=store().byId(lib().writingReferences,doc.id);
        if(!live || live.edition!==doc.edition || !root.TAWritingReferences.matchesSelection(live,parts))
          throw Error('资料库已变化，请重新打开。');
        return {name:doc.name,parts};
      })};
    }
    function adaptForm(preset){
      page('套用与跨主角改配');
      const linked=readers(options.bookId),initial=options.cardId ?? (linked.length===1?linked[0].id:undefined);
      const selected=store().byId(lib().characters,initial);
      const card=workPicker('card',lib().characters,initial),book=workPicker('book',lib().worldBooks,options.bookId ?? cardBook(selected));
      const chosenCard=()=>store().byId(lib().characters,card.value),chosenBook=()=>store().byId(lib().worldBooks,book.value);
      const kind=select('kind',kinds,options.targetKind ?? preset.targetKind);
      const targetField=fieldPicker(options.targetField ?? preset.targetField),lock=checkbox('lock');
      const write=select('write',{append:'追加到末尾',replace:'覆盖写入'},'append');
      const cardTools=grid(field('角色卡栏位',targetField),field('写入方式',write));
      const bookTools=grid(field('目标世界书',book),check('落盘后立即上只读锁',lock));
      const destination=grid(field('写入位置',kind),field('目标角色卡',card));
      const mode=select('mode',{local:'本地变量替换',ai:'语义智能改配'},'local');
      const instructions=edit('instruction','',2),referenceBook=workPicker('context-book',lib().worldBooks);
      const references=appearance(),memory=checkbox('memory');
      let profileId=options.profileId ?? '';
      const profile=root.TAProfilePicker.create({profileId,onChange:id=>{profileId=id;reset();}});
      const semantic=group('stack',grid(profile,field('附上参考世界书（可选）',referenceBook)),references.host,
        check('遵循目标新卡的创作共识记忆',memory),
        field('改配批注（可选）',instructions),node('p',t('模型将收到片段正文、目标角色卡的文本和你选择的参考资料。'),'help'));
      const names=node('div',null,'preset-map');
      const mappings=preset.sourceNames.map((from,i)=>{
        const next=mark(authored('input'),'to',i);next.type='text';next.maxLength=256;
        next.value=i?'':selected?.name ?? '';
        const label=node('label',null,'field');
        label.append(authored('span',from+' → '+t(i?'新昵称':'新主角名'),'field-label'),next);
        names.append(label);return {from,next};
      });
      const pairs=()=>mappings.map(({from,next})=>({from,to:next.value.trim()}));
      const preview=button('生成改配预览',run,'preview','',true),results=node('section',null,'stack');
      const hint=node('p',null,'help');
      let rescan;
      function reset(){
        rescan=null;
        results.replaceChildren();results.removeAttribute('data-preset-diff');
        const world=kind.value==='world_entry';
        cardTools.hidden=world;bookTools.hidden=!world;semantic.hidden=mode.value!=='ai';
        preview.textContent=t('生成改配预览');
        hint.textContent=t(mode.value==='local'?'本地替换不消耗 Token，空白映射将保留原词。':'按目标角色设定改配，确认预览后才写入。');
      }
      let bookManual=options.bookId!=null;
      function changedCard(){
        const current=chosenCard();
        if(mappings.length)mappings[0].next.value=current?.name ?? '';
        referenceBook.value='';memory.checked=false;
        if(!bookManual)book.value=store().idKey(cardBook(current)) ?? '';
        reset();
      }
      card.onchange=changedCard;
      book.onchange=()=>{bookManual=true;reset();};
      for(const control of [kind,targetField,mode,referenceBook,references.host,memory])control.onchange=reset;
      for(const {next} of mappings)next.oninput=()=>{
        if(results.querySelector('[data-preset-residues]:not([hidden])'))rescan?.();else reset();
      };
      instructions.oninput=reset;
      reset();
      body.append(authored('strong',preset.name),destination,cardTools,bookTools,field('改配方式',mode),hint,names,semantic,
        actions(button('返回片段库',browse,'back'),preview),results);
      function guard(){
        live();
        if(!store().sameValue(core().byId(lib(),preset.id),preset))throw Error('资料库已变化，请重新打开。');
      }
      async function run(){
        if(busy)return;
        const targetKind=kind.value,world=targetKind==='world_entry',ai=mode.value==='ai';
        const fieldId=world?undefined:targetField.value;
        const signal=(controller=new AbortController()).signal;
        try{
          guard();
          if(world && preset.entryMeta?.position==='outlet' && !preset.entryMeta.outletName?.trim()){
            saveForm(preset,preset);notice(t('缺少出口名'),true);return;
          }
          const target=world?chosenBook():chosenCard();
          if(!target)throw Error(world?'请先选择目标世界书。':'请先选择目标角色卡。');
          const expected=structuredClone(target),identity=structuredClone(chosenCard());
          const context=ai?structuredClone(store().byId(lib().worldBooks,referenceBook.value)):null;
          const referenceRows=ai?references.read():[];
          function current(){
            guard();
            if(kind.value!==targetKind || (!world && fieldId!==targetField.value) ||
               !store().sameValue(identity,chosenCard()) || !store().sameValue(expected,world?chosenBook():chosenCard()) ||
               (context && !store().sameValue(context,store().byId(lib().worldBooks,context.id))))throw Error('资料库已变化，请重新打开。');
            if(ai)references.read();
          }
          busy=true;body.disabled=true;stop.hidden=!ai;
          notice(ai?t('正在改配片段…'):'');
          const result=await core().adapt(preset,{mode:mode.value,targetKind,targetField:fieldId,card:identity,book:context,
            references:referenceRows,replacements:pairs(),profileId,signal,instruction:instructions.value,followMemory:ai && memory.checked});
          if(signal.aborted)return;
          current();notice();showDiff(result,expected,current);
        }catch(error){if(signal.aborted)notice();else failure(error);}
        finally{controller=null;busy=false;body.disabled=false;stop.hidden=true;}
      }
      function showDiff(initial,expected,current){
        results.replaceChildren();mark(results,'diff');
        preview.textContent=t('重新改配');
        const world=kind.value==='world_entry',warning=mark(node('div',null,'preset-warning'),'residues');
        warning.setAttribute('role','alert');
        const input=edit('adapted',initial.adaptedContent,11),name=edit('adapted-name',initial.adaptedName);
        const keys=edit('adapted-keys',initial.adaptedKeys.join('\n'),2);
        const secondary=edit('adapted-secondary',initial.adaptedSecondaryKeys.join('\n'),2);
        const original=authored('pre',preset.content);
        function highlight(){
          const old=lines(preset.content),next=input.value;
          if(old===next){original.textContent=preset.content;return;}
          // Show every changed line. Cap DOM nodes for exceptionally long works.
          const before=old.split('\n',513),after=next.split('\n',513);
          if(before.length>512){original.textContent=preset.content;return;}
          original.replaceChildren();
          before.forEach((line,index)=>{
            if(index)original.append('\n');
            original.append(line===after[index]?line:authored('mark',line));
          });
        }
        const comparison=group('preset-diff',group('stack',node('strong',t('片段原文')),original),field('改配结果（可手改）',input));
        const confirm=button('确认写入',()=>transaction(()=>{
          current();
          return core().apply(preset,read(),{targetKind:kind.value,cardId:card.value,bookId:book.value,expected,
            targetField:initial.targetField,append:write.value==='append',locked:lock.checked,replacements:pairs()});
        },'片段已写入。'),'commit','',true);
        const isLocked=!world && root.TAWorkLocks.locked(expected,initial.targetField);
        let draft=initial;
        function read(){
          return {...draft,adaptedContent:exact(input,draft.adaptedContent),adaptedName:name.value,
            adaptedKeys:list(keys,draft.adaptedKeys),adaptedSecondaryKeys:list(secondary,draft.adaptedSecondaryKeys)};
        }
        function repair(){
          try{
            current();
            const rows=pairs(),fallback=rows[0]?.to || chosenCard()?.name || '';
            if(!fallback && !rows.some(row=>row.to))throw Error('请先填写新主角名或昵称。');
            for(const {next} of mappings)if(!next.value.trim())next.value=fallback;
            draft=core().repair(preset,read(),pairs(),kind.value);
            input.value=draft.adaptedContent;name.value=draft.adaptedName;
            keys.value=draft.adaptedKeys.join('\n');secondary.value=draft.adaptedSecondaryKeys.join('\n');
            notice();checkNames();
          }catch(error){failure(error);}
        }
        function checkNames(){
          const value=read(),hits=core().scan(preset,value,kind.value,pairs());
          highlight();warning.replaceChildren();warning.hidden=!hits.length;
          confirm.disabled=isLocked || !!hits.length || !value.adaptedContent.trim() || world && !value.adaptedName.trim();
          if(!hits.length)return;
          const list=node('ul');
          for(const hit of hits){
            const [key,index]=hit.field.split('.');
            const location=t(root.NIJANAI.ENTRY_FIELDS[key])+(index===undefined?'':' #'+(Number(index)+1));
            list.append(authored('li',hit.from+' · '+location+' · '+(hit.start+1)+'–'+hit.end));
          }
          warning.append(node('strong',t('旧名残留')),node('p',t('仍有旧名，请更正后再写入。')),list,
            actions(button('局部替换为新名',repair,'replace'),button('重新改配',run,'retry')));
        }
        rescan=checkNames;
        for(const control of [input,name,keys,secondary])control.oninput=checkNames;
        results.append(warning);
        if(initial.summary)results.append(authored('p',initial.summary));
        if(initial.notes)results.append(authored('p',initial.notes,'help'));
        if(isLocked)results.append(node('p',t('此栏位已锁定，请先在角色卡中解锁。'),'preset-warning'));
        if(world)results.append(field('新条目名称',name),
          grid(field('主关键词（每行一个）',keys),field('次关键词（每行一个）',secondary)));
        else if(expected[initial.targetField]){
          const before=node('details');
          before.append(node('summary',t('查看目标栏位当前原文')),authored('pre',expected[initial.targetField]));results.append(before);
        }
        results.append(comparison,actions(confirm));checkNames();
        results.scrollIntoView({block:'start'});
      }
    }
    if(pane)pane.replaceChildren(dialog);
    else{document.body.append(dialog);dialog.showModal();}
    if(options.capture)saveForm(options.capture);
    else browse();
    return dialog;
  }
  function saveCard(card,field){
    return open({capture:core().fromCard(card,field),cardId:card.id,targetKind:'character_field',targetField:field});
  }
  function saveEntry(book,entry){
    const source=readers(book.id).map(card=>card.name).filter(Boolean);
    return open({capture:core().fromEntry(entry,source),bookId:book.id,targetKind:'world_entry'});
  }
  function mountOpen(host,options){
    const control=button('写卡片段库',()=>open(options),'library');
    control.dataset.fragmentOpen='';
    control.setAttribute('aria-haspopup','dialog');
    host.append(control);
    return control;
  }
  function mountStudioButton(host,busy){
    mountOpen(host,{}).disabled=!!busy;
  }
  function captureButton(field,capture){
    const control=button('存为片段',()=>{
      try{capture();}catch(error){ui().toast(t(error.message),{kind:'warning'});}
    },'capture');
    control.dataset.fragmentSave=field;
    control.setAttribute('aria-haspopup','dialog');
    return control;
  }
  root.TAAuthoringPresetsPanel={open,saveCard,saveEntry,rememberReceipt,renderInline,mountOpen,mountStudioButton,captureButton};
})(globalThis);
"use strict";
/// <reference lib="dom" />
// A blueprint stores editable slots and selected text, never library objects or provider configurations.
(() => {
    const app = globalThis;
    const store = () => app.TAStore;
    const owner = () => app.TALibraryDB?.identity?.() ?? store().legacyIdentity?.() ?? '';
    const validId = (id) => store().idKey(id) !== undefined;
    const tr = (key) => app.TAI18n?.t(key) ?? key;
    const object = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
    const text = (value) => typeof value === 'string' && !/[\ud800-\udfff]/u.test(value);
    const filled = (value) => text(value) && value.trim().length > 0;
    const strings = (value) => Array.isArray(value) && value.every(text);
    const size = (value) => value === 'short' || value === 'standard' || value === 'deep';
    const position = (value) => app.TAFormats.POSITIONS.some(p => p.id === value);
    const stale = '资料库已变化，请重新打开。', invalid = '蓝图目录或正文格式不正确，请重试。';
    const missing = '找不到这行的来源，请重新选择。', locked = '只读锁已开启';
    function requireValue(condition, key = invalid) {
        if (!condition)
            throw Error(key);
    }
    function checkOwner(project) {
        requireValue(project.owner === owner(), stale);
    }
    function targets(project, library) {
        checkOwner(project);
        const card = store().byId(library.characters, project.cardId), book = store().byId(library.worldBooks, project.bookId);
        requireValue((project.cardId === null || card) && (project.bookId === null || book), stale);
        return { card, book };
    }
    function triggerSettings({ selectiveLogic = 0, caseSensitive = null, matchWholeWords = null, outletName = '' }) {
        requireValue([0, 1, 2, 3].includes(selectiveLogic) && text(outletName) &&
            [caseSensitive, matchWholeWords].every(v => v === null || typeof v === 'boolean'));
        return { selectiveLogic, caseSensitive, matchWholeWords, outletName };
    }
    function row(input = {}) {
        return {
            id: input.id ?? store().uid('slot'), selected: input.selected !== false,
            category: input.category ?? '', comment: input.comment ?? '', constant: input.constant === true,
            keys: [...input.keys ?? []], secondaryKeys: [...input.secondaryKeys ?? []],
            enabled: input.enabled !== false, selective: input.selective !== false, ...triggerSettings(input),
            position: input.position ?? 'before_char', depth: input.depth ?? 4, order: input.order ?? 100,
            length: input.length ?? 'standard', summary: input.summary ?? '', source: input.source ?? 'ai_write',
            sourceBookId: input.sourceBookId ?? null, sourceEntryId: input.sourceEntryId ?? null,
            referenceId: input.referenceId ?? null, presetId: input.presetId ?? null, adaptMode: input.adaptMode ?? 'local',
            replacements: (input.replacements ?? []).map(({ from, to }) => ({ from, to })), sourceNames: [...input.sourceNames ?? []],
            modelMode: input.modelMode ?? 'default', profileId: input.profileId ?? '', polishProfileId: input.polishProfileId ?? '',
            instruction: input.instruction ?? '', locked: input.locked === true, state: input.state ?? 'idle',
            content: input.content ?? '', draft: input.draft ?? '', polished: input.polished ?? '', version: input.version ?? 'manual',
            ...(input.pendingText && { pendingText: { recordId: input.pendingText.recordId, partialContent: input.pendingText.partialContent,
                    stage: input.pendingText.stage } }),
            error: input.error ?? '', warning: input.warning ?? '',
        };
    }
    function skeletons() {
        const groups = [
            ['solo', '单主角深度精雕', ['世界总纲', '核心关系', '日常场景', '情感进阶', '私密机制']],
            ['ensemble', '多角色群像大世界', ['世界观规则', '势力地标', '核心主角群', '配角群像', '事件节点']],
            ['rules', '规则与机制扩展包', ['核心公理', '数值规则', '触发机制', '边界条款']],
        ];
        return groups.map(([id, name, labels]) => ({ id, name: tr(name), rows: labels.map((key, i) => {
                const label = tr(key);
                return row({ category: label, comment: label, constant: i === 0, keys: i ? [label] : [], order: 100 + i * 10 });
            }) }));
    }
    function project(input = {}) {
        return { id: input.id ?? store().uid('blueprint'), owner: input.owner ?? owner(), step: input.step ?? 1,
            skeleton: input.skeleton ?? 'solo', title: input.title ?? '', overview: input.overview ?? '', cast: input.cast ?? '',
            cardId: input.cardId ?? null, bookId: input.bookId ?? null, profileId: input.profileId ?? '',
            relayEnabled: input.relayEnabled === true, polishProfileId: input.polishProfileId ?? '',
            materials: app.TAWritingSourceSession.snapshot(input.materials ?? []),
            ...(input.outlinePending && { outlinePending: structuredClone(input.outlinePending) }),
            rows: input.rows?.map(row) ?? skeletons()[0].rows };
    }
    function metadata(e, defaultSelective = false) {
        return { category: e.category ?? '', constant: !!e.constant, position: e.position ?? 'before_char',
            depth: e.depth ?? 4, order: e.order ?? 100, keys: [...e.keys ?? []], secondaryKeys: [...e.secondaryKeys ?? e.secondary_keys ?? []],
            enabled: e.enabled !== false, selective: e.selective ?? defaultSelective, ...triggerSettings(e) };
    }
    function extract(library, bookId) {
        const book = store().byId(library.worldBooks, bookId);
        requireValue(book, missing);
        const sourceNames = library.characters.filter(c => store().sameId(app.TAEntryImpact.cardBook(c), book.id))
            .map(c => c.name).filter(filled);
        return book.entries.map(e => row({ ...metadata(e), comment: e.comment || e.category || tr('未命名'),
            sourceBookId: book.id, sourceEntryId: e.id, sourceNames }));
    }
    function attachPreset(slot, preset, card) {
        requireValue(!slot.locked && slot.state !== 'running', locked);
        const sourceNames = [...preset.sourceNames];
        // Old presets default to selective, while an unflagged native entry does not.
        Object.assign(slot, { ...preset.entryMeta ? metadata(preset.entryMeta, true) : {}, source: 'preset', presetId: preset.id,
            comment: slot.comment || preset.name, sourceNames,
            replacements: sourceNames.map(from => ({ from, to: card?.name ?? '' })) });
    }
    function selectDocument(doc, priority = 'normal') {
        return app.TAWritingSourceSession.select(doc, doc.parts.map(part => part.key), { priority });
    }
    // Only the nine literary/injection fields can come from an outline. The model
    // cannot choose a source, a profile, a lock, an ID, or a write destination.
    const specFields = ['category', 'comment', 'constant', 'keys', 'position', 'depth', 'order', 'length', 'summary'];
    function validSpec(v) {
        return object(v) && text(v.category) && text(v.comment) && typeof v.constant === 'boolean' && strings(v.keys)
            && position(v.position) && Number.isSafeInteger(v.depth) && Number(v.depth) >= 0 && Number.isSafeInteger(v.order)
            && size(v.length) && text(v.summary);
    }
    // Position is assigned by the local page order, never by a model ID.
    function outlineRow(value, index, input, ignored) {
        const copy = { ...value };
        const source = input?.reference?.directory?.[(input.current?.offset ?? 0) + index]?.source ?? 'ai_write';
        if (Number.isSafeInteger(copy.slot) && Number(copy.slot) > 0) {
            delete copy.slot;
            ignored?.add('slot');
        }
        if (copy.source === source) {
            delete copy.source;
            ignored?.add('source');
        }
        return copy;
    }
    function rowError(index, fields, extra = false) {
        const names = fields.join('、'), key = extra ? 'bp.unsupportedFields' : 'bp.invalidFields';
        const message = app.TAI18n?.t(key, { row: index + 1, fields: names });
        return message && message !== key ? message : invalid + '（第 ' + (index + 1) + ' 行' + (extra ? '含不支持字段' : '字段无效') + '：' + names + '）';
    }
    function validate(task, raw, input) {
        requireValue(object(raw), invalid + '（收到非对象）');
        const topKeys = Object.keys(raw);
        if (task === 'world-blueprint:entry-continue') {
            requireValue(topKeys.length === 2 && filled(raw.continuation) && typeof raw.done === 'boolean');
            return { continuation: raw.continuation, done: raw.done };
        }
        if (task === 'world-blueprint:entry') {
            requireValue(topKeys.length === 1 && topKeys[0] === 'content', invalid + '（顶层只允许 content 字段）');
            requireValue(filled(raw.content), invalid + '（content 不能为空）');
            return { content: raw.content };
        }
        const count = input?.current?.count;
        requireValue(task === 'world-blueprint:outline' && topKeys.length === 1 && topKeys[0] === 'rows', invalid + '（顶层只允许 rows 字段）');
        requireValue(Array.isArray(raw.rows) && raw.rows.length > 0 && raw.rows.length <= 12 &&
            (count === undefined || raw.rows.length === count), invalid + '（rows 数量不符合要求）');
        const rows = raw.rows.map((item, index) => {
            const number = (input?.current?.offset ?? 0) + index;
            requireValue(object(item), rowError(number, ['rows']));
            const v = outlineRow(item, index, input);
            const extra = Object.keys(v).filter(key => !specFields.includes(key));
            requireValue(!extra.length, rowError(number, extra, true));
            const bad = [];
            if (!filled(v.category) || v.category.length > 256)
                bad.push('category');
            if (!filled(v.comment) || v.comment.length > 256)
                bad.push('comment');
            if (typeof v.constant !== 'boolean')
                bad.push('constant');
            if (!strings(v.keys) || v.keys.length > 32 || !v.keys.every(k => filled(k) && k.length <= 256))
                bad.push('keys');
            if (!position(v.position))
                bad.push('position');
            if (!Number.isSafeInteger(v.depth) || Number(v.depth) < 0)
                bad.push('depth');
            if (!Number.isSafeInteger(v.order))
                bad.push('order');
            if (!size(v.length))
                bad.push('length');
            if (!filled(v.summary) || v.summary.length > 1000)
                bad.push('summary');
            requireValue(!bad.length, rowError(number, bad));
            return v;
        });
        return { rows };
    }
    function continuationInput(context, partialContent) {
        requireValue(filled(partialContent) && object(context.current));
        const { card, reference, current } = context;
        const slot = Object.fromEntries([...specFields, 'slot', 'instruction', 'stage'].filter(k => Object.hasOwn(current, k)).map(k => [k, current[k]]));
        // Keep the same masked draft used for the original polish request.
        if (current.stage === 'polish' && text(current.draft))
            slot.draft = current.draft;
        return { ...(card ? { card } : {}), reference, current: slot, tailAnchor: Array.from(partialContent.slice(-1600)).slice(-800).join('') };
    }
    function mergeContinuation(partialContent, raw) {
        requireValue(filled(partialContent));
        const result = validate('world-blueprint:entry-continue', raw);
        requireValue('continuation' in result);
        const { continuation, done } = result;
        const echo = app.TAJsonRecovery.overlap(partialContent, continuation);
        // One shared punctuation mark or repeated syllable is not evidence of
        // an echo. Trim a sentence boundary or a longer, unique verbatim seam.
        const sentence = /[^\s。！？.!?][。！？.!?\n]\s*$/u.test(echo);
        const unique = partialContent.indexOf(echo) === partialContent.length - echo.length;
        const long = Array.from(echo).length >= (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(echo) ? 3 : 5);
        const skip = unique && (sentence || long) ? echo.length : 0;
        requireValue(continuation.slice(skip).trim().length);
        return { content: partialContent + continuation.slice(skip), done };
    }
    function slotSpec(r, slot) {
        const { category, comment, constant, keys, position, depth, order, length, summary, source } = r;
        return { slot, category, comment, constant, keys: [...keys], position, depth, order, length, summary, source };
    }
    function pinFor(p, lib, id) {
        if (!validId(id))
            return;
        // The source ID can outlive its selection on a completed row. Only an
        // explicit selection can authorize inserting the entire document again.
        const attached = store().byId(p.materials, id);
        if (!attached)
            return;
        if (app.TAWritingReferences.isPin(attached))
            return attached;
        const doc = store().byId(lib.writingReferences, id);
        // A row can explicitly promote an ordinary selection. Retain its exact
        // selected passages, and recover spacing only from the same source edition.
        const parts = doc && doc.edition === attached.edition
            ? app.TAWritingReferences.pinParts(doc, attached.parts) : attached.parts;
        return { ...attached, priority: 'verbatim', parts };
    }
    function materials(p, lib) {
        const selected = new Map(p.materials.map(item => [store().idKey(item.id), item]));
        for (const r of p.rows)
            if (r.source === 'verbatim' && r.selected) {
                const pin = pinFor(p, lib, r.referenceId);
                if (pin)
                    selected.set(store().idKey(pin.id), pin);
            }
        return [...selected.values()];
    }
    function references(list) {
        return list.filter(m => !app.TAWritingReferences.isPin(m)).map(m => ({
            name: m.name, parts: m.parts.map(({ label, text }) => ({ label, text })),
        }));
    }
    // Explicit projections exclude images, file links, credentials and editor-only metadata.
    function cardText(card) {
        const { id, name, description, personality, scenario, first_mes, mes_example, system_prompt, post_history_instructions } = card;
        return { id, name, description, personality, scenario, first_mes, mes_example, system_prompt, post_history_instructions };
    }
    // Freeze a pass's directory before its first generation. Local preset and
    // inheritance rows may subsequently change their own names and keys.
    function prefix(p, lib, slots) {
        const { card, book } = targets(p, lib);
        const existing = (book?.entries ?? []).map(e => ({ category: e.category, comment: e.comment, keys: e.keys?.slice(),
            constant: !!e.constant, position: e.position, depth: e.depth, order: e.order, enabled: e.enabled !== false }));
        const list = materials(p, lib), included = new Set(slots);
        const retained = p.rows.flatMap((r, i) => r.selected && !included.has(r) ? [slotSpec(r, i + 1)] : []);
        const reference = { title: p.title, overview: p.overview, cast: p.cast, existing, retained, directory: slots.map((r, i) => slotSpec(r, i + 1)),
            references: references(list) };
        return { stable: app.TAWritingSourceSession.maskPins({ ...card ? { card: cardText(card) } : {}, reference }, list), list };
    }
    function entryInput(fixed, slots, index, profileId, current) {
        const model = app.NIJANModel, capabilities = model.capabilities?.(profileId);
        const tokenWindow = capabilities?.manual || capabilities?.context;
        const output = model.outputBudget?.('world-blueprint:entry', profileId);
        const ceiling = app.NIJANModel.requestLimit?.(undefined, profileId) ?? 350000;
        const used = JSON.stringify({ ...fixed.stable, priorEntries: [], current });
        let budget = Math.max(0, Math.floor((ceiling - used.length) * 0.7));
        const tier = { short: 4096, standard: 8192, deep: 16384 }[slots[index].length];
        const reserve = Math.min(tier, output?.wireMaxOutput ?? output?.effectiveMaxOutput ?? tier);
        const room = tokenWindow ? Math.floor((tokenWindow - reserve) / 1.05) - app.TAContext.estimate(used).tokens : Infinity;
        const prior = slots.slice(0, index).flatMap((r, i) => r.state === 'done' ? [{ r, slot: i + 1 }] : []);
        // Reserve room for every summary first, then promote the most recent entries
        // that still fit. A local verbatim pin is represented only by its short note.
        const compact = prior.map(({ r, slot }) => {
            const summary = r.source === 'verbatim' ? app.TAWritingReferences.pinSummary(r.content, r.summary) :
                (r.summary || r.content).slice(0, 240).replace(/[\ud800-\udbff]$/u, '');
            return { slot, comment: r.comment, summary };
        });
        // Keep the whole directory above even when an unusually small profile
        // cannot also fit all the summaries. Favor the nearest finished entries.
        const cost = (value) => JSON.stringify(value).length + 1;
        const chosen = new Map();
        for (let i = compact.length - 1; i >= 0; i--) {
            const summary = compact[i], size = cost(summary);
            if (size > budget)
                continue;
            chosen.set(i, summary);
            budget -= size;
        }
        const summaries = app.TAWritingSourceSession.maskPins({ reference: [...chosen.values()].reverse() }, fixed.list).reference;
        budget = Math.min(budget, Math.max(0, Math.floor(room / 1.5) - cost(summaries)));
        for (let i = prior.length - 1; i >= 0; i--) {
            const { r, slot } = prior[i], summary = chosen.get(i);
            if (r.source === 'verbatim' || !summary)
                continue;
            const available = budget + cost(summary);
            if (r.content.length > available)
                continue;
            const full = { slot, comment: r.comment, content: r.content }, size = cost(full);
            if (size <= available) {
                chosen.set(i, full);
                budget = available - size;
            }
        }
        // Use a projected reference for pin masking only. Both dynamic fields
        // remain outside the cacheable reference in the actual request.
        const tail = { priorEntries: [...chosen.values()].reverse(), current };
        const input = { ...fixed.stable, ...app.TAWritingSourceSession.maskPins({ reference: tail }, fixed.list).reference };
        const plan = { profileId, ...(reserve < tier && { blueprintOutputLimit: reserve }) };
        let collapsed = false;
        for (;;) {
            const report = model.inspectRequestBudget?.('world-blueprint:entry', input, plan);
            if (!report || report.fits)
                return { input, blueprintOutputLimit: plan.blueprintOutputLimit };
            const full = input.priorEntries.findIndex(item => item.content !== undefined);
            if (full !== -1) {
                input.priorEntries[full] = summaries[full];
                continue;
            }
            if (input.priorEntries.length) {
                if (!collapsed && input.priorEntries.some(item => item.summary &&
                    item.summary === input.reference.directory[item.slot - 1]?.summary)) {
                    // The full directory is always present. Avoid paying for its exact
                    // summaries twice before dropping any of the completed slot IDs.
                    collapsed = true;
                    input.priorEntries = input.priorEntries.map(item => item.summary && item.summary === input.reference.directory[item.slot - 1]?.summary
                        ? { slot: item.slot, comment: item.comment } : item);
                }
                else
                    input.priorEntries = app.TAModelProviders.fewerPriorEntries(input.priorEntries);
                continue;
            }
            const blueprintOutputLimit = app.TAModelProviders.smallerEntryLimit(report);
            // The directory alone cannot fit the requested tier. When a smaller
            // reply is unavoidable, keep the nearest summary if the floor still fits.
            if (blueprintOutputLimit && summaries.length) {
                const recent = { ...input, priorEntries: summaries.slice(-1) };
                const check = model.inspectRequestBudget?.('world-blueprint:entry', recent, plan);
                const limit = check && app.TAModelProviders.smallerEntryLimit(check);
                if (limit && model.inspectRequestBudget?.('world-blueprint:entry', recent, { profileId, blueprintOutputLimit: limit })?.fits)
                    return { input: recent, blueprintOutputLimit: limit };
            }
            if (blueprintOutputLimit &&
                model.inspectRequestBudget?.('world-blueprint:entry', input, { profileId, blueprintOutputLimit })?.fits)
                return { input, blueprintOutputLimit };
            throw budgetError(report.reason);
        }
    }
    function budgetError(reason = '请求和预留回复超过可用空间，请减少资料或换用更大窗口。') {
        return Object.assign(Error(tr(reason)), { code: 'blueprint-budget' });
    }
    const outlineSlots = (p) => p.rows.filter(r => r.selected && r.source === 'ai_write' && r.state !== 'done' && !r.locked);
    function outlineFingerprint(p, fixed) {
        // Tab navigation is harmless. A changed manuscript, selection or target is not.
        const { step, outlinePending, ...snapshot } = project({ ...p, outlinePending: undefined });
        return app.TAFirstCard.revision(JSON.stringify([snapshot, fixed]));
    }
    const changedOutline = '蓝图或目标已变化，请重新生成目录。';
    function outlineCurrent(p, lib) {
        const slots = outlineSlots(p), pending = p.outlinePending;
        return !!pending && pending.total === slots.length && slots.every((r, i) => store().sameId(r.id, pending.slotIds[i])) &&
            pending.fingerprint === outlineFingerprint(p, prefix(p, lib, slots).stable);
    }
    async function outline(p, lib, signal = new AbortController().signal, { resume = false } = {}) {
        const pending = resume ? p.outlinePending : undefined;
        if (resume) {
            checkOutline(pending);
            requireValue(outlineCurrent(p, lib), changedOutline);
        }
        else
            delete p.outlinePending;
        const slots = outlineSlots(p);
        requireValue(slots.length, '先启用至少一个待写的 AI 槽位。');
        const fixed = prefix(p, lib, slots).stable, changes = pending?.rows.slice() ?? [], before = JSON.stringify(p);
        const model = app.NIJANModel, task = 'world-blueprint:outline';
        const record = (id) => model.history?.().find(r => r.id === id && r.task === task);
        const fingerprint = outlineFingerprint(p, fixed), live = lib === app.TAUI?.state.lib;
        function guard() {
            checkOwner(p);
            requireValue(before === JSON.stringify(p) && slots.every(r => p.rows.includes(r) && !r.locked && r.state !== 'done'), stale);
        }
        while (changes.length < slots.length) {
            const offset = changes.length;
            const current = { stage: 'outline', offset, count: Math.min(12, slots.length - offset) };
            const input = { ...fixed, current };
            let base = offset, finish;
            try {
                signal.throwIfAborted();
                const output = model.outputBudget?.(task, p.profileId);
                for (;;) {
                    const report = model.inspectRequestBudget?.(task, input, { profileId: p.profileId });
                    if ((!report || report.fits) && (!output || app.TAModelProviders.fitsOutlineOutput(current.count, output)))
                        break;
                    if (current.count === 1)
                        throw budgetError(report && !report.fits ? report.reason : undefined);
                    current.count = app.TAModelProviders.outlineBatch(current.count);
                }
                const source = pending?.offset === offset && pending.recordId ? record(pending.recordId) : undefined;
                const recovery = source?.recovery, prior = recovery?.context.current;
                let raw;
                // A live continuation returns the entire page, including its saved prefix.
                // After history rotation the checkpoint alone authorizes the remaining rows.
                if (source && recovery && !recovery.nextId && !recovery.delivered && recovery.round < model.MAX_CONTINUATION_ROUNDS &&
                    prior?.offset != null && prior.count && prior.offset < offset && prior.offset + prior.count > offset &&
                    prior.offset + prior.count <= offset + current.count) {
                    base = prior.offset;
                    requireValue(store().sameValue(recovery.context, JSON.parse(JSON.stringify({ ...fixed, current: prior }))) &&
                        store().sameValue(app.NIJANCreationOutput.salvage(source)?.result.rows, changes.slice(base)), changedOutline);
                    const response = await model.continueOutput(source, { signal, profileId: p.profileId, deferDelivery: true });
                    raw = response.result;
                    finish = response.finishContinuation;
                    current.offset = base;
                    current.count = prior.count;
                }
                else {
                    raw = await model.runTask(task, input, { signal, profileId: p.profileId, label: tr('生成目录蓝图') });
                }
                signal.throwIfAborted();
                guard();
                const parsed = validate(task, raw, input);
                requireValue('rows' in parsed);
                changes.push(...parsed.rows.slice(offset - base));
                await finish?.(true);
            }
            catch (error) {
                await finish?.(false);
                guard();
                const failed = object(error) && error.recordId ? record(error.recordId) : undefined;
                if (failed || signal.aborted || object(error) && error.code === 'blueprint-budget') {
                    const recovered = failed && app.NIJANCreationOutput.salvage(failed)?.result.rows;
                    if (recovered)
                        changes.push(...recovered.slice(offset - base));
                    if (changes.length && changes.length > (pending?.offset ?? 0)) {
                        p.outlinePending = { offset: changes.length, total: slots.length, rows: changes, slotIds: slots.map(r => r.id), fingerprint,
                            ...(recovered && failed && { recordId: failed.id }) };
                    }
                }
                throw error;
            }
        }
        guard();
        const latest = live ? app.TAUI.state.lib : lib;
        requireValue(changes.length === slots.length && outlineFingerprint(p, prefix(p, latest, slots).stable) === fingerprint, changedOutline);
        slots.forEach((r, i) => { delete r.pendingText; Object.assign(r, changes[i], { state: 'idle', error: '' }); });
        delete p.outlinePending;
        return p.rows;
    }
    function presetFor(lib, r) {
        if (validId(r.presetId))
            return app.TAAuthoringPresets.byId(lib, r.presetId);
        if (!validId(r.sourceBookId) || !validId(r.sourceEntryId))
            return;
        const book = store().byId(lib.worldBooks, r.sourceBookId);
        const original = book && store().byId(book.entries, r.sourceEntryId);
        if (original)
            return app.TAAuthoringPresets.fromEntry(original, r.sourceNames);
    }
    function localSource(p, lib, r) {
        const refs = app.TAWritingReferences;
        if (r.source === 'inherit') {
            requireValue(validId(r.sourceBookId) && validId(r.sourceEntryId), missing);
            const book = store().byId(lib.worldBooks, r.sourceBookId);
            const entry = book && store().byId(book.entries, r.sourceEntryId);
            requireValue(entry && filled(entry.content), missing);
            const pairs = r.replacements.filter(pair => pair.to);
            const replace = (value) => app.TAAuthoringPresets.replaceNames(value, pairs);
            return { content: replace(entry.content), sourceNames: r.sourceNames, keys: r.keys.map(replace),
                comment: replace(r.comment), category: replace(r.category), secondaryKeys: r.secondaryKeys.map(replace) };
        }
        const item = pinFor(p, lib, r.referenceId);
        requireValue(item, missing);
        const content = refs.pinText(item);
        const replacements = (item.replacements ?? []).map(({ from, to }) => ({ from, to }));
        return { content, sourceNames: replacements.map(m => m.from), replacements };
    }
    function residues(r, names = r.sourceNames, replacements = r.replacements) {
        const sources = [...new Set([...names, ...r.replacements.map(pair => pair.from)])];
        const fields = { comment: r.comment, category: r.category, keys: r.keys.join('\n'),
            secondaryKeys: r.secondaryKeys.join('\n'), content: r.content };
        return Object.entries(fields).flatMap(([field, body]) => app.TAAuthoringPresets.nameResidues(body, sources, replacements, 100).map(hit => ({ ...hit, field })));
    }
    function repair(r) {
        requireValue(!app.TAWorkLocks.locked(r) && r.state !== 'running', locked);
        const replace = (value) => app.TAAuthoringPresets.replaceNames(value, r.replacements);
        const fields = { comment: replace(r.comment), category: replace(r.category),
            keys: r.keys.map(replace), secondaryKeys: r.secondaryKeys.map(replace) };
        edit(r, replace(r.content));
        Object.assign(r, fields);
    }
    function edit(r, content, version = 'manual') {
        requireValue(!app.TAWorkLocks.locked(r) && r.state !== 'running', locked);
        delete r.pendingText;
        r.content = content;
        r.version = version;
        r.state = filled(content) ? 'done' : 'idle';
        r.error = '';
    }
    function version(r, choice) {
        requireValue(filled(r[choice]));
        edit(r, r[choice], choice);
    }
    function errorMessage(e) {
        return object(e) && filled(e.message) ? e.message : invalid;
    }
    const fatalCodes = new Set(['auth-failed', 'missing-key', 'invalid-key', 'no-endpoint', 'no-model', 'profile-missing', 'blueprint-budget']);
    function connectionError(e) {
        return object(e) && (e.connectionPreflight === true || (text(e.code) && fatalCodes.has(e.code)) ||
            [e.httpStatus, e.status, e.statusCode, e.code].some(n => n === 401 || n === 403 || n === '401' || n === '403'));
    }
    function queue(p, library, change = () => { }) {
        let controller = null, paused = false, wake;
        let fixed;
        const requests = [];
        function resume() {
            paused = false;
            wake?.();
            wake = undefined;
        }
        function pause() {
            if (controller && !controller.signal.aborted)
                paused = true;
        }
        function stop() {
            controller?.abort();
            resume();
        }
        const record = (id) => app.NIJANModel.history?.().find(item => item.id === id &&
            ['world-blueprint:entry', 'world-blueprint:entry-continue'].includes(item.task));
        async function generate(r, signal, guard, remember, pending) {
            const lib = library(), { card, book } = targets(p, lib);
            const profileId = r.modelMode === 'default' ? p.profileId : r.profileId;
            if (r.source === 'verbatim' || r.source === 'inherit') {
                const local = localSource(p, lib, r);
                requireValue(filled(local.content), missing);
                return { ...local, locked: true };
            }
            if (r.source === 'preset') {
                // Expansion shares an index, never all the existing manuscripts.
                const index = book && { id: book.id, name: book.name, entries: book.entries.map(({ id, comment, keys }) => ({ id, comment, keys })) };
                const list = materials(p, lib), masked = app.TAWritingSourceSession.maskPins({
                    card: card && cardText(card), book: index, reference: { materials: references(list), instruction: r.instruction },
                }, list);
                const preset = presetFor(lib, r);
                requireValue(preset, missing);
                const { adaptedContent, adaptedKeys, adaptedSecondaryKeys } = await app.TAAuthoringPresets.adapt(preset, {
                    mode: r.adaptMode, targetKind: 'world_entry', replacements: r.replacements.filter(pair => pair.from && pair.to),
                    card: masked.card ?? undefined, book: masked.book ?? undefined, references: masked.reference.materials,
                    profileId, signal, instruction: masked.reference.instruction,
                });
                requireValue(filled(adaptedContent) && strings(adaptedKeys) && strings(adaptedSecondaryKeys));
                const replace = (text) => app.TAAuthoringPresets.replaceNames(text, r.replacements);
                return { content: adaptedContent, sourceNames: preset.sourceNames.slice(),
                    comment: replace(r.comment), category: replace(r.category),
                    keys: adaptedKeys.length ? adaptedKeys : r.keys.map(replace),
                    secondaryKeys: adaptedSecondaryKeys.length ? adaptedSecondaryKeys : r.secondaryKeys.map(replace) };
            }
            const slots = p.rows.filter(item => item.selected), index = slots.indexOf(r);
            requireValue(index >= 0);
            const current = { ...slotSpec(r, index + 1), instruction: r.instruction };
            const write = async (id, draft) => {
                guard();
                const stage = draft ? 'polish' : 'draft', tail = { ...current, stage, ...(draft ? { draft } : {}) };
                fixed ??= prefix(p, lib, slots);
                let finish;
                try {
                    let raw;
                    if (pending?.stage === stage) {
                        const { partialContent, recordId } = pending, source = record(recordId);
                        const masked = app.TAWritingSourceSession.maskPins({ reference: tail }, fixed.list).reference;
                        const input = continuationInput({ ...fixed.stable, current: masked }, partialContent);
                        if (source) {
                            requireValue(source.recovery?.partialContent === partialContent &&
                                store().sameValue(continuationInput(source.recovery.context, partialContent), JSON.parse(JSON.stringify(input))), stale);
                            const response = await app.NIJANModel.continueOutput(source, { signal, profileId: id, deferDelivery: true });
                            finish = response.finishContinuation;
                            raw = response.result;
                        }
                        else {
                            // The device log rotates after 24 responses. Only an explicit
                            // resume may rebuild the request from the project's own text.
                            raw = await app.NIJANModel.runTask('world-blueprint:entry-continue', input, { signal, profileId: id, label: tr('续写蓝图条目'), semantic: { base: { content: partialContent } } });
                        }
                    }
                    else {
                        const { input, blueprintOutputLimit } = entryInput(fixed, slots, index, id, tail);
                        raw = await app.NIJANModel.runTask('world-blueprint:entry', input, { signal, profileId: id, label: tr('按蓝图精写单条'), blueprintOutputLimit });
                    }
                    guard();
                    const parsed = validate('world-blueprint:entry', raw);
                    requireValue('content' in parsed);
                    await finish?.(true);
                    return parsed.content;
                }
                catch (error) {
                    await finish?.(false);
                    const source = object(error) && error.recordId ? record(error.recordId) : undefined;
                    const partialContent = source?.recovery?.partialContent;
                    if (source && filled(partialContent)) {
                        guard();
                        r.pendingText = { recordId: source.id, partialContent, stage };
                        remember();
                    }
                    throw error;
                }
            };
            const draft = pending?.stage === 'polish' ? r.draft : await write(profileId);
            const relay = r.modelMode === 'default' ? p.relayEnabled : r.modelMode === 'relay';
            if (!relay)
                return { content: draft };
            // Save the exact draft before starting the optional second request. Even
            // a reload or abort in the middle of polishing must retain this version.
            guard();
            if (r.pendingText?.stage === 'draft')
                delete r.pendingText;
            Object.assign(r, { content: draft, draft, polished: '', version: 'draft' });
            remember();
            change(r);
            const polished = await write(r.modelMode === 'default' ? p.polishProfileId : r.polishProfileId, draft);
            return { content: polished, draft, polished, version: 'polished' };
        }
        async function process(r, signal, pending) {
            if (app.TAWorkLocks.locked(r) || !r.selected)
                return;
            let expected = '';
            const remember = () => { expected = JSON.stringify(r); };
            const guard = () => {
                signal.throwIfAborted();
                checkOwner(p);
                requireValue(!app.TAWorkLocks.locked(r) && p.rows.includes(r) && JSON.stringify(r) === expected, stale);
            };
            r.state = 'running';
            r.error = '';
            r.warning = '';
            remember();
            change(r);
            try {
                guard();
                requireValue(filled(r.comment) && validSpec(r));
                const result = await generate(r, signal, guard, remember, pending);
                guard();
                delete r.pendingText;
                Object.assign(r, { version: 'manual', draft: '', polished: '' }, result, { state: 'done' });
            }
            catch (e) {
                const usable = filled(r.content);
                r.state = usable ? 'done' : signal.aborted && !r.pendingText ? 'idle' : 'error';
                if (!signal.aborted) {
                    if (usable)
                        r.warning = errorMessage(e);
                    else
                        r.error = errorMessage(e);
                }
                if (connectionError(e) || p.owner !== owner())
                    stop();
            }
            finally {
                change(r);
            }
        }
        async function run(only, continuing = false) {
            requireValue(!controller, '蓝图队列正在运行。');
            checkOwner(p);
            const pending = only ? [only] : p.rows.filter(r => r.selected && !r.locked && r.state === 'idle');
            controller = new AbortController();
            const { signal } = controller;
            try {
                while ((pending.length || requests.length) && !signal.aborted) {
                    if (paused)
                        await new Promise(resolve => { wake = resolve; });
                    if (signal.aborted)
                        break;
                    const requested = requests.shift(), r = requested ?? pending.shift();
                    if (requested || only || r.state === 'idle')
                        await process(r, signal, continuing && only === r ? r.pendingText : undefined);
                }
            }
            finally {
                resume();
                controller = null;
                fixed = undefined;
                // A stop or auth failure also releases rows waiting for a manual
                // rewrite. Their controls must leave the pending state immediately.
                for (const cancelled of requests.splice(0))
                    change(cancelled);
                change();
            }
        }
        async function continueEntry(id) {
            const r = store().byId(p.rows, id);
            requireValue(r?.selected && r.source === 'ai_write' && r.pendingText, missing);
            requireValue(!app.TAWorkLocks.locked(r) && r.state !== 'running', locked);
            requireValue(r.pendingText.stage !== 'polish' || filled(r.draft) && (r.modelMode === 'default' ? p.relayEnabled : r.modelMode === 'relay'), stale);
            return run(r, true);
        }
        async function rewrite(id, options = {}) {
            const r = store().byId(p.rows, id);
            requireValue(r && r.selected, missing);
            requireValue(!app.TAWorkLocks.locked(r) && r.state !== 'running', locked);
            if (options.instruction !== undefined)
                r.instruction = options.instruction;
            if (options.profileId !== undefined) {
                r.modelMode = 'single';
                r.profileId = options.profileId;
            }
            if (!controller)
                return run(r);
            if (!requests.includes(r))
                requests.push(r);
            change(r);
        }
        return { run, rewrite, continueEntry, pause, resume, stop, get running() { return !!controller; }, get paused() { return paused; },
            get signal() { return controller?.signal; },
            pending: (r) => requests.includes(r) };
    }
    const key = 'quilvori.world-blueprint.v1';
    const revisions = new WeakMap();
    let active;
    // One modal can own the checkpoint at a time. Studio sessions take a
    // detached snapshot instead of overwriting the editor's global checkpoint.
    function sessionCheckpoint(initial, change) {
        let value = initial ? JSON.stringify({ version: 1, revision: store().uid('checkpoint'), project: initial }) : null;
        const scoped = {
            getItem: () => value,
            setItem: (_key, next) => { change(JSON.parse(next).project); value = next; },
            removeItem: () => { change(null); value = null; },
        };
        active = scoped;
        return () => { if (active === scoped)
            active = undefined; };
    }
    const checkpointError = '无法恢复蓝图断点，请清空后重新开始。';
    function checkOutline(saved) {
        requireValue(object(saved) && Object.keys(saved).every(k => ['recordId', 'offset', 'total', 'rows', 'slotIds', 'fingerprint'].includes(k)) &&
            (saved.recordId === undefined || filled(saved.recordId)) && filled(saved.fingerprint) &&
            Array.isArray(saved.slotIds) && saved.slotIds.every(validId) && saved.total === saved.slotIds.length &&
            new Set(saved.slotIds.map(id => store().idKey(id))).size === saved.total &&
            Array.isArray(saved.rows) && saved.rows.length > 0 && saved.rows.length <= saved.slotIds.length && saved.offset === saved.rows.length &&
            saved.rows.every(r => object(r) && Object.keys(r).every(k => specFields.includes(k))), checkpointError);
        for (let i = 0; i < saved.rows.length; i += 12)
            validate('world-blueprint:outline', { rows: saved.rows.slice(i, i + 12) });
    }
    function checkProject(value) {
        requireValue(object(value) && validId(value.id) && text(value.owner) && typeof value.relayEnabled === 'boolean' &&
            [1, 2, 3, 4].includes(Number(value.step)) && typeof value.step === 'number' &&
            [value.title, value.overview, value.cast, value.skeleton, value.profileId, value.polishProfileId].every(text) &&
            [value.cardId, value.bookId].every(v => v === null || validId(v)) &&
            Array.isArray(value.materials) && Array.isArray(value.rows), checkpointError);
        if (value.outlinePending !== undefined)
            checkOutline(value.outlinePending);
        const seen = new Set();
        for (const r of value.rows) {
            requireValue(object(r) && validId(r.id) && !seen.has(String(r.id)) && validSpec(r) &&
                [r.selected, r.enabled, r.selective, r.locked].every(v => typeof v === 'boolean') && strings(r.secondaryKeys) &&
                strings(r.sourceNames) && Array.isArray(r.replacements) && app.TAWritingReferences.validOptions({ replacements: r.replacements }) &&
                [r.sourceBookId, r.sourceEntryId, r.referenceId, r.presetId].every(v => v === null || validId(v)) &&
                [r.content, r.error, r.warning, r.draft, r.polished, r.profileId, r.polishProfileId, r.instruction, r.outletName].every(text) &&
                ['verbatim', 'ai_write', 'inherit', 'preset'].some(v => r.source === v) && (r.adaptMode === 'ai' || r.adaptMode === 'local') &&
                ['default', 'single', 'relay'].some(v => r.modelMode === v) && ['draft', 'polished', 'manual'].some(v => r.version === v) &&
                ['idle', 'running', 'done', 'error'].some(v => r.state === v) && (r.state !== 'done' || filled(r.content)) &&
                (!r.locked || r.state === 'done'), checkpointError);
            seen.add(String(r.id));
            if (r.pendingText !== undefined)
                requireValue(object(r.pendingText) && filled(r.pendingText.recordId) &&
                    filled(r.pendingText.partialContent) && (r.pendingText.stage === 'draft' || r.pendingText.stage === 'polish'), checkpointError);
        }
    }
    function saved(storage) {
        const raw = storage.getItem(key);
        if (raw === null)
            return null;
        let data;
        try {
            data = JSON.parse(raw);
        }
        catch {
            throw Error(checkpointError);
        }
        requireValue(object(data) && data.version === 1 && filled(data.revision) && object(data.project), checkpointError);
        return { revision: data.revision, project: data.project };
    }
    function load(storage = active ?? localStorage) {
        const data = saved(storage);
        if (!data || data.project.owner !== owner())
            return null;
        checkProject(data.project);
        const p = project(data.project);
        for (const r of p.rows)
            if (r.state === 'running')
                r.state = filled(r.content) ? 'done' : r.pendingText ? 'error' : 'idle';
        revisions.set(p, { revision: data.revision, storage });
        return p;
    }
    function current(p, storage) {
        checkOwner(p);
        const data = saved(storage);
        const revision = data?.project.owner === p.owner ? data.revision : undefined;
        requireValue(revision === revisions.get(p)?.revision, '另一窗口已更新蓝图，请重新打开。');
    }
    function save(p, storage = active ?? localStorage) {
        current(p, storage);
        const value = project(p);
        checkProject(value);
        const revision = store().uid('checkpoint');
        const data = JSON.stringify({ version: 1, revision, project: value });
        requireValue(!/data:image\/[^,\s]+;base64,/i.test(data), '图片不会写入蓝图断点，请移除图片数据。');
        storage.setItem(key, data);
        revisions.set(p, { revision, storage });
    }
    function clear(p, storage = active ?? localStorage) {
        if (p) {
            current(p, storage);
            revisions.delete(p);
        }
        storage.removeItem(key);
    }
    function health(p, lib) {
        const { book } = targets(p, lib), selected = p.rows.filter(r => r.selected);
        const names = [...new Set(selected.flatMap(r => r.sourceNames.concat(r.replacements.map(pair => pair.from))))];
        // A generated neighbouring row can use the agreed longer name too.
        // Never infer a mapping when two slots disagree or the row has its own.
        const shared = new Map();
        for (const { from, to } of selected.flatMap(r => r.replacements))
            if (from)
                shared.set(from, shared.has(from) && shared.get(from) !== to ? '' : to);
        const approved = [...shared].filter(([from, to]) => to.includes(from)).map(([from, to]) => ({ from, to }));
        const warnings = selected.flatMap(r => {
            const own = new Set(r.replacements.map(pair => pair.from));
            const pairs = r.replacements.concat(approved.filter(pair => !own.has(pair.from))).slice(0, 128);
            return residues(r, names, pairs).map(hit => ({ ...hit, id: r.id, comment: r.comment }));
        });
        const orphans = [], words = new Map();
        let chars = 0, tokens = 0, constants = 0;
        for (const entry of [...(book?.entries ?? []), ...selected]) {
            if (entry.enabled === false)
                continue;
            const label = entry.comment || tr('未命名');
            const keys = new Set((entry.keys ?? []).map(k => k.trim().toLowerCase()).filter(Boolean));
            if (!entry.constant && !keys.size)
                orphans.push(label);
            for (const k of keys) {
                if (!words.has(k))
                    words.set(k, []);
                words.get(k).push(label);
            }
            if (entry.constant) {
                constants++;
                const amount = app.TAContext.estimate(entry.content ?? '');
                chars += amount.chars;
                tokens += amount.tokens;
            }
        }
        const collisions = [...words].filter(([, comments]) => comments.length > 1).map(([key, comments]) => ({ key, comments }));
        return { orphans, collisions, constants, chars, tokens, warnings, selected: selected.length,
            unfinished: selected.filter(r => r.state !== 'done' || !filled(r.content) || !filled(r.comment)).length };
    }
    const applying = new WeakSet();
    async function commit(p, options = {}) {
        requireValue(!applying.has(p), stale);
        const checkpoint = revisions.get(p);
        if (checkpoint)
            current(p, checkpoint.storage);
        const lib = app.TAUI.state.lib, { book, card } = targets(p, lib), selected = p.rows.filter(r => r.selected);
        requireValue(selected.length && selected.every(r => r.state === 'done' && filled(r.comment) && filled(r.content) && validSpec(r)), '请先完成勾选条目的正文和标题。');
        requireValue(selected.every(r => r.position !== 'outlet' || filled(r.outletName)), '缺少出口名');
        requireValue(!selected.some(r => r.source === 'preset' && residues(r).length), '请先处理预设中残留的旧名。');
        const ids = new Set(book?.entries.map(e => store().idKey(e.id)));
        const entries = selected.map(r => {
            const id = store().uid('lore');
            requireValue(!ids.has(id), stale);
            ids.add(id);
            return { id, ...metadata(r), comment: r.comment, content: r.content, locked: app.TAWorkLocks.locked(r) };
        });
        const next = { ...lib }, works = [], operations = [];
        let previousBookId;
        const bookId = book?.id ?? store().uid('world');
        if (book) {
            const expanded = { ...book, entries: book.entries.concat(entries) };
            works.push(['worldBooks', book]);
            next.worldBooks = lib.worldBooks.map(item => item === book ? expanded : item);
            for (const value of entries)
                operations.push({ kind: 'add-entry', path: ['worldBooks'], id: book.id, value });
        }
        else {
            requireValue(filled(p.title), '请填写新世界书名称。');
            requireValue(!store().byId(lib.worldBooks, bookId), stale);
            const created = { id: bookId, name: p.title, description: p.overview, entries };
            next.worldBooks = [...lib.worldBooks, created];
            operations.push({ kind: 'add', path: ['worldBooks'], value: created });
            if (card && options.bind !== 'keep') {
                const bound = app.TAEntryImpact.cardBook(card);
                requireValue(bound === undefined || options.bind === 'replace', '请选择更新绑定或保留原绑定。');
                if (Object.hasOwn(options, 'expectedBinding'))
                    requireValue(store().idKey(options.expectedBinding) === store().idKey(bound), stale);
                if (bound !== undefined && store().byId(lib.worldBooks, bound))
                    previousBookId = bound;
                next.characters = lib.characters.map(c => c === card ? { ...c, embeddedBookId: bookId } : c);
                works.push(['characters', card]);
                operations.push({ kind: 'set', path: ['characters'], id: card.id, field: 'embeddedBookId', before: card.embeddedBookId, after: bookId });
            }
        }
        const receipt = structuredClone({ owner: p.owner, bookId, previousBookId, operations });
        applying.add(p);
        try {
            await app.TAHistory.commitWorks(next, works, { reason: tr(book ? '按蓝图扩写新条目' : '蓝图模式建新世界书'), recordChanges: true });
            return receipt;
        }
        finally {
            applying.delete(p);
        }
    }
    async function undo(receipt) {
        checkOwner(receipt);
        const { lib, replyReference } = app.TAUI.state, { bookId, operations, previousBookId } = receipt;
        const book = store().byId(lib.worldBooks, bookId);
        requireValue(book && (previousBookId === undefined || store().byId(lib.worldBooks, previousBookId)), stale);
        const added = operations.flatMap(op => op.kind === 'add-entry' ? [op.value.id] : []);
        const linked = lib.characters.some(c => store().sameId(c.statusBar?.bookId, bookId) &&
            (!added.length || added.some(id => store().sameId(c.statusBar?.worldEntryId, id))));
        requireValue(!linked && (added.length
            ? !app.TAEntryImpact.referencesEntries(lib, bookId, added, replyReference)
            : !store().sameId(replyReference?.bookId, bookId)), '新增内容已有后续引用，请先解除关联再撤销。');
        const works = [['worldBooks', book]];
        const next = { ...lib, worldBooks: lib.worldBooks.map(item => item === book ? { ...book, entries: book.entries.slice() } : item) };
        for (const op of operations)
            if (op.kind === 'set') {
                const card = store().byId(lib.characters, op.id);
                requireValue(card, stale);
                works.push(['characters', card]);
                next.characters = lib.characters.map(c => c === card ? { ...c } : c);
            }
        // Reuse the proposal guards for later edits and every surviving library
        // reference. Only the newly inserted rows and the binding are reversed.
        app.NIJANAI.undo(next, receipt);
        await app.TAHistory.commitWorks(next, works, { reason: tr('撤销蓝图入库'), recordChanges: true,
            forbidBoundDeletion: app.NIJANAI.addedWorks(receipt) });
    }
    Object.assign(globalThis, { TAWorldBlueprint: { project, row, skeletons, extract, attachPreset, selectDocument, presetFor,
            validate, outlineRow, continuationInput, mergeContinuation, outline, outlineCurrent, queue, edit, version, residues, repair, health, commit, undo, key, sessionCheckpoint, save, load, clear } });
})();
(function(root){
  'use strict';
  if(!root.TAI18n)return;
  const languages=['zh','en','ja','ru','ko','th'];
  const phrases=[
    ["继续生成剩余目录","Generate the remaining outline","残りの目次を生成","Дополнить оставшуюся часть плана","남은 목차 생성","สร้างสารบัญส่วนที่เหลือ"],
    ["蓝图或目标已变化，请重新生成目录。","The blueprint or target changed. Generate the outline again.","設計図または対象が変わりました。目次を作り直してください。","План или выбранный объект изменился. Создайте оглавление заново.","설계도나 대상이 변경되었습니다. 목차를 다시 생성하세요.","พิมพ์เขียวหรือเป้าหมายเปลี่ยนไป โปรดสร้างสารบัญใหม่"],
    ["简洁视图","Simple view","シンプル表示","Простой вид","간단히 보기","มุมมองแบบย่อ"],
    ["高级视图","Advanced view","詳細表示","Расширенный вид","상세 보기","มุมมองขั้นสูง"],
    ["触发、注入与写法","Triggers, placement and writing","発動条件・挿入位置・書き方","Условия, вставка и стиль","활성 조건, 삽입 위치 및 작성 방식","เงื่อนไข ตำแหน่งแทรก และวิธีเขียน"],
    ["回到蓝图工作台","Return to blueprint","設計図に戻る","Вернуться к плану","설계도로 돌아가기","กลับไปยังพิมพ์เขียว"],
    ["在系统消息中心查看","View in System messages","システムメッセージで確認","Открыть в системных сообщениях","시스템 메시지에서 보기","ดูในศูนย์ข้อความระบบ"],
    ["继续续写","Continue writing","続きを書く","Продолжить текст","이어서 쓰기","เขียนต่อ"],
    ['续写蓝图条目','Continue blueprint entry','設計図の項目の続きを書く','Продолжить статью плана','설계도 항목 이어 쓰기','เขียนรายการในแผนผังต่อ'],
    ['已保留本段正文，可继续续写。','This passage is saved. You can continue writing.','ここまでの本文を保存しました。続けて書けます。','Отрывок сохранён. Можно продолжить работу.','여기까지 저장했어요. 이어서 쓸 수 있어요.','บันทึกข้อความส่วนนี้แล้ว เขียนต่อได้เลย'],
    ['暂未开放（重构中）','Unavailable during redesign','改修のため一時休止中','Временно недоступно (идёт переработка)','개편 중으로 일시 중단','ปิดชั่วคราวเพื่อปรับปรุง'],
    ['蓝图模式正在重构，将在后续版本重新开放。','Blueprint mode is being redesigned and will return in a future release.','設計図モードは改修中です。今後のバージョンで再開します。','Режим планирования перерабатывается и вернётся в одном из следующих выпусков.','설계도 모드는 개편 중이며 이후 버전에서 다시 제공됩니다.','กำลังปรับปรุงโหมดพิมพ์เขียวและจะเปิดให้ใช้อีกครั้งในเวอร์ชันถัดไป'],
    ['按次关键词条件触发','Apply secondary keyword conditions','副キーの条件を適用','Учитывать условия дополнительных ключей','보조 키워드 조건 적용','ใช้เงื่อนไขคีย์เวิร์ดรอง'],
    ['跳转到蓝图条目','Jump to a blueprint entry','設計図の項目へ移動','Перейти к статье плана','설계도 항목으로 이동','ไปยังรายการในแผนผัง'],
    ['勾选全部条目','Select all entries','全項目を選択','Выбрать все статьи','모든 항목 선택','เลือกทุกรายการ'],
    ['前序成稿或摘要','Earlier entries or summaries','先行項目の本文または要約','Предыдущие статьи или их сводки','앞선 완성본 또는 요약','รายการก่อนหน้าหรือสรุป'],
    ['替换残留旧名','Replace remaining old names','残った旧名を置換','Заменить оставшиеся старые имена','남은 이전 이름 바꾸기','แทนที่ชื่อเดิมที่เหลือ'],
    ['模型会收到所选角色卡、总纲、名单、目录、普通参考及前序成稿或摘要。','Requests include the selected character, overview, cast, outline, regular references and earlier entries or summaries.','選択したカード、概要、登場人物、目次、通常の参考資料、先行原稿または要約をモデルに送信します。','Модель получит выбранную карточку, описание мира, список героев, план, обычные материалы и предыдущие статьи или их сводку.','선택한 카드, 개요, 등장인물, 목차, 일반 참고 자료, 앞선 원고 또는 요약을 모델에 보냅니다.','โมเดลจะได้รับการ์ดที่เลือก ภาพรวม รายชื่อตัวละคร สารบัญ ข้อมูลอ้างอิงทั่วไป และเนื้อหาหรือสรุปรายการก่อนหน้า'],
    ['语义改配会发送预设正文和换名规则，扩写时仅附上原书条目索引。','AI adaptation sends the preset and name mappings. For an expansion, only the existing entry index is included.','AI による調整ではプリセット本文と名前の対応を送信し、追記時に元の本から添えるのは項目の索引だけです。','ИИ получит текст шаблона и соответствия имён. Из дополняемой книги передаётся только указатель статей.','AI 맞춤에는 프리셋 본문과 이름 대응표를 보냅니다. 확장 시 원본 책에서는 항목 색인만 첨부합니다.','การปรับด้วย AI จะส่งเนื้อหาพรีเซ็ตและรายการเปลี่ยนชื่อ เมื่อเพิ่มเนื้อหาจะส่งเฉพาะดัชนีรายการของหนังสือเดิม'],
    ['蓝图模式建新世界书','Create a world book from a blueprint','設計図からワールドブックを新規作成','Создать книгу мира по плану','설계도로 새 월드북 만들기','สร้างหนังสือโลกจากพิมพ์เขียว'],
    ['按蓝图扩写新条目','Add entries from a blueprint','設計図から項目を追加','Дополнить книгу по плану','설계도로 새 항목 추가','เพิ่มรายการตามพิมพ์เขียว'],
    ['生成目录蓝图','Generate outline','目次の設計図を生成','Составить план','목차 설계도 생성','สร้างโครงสารบัญ'],
    ['按蓝图精写单条','Write one blueprint entry','設計図から1項目を執筆','Написать один пункт плана','설계도 항목 하나 집필','เขียนหนึ่งรายการจากพิมพ์เขียว'],
    ['开始按蓝图精写','Write selected entries','選択した項目を順番に執筆','Написать выбранные статьи','선택한 항목 순서대로 집필','เริ่มเขียนรายการที่เลือก'],
    ['合并追加到当前世界书','Append to this world book','このワールドブックに追記','Добавить в текущую книгу мира','현재 월드북에 추가','เพิ่มลงในหนังสือโลกเล่มนี้'],
    ['收入资料库并绑定角色卡','Save and link to character','保存してキャラクターカードに紐付ける','Сохранить и привязать к персонажу','저장하고 캐릭터 카드에 연결','บันทึกและเชื่อมกับการ์ดตัวละคร'],
    ['撤销蓝图入库','Undo blueprint import','設計図の登録を元に戻す','Отменить сохранение по плану','설계도 저장 취소','เลิกทำการบันทึกพิมพ์เขียว'],
    ['蓝图已收入资料库','World book saved to the library','ワールドブックをライブラリに保存しました','Книга мира сохранена в библиотеке','월드북을 라이브러리에 저장했습니다','บันทึกหนังสือโลกลงคลังแล้ว'],
    ['正在生成目录蓝图…','Generating the outline…','目次を生成中…','Составляем план…','목차 생성 중…','กำลังสร้างโครงสารบัญ…'],
    ['骨架与原料','Structure and sources','構成と資料','Структура и материалы','구조와 자료','โครงสร้างและวัตถุดิบ'],
    ['目录蓝图','Outline','目次','План','목차','สารบัญ'],
    ['逐条精写','Write entries','項目を執筆','Работа над статьями','항목 집필','เขียนทีละรายการ'],
    ['体检与入库','Check and save','点検と保存','Проверка и сохранение','점검 및 저장','ตรวจและบันทึก'],
    ['单主角深度精雕','One protagonist in depth','主人公一人を掘り下げる','Глубокая проработка главного героя','단일 주인공 심층 설정','เจาะลึกตัวเอกคนเดียว'],
    ['世界总纲','World overview','世界の概要','Обзор мира','세계 개요','ภาพรวมของโลก'],
    ['核心关系','Key relationships','主要な関係','Основные отношения','핵심 관계','ความสัมพันธ์หลัก'],
    ['日常场景','Everyday scenes','日常の場面','Повседневные сцены','일상 장면','ฉากชีวิตประจำวัน'],
    ['情感进阶','Emotional development','感情の変化','Развитие чувств','감정 변화','พัฒนาการทางอารมณ์'],
    ['私密机制','Private interactions','個人的なやりとり','Личное общение','사적인 상호작용','ปฏิสัมพันธ์ส่วนตัว'],
    ['多角色群像大世界','Ensemble world','群像劇の世界','Мир с ансамблем персонажей','다인물 군상 세계관','โลกที่มีตัวละครหลายคน'],
    ['世界观规则','Rules of the world','世界のルール','Правила мира','세계관 규칙','กฎของโลก'],
    ['势力地标','Factions and landmarks','勢力と名所','Фракции и ориентиры','세력과 주요 장소','กลุ่มอำนาจและสถานที่สำคัญ'],
    ['核心主角群','Main cast','主要人物','Главные герои','주요 인물','ตัวละครหลัก'],
    ['配角群像','Supporting cast','脇役たち','Второстепенные персонажи','조연 인물군','ตัวละครสมทบ'],
    ['事件节点','Key events','転機となる出来事','Ключевые события','주요 사건','เหตุการณ์สำคัญ'],
    ['规则与机制扩展包','Rules and mechanics','ルールと仕組みの拡張','Расширение правил и механик','규칙과 시스템 확장','ส่วนเสริมกฎและกลไก'],
    ['核心公理','Core principles','基本原則','Основные принципы','핵심 원칙','หลักการพื้นฐาน'],
    ['数值规则','Numerical rules','数値のルール','Числовые правила','수치 규칙','กฎตัวเลข'],
    ['触发机制','Trigger mechanics','発動の仕組み','Механика активации','발동 방식','กลไกการเปิดใช้'],
    ['边界条款','Limits and exceptions','制約と例外','Ограничения и исключения','제약 및 예외','ข้อจำกัดและข้อยกเว้น'],
    ['蓝图骨架','Blueprint structure','設計図の構成','Структура плана','설계도 구조','โครงสร้างพิมพ์เขียว'],
    ['骨架来源书','Source world book','構成の抽出元','Книга-образец','원본 월드북','หนังสือโลกต้นแบบ'],
    ['从已有世界书抽取骨架','Extract structure from a book','既存の本から構成を抽出','Взять структуру из книги','기존 월드북에서 구조 추출','ถอดโครงจากหนังสือที่มีอยู่'],
    ['带入常驻条目','Carry over permanent entries','常時有効な項目を引き継ぐ','Перенести постоянные статьи','상시 항목 가져오기','นำรายการที่เปิดใช้เสมอมาด้วย'],
    ['更换蓝图骨架','Change structure','構成を変更','Сменить структуру','설계도 구조 변경','เปลี่ยนโครงสร้าง'],
    ['替换待写的 AI 槽位？已完成和本地来源的条目将保留。','Replace pending AI slots? Finished entries and local sources will stay.','未執筆の AI 枠を差し替えますか？完成済みの項目とローカルの資料は残ります。','Заменить незаполненные пункты для ИИ? Готовые статьи и локальные источники останутся.','AI가 쓸 대기 항목을 바꿀까요? 완성된 항목과 로컬 자료는 유지됩니다.','แทนที่ช่องที่ AI ยังไม่ได้เขียนหรือไม่ รายการที่เสร็จแล้วและแหล่งข้อมูลในเครื่องจะยังอยู่'],
    ['所选世界书没有条目。','The selected world book has no entries.','選択した本には項目がありません。','В выбранной книге мира нет статей.','선택한 월드북에 항목이 없습니다.','หนังสือโลกที่เลือกไม่มีรายการ'],
    ['本次世界观总纲','World outline for this project','今回の世界設定の概要','Описание мира для этого проекта','이번 세계관 개요','โครงโลกสำหรับงานนี้'],
    ['角色名单','Cast list','登場人物一覧','Список персонажей','등장인물 목록','รายชื่อตัวละคร'],
    ['手动编辑目录','Edit outline manually','手動で目次を編集','Изменить план вручную','목차 직접 편집','แก้สารบัญด้วยตนเอง'],
    ['参考档案与直插原文','References and verbatim inserts','参考資料と原文の挿入','Материалы и дословные вставки','참고 자료와 원문 삽입','เอกสารอ้างอิงและข้อความต้นฉบับ'],
    ['普通参考随请求发送，直插原文仅提供简短摘要。','Requests include reference text. Verbatim inserts are only summarized.','通常の参考資料は本文を送信します。原文挿入には短い要約のみを使います。','Запрос включает обычные материалы. Для дословных вставок передаётся лишь краткая сводка.','일반 참고 자료는 요청에 포함되고 원문 삽입은 짧은 요약만 전달됩니다.','คำขอจะส่งเนื้อหาอ้างอิงทั่วไป ส่วนข้อความที่แทรกตามต้นฉบับจะส่งเพียงสรุปสั้น ๆ'],
    ['直插档案','Insert from file','挿入する資料','Файл для вставки','원문 삽입 자료','ไฟล์ที่จะแทรก'],
    ['写法来源','Writing source','執筆元','Источник текста','작성 방식','แหล่งที่มาของเนื้อหา'],
    ['AI 精写','Write with AI','AI で執筆','Написать с ИИ','AI 집필','เขียนด้วย AI'],
    ['原样继承','Keep original text','原文を継承','Перенести как есть','원문 그대로 가져오기','ใช้ข้อความต้นฉบับ'],
    ['分组','Group','グループ','Группа','그룹','กลุ่ม'],
    ['字数档位','Target length','目標文字数','Объём текста','목표 분량','ความยาวเป้าหมาย'],
    ['精简 · 约 300 字','Brief · ~300 characters','簡潔 · 約300字','Кратко · около 300 знаков','간단히 · 약 300자','กระชับ · ราว 300 ตัวอักษร'],
    ['标准 · 约 800 字','Standard · ~800 characters','標準 · 約800字','Обычно · около 800 знаков','표준 · 약 800자','มาตรฐาน · ราว 800 ตัวอักษร'],
    ['深度 · 1,500 字以上','In depth · 1,500+ characters','詳細 · 1,500字以上','Подробно · от 1 500 знаков','심층 · 1,500자 이상','เจาะลึก · ตั้งแต่ 1,500 ตัวอักษร'],
    ['出口名称','Outlet name','出力先の名前','Имя выхода','출력 위치 이름','ชื่อช่องส่งออก'],
    ['内容提要','Synopsis','内容の要約','Краткое содержание','내용 요약','เรื่องย่อ'],
    ['新增槽位','Add a slot','枠を追加','Добавить пункт','슬롯 추가','เพิ่มช่อง'],
    ['移除这个槽位及其正文？','Remove this slot and its text?','この枠と本文を削除しますか？','Удалить пункт вместе с текстом?','이 슬롯과 본문을 삭제할까요?','ลบช่องนี้และเนื้อหาออกหรือไม่'],
    ['跟随蓝图默认模型','Use blueprint defaults','設計図の既定設定を使用','Как в настройках плана','설계도 기본값 사용','ตามค่าเริ่มต้นของพิมพ์เขียว'],
    ['指定单个模型','Choose one model','モデルを個別に指定','Выбрать одну модель','모델 하나 지정','เลือกโมเดลเดียว'],
    ['行级模型','Model for this entry','この項目のモデル','Модель для этой статьи','이 항목의 모델','โมเดลสำหรับรายการนี้'],
    ['确定','Confirm','確定','Подтвердить','확인','ยืนยัน'],
    ['继续','Resume','再開','Продолжить','계속','ทำต่อ'],
    ['暂停','Pause','一時停止','Приостановить','일시 정지','พัก'],
    ['等待重写','Rewrite queued','書き直し待ち','Ожидает доработки','다시 쓰기 대기','รอเขียนใหม่'],
    ['等待精写','Pending','執筆待ち','В очереди','집필 대기','รอเขียน'],
    ['已完成','Complete','完了','Готово','완료','เสร็จแล้ว'],
    ['精写中','Writing','執筆中','Идёт работа','집필 중','กำลังเขียน'],
    ['精写失败','Failed','執筆失敗','Ошибка','집필 실패','เขียนไม่สำเร็จ'],
    ['单条批注','Note for this entry','この項目へのコメント','Указание к этой статье','이 항목에 대한 지시','หมายเหตุสำหรับรายการนี้'],
    ['换模型或单条重写','Rewrite with the chosen model','選択したモデルで書き直す','Переписать выбранной моделью','선택한 모델로 다시 쓰기','เขียนใหม่ด้วยโมเดลที่เลือก'],
    ['重新套用','Apply again','再適用','Применить снова','다시 적용','ใช้อีกครั้ง'],
    ['切换版本会替换当前手改正文。','Switching versions replaces your manual edits.','切り替えると手動編集した本文が置き換わります。','При смене версии внесённые вручную правки заменятся.','버전을 바꾸면 직접 수정한 본문이 대체됩니다.','การสลับเวอร์ชันจะแทนที่เนื้อหาที่แก้ไขด้วยตนเอง'],
    ['停止当前请求并关闭蓝图工作台？','Stop the request and close the blueprint?','リクエストを停止して設計図を閉じますか？','Остановить запрос и закрыть план?','요청을 중지하고 설계도를 닫을까요?','หยุดคำขอและปิดพิมพ์เขียวหรือไม่'],
    ['清空另起','Clear and start over','消去してやり直す','Очистить и начать заново','지우고 다시 시작','ล้างแล้วเริ่มใหม่'],
    ['清空当前蓝图、成稿和断点？资料库中的作品将保留。','Clear this blueprint, its text and checkpoint? Saved library items will stay.','現在の設計図、本文、再開データを消去しますか？ライブラリの作品は残ります。','Очистить план, его тексты и точку продолжения? Работы в библиотеке останутся.','설계도와 원고 및 재개 지점을 지울까요? 라이브러리의 작품은 유지됩니다.','ล้างพิมพ์เขียว เนื้อหา และจุดบันทึกหรือไม่ ผลงานในคลังจะยังอยู่'],
    ['上次蓝图属于另一目标，请从原入口恢复或清空另起。','The saved blueprint has another destination. Reopen it from its original page or clear it.','保存した設計図の対象が異なります。元の画面から再開するか、消去してください。','У плана другая целевая книга. Откройте его с исходной страницы или очистите.','저장된 설계도의 대상이 다릅니다. 원래 화면에서 복원하거나 지우세요.','พิมพ์เขียวเดิมมีปลายทางอื่น ให้เปิดจากหน้าเดิมหรือล้างแล้วเริ่มใหม่'],
    ['恢复上次蓝图断点继续精写','Resume the saved blueprint','前回の設計図から執筆を再開','Продолжить с сохранённого места','저장한 설계도에서 이어 쓰기','เขียนต่อจากจุดที่บันทึกไว้'],
    ['无法恢复蓝图断点，请清空后重新开始。','Could not restore the blueprint. Clear it to start again.','再開データを読み込めません。消去してやり直してください。','Не удалось открыть план. Очистите его и начните заново.','설계도를 복원할 수 없습니다. 지우고 다시 시작하세요.','กู้คืนพิมพ์เขียวไม่ได้ โปรดล้างแล้วเริ่มใหม่'],
    ['另一窗口已更新蓝图，请重新打开。','Another window changed the blueprint. Reopen it to continue.','別のウィンドウで更新されました。開き直してください。','План изменён в другом окне. Откройте его заново.','다른 창에서 설계도가 변경되었습니다. 다시 여세요.','พิมพ์เขียวถูกแก้ไขในหน้าต่างอื่น โปรดเปิดใหม่'],
    ['图片不会写入蓝图断点，请移除图片数据。','Remove embedded images before saving the blueprint.','設計図を保存するには埋め込み画像を削除してください。','Перед сохранением плана удалите встроенные изображения.','설계도를 저장하려면 삽입된 이미지 데이터를 제거하세요.','โปรดลบข้อมูลรูปภาพที่ฝังไว้ก่อนบันทึกพิมพ์เขียว'],
    ['蓝图断点未保存，请在关闭前重试。','Checkpoint not saved. Retry before closing.','再開データが保存されていません。閉じる前に再試行してください。','Точка продолжения не сохранена. Повторите попытку перед закрытием.','재개 지점이 저장되지 않았습니다. 닫기 전에 다시 시도하세요.','ไม่ได้บันทึกจุดพัก โปรดลองใหม่ก่อนปิด'],
    ['断点未保存，关闭会丢失最近的修改。','The checkpoint was not saved. Closing will discard recent edits.','再開データが未保存のため、閉じると最近の編集が失われます。','Точка продолжения не сохранена. При закрытии последние правки будут утрачены.','재개 지점이 저장되지 않아 닫으면 최근 수정 내용이 사라집니다.','ยังไม่ได้บันทึกจุดพัก การปิดจะทำให้การแก้ไขล่าสุดหายไป'],
    ['蓝图目录或正文格式不正确，请重试。','The outline or entry has an invalid format. Try again.','目次または本文の形式が正しくありません。再試行してください。','Неверный формат плана или текста. Повторите попытку.','목차 또는 본문 형식이 올바르지 않습니다. 다시 시도하세요.','รูปแบบสารบัญหรือเนื้อหาไม่ถูกต้อง โปรดลองอีกครั้ง'],
    ['找不到这行的来源，请重新选择。','The source for this row is missing. Select it again.','この行の資料が見つかりません。選び直してください。','Источник для этой строки не найден. Выберите его заново.','이 행의 출처를 찾을 수 없습니다. 다시 선택하세요.','ไม่พบแหล่งข้อมูลของแถวนี้ โปรดเลือกใหม่'],
    ['先启用至少一个待写的 AI 槽位。','Select at least one pending AI slot.','未執筆の AI 枠を1つ以上有効にしてください。','Выберите хотя бы один незаполненный пункт для ИИ.','AI가 집필할 대기 항목을 하나 이상 선택하세요.','เลือกช่องที่รอ AI เขียนอย่างน้อยหนึ่งช่อง'],
    ['先勾选要精写的条目。','Select entries to write first.','先に執筆する項目を選択してください。','Сначала выберите статьи для написания.','먼저 집필할 항목을 선택하세요.','เลือกรายการที่จะเขียนก่อน'],
    ['蓝图队列正在运行。','The blueprint queue is already running.','設計図のキューは実行中です。','Очередь плана уже запущена.','설계도 대기열이 이미 실행 중입니다.','กำลังดำเนินการคิวพิมพ์เขียวอยู่'],
    ['请先完成勾选条目的正文和标题。','Finish the title and text of every selected entry.','選択した全項目の見出しと本文を完成させてください。','Заполните заголовок и текст каждой выбранной статьи.','선택한 항목의 제목과 본문을 모두 완성하세요.','กรอกชื่อและเนื้อหาของทุกรายการที่เลือกให้ครบ'],
    ['请先处理预设中残留的旧名。','Resolve old names left in adapted presets first.','プリセットに残った旧名を先に修正してください。','Сначала замените старые имена, оставшиеся в шаблонах.','먼저 프리셋에 남은 이전 이름을 수정하세요.','แก้ชื่อเดิมที่ยังอยู่ในพรีเซ็ตก่อน'],
    ['请填写新世界书名称。','Enter a name for the new world book.','新しいワールドブックの名前を入力してください。','Укажите название новой книги мира.','새 월드북의 이름을 입력하세요.','ใส่ชื่อหนังสือโลกเล่มใหม่'],
    ['请选择更新绑定或保留原绑定。','Choose whether to replace or keep the current link.','現在の紐付けを変更するか維持するか選んでください。','Выберите, заменить или сохранить текущую связь.','기존 연결을 바꿀지 유지할지 선택하세요.','เลือกว่าจะเปลี่ยนหรือคงการเชื่อมโยงเดิม'],
    ['本地快速体检','Run local checks','ローカルで一括点検','Локальная проверка','로컬 빠른 점검','ตรวจด่วนในเครื่อง'],
    ['孤岛死条目','Entries without triggers','発動条件のない項目','Статьи без условий активации','발동 조건이 없는 항목','รายการที่ไม่มีเงื่อนไขเปิดใช้'],
    ['主关键词撞车','Shared primary keywords','重複する主要キーワード','Совпадения основных ключей','주요 키워드 중복','คำหลักที่ซ้ำกัน'],
    ['收入资料库','Save to library','ライブラリに保存','Сохранить в библиотеке','라이브러리에 저장','บันทึกลงคลัง'],
    ['更新绑定为新书','Link to the new world book','新しい本に紐付け直す','Привязать к новой книге','새 월드북에 연결','เปลี่ยนไปเชื่อมกับเล่มใหม่'],
    ['保留原绑仅入库','Keep the current link and save only','今の紐付けを維持して保存のみ','Сохранить без изменения связи','기존 연결을 유지하고 저장만 하기','คงการเชื่อมโยงเดิมและบันทึกเท่านั้น'],
    ['仅收入资料库','Save without linking','紐付けずに保存','Сохранить без привязки','연결 없이 저장','บันทึกโดยไม่เชื่อมโยง'],
    ['角色卡绑定','Character link','キャラクターの紐付け','Привязка к персонажу','캐릭터 카드 연결','การเชื่อมต่อกับการ์ดตัวละคร'],
  ];
  const templates={
    'bp.outlinePending':["已保留目录 {offset} / {total} 行","Saved {offset} of {total} outline rows","目次を {offset} / {total} 行保存済み","Сохранено строк плана {offset} из {total}","목차 {offset} / {total}개 저장됨","บันทึกสารบัญแล้ว {offset} จาก {total} รายการ"],
    'bp.options':["接力、参考与常驻条目 · 已选 {count} 项","Relay, references and permanent entries · {count} selected","リレー・資料・常時有効項目 · {count} 件選択","Этапы, материалы и постоянные записи · выбрано {count}","릴레이, 자료 및 상시 항목 · {count}개 선택","การเขียนต่อกัน เอกสารและรายการถาวร · เลือก {count} รายการ"],
    'bp.bytes':["已接收 {count} 字节","{count} bytes received","{count} バイト受信","Получено байт · {count}","{count}바이트 수신","รับแล้ว {count} ไบต์"],
    'bp.cache':["本次前缀缓存命中 {count} Token","Prefix cache hits this session · {count} tokens","今回のプレフィックスキャッシュヒット · {count} トークン","Из кеша префикса за сеанс · {count} токенов","이번 세션 접두사 캐시 적중 · {count} 토큰","ใช้แคชคำนำหน้าในครั้งนี้ {count} โทเคน"],
    'bp.partial':["{stage} · 已保留 {count} 字","{stage} · {count} characters saved","{stage} · {count} 文字保存済み","{stage} · сохранено знаков {count}","{stage} · {count}자 저장됨","{stage} · บันทึกไว้ {count} อักขระ"],
    'bp.tailAnchor':['续写时附上已保存正文的最后 {count} 个字符。','The request includes the last {count} characters of the saved passage.','保存した本文の末尾 {count} 文字を送信します。','В запрос включены последние {count} символов сохранённого текста.','저장한 본문의 마지막 {count}자를 함께 보냅니다.','ส่งอักขระ {count} ตัวท้ายของข้อความที่บันทึกไว้ไปด้วย'],
    'bp.unsupportedFields':['蓝图第 {row} 行含不支持字段：{fields}','Unsupported fields in blueprint row {row} · {fields}','設計図の {row} 行目に未対応の項目があります · {fields}','Неподдерживаемые поля в строке {row} плана · {fields}','설계도 {row}행에서 지원하지 않는 필드 · {fields}','ช่องที่ไม่รองรับในแถว {row} ของแผนผัง · {fields}'],
    'bp.invalidFields':['蓝图第 {row} 行字段无效：{fields}','Invalid fields in blueprint row {row} · {fields}','設計図の {row} 行目の項目が無効です · {fields}','Недопустимые поля в строке {row} плана · {fields}','설계도 {row}행의 잘못된 필드 · {fields}','ช่องที่ไม่ถูกต้องในแถว {row} ของแผนผัง · {fields}'],
    'bp.saved':['上次已完成 {count} / {total} 条','Last session · {count} of {total} complete','前回の進捗 · {count} / {total} 件完了','В прошлый раз готово {count} из {total}','지난 진행 · {count} / {total}개 완료','ครั้งก่อนเสร็จแล้ว {count} จาก {total} รายการ'],
    'bp.progress':['已完成 {count} / {total} 条 · 失败 {failed} 条','{count} of {total} complete · {failed} failed','{count} / {total} 件完了 · {failed} 件失敗','Готово {count} из {total} · Ошибок {failed}','{count} / {total}개 완료 · {failed}개 실패','เสร็จแล้ว {count} จาก {total} · ล้มเหลว {failed}'],
    'bp.expand':['扩写目标已固定。原书 {count} 条仅提供索引，不改写原文。','Destination fixed. Only the index of {count} existing entries is used. Their text stays intact.','追加先を固定しています。既存の{count}項目は索引のみを参照し、本文は変更しません。','Книга выбрана. Используется только указатель из {count} статей. Их текст сохранится.','대상 책이 고정되었습니다. 기존 {count}개 항목은 색인만 참조하며 본문은 유지됩니다.','ล็อกหนังสือปลายทางแล้ว ใช้เฉพาะดัชนีของ {count} รายการเดิมและคงข้อความต้นฉบับไว้'],
    'bp.totals':['勾选 {selected} 条 · 常驻 {constants} 条 · {chars} 字 · 约 {tokens} Token','{selected} selected · {constants} permanent · {chars} characters · ~{tokens} tokens','選択 {selected} 件 · 常時有効 {constants} 件 · {chars} 文字 · 約 {tokens} トークン','Выбрано {selected} · Постоянных {constants} · {chars} знаков · около {tokens} токенов','선택 {selected}개 · 상시 {constants}개 · {chars}자 · 약 {tokens} 토큰','เลือก {selected} รายการ · เปิดเสมอ {constants} รายการ · {chars} ตัวอักษร · ประมาณ {tokens} โทเคน'],
    'bp.unfinished':['还有 {count} 条未完成，请补写或取消勾选。','{count} unfinished. Complete or deselect them.','未完成の項目が{count}件あります。記入するか選択を外してください。','Не завершено {count}. Допишите или снимите выбор.','미완성 항목이 {count}개 있습니다. 완성하거나 선택을 해제하세요.','เหลือ {count} รายการที่ไม่เสร็จ เขียนให้เสร็จหรือยกเลิกการเลือก'],
  };
  const translate=values=>Object.fromEntries(languages.map((name,i)=>[name,values[i]]));
  root.TAI18n.add(Object.fromEntries(phrases.map(values=>[values[0],translate(values)])),
    Object.fromEntries(Object.entries(templates).map(([key,values])=>[key,translate(values)])));
})(globalThis);
(function(root){
  'use strict';
  const app=()=>root.TAUI,lib=()=>app().state.lib,core=()=>root.TAWorldBlueprint;
  const tr=(key,vars)=>app().t(key,vars),find=(rows,id)=>root.TAStore.byId(rows,id);
  const same=(a,b)=>root.TAStore.sameId(a,b);
  const sources={ai_write:'AI 精写',verbatim:'原文直插',preset:'套用预设',inherit:'原样继承'};
  const lengths={short:'精简 · 约 300 字',standard:'标准 · 约 800 字',deep:'深度 · 1,500 字以上'};
  const steps=['骨架与原料','目录蓝图','逐条精写','体检与入库'];
  function node(tag,cls,text){
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(text!=null)el.textContent=text;
    return el;
  }
  function authored(tag,cls,text){
    const el=node(tag,cls,text);el.dataset.noTranslate='';return el;
  }
  function group(cls,...children){
    const el=node('div',cls);el.append(...children);return el;
  }
  const actions=(...children)=>group('bp-actions',...children);
  const grid=(...children)=>group('bp-grid',...children);
  function button(key,label,action,primary=false,disabled=false){
    const b=node('button','btn btn-small'+(primary?' btn-primary':''),tr(label));
    b.type='button';b.dataset.bp=key;b.disabled=disabled;b.onclick=action;
    return b;
  }
  function field(label,input){
    const el=node('label','field bp-field');el.append(node('span','field-label',tr(label)),input);return el;
  }
  function check(key,label,checked,change){
    const box=node('input');box.type='checkbox';box.dataset.bpField=key;
    box.checked=checked;box.onchange=()=>change(box.checked);
    const el=node('label','bp-check');el.append(box,node('span',null,tr(label)));return el;
  }
  function select(key,value,options,change){
    const list=authored('select');list.dataset.bpField=key;
    for(const [id,label] of options){
      const item=authored('option',null,label);item.value=String(id);list.append(item);
    }
    list.value=String(value ?? '');list.onchange=()=>change(list.value);
    return list;
  }
  const labels=options=>Object.entries(options).map(([id,label])=>[id,tr(label)]);
  function workOptions(rows){
    const duplicates=root.TAWorkRelations.duplicateNames(rows);
    return [['',tr('不选用')],...rows.map(item=>[item.id,root.TAWorkPage.itemLabel(item,duplicates)])];
  }
  // Keep one checkpoint owner and one set of DOM controls across route changes.
  let live;
  const owner=()=>root.TALibraryDB?.identity?.();
  function reset(){
    const session=live;live=null;session?.dispose();
  }
  function mountActive(stage,route){
    if(live && live.libraryIdentity!==owner())reset();
    if(!live || live.entry!==route)return false;
    live.dock.remove();
    stage.dataset.route=route;
    stage.ondragover=stage.ondrop=stage.ondragleave=stage.refreshDraftShelf=null;
    if(live.panel.parentElement!==stage){stage.replaceChildren(live.panel);stage.scrollTop=0;}
    live.sync();
    return true;
  }
  function syncStage(stage,route){
    if(mountActive(stage,route) || !live)return;
    live.panel.remove();live.sync();
    if(live.dock.parentElement!==stage)stage.append(live.dock);
  }
  // Tests can temporarily close both entrances without overriding a busy host.
  let testEnabled=true;
  const controls=new WeakMap();
  function setupEntry(control){
    if(!controls.has(control))controls.set(control,{label:control.textContent,busy:control.disabled});
    const {label,busy}=controls.get(control);
    control.disabled=!testEnabled || busy;
    control.textContent=testEnabled?label:label+' · '+tr('暂未开放（重构中）');
    if(testEnabled)control.removeAttribute('title');
    else control.title=tr('蓝图模式正在重构，将在后续版本重新开放。');
  }
  function setTestEnabled(enabled){
    if(typeof enabled!=='boolean')return;
    testEnabled=enabled;
    document.querySelectorAll('[data-blueprint-new],[data-blueprint-expand]').forEach(setupEntry);
  }
  function mountStudio(host,getOptions,busy){
    const create=button('new','蓝图模式建新世界书',()=>{
      const {bookId,...options}=getOptions();
      open(options);
    },true,busy);
    setupEntry(create);
    create.dataset.blueprintNew='';host.append(create);
  }
  function open(options={}){
    if(!testEnabled)return;
    if(live && live.libraryIdentity!==owner())reset();
    if(live){live.activate();return live?.panel;}
    const target=find(lib().worldBooks,options.bookId);
    if(root.TAStore.idKey(options.bookId)!==undefined && !target){
      app().toast(tr('资料库已变化，请重新打开。'),{kind:'error'});return;
    }
    const entry=app().state.route,libraryIdentity=owner();
    const panel=node('section','world-blueprint paper');
    panel.dataset.worldBlueprint='';panel.setAttribute('role','region');panel.tabIndex=-1;
    const active=()=>live?.panel===panel && owner()===libraryIdentity;
    const heading=node('h2',null,tr(target?'按蓝图扩写新条目':'蓝图模式建新世界书'));
    heading.id='bp-title';panel.setAttribute('aria-labelledby',heading.id);
    const status=authored('p','bp-warning'),storageNotice=authored('p','bp-warning');
    status.setAttribute('role','alert');storageNotice.setAttribute('role','status');
    storageNotice.hidden=status.hidden=true;
    const nav=node('nav','bp-steps'),body=node('div','bp-body'),footer=node('div','bp-footer');
    const close=button('close','关闭',requestClose);
    storageNotice.dataset.bpUnsaved='';
    const fork=button('fork','另存为新会话',async()=>{
      if(running())return;
      saving=true;panel.inert=true;
      try{await settled();if(checkpointBlocked)await observe(options.onFork?.());}
      catch(error){blocked(error);}
      finally{panel.inert=false;saving=false;}
    });
    fork.hidden=true;
    const views=actions(),advancedRows=new Set();
    let view='simple';
    for(const [value,label] of [['simple','简洁视图'],['advanced','高级视图']]){
      const control=button('view',label,()=>{
        view=value;advancedRows.clear();paintViews();
        for(const el of body.querySelectorAll('[data-bp-advanced],[data-bp-row-advanced]'))
          el.open=view==='advanced' || el.hasAttribute('data-bp-selected');
      });
      control.dataset.bpView=value;views.append(control);
    }
    function paintViews(){
      for(const el of views.children)el.setAttribute('aria-pressed',String(el.dataset.bpView===view));
    }
    paintViews();
    function extra(key,title,selected,...children){
      const el=node('details','bp-extra');
      const row=key!=='setup';
      el.dataset[row?'bpRowAdvanced':'bpAdvanced']='';
      if(selected)el.dataset.bpSelected='';
      el.open=view==='advanced' || selected || advancedRows.has(key);
      el.ontoggle=()=>el.open?advancedRows.add(key):advancedRows.delete(key);
      el.append(node('summary',null,title),grid(...children));
      return el;
    }
    let p,queue,receipt,restorable,outlineRequest,saving=false,dirty=false;
    let cancelPrompt,translatePrompt,lastRecord,warningId,statusKey,storageDetail;
    let renderedLang=root.TAI18n?.prefs?.lang;
    const hits=new Map(),cache=node('span','bp-muted'),phase=node('span','bp-muted');
    cache.dataset.bpCache='';cache.hidden=true;phase.dataset.bpPhase='';phase.setAttribute('role','status');
    const thoughts=node('details'),reasoning=authored('pre'),stream=authored('pre');
    reasoning.dataset.bpThought='';stream.dataset.bpStream='';
    thoughts.append(node('summary',null,tr('思考过程')),reasoning);
    const openMessages=()=>root.TASystemMessagePanel.open(lastRecord ? {
      taskId:lastRecord.id,output:lastRecord.output,status:lastRecord.status} : warningId);
    const messages=()=>button('open-messages','在系统消息中心查看',openMessages);
    const output=group('bp-live',actions(phase,cache,messages()),thoughts,stream);
    output.hidden=true;
    const warnings=button('open-messages','系统消息中心',()=>root.TASystemMessagePanel.open(warningId));
    warnings.hidden=true;
    const dockTitle=authored('strong'),dockProgress=node('span'),dockPhase=node('span');
    const back=button('return','回到蓝图工作台',activate,true),dockMessages=messages();
    const dock=group('bp-actions bp-dock',dockTitle,dockProgress,dockPhase,back,dockMessages);
    dock.dataset.blueprintDock='';
    const header=group('bp-header',heading,views,close);
    panel.append(header,nav,status,storageNotice,fork,output,warnings,body,footer);
    // Keep the Studio's live session owner mounted for checkpoint saves
    // and forks. Switching projects remains available after closing.
    const sessions=options.onBlueprint && document.querySelector('#stage .creation-sessions');
    if(sessions){sessions.hidden=true;panel.append(sessions);}
    function activate(){
      if(app().state.route!==entry)app().go(entry);
      else app().renderStage();
      panel.focus({preventScroll:true});
    }
    function sync(){
      back.textContent=tr('回到蓝图工作台');
      dockMessages.textContent=tr('在系统消息中心查看');
      if(hits.size)cache.textContent=tr('bp.cache',{count:[...hits.values()].reduce((n,v)=>n+v,0)});
      if(statusKey)status.textContent=tr(statusKey);
      if(storageDetail)storageNotice.textContent=tr('蓝图断点未保存，请在关闭前重试。')+' '+tr(storageDetail);
      const lang=root.TAI18n?.prefs?.lang;
      if(panel.isConnected && lang!==renderedLang){
        renderedLang=lang;
        heading.textContent=tr(target?'按蓝图扩写新条目':'蓝图模式建新世界书');
        close.textContent=tr('关闭');fork.textContent=tr('另存为新会话');
        for(const control of views.children)control.textContent=tr(control.dataset.bpView==='simple'?'简洁视图':'高级视图');
        thoughts.querySelector('summary').textContent=tr('思考过程');
        output.querySelector('button').textContent=tr('在系统消息中心查看');
        warnings.textContent=tr('系统消息中心');
        translatePrompt?.();
        // Only the form is rebuilt. The live stream, request and editor-owned
        // text survive, including uncommitted separators in a keyword field.
        const controls=()=>[...panel.querySelectorAll('.bp-body input,.bp-body textarea,.bp-body select,.bp-body button,.bp-footer button,.bp-steps button')];
        const prior=controls(),focus=prior.indexOf(document.activeElement);
        const activeField=prior[focus],start=activeField?.selectionStart,end=activeField?.selectionEnd;
        if(p)paint();
        else{body.replaceChildren();footer.replaceChildren();offerRecovery();}
        const next=controls();
        for(const [i,el] of next.entries()){
          const old=prior[i];
          if(old?.dataset.bpField && old.dataset.bpField===el.dataset.bpField && el.matches('textarea,input:not([type=checkbox])')){
            el.value=old.value;el.scrollTop=old.scrollTop;
          }
        }
        next[focus]?.focus({preventScroll:true});
        if(start!=null && end!=null)next[focus]?.setSelectionRange?.(start,end);
      }
      updateDock();
    }
    function updateDock(){
      if(lastRecord)phase.textContent=tr(lastRecord.label)+' · '+tr('bp.bytes',{count:lastRecord.bytes});
      const project=p || restorable;
      dockTitle.textContent=project?.title || tr(target?'按蓝图扩写新条目':'蓝图模式建新世界书');
      const rows=project?.rows.filter(r=>r.selected) || [];
      dockProgress.textContent=tr('bp.progress',{count:rows.filter(r=>r.state==='done').length,
        total:rows.length,failed:rows.filter(r=>r.state==='error').length});
      dockPhase.textContent=checkpointBlocked?tr('蓝图断点未保存，请在关闭前重试。'):
        queue?.paused?tr('暂停'):running() || lastRecord?.status==='cancelled'?
          phase.textContent || tr('等待接口响应'):status.textContent;
    }
    function stop(){
      outlineRequest?.abort();queue?.stop();
      if(lastRecord?.status==='running'){
        lastRecord.status='cancelled';lastRecord.label='已停止';updateDock();
      }
    }
    function onTask({detail:record}){
      const signal=outlineRequest?.signal ?? queue?.signal;
      if(!active() || !signal || !record || root.NIJANModel.recordFor(signal)!==record ||
          signal.aborted && record.status!=='cancelled')return;
      output.hidden=false;
      const stage=record.phase==='reasoning'?'正在接收推理':record.output?'正在接收正文':'等待接口响应';
      const label=record.status==='running'?stage:record.status==='error'?'精写失败':record.status==='cancelled'?'已停止':'已完成';
      lastRecord={id:record.id,output:record.output,status:record.status,label,bytes:record.bytesReceived || 0};
      const cached=record.usageStats?.cachedInputTokens;
      if(cached>0){
        hits.set(record.id,cached);
        cache.hidden=false;cache.textContent=tr('bp.cache',{count:[...hits.values()].reduce((n,v)=>n+v,0)});
      }
      reasoning.textContent=record.reasoning || '';thoughts.hidden=!record.reasoning;
      const follow=stream.scrollHeight-stream.clientHeight-stream.scrollTop<20;
      stream.textContent=record.output || '';stream.hidden=!record.output;
      if(follow)stream.scrollTop=stream.scrollHeight;
      updateDock();
    }
    let pending,event='save';
    const release=options.onBlueprint && core().sessionCheckpoint(options.blueprint,
      next=>observe(options.onBlueprint(next,receipt ?? null,receipt?'adopt':next?event:'clear')));
    let sourceBookId=null,checkpointBlocked=false;
    const slots=new Map(),progress=node('p','bp-muted');
    const fill=node('span'),meter=group('bp-progress',fill);
    meter.setAttribute('aria-hidden','true');
    progress.setAttribute('role','status');
    const running=()=>queue?.running || !!outlineRequest || saving;
    const badge=root.TAAuthoringPresetPanel?.mountCompactBadge?.(header,{
      task:()=>p?.step===1?'world-blueprint:outline':'world-blueprint:entry',
      profileId:()=>p?.profileId ?? options.profileId,busy:running,
    });
    const chosenCard=()=>find(lib().characters,p.cardId);
    const selected=()=>p.rows.filter(r=>r.selected);
    const attached=id=>find(p.materials,id);
    function alertMessage(text,category='ai'){
      if(!active())return;
      const saved=root.TASystemMessagePanel?.record({category,severity:'error',event:heading.textContent,
        summary:text,detail:text,route:entry});
      warningId=saved?.id;warnings.hidden=false;
    }
    function report(error){
      statusKey=error?.message || error;
      status.hidden=!error;status.textContent=error?tr(statusKey):'';
      if(error)alertMessage(status.textContent);
      else warnings.hidden=!checkpointBlocked;
      updateDock();
    }
    function blocked(error){
      const conflict=options.conflicted?.();
      checkpointBlocked=!!error;storageNotice.hidden=!error;fork.hidden=!error || !conflict;
      storageDetail=error && (conflict?'创作会话已在别处更新，请重新打开。':error.message || '保存当前会话失败，请重试。');
      if(error)storageNotice.textContent=tr('蓝图断点未保存，请在关闭前重试。')+' '+tr(storageDetail);
      if(error)alertMessage(storageNotice.textContent,'storage');
      else warnings.hidden=status.hidden;
      updateDock();
    }
    function observe(write){
      const task=Promise.resolve(write).then(ok=>ok===false?new Error('保存当前会话失败，请重试。'):null,
        error=>error || new Error('保存当前会话失败，请重试。'));
      pending=task;
      return task.then(error=>{if(active() && pending===task)blocked(error);});
    }
    async function settled(){
      let task;
      do{task=pending;await task;}while(task!==pending);
    }
    function persist(reason='save'){
      if(!p || receipt || !active())return;
      event=reason;
      try{
        if(p.outlinePending && !core().outlineCurrent(p,lib())){
          delete p.outlinePending;
          panel.querySelector('[data-bp-outline-pending]')?.remove();
          report('蓝图或目标已变化，请重新生成目录。');
        }
        core().save(p);
        if(!release)blocked(null);
      }catch(e){
        pending=null;blocked(e);
      }finally{event='save';}
    }
    function repaint(){
      dirty=true;persist();paint();
    }
    function navigate(step){
      if(running())return;
      p.step=step;report();persist();paint();body.scrollTop=0;
    }
    function confirm(title,detail){
      if(cancelPrompt || !active())return Promise.resolve(false);
      return new Promise(resolve=>{
        const prompt=group('bp-confirm bp-box',node('strong',null,tr(title)),node('p',null,tr(detail)));
        prompt.setAttribute('role','alert');
        const end=ok=>{
          cancelPrompt=translatePrompt=null;prompt.remove();
          for(const el of [nav,body,footer,close,fork,views])el.inert=false;
          resolve(ok && active());
        };
        cancelPrompt=()=>end(false);
        for(const el of [nav,body,footer,close,fork,views])el.inert=true;
        prompt.append(actions(button('cancel','取消',cancelPrompt),button('confirm','确定',()=>end(true),true)));
        translatePrompt=()=>{
          prompt.querySelector('strong').textContent=tr(title);
          prompt.querySelector('p').textContent=tr(detail);
          prompt.querySelector('[data-bp=cancel]').textContent=tr('取消');
          prompt.querySelector('[data-bp=confirm]').textContent=tr('确定');
        };
        panel.insertBefore(prompt,nav);prompt.querySelector('button').focus();
      });
    }
    // A queued rewrite may finish before the request processing the queue.
    // Keep every owner alive until its cancellation has scheduled its save.
    const tasks=new Set();
    async function track(task){
      tasks.add(task);
      try{return await task;}finally{tasks.delete(task);}
    }
    async function requestClose(){
      if(saving || cancelPrompt)return;
      if(running() && !await confirm('停止','停止当前请求并关闭蓝图工作台？'))return;
      saving=true;panel.inert=true;
      try{
        stop();
        while(tasks.size)await Promise.allSettled([...tasks]);
        await settled();
      }finally{panel.inert=false;saving=false;}
      if(!active())return;
      if(checkpointBlocked && !await confirm('关闭','断点未保存，关闭会丢失最近的修改。')){
        if(p && active())paint();
        return;
      }
      reset();app().renderStage();
      document.querySelector(target?'[data-blueprint-expand]':'[data-blueprint-new]')?.focus({preventScroll:true});
    }
    function dispose(){
      cancelPrompt?.();outlineRequest?.abort();queue?.stop();release?.();
      root.removeEventListener('nijan-task',onTask);dock.remove();panel.remove();
    }
    live={libraryIdentity,entry,panel,dock,activate,dispose,sync};
    root.addEventListener('nijan-task',onTask);activate();
    function start(saved){
      lastRecord=warningId=undefined;hits.clear();advancedRows.clear();
      cache.hidden=output.hidden=true;phase.textContent=reasoning.textContent=stream.textContent='';
      const card=find(lib().characters,options.cardId);
      p=saved || core().project({title:target?.name ?? tr('新世界书'),bookId:target?.id ?? null,
        overview:target?.description ?? options.overview ?? '',profileId:options.profileId,cardId:card?.id ?? null,
        relayEnabled:options.relayEnabled,polishProfileId:options.polishProfileId});
      queue=core().queue(p,lib,changed);
      dirty=!!saved;sourceBookId=p.rows.find(r=>r.sourceBookId!==null)?.sourceBookId ?? null;
      report();paint();
    }
    async function fresh(){
      if(!await confirm('清空另起','清空当前蓝图、成稿和断点？资料库中的作品将保留。'))return;
      try{core().clear(p || restorable || undefined);}
      catch(e){report(e);return;}
      if(!release)blocked(null);
      restorable=null;receipt=null;start();
    }
    function offerRecovery(){
      const compatible=restorable && (target?same(target.id,restorable.bookId):restorable.bookId===null);
      if(restorable){
        const count=restorable.rows.filter(r=>r.selected && r.state==='done').length;
        body.append(authored('h3',null,restorable.title),node('p',null,tr('bp.saved',{count,total:restorable.rows.length})));
        if(!compatible)body.append(node('p','bp-warning',tr('上次蓝图属于另一目标，请从原入口恢复或清空另起。')));
      }
      footer.append(button('clear','清空另起',fresh));
      if(compatible)footer.append(button('restore','恢复上次蓝图断点继续精写',()=>start(restorable),true));
    }
    function textField(key,label,object,rows=0,change){
      const input=authored(rows?'textarea':'input');input.dataset.bpField=key;
      if(rows)input.rows=rows;
      input.value=object[key] ?? '';
      input.oninput=()=>{
        if(change)change(input.value);else object[key]=input.value;
        dirty=true;persist();if(key==='title')updateDock();
      };
      return field(label,input);
    }
    function picker(obj,key,label='本次模型'){
      const control=root.TAProfilePicker.create({profileId:obj[key],label,
        onChange:id=>{if(!obj.locked && obj.state!=='running'){obj[key]=id;persist();badge?.();}}});
      control.dataset.bpPicker=key;return control;
    }
    function modeControls(host,r){
      const modes={default:'跟随蓝图默认模型',single:'指定单个模型',relay:'两段接力（起草模型 → 润色模型）'};
      if(r.source==='preset')delete modes.relay;
      const mode=select('modelMode',r.modelMode,labels(modes),value=>{
        if(r.locked || r.state==='running')return;
        r.modelMode=value;persist();paintModels();
      });
      const extra=group('bp-models');
      function paintModels(){
        extra.replaceChildren();
        if(r.modelMode!=='default')extra.append(picker(r,'profileId'));
        if(r.modelMode==='relay')extra.append(picker(r,'polishProfileId','润色模型'));
        if(r.locked || r.state==='running')for(const el of extra.querySelectorAll('select'))el.disabled=true;
      }
      paintModels();host.append(field('行级模型',mode),extra);
    }
    function materials(){
      const choices=new Map();
      for(const doc of lib().writingReferences)choices.set(root.TAStore.idKey(doc.id),{doc,id:doc.id,name:doc.name});
      for(const item of [...options.writingSelections || [],...p.materials]){
        if(!item.parts?.length)continue;
        const k=root.TAStore.idKey(item.id);
        choices.set(k,{...choices.get(k),id:item.id,name:item.name,selection:item});
      }
      return [...choices.values()];
    }
    function material(choice,priority){
      if(!choice.selection)return core().selectDocument(choice.doc,priority);
      const item={...choice.selection,priority};
      if(priority!=='verbatim-patch')delete item.patchedText;
      if(priority==='verbatim' && choice.doc && choice.doc.edition===item.edition)
        item.parts=root.TAWritingReferences.pinParts(choice.doc,item.parts);
      return root.TAWritingSourceSession.snapshot([item])[0];
    }
    function pinSlot(item){
      const hero=chosenCard()?.name;
      return core().row({comment:item.name,category:tr('原文直插'),source:'verbatim',referenceId:item.id,
        keys:hero?[hero]:[],sourceNames:(item.replacements || []).map(pair=>pair.from)});
    }
    function chooseMaterial(choice,priority){
      try{
        const item=priority && material(choice,priority);
        const linked=r=>r.source==='verbatim' && same(r.referenceId,choice.id);
        if(!item || !root.TAWritingReferences.isPin(item)){
          // Keep completed copies and explicitly edited slots. An unselected
          // reference must never become a whole-document fallback on resume.
          for(const r of p.rows.filter(linked))if(r.state!=='done'){
            r.selected=false;r.referenceId=null;
          }
        }else if(!p.rows.some(linked))p.rows.push(pinSlot(item));
        p.materials=p.materials.filter(m=>!same(m.id,choice.id));
        if(item)p.materials.push(item);
        repaint();
      }catch(e){report(e);}
    }
    function materialList(){
      const host=group('bp-box',node('h3',null,tr('参考档案与直插原文')),
        node('p','bp-muted',tr('普通参考随请求发送，直插原文仅提供简短摘要。')));
      const choices=materials();
      if(!choices.length)host.append(node('p','bp-muted',tr('writing.noSources')));
      for(const choice of choices){
        const selected=attached(choice.id),initial=choice.selection;
        const priority=root.TAWritingReferences.priority(selected || initial || {});
        const line=actions(),pick=check('material','',!!selected,on=>chooseMaterial(choice,on?priority:null));
        pick.firstChild.dataset.bpRef=String(choice.id);
        pick.lastChild.replaceWith(authored('span',null,choice.name));line.append(pick);
        if(selected){
          const modes={normal:'普通参考',verbatim:'原文直插'};
          if(priority==='anchor')modes.anchor='硬锚点';
          if(priority==='verbatim-patch' || find(options.writingSelections,choice.id)?.priority==='verbatim-patch')
            modes['verbatim-patch']='原文直插 · 局部校准';
          const menu=select('priority',priority,labels(modes),value=>{
            const pinned=find(options.writingSelections,choice.id);
            chooseMaterial(value==='verbatim-patch' && pinned?{...choice,selection:pinned}:choice,value);
          });
          menu.dataset.bpRefMode=String(choice.id);menu.setAttribute('aria-label',tr('写法来源'));
          line.append(menu);
        }
        host.append(line);
      }
      return host;
    }
    async function replaceSkeleton(id){
      if(dirty && !await confirm('更换蓝图骨架','替换待写的 AI 槽位？已完成和本地来源的条目将保留。')){paint();return;}
      try{
        const rows=id==='book'?core().extract(lib(),sourceBookId):core().skeletons().find(s=>s.id===id).rows;
        if(id==='book' && !rows.length)throw Error('所选世界书没有条目。');
        p.rows=[...rows,...p.rows.filter(r=>r.locked || r.state==='done' || r.source!=='ai_write')];
        p.skeleton=id;repaint();
      }catch(e){report(e);paint();}
    }
    function inheritChoices(){
      const choices=p.rows.filter(r=>r.sourceEntryId!==null && r.constant && !r.locked && r.state!=='done');
      if(!choices.length)return null;
      const host=group('bp-box',node('h3',null,tr('带入常驻条目')));
      for(const r of choices){
        const pick=check('carry','',r.source!=='ai_write',yes=>changeSource(r,yes?'inherit':'ai_write'));
        pick.lastChild.replaceWith(authored('span',null,r.comment));
        const line=actions(pick);
        if(r.source!=='ai_write')line.append(field('写法来源',select('carryMode',r.source,labels({
          inherit:'原样继承',preset:'套用预设',
        }),value=>changeSource(r,value))));
        host.append(line);
      }
      return host;
    }
    function scope(){
      const host=group('bp-scope',node('p','bp-muted',
        tr('模型会收到所选角色卡、总纲、名单、目录、普通参考及前序成稿或摘要。')));
      if(selected().some(r=>r.source==='preset' && r.adaptMode==='ai'))
        host.append(node('p','bp-muted',tr('语义改配会发送预设正文和换名规则，扩写时仅附上原书条目索引。')));
      return host;
    }
    function setup(){
      const skeletons=core().skeletons();
      const choices=skeletons.map(s=>[s.id,s.name]);
      if(p.skeleton==='book')choices.push(['book',tr('从已有世界书抽取骨架')]);
      const skeleton=select('skeleton',p.skeleton,choices,value=>void replaceSkeleton(value));
      const source=select('sourceBookId',sourceBookId,workOptions(lib().worldBooks),value=>{
        sourceBookId=find(lib().worldBooks,value)?.id ?? null;extract.disabled=sourceBookId===null;
      });
      const extract=button('extract','从已有世界书抽取骨架',()=>replaceSkeleton('book'),false,sourceBookId===null);
      const card=select('cardId',p.cardId,workOptions(lib().characters),value=>{
        const prior=chosenCard()?.name;
        p.cardId=find(lib().characters,value)?.id ?? null;
        for(const r of p.rows)if(r.source==='preset' && !r.locked && r.state!=='done')
          for(const pair of r.replacements)if(!pair.to || pair.to===prior)pair.to=chosenCard()?.name || '';
        repaint();
      });
      const title=textField('title','世界书名称',p);title.querySelector('input').readOnly=!!target;
      body.append(grid(title,field('目标角色卡',card)));
      if(target)body.append(node('p','bp-muted',tr('bp.expand',{count:target.entries.length})));
      body.append(group('bp-box',grid(field('蓝图骨架',skeleton),field('骨架来源书',source),actions(extract)),
        authored('p','bp-muted',p.rows.map(r=>r.comment).slice(0,12).join(' · ')+(p.rows.length>12?' …':''))),
        grid(textField('overview','本次世界观总纲',p,4),textField('cast','角色名单',p,4)));
      body.append(picker(p,'profileId'));
      const models=group('bp-models',check('relayEnabled','两段接力（起草模型 → 润色模型）',p.relayEnabled,value=>{p.relayEnabled=value;repaint();}));
      if(p.relayEnabled)models.append(picker(p,'polishProfileId','润色模型'));
      const carry=p.skeleton==='book' && inheritChoices();
      const count=Number(p.relayEnabled)+p.materials.length+p.rows.filter(r=>r.constant && r.source!=='ai_write').length;
      body.append(extra('setup',tr('bp.options',{count}),!!count,models,materialList(),...carry?[carry]:[]),scope());
      if(p.outlinePending){
        const {offset,total}=p.outlinePending;
        const saved=actions(node('span','bp-muted',tr('bp.outlinePending',{offset,total})),
          button('continue-outline','继续生成剩余目录',()=>generateOutline(true),true));
        saved.dataset.bpOutlinePending='';footer.append(saved);
      }
      footer.append(button('manual','手动编辑目录',()=>navigate(2)),button('outline','生成目录蓝图',()=>generateOutline(),!p.outlinePending));
    }
    function generateOutline(resume=false){return track(outline(resume));}
    async function outline(resume){
      if(running())return;
      if(!resume && p.outlinePending){delete p.outlinePending;persist();}
      const request=new AbortController();outlineRequest=request;report();paint();
      try{
        await core().outline(p,lib(),request.signal,{resume});
        if(active() && !request.signal.aborted){p.step=2;dirty=true;persist();body.scrollTop=0;}
      }catch(e){
        if(active() && p.outlinePending){p.step=1;dirty=true;persist();}
        if(active() && !request.signal.aborted)report(e);
      }
      finally{outlineRequest=null;if(active())paint();}
    }

    function numberField(r,key,label){
      const input=authored('input');input.type='number';input.step='1';
      if(key==='depth')input.min='0';
      input.dataset.bpField=key;input.value=r[key];
      input.oninput=()=>{
        if(!input.validity.valid || !Number.isSafeInteger(input.valueAsNumber))return;
        r[key]=input.valueAsNumber;dirty=true;persist();
      };
      input.onchange=()=>{input.value=r[key];};
      return field(label,input);
    }
    function keyField(r,key,label){
      const state={[key]:r[key].join('，')};
      return textField(key,label,state,0,value=>{r[key]=value.split(/[,，、\n]/).map(s=>s.trim()).filter(Boolean);});
    }
    function mappings(host,r){
      for(const pair of r.replacements){
        const from=textField('from','旧名或旧词',pair),to=textField('to','新名或新词',pair);
        from.querySelector('input').maxLength=to.querySelector('input').maxLength=256;
        host.append(from,to,button('drop-name','删除',()=>{
          r.replacements=r.replacements.filter(item=>item!==pair);repaint();
        }));
      }
      host.append(button('add-name','添加换名规则',()=>{
        r.replacements.push({from:'',to:''});repaint();
      },false,r.replacements.length>=128));
    }
    function bindPreset(r){
      root.TAAuthoringPresetsPanel.open({cardId:p.cardId,bookId:p.bookId,profileId:p.profileId,onSelect:preset=>{
        if(!active() || !p.rows.includes(r) || r.state==='done' || r.locked)return;
        try{core().attachPreset(r,preset,chosenCard());repaint();}
        catch(e){report(e);}
      }});
    }
    function changeSource(r,source){
      if(source===r.source || r.locked || r.state==='done')return;
      Object.assign(r,{source,referenceId:null,presetId:null,sourceNames:[],replacements:[],adaptMode:'local',
        state:'idle',error:'',warning:''});
      if(source==='inherit' || source==='preset')r.sourceNames=lib().characters
        .filter(c=>same(root.TAEntryImpact.cardBook(c),r.sourceBookId)).map(c=>c.name).filter(Boolean);
      if(source==='preset'){
        if(r.modelMode==='relay')r.modelMode='default';
        if(!r.replacements.length)r.replacements=r.sourceNames.map(from=>({from,to:chosenCard()?.name || ''}));
      }
      repaint();
    }
    function sourceControls(host,r){
      const choices={...sources};
      if(r.sourceEntryId===null)delete choices.inherit;
      const menu=select('source',r.source,labels(choices),value=>changeSource(r,value));
      const done=r.state==='done';menu.disabled=done;
      host.append(field('写法来源',menu));
      if(r.source==='verbatim'){
        const choices=materials();
        const reference=select('referenceId',r.referenceId,workOptions(choices),value=>{
          const choice=find(choices,value);
          try{
            if(choice){
              const priority=root.TAWritingReferences.priority(choice.selection || {});
              const selection=material(choice,priority==='verbatim-patch'?priority:'verbatim');
              p.materials=p.materials.filter(item=>!same(item.id,choice.id)).concat(selection);
              r.sourceNames=(selection.replacements || []).map(pair=>pair.from);
              if(!r.comment)r.comment=choice.name;
            }else r.sourceNames=[];
            r.referenceId=choice?.id ?? null;repaint();
          }catch(e){reference.value=String(r.referenceId ?? '');report(e);}
        });
        reference.disabled=done;host.append(field('直插档案',reference));
      }
      if(r.source==='preset'){
        let preset;
        try{preset=core().presetFor(lib(),r);}catch(e){report(e);}
        if(preset)host.append(authored('strong',null,preset.name));
        host.append(button('preset','规则与人设预设库',()=>bindPreset(r),false,done),
          field('改配方式',select('adaptMode',r.adaptMode,labels({local:'本地变量替换',ai:'语义智能改配'}),value=>{
            r.adaptMode=value;repaint();
          })));
        mappings(host,r);
      }
      if(r.source==='inherit')mappings(host,r);
      if(r.source==='ai_write' || r.source==='preset' && r.adaptMode==='ai')modeControls(host,r);
    }
    function tableRow(r,i){
      const marker=actions(node('strong',null,String(i+1)),check('selected','启用',r.selected,on=>{
        r.selected=on;persist();
      }));
      const move=by=>{
        const at=p.rows.indexOf(r);p.rows.splice(at,1);p.rows.splice(at+by,0,r);repaint();
      };
      const remove=async()=>{
        if(r.locked || r.content && !await confirm('删除','移除这个槽位及其正文？'))return;
        p.rows=p.rows.filter(item=>item!==r);repaint();
      };
      const identity=group('bp-cell',marker,textField('category','分组',r),textField('comment','条目名',r),
        actions(button('up','上移',()=>move(-1),false,i===0),button('down','下移',()=>move(1),false,i===p.rows.length-1),
          button('remove','删除',remove,false,r.locked)));
      const trigger=group('bp-cell',check('constant','常驻',r.constant,on=>{r.constant=on;persist();}),
        keyField(r,'keys','主关键词'),keyField(r,'secondaryKeys','次关键词'),
        check('selective','按次关键词条件触发',r.selective,on=>{r.selective=on;persist();}),
        field('注入位置',select('position',r.position,root.TAFormats.POSITIONS.map(s=>[s.id,tr(s.label)]),value=>{
          r.position=value;repaint();
        })),actions(numberField(r,'depth','注入深度 @D'),numberField(r,'order','顺序')));
      if(r.position==='outlet')trigger.append(textField('outletName','出口名称',r));
      const detail=group('bp-cell',field('字数档位',select('length',r.length,labels(lengths),value=>{
        r.length=value;persist();
      })),textField('summary','内容提要',r,4));
      const origin=group('bp-cell');sourceControls(origin,r);
      const badge=core().residues(r).length?tr('旧名残留'):r.source!=='ai_write'?tr(sources[r.source]):'';
      const advanced=extra(r.id,[tr('触发、注入与写法'),badge].filter(Boolean).join(' · '),false,trigger,origin);
      const line=group('bp-row',identity,detail,advanced);line.dataset.bpRow=r.id;
      slots.set(r,line);
      if(r.locked){
        for(const el of line.querySelectorAll('input,button,select,textarea'))if(!el.matches('[data-bp-field="selected"],[data-bp="up"],[data-bp="down"]'))el.disabled=true;
        identity.append(node('small','bp-muted',tr('只读锁已开启')));
      }
      return line;
    }
    // A book-sized plan must be easy to navigate even when rows have
    // unequal heights. Resolve the live row, including after queue repaints.
    function directoryJump(list){
      if(list.length<8)return;
      const title=tr('跳转到蓝图条目');
      const jump=select('jump','',[['',title],...list.map((r,i)=>[r.id,String(i+1)])],id=>{
        const target=slots.get(find(list,id));
        if(!target)return;
        jump.value='';
        target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView({block:'start'});
      });
      jump.setAttribute('aria-label',title);
      const refresh=()=>list.forEach((r,i)=>{
        const name=[String(i+1),r.category,r.comment,r.state==='error'?tr('精写失败'):''].filter(Boolean).join(' · ');
        if(jump.options[i+1].textContent!==name)jump.options[i+1].textContent=name;
      });
      jump.onpointerdown=jump.onfocus=refresh;refresh();
      const bar=actions(jump);bar.classList.add('bp-jump');
      if(p.step===2){
        const toggle=check('all','勾选全部条目',false,on=>{
          for(const r of list){
            r.selected=on;slots.get(r).querySelector('[data-bp-field="selected"]').checked=on;
          }
          persist();
        });
        const update=()=>{
          const total=selected().length;
          toggle.firstChild.checked=total===list.length;
          toggle.firstChild.indeterminate=total>0 && total<list.length;
        };
        update();bar.append(toggle);
        body.querySelector('.bp-table').onchange=event=>{
          if(event.target.dataset.bpField==='selected')update();
        };
      }
      body.prepend(bar);
    }
    function table(){
      const controls=actions(button('add','新增槽位',()=>{
        const next=core().row({order:100+p.rows.length*10});p.rows.push(next);repaint();
        const added=slots.get(next);
        added?.classList.add('is-new');
        added?.querySelector('[data-bp-field="comment"]')?.focus();
      }),button('outline','生成目录蓝图',()=>generateOutline()));
      body.append(controls,scope(),group('bp-table',...p.rows.map(tableRow)));
      directoryJump(p.rows);
      footer.append(button('back','上一步',()=>navigate(1)),button('review','逐条精写',()=>navigate(3)),
        button('start','开始按蓝图精写',run,true));
    }

    function oldNames(r){
      const list=core().residues(r);
      if(!list.length)return node('span');
      const names={comment:'条目名',category:'分组',content:'正文',keys:'主关键词',secondaryKeys:'次关键词'};
      const info=authored('p','bp-warning',tr('旧名残留')+' · '+list.map(hit=>
        tr(names[hit.field])+' '+hit.from+' @'+(hit.start+1)).join(' · '));
      info.setAttribute('role','alert');return info;
    }
    function queueItem(r,index){
      const pending=queue.pending(r),busy=r.state==='running' || pending,done=r.state==='done';
      const row=node('article','bp-queue-item');row.dataset.bpRow=r.id;row.dataset.state=r.state;
      const stateText=()=>tr(pending?'等待重写':{idle:'等待精写',done:'已完成',running:'精写中',error:'精写失败'}[r.state]);
      const state=node('span','bp-muted',tr(sources[r.source])+' · '+stateText());
      const heading=authored('strong',null,(index+1)+' · '+r.comment);
      const head=actions(heading,state);
      const lock=root.TAWorkLocks.button('bp','lock',r.locked,r.comment,false);
      lock.disabled=busy || !done;
      lock.onclick=()=>{r.locked=!r.locked;changed(r);};
      head.append(lock);row.append(head);
      if(r.error || r.warning){
        const reason=authored('p','bp-warning',tr(r.error || r.warning));reason.setAttribute('role','alert');
        if(r.error)reason.dataset.bpError='';
        row.append(reason);
        if(r.draft && !r.polished)row.append(node('p','bp-muted',tr('润色未完成，起草底稿已保留。')));
      }
      if(r.draft && r.polished){
        const versions=actions();
        for(const [key,label] of [['draft','起草底稿'],['polished','润色终稿']]){
          const switcher=button(key,label,async()=>{
            if(r.version==='manual' && !await confirm(label,'切换版本会替换当前手改正文。'))return;
            core().version(r,key);changed(r);
          },false,busy || r.locked || r.version===key);
          switcher.setAttribute('aria-pressed',String(r.version===key));versions.append(switcher);
        }
        row.append(versions);
      }
      if(r.pendingText){
        const {stage,partialContent}=r.pendingText;
        const resume=button('continue','继续续写',()=>run(r,true),true,busy || r.locked || queue.running);
        const kept=actions(node('span','bp-muted',tr('bp.partial',{stage:tr(stage==='polish'?'润色终稿':'起草底稿'),
          count:Array.from(partialContent).length})),resume);
        kept.dataset.bpPartial='';row.append(kept);
      }
      const hits=group('bp-residues',oldNames(r));
      const content=textField('content','正文',r,done?6:2,value=>{
        core().edit(r,value);hits.replaceChildren(oldNames(r));progressText();
        row.querySelector('[data-bp-error]')?.remove();row.querySelector('[data-bp-partial]')?.remove();
        lock.disabled=r.state!=='done';row.dataset.state=r.state;
        state.textContent=tr(sources[r.source])+' · '+stateText();
        if(!queue.running)queueFooter();
      });
      content.querySelector('textarea').readOnly=busy || r.locked;
      row.append(hits);
      if(r.source==='preset'){
        try{
          const preset=core().presetFor(lib(),r);
          if(preset){
            const before=authored('textarea');before.value=preset.content;before.rows=6;before.readOnly=true;
            row.append(grid(field('预设原文',before),content));
          }else row.append(content);
        }catch{row.append(content);}
        const pairs=r.replacements.filter(pair=>pair.from && pair.to);
        if(pairs.length && core().residues(r).length)row.append(button('repair','替换残留旧名',()=>{
          if(r.locked || r.state==='running')return;
          try{core().repair(r);changed(r);}catch(e){report(e);}
        },false,r.locked || busy));
      }else row.append(content);
      const options=group('bp-grid');
      const ai=r.source==='ai_write' || r.source==='preset' && r.adaptMode==='ai';
      if(ai){
        options.append(textField('instruction','单条批注',r,2));
        const model=group('bp-models');modeControls(model,r);options.append(model);
      }
      const rewrite=button('rewrite',ai?'换模型或单条重写':'重新套用',()=>run(r));
      options.append(actions(rewrite));
      if(busy || r.locked)for(const el of options.querySelectorAll('button,input,textarea,select'))el.disabled=true;
      row.append(options);
      slots.set(r,row);return row;
    }
    function progressText(){
      const list=selected(),count=list.filter(r=>r.state==='done').length;
      fill.style.width=(list.length?100*count/list.length:0)+'%';
      progress.textContent=tr('bp.progress',{count,total:list.length,
        failed:list.filter(r=>r.state==='error').length});
    }
    function queueFooter(){
      updateDock();
      for(const [r,slot] of slots){
        const resume=slot.querySelector('[data-bp="continue"]');
        if(resume)resume.disabled=queue.running || r.locked || !r.pendingText;
      }
      footer.replaceChildren();
      if(queue.running)footer.append(
        button('pause',queue.paused?'继续':'暂停',()=>{
          if(queue.paused)queue.resume();else queue.pause();queueFooter();
        }),button('stop','停止',stop,true));
      else footer.append(button('back','上一步',()=>navigate(2)),
        button('start','开始按蓝图精写',run,true,!selected().some(r=>r.state==='idle')),
        button('check','本地快速体检',()=>navigate(4),false,!selected().length));
    }
    function drawQueue(){
      progressText();
      const list=selected();
      body.append(progress,meter,scope(),...list.map(queueItem));
      directoryJump(list);
      queueFooter();
    }
    function changed(r){
      if(!active())return;
      persist();
      if(p.step!==3)return;
      if(r && (r.error || r.warning))alertMessage(tr(r.error || r.warning));
      const previous=slots.get(r);
      if(previous)previous.replaceWith(queueItem(r,selected().indexOf(r)));
      progressText();queueFooter();
      for(const b of nav.querySelectorAll('button'))b.disabled=running();
    }
    function run(one,continuing=false){if(!saving)return track(runQueue(one,continuing));}
    async function runQueue(one,continuing){
      const row=one && p.rows.includes(one)?one:null;
      if(!row && !selected().length){report('先勾选要精写的条目。');return;}
      report();
      if(p.step!==3)navigate(3);
      try{
        if(continuing)await queue.continueEntry(row.id);
        else if(row)await queue.rewrite(row.id);
        else await queue.run();
      }catch(e){report(e);}
    }

    function checks(){
      const result=core().health(p,lib()),card=chosenCard(),bound=card && root.TAEntryImpact.cardBook(card);
      const list=selected();
      const box=(key,items)=>{
        const section=group('bp-box',node('h3',null,tr(key)+' · '+items.length));
        if(items.length)section.append(...items.map(text=>authored('p','bp-warning',text)));
        return section;
      };
      body.append(node('p','bp-muted',tr('bp.totals',result)),
        grid(box('孤岛死条目',result.orphans),box('主关键词撞车',result.collisions.map(hit=>hit.key+' · '+hit.comments.join(' / '))),
          box('旧名残留',result.warnings.map(hit=>hit.comment+' · '+hit.from+' @'+(hit.start+1)))));
      if(result.unfinished)body.append(node('p','bp-warning',tr('bp.unfinished',{count:result.unfinished})));
      const unresolved=list.some(r=>r.source==='preset' && core().residues(r).length);
      if(unresolved)
        body.append(node('p','bp-warning',tr('请先处理预设中残留的旧名。')));
      const preview=group('bp-box',authored('h3',null,p.title));
      for(const r of list){
        const item=node('details');
        item.append(authored('summary',null,[r.comment,r.locked?tr('已锁定'):''].filter(Boolean).join(' · ')),
          authored('pre',null,r.content));preview.append(item);
      }
      body.append(preview);
      let binding=bound!=null?'':card?'replace':'keep';
      const save=button('commit','收入资料库',()=>apply(binding,bound),true);
      const update=()=>{
        save.disabled=unresolved || !list.length || !!result.unfinished || !target && !binding;
        save.textContent=tr(target?'合并追加到当前世界书':
          binding==='keep'?'收入资料库':'收入资料库并绑定角色卡');
      };
      if(card && !target){
        const modes=bound!=null?[['',tr('请选择更新绑定或保留原绑定。')],['replace',tr('更新绑定为新书')],['keep',tr('保留原绑仅入库')]]:
          [['replace',tr('将新世界书关联到角色卡')],['keep',tr('仅收入资料库')]];
        body.append(authored('strong',null,card.name),field('角色卡绑定',select('bind',binding,modes,value=>{
          binding=value;update();
        })));
        if(bound!=null)body.append(authored('p','bp-muted',tr('当前世界书')+' · '+(find(lib().worldBooks,bound)?.name ?? bound)));
      }
      update();footer.append(button('back','上一步',()=>navigate(3)),save);
    }
    async function apply(bind,expectedBinding){
      if(running() || receipt)return;
      report();saving=true;panel.inert=true;
      try{
        await settled();
        if(checkpointBlocked)return;
        receipt=await core().commit(p,{bind,expectedBinding});
        if(!active())return;
        try{core().clear(p);await settled();}catch(e){report(e);}
      }catch(e){report(e);}
      finally{panel.inert=false;saving=false;paint();}
    }
    async function undo(){
      if(running() || !receipt)return;
      report();saving=true;panel.inert=true;
      try{
        await core().undo(receipt);
        receipt=null;persist('undo');await settled();
      }catch(e){report(e);}
      finally{panel.inert=false;saving=false;paint();}
    }
    function paint(){
      if(!active())return;
      badge?.();updateDock();slots.clear();
      const top=body.scrollTop;
      body.replaceChildren();nav.replaceChildren();footer.replaceChildren();
      if(receipt){
        body.append(node('h3',null,tr('蓝图已收入资料库')),authored('p',null,p.title));
        // Both actions revalidate against the current library. A commit
        // may have replaced the book before the shell's next render.
        const revert=button('undo','撤销蓝图入库',undo),finish=button('finish','完成',requestClose,true);
        revert.dataset.currentLibrary=finish.dataset.currentLibrary='';
        footer.append(revert,finish);
        return;
      }
      for(const [i,key] of steps.entries()){
        const item=button('step',key,()=>navigate(i+1),false,running());
        item.textContent=(i+1)+' · '+tr(key);item.dataset.bpStep=i+1;
        if(i+1===p.step)item.setAttribute('aria-current','step');nav.append(item);
      }
      if(outlineRequest){
        body.append(node('p','bp-muted',tr('正在生成目录蓝图…')));
        footer.append(button('stop','停止',stop));return;
      }
      if(p.step===1)footer.append(button('clear','清空另起',fresh));
      try{
        [setup,table,drawQueue,checks][p.step-1]();
      }catch(e){
        report(e);
        if(!footer.querySelector('[data-bp="clear"]'))footer.append(button('clear','清空另起',fresh));
      }
      body.scrollTop=top;
    }
    try{restorable=core().load();}
    catch(e){report(e);offerRecovery();return panel;}
    if(restorable)offerRecovery();else start();
    updateDock();return panel;
  }
  root.TAWorldBlueprintPanel={open,mountStudio,setupEntry,setTestEnabled,syncStage,mountActive,reset};
})(globalThis);
