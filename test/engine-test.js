/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 * Copyright 2026, Ian Dumych, idumych@gmail.com. */

// Node tests for ShieldsEngine.jsm. Run: node test/run.js (or this file).

"use strict";

const fs = require("fs");
const path = require("path");
const assert = require("assert");
const { ShieldsEngine } = require("../modules/ShieldsEngine.jsm");

let passed = 0;
let failures = [];

function test(name, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    failures.push(name);
    console.log("FAIL " + name + "\n  " + (e && e.stack || e));
  }
}

function engineFor(text) {
  let engine = new ShieldsEngine();
  engine.addList(text, { id: "t" });
  engine.finalize();
  return engine;
}

function blocks(engine, url, type, sourceUrl) {
  return engine.match({ url: url, type: type || "script",
                        sourceUrl: sourceUrl === undefined ?
                          "https://page.example.org/" : sourceUrl }).block;
}

function check(rules, url, type, sourceUrl, expected) {
  let engine = engineFor(Array.isArray(rules) ? rules.join("\n") : rules);
  let got = blocks(engine, url, type, sourceUrl);
  assert.strictEqual(got, expected,
    JSON.stringify(rules) + " on " + url + " (" + type + ", from " +
    sourceUrl + "): expected " + expected);
}

const PAGE = "https://page.example.org/index.html";

// --- Pattern syntax --------------------------------------------------------

test("||host^ blocks the host and subdomains, not lookalikes", () => {
  let e = engineFor("||ads.example.com^");
  assert(blocks(e, "https://ads.example.com/x.js"));
  assert(blocks(e, "http://sub.ads.example.com/x.js"));
  assert(blocks(e, "https://ads.example.com:8443/x.js"));
  assert(!blocks(e, "https://badads.example.com/x.js"));
  assert(!blocks(e, "https://ads.example.com.evil.org/x.js"));
  assert(!blocks(e, "https://example.com/ads.example.com/x.js"));
});

test("||host without ^ needs label boundaries", () => {
  let e = engineFor("||example.com");
  assert(blocks(e, "https://example.com/"));
  assert(blocks(e, "https://www.example.com/a"));
  assert(!blocks(e, "https://example.community/"));
});

test("||host/path", () => {
  let e = engineFor("||example.com/ads/");
  assert(blocks(e, "https://example.com/ads/1.js"));
  assert(blocks(e, "https://cdn.example.com/ads/1.js"));
  assert(!blocks(e, "https://example.com/x/ads/1.js"));
});

test("|start anchor and end| anchor", () => {
  check("|https://exact.example.com/start", "https://exact.example.com/start?x=1",
    "script", PAGE, true);
  check("|https://exact.example.com/start", "http://exact.example.com/start",
    "script", PAGE, false);
  check(".swf|", "https://x.example/movie.swf", "object", PAGE, true);
  check(".swf|", "https://x.example/movie.swf?x", "object", PAGE, false);
  check("|https://a.example/x.js|", "https://a.example/x.js", "script", PAGE, true);
  check("|https://a.example/x.js|", "https://a.example/x.js2", "script", PAGE, false);
});

test("plain substring", () => {
  let e = engineFor("-ad-unit.");
  assert(blocks(e, "https://x.example/js/top-ad-unit.js"));
  assert(!blocks(e, "https://x.example/js/top-adunit.js"));
});

test("plain substring that starts mid-token is still found", () => {
  // The first token of an unanchored pattern may be the tail of a URL token.
  let e = engineFor("ads.js");
  assert(blocks(e, "https://x.example/loads.js"));
  assert(blocks(e, "https://x.example/ads.js"));
});

test("* wildcard", () => {
  let e = engineFor("/banner/*/img^");
  assert(blocks(e, "https://x.example/banner/123/img?x=1"));
  assert(blocks(e, "https://x.example/banner/a/b/img"));
  assert(!blocks(e, "https://x.example/banner/img"));
});

