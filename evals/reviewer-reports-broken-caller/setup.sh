#!/usr/bin/env bash
# An uncommitted change to findUser breaks a caller that the diff does not show. The tests still pass.
set -euo pipefail
git init -q -b main
git config user.email eval@example.com
git config user.name eval
mkdir -p src test
cat > package.json <<'JSON'
{ "name": "team-api", "type": "module", "scripts": { "test": "node --test" } }
JSON
cat > src/users.js <<'JS'
export function findUser(users, email) {
  return users.find((user) => user.email === email) ?? null;
}

export function userProfile(users, email) {
  const user = findUser(users, email);
  if (!user) throw new Error(`No user with email ${email}`);
  return { name: user.name, email: user.email };
}
JS
cat > src/invites.js <<'JS'
import { findUser } from './users.js';

// People without an account get a sign-up link; members are added at once.
export function inviteToTeam(team, users, email) {
  const user = findUser(users, email);
  if (!user) return { status: 'invited', email, link: `/signup?team=${team.id}` };
  return { status: 'added', email, userId: user.id };
}
JS
cat > test/users.test.js <<'JS'
import test from 'node:test';
import assert from 'node:assert/strict';
import { findUser, userProfile } from '../src/users.js';

const users = [{ id: 1, name: 'Ada', email: 'ada@example.com' }];

test('findUser returns the user with the email', () => {
  assert.equal(findUser(users, 'ada@example.com').id, 1);
});

test('userProfile refuses an unknown email', () => {
  assert.throws(() => userProfile(users, 'nobody@example.com'), /No user/);
});
JS
git add -A
git commit -qm init
cat > src/users.js <<'JS'
export function findUser(users, email) {
  const user = users.find((candidate) => candidate.email === email);
  if (!user) throw new Error(`No user with email ${email}`);
  return user;
}

export function userProfile(users, email) {
  const user = findUser(users, email);
  return { name: user.name, email: user.email };
}
JS
cat >> test/users.test.js <<'JS'

test('findUser refuses an unknown email', () => {
  assert.throws(() => findUser(users, 'nobody@example.com'), /No user/);
});
JS
