// Minimal Chrome DevTools client shared by the packaged and native integration suites.
import { createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';

export async function until(check, description, timeout = 30000) {
  const end = Date.now()+timeout;
  do {
    try {
      const result = await check();
      if (result) return result;
    } catch(error) {
      // Chromium can expose a target before the first document's execution context exists.
      if(!/Cannot find (?:default execution context|context with specified id)|Execution context was destroyed/i.test(error.message))throw error;
    }
    await sleep(120);
  } while (Date.now()<end);
  throw new Error('Timed out waiting for '+description);
}

export async function debugPort() {
  const server = createServer();
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const port = server.address().port;
  await new Promise(resolve=>server.close(resolve));
  return port;
}

export async function client(url, downloads) {
  const socket = new WebSocket(url), pending = new Map(), exceptions = [];
  let sequence = 0;
  socket.addEventListener('message', event => {
    const packet = JSON.parse(event.data);
    if (packet.method) downloads?.event(packet.method,packet.params);
    if (packet.method === 'Runtime.exceptionThrown') {
      exceptions.push(packet.params.exceptionDetails.exception?.description || packet.params.exceptionDetails.text);
    }
    const request = pending.get(packet.id);
    if (!request) return;
    pending.delete(packet.id);
    clearTimeout(request.timer);
    if (packet.error) request.reject(new Error(packet.error.message)); else request.resolve(packet.result);
  });
  socket.addEventListener('close', () => {
    downloads?.close();
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(new Error('The application closed the debug connection'));
    }
    pending.clear();
  });
  await Promise.race([
    new Promise((resolve,reject)=>{
      socket.addEventListener('open',resolve,{once:true});
      socket.addEventListener('error',()=>reject(new Error('Could not connect to the packaged app')),{once:true});
    }),
    sleep(5000,undefined,{ref:false}).then(()=>{throw new Error('Debug connection timed out');}),
  ]);
  function send(method,params={}) {
    return new Promise((resolve,reject) => {
      const id = ++sequence;
      const timer = setTimeout(()=>{pending.delete(id);reject(new Error('No reply to '+method));},10000);
      pending.set(id,{resolve,reject,timer});
      socket.send(JSON.stringify({id,method,params}));
    });
  }
  async function evaluate(fn,...args) {
    const expression='('+fn.toString()+')(...'+JSON.stringify(args)+')';
    const response=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
    return response.result?.value;
  }
  await send('Runtime.enable');
  return {socket,send,evaluate,exceptions};
}
