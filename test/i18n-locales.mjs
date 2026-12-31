import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const localeSources = [
  "i18n",
  "ui-phrases",
  "ui-workflow-phrases",
  "locales-ru-ko-th",
  "workspace-phrases",
  "organize-phrases",
  "link-import-phrases",
  "resource-phrases",
  "workshop-phrases",
  "context-phrases",
  "search-phrases",
  "bundle-phrases",
  "collection-controls-phrases",
  "model-status-phrases",
  "model-providers",
  "authoring-phrases",
  "text-analysis",
  "authoring-preview",
  "journal-phrases",
  "dialogue-phrases",
  "recovery-phrases",
  "theme-phrases",
  "theme-st-phrases",
  "st-sync-phrases",
  "integrity-phrases",
  "pair-review",
  "linked-review",
  "writing-references",
  "personas",
  "context-assembler",
  "playtest",
].map((file) => [file, fs.readFileSync(new URL(`../js/${file}.js`, import.meta.url), "utf8")]);
function startup(saved, unavailable = false) {
  const storage = new Map(), reads = [], writes = [];
  if (saved !== undefined) storage.set("nijan-ui", saved);
  const doc = {
    documentElement: { lang: "", style: { setProperty() {} }, dataset: {} },
    querySelectorAll: () => [],
  };
  const context = vm.createContext({
    console, JSON, WeakMap, document: doc,
    localStorage: {
      getItem(key) {
        reads.push(key);
        if (unavailable) throw new Error("Storage is unavailable");
        return storage.get(key) ?? null;
      },
      setItem(key, value) { writes.push([key, value]); storage.set(key, value); },
    },
  });
  for (const [file, source] of localeSources)
    vm.runInContext(source, context, { filename: file });
  return { context, storage, doc, reads, writes };
}
const { context, doc } = startup();
const I = context.TAI18n,
  catalog = I.catalog();
const tokens = (value) =>
  [...value.matchAll(/\{\{[^{}]+\}\}|\{[A-Za-z_][A-Za-z0-9_]*\}/g)]
    .map((match) => match[0])
    .sort();
let total = 0;
const test = (name, fn) => {
  fn();
  total++;
  console.log("ok", name);
};

test("starter guide uses only the existing UI preference and survives a fresh load", () => {
  const page=startup(JSON.stringify({lang:'ru',future:{setting:0},hideStarterGuide:'true'}));
  assert.equal(page.context.TAI18n.prefs.hideStarterGuide,false);
  page.context.TAI18n.save({hideStarterGuide:true});
  assert.deepEqual(page.writes.map(([key])=>key),['nijan-ui']);
  const restored=startup(page.storage.get('nijan-ui')).context.TAI18n;
  assert.equal(restored.prefs.hideStarterGuide,true);
  assert.deepEqual(JSON.parse(JSON.stringify(restored.prefs.future)),{setting:0});
  assert.equal(restored.prefs.lang,'ru');
  restored.save({hideStarterGuide:false});assert.equal(restored.load().hideStarterGuide,false);
});

test("first launch and missing language use English without writing settings or reading library data", () => {
  for (const saved of [undefined, "", "{}", '{"teach":false,"scale":1.2}']) {
    const env = startup(saved), locale = env.context.TAI18n;
    assert.equal(locale.prefs.lang, "en");
    assert.equal(locale.t("设置"), "Settings");
    assert.equal(env.doc.documentElement.lang, "en");
    assert.equal(env.doc.title, "Quilvori");
    assert.deepEqual(env.writes, []);
    assert.deepEqual(env.reads, ["nijan-ui"]);
    assert.equal(env.storage.get("nijan-ui"), saved);
    if (saved?.includes("teach")) {
      assert.equal(locale.prefs.teach, false);
      assert.equal(locale.prefs.scale, 1.2);
    }
  }
});

test("malformed or unavailable stored preferences recover to English", () => {
  for (const saved of ["{", "null", "true", "42", '"zh"', '["zh"]']) {
    const env = startup(saved);
    assert.equal(env.context.TAI18n.prefs.lang, "en");
    assert.equal(env.context.TAI18n.prefs.teach, true);
    assert.equal(env.doc.documentElement.lang, "en");
    assert.ok(!Object.hasOwn(env.context.TAI18n.prefs, "0"));
    assert.deepEqual(env.writes, []);
    assert.equal(env.storage.get("nijan-ui"), saved);
  }
  const env = startup(undefined, true);
  assert.equal(env.context.TAI18n.prefs.lang, "en");
  assert.equal(env.doc.documentElement.lang, "en");
  assert.deepEqual(env.writes, []);
});

