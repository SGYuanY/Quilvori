/* Model traffic is independent of Chromium sessions, cookies and CORS. */
'use strict';
const crypto=require('node:crypto');
const {validateHeaderName}=require('node:http');
const {createDownloader}=require('./remote-import');
const imageLimit=32*1024*1024;

const TOKEN_URL='https://oauth2.googleapis.com/token';
const SCOPE='https://www.googleapis.com/auth/cloud-platform';
const blockedHeaders=new Set([
  'host','content-length','connection','transfer-encoding','accept-encoding','upgrade','keep-alive',
  'te','trailer','expect','cookie','cookie2','set-cookie','origin','referer','via','forwarded',
  'constructor','__proto__','prototype','x-http-method-override','x-method-override',
]);
const record=value=>value!==null && typeof value==='object' && !Array.isArray(value);
const matches=(value,pattern)=>typeof value==='string' && pattern.test(value);
const failure=code=>({ok:false,code});
class TransportError extends Error {}
function fail(code) { throw new TransportError(code); }
function requestOptions(payload,signal) {
  const {url,method,headers={},body}=payload;
  if (!matches(url,/^https?:\/\/[^/\\\s]/i) || url.length>8192 || /[\u0000-\u001f\u007f\\]/.test(url)) fail('invalid-url');
  let target;
  try { target=new URL(url); } catch { fail('invalid-url'); }
  const multipart=payload.imageRequest===true && body instanceof Uint8Array && body.length<=imageLimit;
  if (!['http:','https:'].includes(target.protocol) || !target.hostname || target.username || target.password ||
      !['GET','POST'].includes(method) || (body!==undefined && (method!=='POST' || typeof body!=='string' && !multipart))) fail('invalid-url');

  // Auth headers are built by the adapter. Never let a renderer override framing,
  // the host, proxy routing or the browser's ambient credentials.
  if (!record(headers) || Object.keys(headers).length>48) fail('invalid-header');
  const checked=Object.create(null);
  let size=0;
  for (const [name,value] of Object.entries(headers)) {
    const lower=name.toLowerCase();
    try { validateHeaderName(name); } catch { fail('invalid-header'); }
    if (name.length>128 || blockedHeaders.has(lower) || /^(?:sec-|proxy-|x-forwarded-)/.test(lower) ||
        Object.hasOwn(checked,lower) || typeof value!=='string' || /[^\x20-\x7e]/.test(value) ||
        value.length>8192 || (size+=name.length+value.length)>49152) fail('invalid-header');
    checked[lower]=value;
  }
  if (multipart && !/^multipart\/form-data;\s*boundary=[\w-]{1,70}$/i.test(checked['content-type'])) fail('invalid-header');
  return [target.href,{method,headers:checked,body,signal,credentials:'omit',redirect:'manual'}];
}
async function checkRedirect(response) {
  if ([301,302,303,307,308].includes(response.status) || response.type==='opaqueredirect') {
    await response.body?.cancel().catch(()=>{});
    fail('redirect');
  }
}

// Date.parse alone accepts arbitrary local dates and normalizes impossible days.
// Round-trip HTTP dates before forwarding anything from this header over IPC.
function validRetryAfter(value) {
  if (typeof value!=='string' || !value || value.length>64) return false;
  if (/^\d+$/.test(value)) return true;
  if (value.length!==29) return false;
  const date=new Date(value);
  return Number.isFinite(date.getTime()) && date.toUTCString()===value;
}

