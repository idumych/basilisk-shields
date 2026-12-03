/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 * Copyright 2026, Ian Dumych, idumych@gmail.com. */

// The shield in each browser window's address bar: a count of what was blocked on
// the page, and a panel with the per-site switch.

"use strict";

var EXPORTED_SYMBOLS = ["ShieldsUI"];

var { classes: Cc, interfaces: Ci, utils: Cu } = Components;
Cu.import("resource://gre/modules/Services.jsm");
Cu.import("resource://gre/modules/XPCOMUtils.jsm");
Cu.import("resource://shields/Shields.jsm");

const XUL_NS = "http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul";
const STYLE_URI = "chrome://shields/skin/browser.css";
const OPTIONS_URL = "chrome://shields/content/options.xhtml";

XPCOMUtils.defineLazyGetter(this, "strings", () =>
  Services.strings.createBundle("chrome://shields/locale/shields.properties"));
XPCOMUtils.defineLazyServiceGetter(this, "gStyleSheets",
  "@mozilla.org/content/style-sheet-service;1", "nsIStyleSheetService");

function str(name, args) {
  return args ? strings.formatStringFromName(name, args, args.length) : strings.GetStringFromName(name);
}

function el(doc, tag, attrs, parent) {
  let e = doc.createElementNS(XUL_NS, tag);
  for (let k in attrs || {}) {
    e.setAttribute(k, attrs[k]);
  }
  if (parent) {
    parent.appendChild(e);
  }
  return e;
}

function pageHost(browser) {
  let uri = browser && browser.currentURI;
  if (uri && (uri.schemeIs("http") || uri.schemeIs("https"))) {
    try {
      return uri.host;
    } catch (e) {}
  }
  return null;
}

// One per browser window.
function WindowUI(win) {
  this.win = win;
  this._pending = false;
  this.build();
}

WindowUI.prototype = {
  build() {
    let doc = this.win.document;
    let icons = doc.getElementById("urlbar-icons");
    if (!icons) {
      return;
    }
    let button = this.button = el(doc, "hbox", {
      id: "shields-button", class: "urlbar-icon", align: "center",
      tooltiptext: str("button.tooltip"),
    });
    el(doc, "image", { id: "shields-button-icon" }, button);
    this.badge = el(doc, "label", { id: "shields-button-badge", value: "" }, button);
    icons.insertBefore(button, icons.firstChild);
    this.onClick = e => {
      if (e.button == 0) {
        this.openPanel();
      }
    };
    button.addEventListener("click", this.onClick);

    let panel = this.panel = el(doc, "panel", {
      id: "shields-panel", type: "arrow", position: "bottomcenter topright", noautofocus: "true",
    }, doc.getElementById("mainPopupSet"));
    let box = el(doc, "vbox", { id: "shields-panel-box" }, panel);
    this.siteLabel = el(doc, "label", { id: "shields-panel-site", crop: "center" }, box);
    this.toggle = el(doc, "checkbox", { id: "shields-panel-toggle", label: str("panel.siteOn") }, box);
    this.toggle.addEventListener("command", () => this.toggleSite());
    this.status = el(doc, "description", { id: "shields-panel-status" }, box);
    this.count = el(doc, "label", { id: "shields-panel-count" }, box);
    this.hostList = el(doc, "vbox", { id: "shields-panel-hosts" }, box);
    let footer = el(doc, "hbox", { pack: "end" }, box);
    let settings = el(doc, "button", { label: str("panel.settings") }, footer);
    settings.addEventListener("command", () => {
      panel.hidePopup();
      this.win.switchToTabHavingURI(OPTIONS_URL, true);
    });

    this.onTabSelect = () => this.update();
    this.win.gBrowser.tabContainer.addEventListener("TabSelect", this.onTabSelect);
    this.progress = {
      QueryInterface: XPCOMUtils.generateQI([Ci.nsIWebProgressListener, Ci.nsISupportsWeakReference]),
      onLocationChange: () => this.update(),
      onStateChange() {}, onProgressChange() {}, onStatusChange() {}, onSecurityChange() {},
    };
    this.win.gBrowser.addProgressListener(this.progress);
    this.update();
  },

  destroy() {
    if (!this.button) {
      return;
    }
    this.win.gBrowser.tabContainer.removeEventListener("TabSelect", this.onTabSelect);
    this.win.gBrowser.removeProgressListener(this.progress);
    this.button.remove();
    this.panel.remove();
    this.button = null;
  },

  // A block happened somewhere; update if it was in this window's current page.
  blocked(doc) {
    let browser = this.win.gBrowser.selectedBrowser;
    if (this._pending || !browser || browser.contentDocument != doc) {
      return;
    }
    this._pending = true;
    this.win.setTimeout(() => {
      this._pending = false;
      this.update();
    }, 250);
  },

  update() {
    if (!this.button) {
      return;
    }
    let browser = this.win.gBrowser.selectedBrowser;
    let host = pageHost(browser);
    let on = host ? Shields.isSiteEnabled(host) : false;
    let stats = Shields.statsFor(browser && browser.contentDocument);
    this.button.hidden = !host;
    this.button.setAttribute("state", !Shields.enabled ? "disabled" : on ? "on" : "off");
    this.badge.value = on && stats.blocked ? (stats.blocked > 99 ? "99+" : String(stats.blocked)) : "";
    if (this.panel.state == "open" || this.panel.state == "showing") {
      this.fillPanel(host, on, stats);
    }
  },

  fillPanel(host, on, stats) {
    this.siteLabel.value = host ? Shields.siteKey(host) : "";
    this.toggle.checked = on;
    this.toggle.disabled = !Shields.enabled;
    this.status.textContent = !Shields.enabled ? str("panel.globallyOff")
      : on ? str("panel.on") : str("panel.off");
    this.count.value = on ? str("panel.blocked", [String(stats.blocked)]) : "";
    while (this.hostList.firstChild) {
      this.hostList.firstChild.remove();
    }
    if (on) {
      let hosts = Array.from(stats.hosts).sort((a, b) => b[1] - a[1]).slice(0, 8);
      for (let [h, n] of hosts) {
        el(this.win.document, "label", { class: "shields-panel-host", crop: "center",
                                         value: str("panel.hostCount", [h, String(n)]) }, this.hostList);
      }
    }
  },

  openPanel() {
    let browser = this.win.gBrowser.selectedBrowser;
    let host = pageHost(browser);
    if (!host) {
      return;
    }
    this.fillPanel(host, Shields.isSiteEnabled(host), Shields.statsFor(browser.contentDocument));
    this.panel.openPopup(this.button, "bottomcenter topright", 0, 0, false, false);
  },

  toggleSite() {
    let browser = this.win.gBrowser.selectedBrowser;
    let host = pageHost(browser);
    if (!host) {
      return;
    }
    Shields.setSiteEnabled(host, this.toggle.checked).then(() => {
      this.panel.hidePopup();
      browser.reload();
    }, Cu.reportError);
  },
};

