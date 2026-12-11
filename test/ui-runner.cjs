'use strict';
const {app} = require('electron');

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
