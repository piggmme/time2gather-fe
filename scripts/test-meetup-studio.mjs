import { readFileSync, existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'

test('my page links to a dedicated invitation editor', () => {
  assert.ok(readFileSync('src/pages/my.astro', 'utf8').includes('href={\'/meetup-studio?lang=\' + locale}'))
  assert.ok(existsSync('src/pages/meetup-studio.astro'))
})
