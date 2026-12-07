'use strict';
const crypto = require('node:crypto');
const readline = require('node:readline');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.question('New Premium password (input is visible): ', password => {
  rl.close();
  if (!password || password.length < 12) { console.error('Use at least 12 characters.'); process.exit(1); }
  const salt = crypto.randomBytes(16);
  crypto.scrypt(password, salt, 32, (error, derived) => {
    if (error) { console.error(error.message); process.exit(1); }
    console.log('PREMIUM_PASSWORD_HASH=' + salt.toString('hex') + ':' + derived.toString('hex'));
  });
});