test("invalid or inherited language names cannot bypass the English fallback", () => {
  for (const lang of ["unknown", "", "__proto__", "constructor", "toString", null, 1, ["zh"], { code: "zh" }]) {
    const saved = JSON.stringify({ lang, teach: false, density: "compact" });
    const env = startup(saved), locale = env.context.TAI18n;
    assert.equal(locale.prefs.lang, "en");
    assert.equal(locale.t("设置"), "Settings");
    assert.equal(locale.prefs.teach, false);
    assert.equal(locale.prefs.density, "compact");
    assert.equal(env.doc.documentElement.lang, "en");
    assert.deepEqual(env.writes, []);
    assert.equal(env.storage.get("nijan-ui"), saved);
  }
  const env = startup('{"__proto__":{"lang":"zh","teach":false}}');
  assert.equal(env.context.TAI18n.prefs.lang, "en");
  assert.equal(env.context.TAI18n.prefs.teach, true);
  assert.ok(!Object.hasOwn(Object.getPrototypeOf(env.context.TAI18n.prefs), "lang"));
});

test("startup retains each explicit saved language and other preferences without migration", () => {
  const labels = { zh: "设置", en: "Settings", ja: "設定", ru: "Настройки", ko: "설정", th: "การตั้งค่า" };
  for (const [lang, label] of Object.entries(labels)) {
    const saved = JSON.stringify({ lang, teach: false, scale: 1.2, density: "compact", replyChars: 1200 });
    const env = startup(saved), locale = env.context.TAI18n;
    assert.equal(locale.prefs.lang, lang);
    assert.equal(locale.t("设置"), label);
    assert.equal(locale.prefs.teach, false);
    assert.equal(locale.prefs.scale, 1.2);
    assert.equal(locale.prefs.density, "compact");
    assert.equal(locale.prefs.replyChars, 1200);
    assert.equal(env.doc.documentElement.lang, lang === "zh" ? "zh-CN" : lang);
    assert.deepEqual(env.writes, []);
    assert.deepEqual(env.reads, ["nijan-ui"]);
    assert.equal(env.storage.get("nijan-ui"), saved);
  }
});

test("switching languages keeps both brand names without duplicating either name", () => {
  const env = startup(), primary = { textContent: "" }, secondary = { textContent: "" };
  env.doc.querySelectorAll = (selector) => selector === "[data-product]" ? [primary] : selector === "[data-product-secondary]" ? [secondary] : [];
  for (const lang of ["en", "zh", "ja", "ru", "ko", "th", "zh", "en"]) {
    env.context.TAI18n.save({ lang });
    const chinesePrimary = lang === "zh" || lang === "ja";
    assert.equal(primary.textContent, chinesePrimary ? "叙翎集" : "Quilvori");
    assert.equal(secondary.textContent, chinesePrimary ? "Quilvori" : "叙翎集");
    assert.notEqual(primary.textContent, secondary.textContent);
  }
});

test("entry pages start with an English language, title and JavaScript notice", () => {
  const root = new URL("../", import.meta.url);
  const pages = fs.readdirSync(root).filter((name) => name.endsWith(".html"));
  assert.ok(pages.length);
  for (const page of pages) {
    const html = fs.readFileSync(new URL(page, root), "utf8");
    assert.match(html, /<html lang="en">/, page);
    assert.match(html, /<title>Quilvori<\/title>/, page);
    assert.match(html, /<noscript><p>Quilvori requires JavaScript\./, page);
  }
});

