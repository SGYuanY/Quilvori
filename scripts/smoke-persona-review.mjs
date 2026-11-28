import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';

// Exercise the shipped client's network stack, including browser preflight and SSE.
// This disposable provider accepts only the synthetic persona in this test.
export async function verifyPersonaReview({read, click, edit, until}) {
  const persona = {name:'Wren', title:'Map reader', description:'I read the tide charts.'};
  const updated = 'I annotate the tide charts for {{user}}.';
  const requests = [];
  const server = createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type, accept');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') { res.writeHead(404).end(); return; }
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const input = JSON.parse(body.messages.at(-1).content);
      if (body.model !== 'package-test-model' || input.persona?.name !== persona.name) { res.writeHead(400).end(); return; }
      requests.push(input);
      res.writeHead(200, {'Content-Type':'text/event-stream'});
      const emit = (delta, finish_reason = null) => res.write('data: ' + JSON.stringify({choices:[{delta, finish_reason}]}) + '\n\n');
      emit({reasoning_content:'Reviewing the test description.'});
      if (requests.length === 1) {
        const text = JSON.stringify({changes:{description:updated}});
        emit({content:text.slice(0, 18)}); emit({content:text.slice(18)});
      }
      emit({}, 'stop'); res.end('data: [DONE]\n\n');
    } catch { res.writeHead(400).end(); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await read(async (endpoint, persona) => {
      NIJANModel.save({baseUrl:endpoint, protocol:'chat'});
      await NIJANModel.flushCredentials();
      const row = {...TAPersonas.create('smoke-persona', TAStore.uid), ...persona}, lib = TAUI.state.lib;
      await TAUI.commitLibrary({...lib, personas:[...lib.personas, row]});
      TAUI.openAddress(TASearch.href({kind:'persona', id:row.id, field:'name', selectOnly:true}));
    }, 'http://127.0.0.1:' + server.address().port + '/v1', persona);
    const instruction = 'Make the task more precise.';
    await edit('[data-persona-ai-prompt]', instruction);
    await click('[data-persona-ai=request]');
    await until(() => read(() => !!document.querySelector('[data-persona-ai=apply]')), 'persona revision over loopback HTTP');
    assert.deepEqual(requests, [{persona, instruction}]);
    await click('[data-persona-ai=apply]');
    await until(() => read(text => TAUI.state.lib.personas.some(row => row.description === text) && !TATaskActivity.pending(), updated),
      'adoption of the streamed text');
    await click('[data-persona-ai=request]');
    await until(() => read(() => NIJANModel.history().find(row => row.task === 'persona-revise' && row.status === 'error')
      && !TATaskActivity.pending()), 'visible reasoning-only failure');
    assert.equal(await read(() => document.querySelector('[data-persona-ai=apply]') === null &&
      !!document.querySelector('[data-persona-ai-host] [role=status]').textContent), true);
    assert.equal(requests.length, 2);
    assert.equal(await read(() => TAUI.state.lib.personas.find(row => row.profile === 'smoke-persona').description), updated);
    console.log('The shipped persona editor adopted streamed text over loopback HTTP and reported a reasoning-only response without changing the saved revision.');
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}
