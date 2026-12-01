// Measure the normal Backup-page download against a synthetic, isolated IndexedDB profile.
// Use --app <extracted release directory> to repeat the same test on an earlier version.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,open,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const require=createRequire(import.meta.url),script=fileURLToPath(import.meta.url);
const root=path.dirname(path.dirname(script));
const option=process.argv.indexOf('--app');
const tested=await realpath(option<0 ? root : process.argv[option+1]);
const samples=3;
const size={cards:240,books:64,entriesPerBook:36,portraits:96,width:256,chats:96,messagesPerChat:80,drafts:32,snapshots:128,records:16};

async function seed(size){
  const rows=(count,make)=>Array.from({length:count},(_,i)=>make(i));
  const prose='A pilot counts the lamps in the synthetic harbor log. ';
  const lib=TAStore.emptyLibrary();
  lib.meta.name='Backup benchmark';
  lib.characters=rows(size.cards,i=>({id:'c'+i,name:'Pilot '+i,description:prose.repeat(12),avatarAssetId:'a'+i%size.portraits,embeddedBookId:'b'+i%size.books}));
  lib.worldBooks=rows(size.books,i=>({id:'b'+i,name:'Atlas '+i,entries:rows(size.entriesPerBook,j=>({
    id:j,stUid:j,comment:'Berth '+j,keys:['berth '+j],content:prose.repeat(12)+j,enabled:true,
  }))}));
  lib.chats=rows(size.chats,i=>({id:'log'+i,name:'Log '+i,messages:rows(size.messagesPerChat,j=>({name:'Pilot',is_user:false,mes:prose.repeat(14)+j}))}));
  const canvas=document.createElement('canvas');canvas.width=canvas.height=size.width;
  const context=canvas.getContext('2d');
  lib.assets=rows(size.portraits,i=>{
    const image=context.createImageData(size.width,size.width);let state=i+1;
    for(let j=0;j<image.data.length;j+=4){
      state=(Math.imul(state,1664525)+1013904223)>>>0;
      image.data[j]=state>>>24;image.data[j+1]=(state>>>16)&255;image.data[j+2]=(state>>>8)&255;image.data[j+3]=255;
    }
    context.putImageData(image,0,0);
    return {id:'a'+i,name:'Portrait '+i,kind:'avatar',mime:'image/png',dataUrl:canvas.toDataURL('image/png')};
  });
  lib.settings.folderImports={'private-benchmark-path':{kind:'characters'}};
  const state={
    versions:rows(size.snapshots,i=>({kind:'worldBooks',id:'b'+i%size.books,time:1000+i,reason:'Revision',value:lib.worldBooks[i%size.books]})),
    drafts:rows(size.drafts,i=>{const work={id:'draft'+i,name:'Draft '+i,description:prose.repeat(56)};
      return {time:2000+i,plan:{id:'plan'+i,batchId:'batch'+i,task:'create:character',result:{character:work},
        operations:[{key:'op'+i,kind:'add',path:['characters'],value:work}]}};}),
    records:rows(size.records,i=>({id:'response'+i,task:'create:character',startedAt:new Date(Date.UTC(2025,0,i+1)).toISOString(),output:prose.repeat(92)})),
    limits:[{kind:'worldBooks',id:'b0',keep:9}],
  };
  const baseline=await TALibraryDB.replacementGuard();
  await TAUI.commitLibrary(TAStore.verify(lib),[],false,null,{transfer:TAWorkBackup.transfer(baseline,TAWorkBackup.normalize(state),'replace')});
}

function beginSampling(){
  const stats={stages:{},events:0,maxGapMs:0};
  for(const [object,key] of [[TALibraryDB,'workingState'],[TAFormats,'backupOf'],[TAFormats,'backupBlob'],[TAUI,'downloadJson']]){
    const original=object[key];
    if(!original)continue;
    object[key]=function(...args){
      const start=performance.now(),result=original.apply(this,args);
      const end=()=>{stats.stages[key]=performance.now()-start;};
      if(result && typeof result.then==='function')return result.finally(end);
      end();return result;
    };
  }
  let previous=performance.now();
  const tick=()=>{const now=performance.now();stats.maxGapMs=Math.max(stats.maxGapMs,now-previous);stats.events++;previous=now;};
  const timer=setInterval(tick,8);
  window.finishBackupBenchmark=()=>{clearInterval(timer);tick();return stats;};
  document.querySelector('#save-backup').click();
}

