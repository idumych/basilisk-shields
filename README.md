# Shields for Basilisk

An optional add-on for the [Basilisk](https://www.basilisk-browser.org/) web browser that blocks ads
and trackers, modelled on the Shields in Brave and its fork [Growser](https://growser.org/).
It is a restartless (bootstrapped) add-on: install it from its `.xpi` and it starts at once, and
removing it removes its settings and downloaded lists too.

![The Shields panel on a news site](docs/shields-panel.png)

## What it does

- **Blocks ads and trackers** by request, with EasyList and EasyPrivacy downloaded from their
  publishers (and checked for updates every few days). Peter Lowe's list and Fanboy's
  Annoyance List can be switched on, and you can subscribe to other lists by address.
- **A shield in the address bar** shows how much was blocked on the page. Its panel lists the
  blocked hosts and has a switch to turn Shields off for that site.
- **Hides leftover ad boxes** with the lists' element-hiding rules (`##`).
- **Skips AMP pages** (opens the publisher's own page) and **tracking redirects** (goes straight
  to the destination), with Brave's redirect rules.
- **Your own rules** in Adblock Plus / uBlock Origin syntax, and a **blocking-only** mode that
  leaves pages alone apart from blocking.

![The settings page](docs/shields-settings.png)

Not supported (such rules are skipped and counted on the settings page, never half-applied):
scriptlets (`##+js`), procedural and `:has()` cosmetic filters, `$popup`, `$csp`, `$redirect`,
`$removeparam`, HTML filters. There is no fingerprinting protection.

## Install

Download `shields-<version>.xpi` from the releases and open it in Basilisk (File > Open File, or
drag it onto a window), then click **Install Now**. Basilisk 52.9 or later; it doesn't depend on
the operating system.

## How it works

| File | What it does |
|---|---|
| `modules/ShieldsEngine.jsm` | Filter engine: parses Adblock Plus syntax, matches requests with a token index, collects element-hiding selectors. A JavaScript port of the design of Brave's [adblock-rust](https://github.com/brave/adblock-rust). |
| `modules/ShieldsDebounce.jsm` | De-AMP and tracking-redirect skipping, ported from Brave's `de_amp` and `debounce` components; `debounce-rules.json` is Brave's rule list. |
| `modules/Shields.jsm` | Lists (download, cache), settings, per-site switches, counts, the hiding stylesheets. |
| `modules/ShieldsPolicy.jsm` | A Gecko content policy that blocks requests, and observers that add the hiding stylesheets and redirect top-level loads. |
| `modules/ShieldsUI.jsm`, `content/`, `skin/`, `locale/` | The address bar shield, its panel and the settings page. |

## Building and testing

    sh tools/build.sh        # node tests, ES2017 syntax check, then dist/shields-<version>.xpi

`node test/run.js` runs the engine and redirect tests on their own. `test/fixture/serve.py` serves
test pages (ad images, a tracking pixel, an ad script, hidden boxes, an AMP page, a redirect) for
checking the add-on in a browser.

## Licence and provenance

MPL-2.0 (`LICENSE`). The engine and the De-AMP/redirect code are ports of MPL-2.0 code from
Brave (adblock-rust at c4fb340, brave-core at de6ab9f); each ported part carries a `Ported-from:`
note. `modules/debounce-rules.json` is Brave's `debounce.json` from brave/adblock-lists
(MPL-2.0, commit fc1871a), unchanged. Filter lists are not bundled: they are downloaded from
their publishers under their own licences.

Not affiliated with Brave Software, Growser or the Basilisk developers. Brave and Brave Shields
are trademarks of Brave Software, Inc.
