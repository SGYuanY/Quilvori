'use strict';
const assert = require('node:assert/strict');
const suite = require('./desktop-fixture.cjs');

suite('chat-passage', async ({open, file, click, wait, input, run, download}) => {
  const distance = 'A line from the log.\n'.repeat(60);
  const messages = ['<Iris> & Jane\n<b>Blue</b> [a+b]', distance + 'JANE\n' + distance + 'jane'];
  await open('chat');
  await file(messages.map(mes => ({name:'Reader', mes})), 'passage-test.json');
  await click('#import-chat');
  await wait(() => TAUI.state.lib.chats[0]?.name === 'passage-test' &&
    document.querySelector('#chat-log .body')?.innerText.includes('<Iris>'), 'imported chat');

  async function search(query, expected) {
    await input('#passage', query);
    const state = await run(() => ({
      messages: Array.from(document.querySelectorAll('#chat-log .body'), el => el.innerText),
      marks: Array.from(document.querySelectorAll('#chat-log mark'), el => el.textContent),
      parsedTag: !!document.querySelector('#chat-log .body :is(b, iris)'),
      count: parseInt(document.querySelector('#hit-count').textContent, 10),
    }));
    assert.deepEqual(state.marks, expected, 'literal matches for ' + query);
    assert.deepEqual(state.messages, messages, 'displayed text for ' + query);
    assert.equal(state.parsedTag, false, 'tag-like message text remains literal');
    assert.equal(state.count, query ? expected.length : messages.length);
  }

  await search('<Iris>', ['<Iris>']);
  await search('amp', []);
  await search('<b>', ['<b>']);
  await search('[a+b]', ['[a+b]']);
  await search('jane', ['Jane', 'JANE', 'jane']);
  const jumps = [];
  for (const button of ['#next-hit', '#next-hit', '#prev-hit']) {
    await click(button);
    jumps.push(await run(() => Array.from(document.querySelectorAll('#chat-log mark')).findIndex(mark => {
      const box = mark.getBoundingClientRect();
      return box.top >= 0 && box.bottom <= innerHeight;
    })));
  }
  assert.ok(jumps.every(index => index >= 0), 'each jump reveals its match in the viewport');
  assert.deepEqual(jumps,[0,1,0]);
  await search('JANE',['Jane','JANE','jane']);
  await click('#prev-hit');
  assert.ok(await run(()=>{const box=[...document.querySelectorAll('#chat-log mark')].at(-1).getBoundingClientRect();
    return box.top>=0 && box.bottom<=innerHeight;}),'the first previous jump reaches the last match');

  await search('', []);
  await search('&', ['&']);
  const copied = await run(() => {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector('#chat-log .body'));
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    let captured;
    const original = TAUI.copyText;
    try {
      TAUI.copyText = text => { captured = text; };
      document.querySelector('#copy-sel').click();
      document.querySelector('#mark-sel').click();
    } finally {
      TAUI.copyText = original;
    }
    return captured;
  });
  assert.equal(copied, messages[0]);
  for (const reverse of [false,true]) {
    const captured=await run(reverse=>{
      const [a,b]=document.querySelectorAll('#chat-log .body'),start=a.lastChild,end=b.firstChild,sel=getSelection();
      if(reverse)sel.setBaseAndExtent(end,1,start,start.length-5);
      else sel.setBaseAndExtent(start,start.length-5,end,1);
      const copy=TAUI.copyText;
      let text;
      try {
        TAUI.copyText=value=>{text=value;};
        document.querySelector('#copy-sel').click();document.querySelector('#mark-sel').click();
      }finally{TAUI.copyText=copy;}
      const mark=TAUI.state.lib.chats[0].bookmarks.at(-1);
      return [text,mark.index,mark.excerpt];
    },reverse);
    assert.deepEqual(captured,['[a+b]\nA',0,'[a+b]\nA']);
  }
  assert.equal(await run(()=>{
    const header=document.querySelector('#chat-log .msg header'),range=document.createRange();
    range.selectNodeContents(header);getSelection().removeAllRanges();getSelection().addRange(range);
    document.querySelector('#mark-sel').click();
    return TAUI.state.lib.chats[0].bookmarks.length;
  }),3,'selecting only UI or author metadata creates no bookmark');
  await run(() => TAUI.flush());
  await open('chat');
  const stored = await run(() => {
    const chat = TAUI.state.lib.chats.find(item => item.name === 'passage-test');
    return [chat.messages[0].mes, chat.bookmarks[0].index, chat.bookmarks[0].excerpt];
  });
  assert.deepEqual(stored, [messages[0], 0, messages[0]]);
  assert.deepEqual(JSON.parse((await download('#export-chat')).bytes).bookmarks.slice(1).map(m=>[m.index,m.excerpt]),
    [[0,'[a+b]\nA'],[0,'[a+b]\nA']]);

  // Pagination, large directory rail, cross-page search/bookmark/journal jumps & viewport safety.
  await run(async () => {
    const lib = TAStore.emptyLibrary();
    const longMessages = Array.from({ length: 95 }, (_, i) => ({
      name: i % 2 === 0 ? 'Archivist' : 'Reader',
      is_user: i % 2 === 1,
      send_date: '2026-12-30 20:' + String(i % 60).padStart(2, '0'),
      mes: `Floor ${i + 1} content.` + (i === 5 || i === 45 || i === 92 ? ' LANTERN_SIGNAL' : ''),
    }));
    lib.chats = [
      {
        id: 'long-chat',
        name: 'Long Chronicle',
        characterName: 'Archivist',
        userName: 'Reader',
        messages: longMessages,
        bookmarks: [{ id: 'bm-late', index: 88, excerpt: 'Floor 89 bookmark', note: '' }],
      },
      ...Array.from({ length: 28 }, (_, i) => ({
        id: 'extra-' + i,
        name: 'Session ' + String(i + 1).padStart(2, '0'),
        characterName: 'Guide',
        messages: [{ name: 'Guide', mes: 'Entry ' + (i + 1) }],
        bookmarks: [],
      })),
    ];
    lib.timeline.notes = [{
      id: 'late-note',
      title: 'Late floor link',
      body: 'Points to floor 75',
      chatId: 'long-chat',
      floor: 74,
    }];
    await TAUI.commitLibrary(TAStore.verify(lib));
    TAUI.state.sel.chat = 'long-chat';
    TAUI.state.passageQuery = '';
    TAUI.renderStage();
  });

  // 1. Default page 1 shows 30 messages, and 29 chats in the sidebar do NOT push #chat-paper below the fold.
  const initialLayout = await run(() => {
    const articles = [...document.querySelectorAll('#chat-log article[data-index]')].map(el => Number(el.dataset.index));
    const paperRect = document.querySelector('#chat-paper').getBoundingClientRect();
    const picks = document.querySelectorAll('#chat-dir-list .pick').length;
    return {
      count: articles.length,
      first: articles[0],
      last: articles.at(-1),
      paperTop: Math.round(paperRect.top),
      picks,
      dirPagerVisible: !document.querySelector('#chat-dir-pager').hidden,
      pageSize: document.querySelector('#chat-page-size').value,
    };
  });
  assert.equal(initialLayout.count, 30, 'default page renders 30 messages');
  assert.deepEqual([initialLayout.first, initialLayout.last], [0, 29], 'default starts from page 1 (#1-#30)');
  assert.equal(initialLayout.pageSize, '30');
  assert.equal(initialLayout.picks, 12, 'directory paginates long chat lists');
  assert.equal(initialLayout.dirPagerVisible, true);
  assert.ok(initialLayout.paperTop < 320, '29 chats stay in left rail and never push chat reader down: top=' + initialLayout.paperTop);

  // 2. One-click jump to last page reaches page 4 (#91-#95).
  await click('#cr-top-pager [data-cr-nav="last"]');
  assert.deepEqual(await run(() => [...document.querySelectorAll('#chat-log article[data-index]')].map(el => Number(el.dataset.index))),
    [90, 91, 92, 93, 94], 'jump to last page renders final slice');

  // 3. Page size change (50/page) preserves reading anchor cleanly.
  await run(() => {
    const select = document.querySelector('#chat-page-size');
    select.value = '50';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  assert.deepEqual(await run(() => {
    const idx = [...document.querySelectorAll('#chat-log article[data-index]')].map(el => Number(el.dataset.index));
    return [idx.length, idx[0], idx.at(-1)];
  }), [45, 50, 94], 'switching to 50/page keeps second page anchor');

  // Reset to 30/page and verify direct floor jump (#64 -> index 63 on page 3).
  await run(() => {
    const select = document.querySelector('#chat-page-size');
    select.value = '30';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await input('#chat-jump-floor', '64');
  await click('#chat-jump-go');
  assert.ok(await run(() => !!document.querySelector('#chat-log article[data-index="63"]')), 'floor jump #64 turns to page 3');

  // 4. Full-text search scans all pages and #next-hit / #prev-hit auto-page across floors 6, 46, 93.
  await input('#passage', 'LANTERN_SIGNAL');
  assert.equal(await run(() => parseInt(document.querySelector('#hit-count').textContent, 10)), 3, 'global search counts hits across all pages');
  const hitFloors = [];
  for (let i = 0; i < 3; i += 1) {
    await click('#next-hit');
    hitFloors.push(await run(() => Number(document.querySelector('#chat-log mark.is-active-hit')?.closest('article')?.dataset.index)));
  }
  assert.deepEqual(hitFloors, [5, 45, 92], 'next-hit automatically turns pages to each match');
  await click('#prev-hit');
  assert.equal(await run(() => Number(document.querySelector('#chat-log mark.is-active-hit')?.closest('article')?.dataset.index)), 45, 'prev-hit turns back to previous matching page');
  await input('#passage', '');

  // 5. Cross-page bookmark click auto-turns to floor #89 (index 88 on page 3).
  await click('#cr-top-pager [data-cr-nav="first"]');
  assert.equal(await run(() => !!document.querySelector('#chat-log article[data-index="88"]')), false);
  await click('#bookmark-list [data-jump="88"]');
  assert.equal(await run(() => !!document.querySelector('#chat-log article[data-index="88"]')), true, 'bookmark click auto-pages to floor #89');

  // 6. Cross-page journal link auto-turns to floor #75 (index 74 on page 3) and marks data-journal-target.
  await open('timeline');
  await click('#tl .tl-item');
  await click('[data-open-source]');
  await wait(() => !!document.querySelector('article[data-journal-target][data-index="74"]'), 'journal cross-page target');

  // 7. Directory filter finds Session 25 without pushing layout, and narrow viewport has zero horizontal overflow.
  await input('#chat-dir-filter', 'Session 25');
  assert.deepEqual(await run(() => [...document.querySelectorAll('#chat-dir-list .pick .cr-pick-title')].map(el => el.textContent)), ['Session 25']);
  await input('#chat-dir-filter', '');
  assert.equal(await run(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'desktop zero horizontal overflow');
  console.log('Chat passage search, literal markup, hit navigation, copy, pagination, cross-page jumps and persisted bookmarks passed.');
});
