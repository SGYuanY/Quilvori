import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import storyFiles from '../electron/story-files.js';
import {publicFiles} from '../scripts/package-files.mjs';

test('desktop and ZIP share a collision-free portable companion manifest',()=>{
  assert.ok(storyFiles.includes('extensions/quilvori-story/pack-worker.js'));
  assert.deepEqual(storyFiles.flatten(),storyFiles.map(file=>['quilvori-story/'+path.basename(file),file]));
  for(const pair of [['a/LICENSE','license'],['a/é.js','b/E\u0301.JS'],['a/index.js','index.js']])
    assert.throws(()=>storyFiles.flatten(pair),/Duplicate companion filename/);
  for(const source of ['a/.git','.GIT/HEAD','a/../b','/absolute.js','a//x','file.','NUL.txt','a\\b','a:b','\uD800','é'.repeat(128)])
    assert.throws(()=>storyFiles.flatten([source]),undefined,source);
});

test('both distributions emit identical bytes from LF and CRLF checkouts without altering binary artwork',async t=>{
  const base=await realpath(os.tmpdir()),root=await mkdtemp(path.join(base,'quilvori-package-inputs-'));
  t.after(async()=>{
    const target=await realpath(root);
    assert.equal(path.dirname(target),base);
    assert.ok(path.basename(target).startsWith('quilvori-package-inputs-'));
    await rm(target,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  });
  execFileSync('git',['init','-q'],{cwd:root,windowsHide:true});
  execFileSync('git',['config','core.autocrlf','false'],{cwd:root,windowsHide:true});
  const texts=['index.html','NOTICE','LICENSE','LICENSING.md','CONTRIBUTING.md','img/resources/ATTRIBUTION.md',
    ...storyFiles.filter(name=>name!=='LICENSE'), 'js/library.js','js/rehearsal-worker.js','js/backup-preview-worker.js','css/work.css','img/cover.svg','fonts/OFL.txt','electron/main.js','electron/preload.js'];
  const lf=Buffer.from('\uFEFF潮汐 café\nkeep\ra literal CR\n','utf8');
  const crlf=Buffer.from(lf.toString('utf8').replaceAll('\n','\r\n'),'utf8');
  const artwork=Buffer.from([0,255,13,10,128,13,0,10]);
  for(const name of [...texts,'img/cover.png','img/quilvori.icns','fonts/test.woff2']){
    const file=path.join(root,name);
    await mkdir(path.dirname(file),{recursive:true});
    await writeFile(file,texts.includes(name)?lf:artwork);
  }
  execFileSync('git',['add','--','.'],{cwd:root,windowsHide:true});
  const before=new Map();
  for(const desktop of [false,true])before.set(desktop,await publicFiles(root,{desktop}));
  for(const name of texts)await writeFile(path.join(root,name),crlf);
  for(const desktop of [false,true]){
    const after=await publicFiles(root,{desktop});
    assert.deepEqual(after,before.get(desktop));
    assert.deepEqual(after.get('fonts/OFL.txt'),lf);
    assert.deepEqual(after.get('img/cover.png'),artwork);
    assert.deepEqual(after.get('fonts/test.woff2'),artwork);
    assert.equal(after.has('electron/main.js'),desktop);
    assert.equal(after.has('img/quilvori.icns'),desktop);
    if(desktop)assert.deepEqual(after.get('img/quilvori.icns'),artwork);
    for(const file of storyFiles)assert.deepEqual(after.get(file),desktop || file==='LICENSE'?lf:undefined);
  }
  assert.deepEqual(await readFile(path.join(root,'index.html')),crlf);
  for(const worker of ['js/rehearsal-worker.js','js/backup-preview-worker.js']){
    execFileSync('git',['update-index','--force-remove','--',worker],{cwd:root,windowsHide:true});
    await assert.rejects(publicFiles(root,{desktop:false}),{message:'Missing packaging input: '+worker});
    execFileSync('git',['add','--',worker],{cwd:root,windowsHide:true});
  }
});
