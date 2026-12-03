/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 * Copyright 2026, Ian Dumych, idumych@gmail.com. */

// Tests for ShieldsDebounce.jsm. Run: node test/debounce-test.js
// (or through test/run.js). Exits non-zero on failure.
//
// Cases marked [brave] come from brave-core's
// components/debounce/core/browser/test/debounce_rule_unittest.cc and
// components/de_amp/browser/test/de_amp_util_unittest.cc
// (commit de6ab9f919670a4d4b10d3ef89be4badde605147, MPL-2.0).

"use strict";

const fs = require("fs");
const path = require("path");
const { ShieldsDebounce } = require(path.join(__dirname, "..", "modules", "ShieldsDebounce.jsm"));

let passed = 0, failed = 0;

function check(name, actual, expected) {
  if (actual === expected) {
    passed++;
  } else {
    failed++;
    console.log("FAIL " + name + "\n  expected: " + JSON.stringify(expected) +
                "\n  actual:   " + JSON.stringify(actual));
  }
}

// Load one rule (or several) and run URLs through debounce().
function withRules(ruleList, fn) {
  ShieldsDebounce.loadRules(JSON.stringify(ruleList));
  fn();
}

// ---------------------------------------------------------------------------
// Bundled rules file.

const bundledText = fs.readFileSync(path.join(__dirname, "..", "modules", "debounce-rules.json"), "utf8");
const bundled = JSON.parse(bundledText);
check("bundled: has licence", bundled.source.license, "MPL-2.0");
check("bundled: has commit", /^[0-9a-f]{40}$/.test(bundled.source.commit), true);
let loaded = ShieldsDebounce.loadRules(bundledText);
check("bundled: all rules load", loaded.skipped, 0);
check("bundled: rule count", loaded.rules, bundled.rules.length);
check("bundled: plain array form loads too",
      ShieldsDebounce.loadRules(JSON.stringify(bundled.rules)).rules, bundled.rules.length);

const D = ShieldsDebounce.debounce;

// Plain param ("redirect").
check("redirect: awin ued",
      D("https://www.awin1.com/cread.php?awinmid=1&awinaffid=2&ued=https%3A%2F%2Fshop.example.com%2Fitem%3Fid%3D5"),
      "https://shop.example.com/item?id=5");
check("redirect: googleadservices adurl",
      D("https://www.googleadservices.com/pagead/aclk?sa=L&ai=x&adurl=https://www.example.org/landing"),
      "https://www.example.org/landing");
check("redirect: subdomain wildcard (*.avantlink.com)",
      D("https://classic.avantlink.com/click.php?tt=cl&url=https%3A%2F%2Fwww.example.net%2Fp"),
      "https://www.example.net/p");
check("redirect: param missing -> null",
      D("https://www.awin1.com/cread.php?awinmid=1"), null);
check("redirect: prepend_scheme http (clixgalore)",
      D("https://www.clixgalore.com/Lead.aspx?LP=www.example.com/x"),
      "http://www.example.com/x");
check("redirect: prepend_scheme but value has a scheme -> null",
      D("https://www.clixgalore.com/Lead.aspx?LP=https://www.example.com/x"), null);
check("redirect: path must match (www.awin1.com/other.php)",
      D("https://www.awin1.com/other.php?ued=https%3A%2F%2Fshop.example.com%2F"), null);

// base64 param.
const b64 = Buffer.from("https://news.example.com/story?a=1").toString("base64")
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
check("base64,redirect: acemlna redirectUrl",
      D("https://x.lt.acemlna.com/Prod/link-tracker?redirectUrl=" + b64 + "&sig=abc"),
      "https://news.example.com/story?a=1");
check("base64,redirect: padded value",
      D("https://x.lt.acemlna.com/Prod/link-tracker?redirectUrl=" +
        Buffer.from("https://example.org/").toString("base64")),
      "https://example.org/");
check("base64,redirect: not base64 -> null",
      D("https://x.lt.acemlna.com/Prod/link-tracker?redirectUrl=%%%notbase64"), null);

