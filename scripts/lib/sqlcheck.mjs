// Checks that a SQL file only reads, from its text alone: nothing connects to a database here. The dialect is
// not known, so whatever two databases would read differently is refused instead of guessed at. A user-defined
// function can still write; only an account with read-only rights rules that out.

const WRITES = 'insert|update|delete|merge|into|drop|alter|create|truncate|grant|revoke|deny|exec|execute|begin|commit|rollback|declare|set|waitfor|shutdown|kill|dbcc|backup|restore|bulk|reconfigure|delimiter|go';
const WORD = '[\\p{L}\\p{N}_@#$]';
const WRITE_WORD = new RegExp(`(?<!${WORD})(?:${WRITES})(?!${WORD})`, 'iu');
const LOCK = /\bfor\s+(?:no\s+key\s+|key\s+)?share\b|\block\s+in\s+share\s+mode\b|\b(?:updlock|xlock|tablockx?|holdlock|paglock)\b/i;
const SIDE_EFFECT = /\b(?:nextval|setval|set_config|pg_(?:terminate|cancel)_backend|pg_reload_conf|pg_sleep\w*|pg_(?:try_)?advisory\w*|lo_\w+|dblink\w*|openrowset|openquery|opendatasource|xp_\w+|sp_\w+|load_file|sleep|benchmark|get_lock)\s*\(|\bnext\s+value\s+for\b|\.\s*nextval\b|\b(?:dbms|utl)_\w+/i;
const LIMITED = /\blimit\b|\btop\b|\bfetch\s+(?:first|next)\b|\brownum\b/i;

// `#` starts a comment in MySQL and is an operator or part of a name elsewhere. The two readings part only when
// the rest of the line opens something that goes on after it.
function hidesAsComment(line) {
  return line.includes('/*') || line.includes('[') || ["'", '"', '`'].some((q) => line.split(q).length % 2 === 0);
}

// The statement without comments and with every quoted part emptied, or the reason it can't be read for sure.
function bareStatement(sql) {
  let bare = '';
  if (/\r(?!\n)/.test(sql)) return { error: 'tek başına satır başı karakteri var: veritabanları bunu farklı okur' };
  for (let i = 0; i < sql.length; i += 1) {
    const c = sql[i];
    const pair = sql.slice(i, i + 2);
    if (pair === '--') {
      // MySQL reads `--1` as two minus signs, so what follows would run there.
      if (!/^--(?:\s|$)/.test(sql.slice(i, i + 3))) return { error: '`--` işaretinden sonra boşluk bırak (MySQL boşluksuz olanı yorum saymaz)' };
      const end = sql.indexOf('\n', i);
      i = end === -1 ? sql.length : end;
      bare += '\n';
    } else if (pair === '/*') {
      const end = sql.indexOf('*/', i + 2);
      if (end === -1) return { error: 'kapanmamış yorum' };
      const text = sql.slice(i + 2, end);
      if (/^M?!/.test(text)) return { error: '`/*! */` içindekileri MySQL çalıştırır' };
      if (text.includes('/*')) return { error: 'iç içe yorum: veritabanları bunu farklı okur' };
      i = end + 1;
      bare += ' ';
    } else if (c === "'" || c === '"' || c === '`' || c === '[') {
      const close = c === '[' ? ']' : c;
      if (c === "'" && /(?<![\p{L}\p{N}_])n?q$/iu.test(bare)) return { error: "Oracle'ın q'…' yazımı okunamıyor; metni '…' ile yaz" };
      const end = sql.indexOf(close, i + 1);
      if (end === -1) return { error: `kapanmamış ${c}` };
      if (c === '[' && /['"`]/.test(sql.slice(i, end))) return { error: 'köşeli parantez içinde tırnak var; ARRAY[…] yerine IN (…) kullan' };
      if (sql[end - 1] === '\\') return { error: 'tırnaktan önce `\\` var: veritabanları bunu farklı okur' };
      i = end;
      bare += c === "'" ? "''" : 'x';
    } else if (c === '\\') {
      return { error: '`\\` ile başlayan istemci komutu' };
    } else if (c === '$' && /^\$\w*\$/.test(sql.slice(i))) {
      return { error: '`$$` ile tırnaklanan metin okunamıyor' };
    } else if (c === '#' && hidesAsComment(sql.slice(i).split('\n', 1)[0])) {
      return { error: '`#` ile başlayan yorum: yalnız MySQL yorum sayar, `-- ` kullan' };
    } else bare += c;
  }
  return { bare: bare.trim().replace(/(?:;\s*)+$/, '') };
}

// `errors` refuse the file; `warnings` are for the reader and don't.
export function checkSql(sql) {
  const { bare, error } = bareStatement(sql.replace(/^\uFEFF/, ''));
  if (error) return { errors: [error], warnings: [] };
  if (!bare) return { errors: ['sorgu yok'], warnings: [] };

  const errors = [];
  if (!/^\(*\s*(?:select|with)\b/i.test(bare)) errors.push('SELECT ya da WITH ile başlamıyor');
  if (bare.includes(';')) errors.push('birden fazla ifade var; her dosyada tek sorgu olmalı');
  const word = bare.match(WRITE_WORD);
  if (word) errors.push(`\`${word[0].toUpperCase()}\` yazma ya da yönetim komutu olabilir (bir kolonun adıysa tırnak içine al)`);
  const lock = bare.match(LOCK);
  if (lock) errors.push(`\`${lock[0]}\` satırları kilitler`);
  const effect = bare.match(SIDE_EFFECT);
  if (effect) errors.push(`\`${effect[0].replace(/\s*\($/, '')}\` yalnız okumakla kalmaz`);

  const warnings = [];
  const oneRow = /\b(?:count|sum|avg|min|max)\s*\(/i.test(bare) && !/\bgroup\s+by\b|\bover\s*\(/i.test(bare);
  if (!LIMITED.test(bare) && !oneRow) warnings.push('satır sınırı yok (LIMIT, TOP ya da FETCH FIRST)');
  if (/(?:^|[\s,.])\*\s*(?:,|from\b)/i.test(bare)) warnings.push('`*` bütün kolonları getirir; yalnız gerekenleri yaz');
  const own = bare.match(/(?<!\b(?:from|join)\s+)(?<![\p{L}\p{N}_.])[\p{L}_]\w*\.[\p{L}_]\w*\s*\(/iu);
  if (own) warnings.push(`\`${own[0].replace(/\s*\($/, '')}\` kendi fonksiyonunuzsa yazma yapabilir; önce koduna bak`);
  return { errors, warnings };
}