var ShieldsUI = {
  _windows: new Map(),
  _sheetURI: null,

  init() {
    this._sheetURI = Services.io.newURI(STYLE_URI, null, null);
    if (!gStyleSheets.sheetRegistered(this._sheetURI, gStyleSheets.AUTHOR_SHEET)) {
      gStyleSheets.loadAndRegisterSheet(this._sheetURI, gStyleSheets.AUTHOR_SHEET);
    }
    let windows = Services.wm.getEnumerator("navigator:browser");
    while (windows.hasMoreElements()) {
      this._attach(windows.getNext());
    }
    Services.wm.addListener(this);
    Services.obs.addObserver(this, "shields-blocked", false);
    Services.obs.addObserver(this, "shields-settings-changed", false);
    Services.obs.addObserver(this, "shields-engine-ready", false);
  },

  uninit() {
    Services.wm.removeListener(this);
    Services.obs.removeObserver(this, "shields-blocked");
    Services.obs.removeObserver(this, "shields-settings-changed");
    Services.obs.removeObserver(this, "shields-engine-ready");
    for (let ui of this._windows.values()) {
      ui.destroy();
    }
    this._windows.clear();
    if (gStyleSheets.sheetRegistered(this._sheetURI, gStyleSheets.AUTHOR_SHEET)) {
      gStyleSheets.unregisterSheet(this._sheetURI, gStyleSheets.AUTHOR_SHEET);
    }
  },

  _attach(win) {
    if (this._windows.has(win)) {
      return;
    }
    let ready = () => {
      if (win.document.documentElement.getAttribute("windowtype") != "navigator:browser" || !win.gBrowser) {
        return;
      }
      this._windows.set(win, new WindowUI(win));
      win.addEventListener("unload", () => {
        let ui = this._windows.get(win);
        if (ui) {
          ui.destroy();
        }
        this._windows.delete(win);
      }, { once: true });
    };
    if (win.document.readyState == "complete") {
      ready();
    } else {
      win.addEventListener("load", ready, { once: true });
    }
  },

  // nsIWindowMediatorListener
  onOpenWindow(xulWindow) {
    let win = xulWindow.QueryInterface(Ci.nsIInterfaceRequestor).getInterface(Ci.nsIDOMWindow);
    this._attach(win);
  },
  onCloseWindow() {},
  onWindowTitleChange() {},

  observe(subject, topic, data) {
    for (let ui of this._windows.values()) {
      if (topic == "shields-blocked") {
        ui.blocked(subject);
      } else {
        ui.update();
      }
    }
  },
};