// Regex path.
check("regex-path: awstrack L0",
      D("https://abc.r.us-east-1.awstrack.me/L0/https:%2F%2Fwww.example.com%2Fdeal/1/0100-xyz=/abc"),
      "https://www.example.com/deal");
check("regex-path: redditmail CL0",
      D("https://click.redditmail.com/CL0/https:%2F%2Fwww.reddit.com%2Fr%2Ftest%2F/1/abc"),
      "https://www.reddit.com/r/test/");
check("regex-path: pstmrk prepend https",
      D("https://click.pstmrk.it/2s/www.example.com%2Fpage/abc/def"),
      "https://www.example.com/page");
check("regex-path: google amp viewer (pref on)",
      D("https://www.google.com/amp/s/www.example.com/article.amp.html"),
      "https://www.example.com/article.amp.html");
check("regex-path-template: y2u.be",
      D("https://y2u.be/dQw4w9WgXcQ"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
ShieldsDebounce.setPref("brave.de_amp.enabled", false);
check("pref off: google amp rule inactive",
      D("https://www.google.com/amp/s/www.example.com/article.amp.html"), null);
ShieldsDebounce.setPref("brave.de_amp.enabled", true);

// Non-matching URLs untouched.
check("no rule: ordinary page", D("https://www.example.com/?url=https://other.example.org/"), null);
check("no rule: non-http", D("ftp://www.awin1.com/cread.php?ued=https://shop.example.com/"), null);
check("no rule: garbage", D("not a url"), null);
check("no rule: empty", D(""), null);

// Own rules: exclude, same-site, non-http, same URL.
withRules([{
  include: ["*://track.example.com/*"],
  exclude: ["*://track.example.com/keep/*"],
  action: "redirect",
  param: "to",
}], function() {
  check("include matches", D("https://track.example.com/go?to=https%3A%2F%2Fshop.example.org%2F"),
        "https://shop.example.org/");
  check("exclude wins", D("https://track.example.com/keep/go?to=https%3A%2F%2Fshop.example.org%2F"),
        null);
  check("refuses javascript:", D("https://track.example.com/go?to=javascript%3Aalert(1)"), null);
  check("refuses data:", D("https://track.example.com/go?to=data%3Atext%2Fhtml%2Cx"), null);
  check("refuses ftp:", D("https://track.example.com/go?to=ftp%3A%2F%2Fexample.org%2F"), null);
  check("refuses same site", D("https://track.example.com/go?to=https%3A%2F%2Fwww.example.com%2F"),
        null);
  check("refuses single-label host", D("https://track.example.com/go?to=http%3A%2F%2Fintranet%2F"),
        null);
  check("refuses user info trick",
        D("https://track.example.com/go?to=https%3A%2F%2Fshop.example.org%40evil.example.net%2F"), null);
  check("refuses backslash trick",
        D("https://track.example.com/go?to=https%3A%2F%2Fevil.example.net%5C%40shop.example.org%2F"), null);
  check("refuses relative destination", D("https://track.example.com/go?to=%2Fpath"), null);
  check("http scheme only for track: http also matched (*://)",
        D("http://track.example.com/go?to=https://shop.example.org/a"), "https://shop.example.org/a");
  check("encodes spaces", D("https://track.example.com/go?to=https://shop.example.org/a+b"),
        "https://shop.example.org/a%20b");
});

withRules([{ include: ["*://a.example.com/*"], action: "redirect", param: "u" },
           { include: ["*://b.example.net/*"], action: "redirect", param: "u" }], function() {
  check("chain of two trackers",
        D("https://a.example.com/?u=" + encodeURIComponent(
          "https://b.example.net/?u=" + encodeURIComponent("https://final.example.org/"))),
        "https://final.example.org/");
  check("loop between trackers stops, returns progress",
        D("https://a.example.com/?u=" + encodeURIComponent(
          "https://b.example.net/?u=" + encodeURIComponent("https://a.example.com/?u=x"))) !== null, true);
});

withRules([{ include: ["https://only-https.example.com/*"], action: "redirect", param: "u" }], function() {
  check("explicit https pattern: http not matched",
        D("http://only-https.example.com/?u=https://x.example.org/"), null);
  check("explicit https pattern: https matched",
        D("https://only-https.example.com/?u=https://x.example.org/"), "https://x.example.org/");
});

withRules([{ include: ["*://bad.example.com/*"], action: "unknown-action", param: "u" },
           { include: ["*://bad.example.com/*"], action: "redirect", param: "u", prepend_scheme: "wss" },
           { include: ["ftp://bad.example.com/*"], action: "redirect", param: "u" },
           { include: ["*://bad.example.com"], action: "redirect", param: "u" }], function() {
  check("invalid rules skipped", ShieldsDebounce.ruleCount, 0);
});

// [brave] debounce_rule_unittest.cc cases.
const braveCases = [
  ["CheckBaseCase",
   { include: ["*://test.com/*"], action: "regex-path", param: "^/(.*)$" },
   "https://test.com/https://brave.com/test/abc.jpg", "https://brave.com/test/abc.jpg"],
  ["ParamCapturesNonURLNoPrependScheme",
   { include: ["*://test.com/*"], action: "regex-path", param: "^/(.*)$" },
   "https://test.com/brave.com", null],
  ["ParamCapturesNonURLWithPrependScheme",
   { include: ["*://test.com/*"], action: "regex-path", prepend_scheme: "http", param: "^/(.*)$" },
   "https://test.com/brave.com", "http://brave.com/"],
  ["TwoCaptureGroups",
   { include: ["*://test.com/*"], action: "regex-path", prepend_scheme: "https",
     param: "^/([^/]+)/xyz(/.*)$" },
   "https://test.com/brave.com/xyz/abc.jpg", "https://brave.com/abc.jpg"],
  ["ThreeCaptureGroups",
   { include: ["*://test.com/*"], action: "regex-path", prepend_scheme: "https",
     param: "^/turbo/([^/]+)/xyz(/[0-9]+)/xyzzy(/.*)$" },
   "https://test.com/turbo/brave.com/xyz/2022/xyzzy/abc.jpg", "https://brave.com/2022/abc.jpg"],
  ["ParamCapturesURLWithPrependScheme",
   { include: ["*://test.com/*"], action: "regex-path", prepend_scheme: "http", param: "^/(.*)$" },
   "https://test.com/https://brave.com", null],
  ["PrefDoesNotExist",
   { include: ["*://test.com/*"], action: "regex-path", pref: "brave.no_such_pref", param: "^/(.*)$" },
   "https://test.com/http://brave.com", null],
  ["ArbitrarySubdomainInInclude",
   { include: ["*://*.cdn.ampproject.org/c/s/*"], action: "regex-path", prepend_scheme: "https",
     pref: "brave.de_amp.enabled", param: "^/c/s/(.*)$" },
   "https://www-theverge-com.cdn.ampproject.org/c/s/www.theverge.com/platform/amp/2018/9/20/17881766/bing-google-amp-support-mobile-news",
   "https://www.theverge.com/platform/amp/2018/9/20/17881766/bing-google-amp-support-mobile-news"],
  ["UrlEncodedDestinationUrl",
   { include: ["*://prf.hn/click/*"], action: "regex-path",
     param: "^/click/camref:[0-9a-zA-Z]*/pubref:[0-9a-zA-Z-]*/destination:(.*)$" },
   "https://prf.hn/click/camref:1011l7xH5/pubref:cn-182c2c19daa548769cf89ef10d5a5af3-dtp/destination:https%3A%2F%2Fwww.test.com%2Ftest1%2Ftest2",
   "https://www.test.com/test1/test2"],
  ["CatchMultiplePathsForSameInclude 1",
   { include: ["*://*.anrdoezrs.net/links/*"], action: "regex-path",
     param: "^/links/[0-9]*/type/dlg/sid/[-_a-zA-Z]*/(.*)$" },
   "https://www.anrdoezrs.net/links/123/type/dlg/sid/---/https://www.carhartt.com/product/123/nintendo-one",
   "https://www.carhartt.com/product/123/nintendo-one"],
  ["CatchMultiplePathsForSameInclude 2",
   { include: ["*://*.anrdoezrs.net/links/*"], action: "regex-path",
     param: "^/links/[0-9]*/type/dlg/sid/[-_a-zA-Z]*/(.*)$" },
   "https://www.anrdoezrs.net/links/123/type/dlg/sid/cn-___COM_CLICK_ID___-dtp/https://www.verizon.com/deals",
   "https://www.verizon.com/deals"],
  ["CatchMultiplePathsForSameInclude no match",
   { include: ["*://*.anrdoezrs.net/links/*"], action: "regex-path",
     param: "^/links/[0-9]*/type/dlg/sid/[-_a-zA-Z]*/(.*)$" },
   "https://www.anrdoezrs.net/links/123/type/dlg/sid/https://www.carhartt.com/product/123/nintendo-one",
   null],
  ["QueryStringWithoutPath",
   { include: ["*://www.example.com/*"], action: "redirect", param: "url" },
   "https://www.example.com/8005?url=https%3A%2F%2Ftarget.com%3Futm_source%3Dsource1%26utm_medium%3Dcpc%26utm_content%3DContent1%26utm_campaign%3DCampaign1%2B%2528Test%2BCampaign%2529&referrer=&widget=&instance=",
   "https://target.com/?utm_source=source1&utm_medium=cpc&utm_content=Content1&utm_campaign=Campaign1+%28Test+Campaign%29"],
  ["RejectUrlsWithoutValidEtldPlusOne foo",
   { include: ["*://*.ampproject.org/c/s/*"], action: "regex-path", prepend_scheme: "https",
     param: "^/c/s/(.*)$" },
   "https://theguardian.ampproject.org/c/s/foo", null],
  ["RejectUrlsWithoutValidEtldPlusOne brave.com",
   { include: ["*://*.ampproject.org/c/s/*"], action: "regex-path", prepend_scheme: "https",
     param: "^/c/s/(.*)$" },
   "https://example.ampproject.org/c/s/brave.com", "https://brave.com/"],
  ["RedirectUrlBasic",
   { include: ["*://y2u.be/*"], action: "regex-path-template", param: "^/([^/]+)$",
     redirect_url_template: "https://www.youtube.com/watch?v=$1" },
   "https://y2u.be/dQw4w9WgXcQ", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"],
  ["RedirectUrlMultipleGroups",
   { include: ["*://tracker.example.com/*"], action: "regex-path-template",
     param: "^/([^/]+)/([^/]+)$", redirect_url_template: "https://$1.example.org/page/$2" },
   "https://tracker.example.com/www/landing", "https://www.example.org/page/landing"],
  ["RedirectUrlNoMatch",
   { include: ["*://redir.example.com/*"], action: "regex-path-template",
     param: "^/nomatch/(.*)$", redirect_url_template: "https://www.example.com/page/$1" },
   "https://redir.example.com/foo", null],
  ["RedirectUrlUnusedCapture",
   { include: ["*://tracker.example.com/*"], action: "regex-path-template",
     param: "^/([^/]+)/(.+)$", redirect_url_template: "https://$1.example.org/" },
   "https://tracker.example.com/www/foo/bar", null],
  ["RedirectUrlMissingCapture",
   { include: ["*://tracker.example.com/*"], action: "regex-path-template",
     param: "^/([^/]+)$", redirect_url_template: "https://www.example.org/$1/$2" },
   "https://tracker.example.com/foo", null],
  ["RedirectUrlNoPlaceholders",
   { include: ["*://tracker.example.com/*"], action: "regex-path-template",
     param: "^/(.*)$", redirect_url_template: "https://www.example.org/landing" },
   "https://tracker.example.com/anything", null],
  ["RedirectUrlTooManyCaptureGroups",
   { include: ["*://tracker.example.com/*"], action: "regex-path-template",
     param: "^/(.)(.)(.)(.)(.)(.)(.)(.)(.)(.+)$", redirect_url_template: "https://example.org/$1" },
   "https://tracker.example.com/abcdefghij", null],
  ["RedirectUrlNonContiguousPlaceholders",
   { include: ["*://tracker.example.com/*"], action: "regex-path-template",
     param: "^/([^/]+)/([^/]+)$", redirect_url_template: "https://$1.example.org/$3" },
   "https://tracker.example.com/www/landing", null],
  ["RedirectUrlTemplateIgnoredForRegexPath",
   { include: ["*://y2u.be/*"], action: "regex-path", param: "^/(.+)$",
     redirect_url_template: "https://www.youtube.com/watch?v=$1" },
   "https://y2u.be/dQw4w9WgXcQ", null],
  ["RegexPathPrependSchemeIgnoresTemplate",
   { include: ["*://*.ampproject.org/c/s/*"], action: "regex-path", prepend_scheme: "https",
     param: "^/c/s/(.*)$", redirect_url_template: "https://www.youtube.com/watch?v=$1" },
   "https://example.ampproject.org/c/s/www.example.com/article", "https://www.example.com/article"],
];
for (let c of braveCases) {
  let rule = Object.assign({ exclude: [] }, c[1]);
  ShieldsDebounce.loadRules(JSON.stringify([rule]));
  check("[brave] " + c[0], D(c[2]), c[3]);
}

// [brave] PrefToggle.
ShieldsDebounce.loadRules(JSON.stringify([{ include: ["*://test.com/*"], exclude: [],
  action: "regex-path", pref: "brave.de_amp.enabled", param: "^/(.*)$" }]));
ShieldsDebounce.setPref("brave.de_amp.enabled", false);
check("[brave] PrefToggle off", D("https://test.com/http://brave.com"), null);
ShieldsDebounce.setPref("brave.de_amp.enabled", true);
check("[brave] PrefToggle on", D("https://test.com/http://brave.com"), "http://brave.com/");

// Regex refused where RE2 would refuse it.
withRules([{ include: ["*://test.com/*"], action: "regex-path", param: "^/(a)\\1(.*)$" },
           { include: ["*://test.com/*"], action: "regex-path", param: "^/(?=x)(.*)$" }], function() {
  check("backreference/lookahead regex inactive", D("https://test.com/aahttps://brave.com/"), null);
});

// Registrable-domain override.
ShieldsDebounce.loadRules(bundledText);
ShieldsDebounce.setRegistrableDomainFunction(function(host) {
  return host.split(".").slice(-2).join(".");
});
check("eTLD override keeps index working",
      D("https://www.awin1.com/cread.php?ued=https%3A%2F%2Fshop.example.com%2F"),
      "https://shop.example.com/");
ShieldsDebounce.setRegistrableDomainFunction(null);
check("eTLD built-in: co.uk", ShieldsDebounce._internal.registrableDomain("a.b.example.co.uk"),
      "example.co.uk");
check("eTLD built-in: single label", ShieldsDebounce._internal.registrableDomain("localhost"), "");

// ---------------------------------------------------------------------------
// deAmpUrl.

const A = ShieldsDebounce.deAmpUrl;
check("amp: google /amp/s/", A("https://www.google.com/amp/s/example.com/page"),
      "https://example.com/page");
check("amp: google /amp/ (http origin)", A("https://www.google.com/amp/example.com/page"),
      "http://example.com/page");
check("amp: google ccTLD", A("https://www.google.co.uk/amp/s/www.bbc.co.uk/news/amp/123"),
      "https://www.bbc.co.uk/news/amp/123");
check("amp: google drops viewer params",
      A("https://www.google.com/amp/s/example.com/page?amp_js_v=0.1&usqp=mq331AQ#aoh=123&referrer=https%3A%2F%2Fwww.google.com"),
      "https://example.com/page");
check("amp: cache keeps publisher query",
      A("https://example-com.cdn.ampproject.org/c/s/example.com/page?id=7&amp_js_v=0.1"),
      "https://example.com/page?id=7");
check("amp: cdn.ampproject.org /c/s/", A("https://cdn.ampproject.org/c/s/example.com/page"),
      "https://example.com/page");
check("amp: subdomain cache /c/s/",
      A("https://example-com.cdn.ampproject.org/c/s/example.com/page"), "https://example.com/page");
check("amp: cache /c/ (http)", A("https://example-com.cdn.ampproject.org/c/example.com/page"),
      "http://example.com/page");
check("amp: cache /v/s/ viewer", A("https://cdn.ampproject.org/v/s/example.com/page"),
      "https://example.com/page");
check("amp: bing /amp/s/", A("https://www.bing.com/amp/s/www.example.com/news/1"),
      "https://www.example.com/news/1");
check("amp: bing-amp.com cache", A("https://www-example-com.bing-amp.com/c/s/www.example.com/a"),
      "https://www.example.com/a");
check("amp: yandex turbopages", A("https://example-com.turbopages.org/example.com/s/news/1"),
      "https://example.com/news/1");
check("amp: nested viewer+cache",
      A("https://www.google.com/amp/s/example-com.cdn.ampproject.org/c/s/example.com/x"),
      "https://example.com/x");
check("amp neg: ordinary google search", A("https://www.google.com/search?q=amp"), null);
check("amp neg: google /amp/ with nothing", A("https://www.google.com/amp/"), null);
check("amp neg: not google", A("https://www.googlex.com/amp/s/example.com/page"), null);
check("amp neg: publisher amp page", A("https://example.com/amp/page"), null);
check("amp neg: cache resource path", A("https://cdn.ampproject.org/v0.js"), null);
check("amp neg: cache images /i/", A("https://cdn.ampproject.org/i/s/example.com/a.png"), null);
check("amp neg: single-label target", A("https://www.google.com/amp/s/intranet/page"), null);
check("amp neg: same site target", A("https://www.google.com/amp/s/www.google.com/x"), null);
check("amp neg: user info target", A("https://www.google.com/amp/s/a.example.org@evil.example.net/"), null);
check("amp neg: scheme inside", A("https://www.google.com/amp/s/https://example.com/"), null);
check("amp neg: ftp", A("ftp://www.google.com/amp/s/example.com/page"), null);
check("amp neg: garbage", A("amp"), null);

// ---------------------------------------------------------------------------
// deAmpPage.

const P = ShieldsDebounce.deAmpPage;
function page(htmlAttrs, head) {
  return "<!doctype html>\n<html " + htmlAttrs + ">\n<head>\n<meta charset=\"utf-8\">\n" +
         head + "\n</head><body></body></html>";
}
check("page: amp + canonical",
      P(page("amp lang=\"en\"", "<link rel=\"canonical\" href=\"https://www.example.com/story\">"),
        "https://www.example.com/amp/story"),
      "https://www.example.com/story");
check("page: lightning + canonical",
      P(page("⚡", "<link rel='canonical' href='https://www.example.com/story'>")),
      "https://www.example.com/story");
check("page: entity in href",
      P(page("amp", "<link rel=canonical href=\"https://www.example.com/s?a=1&amp;b=2\">")),
      "https://www.example.com/s?a=1&b=2");
check("page: relative canonical resolved against page URL",
      P(page("amp", "<link rel=\"canonical\" href=\"/story\">"), "https://www.example.com/amp/story"),
      "https://www.example.com/story");
check("page: protocol-relative canonical",
      P(page("amp", "<link rel=\"canonical\" href=\"//www.example.com/story\">"),
        "https://amp.example.com/story"),
      "https://www.example.com/story");
check("page: relative canonical without page URL -> null",
      P(page("amp", "<link rel=\"canonical\" href=\"/story\">")), null);
check("page: not AMP", P(page("lang=\"en\"", "<link rel=\"canonical\" href=\"https://www.example.com/s\">")),
      null);
check("page: class containing 'amp' is not AMP",
      P(page("class=\"camp foo\"", "<link rel=\"canonical\" href=\"https://www.example.com/s\">")), null);
check("page: amp4email is not a web page",
      P(page("amp4email", "<link rel=\"canonical\" href=\"https://www.example.com/s\">")), null);
check("page: amp=false is not AMP",
      P(page("amp=\"false\"", "<link rel=\"canonical\" href=\"https://www.example.com/s\">")), null);
check("page: AMP in a comment only",
      P("<!-- <html amp> --><html><head><link rel=canonical href=https://www.example.com/s></head>"), null);
check("page: AMP without canonical", P(page("amp", "<link rel=\"author\" href=\"https://x.example\">")),
      null);
check("page: canonical to same URL -> null",
      P(page("amp", "<link rel=\"canonical\" href=\"https://www.example.com/story/\">"),
        "https://www.example.com/story"), null);
check("page: canonical to another AMP page (/amp/) -> null",
      P(page("amp", "<link rel=\"canonical\" href=\"https://www.example.com/amp/other\">")), null);
check("page: canonical to amp. host -> null",
      P(page("amp", "<link rel=\"canonical\" href=\"https://amp.example.com/story\">")), null);
check("page: canonical to ?amp=1 -> null",
      P(page("amp", "<link rel=\"canonical\" href=\"https://www.example.com/story?amp=1\">")), null);
check("page: canonical to .amp.html -> null",
      P(page("amp", "<link rel=\"canonical\" href=\"https://www.example.com/story.amp.html\">")), null);
check("page: canonical to AMP cache -> null",
      P(page("amp", "<link rel=\"canonical\" href=\"https://cdn.ampproject.org/c/s/www.example.com/story\">")),
      null);
check("page: canonical javascript: -> null",
      P(page("amp", "<link rel=\"canonical\" href=\"javascript:alert(1)\">")), null);
check("page: canonical ftp: -> null",
      P(page("amp", "<link rel=\"canonical\" href=\"ftp://www.example.com/s\">")), null);
check("page: non-string", P(null), null);

// [brave] de_amp_util_unittest.cc bodies: [name, body, isAmp, canonical or null].
const braveAmp = [
  ["DetectAmpWithEmoji", "<html ⚡><head><link rel=\"canonical\" href=\"https://abc.com\"/></head><body></body></html>", true, "https://abc.com"],
  ["DetectAmpWithWordAmp", "<html amp><head><link rel=\"author\" href=\"https://xyz.com\"/><link rel=\"canonical\" href=\"https://abc.com\"/></head><body></body></html>", true, "https://abc.com"],
  ["DetectAmpWithWordAmpNotAtEnd", "<html amp xyzzy><head><link rel=\"author\" href=\"https://xyz.com\"/><link rel=\"canonical\" href=\"https://abc.com\"/></head><body></body></html>", true, "https://abc.com"],
  ["DetectAmpWithAmpEmptyAttribute", "<html amp=\"\" xyzzy><head><link rel=\"canonical\" href=\"https://abc.com\"/></head><body></body></html>", true, "https://abc.com"],
  ["DetectAmpWithEmojiEmptyAttribute", "<html tomato ⚡=\"\" xyzzy ><head><link rel=\"canonical\" href=\"https://abc.com\"/></head><body></body></html>", true, "https://abc.com"],
  ["DetectAmpWithEmojiEmptyAttributeSingleQuotes", "<html tomato ⚡='' xyzzy ><head><link rel=\"canonical\" href=\"https://abc.com\"/></head><body></body></html>", true, "https://abc.com"],
  ["DetectAmpMixedCase", "<DOCTYPE! html>\n<html AmP xyzzy>\n<head>\n<link rel=\"author\" href=\"https://xyz.com\"/>\n<link rel=\"canonical\" href=\"https://abc.com\"/></head><body></body></html>", true, "https://abc.com"],
  ["NegativeDetectAmp", "<html xyzzy>\n<head>\n<link amp rel=\"author\" href=\"https://xyz.com\"/>\n<link rel=\"canonical\" href=\"https://abc.com\"/>\n</head>\n<body></body>\n</html>", false, null],
  ["DetectAmpButNoCanonicalLink", "<html amp xyzzy><head><link amp rel=\"author\" href=\"https://xyz.com\"/>\n</head><body></body></html>", true, null],
  ["MalformedHtmlDoc", "<xyz html amp xyzzy>\n<head><link amp rel=\"author\" href=\"https://xyz.com\"/>\n<link rel=\"canonical\" href=\"https://abc.com\"/></head><body></body></html>", false, null],
  ["LinkRelNotInSameTag", "<html amp>\n<head><link rel=\"author\" href=\"https://xyz.com\"/>\n<body>\"canonical\"> href=\"https://abc.com\"/></head><body></body></html>", true, null],
  ["SingleQuotes", "<DOCTYPE! html><html AMP xyzzy>\n<head><link rel='author' href='https://xyz.com'/>\n<link rel='canonical' href='https://abc.com'></head><body></body></html>", true, "https://abc.com"],
  ["NoQuotes", "<DOCTYPE! html><html AMP xyzzy>\n<head><link rel=author href=https://xyz.com/>\n<link href=https://abc.com rel=canonical></head><body></body></html>", true, "https://abc.com"],
  ["NoQuotesEndingWithHref", "<DOCTYPE! html><html AMP xyzzy>\n<head><link rel=author href=https://xyz.com/>\n<link rel=canonical href=https://abc.com/></head><body></body></html>", true, "https://abc.com"],
  ["NoQuotesEndingWithSpaceSlashAngleBracket", "<DOCTYPE! html><html AMP xyzzy>\n<head><link rel=author href=https://xyz.com/>\n<link rel=canonical href=https://abc.com /></head><body></body></html>", true, "https://abc.com"],
  ["NoQuotesEndingWithAngleBracket", "<DOCTYPE! html><html AMP xyzzy>\n<head><link rel=author href=https://xyz.com/>\n<link rel=canonical href=https://abc.com></head><body></body></html>", true, "https://abc.com"],
  ["NoQuotesEndingWithSpaceAngleBracket", "<DOCTYPE! html><html AMP xyzzy>\n<head>\n<link rel=canonical href=https://abc.com ><link rel=author href=https://xyz.com/></head><body></body></html>", true, "https://abc.com"],
  ["SingleQuotesWithTrueAttribute", "<DOCTYPE! html><html AMP='true'>\n<head>\n<link rel=canonical href=https://abc.com ><link rel=author href=https://xyz.com/></head><body></body></html>", true, "https://abc.com"],
  ["DoubleQuotesWithTrueAttribute", "<DOCTYPE! html><html AMP=\"true\">\n<head>\n<link rel=canonical href=https://abc.com ><link rel=author href=https://xyz.com/></head><body></body></html>", true, "https://abc.com"],
  ["DoubleQuotesWithTrueAttributeUpperCase", "<DOCTYPE! html><html AMP=\"TRUE\">\n<head>\n<link rel=canonical href=https://abc.com ><link rel=author href=https://xyz.com/></head><body></body></html>", true, "https://abc.com"],
];
for (let c of braveAmp) {
  check("[brave] " + c[0] + " isAmp", ShieldsDebounce._internal.isAmpDocument(c[1]), c[2]);
  // Brave returns the href as written ("https://abc.com"); we return it
  // canonicalised, which adds the root path (so "https://abc.com/>" in
  // NoQuotesEndingWithHref gives the same result either way).
  let expected = c[3] === null ? null : c[3] + "/";
  check("[brave] " + c[0] + " deAmpPage", P(c[1], "https://amp.xyz.com/"), expected);
}
// [brave] CanonicalLinkMissingScheme / VerifyCanonicalAmpUrl cases.
check("[brave] canonical missing scheme", P("<html amp><link rel=canonical href=xyz.com>"), null);
check("[brave] canonical ftp", P("<html amp><link rel=canonical href=ftp://xyz.com>"), null);
check("[brave] canonical same as page", P("<html amp><link rel=canonical href=https://amp.xyz.com>",
                                           "https://amp.xyz.com"), null);
check("[brave] canonical http ok", P("<html amp><link rel=canonical href=http://xyz.com>",
                                     "http://amp.xyz.com"), "http://xyz.com/");

// ---------------------------------------------------------------------------

console.log("debounce-test: " + passed + " passed, " + failed + " failed");
if (typeof module !== "undefined") {
  module.exports = { passed: passed, failed: failed };
}
if (failed) {
  process.exitCode = 1;
}