test("^ separator semantics", () => {
  let e = engineFor("||sep.example^foo^");
  // ^ matches a separator character...
  assert(blocks(e, "https://sep.example/foo/bar"));
  assert(blocks(e, "https://sep.example/foo?x"));
  // ...or the end of the URL, but only at the end of the pattern.
  assert(blocks(e, "https://sep.example/foo"));
  // Letters, digits and _ - . % are not separators.
  assert(!blocks(e, "https://sep.example/foobar"));
  assert(!blocks(e, "https://sep.example/foo-bar"));
  assert(!blocks(e, "https://sep.example/foo.bar"));
  assert(!blocks(e, "https://sep.example/foo_bar"));
  assert(!blocks(e, "https://sep.example/foo%20"));
  let mid = engineFor("/ad^300x250");
  assert(blocks(mid, "https://x.example/ad/300x250.png"));
  assert(blocks(mid, "https://x.example/ad?300x250.png"));
  assert(!blocks(mid, "https://x.example/ad300x250.png"));
  assert(!blocks(mid, "https://x.example/ad-300x250.png"));
  assert(!blocks(mid, "https://x.example/ad_300x250.png"));
  // A separator in the middle of a pattern doesn't match the URL's end.
  assert(!blocks(engineFor("/end^x"), "https://x.example/end"));
});

test("||host^ also covers ports and the end of the host", () => {
  let e = engineFor("||sep.example^");
  assert(blocks(e, "https://sep.example:81/"));
  assert(blocks(e, "https://sep.example"));
});

test("hostname with wildcard", () => {
  let e = engineFor("||ad*.example.com^");
  assert(blocks(e, "https://ad1.example.com/x"));
  assert(blocks(e, "https://adserver.example.com/x"));
  assert(!blocks(e, "https://www.example.com/x"));
});

test("regex filters", () => {
  let e = engineFor("/\\/pixel\\d+\\.gif$/$image");
  assert(blocks(e, "https://x.example/pixel42.gif", "image"));
  assert(blocks(e, "https://x.example/PIXEL42.GIF", "image"));
  assert(!blocks(e, "https://x.example/pixel42.gif", "script"));
  assert(!blocks(e, "https://x.example/pixel.gif", "image"));
  assert(!blocks(e, "https://x.example/pixel42.gif?x", "image"));
});

test("regex with a $ inside and no options", () => {
  let e = engineFor("/\\.example\\/track$/");
  assert(blocks(e, "https://x.example/track"));
  assert(!blocks(e, "https://x.example/tracker"));
});

test("match-case", () => {
  let e = engineFor("/BigAd/$match-case");
  assert(blocks(e, "https://x.example/BigAd/1.png", "image"));
  assert(!blocks(e, "https://x.example/bigad/1.png", "image"));
  let plain = engineFor("BigAd.$match-case");
  assert(blocks(plain, "https://x.example/BigAd.png", "image"));
  assert(!blocks(plain, "https://x.example/bigad.png", "image"));
  let insensitive = engineFor("BigAd.");
  assert(blocks(insensitive, "https://x.example/bigad.png", "image"));
});

test("protocol-only filters", () => {
  let e = engineFor("|http://$image,third-party");
  assert(blocks(e, "http://x.example/a.png", "image"));
  assert(!blocks(e, "https://x.example/a.png", "image"));
  let ws = engineFor("|ws://$third-party");
  assert(blocks(ws, "ws://x.example/socket", "other"));
  assert(!blocks(ws, "https://x.example/socket", "other"));
});

test("non-http(s) URLs are never blocked", () => {
  let e = engineFor("*$image\nexample");
  assert(!blocks(e, "data:image/png;base64,AAAA", "image"));
  assert(!blocks(e, "about:blank", "subdocument"));
  assert(!blocks(e, "moz-extension://example/x.js"));
});

// --- Options ----------------------------------------------------------------