test("English startup mounts the application shell and reaches the initial view", () => {
  const env = startup(), elements = new Map();
  const element = (key) => {
    if (!elements.has(key)) elements.set(key, {
      innerHTML: "", textContent: "", dataset: {}, parentElement: {},
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      addEventListener() {}, querySelectorAll: () => [],
      querySelector: (selector) => element(`${key} ${selector}`),
    });
    return elements.get(key);
  };
  env.doc.getElementById = (id) => element(`#${id}`);
  env.doc.querySelector = element;
  env.doc.body = element("body");
  env.context.window = { addEventListener() {} };
  env.context.location = { hash: "#home" };
  env.context.TAStore = {
    load: () => ({ library: { themes: [], characters: [], worldBooks: [], assets: [] }, persistent: true, fresh: false }),
    save: () => { throw new Error("Mounting an existing library must not save it"); },
  };
  for (const file of ["room-theme", "ui"])
    vm.runInContext(fs.readFileSync(new URL(`../js/${file}.js`, import.meta.url), "utf8"), env.context, { filename: file });
  let renders = 0;
  assert.doesNotThrow(() => env.context.TAUI.mount({ home(stage) { renders++; stage.innerHTML = "Ready"; } }));
  assert.equal(renders, 1);
  assert.equal(element("#stage").innerHTML, "Ready");
  assert.match(element("#app").innerHTML, /title="Search or jump to · Ctrl\+K"/);
  assert.match(element("#app").innerHTML, /aria-label="Search or jump to"/);
});
test("all interface catalog entries have Russian, Korean and Thai translations", () => {
  for (const lang of ["ru", "ko", "th"])
    for (const [kind, items] of Object.entries(catalog))
      for (const [key, row] of Object.entries(items)) {
        assert.ok(
          typeof row[lang] === "string" && row[lang].trim(),
          `${lang}: ${kind}/${key}`,
        );
        assert.deepEqual(
          tokens(row[lang]),
          tokens(kind === "templates" ? row.en || row.zh : key),
          `${lang}: placeholder mismatch in ${key}`,
        );
      }
});
test("model provider groups, adapter diagnostics, sync and export receipts resolve in every language", () => {
  const keys = [...context.TAModelProviders.groups.map(group=>group.label),
    '接口地址需要以 http:// 或 https:// 开头。',
    '请检查额外请求头的名称和值。不能重复或覆盖鉴权和传输请求头。',
    '请选择有效的模型提供方。',
    '请填写有效的接口密钥。',
    '服务账号 JSON 无效。请核对项目 ID、邮箱、私钥和令牌地址。',
    'Vertex AI 完整模式需要桌面版。网页版请改用 Express 或反向代理。',
    '请填写 Azure 部署名和有效的 API 版本。',
    '请填写有效的 Cloudflare 账户 ID。',
    '请核对 Vertex AI 的鉴权模式、区域和项目 ID。',
    '鉴权失败，请检查密钥和访问权限。',
    '找不到模型或部署，请核对接口地址、部署名和模型 ID。',
    '接口协议不匹配，请核对提供方、接口地址和协议。',
    '浏览器无法连接。请检查网络和跨域权限，或启用桌面请求通道。',
    '连接超时，请检查网络后重试。',
    '无法连接模型服务，请检查网络和接口地址。',
    '为保护凭据，已阻止模型请求重定向。',
    '当前请求过多，请稍后重试。',
    '接口不支持温度参数，已使用模型默认值。',
    '模型输出未完成，原稿已保留。',
    '模型没有返回正文，原稿已保留。',
    '酒馆同步成功',
    '酒馆同步恢复成功',
    '酒馆同步恢复失败',
    '酒馆同步失败',
    '酒馆回滚成功',
    '酒馆回滚失败',
    '上次同步明细',
    '本次选择',
    '未找到上次同步的明细。',
    '酒馆单文件包已导出',
    '酒馆 ZIP 已导出',
    '已取消下载酒馆资源包。',
    '已取消保存文件。',
    '未能确认文件保存完成，请检查下载记录。',
    '未能确认酒馆资源包下载完成，请检查下载记录。',
  ];
  const templates=['model.customProvider','stSync.affected','stSync.receiptCounts','stSync.receiptTarget','stSync.bindings','bundle.receipt'];
  for (const file of ['model/phrases','authoring/system-messages-phrases']) {
    const source=fs.readFileSync(new URL('../src/'+file+'.js',import.meta.url),'utf8');
    vm.runInNewContext(source,{TAI18n:{add(phrases,messages) {
      keys.push(...Object.keys(phrases || {}));
      templates.push(...Object.keys(messages || {}));
    }}});
  }
  for (const lang of ['zh','en','ja','ru','ko','th']) {
    for (const key of keys) {
      const label=lang==='zh'?key:catalog.phrases[key]?.[lang];
      assert.ok(label?.trim(),key+' / '+lang);
      assert.equal(I.t(key,undefined,lang),label);
      assert.deepEqual(tokens(label),tokens(key),key+' / '+lang);
    }
    for (const key of templates) {
      const row=catalog.templates[key];
      assert.ok(row?.[lang]?.trim(),key+' / '+lang);
      assert.deepEqual(tokens(row[lang]),tokens(row.zh),key+' / '+lang);
      assert.equal(I.t(key,undefined,lang),row[lang]);
    }
  }
});
test("N06: receipt interpolation leaves author text and double-braced SillyTavern macros intact",()=>{
  const avatar='Alice{set}.png', set='Harbor';
  const env=startup().context.TAI18n;
  env.add({}, {example:{zh:'{{set}} {set} {avatar} {missing} {set} {constructor}'}});
  for (const lang of ['zh','en','ja','ru','ko','th']) {
    const expected=catalog.templates['stSync.quickReplySet'][lang].replace('{set}',set).replace('{avatar}',avatar);
    assert.equal(env.t('stSync.quickReplySet',{avatar,set},lang),expected);
    assert.equal(env.t('stSync.quickReplySet',{set,avatar},lang),expected);
    assert.equal(env.t('example',{avatar:'$&{set}',set:'$1'},lang),'{{set}} $1 $&{set} {missing} $1 {constructor}');
  }
});

