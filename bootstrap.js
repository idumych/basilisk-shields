/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 * Copyright 2026, Ian Dumych, idumych@gmail.com. */

"use strict";

var { classes: Cc, interfaces: Ci, utils: Cu } = Components;
Cu.import("resource://gre/modules/Services.jsm");

const MODULES = ["Shields", "ShieldsPolicy", "ShieldsUI", "ShieldsEngine", "ShieldsDebounce"];

function startup(data, reason) {
  // chrome.manifest (and with it resource://shields/) is registered for us.
  Cu.import("resource://shields/Shields.jsm");
  Cu.import("resource://shields/ShieldsPolicy.jsm");
  Cu.import("resource://shields/ShieldsUI.jsm");
  Shields.init();
  ShieldsPolicy.register();
  ShieldsUI.init();
}

function shutdown(data, reason) {
  if (reason == APP_SHUTDOWN) {
    // Only save state; the process is going away.
    Cu.import("resource://shields/Shields.jsm");
    Shields.shutdown(true);
    return;
  }
  Cu.import("resource://shields/ShieldsUI.jsm");
  Cu.import("resource://shields/ShieldsPolicy.jsm");
  Cu.import("resource://shields/Shields.jsm");
  // Each step on its own: after a failed startup some of them have nothing to undo.
  for (let step of [() => ShieldsUI.uninit(), () => ShieldsPolicy.unregister(),
                    () => Shields.shutdown(false)]) {
    try {
      step();
    } catch (e) {
      Cu.reportError(e);
    }
  }
  for (let m of MODULES) {
    Cu.unload("resource://shields/" + m + ".jsm");
  }
  // Pick up a new options page and strings after an update.
  Services.obs.notifyObservers(null, "chrome-flush-caches", null);
}

function install(data, reason) {}

function uninstall(data, reason) {
  if (reason == ADDON_UNINSTALL) {
    // Settings, downloaded lists, your rules and per-site switches go with the add-on.
    Services.prefs.getDefaultBranch("extensions.shields.").deleteBranch("");
    Services.prefs.getBranch("extensions.shields.").deleteBranch("");
    Cu.import("resource://gre/modules/osfile.jsm");
    OS.File.removeDir(OS.Path.join(OS.Constants.Path.profileDir, "shields"),
                      { ignoreAbsent: true }).catch(Cu.reportError);
  }
}