function serviceAccount(json) {
  try {
    if (typeof json!=='string' || json.length>65536) throw Error();
    const {type,client_email:email,private_key:key,private_key_id:kid,project_id:projectId,token_uri:uri}=JSON.parse(json);
    if ((type!==undefined && type!=='service_account') || (uri!==undefined && uri!==TOKEN_URL) ||
        !matches(email,/^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/) || email.length>320 ||
        !matches(projectId,/^[A-Za-z0-9][A-Za-z0-9._-]{0,126}$/) ||
        (kid!==undefined && !matches(kid,/^[A-Za-z0-9._-]{1,256}$/)) ||
        typeof key!=='string' || !/^-----BEGIN (RSA )?PRIVATE KEY-----\s+[A-Za-z0-9+/=\s]+-----END \1PRIVATE KEY-----$/.test(key.trim())) throw Error();
    const privateKey=crypto.createPrivateKey(key);
    if (privateKey.asymmetricKeyType!=='rsa') throw Error();
    // An imported file can omit the key ID or reuse it after rotation. Verify
    // the actual key on every hit without retaining private key material.
    const publicKey=crypto.createPublicKey(privateKey).export({format:'der',type:'spki'});
    const fingerprint=crypto.createHash('sha256').update(publicKey).digest('hex');
    return {projectId,email,kid,privateKey,cacheKey:JSON.stringify([email,kid,projectId,fingerprint])};
  } catch { fail('invalid-service-account'); }
}
function assertion({email,kid,privateKey},now) {
  const encode=data=>Buffer.from(JSON.stringify(data)).toString('base64url');
  const iat=Math.floor(now/1000);
  const head=encode({alg:'RS256',typ:'JWT',kid});
  const claims=encode({iss:email,aud:TOKEN_URL,scope:SCOPE,iat,exp:iat+3600});
  const unsigned=head+'.'+claims;
  const signature=crypto.createSign('RSA-SHA256').update(unsigned).sign(privateKey,'base64url');
  return unsigned+'.'+signature;
}
async function exchange(account,fetchImpl,now,signal) {
  const issued=now();
  const body=new URLSearchParams({
    grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion:assertion(account,issued),
  });
  // The service-account file never selects the destination, even after a redirect.
  const response=await fetchImpl(TOKEN_URL,{method:'POST',body,signal,credentials:'omit',redirect:'manual',
    headers:{'Content-Type':'application/x-www-form-urlencoded'}});
  await checkRedirect(response);
  if (!response.ok) {
    await response.body?.cancel().catch(()=>{});
    fail([400,401,403].includes(response.status)?'auth-failed':'network');
  }
  const token=await response.json().catch(()=>null);
  if (!matches(token?.access_token,/^[\x21-\x7e]{1,8192}$/) || !Number.isSafeInteger(token.expires_in) ||
      token.expires_in<=0 || (token.token_type!==undefined && !matches(token.token_type,/^Bearer$/i))) fail('auth-failed');
  const expiresAt=issued+Math.min(3600,token.expires_in)*1000;
  if (expiresAt<=now()) fail('auth-failed');
  return {ok:true,accessToken:token.access_token,projectId:account.projectId,expiresAt};
}
function createTokenCache(fetchImpl,now,timeoutMs) {
  const tokens=new Map(), pending=new Map();
  return async function token(json,signal) {
    const account=serviceAccount(json), key=account.cacheKey;
    for (const [id,value] of tokens) if (value.expiresAt<=now()+60000) tokens.delete(id);
    if (tokens.has(key)) return {...tokens.get(key)};
    let job=pending.get(key);
    if (!job) {
      const controller=new AbortController();
      job={controller,users:0};
      const timer=setTimeout(()=>controller.abort(new TransportError('timeout')),timeoutMs);
      job.promise=exchange(account,fetchImpl,now,controller.signal).then(value=>{
        controller.signal.throwIfAborted();
        if (tokens.size>=32) tokens.delete(tokens.keys().next().value);
        tokens.set(key,value);
        return value;
      }).catch(error=>{
        controller.signal.throwIfAborted();
        throw error;
      }).finally(()=>{
        clearTimeout(timer);
        if (pending.get(key)===job) pending.delete(key);
      });
      pending.set(key,job);
    }
    // Share the exchange, but each caller can independently abort its own wait.
    job.users++;
    let aborted;
    const cancelled=new Promise((_,reject)=>{
      aborted=()=>reject(signal.reason);
      signal.addEventListener('abort',aborted,{once:true});
    });
    try { return {...await Promise.race([job.promise,cancelled])}; }
    finally {
      signal.removeEventListener('abort',aborted);
      if (!--job.users && pending.get(key)===job) {
        pending.delete(key);
        job.controller.abort();
      }
    }
  };
}