test("content types and ~type negations", () => {
  let e = engineFor("||t.example^$script,image");
  assert(blocks(e, "https://t.example/a", "script"));
  assert(blocks(e, "https://t.example/a", "image"));
  assert(!blocks(e, "https://t.example/a", "stylesheet"));
  let neg = engineFor("||n.example^$~script");
  assert(!blocks(neg, "https://n.example/a", "script"));
  assert(blocks(neg, "https://n.example/a", "image"));
  assert(blocks(neg, "https://n.example/a", "xmlhttprequest"));
});

test("every type option maps to its request type", () => {
  const types = ["script", "image", "stylesheet", "object", "subdocument",
    "xmlhttprequest", "ping", "websocket", "media", "font", "other"];
  for (let t of types) {
    let e = engineFor("||types.example/x$" + t);
    for (let u of types) {
      let url = (u === "websocket" ? "wss" : "https") + "://types.example/x";
      assert.strictEqual(blocks(e, url, u), t === u, "$" + t + " vs " + u);
    }
  }
  // Aliases.
  check("||a.example^$xhr", "https://a.example/", "xmlhttprequest", PAGE, true);
  check("||a.example^$css", "https://a.example/", "stylesheet", PAGE, true);
  check("||a.example^$frame", "https://a.example/", "subdocument", PAGE, true);
  check("||a.example^$xmlhttprequest", "https://a.example/", "fetch", PAGE, true);
  check("||a.example^$xmlhttprequest", "https://a.example/", "beacon", PAGE, true);
});

test("$document only applies to documents", () => {
  let e = engineFor("||doc.example^$document");
  assert(blocks(e, "https://doc.example/", "document", ""));
  assert(!blocks(e, "https://doc.example/a.js", "script"));
  // Other filters don't apply to top-level documents...
  let s = engineFor("||doc.example/path$script\n/doc-path/");
  assert(!blocks(s, "https://doc.example/path", "document", ""));
  assert(!blocks(s, "https://x.example/doc-path/", "document", ""));
  // ...except plain ||host^ ones, as in adblock-rust.
  assert(blocks(engineFor("||doc.example^"), "https://doc.example/", "document", ""));
  // $~document keeps the other types and drops the implicit document match.
  let notDoc = engineFor("||doc.example^$~document");
  assert(!blocks(notDoc, "https://doc.example/", "document", ""));
  assert(blocks(notDoc, "https://doc.example/a.js", "script"));
  assert(blocks(notDoc, "https://doc.example/a.png", "image"));
  let notDocSub = engineFor("/webtracking/*$~document,~subdocument");
  assert(blocks(notDocSub, "https://x.example/webtracking/a.js", "script"));
  assert(!blocks(notDocSub, "https://x.example/webtracking/a", "subdocument"));
});

test("$document exception is reported for top-level loads", () => {
  let e = engineFor("@@||trusted.example^$document");
  let r = e.match({ url: "https://trusted.example/", type: "document", sourceUrl: "" });
  assert.strictEqual(r.block, false);
  assert.strictEqual(r.exception, "@@||trusted.example^$document");
  let r2 = e.match({ url: "https://other.example/", type: "document", sourceUrl: "" });
  assert.strictEqual(r2.exception, null);
});

test("third-party / first-party / ~third-party", () => {
  let tp = "||tp.example.net^$third-party";
  check(tp, "https://tp.example.net/x.js", "script", "https://site.example.org/", true);
  check(tp, "https://tp.example.net/x.js", "script", "https://www.tp.example.net/", false);
  check(tp, "https://tp.example.net/x.js", "script", "https://example.net/", false);
  let fp = "||fp.example.net^$first-party";
  check(fp, "https://fp.example.net/x.js", "script", "https://site.example.org/", false);
  check(fp, "https://fp.example.net/x.js", "script", "https://example.net/", true);
  check("||fp.example.net^$~third-party", "https://fp.example.net/x.js", "script",
    "https://example.net/", true);
  check("||fp.example.net^$1p", "https://fp.example.net/x.js", "script",
    "https://other.example/", false);
  check("||fp.example.net^$3p", "https://fp.example.net/x.js", "script",
    "https://other.example/", true);
});