test("Gemini connection controls, thinking summaries and terminal errors resolve in all six languages", () => {
  const keys = ['快捷填充服务商','Gemini 官方','Gemini（官方原生）','本地 Ollama 可填写任意占位密钥，例如 ollama。',
    '模型提供的思考摘要可在 AI 创作的任务记录中查看。可用推理档位取决于 Gemini 模型。',
    'Gemini 已因内容限制拦截本次请求，原稿已保留。','模型输出被截断或未完成，原稿已保留。请缩小范围后重试。',
    '连接在输出完成前中断，原稿已保留。'];
  for (const key of keys) {
    assert.equal(I.t(key,undefined,'zh'),key);
    for (const lang of ['en','ja','ru','ko','th']) {
      const translated=I.t(key,undefined,lang);
      assert.equal(translated,catalog.phrases[key][lang]);
      assert.notEqual(translated,key);
      assert.deepEqual(tokens(translated),tokens(key));
    }
  }
});

test("authoring preview captions and diagnostic placeholders agree in all six languages", () => {
  const phrases=['宏检查与酒馆预览','宏检查与展开预览','展开文本','纯文本','状态栏渲染预览','预览方式','预览开场白',
    '默认角色名','默认玩家名','套用已启用的兼容正则脚本','未发现宏问题。','预览已达到长度或复杂度上限。'];
  const ids=['location','unclosed','extraClose','unknown','suggest','uninitialized'].map(k=>'authoringMacro.'+k);
  for (const lang of ['zh','en','ja','ru','ko','th']) {
    for (const key of phrases) {
      assert.ok(catalog.phrases[key]?.[lang]?.trim(),key+' / '+lang);
      assert.equal(I.t(key,undefined,lang),catalog.phrases[key][lang]);
    }
    for (const key of [...ids,'assembler.macroIssues']) {
      const row=catalog.templates[key];
      assert.ok(row?.[lang]?.trim(),key+' / '+lang);
      assert.deepEqual(tokens(row[lang]),tokens(row.zh));
    }
  }
});
test("status builder controls, presets, field examples and format instructions resolve in six languages", () => {
  const builder=context.TAStatusBuilder;
  const controls=['状态栏工坊','搭建状态栏','返回正则脚本','情景模板','主题风格','状态栏标题','包裹标签名',
    '字段积木','添加字段','字段类型','字段标签','示例值','下限','上限','输出格式提示词','初始状态块','正则查找式','正则替换式',
    '保存到正则脚本','应用到角色卡','选择目标角色卡','追加输出格式提示词','提示词写入位置','系统提示词','在主开场白末尾追加状态块',
    '同时保存配套正则脚本','原稿将保存在角色卡的版本历史中。','应用状态栏前','已追加到角色卡','已保存新正则脚本','打开已保存的脚本',
    '撤销脚本保存','已将新脚本移入回收站','脚本或其引用已变化，请在正则列表中检查。',...Object.values(builder.kinds),
    ...Object.values(builder.themes),...Object.values(builder.presetNames)];
  for (const lang of ['zh','en','ja','ru','ko','th']) {
    const translate=key=>{
      const value=I.t(key,undefined,lang);
      assert.equal(value,lang==='zh'?key:catalog.phrases[key]?.[lang],key+' / '+lang);
      assert.ok(value.trim());return value;
    };
    controls.forEach(translate);
    for (const name of Object.keys(builder.presetNames)) {
      const spec=builder.createPreset(name,translate);
      const result=builder.compileStatusBar(spec,translate);
      assert.ok(result.promptRule.endsWith(result.greetingBlock));
      for (const field of spec.fields) assert.ok(result.greetingBlock.includes(field.label));
    }
    const count=catalog.templates['statusBuilder.fieldCount'][lang];
    assert.deepEqual(tokens(count),['{limit}','{used}']);
    assert.equal(I.t('statusBuilder.fieldCount',{used:3,limit:16},lang),count.replace('{used}','3').replace('{limit}','16'));
  }
});
test("live builder, inferred status debugger and presets have complete six-language registrations",()=>{
  const langs=['zh','en','ja','ru','ko','th'],builder=context.TAStatusBuilder;
  const entries={phrases:{},templates:{}};
  for(const module of ['authoring/status-builder-phrases','creation/playtest-phrases']){
    const source=fs.readFileSync(new URL('../src/'+module+'.js',import.meta.url),'utf8');
    vm.runInNewContext(source,{TAI18n:{add(phrases,templates){
      Object.assign(entries.phrases,phrases);
      Object.assign(entries.templates,templates);
    }}});
  }
  for(const key of ['枚举状态','活状态栏情景预设','世界书常驻规则条目','同时写入关联世界书常驻规则条目',
    '载入该卡状态栏配置','更新触发规则','单轮最大变化幅度','阶段阈值规则表','行为指引','活状态栏调试器',
    '角色卡规格','自动推断','逐轮变量变化','缺少状态块','状态块标签未闭合','缺少字段','数值格式无效',
    '数值超出范围','不在允许的选项中','超出单轮最大变化幅度','本轮所有变量均无变化。','状态块合规',
    '写入最新消息并续聊','恢复为本轮实测值',...Object.values(builder.livePresetNames)])assert.ok(entries.phrases[key],key);
  assert.deepEqual(tokens(entries.templates['playtest.statusTurn'].zh),['{n}']);
  for(const [kind,rows] of Object.entries(entries))for(const [key,row] of Object.entries(rows)){
    assert.deepEqual(Object.keys(row).sort(),langs.slice().sort(),key);
    for(const lang of langs){
      assert.ok(row[lang]?.trim(),key+' / '+lang);
      assert.deepEqual(tokens(row[lang]),tokens(row.zh),key+' / '+lang);
      assert.ok(catalog[kind][key]?.[lang]?.trim(),key+' must be in a generated bundle');
    }
  }
  for(const lang of langs){
    const t=key=>{
      const value=I.t(key,undefined,lang);
      assert.equal(value,lang==='zh'?key:catalog.phrases[key]?.[lang],key+' / '+lang);
      assert.ok(value.trim());return value;
    };
    assert.equal(I.t('playtest.statusTurn',{n:73},lang),entries.templates['playtest.statusTurn'][lang].replace('{n}','73'));
    for(const name of ['romance','rpg']){
      const spec=builder.createLivePreset(name,t),compiled=builder.compileStatusBar(spec,t);
      assert.doesNotThrow(()=>context.TAStatusAI.validate({status:spec}));
      assert.ok(compiled.rules.includes(t('单轮最大变化幅度')));
      assert.ok(compiled.worldEntry.content.includes(t('允许的选项')));
      assert.ok(compiled.promptRule.endsWith(compiled.greetingBlock));
      const snapshot=context.TAStatusLive.parseStatusBlock(compiled.greetingBlock,spec);
      assert.equal(snapshot.warnings.length,0);
      assert.equal(context.TAStatusLive.renderStatusBlock(spec,snapshot.values),compiled.greetingBlock);
    }
  }
});

