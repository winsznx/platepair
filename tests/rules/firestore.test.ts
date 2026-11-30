import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch } from 'firebase/firestore';

let env: RulesTestEnvironment;
const HASH = 'a'.repeat(64);

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-platepair',
    firestore: { rules: readFileSync(fileURLToPath(new URL('../../firestore.rules', import.meta.url)), 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
afterAll(async () => env.cleanup());
beforeEach(async () => env.clearFirestore());

const user = (uid: string) => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'password' }, email: `${uid}@example.test` }).firestore();
const anon = (uid: string) => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore();

async function seed() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'workspaces/w1'), { name: 'Crew', ownerUid: 'owner', createdAt: Timestamp.now() });
    await setDoc(doc(db, 'workspaces/w1/members/owner'), { role: 'owner', joinedAt: Timestamp.now(), inviteId: null });
    await setDoc(doc(db, 'workspaces/w1/members/tech'), { role: 'technician', joinedAt: Timestamp.now(), inviteId: 'x' });
    await setDoc(doc(db, 'workspaces/w1/members/rev'), { role: 'reviewer', joinedAt: Timestamp.now(), inviteId: 'y' });
    await setDoc(doc(db, 'workspaces/w2'), { name: 'Other', ownerUid: 'stranger', createdAt: Timestamp.now() });
    await setDoc(doc(db, 'workspaces/w2/members/stranger'), { role: 'owner', joinedAt: Timestamp.now(), inviteId: null });
  });
}

function projection(revision: number, baseRevision: number, status: 'shared' | 'submitted' = 'submitted') {
  return {
    jobReference: 'WO-1', profileId: 'ferguson-hvac-compressor@1', revision, baseRevision, snapshotHash: HASH, status,
    fields: { failed__serial_number: { value: '17A1', notApplicable: false, source: 'candidate', label: 'Failed serial' } },
    findings: [], evidence: [{ requirementId: 'failed.plate_photo', label: 'Failed', sha256: HASH }],
    sharedBy: 'tech', sharedAt: serverTimestamp(), review: null, readiness: 'ready_for_review', schemaVersion: 1,
  };
}

describe('workspaces and membership', () => {
  it('lets a registered user create a workspace with themselves as owner in one batch', async () => {
    const db = user('alice');
    const batch = writeBatch(db);
    batch.set(doc(db, 'workspaces/new'), { name: 'Alice crew', ownerUid: 'alice', createdAt: serverTimestamp() });
    batch.set(doc(db, 'workspaces/new/members/alice'), { role: 'owner', joinedAt: serverTimestamp(), inviteId: null });
    await assertSucceeds(batch.commit());
  });

  it('blocks claiming ownership of an existing workspace', async () => {
    await seed();
    const db = user('mallory');
    await assertFails(setDoc(doc(db, 'workspaces/w1/members/mallory'), { role: 'owner', joinedAt: serverTimestamp(), inviteId: null }));
  });

  it('blocks anonymous sample sessions from creating shared workspaces', async () => {
    await assertFails(setDoc(doc(anon('a1'), 'workspaces/x'), { name: 'x', ownerUid: 'a1', createdAt: serverTimestamp() }));
  });

  it('denies cross-tenant reads of workspaces, members and jobs', async () => {
    await seed();
    const db = user('stranger');
    await assertFails(getDoc(doc(db, 'workspaces/w1')));
    await assertFails(getDocs(collection(db, 'workspaces/w1/members')));
    await assertFails(getDocs(collection(db, 'workspaces/w1/jobs')));
  });

  it('prevents role changes in place and owner self-removal', async () => {
    await seed();
    await assertFails(updateDoc(doc(user('tech'), 'workspaces/w1/members/tech'), { role: 'owner' }));
    await assertFails(deleteDoc(doc(user('owner'), 'workspaces/w1/members/owner')));
    await assertSucceeds(deleteDoc(doc(user('owner'), 'workspaces/w1/members/rev')));
    await assertFails(deleteDoc(doc(user('tech'), 'workspaces/w1/members/rev')));
  });
});

