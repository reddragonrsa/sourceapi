'use strict';

require('dotenv').config();
const { createApp } = require('./app');
const app = createApp();

function getPort(value) {
  const port = Number(value);
  return Number.isInteger(port) && port > 0 && port <= 65535 ? port : 6988;
}

if (require.main === module) {
  const port = getPort(process.env.PORT);
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`DFS API listening on port ${port}`);
  });
  server.on('error', (error) => {
    console.error(`DFS API failed to listen on port ${port}: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = app;
