import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter, once} from 'node:events';
import {createServer} from 'node:http';
import {generateKeyPairSync, verify} from 'node:crypto';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createModelTransport} from '../electron/model-transport.js';

const sender=()=>Object.assign(new EventEmitter(),{isDestroyed:()=>false});
const request=(url,requestId='qa',other={})=>({method:'GET',url,requestId,...other});
const failure=code=>({ok:false,code});
async function listen(t,handle) {
  const server=createServer(handle);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{
    server.close();
    server.closeAllConnections();
  });
  return 'http://127.0.0.1:'+server.address().port;
}
const bytesOf=events=>Buffer.concat(events.filter(item=>item.type==='chunk').map(item=>item.bytes));
const checked=(t,fn)=>test(t,{timeout:10000},fn);
const unauthenticated='http://localhost:11434/v1/models';

checked('POST SSE forwards the first bytes before EOF and preserves split UTF-8 and keepalives',async t=>{
  const transport=createModelTransport(), owner=sender(), events=[];
  const body=JSON.stringify({model:'writer',stream:true,messages:[{role:'user',content:'你好'}]});
  const data=Buffer.from(': ready\r\n\r\ndata: {"delta":"雪🌊"}\r\n\r\ndata: [DONE]\n\n');
  const index=data.indexOf('🌊')+1;
  const first=Promise.withResolvers();
  let received,finish;
  const url=await listen(t,async(req,res)=>{
    let input='';
    req.setEncoding('utf8');
    for await (const chunk of req) input+=chunk;
    received=[req.method,req.url,req.headers.authorization,req.headers['x-fixture'],input];
    res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Set-Cookie':'private=fixture'});
    finish=()=>res.end(data.subarray(index));
    res.write(data.subarray(0,index));
  });
  const pending=transport.request(owner,request(url+'/chat?stream=1','sse',{
    method:'POST',body,headers:{Authorization:'Bearer synthetic-auth','X-Fixture':'hello','Content-Type':'application/json'},
  }),event=>{
    events.push(event);
    if (bytesOf(events).length===index) first.resolve();
  });
  await first.promise;
  assert.deepEqual(received,['POST','/chat?stream=1','Bearer synthetic-auth','hello',body]);
  assert.deepEqual(events[0],{type:'headers',status:200,statusText:'OK',headers:{'content-type':'text/event-stream; charset=utf-8'}});
  assert.ok(events[1].bytes instanceof Uint8Array);
  finish();
  assert.deepEqual(await pending,{ok:true});
  assert.deepEqual(bytesOf(events),data);
  assert.ok(events.length>=3);
  assert.deepEqual(owner.eventNames(),[]);
});

checked('plain GET and errors keep status, error body and media type without adding a token',async t=>{
  const transport=createModelTransport(), owner=sender();
  const received=[];
  const url=await listen(t,(req,res)=>{
    received.push([req.method,req.headers.authorization]);
    const status=Number(req.url.slice(1));
    res.writeHead(status,{'Content-Type':'application/json'});
    res.end(JSON.stringify(status===200?{data:[{id:'local'}]}:{error:{message:'fixture '+status}}));
  });
  for (const code of [200,204,401,403,404,429,503]) {
    const events=[];
    assert.deepEqual(await transport.request(owner,request(url+'/'+code),e=>events.push(e)),{ok:true});
    assert.equal(events[0].status,code);
    assert.equal(events[0].headers['content-type'],'application/json');
    if (code===204) assert.equal(events.length,1);
    else assert.deepEqual(JSON.parse(bytesOf(events)),code===200?{data:[{id:'local'}]}:{error:{message:'fixture '+code}});
  }
  assert.ok(received.every(([method,key])=>method==='GET' && key===undefined));
});

checked('a redirect cannot forward a bearer, API key or prompt to another origin',async t=>{
  let leaked=0;
  const target=await listen(t,(_req,res)=>{leaked++;res.end();});
  const url=await listen(t,(req,res)=>{
    req.resume();
    res.writeHead(Number(req.url.slice(1)),{Location:target+'/private'});
    res.end();
  });
  const transport=createModelTransport(), owner=sender();
  for (const status of [301,302,303,307,308]) {
    const payload=request(url+'/'+status,'redirect',{method:'POST',body:'private input',
      headers:{authorization:'Bearer qa','api-key':'fixture','x-goog-api-key':'fixture'}});
    const events=[];
    assert.deepEqual(await transport.request(owner,payload,e=>events.push(e)),failure('redirect'));
    assert.equal(events.length,0);
  }
  assert.equal(leaked,0);
});