describe('invitations', () => {
  async function invite(expiresInMs = 3600_000) {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `invites/${HASH}`), { workspaceId: 'w1', workspaceName: 'Crew', role: 'reviewer', createdBy: 'owner', createdAt: Timestamp.now(), expiresAt: Timestamp.fromMillis(Date.now() + expiresInMs), usedBy: null });
    });
  }
  function accept(db: ReturnType<typeof user>, uid: string, role = 'reviewer') {
    const batch = writeBatch(db);
    batch.set(doc(db, `workspaces/w1/members/${uid}`), { role, joinedAt: serverTimestamp(), inviteId: HASH });
    batch.update(doc(db, `invites/${HASH}`), { usedBy: uid });
    return batch.commit();
  }

  it('only lets owners create invites, never for the owner role and never for more than 7 days', async () => {
    await seed();
    const data = (role: string, days: number) => ({ workspaceId: 'w1', workspaceName: 'Crew', role, createdBy: 'owner', createdAt: serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + days * 86400_000), usedBy: null });
    await assertSucceeds(setDoc(doc(user('owner'), `invites/${HASH}`), data('technician', 3)));
    await assertFails(setDoc(doc(user('owner'), `invites/${'b'.repeat(64)}`), data('owner', 3)));
    await assertFails(setDoc(doc(user('owner'), `invites/${'c'.repeat(64)}`), data('reviewer', 8)));
    await assertFails(setDoc(doc(user('tech'), `invites/${'d'.repeat(64)}`), { ...data('reviewer', 1), createdBy: 'tech' }));
  });

  it('accepts a valid invite once with the invited role only', async () => {
    await seed();
    await invite();
    await assertFails(accept(user('bob'), 'bob', 'technician'));
    await assertSucceeds(accept(user('bob'), 'bob'));
    await assertFails(accept(user('carol'), 'carol'));
  });

  it('rejects expired invites and listing', async () => {
    await seed();
    await invite(-1000);
    await assertFails(accept(user('bob'), 'bob'));
    await assertFails(getDocs(collection(user('bob'), 'invites')));
  });
});

describe('shared job projections', () => {
  it('lets a technician publish and update with the current base revision only', async () => {
    await seed();
    const db = user('tech');
    await assertSucceeds(setDoc(doc(db, 'workspaces/w1/jobs/j1'), projection(3, 0)));
    await assertFails(setDoc(doc(db, 'workspaces/w1/jobs/j1'), projection(5, 1)));
    await assertSucceeds(setDoc(doc(db, 'workspaces/w1/jobs/j1'), projection(5, 3)));
  });

  it('rejects unknown keys such as embedded images', async () => {
    await seed();
    await assertFails(setDoc(doc(user('tech'), 'workspaces/w1/jobs/j1'), { ...projection(1, 0), imageBase64: 'AAAA' }));
  });

  it('stops reviewers from publishing and non-members from reading', async () => {
    await seed();
    await assertFails(setDoc(doc(user('rev'), 'workspaces/w1/jobs/j1'), { ...projection(1, 0), sharedBy: 'rev' }));
    await assertSucceeds(setDoc(doc(user('tech'), 'workspaces/w1/jobs/j1'), projection(1, 0)));
    await assertFails(getDoc(doc(user('stranger'), 'workspaces/w1/jobs/j1')));
    await assertSucceeds(getDoc(doc(user('rev'), 'workspaces/w1/jobs/j1')));
  });

  it('lets a reviewer decide on the exact submitted revision without editing fields', async () => {
    await seed();
    await assertSucceeds(setDoc(doc(user('tech'), 'workspaces/w1/jobs/j1'), projection(4, 0)));
    const rev = user('rev');
    const review = (revision: number) => ({ decision: 'approved', comments: '', requestedFieldKeys: [], reviewedBy: 'rev', reviewedAt: serverTimestamp(), revision, snapshotHash: HASH });
    await assertFails(updateDoc(doc(rev, 'workspaces/w1/jobs/j1'), { status: 'approved', review: review(3) }));
    await assertFails(updateDoc(doc(rev, 'workspaces/w1/jobs/j1'), { status: 'approved', review: review(4), fields: {} }));
    await assertFails(updateDoc(doc(user('tech'), 'workspaces/w1/jobs/j1'), { status: 'approved', review: { ...review(4), reviewedBy: 'tech' } }));
    await assertSucceeds(updateDoc(doc(rev, 'workspaces/w1/jobs/j1'), { status: 'approved', review: review(4) }));
  });

  it('denies everything outside the modelled paths', async () => {
    await assertFails(setDoc(doc(user('alice'), 'anything/else'), { a: 1 }));
    await assertFails(getDoc(doc(user('alice'), 'users/alice')));
  });
});
