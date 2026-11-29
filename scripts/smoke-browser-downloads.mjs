import path from 'node:path';

// Chromium's allowAndName mode writes each download under its protocol GUID.
// A fixture can request its bytes either before or after the browser events.
export function browserDownloads(directory, timeoutMs = 30000) {
  const announced = new Map(), waiting = new Map(), byGuid = new Map();
  let closed = false;

  function claim(filename, available, unmatched) {
    const queue = available.get(filename);
    if (queue?.length) return queue.shift();
    const transfer = Promise.withResolvers();
    if (!unmatched.has(filename)) unmatched.set(filename, []);
    unmatched.get(filename).push(transfer);
    return transfer;
  }

  function event(method, params) {
    if (closed) return;
    if (method === 'Browser.downloadWillBegin') {
      const transfer = claim(params.suggestedFilename, waiting, announced);
      byGuid.set(params.guid, transfer);
    } else if (method === 'Browser.downloadProgress' && params.state !== 'inProgress') {
      const transfer = byGuid.get(params.guid);
      if (!transfer) return;
      byGuid.delete(params.guid);
      // Resolve even canceled transfers. Their consumer may arrive later.
      transfer.resolve({guid:params.guid, state:params.state});
    }
  }

  function close() {
    closed = true;
    for (const queue of waiting.values()) for (const transfer of queue) transfer.resolve({state:'disconnected'});
    for (const transfer of byGuid.values()) transfer.resolve({state:'disconnected'});
    byGuid.clear(); waiting.clear(); announced.clear();
  }

  async function nextPath(filename) {
    if (closed) throw new Error('Download connection closed before receiving '+filename);
    const transfer = claim(filename, announced, waiting);
    let timer;
    try {
      const result = await Promise.race([transfer.promise, new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Timed out waiting for the completed browser download '+filename)), timeoutMs);
      })]);
      if (result.state !== 'completed') throw new Error('Browser download '+result.state+': '+filename);
      return path.join(directory, result.guid);
    } finally {
      clearTimeout(timer);
      const queue = waiting.get(filename);
      const index = queue?.indexOf(transfer) ?? -1;
      if (index >= 0) queue.splice(index, 1);
    }
  }

  return {event, close, nextPath};
}