test("archives, canon lint, ensemble outline and A/B playtest register complete six-language text",()=>{
  const langs=['zh','en','ja','ru','ko','th'];
  const placeholder=/(?<!\{)\{([a-zA-Z_]\w*)\}(?!\})/g;
  for(const [module,required] of [
    ['creation/writing-source',['新建档案','编辑档案','锁定为高优先级硬锚点']],
    ['collection/canon-lint',['跨作品铁律巡检','应用所选替换','撤销本次批量修改']],
    ['context/lore-outline',['按群像大纲']],
    ['creation/ab-playtest',['A/B 试聊对比','对比上下文与世界书命中','同句运行 A/B 回复']],
  ]){
    const source=fs.readFileSync(new URL('../src/'+module+'-phrases.js',import.meta.url),'utf8');
    const seen=new Set(),labels=new Set();
    vm.runInNewContext(source,{TAI18n:{add(phrases={},templates={}){
      for(const [kind,table] of Object.entries({phrases,templates})){
        for(const [key,row] of Object.entries(table)){
          const where=module+' / '+key;
          assert.ok(!seen.has(key),'duplicate registration '+where);
          seen.add(key);
          assert.deepEqual(Object.keys(row).sort(),langs.slice().sort(),where);
          labels.add(row.zh);
          const vars=Object.fromEntries(Array.from(row.zh.matchAll(placeholder),m=>[m[1],'$& ✦ '+m[1]]));
          if(kind==='phrases')assert.equal(row.zh,key,where);
          for(const lang of langs){
            const message=where+' / '+lang;
            assert.ok(row[lang]?.trim(),message);
            assert.deepEqual(tokens(row[lang]),tokens(row.zh),message);
            assert.equal(catalog[kind][key]?.[lang],row[lang],'generated bundle '+message);
            assert.equal(I.t(key,vars,lang),row[lang].replace(placeholder,(_,id)=>vars[id]),message);
          }
        }
      }
    }}});
    for(const label of required)assert.ok(labels.has(label),module+' / '+label);
  }
});