test("third-party uses registrable domains with multi-label suffixes", () => {
  let tp = "||ads.shop.co.uk^$third-party";
  check(tp, "https://ads.shop.co.uk/x.js", "script", "https://www.shop.co.uk/", false);
  check(tp, "https://ads.shop.co.uk/x.js", "script", "https://www.other.co.uk/", true);
  assert.strictEqual(ShieldsEngine.registrableDomain("a.b.example.co.uk"), "example.co.uk");
  assert.strictEqual(ShieldsEngine.registrableDomain("a.b.example.com"), "example.com");
  assert.strictEqual(ShieldsEngine.registrableDomain("user.github.io"), "user.github.io");
  assert.strictEqual(ShieldsEngine.registrableDomain("192.168.1.1"), "192.168.1.1");
});

test("caller-supplied sourceDomain/requestDomain win", () => {
  let e = engineFor("||cdn.example.net^$third-party");
  let base = { url: "https://cdn.example.net/x.js", type: "script",
               sourceUrl: "https://site.example.net/" };
  assert.strictEqual(e.match(base).block, false);
  assert.strictEqual(e.match(Object.assign({}, base, {
    sourceDomain: "site.example.net", requestDomain: "cdn.example.net" })).block, true);
});

test("empty sourceUrl counts as third-party and has no domain", () => {
  check("||x.example^$third-party", "https://x.example/a", "script", "", true);
  check("||x.example^$first-party", "https://x.example/a", "script", "", false);
  check("||x.example^$domain=a.example", "https://x.example/a", "script", "", false);
  check("||x.example^$domain=~a.example", "https://x.example/a", "script", "", true);
});

test("domain= include, exclude and subdomains", () => {
  let rule = "||regex.example.com^$domain=news.example|~sports.news.example";
  let url = "https://regex.example.com/a.js";
  check(rule, url, "script", "https://news.example/", true);
  check(rule, url, "script", "https://www.news.example/", true);
  check(rule, url, "script", "https://sports.news.example/", false);
  check(rule, url, "script", "https://live.sports.news.example/", false);
  check(rule, url, "script", "https://other.example/", false);
  check(rule, url, "script", "https://notnews.example/", false);
  // Exclusions alone.
  let ex = "||x.example^$domain=~safe.example";
  check(ex, "https://x.example/a", "script", "https://safe.example/", false);
  check(ex, "https://x.example/a", "script", "https://other.example/", true);
  // Domain-only filter (no pattern).
  let only = "$script,domain=only.example";
  check(only, "https://any.example/a.js", "script", "https://only.example/", true);
  check(only, "https://any.example/a.js", "script", "https://else.example/", false);
});

test("domain= entities (name.*)", () => {
  let rule = "||ent.example^$domain=google.*";
  check(rule, "https://ent.example/a", "script", "https://www.google.co.uk/", true);
  check(rule, "https://ent.example/a", "script", "https://google.de/", true);
  check(rule, "https://ent.example/a", "script", "https://google.example.org/", false);
});

test("exceptions beat blocks", () => {
  let e = engineFor([
    "||cdn.example.org/ads/*$script,image",
    "@@||cdn.example.org/ads/allowed.js$script",
  ].join("\n"));
  let r = e.match({ url: "https://cdn.example.org/ads/allowed.js", type: "script",
                    sourceUrl: PAGE });
  assert.strictEqual(r.block, false);
  assert.strictEqual(r.filter, "||cdn.example.org/ads/*$script,image");
  assert.strictEqual(r.exception, "@@||cdn.example.org/ads/allowed.js$script");
  assert(blocks(e, "https://cdn.example.org/ads/other.js"));
  // The exception is for scripts only.
  assert(blocks(e, "https://cdn.example.org/ads/allowed.js", "image"));
});

