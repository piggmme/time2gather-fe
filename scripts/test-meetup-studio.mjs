import { readFileSync, existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'

test('my page links to a dedicated invitation editor', () => {
  assert.match(readFileSync('src/pages/my.astro', 'utf8'), /href=['"]\/meetup-studio['"]/)
  assert.ok(existsSync('src/pages/meetup-studio.astro'))
})