test("all six locale choices update the document language and persist", () => {
  for (const lang of ["zh", "en", "ja", "ru", "ko", "th"]) {
    I.save({ lang });
    assert.equal(doc.documentElement.lang, lang === "zh" ? "zh-CN" : lang);
    assert.equal(I.load().lang, lang);
  }
  I.save({ lang: "unknown" });
  assert.equal(I.prefs.lang, "en");
});
test("every Lore Cascade Map label and token template is registered in all six locales", () => {
  let rows, templates;
  const source = fs.readFileSync(new URL('../src/context/lore-cascade-phrases.js',import.meta.url),'utf8');
  vm.runInNewContext(source,{TAI18n:{add(phrases, messages) {rows=phrases; templates=messages;}}});
  assert.ok(rows['世界书递归触发热力图'] && rows['跳转到此条目'] && templates['cascade.range']);
  for (const [key,row] of Object.entries({...rows,...templates})) {
    for (const lang of ['zh','en','ja','ru','ko','th']) {
      assert.ok(row[lang]?.trim(),key+' / '+lang);
      assert.deepEqual(tokens(row[lang]),tokens(row.zh),key+' / '+lang);
      const vars = {nodes:7,edges:5,cycles:1,label:'Example',count:3,start:1,end:48,total:120,tokens:82,budget:250,percent:32.8};
      const expected = row[lang].replace(/\{(\w+)\}/g,(_,name)=>{assert.ok(Object.hasOwn(vars,name));return vars[name];});
      assert.equal(I.t(key,vars,lang),expected);
    }
  }
});
test("Claude controls, errors and exact-count templates have complete translations and identical placeholders",()=>{
  const phrases=['Claude 官方','Claude（Anthropic 原生）','Claude 按所选强度分配思考预算。选择跟随模型或关闭时，不启用扩展思考。',
    '当前模型无法使用扩展思考，已关闭思考继续。','Claude 已因内容限制拦截本次请求，原稿已保留。','精准测算需要 Gemini 或 Claude 原生协议。',
    '请先在设置里连接模型并解锁密钥。','接口未返回有效的 Token 数。','精准测算超时，请重试。','已取消精准测算。','先在设置里连接，并选一个模型。'];
  const templates=['curve','curve.balanced','curve.openai','curve.claude','curve.gemini','curve.deepseek','count',
    'countHelp','counting','exact','exactFits','exactOver'].map(key=>'assembler.'+key);
  for(const lang of ['zh','en','ja','ru','ko','th']){
    for(const key of phrases){
      const expected=lang==='zh'?key:catalog.phrases[key]?.[lang];
      assert.ok(expected);assert.equal(I.t(key,undefined,lang),expected);
    }
    for(const key of templates){
      const row=catalog.templates[key];
      assert.ok(row[lang]?.trim());assert.deepEqual(tokens(row[lang]),tokens(row.zh));
      assert.equal(I.t(key,undefined,lang),row[lang]);
    }
  }
});

test("English captions can be read without changing the selected interface language", () => {
  const env = startup(JSON.stringify({lang: "zh"})), locale = env.context.TAI18n;
  assert.equal(locale.t("AI 创作", undefined, "en"), "AI studio");
  assert.equal(locale.t("persona.titlePage", undefined, "en"), "Player personas");
  assert.equal(locale.t("persona.titlePage"), "玩家人设");
  assert.equal(env.doc.documentElement.lang, "zh-CN");
  assert.deepEqual(env.writes, []);
});