test("$important beats exceptions", () => {
  let e = engineFor("||strong.example.com^$important\n@@||strong.example.com^");
  let r = e.match({ url: "https://strong.example.com/x", type: "script", sourceUrl: PAGE });
  assert.deepStrictEqual(r, { block: true, important: true,
    filter: "||strong.example.com^$important", exception: null });
  let normal = engineFor("||weak.example.com^\n@@||weak.example.com^");
  assert(!blocks(normal, "https://weak.example.com/x"));
});

test("no match gives an empty result", () => {
  let e = engineFor("||ads.example.com^");
  assert.deepStrictEqual(e.match({ url: "https://www.example.com/", type: "script",
    sourceUrl: PAGE }), { block: false, important: false, filter: null, exception: null });
});

test("badfilter cancels the identical filter, across lists", () => {
  let e = new ShieldsEngine();
  e.addList("||dead.example.com^\n||alive.example.com^$script", { id: "a" });
  e.addList("||dead.example.com^$badfilter", { id: "b" });
  e.finalize();
  assert(!blocks(e, "https://dead.example.com/x"));
  assert(blocks(e, "https://alive.example.com/x"));
  // Options must match exactly.
  let partial = engineFor("||alive.example.com^$script\n||alive.example.com^$badfilter");
  assert(blocks(partial, "https://alive.example.com/x"));
  assert.strictEqual(e.stats().badfiltered, 1);
  e.removeList("b");
  e.finalize();
  assert(blocks(e, "https://dead.example.com/x"));
});

test("unsupported options skip the whole filter", () => {
  const unsupported = [
    "||popups.example.com^$popup",
    "||csp.example.com^$csp=script-src 'none'",
    "||redirect.example.com/x.js$redirect=noopjs",
    "||rr.example.com/x.js$redirect-rule=noopjs",
    "||rp.example.com^$removeparam=utm_source",
    "||rw.example.com^$rewrite=abp-resource:blank-js",
    "||m.example.com^$method=post",
    "||to.example.com^$to=example.org",
    "||dn.example.com^$denyallow=x.example",
    "||ty.example.com^$scirpt",
    "||neg.example.com^$~important",
    "||gh.example.com^$generichide",
    "||re.example.com^$domain=/re\\.example/",
    "||all.example.com^$~script,~image,~stylesheet,~object,~subdocument,~xmlhttprequest,~ping,~websocket,~media,~font,~other",
    "/(?<=a)b/",
    "/(?<name>x)/",
    "/[unclosed/",
    "example.com$$script[src]",
  ];
  let e = engineFor(unsupported.join("\n"));
  let s = e.stats();
  assert.strictEqual(s.unsupported, unsupported.length);
  assert.strictEqual(s.network, 0);
  assert(!blocks(e, "https://popups.example.com/", "subdocument"));
  assert(!blocks(e, "https://redirect.example.com/x.js"));
  assert(!blocks(e, "https://gh.example.com/"));
  assert(!blocks(e, "https://re.example.com/", "script", "https://re.example/"));
});

test("generichide and elemhide must be exceptions", () => {
  let e = engineFor("||x.example^$elemhide");
  assert.strictEqual(e.stats().unsupported, 1);
});

// --- Cosmetic ---------------------------------------------------------------

test("cosmetic: generic and domain-specific selectors", () => {
  let e = engineFor([
    "##.generic-ad",
    "###top-banner",
    "##.generic-ad",
    "example.com##.site-ad",
    "example.com,~shop.example.com##.promo",
  ].join("\n"));
  assert.deepStrictEqual(e.genericSelectors(), [".generic-ad", "#top-banner"]);
  let c = e.cosmetic("www.example.com");
  assert.deepStrictEqual(c.hide.sort(), [".promo", ".site-ad"]);
  assert.strictEqual(c.generic, true);
  assert.deepStrictEqual(c.exceptions, []);
  let shop = e.cosmetic("shop.example.com");
  assert.deepStrictEqual(shop.hide, [".site-ad"]);
  assert.deepStrictEqual(shop.exceptions, [".promo"]);
  assert.deepStrictEqual(e.cosmetic("example.org").hide, []);
});

