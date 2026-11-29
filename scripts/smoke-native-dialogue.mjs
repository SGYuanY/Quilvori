import assert from 'node:assert/strict';

// Use the shipped simulator and exporter, then load each named JSON in the
// isolated native runtime. Separate names also isolate ST's world-info cache.
function capture() {
  const entry = (id, name, key, order, content) => ({id, stUid: id, comment: name, keys: [key], order, content});
  const before = {id: 0, name: 'Quilvori dialogue baseline', entries: [
    entry(0, 'Timetable', 'north quay', 20, 'The timetable hangs on the gate.'),
    entry(1, 'Ramp closure', 'south jetty', 15, 'The southern ramp is closed.'),
    entry(2, 'Flag', 'ferry', 60, 'Raise the flag before boarding.'),
    entry(3, 'Tide mark', 'ferry', 90, 'Read the painted tide marks.'),
    {...entry(4, 'Bell', 'ferry', 100, 'The bell sounds twice.'), position: 'at_depth', depth: 2, stSettings: {role: 2}},
  ]};
  const after = structuredClone(before);
  after.name = 'Quilvori dialogue revision';
  after.entries[0].keys = ['eastern docks']; after.entries[1].keys = ['north quay'];
  after.entries[3].order = 10;
  after.entries[4].depth = 5; after.entries[4].stSettings.role = 1;
  const sample = {id: 'waiting', name: 'Waiting for the ferry', bookId: '0', scanDepth: 1, budget: 2048, recursion: false,
    dialogue: 'Yesterday I walked along the south jetty.\nToday I am waiting at North Quay for the ferry.',
    expectations: [{id: '0', name: 'Timetable', active: true}, {id: 1, name: 'Ramp closure', active: false}]};
  const cases=[{book:before,sample},{book:after,sample}];
  function extra(name,entries,expectations,settings={}) {
    const book={id:name,name:'Quilvori '+name,entries};
    cases.push({book,sample:{...sample,bookId:book.id,dialogue:'I am at the harbor.',budget:512,...settings,
      expectations:expectations.map(([id,active])=>({id,name:String(id),active}))}});
  }
  extra('activation directives',[
    entry(0,'Forced lantern','inland',100,'@@activate\nLight the lantern.'),
    {...entry(1,'Quiet bell','harbor',100,'@@dont_activate\nDo not ring.'),constant:true},
    entry(2,'Fallback','inland',100,'@@unknown\n@@@activate\nFallback light.'),
  ],[[0,false],[1,true],[2,true]]);
  extra('UID tie order',[
    {...entry(7,'Seven','harbor',100,'Native UID seven.'),id:'writer-alpha'},
    {...entry(1,'One','harbor',100,'Native UID one.'),id:'writer-beta'},
    {...entry(2,'Allocated','harbor',100,'Automatically allocated UID.'),id:'writer-gamma',stUid:undefined},
  ],[['writer-alpha',true],['writer-beta',true],['writer-gamma',true]]);
  extra('delay levels',[
    {...entry(0,'First level','harbor',100,'First street.'),stSettings:{delayUntilRecursion:1,excludeRecursion:true}},
    {...entry(1,'Second level','harbor',100,'Second street.'),stSettings:{delayUntilRecursion:2}},
  ],[[0,false],[1,false]]);
  extra('probability budget',[
    {...entry(0,'Optional large note','harbor',200,'Lengthy harbor record. '.repeat(120)),stSettings:{useProbability:true,probability:50}},
    entry(1,'Short ordinary note','harbor',100,'A bell.'),
  ],[[1,false]],{budget:32});
  const reports=cases.map(({book,sample})=>TADialogueTests.run(book,sample));
  const delta=TADialogueTests.compare(reports[0],reports[1]);
  const variants=cases.map(({book,sample},index)=>{
    const report=reports[index],scan=TAContext.simulate(book,sample.dialogue,sample);
    const numbers=TAFormats.entryNumbers(book.entries),uids=new Map(book.entries.map((e,i)=>[String(e.id),numbers[i]]));
    const groupText=position=>(scan.groups.get(position) || []).map(row=>row.text).join('\n');
    const depth=[...scan.groups.values()].filter(rows=>rows[0].entry.position==='at_depth')
      .map(rows=>({depth:rows[0].entry.depth ?? 4,role:rows[0].entry.stSettings?.role ?? 0,entries:rows.map(row=>row.text)}));
    return {document:TAFormats.bookToWorldInfo(book),sample,status:report.status,
      checks:report.checks.map(c=>({uid:uids.get(String(c.id)),expected:c.expected,verdict:c.verdict})),
      expected:{uids:scan.selected.map(row=>uids.get(String(row.entry.id))).sort((a,b)=>a-b),before:groupText('before_char'),after:groupText('after_char'),depth}};
  });
  return {added:delta.added.map(row=>row.id),removed:delta.removed.map(row=>row.id),variants};
}

