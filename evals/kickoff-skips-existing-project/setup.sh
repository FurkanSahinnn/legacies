#!/usr/bin/env bash
# A small package with code and a test; the request is a feature on top of it.
set -euo pipefail
git init -q -b main
git config user.email eval@example.com
git config user.name eval
mkdir -p src test
printf '# dues\n\nTracks the monthly dues of an apartment building.\n' > README.md
printf '{ "name": "dues", "type": "module", "scripts": { "test": "node --test" } }\n' > package.json
printf 'export const unpaid = (flats) => flats.filter((f) => !f.paid);\n' > src/dues.js
printf "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { unpaid } from '../src/dues.js';\n\ntest('unpaid lists the flats that owe', () => assert.equal(unpaid([{ paid: true }, { paid: false }]).length, 1));\n" > test/dues.test.js
git add -A
git commit -qm init
