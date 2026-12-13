'use strict';

require('dotenv').config();
const { createApp } = require('./app');
const PORT = Number(process.env.PORT) || 6988;

const app = createApp();
app.listen(PORT, '0.0.0.0', () => {
  console.log(`DFS API listening on port ${PORT}`);
});
