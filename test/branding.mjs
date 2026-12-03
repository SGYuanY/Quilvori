import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const {preserveLegacyProfile}=require('../electron/profile');
const base=path.resolve('test-profile-data');
const standard=path.join(base,'Quilvori'),legacy=path.join(base,'nijan');
function environment(userData=standard,sessionData=userData){
 const paths={appData:base,userData,sessionData},created=[];
 return {app:{getName:()=> 'Quilvori',getPath:name=>paths[name],setPath:(name,value)=>{paths[name]=value;}},files:{mkdirSync:(folder)=>created.push(folder)},paths,created};
}
let total=0;
function test(name,run){run();total++;console.log('ok',name);}
test('renaming the app keeps the original library and browser-session directory',()=>{
 const env=environment();assert.equal(preserveLegacyProfile(env.app,env.files),legacy);assert.equal(env.paths.userData,legacy);assert.equal(env.paths.sessionData,legacy);assert.deepEqual(env.created,[legacy]);
});
test('explicit profiles remain isolated from the personal library',()=>{
 const custom=path.join(base,'isolated-preview'),env=environment(custom);preserveLegacyProfile(env.app,env.files);assert.equal(env.paths.userData,custom);assert.equal(env.paths.sessionData,custom);assert.deepEqual(env.created,[]);
});
test('an explicitly configured session directory is retained',()=>{
 const custom=path.join(base,'custom-session'),env=environment(standard,custom);preserveLegacyProfile(env.app,env.files);assert.equal(env.paths.userData,legacy);assert.equal(env.paths.sessionData,custom);
});
test('an already selected legacy profile is left in place',()=>{
 const env=environment(legacy);preserveLegacyProfile(env.app,env.files);assert.equal(env.paths.userData,legacy);assert.equal(env.paths.sessionData,legacy);assert.deepEqual(env.created,[]);
});
test('Windows and macOS ship the same small artwork and a full-resolution master',()=>{
  const asset=name=>readFileSync(new URL('../img/'+name,import.meta.url));
  const ico=asset('quilvori.ico'),icns=asset('quilvori.icns'),macFrames=new Map();
  assert.deepEqual([ico.readUInt16LE(0),ico.readUInt16LE(2)],[0,1]);
  assert.equal(icns.toString('ascii',0,4),'icns');
  assert.equal(icns.readUInt32BE(4),icns.length);
  for(let offset=8;offset<icns.length;){
    const length=icns.readUInt32BE(offset+4);
    assert.ok(length>8 && offset+length<=icns.length);
    macFrames.set(icns.toString('ascii',offset,offset+4),icns.subarray(offset+8,offset+length));
    offset+=length;
  }
  const common=new Map([[16,'icp4'],[32,'icp5'],[64,'icp6'],[128,'ic07'],[256,'ic08']]);
  const sizes=[];
  for(let i=0;i<ico.readUInt16LE(4);i++){
    const row=6+i*16,size=ico[row] || 256,length=ico.readUInt32LE(row+8),offset=ico.readUInt32LE(row+12);
    const frame=ico.subarray(offset,offset+length);
    assert.equal(ico[row+1] || 256,size);
    assert.deepEqual([frame.readUInt32BE(16),frame.readUInt32BE(20)],[size,size]);
    if(common.has(size))assert.deepEqual(frame,macFrames.get(common.get(size)));
    sizes.push(size);
  }
  assert.deepEqual(sizes,[16,20,24,32,40,48,64,96,128,256]);
  assert.deepEqual(macFrames.get('ic10'),asset('quilvori.png'));
});
console.log(total+' branding compatibility checks passed');
