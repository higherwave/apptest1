import { generateKeyPairSync } from 'node:crypto'
// The Snowflake client against the stand-in. Run with: npm run test:api
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanAccount, isViewName, makeSnowflake, pemOf, readPrivateKey, SnowflakeError } from './snowflake.js'
import { DEMO_SNOWFLAKE, makeDemoSnowflakeFetch } from './snowflake-demo.js'

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pem = pemOf(privateKey)
const config = { ...DEMO_SNOWFLAKE, privateKey: pem }

test('a key pasted into a one-line box is read, and anything else is refused', () => {
  assert.ok(readPrivateKey(pem.replaceAll('\n', '')))
  assert.ok(readPrivateKey(pem.replaceAll('\n', ' ')))
  assert.equal(readPrivateKey('not a key'), null)
  assert.equal(readPrivateKey(generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString()), null)
})

test('only a full view name and a Snowflake account are taken, never an address elsewhere', () => {
  assert.equal(isViewName('ANALYTICS.SHARED.MEASURE_VALUES'), true)
  assert.equal(isViewName('ANALYTICS.SHARED.X; drop table y'), false)
  assert.equal(isViewName('MEASURE_VALUES'), false)
  assert.equal(cleanAccount('https://myorg-acct.snowflakecomputing.com/console'), 'myorg-acct')
  assert.throws(() => makeSnowflake({ ...config, account: 'evil.example/x' }), SnowflakeError)
})

test('it signs in with a token the public key verifies, and reads the view', async () => {
  const client = makeSnowflake(config, makeDemoSnowflakeFetch({ publicKey, rows: () => [{ name: 'M-1001', date: '2026-11-02', value: '65.000000' }] }))
  assert.deepEqual(await client.check(), { names: 1, latest: '2026-11-02' })
  assert.deepEqual(await client.rows(['m-1001'], '2026-10-01'), [{ name: 'M-1001', date: '2026-11-02', value: '65' }])
  assert.deepEqual([...(await client.latest(['M-1001', 'M-9']))], [['M-1001', '2026-11-02']])
})

test('a refused key, a missing column and no answer are each said in plain words', async () => {
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey
  await assert.rejects(makeSnowflake(config, makeDemoSnowflakeFetch({ publicKey: other })).check(), /refused the sign-in/)
  await assert.rejects(makeSnowflake(config, makeDemoSnowflakeFetch({ columns: ['MEASURE', 'DATE'] })).check(), /VALUE/)
  await assert.rejects(makeSnowflake(config, async () => { throw new Error('ENOTFOUND') }).check(), /did not answer/)
})