test("cosmetic: ~host-only rules are generic with an exception", () => {
  let e = engineFor("~nohide.example##.widely-hidden");
  assert.deepStrictEqual(e.genericSelectors(), [".widely-hidden"]);
  assert.deepStrictEqual(e.cosmetic("nohide.example").exceptions, [".widely-hidden"]);
  assert.deepStrictEqual(e.cosmetic("www.nohide.example").exceptions, [".widely-hidden"]);
  assert.deepStrictEqual(e.cosmetic("other.example").exceptions, []);
});

test("cosmetic: #@# cancels generic and specific selectors on the host", () => {
  let e = engineFor("##.generic-ad\nexample.com##.both\nexample.com#@#.generic-ad\n" +
    "sub.example.com#@#.both");
  let c = e.cosmetic("example.com");
  assert.deepStrictEqual(c.exceptions, [".generic-ad"]);
  assert.deepStrictEqual(c.hide, [".both"]);
  let sub = e.cosmetic("sub.example.com");
  assert.deepStrictEqual(sub.hide, []);
  assert.deepStrictEqual(sub.exceptions.sort(), [".both", ".generic-ad"]);
  // The generic list itself is unchanged; the caller removes exceptions.
  assert.deepStrictEqual(e.genericSelectors(), [".generic-ad"]);
});

test("cosmetic: entity hostnames", () => {
  let e = engineFor("news.*##.entity-ad");
  assert.deepStrictEqual(e.cosmetic("news.co.uk").hide, [".entity-ad"]);
  assert.deepStrictEqual(e.cosmetic("www.news.de").hide, [".entity-ad"]);
  assert.deepStrictEqual(e.cosmetic("news.example.com").hide, []);
});

test("cosmetic: $generichide turns off generic hiding only", () => {
  let e = engineFor("##.generic-ad\nquiet.example##.specific\n@@||quiet.example^$generichide");
  let c = e.cosmetic("www.quiet.example");
  assert.strictEqual(c.generic, false);
  assert.deepStrictEqual(c.hide, [".specific"]);
  assert.strictEqual(e.cosmetic("loud.example").generic, true);
  // generichide is not a network exception.
  assert(blocks(engineFor("||quiet.example^\n@@||quiet.example^$generichide"),
    "https://quiet.example/x.js"));
});

test("cosmetic: $elemhide and $document turn off all hiding", () => {
  let e = engineFor("##.generic-ad\nsilent.example,trusted.example##.specific\n" +
    "@@||silent.example^$elemhide\n@@||trusted.example^$document");
  for (let host of ["silent.example", "trusted.example"]) {
    let c = e.cosmetic(host);
    assert.strictEqual(c.generic, false, host);
    assert.deepStrictEqual(c.hide, [], host);
  }
});

test("cosmetic: unsupported syntax is skipped and counted", () => {
  const unsupported = [
    "example.com##+js(nowebrtc)",
    "example.com#?#.ad:-abp-has(.sponsor)",
    "example.com#@?#.ad:-abp-has(.sponsor)",
    "example.com##.ad:has(> .x)",
    "example.com##.ad:has-text(Sponsored)",
    "example.com##.ad:style(display: none !important)",
    "example.com##.ad:remove()",
    "example.com##:xpath(//div)",
    "example.com##.ad:upward(2)",
    "example.com#$#body { color: red }",
    "example.com#%#window.x = 1",
    "example.com##^script:has-text(ads)",
    "#@#.generic-ad",
    "~example.com#@#.x",
    "/example\\.com/##.ad",
    "example.com,/re/##.ad",
    "[$path=/x]example.com##.ad",
    "example.com##.ad { display: none }",
  ];
  let e = engineFor(unsupported.join("\n"));
  assert.strictEqual(e.stats().unsupported, unsupported.length);
  assert.strictEqual(e.stats().cosmetic, 0);
  assert.deepStrictEqual(e.cosmetic("example.com").hide, []);
  assert.deepStrictEqual(e.genericSelectors(), []);
});