function createModelTransport({fetchImpl=globalThis.fetch,now=Date.now,tokenTimeoutMs=20000,downloadImage=createDownloader({image:true})}={}) {
  const owners=new WeakMap(), caches=new WeakMap();
  function track(owner) {
    if (owners.has(owner)) return owners.get(owner);
    const requests=new Map();
    const close=()=>{
      caches.delete(owner);
      for (const controller of requests.values()) controller.abort();
    };
    const navigate=event=>{ if (event.isMainFrame && !event.isSameDocument) close(); };
    function detach() {
      owner.removeListener('destroyed',close);
      owner.removeListener('render-process-gone',close);
      owner.removeListener('did-start-navigation',navigate);
      owners.delete(owner);
    }
    owner.once('destroyed',close);
    owner.once('render-process-gone',close);
    owner.on('did-start-navigation',navigate);
    const state={requests,detach,close};
    owners.set(owner,state);
    return state;
  }
  async function run(owner,payload,action) {
    const id=payload?.requestId;
    if (!matches(id,/^[a-zA-Z0-9_-]{1,96}$/)) return failure('invalid-url');
    if (owner.isDestroyed()) return failure('cancelled');
    const {requests,detach}=track(owner);
    if (requests.size>=16 || requests.has(id)) return failure('busy');
    const controller=new AbortController(), {signal}=controller;
    requests.set(id,controller);
    try {
      const result=await action(signal);
      signal.throwIfAborted();
      return result;
    } catch (error) {
      if (signal.aborted) return failure('cancelled');
      controller.abort();
      if (error instanceof TransportError) return failure(error.message);
      return failure(error?.name==='TimeoutError' || /TIMEOUT|ETIMEDOUT/.test(error?.cause?.code)?'timeout':'network');
    } finally {
      requests.delete(id);
      if (!requests.size) detach();
    }
  }
  function request(owner,payload,send) {
    return run(owner,payload,async signal=>{
      const options=requestOptions(payload,signal);
      if (payload.imageDownload===true) {
        // A provider-selected URL never inherits request headers, cookies or auth.
        // Resolve and pin all DNS answers in the main process, with no redirects.
        if (payload.method!=='GET') fail('invalid-url');
        const result=await downloadImage(options[0],{signal}).catch(error=>{
          if (['redirect','too-large','timeout','private-url','invalid-url','https-required'].includes(error.code)) fail(error.code);
          fail('network');
        });
        signal.throwIfAborted();
        send({type:'headers',status:200,statusText:'OK',headers:{'content-type':result.contentType}});
        send({type:'chunk',bytes:result.bytes});
        return {ok:true};
      }
      const response=await fetchImpl(...options);
      signal.throwIfAborted();
      await checkRedirect(response);
      if (payload.imageRequest===true && Number(response.headers.get('content-length'))>imageLimit) {
        await response.body?.cancel().catch(()=>{});
        fail('too-large');
      }
      // The client decodes UTF-8 across chunk boundaries, including on non-2xx responses.
      const headers={'content-type':response.headers.get('content-type') || ''};
      const retryAfter=response.headers.get('retry-after');
      if (validRetryAfter(retryAfter)) headers['retry-after']=retryAfter;
      send({type:'headers',status:response.status,statusText:response.statusText,headers});
      let received=0;
      if (response.body) for await (const bytes of response.body) {
        signal.throwIfAborted();
        if (payload.imageRequest===true && (received+=bytes.byteLength)>imageLimit) fail('too-large');
        if (bytes.byteLength) send({type:'chunk',bytes:new Uint8Array(bytes)});
      }
      return {ok:true};
    });
  }
  function vertexAccessToken(owner,payload) {
    return run(owner,payload,signal=>{
      if (!caches.has(owner)) caches.set(owner,createTokenCache(fetchImpl,now,tokenTimeoutMs));
      return caches.get(owner)(payload.serviceAccount,signal);
    });
  }
  function cancel(owner,id) { owners.get(owner)?.requests.get(id)?.abort(); }
  function close(owner) { owners.get(owner)?.close(); caches.delete(owner); }
  return {request,vertexAccessToken,cancel,close};
}
module.exports={createModelTransport};
