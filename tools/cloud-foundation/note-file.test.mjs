import test from 'node:test'
import assert from 'node:assert/strict'
import { readNoteFile } from '../../packages/nexus-core/src/cloud/readNoteFile.ts'

test('note imports distinguish blank, binary, malformed UTF-8 and file access errors', async () => {
  for (const [data, reason] of [
    ['', /leer/], [' \n\t', /leer/], ['\ufeff ', /leer/], ['A\0B', /Nullzeichen/],
    [new Uint8Array([0x50, 0x80]), /UTF-8/],
  ]) {
    const result = await readNoteFile(new File([data], 'Entwurf.txt'))
    assert.match(result.error, reason)
    assert.equal('text' in result, false)
  }
  const broken = { name:'Text.txt', size:2, arrayBuffer:async () => { throw Error('unreadable') } }
  assert.match((await readNoteFile(broken)).error, /Dateizugriff/)
})

test('note imports keep exact text, accept 16 KB and reject oversized or unsupported files', async () => {
  const text = '  Äpfel 🍏\r\n\n'
  assert.deepEqual(await readNoteFile(new File([text], 'Mein.Plan.MD')), {title:'Mein.Plan', text})
  const limit = 'ü'.repeat(8000)
  assert.equal((await readNoteFile(new File([limit], 'A.markdown'))).text, limit)
  assert.match((await readNoteFile(new File([limit+'a'], 'A.txt'))).error, /16 KB/)
  assert.match((await readNoteFile(new File([text], 'A.csv'))).error, /Markdown/)
})