checked('invalid URLs, duplicate headers, framing overrides and non-model methods are rejected before fetch',async()=>{
  let calls=0;
  const transport=createModelTransport({fetchImpl:async()=>{calls++;throw Error('synthetic-secret');}}), owner=sender();
  const send=()=>assert.fail('unexpected event');
  for (const url of ['file:///tmp/qa','ftp://invalid','https:/missing','https://a:b@host','https://x/abc\n',
    'javascript:void(0)','http://','http:///example.org','http://host\\path','data:text/html,example']) {
    assert.deepEqual(await transport.request(owner,request(url),send),failure('invalid-url'));
  }
  for (const extra of [{method:'DELETE'},{method:'PUT'},{body:'get-body'},{method:'POST',body:{}},{requestId:'bad/id'}]) {
    assert.deepEqual(await transport.request(owner,request(unauthenticated,'qa',extra),send),failure('invalid-url'));
  }
  for (const headers of [{Host:'example'},{'Content-Length':'10'},{'transfer-encoding':'chunked'},
      {'PROXY-Authorization':'private'},{Cookie:'cookie'},{'Invalid Name':'value'},{'X-Test':'a\r\nInjected: true'},
      {'X-Test':'a','x-test':'b'},{'X-Test':1},{Authorization:'Bearer\nunsafe'},['no']]) {
    assert.deepEqual(await transport.request(owner,request(unauthenticated,'qa',{headers}),send),failure('invalid-header'));
  }
  assert.equal(calls,0);
  assert.deepEqual(await transport.request(owner,request(unauthenticated),send),failure('network'));
  assert.equal(calls,1);
});

checked('cancellation is isolated by owner and request ID, including mid-stream and owner shutdown',async t=>{
  const transport=createModelTransport(), a=sender(), b=sender(), peers=new Map();
  const url=await listen(t,(req,res)=>{
    peers.set(req.url,once(res,'close'));
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    res.write('data: started\n\n');
  });
  function active(owner,id,path) {
    const ready=Promise.withResolvers();
    const events=[];
    const promise=transport.request(owner,request(url+path,id),event=>{
      events.push(event);
      if (event.type==='chunk') ready.resolve();
    });
    return {ready:ready.promise,promise,events};
  }
  const one=active(a,'shared','/a'), two=active(b,'shared','/b'), sibling=active(a,'other','/sibling');
  await Promise.all([one.ready,two.ready,sibling.ready]);
  assert.deepEqual(await transport.request(a,request(url,'shared'),()=>{}),failure('busy'));
  transport.cancel(a,'shared');
  assert.deepEqual(await one.promise,failure('cancelled'));
  await peers.get('/a');
  assert.equal(bytesOf(one.events).toString(),'data: started\n\n');
  assert.deepEqual(await transport.request(b,request(url,'shared'),()=>{}),failure('busy'));
  a.emit('did-start-navigation',{isMainFrame:true,isSameDocument:true});
  a.emit('did-start-navigation',{isMainFrame:false,isSameDocument:false});
  assert.deepEqual(await transport.request(a,request(url,'other'),()=>{}),failure('busy'));
  a.emit('did-start-navigation',{isMainFrame:true,isSameDocument:false});
  b.emit('destroyed');
  assert.deepEqual(await sibling.promise,failure('cancelled'));
  assert.deepEqual(await two.promise,failure('cancelled'));
  await Promise.all(peers.values());
  assert.deepEqual(a.eventNames(),[]);
  assert.deepEqual(b.eventNames(),[]);
});

checked('window destruction cancels all waits before response headers and stale sends never escape',async()=>{
  const owner=sender(), signals=[];
  const transport=createModelTransport({fetchImpl:async(_url,{signal})=>{
    signals.push(signal);
    await once(signal,'abort');
    return Response.json({data:[]});
  }});
  const sent=[];
  const promises=['1','2','3'].map(id=>transport.request(owner,request(unauthenticated,id),x=>sent.push(x)));
  transport.close(owner);
  assert.deepEqual(await Promise.all(promises),promises.map(()=>failure('cancelled')));
  assert.equal(signals.length,3);
  assert.ok(signals.every(signal=>signal.aborted));
  assert.equal(sent.length,0);
  assert.deepEqual(owner.eventNames(),[]);
});