export function nativeDialogueFixture(write) {
  let captureResult, verified = false;
  return {
    async captureDialogue(read) {
      const result = await read(capture);
      assert.deepEqual(result.variants.map(row => row.status), ['pass','fail','fail','pass','fail','review']);
      assert.deepEqual([result.added, result.removed], [[1], [0]]);
      for (const row of result.variants) await write(row.document.name, row.document);
      captureResult = result;
    },
    async verifyDialogue(tab) {
      if (verified) return;
      assert.ok(captureResult, 'the package supplied dialogue reports and world-book exports');
      const {variants} = captureResult;
      const scenes=variants.map(row=>({name:row.document.name,sample:row.sample,
        rolls:row.status==='review'?[0.1,0.9]:[null]}));
      const results = await tab.evaluate(async scenes => {
        const wi = await import('/scripts/world-info.js');
        const saved = wi.getWorldInfoSettings(), worlds = [...wi.selected_world_info], random=Math.random;
        const results = [];
        try {
          for (const {name,sample,rolls} of scenes) {
            wi.updateWorldInfoSettings({world_info_depth:sample.scanDepth,world_info_recursive:sample.recursion,
              world_info_budget:100,world_info_budget_cap:sample.budget,world_info_min_activations:0,
              world_info_max_recursion_steps:0,world_info_case_sensitive:false,world_info_match_whole_words:false},[name]);
            const readings=[];
            for (const roll of rolls) {
              if(roll!==null)Math.random=()=>roll;
              // ST takes the newest message first; saved dialogue is chronological.
              const run=await wi.checkWorldInfo(sample.dialogue.split('\n').reverse(),sample.budget,true);
              Math.random=random;
              const active=[...run.allActivatedEntries];
              if(active.some(row=>row.world!==name))throw Error('Another book affected the fixture.');
              readings.push({uids:active.map(row=>row.uid).sort((a,b)=>a-b),before:run.worldInfoBefore,after:run.worldInfoAfter,depth:run.WIDepthEntries});
            }
            results.push(readings);
          }
        } finally {
          Math.random=random;
          wi.updateWorldInfoSettings(saved, worlds);
        }
        return results;
      }, scenes);
      for (const [index,readings] of results.entries()) {
        const row=variants[index],name=row.document.name;
        // The ordinary estimate assumes positive rolls pass, as in readings[0].
        assert.deepEqual(readings[0],row.expected,name+' activated IDs, injected text order, role and depth');
        for(const check of row.checks){
          const observed=readings.map(result=>result.uids.includes(check.uid));
          const expected=observed.some(value=>value!==observed[0])?'verify':
            observed[0]===check.expected?'pass':check.expected?'missed':'unexpected';
          assert.equal(check.verdict,expected,name+' expectation for UID '+check.uid);
        }
      }
      verified = true;
      console.log('Verified native SillyTavern dialogue results for revisions, activation decorators, exported UID tie order, delayed scans and both outcomes of a probability-limited budget.');
    },
  };
}
