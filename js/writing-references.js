/* Generated from src/creation/writing-*. */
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
    function textParts(source) {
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
    Object.assign(globalThis, { TAWritingReferences: { limits, parse, valid, fromText, editorSource, categoryOf, select, recommend, roleHints, reselect, matchingParts, matchesSelection } });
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
         (row.anchor!==undefined && typeof row.anchor!=='boolean') ||
         row.parts.length>core().limits.parts)return false;
      ids.add(String(row.id));
      const seen=new Set();
      return row.parts.every(p=>{
        if(!p || !text(p.key) || seen.has(p.key) || !text(p.label) || typeof p.text!=='string' ||
           (p.subject!==undefined && !['female_lead','male_lead'].includes(p.subject)))return false;
        seen.add(p.key);return true;
      });
    });
  }
  function snapshot(list=[]){
    if(!valid(list))throw Error('writing.invalidSelection');
    return list.filter(row=>row.parts.length).map(({id,edition,name,use,note,anchor,parts})=>({id,edition,name,use,note,
      ...(anchor===true?{anchor:true}:{}),
      parts:parts.map(({key,label,text,subject})=>({key,label,text,...(subject?{subject}:{})}))}));
  }
  function request(list){
    return snapshot(list).map(row=>({file:row.name,use:row.use,note:row.note,
      ...(row.anchor===true?{priority:'anchor'}:{}),
      excerpts:row.parts.map(p=>({location:p.label,text:p.text,...(p.subject?{subject:p.subject}:{})}))}));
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
    return {id:doc.id,edition:doc.edition,name:doc.name,use:prior?.use || (doc.category==='style'?'style':'facts'),note:prior?.note || '',
      ...(prior?.anchor===true?{anchor:true}:{}),
      parts:core().select(doc,keys).map(p=>roles.has(p.key)?{...p,subject:roles.get(p.key)}:p)};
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
  root.TAWritingSourceSession={valid,snapshot,request,select,reselect,updateDocuments,edited,attach,reconcile};
})(globalThis);
(function(root){
  if(!root.TAI18n)return;
  const languages=['zh','en','ja','ru','ko','th'];
  const phrases=[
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
  const prompt='核对 fields 中的角色草稿与 writingReferences 中明确选取的片段。facts 核对角色归属和设定；style 仅检查语气节奏，不把其中人物或事件当事实。遵守每个片段所属文件的用途与作者 note。逐项返回 {"findings":[{"source":0,"excerpt":0,"sourceQuote":"参考片段中连续原文","field":"description","draftQuote":"草稿该栏位中连续原文","note":"解释差异与修改建议"}]}。只列有两处原文支持的差异，没有则返回空 findings。';
  function context(card,selections){
    const values={};
    for(const field of fields){
      if(typeof card[field]==='string')values[field]=card[field];
      else if(Array.isArray(card[field]))values[field]=card[field].filter(v=>typeof v==='string');
    }
    return {fields:values,writingReferences:root.TAWritingSourceSession.request(selections)};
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
    function evidence(sources,key,attribute){
      const details=node('details');details.className='writing-evidence';details.dataset[attribute]='';
      details.append(node('summary',tr(key)));
      for(const source of sources){
        details.append(node('strong',source.name,true),node('small',tr('writing.'+source.use)));
        if(source.note)details.append(node('p',source.note,true));
        for(const p of source.parts)details.append(node('small',(p.subject?tr('writing.'+p.subject)+' · ':'')+p.label,true),node('blockquote',p.text,true));
      }
      return details;
    }
    if(selections?.length)host.append(evidence(selections,'writing.sentSources','writingDraftSources'));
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
  function mount(anchor,s,persist){
    const panel=el('details',null,'writing-references');panel.dataset.writingReferences='';
    if(s.writingDraftId!=null)panel.dataset.writingFor=s.writingDraftId;
    const heading=el('summary'),body=el('div',null,'writing-reference-body');
    panel.append(heading,body);panel.open=!!s.writingPanelOpen;
    anchor.after(panel);
    const activeLibrary=()=>root.TALibraryDB?.identity?.() ?? null;
    const identity=activeLibrary();
    if(transient.get(s)?.identity!==identity)transient.set(s,{identity,pending:[],expanded:new Set(),query:new Map(),pages:new Map(),message:'',filter:'',form:null});
    const local=transient.get(s);
    const docs=()=>ui().state.lib.writingReferences || [];
    const brief=()=>s.mode==='edit'?s.instruction:[s.brief,s.creationMessage].filter(Boolean).join('\n');
    const selected=id=>root.TAStore.byId(s.writingSelections,id);
    const defaults=doc=>({id:doc.id,edition:doc.edition,name:doc.name,use:doc.category==='style'?'style':'facts',note:'',parts:[]});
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
          rows.push({...old,parts:old.parts.filter(part=>keys.has(part.key))});
        }
        s.writingSelections=rows.filter(row=>row.parts.length || row.anchor || row.note || row.use!=='facts');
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
        if(row?.anchor && n)summary.append(el('small',tr('硬锚点')));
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
        const lock=el('label',null,'check'),anchor=el('input');
        anchor.type='checkbox';anchor.dataset.writingAnchor=key;anchor.checked=prior.anchor===true;
        anchor.onchange=()=>{
          const row={...get()};
          if(anchor.checked)row.anchor=true;else delete row.anchor;
          replace(row);paintTitle();
        };
        lock.append(anchor,el('span',tr('锁定为高优先级硬锚点')));inside.append(lock);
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
              replace(old?{...current,parts:current.parts.filter(p=>keys.has(p.key))}:root.TAWritingSourceSession.select(doc,[...keys],current,brief()));
              paintTitle();
              if(old || !current.parts.length || !keys.size)drawFields();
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
      bar.append(create,input,pick,auto);body.append(bar,el('p',tr('writing.help'),'help'),field('按档案分类筛选',filter));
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
        if(source.anchor)details.append(el('small',tr('硬锚点')));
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
