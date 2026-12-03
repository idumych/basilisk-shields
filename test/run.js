/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 * Copyright 2026, Ian Dumych, idumych@gmail.com. */

// Runs every test/*-test.js in its own node process; a test file fails by
// exiting non-zero. Usage (from the shields directory): node test/run.js

"use strict";

const fs = require("fs");
const path = require("path");
const childProcess = require("child_process");

let files = fs.readdirSync(__dirname)
  .filter(name => name.endsWith("-test.js"))
  .sort();
let failed = [];
for (let name of files) {
  console.log("== " + name);
  let result = childProcess.spawnSync(process.execPath,
    [path.join(__dirname, name)], { stdio: "inherit" });
  if (result.status !== 0) {
    failed.push(name);
  }
}
console.log("");
console.log(files.length - failed.length + "/" + files.length +
  " test files passed" + (failed.length ? "; failed: " + failed.join(", ") : ""));
process.exit(failed.length ? 1 : 0);