const endpoint='https://oauth2.googleapis.com/token';
const keyPair=()=>generateKeyPairSync('rsa',{modulusLength:2048,
  privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}});
const keys=keyPair();
const serviceAccount={
  type:'service_account',project_id:'fixture-project',client_email:'fixture@fixture-project.iam.gserviceaccount.com',
  private_key_id:'key-1',private_key:keys.privateKey,token_uri:endpoint,
};
const payload=(patch={},requestId='job')=>({requestId,serviceAccount:JSON.stringify({...serviceAccount,...patch})});
const ok=value=>Response.json({access_token:value,expires_in:3600,token_type:'Bearer'});

checked('Vertex exchanges signed RS256 assertions only at Google and renews early with key rotation protection',async()=>{
  const owner=sender(), calls=[];
  let now=1800000000123;
  const transport=createModelTransport({now:()=>now,fetchImpl:async(url,init)=>{
    calls.push({url,init});
    return ok('synthetic-'+calls.length);
  }});
  const get=patch=>transport.vertexAccessToken(owner,payload(patch));
  const first=await get();
  assert.deepEqual(first,{ok:true,projectId:serviceAccount.project_id,accessToken:'synthetic-1',expiresAt:now+3600000});
  assert.equal(calls.length,1);
  const {url,init}=calls[0];
  assert.equal(url,endpoint);
  assert.equal(init.redirect,'manual');
  assert.equal(init.credentials,'omit');
  assert.equal(init.method,'POST');
  assert.equal(init.headers['Content-Type'],'application/x-www-form-urlencoded');
  assert.ok(!init.body.toString().includes('PRIVATE'));
  assert.equal(init.body.get('grant_type'),'urn:ietf:params:oauth:grant-type:jwt-bearer');
  const [header,claims,signature]=init.body.get('assertion').split('.');
  const decode=b64=>JSON.parse(Buffer.from(b64,'base64url'));
  assert.deepEqual(decode(header),{alg:'RS256',typ:'JWT',kid:'key-1'});
  assert.deepEqual(decode(claims),{iss:serviceAccount.client_email,scope:'https://www.googleapis.com/auth/cloud-platform',
    aud:endpoint,iat:1800000000,exp:1800003600});
  assert.ok(verify('RSA-SHA256',Buffer.from(header+'.'+claims),keys.publicKey,Buffer.from(signature,'base64url')));
  now+=3539000;
  assert.deepEqual(await get({token_uri:undefined}),first);
  assert.equal(calls.length,1);
  now+=1000;
  assert.equal((await get()).accessToken,'synthetic-2');
  now+=3600001;
  assert.equal((await get()).accessToken,'synthetic-3');
  assert.equal((await get({private_key_id:'key-2'})).accessToken,'synthetic-4');
  assert.equal((await get({client_email:'other@example.invalid'})).accessToken,'synthetic-5');
  assert.equal((await get({private_key:keyPair().privateKey})).accessToken,'synthetic-6');
  assert.equal((await get({private_key_id:undefined})).accessToken,'synthetic-7');
  transport.close(owner);
  assert.equal((await get()).accessToken,'synthetic-8');
});

checked('Vertex refuses SSRF, malformed accounts, non-RSA keys and invalid PEM before OAuth, even after a cache hit',async()=>{
  const owner=sender();
  let calls=0;
  const transport=createModelTransport({fetchImpl:async()=>{calls++;return ok('synthetic');}});
  const issue=input=>transport.vertexAccessToken(owner,input);
  assert.ok((await issue(payload())).ok);
  const ec=generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({type:'pkcs8',format:'pem'});
  for (const input of [
    {requestId:'job',serviceAccount:'{broken'},{requestId:'job',serviceAccount:serviceAccount},
    payload({type:'authorized_user'}),payload({project_id:'../not-valid'}),payload({project_id:''}),
    payload({client_email:'not an email'}),payload({private_key_id:'injected\r\n'}),
    payload({private_key:'-----BEGIN PRIVATE KEY-----\ninvalid\n-----END PRIVATE KEY-----'}),payload({private_key:ec}),
    ...['http://127.0.0.1:8080/token','http://169.254.169.254/','https://oauth2.googleapis.com/token?x',
      'https://oauth2.googleapis.com@other.invalid/token','https://oauth2.googleapis.com.other.invalid/token',
      'https://oauth2.googleapis.com/other','file:///private','',null,[]].map(token_uri=>payload({token_uri})),
  ]) assert.deepEqual(await issue(input),failure('invalid-service-account'));
  assert.equal(calls,1);
});

