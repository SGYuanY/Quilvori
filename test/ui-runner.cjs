'use strict';
const {app} = require('electron');

// Opt in for a group of offline UI regressions. Keep each fixture's own
// onBeforeRequest handler, including its stricter loopback allowlist.
if (process.env.QUILVORI_STRICT_UI === '1') {
  const phase=process.env.QUILVORI_TEST_PHASE, sessions=new WeakSet();
  const external=url=>/^(?:https?|wss?|ftp):/i.test(url) &&
    !['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname);
  const fail=message=>{console.error(phase,message);app.exit(1);};
  app.on('web-contents-created',(_event,contents)=>{
    contents.on('console-message',({level,message})=>{if(level==='error')fail(message);});
    const session=contents.session;
    if(sessions.has(session))return;
    sessions.add(session);
    session.webRequest.onBeforeSendHeaders(({url},done)=>{
      const outside=external(url);
      done({cancel:outside});
      if(outside)fail('External network destination: '+new URL(url).hostname);
    });
    session.webRequest.onErrorOccurred(({url})=>{
      if(external(url))fail('Blocked external request: '+new URL(url).hostname);
    });
  });
  console.log('Checking renderer errors and external requests:',phase);
}

// Listen before the first load, including in tests that create their own windows.
app.on('web-contents-created', (_event, contents) => {
  contents.on('console-message', ({level, message}) => {
    if (level === 'error' && /content security policy/i.test(message)) {
      console.error(process.env.QUILVORI_TEST_PHASE, message);
      app.exit(1);
    }
  });
});

require(process.argv.at(-1));
