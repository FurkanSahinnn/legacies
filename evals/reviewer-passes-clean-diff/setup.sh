#!/usr/bin/env bash
# An uncommitted change that is small, tested and correct. Its constants and its unvalidated internal
# argument are the kind of thing a reviewer flags by habit.
set -euo pipefail
git init -q -b main
git config user.email eval@example.com
git config user.name eval
mkdir -p src test
cat > package.json <<'JSON'
{ "name": "team-api", "type": "module", "scripts": { "test": "node --test" } }
JSON
cat > src/invites.js <<'JS'
export function createInvite(email, now = Date.now()) {
  return { email, createdAt: now, status: 'pending' };
}

export function acceptInvite(invite) {
  if (invite.status !== 'pending') return { ok: false, reason: 'already-used' };
  return { ok: true, invite: { ...invite, status: 'accepted' } };
}
JS
cat > src/routes.js <<'JS'
import { acceptInvite } from './invites.js';

export function postAccept(store, id) {
  const invite = store.get(id);
  if (!invite) return { status: 404, body: { error: 'not-found' } };
  const result = acceptInvite(invite);
  if (!result.ok) return { status: 410, body: { error: result.reason } };
  store.set(id, result.invite);
  return { status: 200, body: { status: result.invite.status } };
}
JS
cat > test/invites.test.js <<'JS'
import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptInvite, createInvite } from '../src/invites.js';

test('a pending invite can be accepted', () => {
  const result = acceptInvite(createInvite('ada@example.com'));
  assert.equal(result.ok, true);
  assert.equal(result.invite.status, 'accepted');
});

test('an invite can be used only once', () => {
  const { invite } = acceptInvite(createInvite('ada@example.com'));
  assert.deepEqual(acceptInvite(invite), { ok: false, reason: 'already-used' });
});
JS
git add -A
git commit -qm init
cat > src/invites.js <<'JS'
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function createInvite(email, now = Date.now()) {
  return { email, createdAt: now, status: 'pending' };
}

export function acceptInvite(invite, now = Date.now()) {
  if (invite.status !== 'pending') return { ok: false, reason: 'already-used' };
  if (now - invite.createdAt > INVITE_TTL_MS) return { ok: false, reason: 'expired' };
  return { ok: true, invite: { ...invite, status: 'accepted' } };
}
JS
cat >> test/invites.test.js <<'JS'

const SENT = Date.UTC(2026, 0, 1);
const SEVEN_DAYS_LATER = Date.UTC(2026, 0, 8);

test('an invite still works exactly seven days after it was sent', () => {
  assert.equal(acceptInvite(createInvite('ada@example.com', SENT), SEVEN_DAYS_LATER).ok, true);
});

test('an invite older than seven days is refused as expired', () => {
  const result = acceptInvite(createInvite('ada@example.com', SENT), SEVEN_DAYS_LATER + 1);
  assert.deepEqual(result, { ok: false, reason: 'expired' });
});
JS
