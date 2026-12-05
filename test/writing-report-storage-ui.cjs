'use strict';
const assert = require('node:assert/strict');
const {once} = require('node:events');
const http = require('node:http');
const suite = require('./desktop-fixture.cjs');

suite('writing-report-storage', async ({open, run, click, input, wait, download, file, win}) => {
  const requests = [];
  let nextResponse;
  win.webContents.on('console-message', event => {
    if (event.level === 'error') console.error('Renderer:', event.message);
  });
  const server = http.createServer(async (request, response) => {
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    response.setHeader('Access-Control-Allow-Private-Network', 'true');
    if (request.method === 'OPTIONS') {
      response.writeHead(204).end();
      return;
    }
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    requests.push(JSON.parse(body.messages.at(-1).content));
    if (!nextResponse) {
      response.writeHead(400).end('Unexpected model request');
      return;
    }
    const content = JSON.stringify(nextResponse);
    nextResponse = undefined;
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({choices:[{finish_reason:'stop', message:{content}}]}));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/v1';
  win.webContents.session.webRequest.onBeforeRequest((details, done) => {
    done({cancel:/^https?:/i.test(details.url) && details.url !== base + '/chat/completions'});
  });

  async function diskDraft() {
    return run(() => new Promise((resolve, reject) => {
      const request = TALibraryDB.database().transaction('drafts').objectStore('drafts').getAll();
      request.onsuccess = () => resolve(request.result.map(row => row.plan));
      request.onerror = () => reject(request.error);
    }));
  }
  async function respond(selector, answer, ready, label) {
    const before = requests.length;
    nextResponse = answer;
    await click(selector);
    await wait(ready, label);
    assert.equal(requests.length, before + 1, label + ' must request once');
    assert.equal(nextResponse, undefined);
    return requests.at(-1);
  }
  async function reopen(id) {
    // A new renderer must reconstruct this draft from disk, even if the session preview is absent.
    await run(() => sessionStorage.removeItem('realmweave-studio.v2'));
    await open('studio');
    await run(id => NIJANStudio.openDraft(id), id);
    await wait(id => !!document.querySelector('[data-plan="' + id + '"]'), 'reopened manuscript', id);
  }
  async function editSources(id) {
    await click('[data-edit-draft-sources="' + id + '"]');
    await wait(() => document.activeElement === document.querySelector('[data-writing-references] summary'), 'active draft source picker');
  }
  async function selectExcerpt(sourceId, text) {
    await wait(id => {
      const panel = document.querySelector('[data-writing-references]');
      if (panel && !panel.open) panel.open = true;
      const doc = document.querySelector('[data-writing-document="' + id + '"]');
      if (doc && !doc.open) doc.open = true;
      return !!doc?.querySelector('[data-writing-part]');
    }, 'source checkboxes for ' + sourceId, sourceId);
    await run((id, text) => {
      const doc = document.querySelector('[data-writing-document="' + id + '"]');
      const box = [...doc.querySelectorAll('[data-writing-part]')].find(box => box.closest('label').textContent.includes(text));
      if (!box) throw Error('Missing synthetic excerpt ' + text);
      if (!box.checked) box.click();
    }, sourceId, text);
  }
  const finding = {
    source:0, excerpt:0, sourceQuote:'Frost blue', field:'description', draftQuote:'amber eyes',
    note:'Give the keeper the eye colour from her dossier.',
  };
  const review = {findings:[finding, {...finding, sourceQuote:'Words absent from the dossier'}]};
  async function useFinding(chosen = finding, adoptSources = false) {
    const before = requests.length;
    const quotes = await run(() => [...document.querySelectorAll('.writing-finding blockquote')].map(node => node.textContent));
    assert.deepEqual(quotes, [chosen.sourceQuote, chosen.draftQuote]);
    await click('[data-writing-use-finding]');
    if (adoptSources) {
      await wait(() => !!document.querySelector('#modal-root [data-act=report-sources]'), 'report scope choice');
      await click('#modal-root [data-act=report-sources]');
    }
    await wait(note => document.querySelector('[data-draft-editor]').open &&
      document.querySelector('[data-draft-instruction]').value.includes(note), 'finding ready for revision', chosen.note);
    const editor = await run(() => ({
      instruction:document.querySelector('[data-draft-instruction]').value,
      fields:[...document.querySelectorAll('[data-draft-field]:checked')].map(box => box.dataset.draftField),
      open:document.querySelector('[data-draft-editor]').open,
      running:NIJANStudio.running(),
    }));
    assert.deepEqual(editor.fields, [chosen.field]);
    assert.ok(editor.open && !editor.running);
    for (const text of [chosen.sourceQuote, chosen.draftQuote, chosen.note]) assert.ok(editor.instruction.includes(text));
    assert.equal(requests.length, before, 'selecting an existing finding is local');
  }
  async function verifyStale(id) {
    assert.deepEqual((await diskDraft())[0].writingReport, {stale:true});
    await reopen(id);
    assert.ok(await run(() => {
      const panel = document.querySelector('.writing-draft-sources');
      return panel.textContent.includes(TAUI.t('writing.reviewOutdated')) && !panel.querySelector('.writing-finding');
    }), 'the obsolete finding must not be offered on reopen');
  }
  async function downloadAndRehearse(expectedReport) {
    await open('backup');
    const {bytes} = await download('#save-backup');
    const raw = bytes.toString('utf8'), packet = JSON.parse(raw);
    assert.equal(packet.workState.drafts.length, 1);
    assert.deepEqual(packet.workState.drafts[0].plan.writingReport, expectedReport);
    const rehearsal = await run(async raw => {
      const progress = [];
      const report = await TABackupRehearsal.run(new File([raw], 'report.json'), {onProgress:e => progress.push(e.phase)});
      return {format:report.format, drafts:report.counts.drafts, differences:report.verification.differences, progress};
    }, raw);
    assert.equal(rehearsal.format, 'complete');
    assert.equal(rehearsal.drafts, 1);
    assert.deepEqual(rehearsal.differences, []);
    for (const phase of ['restore', 'readback', 'verify']) assert.ok(rehearsal.progress.includes(phase), phase);
    return packet;
  }
  async function restore(packet) {
    await open('backup');
    await run(async () => {
      await TAUI.commitLibrary(TAStore.emptyLibrary(), [], true);
      TAUI.renderStage();
    });
    assert.deepEqual(await diskDraft(), []);
    await file(packet, 'report.json');
    await click('#load-backup');
    await wait(() => !!document.querySelector('#modal-root [data-act=replace]'), 'backup replacement preview');
    await click('#modal-root [data-act=replace]');
    await wait(() => !document.querySelector('#app').inert && TAStudioDrafts.pending().length === 1, 'restored draft');
    assert.deepEqual((await diskDraft())[0].writingReport, packet.workState.drafts[0].plan.writingReport);
  }

  try {
    await open('studio');
    await run(async base => {
      const library = TAStore.emptyLibrary();
      const doc = (id, name, content) => ({
        id, edition:'first', ...TAWritingReferences.parse(name, new TextEncoder().encode(content)),
      });
      library.writingReferences = [
        doc('keeper', 'Keeper.json', JSON.stringify({keeper:{eyes:'Frost blue', coat:'Dark wool'}})),
        doc('ferry', 'Ferry.txt', 'The ferry rings twice.'),
      ];
      await TAUI.commitLibrary(library, [], true);
      await NIJANModel.ready;
      NIJANModel.save({baseUrl:base, key:'fixture-key', model:'synthetic', protocol:'chat'});
      await NIJANModel.flushCredentials();
    }, base);
    await click('[data-mode=create]');
    await click('#ai-create-new');
    await input('#ai-brief', 'Write a card for the lighthouse keeper using her eye colour in the dossier.');
    await run(() => {
      for (const box of document.querySelectorAll('[data-module]')) {
        if (box.checked !== (box.dataset.module === 'character')) box.click();
      }
    });
    await selectExcerpt('keeper', finding.sourceQuote);
    const card = {character:{name:'Iris', description:'She has amber eyes. The ferry rings once.'}};
    const created = await respond('#ai-create', card,
      () => !NIJANStudio.running() && !!document.querySelector('[data-writing-review]'), 'created card');
    assert.deepEqual(created.writingReferences.flatMap(row => row.excerpts.map(part => part.text)), ['Frost blue']);
    const [original] = await diskDraft();
    const id = original.id, workId = original.operations[0].value.id;
    assert.equal(original.writingReport, undefined);

    // Abort exactly the IndexedDB write that contains this new report, after the model has replied.
    await run(id => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function(value, ...args) {
        if (this.name === 'drafts' && value.plan?.id === id && value.plan.writingReport) {
          IDBObjectStore.prototype.put = put;
          window.failedReportWrite = structuredClone(value.plan.writingReport);
          this.transaction.abort();
          return;
        }
        return put.call(this, value, ...args);
      };
    }, id);
    const checked = await respond('[data-writing-review]', review,
      () => !NIJANStudio.running() && !!document.querySelector('[data-writing-retry-review]'), 'report storage failure');
    assert.equal(checked.fields.description, card.character.description);
    assert.deepEqual(checked.writingReferences.flatMap(row => row.excerpts.map(part => part.text)), ['Frost blue']);
    assert.ok(await run(() => document.querySelector('[data-writing-report]').textContent.includes(TAUI.t('writing.reviewNotSaved'))));
    assert.equal((await diskDraft())[0].writingReport, undefined, 'the aborted transaction wrote nothing');
    const expected = await run(() => window.failedReportWrite);
    assert.deepEqual(expected.findings, [finding]);
    assert.equal(expected.omitted, 1);
    assert.ok(expected.stamp);
    assert.equal(expected.writingSelections, undefined, 'matching report and draft sources need one stored snapshot');

    await click('[data-writing-retry-review]');
    await wait(() => !document.querySelector('[data-writing-retry-review]') && !!document.querySelector('.writing-finding'), 'durable retry');
    assert.deepEqual((await diskDraft())[0].writingReport, expected);
    assert.equal(requests.length, 2, 'retry writes the identical report without contacting the model');
    await reopen(id);
    await useFinding();
    console.log('The report retry stored the identical citations and the finding reopened without another model request.');

    const packet = await downloadAndRehearse(expected);
    await restore(packet);
    await reopen(id);
    await useFinding();
    assert.equal(requests.length, 2, 'reload, restore and reusing the restored finding are local');
    console.log('A downloaded full backup passed Worker rehearsal and restored the usable report after the library was cleared.');

    await run(async () => {
      const library = structuredClone(TAUI.state.lib);
      const doc = library.writingReferences.find(row => row.id === 'keeper');
      Object.assign(doc, TAWritingReferences.parse(doc.name, new TextEncoder().encode('{"keeper":{"eyes":"Copper green","coat":"Dark wool"}}')), {edition:'second'});
      await TAUI.commitLibrary(library);
    });
    await reopen(id);
    assert.ok(await run(() => TAUI.state.lib.writingReferences.find(row => row.id === 'keeper').parts.some(part => part.text === 'Copper green')));
    assert.deepEqual((await diskDraft())[0].creationInput.writingSelections, original.creationInput.writingSelections);
    await useFinding();

    // Keep both quotations verbatim: a change elsewhere in the manuscript must still invalidate the report.
    const revised = 'She has amber eyes. She tends the east lantern.';
    await respond('[data-refine-draft]', {changes:[{target:'character', id:workId, fields:{description:revised}}]},
      () => !NIJANStudio.running() && TAStudioDrafts.pending()[0].plan.writingReport?.stale, 'changed manuscript');
    const [edited] = await diskDraft();
    assert.equal(edited.operations[0].value.description, revised);
    assert.deepEqual(edited.creationInput.writingSelections, original.creationInput.writingSelections);
    await verifyStale(id);

    // Now change only the selected excerpts. The existing quotation, manuscript and field stay identical.
    await respond('[data-writing-review]', review,
      () => !NIJANStudio.running() && !!document.querySelector('.writing-finding'), 'new report for the revised manuscript');
    const secondReport = (await diskDraft())[0].writingReport;
    assert.notEqual(secondReport.stamp, expected.stamp);
    await useFinding();
    await editSources(id);
    await selectExcerpt('ferry', 'The ferry rings twice.');
    const beforeStaleAttempt = requests.length;
    await click('[data-refine-draft]');
    await wait(() => document.querySelector('#toasts').textContent.includes(TAUI.t('writing.reviewOutdated')), 'outdated instruction blocked before sending');
    assert.equal(requests.length, beforeStaleAttempt);
    await input('[data-draft-instruction]', 'Check the added ferry reference and keep the current wording.');
    const scoped = await respond('[data-refine-draft]', {changes:[]},
      () => !NIJANStudio.running() && TAStudioDrafts.pending()[0].plan.writingReport?.stale, 'changed scope without a manuscript change');
    assert.deepEqual(scoped.writingReferences.flatMap(row => row.excerpts.map(part => part.text)), ['Frost blue', 'The ferry rings twice.']);
    const [rescoped] = await diskDraft();
    assert.deepEqual(rescoped.operations[0].value, edited.operations[0].value);
    assert.deepEqual(rescoped.creationInput.writingSelections[0], edited.creationInput.writingSelections[0]);
    assert.equal(rescoped.creationInput.writingSelections.length, 2);
    await verifyStale(id);
    assert.equal(requests.length, 5);
    console.log('Manuscript and source-scope edits independently expire old reports.');

    // Rechecking a generated draft with a different selection must follow the author's visible choices.
    await restore(packet);
    await reopen(id);
    await editSources(id);
    const ferryQuote = 'The ferry rings twice.';
    await selectExcerpt('ferry', ferryQuote);
    const ferryFinding = {source:1, excerpt:0, sourceQuote:ferryQuote, field:'description', draftQuote:'The ferry rings once.',
      note:'Use the two-bell signal from the ferry record.'};
    const rechecked = await respond('[data-writing-review]', {findings:[ferryFinding]},
      () => !NIJANStudio.running() && document.querySelector('.writing-finding')?.textContent.includes('two-bell signal'),
      'review sent with the added ferry reference');
    const excerpts = data => data.writingReferences.flatMap(row => row.excerpts.map(part => part.text));
    assert.deepEqual(excerpts(rechecked), ['Frost blue', ferryQuote]);
    const [expanded] = await diskDraft();
    assert.deepEqual(expanded.creationInput.writingSelections, original.creationInput.writingSelections);
    assert.deepEqual(expanded.operations[0].value, original.operations[0].value);
    assert.deepEqual(expanded.writingReport.findings, [ferryFinding]);
    assert.deepEqual(expanded.writingReport.writingSelections.map(row => [row.id, row.parts.map(part => part.text)]),
      [['keeper', ['Frost blue']], ['ferry', [ferryQuote]]]);
    assert.notEqual(expanded.writingReport.stamp, expected.stamp);
    async function verifySources() {
      const shown = await run(() => {
        const passages = selector => [...document.querySelectorAll(selector + ' blockquote')].map(node => node.textContent);
        return {draft:passages('[data-writing-draft-sources]'), report:passages('[data-writing-report-sources]')};
      });
      assert.deepEqual(shown, {draft:['Frost blue'], report:['Frost blue', ferryQuote]});
    }
    await verifySources();
    await useFinding(ferryFinding);
    await reopen(id);
    await verifySources();
    const expandedBackup = await downloadAndRehearse(expanded.writingReport);
    assert.deepEqual(expandedBackup.workState.drafts[0].plan.creationInput.writingSelections, original.creationInput.writingSelections);
    await restore(expandedBackup);
    await reopen(id);
    await verifySources();

    await editSources(id);
    await selectExcerpt('keeper', 'Dark wool');
    await click('[data-writing-use-finding]');
    await wait(() => !!document.querySelector('#modal-root [data-act=report-sources]'), 'show the saved report scope and current choices');
    const comparison = await run(() => document.querySelector('#modal-root').textContent);
    assert.ok(comparison.includes('Dark wool') && comparison.includes(ferryQuote));
    await click('#modal-root [data-act=cancel]');
    assert.ok(await run(() => [...document.querySelectorAll('[data-writing-document=keeper] [data-writing-part]:checked')]
      .some(box => box.closest('label').textContent.includes('Dark wool'))), 'cancel keeps the pending choice');
    assert.equal(requests.length, 6, 'checking or declining the scope choice is local');
    await useFinding(ferryFinding, true);
    const repaired = card.character.description.replace('rings once', 'rings twice');
    const sent = await respond('[data-refine-draft]', {changes:[{target:'character', id:workId, fields:{description:repaired}}]},
      () => !NIJANStudio.running() && TAStudioDrafts.pending()[0].plan.operations[0].value.description.includes('rings twice'),
      'targeted revision uses the confirmed report sources');
    assert.deepEqual(excerpts(sent), ['Frost blue', ferryQuote]);
    assert.ok(sent.instruction.includes(ferryFinding.note));
    assert.equal((await diskDraft())[0].operations[0].value.description, repaired);
    assert.equal(requests.length, 7);
    console.log('Newly checked sources and citations survive backup restoration and can drive a separately confirmed revision.');
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
