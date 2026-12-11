import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import fs from 'node:fs'
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing'
import {
  collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, onSnapshot, query, setDoc, updateDoc, where,
} from 'firebase/firestore'

let environment
const endpoint = process.env.PUBLIC_FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:18783'
if (!/^127\.0\.0\.1:[0-9]+$/.test(endpoint)) throw new Error('A disposable local emulator is required')
const port = Number(endpoint.split(':')[1])
const code = 'mtg_rules12345'
before(async () => {
  environment = await initializeTestEnvironment({
    projectId: 'demo-time2gather',
    firestore: { host: '127.0.0.1', port, rules: fs.readFileSync('firestore.rules', 'utf8') },
  })
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore()
    await setDoc(doc(db, 'meetingSignals', code), { meetingVersion: 1, commentsVersion: 2 })
    await setDoc(doc(db, 'meetings', 'rules-secret'), { title: 'private raw document' })
    await setDoc(doc(db, 'meetingSignals', 'invalid'), { meetingVersion: 1 })
  })
})
after(async () => {
  await environment?.cleanup()
})

test('shared code permits only the content-free signal, including guests', async () => {
  for (const db of [environment.unauthenticatedContext().firestore(), environment.authenticatedContext('user').firestore()]) {
    const result = await assertSucceeds(getDoc(doc(db, 'meetingSignals', code)))
    assert.deepEqual(result.data(), { meetingVersion: 1, commentsVersion: 2 })
  }
})
test('missing legacy signal is readable and can subsequently deliver its creation', async () => {
  const missing = `mtg_missing${Date.now()}`
  const db = environment.unauthenticatedContext().firestore()
  assert.equal((await assertSucceeds(getDoc(doc(db, 'meetingSignals', missing)))).exists(), false)
  const received = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off()
      reject(Error('listener timeout'))
    }, 5000)
    const off = onSnapshot(doc(db, 'meetingSignals', missing), (snapshot) => {
      if (snapshot.exists()) {
        clearTimeout(timer)
        off()
        resolve(snapshot.data())
      }
    }, reject)
  })
  await environment.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'meetingSignals', missing), { meetingVersion: 1 }))
  assert.deepEqual(await received, { meetingVersion: 1 })
})
test('collection enumeration, filtered queries and collection-group queries are denied', async () => {
  const db = environment.unauthenticatedContext().firestore()
  await assertFails(getDocs(collection(db, 'meetingSignals')))
  await assertFails(getDocs(query(collection(db, 'meetingSignals'), where('meetingVersion', '==', 1))))
  await assertFails(getDocs(collectionGroup(db, 'meetingSignals')))
})
test('create, overwrite, update and delete are denied for guests and signed-in clients', async () => {
  for (const db of [environment.unauthenticatedContext().firestore(), environment.authenticatedContext('host', { admin: true }).firestore()]) {
    await assertFails(setDoc(doc(db, 'meetingSignals', 'mtg_new123456'), { meetingVersion: 1 }))
    await assertFails(setDoc(doc(db, 'meetingSignals', code), { meetingVersion: 99 }))
    await assertFails(updateDoc(doc(db, 'meetingSignals', code), { meetingVersion: 99 }))
    await assertFails(deleteDoc(doc(db, 'meetingSignals', code)))
  }
})
test('business data, nested signal paths and invalid codes remain inaccessible', async () => {
  const db = environment.unauthenticatedContext().firestore()
  for (const path of ['meetings/rules-secret',
    'users/1',
    'meetingComments/1',
    'meetingComments/1/items/2',
    'meetingUserSelections/1',
    'meetingLocations/1',
    'meetingLocationSelections/1',
    `meetingSignals/${code}/private/1`,
    'meetingSignals/invalid',
    'meetingSignals/mtg_a',
    `meetingSignals/mtg_${'a'.repeat(81)}`]) {
    await assertFails(getDoc(doc(db, path)))
    await assertFails(setDoc(doc(db, path), { test: true }))
  }
})
test('unauthorized collection listeners are rejected as well as one-shot queries', async () => {
  const db = environment.unauthenticatedContext().firestore()
  await new Promise((resolve, reject) => {
    const off = onSnapshot(collection(db, 'meetingSignals'), () => {
      off()
      reject(Error('unexpected list access'))
    }, (error) => {
      assert.equal(error.code, 'permission-denied')
      resolve()
    })
  })
})
