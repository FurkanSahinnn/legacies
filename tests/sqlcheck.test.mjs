import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSql } from '../scripts/lib/sqlcheck.mjs';
import { cli, tempDir, write } from './helpers.mjs';

const refused = (sql) => checkSql(sql).errors.length > 0;

test('a query that only reads passes, whatever its columns, texts and comments say', () => {
  const fine = [
    "-- Why: is it stored twice?\nSELECT invoice_id, COUNT(*) AS copies FROM invoice_line WHERE id = 1 GROUP BY invoice_id LIMIT 50;\n",
    'WITH last AS (SELECT id, updated_at, deleted FROM orders) SELECT id FROM last ORDER BY updated_at OFFSET 0 ROWS FETCH NEXT 10 ROWS ONLY',
    "SELECT TOP (20) [update], [Order Date] FROM dbo.Orders WITH (NOLOCK) WHERE note = 'please delete; it''s wrong'",
    "SELECT `set`, REPLACE(name, 'a', 'b') FROM `t` /* insert nothing */ LIMIT 5",
    "SELECT data #>> '{a,b}' FROM events LIMIT 5",
    '\uFEFFselect id from #tmp fetch first 5 rows only;;',
    '(SELECT id FROM a LIMIT 1) UNION ALL (SELECT id FROM b LIMIT 1)',
  ];

  assert.deepEqual(fine.map((sql) => [sql, checkSql(sql)]).filter(([, r]) => r.errors.length || r.warnings.length), []);
});

test('a query that can write, lock or run something else is refused', () => {
  const bad = [
    '', '-- only a comment\n', "UPDATE t SET a = 1", 'EXEC dbo.Clean', "SHOW TABLES",
    'SELECT 1; DROP TABLE t', 'SELECT 1 DROP TABLE t', 'SELECT * INTO copy FROM t', "SELECT 1 INTO OUTFILE '/tmp/x'",
    'WITH gone AS (DELETE FROM t RETURNING id) SELECT id FROM gone LIMIT 5', 'SELECT id FROM t LIMIT 5 FOR UPDATE',
    'SELECT id FROM t LIMIT 5 FOR SHARE', 'SELECT TOP 5 id FROM t WITH (UPDLOCK)', "SELECT nextval('s')", 'SELECT seq.NEXTVAL FROM dual',
    'SELECT pg_terminate_backend(1)', "SELECT id FROM t LIMIT 1\nGO\nEXEC x",
  ];

  assert.deepEqual(bad.filter((sql) => !refused(sql)), []);
});

test('text that two databases read differently is refused, since a statement can hide in it', () => {
  const hidden = [
    'SELECT 1 /*! ; DROP TABLE t */', 'SELECT 1 --1; DROP TABLE t', "SELECT 'a\\'; DROP TABLE t; -- '", 'SELECT 1 /* a /* b */ ; DROP TABLE t */',
    "SELECT ARRAY['] ', ' x'] ; DROP TABLE t --'", "SELECT 1 # it's\n; DROP TABLE t -- '", '-- a\r; DROP TABLE t', "SELECT $$ ' $$; DROP TABLE t -- '",
    "SELECT q'[it's]' FROM dual", "SELECT 'open", 'SELECT 1 /* open', 'SELECT 1 \\! ls',
  ];

  assert.deepEqual(hidden.filter((sql) => !refused(sql)), []);
});

test('what the reader should look at is a warning, not a refusal', () => {
  const warned = (sql) => { const r = checkSql(sql); assert.deepEqual(r.errors, []); return r.warnings.join('\n'); };

  assert.match(warned('SELECT id FROM t'), /satır sınırı yok/);
  assert.match(warned('SELECT t.* FROM t LIMIT 5'), /bütün kolonları/);
  assert.match(warned('SELECT dbo.fn_total(id) FROM t LIMIT 5'), /dbo\.fn_total/);
  assert.equal(warned('SELECT COUNT(*) FROM t'), '');
});

test('sql-check goes through a folder, names the refused file and fails', () => {
  const dir = tempDir();
  write(dir, 'queries/01-ok.sql', 'SELECT COUNT(*) FROM t;\n');
  assert.equal(cli(dir, ['sql-check', 'queries']).status, 0);

  write(dir, 'queries/02-bad.sql', 'DELETE FROM t;\n');
  const both = cli(dir, ['sql-check', 'queries']);
  assert.equal(both.status, 1);
  assert.match(both.stdout, /✔ queries\/01-ok\.sql[\s\S]*✗ queries\/02-bad\.sql/);

  assert.equal(cli(dir, ['sql-check']).status, 2);
  assert.equal(cli(dir, ['sql-check', 'missing']).status, 2);
});
