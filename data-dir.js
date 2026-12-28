"use strict";

const fs = require("fs");
const path = require("path");

const bundledDataDir = path.join(__dirname, "data");
const DATA_DIR = path.resolve(
  process.env.DATA_DIR || (process.env.RENDER === "true" ? "/var/data" : bundledDataDir)
);

function initializeDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (DATA_DIR !== bundledDataDir && fs.readdirSync(DATA_DIR).length === 0) {
    fs.cpSync(bundledDataDir, DATA_DIR, { recursive: true });
  }
}

module.exports = { DATA_DIR, initializeDataDir };