test("saving invalid languages uses English while malformed patches preserve a saved locale", () => {
  for (const lang of ["__proto__", "constructor", "toString", null, ["zh"]]) {
    I.save({ lang });
    assert.equal(I.prefs.lang, "en");
    assert.equal(I.load().lang, "en");
    assert.equal(doc.documentElement.lang, "en");
  }
  I.save({ lang: "ru" });
  for (const patch of [null, "zh", 1, ["zh"], Object.create({ lang: "zh" })]) {
    I.save(patch);
    assert.equal(I.prefs.lang, "ru");
    assert.equal(I.load().lang, "ru");
  }
});
test("adding languages retains the existing English and Japanese translations", () => {
  I.save({ lang: "en" });
  assert.equal(I.t("设置"), "Settings");
  I.save({ lang: "ja" });
  assert.equal(I.t("设置"), "設定");
  I.save({ lang: "ru" });
  assert.equal(I.t("设置"), "Настройки");
  I.save({ lang: "ko" });
  assert.equal(I.t("设置"), "설정");
  I.save({ lang: "th" });
  assert.equal(I.t("设置"), "การตั้งค่า");
});
test("parameterized messages are filled correctly in each new language", () => {
  for (const lang of ["ru", "ko", "th"]) {
    I.save({ lang });
    const text = I.t("creation.adopted", { count: 3 });
    assert.ok(text.includes("3"));
    assert.ok(!text.includes("{count}"));
  }
});
test("folder read results show translated counts in every language", () => {
  for (const lang of ["zh", "en", "ja", "ru", "ko", "th"]) {
    I.save({ lang });
    const text = I.t("folder.readResult", { cards: 30, books: 17, unchanged: 1 });
    assert.ok(text.includes("30") && text.includes("17") && text.includes("1"));
    assert.ok(!text.includes("folder.readResult") && !text.includes("{cards}"));
  }
});
class Input {
  constructor(tag, value) {
    this.nodeType = 1;
    this.tag = tag;
    this.value = value;
    this.childNodes = [];
    this.attributes = {};
    this.dataset = { live: "true" };
  }
  closest() {
    return null;
  }
  getAttribute(name) {
    return this.attributes[name] || null;
  }
  setAttribute(name, value) {
    this.attributes[name] = value;
  }
  matches(selector) {
    return selector.split(",").some((part) => part.trim() === this.tag);
  }
}
test("switching languages never rewrites authored input or textarea values", () => {
  for (const lang of ["en", "ja", "ru", "ko", "th", "zh"])
    for (const tag of ["input", "textarea"]) {
      const element = new Input(tag, "设置");
      I.save({ lang });
      I.localize(element);
      assert.equal(element.value, "设置");
    }
});
test("English startup translates interface labels while leaving marked author text unchanged", () => {
  const locale = startup().context.TAI18n;
  const authored = new Input("div", "");
  const content = { nodeType: 3, nodeValue: "设置" };
  authored.closest = (selector) => selector === "[data-no-translate]" ? authored : null;
  authored.childNodes = [content];
  locale.localize(authored);
  assert.equal(content.nodeValue, "设置");
  const label = new Input("label", "");
  const labelText = { nodeType: 3, nodeValue: "设置" };
  label.childNodes = [labelText];
  locale.localize(label);
  assert.equal(labelText.nodeValue, "Settings");
});
test("motion and boot animation preferences default safely, apply to document dataset, and translate in all six languages", () => {
  const fresh = startup();
  assert.equal(fresh.context.TAI18n.prefs.motion, "full");
  assert.equal(fresh.context.TAI18n.prefs.bootAnimation, "full");
  assert.equal(fresh.doc.documentElement.dataset.motion, "full");
  assert.equal(fresh.doc.documentElement.dataset.bootAnimation, "full");
  assert.deepEqual(fresh.writes, []);
  for (const invalid of ["unknown", "", "__proto__", "constructor", null, 1, ["off"]]) {
    const saved = JSON.stringify({ motion: invalid, bootAnimation: invalid });
    const env = startup(saved);
    assert.equal(env.context.TAI18n.prefs.motion, "full");
    assert.equal(env.context.TAI18n.prefs.bootAnimation, "full");
    assert.equal(env.doc.documentElement.dataset.motion, "full");
    assert.equal(env.doc.documentElement.dataset.bootAnimation, "full");
    assert.deepEqual(env.writes, []);
  }
  const env = startup();
  for (const [motion, bootAnimation] of [["gentle", "fast"], ["off", "off"], ["full", "full"]]) {
    env.context.TAI18n.save({ motion, bootAnimation });
    assert.equal(env.context.TAI18n.prefs.motion, motion);
    assert.equal(env.context.TAI18n.prefs.bootAnimation, bootAnimation);
    assert.equal(env.doc.documentElement.dataset.motion, motion);
    assert.equal(env.doc.documentElement.dataset.bootAnimation, bootAnimation);
  }
  const keys = ["流光动效", "炫彩流光", "柔和呼吸", "关闭动态", "开机动画", "星翎启卷（完整）", "极速启幕", "不播放", "预览开机动画", "跳过动画", "星翎启卷"];
  for (const key of keys) {
    assert.equal(I.t(key, undefined, "zh"), key);
    for (const lang of ["en", "ja", "ru", "ko", "th"]) {
      const translated = I.t(key, undefined, lang);
      assert.equal(translated, catalog.phrases[key][lang]);
      assert.notEqual(translated, key);
    }
  }
});
test("iterative review and draft locks use complete localized captions and count templates",()=>{
  const keys=["锁定保留","解锁这条建议","只重改这条","重拟这条建议","这条建议的修改要求（可留空）","锁定的建议受到保护",
    "手改内容","保存到预览","添加一项","移除此项","请检查必填内容和列表格式，保留选区外原文。",
    "锁定此栏","锁定此条","只改这一栏","只重写这条","继续追加新条目","本轮主题或设定方向（可留空）","期望追加条数（3–15）",
    "开始追加","返回的条目均与现有标题重复。","请先解锁要修改的栏位或条目。","样稿已变化，请重新提出修改要求。"];
  for(const lang of ["zh","en","ja","ru","ko","th"]){
    for(const key of keys){
      const expected=lang==="zh"?key:catalog.phrases[key]?.[lang];
      assert.ok(expected?.trim(),key+" / "+lang);
      assert.equal(I.t(key,undefined,lang),expected);
      assert.deepEqual(tokens(expected),tokens(key));
    }
    const label=catalog.templates["studio.appended"][lang];
    assert.deepEqual(tokens(label),tokens("{count}"));
    assert.equal(I.t("studio.appended",{count:5},lang),label.replace("{count}","5"));
  }
});
test("paired review and per-module draft controls have matching translations in all six languages",()=>{
  const keys=["先核对理解","AI 理解确认卡","前提假设","我的回答","按此只提建议","按此拟改稿","补充或纠正 AI 的理解","修改栏位","新增条目","删除条目","删除理由","此条目关联了剧情规则、快捷回复或测试，采用前请核对。","已采用的修改受到保护","不满意？继续微调这份方案","按新意见微调","锁定满意","已锁定","所选模块均已锁定或采用。请解锁一栏，或另起一稿。","只重跑这一栏","只针对这一栏的要求（可留空）","开始重跑本栏","直接微调","保存草稿微调","开场白之间用单独一行 --- 分隔","每行填写一项","移除此条目","角色编号","视角","边界","格式","成人设定","亲密设定","脚本名","匹配表达式","替换内容","消息","回复正文","说话人","台词","触发词","成员","情节节拍","目标","新建到对应模块","没有实际修改。","是","否","深度","使用次关键词","恒定启用","条目触发设置"];
  for(const key of keys)for(const lang of ['zh','en','ja','ru','ko','th']){
    const label=lang==='zh'?key:catalog.phrases[key]?.[lang];
    assert.ok(label?.trim(),key+' / '+lang);
    assert.equal(I.t(key,undefined,lang),label);
    assert.deepEqual(tokens(label),tokens(key));
  }
  for(const [key,row] of Object.entries(catalog.templates).filter(([key])=>key.startsWith('pair.') || key==='studio.pendingChanges')){
    for(const lang of ['zh','en','ja','ru','ko','th']){
      assert.ok(row[lang]?.trim(),key+' / '+lang);assert.deepEqual(tokens(row[lang]),tokens(row.zh));
    }
  }
});
test("sticker workshop captions and generated rule templates are complete in six languages",()=>{
  const labels=[
    "钦佩","好笑","愤怒","恼火","赞同","关心",
    "困惑","好奇","渴望","失望","不赞同","厌恶",
    "尴尬","兴奋","害怕","感激","悲痛","喜悦",
    "爱意","紧张","乐观","自豪","恍然大悟","如释重负",
    "懊悔","难过","惊讶","平静","表情包与差分工坊","表情模式",
    "原生立绘差分","聊天内嵌表情包","立绘和聊天同时启用","回退表情","仅使用可用表情","沿用酒馆设置",
    "将多张图片拖到这里，或点击加入图片。","文件名","表情标签","ST 标准标签","自定义标签（同步时自动注册）","一键映射标准表情",
    "请选择标准表情","实际导出文件名","改名后请保留原图片格式。","文件名无效，请检查保留字、路径字符和长度。","文件名或导出名重复，忽略大小写。","标签无效，不能包含路径字符、点或连字符。",
    "图片无效或格式不支持，请使用 PNG、JPEG、GIF、WebP 或 AVIF。","规格裁剪与压缩","保持原比例","原尺寸","标准压缩","紧凑压缩",
    "更改会应用到所有使用这套表情的作品。裁剪会覆盖原图，动图只保留第一帧。","裁剪此图","批量裁剪","删除此图","目标世界书","目标角色",
    "请先选择目标角色和世界书。","生成/更新配套贴纸规则与显示正则","贴纸规则","贴纸显示","已更新世界书条目与显示正则。","请先修正标记有误的图片。",
    "请勿重复添加同一张图片。","请先添加图片。","添加、改名或删除后，请重新生成贴纸规则。","启用过滤","停用过滤","表情包名称",
    "一套表情","自定义标签（仅聊天）","多图贴纸需要酒馆默认启用的新版宏引擎。","表情标签留空时使用文件名。连字符或点后面的部分会保留为差分后缀。","水平偏移","垂直偏移",
    "自定义表情标签","同步写入酒馆表情设置（自定义标签与目录映射）","导入后自动为该角色启用已选快捷回复集",
    "勾选的设置会随单文件包或本机同步生效。ZIP 只包含资源文件。","仅原生立绘和双开模式会注册表情。",
    "启用酒馆快捷回复扩展","请先勾选此设置所需的资源。",
    "先选定一张卡或一本书","先选定一套表情包","这张卡或这本书没有表情包",
  ];
  for (const lang of ["zh","en","ja","ru","ko","th"]) {
    for (const key of labels) {
      const label=lang==="zh"?key:catalog.phrases[key]?.[lang];
      assert.ok(label?.trim(),key+" / "+lang);
      assert.equal(I.t(key,undefined,lang),label);
      assert.deepEqual(tokens(label),tokens(key));
    }
    for (const [key,token] of [["instructions","{tags}"],["delete","{name}"],["crop","{count}"]]) {
      const template=catalog.templates["sticker."+key][lang];
      assert.deepEqual(tokens(template),[token]);
    }
    for (const key of ["stSync.customLabel","stSync.folderOverride","stSync.quickReplySet","stSync.fallback"]) {
      const row=catalog.templates[key];
      assert.ok(row[lang]?.trim(),key+" / "+lang);
      assert.deepEqual(tokens(row[lang]),tokens(row.zh));
    }
    assert.ok(I.t("sticker.instructions",{tags:"[表情:sea_wave]"},lang).includes("[表情:sea_wave]"));
  }
});
console.log(
  `${total} locale checks passed; ${Object.keys(catalog.phrases).length} phrases and ${Object.keys(catalog.templates).length} templates`,
);
