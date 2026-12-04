import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const rows = JSON.parse(fs.readFileSync(new URL('../data/scripture.json', import.meta.url), 'utf8'));
test('WEBU corpus contains exactly 31,098 verse records', () => assert.equal(rows.length, 31098));
test('WEBU corpus has expected book boundaries', () => {
  assert.equal(String(rows[0].book).toLowerCase(), 'genesis');
  assert.match(String(rows.at(-1).book).toLowerCase(), /revelation/);
});
test('WEBU records have book, chapter, verse, and text fields', () => {
  for (const row of rows) {
    assert.ok(row.book);
    assert.ok(Number.isInteger(Number(row.chapter)));
    assert.ok(Number.isInteger(Number(row.verse)));
    assert.equal(typeof row.text, 'string');
  }
});
test('John 3:16 is present', () => {
  assert.ok(rows.some(v => String(v.book).toLowerCase() === 'john' && Number(v.chapter) === 3 && Number(v.verse) === 16));
});