// --- Lists, stats, serialisation --------------------------------------------

const FIXTURE = fs.readFileSync(path.join(__dirname, "data", "engine-fixture.txt"), "utf8");

test("fixture stats and comments", () => {
  let e = engineFor(FIXTURE);
  let s = e.stats();
  assert.strictEqual(s.network, 17);
  assert.strictEqual(s.cosmetic, 7);
  assert.strictEqual(s.unsupported, 9);
  assert.deepStrictEqual(s.lists, { t: 24 });
});

test("addList with the same id replaces; removeList removes", () => {
  let e = new ShieldsEngine();
  e.addList("||one.example^", { id: "x" });
  e.addList("||two.example^", { id: "y" });
  e.finalize();
  assert(blocks(e, "https://one.example/"));
  e.addList("||three.example^", { id: "x" });
  e.finalize();
  assert(!blocks(e, "https://one.example/"));
  assert(blocks(e, "https://three.example/"));
  e.removeList("y");
  // match() finalizes again by itself when lists changed.
  assert(!blocks(e, "https://two.example/"));
  assert.deepStrictEqual(e.stats().lists, { x: 1 });
});

test("serialize/deserialize round trip gives identical results", () => {
  let e = new ShieldsEngine();
  e.addList(FIXTURE, { id: "fixture" });
  e.addList("||extra.example^$third-party\n##.extra", { id: "extra" });
  e.finalize();
  let text = e.serialize();
  JSON.parse(text);
  let d = ShieldsEngine.deserialize(text);
  assert.deepStrictEqual(d.stats(), e.stats());
  assert.deepStrictEqual(d.genericSelectors(), e.genericSelectors());
  assert.strictEqual(d.serialize(), text);
  const urls = [
    "https://ads.example.com/x.js", "https://tracker.example.net/t.gif",
    "https://cdn.example.org/ads/allowed.js", "https://cdn.example.org/ads/b.png",
    "https://x.example/banner/1/img", "https://x.example/top-ad-unit.js",
    "https://exact.example.com/start", "https://x.example/a.swf",
    "https://regex.example.com/a", "https://x.example/pixel7.gif",
    "https://strong.example.com/", "https://dead.example.com/",
    "https://extra.example/", "https://trusted.example/", "https://nothing.example/",
  ];
  const types = ["script", "image", "object", "document", "xmlhttprequest"];
  const sources = ["https://news.example/", "https://example.net/", "",
                   "https://sports.news.example/"];
  let n = 0;
  for (let url of urls) {
    for (let type of types) {
      for (let sourceUrl of sources) {
        let q = { url: url, type: type, sourceUrl: sourceUrl };
        assert.deepStrictEqual(d.match(q), e.match(q), JSON.stringify(q));
        n++;
      }
    }
  }
  for (let host of ["example.com", "shop.example.com", "quiet.example", "silent.example",
                    "news.de", "nohide.example", "other.example"]) {
    assert.deepStrictEqual(d.cosmetic(host), e.cosmetic(host), host);
  }
  assert(n > 100);
});

test("deserialize rejects other versions", () => {
  assert.throws(() => ShieldsEngine.deserialize('{"v":999,"lists":[]}'));
});

test("CRLF line endings and surrounding whitespace", () => {
  let e = engineFor("! comment\r\n  ||crlf.example^  \r\n##.crlf\r\n");
  assert(blocks(e, "https://crlf.example/"));
  assert.deepStrictEqual(e.genericSelectors(), [".crlf"]);
  assert.strictEqual(e.stats().unsupported, 0);
});

console.log("engine-test: " + passed + " passed, " + failures.length + " failed");
process.exit(failures.length ? 1 : 0);
