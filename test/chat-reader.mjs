import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const reader = require('../js/chat-reader.js');

test('paginate defaults to 30 messages/page from page 1 and clamps boundaries cleanly', () => {
  const first = reader.paginate(95, 1, 30);
  assert.deepEqual(first, {
    total: 95,
    size: 30,
    pages: 4,
    page: 1,
    start: 0,
    end: 30,
    items: [1, 2, 3, 4],
  });

  const last = reader.paginate(95, 99, 30);
  assert.deepEqual([last.page, last.start, last.end], [4, 90, 95]);

  const invalidSize = reader.paginate(65, 0, 999);
  assert.deepEqual([invalidSize.size, invalidSize.page, invalidSize.pages], [30, 1, 3]);

  for (const size of [20, 30, 50, 100]) {
    const info = reader.paginate(125, 2, size);
    assert.equal(info.size, size);
    assert.equal(info.pages, Math.ceil(125 / size));
  }

  const empty = reader.paginate(0, 3, 30);
  assert.deepEqual([empty.pages, empty.page, empty.start, empty.end], [1, 1, 0, 0]);
});

test('pageNumbers inserts compact ellipses for long chats while preserving first, current neighbors and last', () => {
  assert.deepEqual(reader.pageNumbers(1, 12), [1, 2, '…', 12]);
  assert.deepEqual(reader.pageNumbers(6, 12), [1, '…', 5, 6, 7, '…', 12]);
  assert.deepEqual(reader.pageNumbers(12, 12), [1, '…', 11, 12]);
  assert.deepEqual(reader.pageNumbers(3, 5), [1, 2, 3, 4, 5]);
});

test('findGlobalHits scans all messages case-insensitively with literal regex escaping', () => {
  const messages = [
    { mes: 'First [a+b] line' },
    { mes: 'Nothing here' },
    { mes: 'Two hits: [A+B] and [a+b]' },
  ];
  assert.deepEqual(reader.findGlobalHits(messages, '[a+b]'), [
    { msgIndex: 0, hitInMsg: 0 },
    { msgIndex: 2, hitInMsg: 0 },
    { msgIndex: 2, hitInMsg: 1 },
  ]);
  assert.deepEqual(reader.findGlobalHits(messages, '   '), []);
});

test('chat reader phrases and templates are complete across all six languages with matching tokens', () => {
  const doc = {
    documentElement: { lang: '', style: { setProperty() {} }, dataset: {} },
    querySelectorAll: () => [],
  };
  const ctx = vm.createContext({
    console, JSON, WeakMap, document: doc,
    localStorage: { getItem: () => null, setItem() {} },
  });
  for (const file of ['i18n', 'journal-phrases']) {
    vm.runInNewContext(fs.readFileSync(new URL(`../js/${file}.js`, import.meta.url), 'utf8'), ctx, { filename: file });
  }
  const I = ctx.TAI18n;
  const catalog = I.catalog();
  const tokens = (s) => [...s.matchAll(/\{[A-Za-z_]\w*\}/g)].map((m) => m[0]).sort();
  const phrases = [
    '聊天目录', '筛选聊天', '首页', '上一页', '下一页', '末页',
    '每页', '跳楼层', '跳转', '清除搜索', '删除书签', '没有匹配的聊天',
    '这场聊天还没有消息', '请输入有效楼层号', '目录上一页', '目录下一页', '分页导航',
  ];
  for (const key of phrases) {
    for (const lang of ['zh', 'en', 'ja', 'ru', 'ko', 'th']) {
      const value = lang === 'zh' ? key : catalog.phrases[key]?.[lang];
      assert.ok(value && value.trim(), `${key} missing ${lang}`);
      assert.equal(I.t(key, undefined, lang), value);
    }
  }
  for (const key of ['chat.pageStatus', 'chat.dirPage', 'chat.hitPos', 'chat.perPage', 'chat.chatCount', 'chat.bookmarkCount']) {
    const row = catalog.templates[key];
    assert.ok(row, `missing template ${key}`);
    for (const lang of ['zh', 'en', 'ja', 'ru', 'ko', 'th']) {
      assert.ok(row[lang] && row[lang].trim(), `${key} missing ${lang}`);
      assert.deepEqual(tokens(row[lang]), tokens(row.zh), `${key} tokens mismatch in ${lang}`);
    }
  }
});
