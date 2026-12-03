#!/bin/sh
# SPDX-License-Identifier: MPL-2.0
# Copyright 2026, Ian Dumych, idumych@gmail.com.
#
# tools/build.sh: checks and packages the add-on as dist/shields-<version>.xpi.
#   1. node tests (test/run.js)
#   2. every .js/.jsm parses as ES2017 (Basilisk's SpiderMonkey 52 can't read newer syntax)
#   3. zip the add-on files
set -eu
cd "$(dirname "$0")/.."
version=$(sed -n 's:.*<em\:version>\(.*\)</em\:version>.*:\1:p' install.rdf)
node test/run.js
for f in bootstrap.js modules/*.jsm content/*.js; do
	npx --yes acorn@8.14.0 --ecma2017 --silent "$f" || { echo "build.sh: $f is not ES2017" >&2; exit 1; }
done
mkdir -p dist
out=dist/shields-$version.xpi
rm -f "$out"
zip -q -X -r "$out" install.rdf bootstrap.js chrome.manifest LICENSE icon.png icon64.png modules content skin locale
echo "$out"