if(process.versions.electron){
  const {app}=require('electron');
  const suite=require('../test/desktop-fixture.cjs'),{waitForWorkbench}=require('../test/desktop-readiness.cjs');
  const profile=process.env.QUILVORI_TEST_PROFILE,phase=process.env.QUILVORI_BACKUP_BENCHMARK_PHASE;
  suite('backup-benchmark',async({win,run})=>{
    win.setSkipTaskbar(true);win.setOpacity(0);win.showInactive();
    await win.loadFile(path.join(tested,'backup.html'));await waitForWorkbench(run,'backup');
    if(phase==='seed'){
      await run(seed,size);
      await writeFile(path.join(profile,'runtime.json'),JSON.stringify({electron:process.versions.electron,chromium:process.versions.chrome}));
      return;
    }
    win.webContents.debugger.attach('1.3');
    try{await win.webContents.debugger.sendCommand('HeapProfiler.collectGarbage');}finally{win.webContents.debugger.detach();}
    await delay(200);
    const rendererId=win.webContents.getOSProcessId();
    const memory=()=>app.getAppMetrics().find(row=>row.pid===rendererId).memory.workingSetSize/1024;
    const before=memory();let peak=before,sampleCount=0;
    const sample=()=>{peak=Math.max(peak,memory());sampleCount++;};
    const timer=setInterval(sample,12);
    const dest=path.join(profile,'download.json');
    const downloaded=new Promise((resolve,reject)=>{
      win.webContents.session.once('will-download',(_,item)=>{
        item.setSavePath(dest);
        item.once('done',(_,state)=>state==='completed'?resolve():reject(Error('Download '+state)));
      });
    });
    const started=performance.now();let timeout,elapsed,stats;
    try{
      await run(beginSampling);
      await Promise.race([downloaded,new Promise((_,fail)=>{timeout=setTimeout(()=>fail(Error('Backup download timed out.')),60000);})]);
      elapsed=performance.now()-started;sample();
      stats=await run(()=>window.finishBackupBenchmark());
    }finally{clearInterval(timer);clearTimeout(timeout);}
    const bytes=await readFile(dest),saved=JSON.parse(bytes);
    const states=saved.workState;
    assert.deepEqual([saved.library.characters.length,saved.library.worldBooks.length,saved.library.assets.length,saved.library.chats.length,
      states.drafts.length,states.versions.length,states.records.length,states.limits.length],
      [size.cards,size.books,size.portraits,size.chats,size.drafts,size.snapshots,size.records,1]);
    assert.equal(saved.library.settings.folderImports,undefined);
    // Compare every decoded field against the same edition's storage read and portable format.
    saved.exportedAt='';
    const actual=createHash('sha256').update(JSON.stringify(saved)).digest('hex');
    const expected=await run(async()=>{
      const snap=await TALibraryDB.workingState(true);
      const packet=TAFormats.backupOf(snap.library,snap.state,snap.syncHints);packet.exportedAt='';
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(packet)));
      return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
    });
    assert.equal(actual,expected);
    const round=x=>Math.round(x*10)/10;
    await writeFile(path.join(profile,phase+'.json'),JSON.stringify({bytes:bytes.length,downloadMs:round(elapsed),
      rendererBeforeMiB:round(before),rendererPeakMiB:round(peak),deltaMiB:round(peak-before),memorySamples:sampleCount,
      longestHeartbeatGapMs:round(stats.maxGapMs),heartbeats:stats.events,stagesMs:Object.fromEntries(Object.entries(stats.stages).map(([k,v])=>[k,round(v)]))}));
  });
}else{
  const profile=await mkdtemp(path.join(os.tmpdir(),'quilvori-ui-backup-benchmark-'));
  try{
    const measurements=[];
    for(const phase of ['seed',...Array.from({length:samples},(_,i)=>'sample-'+(i+1))]){
      const env={...process.env,QUILVORI_TEST_PROFILE:profile,QUILVORI_BACKUP_BENCHMARK_PHASE:phase};
      delete env.ELECTRON_RUN_AS_NODE;
      const log=await open(path.join(profile,phase+'.log'),'w');let code;
      try{
        code=await new Promise((ok,fail)=>{
          const child=spawn(require('electron'),['--user-data-dir='+profile,'--disable-gpu',script,'--app',tested],
            {env,windowsHide:true,stdio:['ignore',log.fd,log.fd]});
          child.on('error',fail);child.on('exit',status=>ok(status??1));
        });
      }finally{await log.close();}
      if(code)throw Error(await readFile(path.join(profile,phase+'.log'),'utf8'));
      if(phase!=='seed')measurements.push(JSON.parse(await readFile(path.join(profile,phase+'.json'),'utf8')));
    }
    const medians={};
    for(const field of ['downloadMs','rendererPeakMiB','deltaMiB','longestHeartbeatGapMs']){
      medians[field]=measurements.map(row=>row[field]).sort((a,b)=>a-b)[Math.floor(samples/2)];
    }
    const runtime=JSON.parse(await readFile(path.join(profile,'runtime.json'),'utf8'));
    console.log(JSON.stringify({platform:os.platform(),arch:os.arch(),...runtime,cpu:os.cpus()[0]?.model,ramGiB:Math.round(os.totalmem()/2**30),size,samples,measurements,medians,
      method:'Fresh, shown inactive renderer per sample. Time runs from click through completed download. Peak is the highest sampled renderer working set (MiB, nominal 12 ms); delta is above its post-GC, pre-click working set. Longest renderer event-loop gap uses an 8 ms heartbeat, including nominal delay. All downloaded fields were verified after timing.'},null,2));
  }finally{
    const dir=await realpath(profile);
    if(path.dirname(dir)!==await realpath(os.tmpdir()) || !path.basename(dir).startsWith('quilvori-ui-backup-benchmark-'))throw Error('Unexpected benchmark directory');
    await rm(dir,{recursive:true,force:true,maxRetries:8,retryDelay:200});
  }
}
