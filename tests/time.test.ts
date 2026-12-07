import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatLeft } from '../src/lib/time.ts'

const min = 60_000
test('formatLeft: lo que queda en palabras, sin segundos', () => {
  assert.equal(formatLeft(25 * min + 40_000), 'en 25 min')
  assert.equal(formatLeft(135 * min), 'en 2 h 15 min')
  assert.equal(formatLeft(7 * 60 * min + 5 * min), 'en 7 h')
  assert.equal(formatLeft(3 * 24 * 60 * min), 'en 3 días')
  assert.equal(formatLeft(-26 * 60 * min), 'hace 1 día')
  assert.equal(formatLeft(-2 * 60 * min), 'hace 2 h')
  assert.equal(formatLeft(20_000), 'ahora')
})
