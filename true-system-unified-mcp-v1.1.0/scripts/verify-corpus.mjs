import fs from 'node:fs';
const rows = JSON.parse(fs.readFileSync(new URL('../data/scripture.json', import.meta.url), 'utf8'));
if (!Array.isArray(rows) || rows.length !== 31098) throw new Error(`Expected 31,098 WEBU verses; found ${rows?.length}`);
for (const [i, row] of rows.entries()) {
  if (!row.book || !Number.isInteger(Number(row.chapter)) || !Number.isInteger(Number(row.verse)) || typeof row.text !== 'string') {
    throw new Error(`Invalid verse record at index ${i}`);
  }
}
const genesis = rows[0];
const revelation = rows.at(-1);
if (String(genesis.book).toLowerCase() !== 'genesis') throw new Error('Corpus does not begin with Genesis');
if (!String(revelation.book).toLowerCase().includes('revelation')) throw new Error('Corpus does not end with Revelation');
console.log(JSON.stringify({ ok: true, translation: 'World English Bible Updated (WEBU)', verses: rows.length, first: `${genesis.book} ${genesis.chapter}:${genesis.verse}`, last: `${revelation.book} ${revelation.chapter}:${revelation.verse}` }, null, 2));
