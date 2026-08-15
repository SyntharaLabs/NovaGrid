import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('packaged API uses the Nova unpooled database and awaits its cold start',async()=>{
  const source=await readFile(new URL('../api/novagrid/v1.mjs',import.meta.url),'utf8');
  assert.match(source,/required\(lookup, "DATABASE_URL_UNPOOLED"\)/);
  assert.match(source,/connectionTimeoutMillis:\s*15e3/);
  assert.match(source,/await store\.ready/);
  assert.doesNotMatch(source,/connectionTimeoutMillis:\s*5e3/);
});
