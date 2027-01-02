import { spawn } from 'node:child_process';
import { mkdtemp, open, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const reduced='--force-prefers-reduced-motion';
export function uiRuns(args) {
  const phases={
    'v1166-hotfix':'v1166-hotfix-ui.cjs',
    'v1165-p10-infra':'../scripts/ui/v1165-p10-infra-ui.cjs',
    'v1165-p10-workbench':'../scripts/ui/v1165-p10-workbench-ui.cjs',
    'v1165-p11-ia-loop':'../scripts/ui/v1165-p11-ia-loop-ui.cjs',
    'v1165-p11-delivery':'../scripts/ui/v1165-p11-delivery-ui.cjs',
    'v1165-p12-infra-greetings':'../scripts/ui/v1165-p12-infra-greetings-ui.cjs',
    'v1165-p12-bg-glass':'../scripts/ui/v1165-p12-bg-glass-ui.cjs',
    'v1165-chat-presets':'v1165-chat-presets-ui.cjs',
    'v1165-chat-preset-ai':'v1165-chat-preset-ai-ui.cjs',
    'v1165-chat-preset-ab':'v1165-chat-preset-ab-ui.cjs',
    'v1165-cliche-radar':'v1165-cliche-radar-ui.cjs',
    'v1160-release-r6':'v1160-release-r6-ui.cjs',
    'v1160-batch16c':'v1160-batch16c-ui.cjs',
    'v1160-batch16c-restart':'v1160-batch16c-ui.cjs',
    'v1160-batch16b':'v1160-batch16b-ui.cjs',
    'first-card':'first-card-ui.cjs',
    'desktop-download':'desktop-download-ui.cjs',
    'v1140-hotfix':'v1140-hotfix-ui.cjs',
    'v1140-wave3':'v1140-wave3-ui.cjs',
    'v1140-wave2':'v1140-wave2-ui.cjs',
    'v1140-wave1':'v1140-wave1-ui.cjs',
    'v1140-batch3':'v1140-batch3-ui.cjs',
    'v1140-batch2':'v1140-batch2-ui.cjs',
    'v1140-batch1':'v1140-batch1-ui.cjs',
    'v1130-image-batch2':'v1130-image-batch2-ui.cjs',
    'v1130-image-studio':'v1130-image-studio-ui.cjs',
    'v1120-creation-stability':'v1120-creation-stability-ui.cjs',
    'v1120-ensemble-studio':'v1120-ensemble-studio-ui.cjs',
    'v1120-live-status':'v1120-live-status-ui.cjs',
    'authoring-preview':'authoring-preview-ui.cjs',
    'regex-workshop':'regex-workshop-ui.cjs',
    'v180-creation-bundle':'v180-creation-bundle-ui.cjs',
    'v190-creation-recovery':'v190-creation-recovery-ui.cjs',
    'v190-iterative-review':'v190-iterative-review-ui.cjs',
    'publish-studio':'publish-studio-ui.cjs',
    'ai-extract':'ai-extract-ui.cjs',
    'editor-copilot':'editor-copilot-ui.cjs',
    'recycle-bin-delete':'recycle-bin-ui.cjs',
    'recycle-bin-restart':'recycle-bin-ui.cjs',
    'story-editor':'story-editor-ui.cjs',
    'story-turn-records':'story-turn-ui.cjs',
    'sync-overview':'sync-overview-ui.cjs',
    'sync-ownership':'sync-ownership-ui.cjs',
    'sync-ownership-legacy':'sync-ownership-ui.cjs',
    'restore-verification':'restore-verification-ui.cjs',
    'backup-rehearsal-panel':'backup-rehearsal-panel-ui.cjs',
    'backup-rehearsal-storage':'backup-rehearsal-storage-ui.cjs',
    'backup-references-media':'backup-references-media-ui.cjs',
    'backup-preview':'backup-preview-ui.cjs',
    'startup-recovery-verification':'startup-recovery-verification-ui.cjs',
    'dialogue-tests':'dialogue-tests-ui.cjs',
    'dialogue-storage':'dialogue-storage-ui.cjs',
    'dialogue-recovery':'dialogue-recovery-ui.cjs',
    'dialogue-concurrency':'dialogue-concurrency-ui.cjs',
    'entry-impact':'entry-impact-ui.cjs',
    'entry-impact-actions':'entry-impact-actions-ui.cjs',
    'world-entry-undo':'world-entry-undo-ui.cjs',
    'relationship-ids':'relationship-ids-ui.cjs',
    'personas':'personas-ui.cjs',
    'persona-ai':'persona-ai-ui.cjs',
    'all-pages':'all-pages-ui.cjs',
    'tutorial-navigation':'tutorial-navigation-ui.cjs',
    'source-editions':'source-editions-ui.cjs',
    'pair-review':'pair-review-ui.cjs',
    'studio-refinement':'studio-refinement-ui.cjs',
    'context-assembler':'context-assembler-ui.cjs',
    'lore-cascade':'lore-cascade-ui.cjs',
    'playtest':'playtest-ui.cjs',
    'v1100-playtest-sandbox':'v1100-playtest-sandbox-ui.cjs',
    'v1110-model-providers':'v1110-model-providers-ui.cjs',
    'v1110-expression-pack':'v1110-expression-pack-ui.cjs',
    'v1111-wave2-studio':'v1111-wave2-studio-ui.cjs',
    'v1100-st-sync':'v1100-st-sync-ui.cjs',
    'v1100-st-pack':'v1100-st-pack-ui.cjs',
    'draft-save-race':'draft-save-race-ui.cjs',
    'writing-sources':'writing-source-ui.cjs',
    'writing-record-recovery':'writing-record-recovery-ui.cjs',
    'writing-source-revisions':'writing-source-revisions-ui.cjs',
    'writing-report-storage':'writing-report-storage-ui.cjs',
    'linked-review':'linked-review-ui.cjs',
    'linked-review-scope':'linked-review-scope-ui.cjs',
    'restore-points':'restore-points-ui.cjs',
    'work-page':'work-page-ui.cjs',
    'editor-recovery':'editor-recovery-ui.cjs',
    'window-edits':'window-edits-ui.cjs',
    'identity-recovery':'identity-recovery-ui.cjs',
    'folder-selection':'folder-selection-ui.cjs',
    'draft-compat':'draft-compat-ui.cjs',
    'history-references':'history-reference-ui.cjs',
    'card-portrait-export':'card-portrait-export-ui.cjs',
    'card-sync':'card-sync-ui.cjs',
    'sync-bulk-choices':'sync-bulk-choices-ui.cjs',
    'world-sync':'world-sync-ui.cjs',
    'local-consistency':'local-consistency-ui.cjs',
    'editor-guidance':'editor-guidance-ui.cjs',
    'authoring-destinations':'authoring-destinations-ui.cjs',
    'work-restore':'work-restore-ui.cjs',
    'work-restore-restart':'work-restore-ui.cjs',
    'selective-history':'selective-history-ui.cjs',
    'work-outcomes':'work-outcomes-ui.cjs',
    'work-outcomes-restart':'work-outcomes-ui.cjs',
    'chat-passage':'chat-passage-ui.cjs',
    'journal-links':'journal-links-ui.cjs',
    'journal-links-restart':'journal-links-ui.cjs',
    'model-recovery':'model-recovery-ui.cjs',
    'model-recovery-restart':'model-recovery-ui.cjs',
    'model-recovery-concurrency':'model-recovery-concurrency-ui.cjs',
    'model-revision-missing':'model-revision-ui.cjs',
    'model-revision-split':'model-revision-ui.cjs',
    'studio-model-prepare':'studio-model-ready-ui.cjs',
    'studio-model-restart':'studio-model-ready-ui.cjs',
    'world-directory-scroll':'world-directory-scroll-ui.cjs',
    'card-world-editors':'card-world-editors-ui.cjs',
    'editor-selection':'editor-selection-ui.cjs', 'shelf-pins':'shelf-pins-ui.cjs',
    'sections-sync':'sections-sync-ui.cjs', 'graph-sync':'graph-sync-ui.cjs',
    'world-export':'world-export-ui.cjs', 'prompt-order':'prompt-order-ui.cjs', 'backup-controls':'backup-controls-ui.cjs',
    'working-backup':'working-backup-ui.cjs',
    'regex-and-credentials':'regex-preview-ui.cjs',
    storage:'storage-history-ui.cjs', 'recycle-storage':'recycle-storage-ui.cjs',
    exercise:'workbench-ui.cjs', restart:'workbench-ui.cjs', navigation:'ai-navigation-ui.cjs',
    compatibility:'creative-compat-ui.cjs', 'compatibility-restart':'creative-compat-ui.cjs',
    expressions:'expression-export-ui.cjs', themes:'theme-import-ui.cjs','theme-panel':'theme-st-panel-ui.cjs', 'theme-workshop':'theme-workshop-ui.cjs',
    'library-workflows':'library-workflows-ui.cjs',
    'system-messages':'system-messages-ui.cjs',
  };
  const selected=[];
  let shard;
  for(let i=args[0]==='--'?1:0;i<args.length;i++){
    // The delivery checklist uses the script stem. Keep the existing phase
    // name for full runs, shards and callers that select it explicitly.
    const arg=args[i]==='story-turn'?'story-turn-records':args[i];
    if(arg===reduced)continue;
    if(arg!=='--shard' && !arg.startsWith('--shard=')){selected.push(arg);continue;}
    if(shard)throw new Error('Duplicate --shard');
    const value=arg==='--shard'?args[++i]:arg.slice('--shard='.length);
    const [index,count]=(value || '').split('/').map(Number);
    if(!/^[1-9]\d*\/[1-9]\d*$/.test(value) || !Number.isSafeInteger(index) || !Number.isSafeInteger(count) || index>count)
      throw new Error('Expected --shard k/N with 1 <= k <= N');
    shard={index,count};
  }
  if(shard && selected.length)throw new Error('Cannot combine --shard with named UI phases');
  // Either selection needs both processes on this invocation's fresh profile.
  const blueprint=['v1160-batch16c','v1160-batch16c-restart'];
  if(blueprint.some(name=>selected.includes(name)))selected.push(...blueprint);
  for(const phase of selected)if(!Object.hasOwn(phases,phase))throw new Error('Unknown UI test phase: '+phase);
  const runs=Object.entries(phases).filter(([phase])=>!selected.length || selected.includes(phase));
  // Start a fresh Electron process on the same isolated profile to verify
  // recovery without any renderer/sessionStorage state from the first run.
  for(const name of ['first-card','v1140-wave1']){
    const index=runs.findIndex(([phase])=>phase===name);
    if(index!==-1)runs.splice(index+1,0,[name+'-restart',phases[name]]);
  }
  if(!shard)return runs;
  // Each entry owns a profile across its restart phases, including the
  // dynamically inserted ones. Distribute only after expansion.
  const groups=Map.groupBy(runs,([,entry])=>entry);
  return [...groups.values()].filter((_,i)=>i%shard.count===shard.index-1).flat();
}

if(process.argv[1]===fileURLToPath(import.meta.url))await runUI(process.argv.slice(2));
async function runUI(args) {
  const runs=uiRuns(args);
  const {default:electron}=await import('electron');
  const runner = fileURLToPath(new URL('../test/ui-runner.cjs',import.meta.url));
  const sandbox = await mkdtemp(path.join(os.tmpdir(),'quilvori-ui-'));
  const env = {...process.env, QUILVORI_TEST_PROFILE:sandbox};
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    await runPhases(runs,runner,sandbox,env,electron,args.includes(reduced));
  } finally {
    const cleanup = path.resolve(sandbox);
    if (path.dirname(cleanup) !== path.resolve(os.tmpdir()) || !path.basename(cleanup).startsWith('quilvori-ui-')) throw new Error('Unexpected test profile path');
    await rm(cleanup,{recursive:true,force:true,maxRetries:8,retryDelay:200});
  }
}
async function runPhases(runs,runner,sandbox,env,electron,reduceMotion) {
  for (const [phase,test] of runs) {
    const entry = fileURLToPath(new URL('../test/'+test,import.meta.url));
    const flags = ['--user-data-dir='+sandbox,'--disable-gpu',...(reduceMotion?[reduced]:[]),runner,entry];
    // Native children can outlive a terminal pipe on Windows. Keep a real file
    // open until Electron exits, then report the output through the Node parent.
    const logPath = path.join(sandbox,phase+'.log'), log = await open(logPath,'w');
    let result;
    try {
      result = await new Promise((resolve,reject) => {
        const child = spawn(electron,flags,{env:{...env,QUILVORI_TEST_PHASE:phase},stdio:['ignore',log.fd,log.fd],windowsHide:true});
        child.on('error',reject); child.on('close',code=>resolve(code ?? 1));
      });
    } finally {
      await log.close();
      process.stdout.write(await readFile(logPath,'utf8'));
    }
    if (result) { process.exitCode=result; break; }
  }
}