checked('failed OAuth and redirect responses never expose diagnostics, JWT or private keys',async()=>{
  const owner=sender();
  for (const [code,result] of [
    ['redirect',()=>Response.redirect('https://other.invalid/token',307)],
    ['auth-failed',()=>Response.json({error_description:'private-fixture'},{status:401})],
    ['auth-failed',()=>Response.json({access_token:'unsafe\nheader',expires_in:3600})],
    ['auth-failed',()=>Response.json({access_token:'fixture',expires_in:0})],
    ['auth-failed',()=>new Response('invalid-json')],
    ['network',()=>{throw Error('private-fixture');}],
  ]) {
    let attempts=0;
    const transport=createModelTransport({fetchImpl:async()=>{attempts++;return result();}});
    assert.deepEqual(await transport.vertexAccessToken(owner,payload()),failure(code));
    assert.equal(attempts,1);
  }
});

checked('concurrent token requests share work and cancel only when the last waiter leaves',async()=>{
  const owner=sender(), hold=Promise.withResolvers(), fetches=[];
  const transport=createModelTransport({fetchImpl:async(_url,{signal})=>{
    fetches.push(signal);
    await Promise.race([hold.promise,once(signal,'abort')]);
    signal.throwIfAborted();
    return ok('synthetic-shared');
  }});
  const a=transport.vertexAccessToken(owner,payload({},'a')), b=transport.vertexAccessToken(owner,payload({},'b'));
  transport.cancel(owner,'a');
  assert.deepEqual(await a,failure('cancelled'));
  assert.equal(fetches.length,1);
  assert.equal(fetches[0].aborted,false);
  const c=transport.vertexAccessToken(owner,payload({private_key_id:'other'},'c'));
  transport.cancel(owner,'c');
  assert.deepEqual(await c,failure('cancelled'));
  assert.equal(fetches[1].aborted,true);
  hold.resolve();
  assert.equal((await b).accessToken,'synthetic-shared');
  assert.equal((await transport.vertexAccessToken(owner,payload({},'a'))).accessToken,'synthetic-shared');
  assert.equal(fetches.length,2);
  const blocked=createModelTransport({tokenTimeoutMs:20,fetchImpl:async(_url,{signal})=>{
    await once(signal,'abort');
    signal.throwIfAborted();
  }});
  assert.deepEqual(await blocked.vertexAccessToken(owner,payload()),failure('timeout'));
});

checked('preload delivers late chunks to their own callbacks and exposes no Electron event or general IPC',async()=>{
  let bridge;
  const ipcRenderer=new EventEmitter(), calls=[];
  const done=Promise.withResolvers();
  ipcRenderer.invoke=async(channel,input)=>{
    calls.push([channel,input]);
    if (channel==='model-transport:request') {
      queueMicrotask(()=>done.resolve());
      return {ok:true,sent:2};
    }
    return {ok:true};
  };
  const require=name=>{
    assert.equal(name,'electron');
    return {ipcRenderer,contextBridge:{exposeInMainWorld:(_name,api)=>{bridge=api;}}};
  };
  vm.runInNewContext(readFileSync(new URL('../electron/preload.js',import.meta.url),'utf8'),{require});
  const events=[], raw={sender:'sensitive'};
  const input=request(unauthenticated,'qa');
  const result=bridge.modelRequest(input,(...args)=>events.push(args));
  await done.promise;
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal((await bridge.modelRequest(input,()=>{})).code,'busy');
  const emit=(id,event)=>ipcRenderer.emit('model-transport:event',raw,id,event);
  const first={type:'headers',status:200,headers:{}}, second={type:'chunk',bytes:new Uint8Array([1])};
  emit('other',second);
  emit('qa',first);
  emit('qa',second);
  assert.equal((await result).ok,true);
  emit('qa',second);
  assert.deepEqual(events,[[first],[second]]);
  assert.equal(bridge.invoke,undefined);
  await bridge.cancelModelRequest('qa');
  await bridge.vertexAccessToken({requestId:'qa',serviceAccount:'synthetic'});
  assert.deepEqual(calls.map(([channel])=>channel),['model-transport:request','model-transport:cancel','model-transport:vertex']);
});
