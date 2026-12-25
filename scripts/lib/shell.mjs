// Splits a shell script into its commands, each a list of words, so a guard can read a command's own
// flags. It follows quotes, heredocs, substitutions and line continuations of POSIX shells and, with
// `powershell`, of PowerShell. It expands nothing: `$(...)` becomes a placeholder word, and the commands
// inside it are listed on their own. A heredoc's text is on its command's `stdin`: a shell runs it.

const PLACEHOLDER = '$()';
const ARITHMETIC = /\(\((?:[^()\n]|\([^()\n]*\))*\)\)/y;
const EXPANSION = /\$\{(?:[^{}\\\n]|\\.|\{[^{}\n]*\})*\}/y;
const HEREDOC = /<<(-?)[ \t]*(?:'([^'\n]*)'|"([^"\n]*)"|\\?([^\s;|&<>()'"]+))/y;

export function shellCommands(text, { powershell = false } = {}) {
  const commands = [];
  const heredocs = [];
  const escape = powershell ? '`' : '\\';
  let i = 0;

  const skipPast = (needle, from) => {
    const end = text.indexOf(needle, from);
    i = end === -1 ? text.length : end + needle.length;
  };

  const skipHeredocBodies = () => {
    for (const { word, tabs, words } of heredocs.splice(0)) {
      const start = i;
      let bodyEnd = text.length;
      while (i < text.length) {
        const end = text.indexOf('\n', i);
        const line = text.slice(i, end === -1 ? text.length : end).replace(/\r$/, '');
        const last = (tabs ? line.replace(/^\t+/, '') : line) === word;
        if (last) bodyEnd = i;
        i = end === -1 ? text.length : end + 1;
        if (last) break;
      }
      words.stdin = text.slice(start, bodyEnd);
    }
  };

  // Reads commands up to `closer` (or the end of the text) and leaves `i` after it.
  function scan(closer) {
    let words = [];
    let word = null;
    let redirected = false;
    let braces = 0;

    const add = (s) => {
      word = (word ?? '') + s;
    };
    const endWord = () => {
      if (word === null) return;
      if (redirected) redirected = false;
      else words.push(word);
      word = null;
    };
    const endCommand = () => {
      endWord();
      if (words.length) commands.push(words);
      words = [];
      redirected = false;
    };
    // At `$(`, a backtick or a parenthesis whose content runs on its own.
    const substitution = (opener, end) => {
      if (!powershell && text.startsWith('$((', i)) skipPast('))', i);
      else {
        i += opener.length;
        scan(end);
      }
      add(PLACEHOLDER);
    };
    const singleQuoted = () => {
      add('');
      i += 1;
      while (i < text.length) {
        if (text[i] !== "'") add(text[i]);
        else if (powershell && text[i + 1] === "'") {
          add("'");
          i += 1;
        } else {
          i += 1;
          return;
        }
        i += 1;
      }
    };
    // $'...' in POSIX shells: a backslash escapes the quote.
    const ansiQuoted = () => {
      add('');
      i += 2;
      while (i < text.length && text[i] !== "'") {
        if (text[i] === '\\') i += 1;
        add(text[i] ?? '');
        i += 1;
      }
      i += 1;
    };
    const doubleQuoted = () => {
      add('');
      i += 1;
      while (i < text.length) {
        const ch = text[i];
        const next = text[i + 1];
        if (ch === '"' && !(powershell && next === '"')) {
          i += 1;
          return;
        }
        if (ch === '"' || (ch === escape && next !== undefined && (powershell || '"\\$`\n'.includes(next)))) {
          if (next !== '\n') add(next);
          i += 2;
        } else if (ch === '$' && next === '(') substitution('$(', ')');
        else if (ch === '`' && !powershell) substitution('`', '`');
        else if (ch !== '$' || next !== '{' || !expansion()) {
          add(ch);
          i += 1;
        }
      }
    };
    // At ${...} in POSIX shells: quotes, spaces and # in there belong to the expansion.
    const expansion = () => {
      EXPANSION.lastIndex = i;
      const m = powershell ? null : EXPANSION.exec(text);
      if (m) {
        add(PLACEHOLDER);
        i += m[0].length;
      }
      return m;
    };
    // `((` with its own `))` computes: a `<<` in there is a shift, not a heredoc.
    const isArithmetic = () => {
      ARITHMETIC.lastIndex = i;
      return ARITHMETIC.test(text);
    };
    const redirect = () => {
      if (/^[\d*]$/.test(word ?? '')) word = null;
      endWord();
      while ('<>&|'.includes(text[i] ?? ' ')) i += 1;
      if (text[i] === '(' && !powershell) substitution('(', ')');
      else redirected = true;
    };

    while (i < text.length) {
      const ch = text[i];
      const next = text[i + 1];
      if (ch === closer) {
        i += 1;
        break;
      }
      if (ch === '\n') {
        endCommand();
        i += 1;
        skipHeredocBodies();
      } else if (/\s/.test(ch)) {
        endWord();
        i += 1;
      } else if (ch === escape) {
        const newline = /^\r?\n/.exec(text.slice(i + 1, i + 3));
        if (newline && powershell) endWord();
        if (newline) i += 1 + newline[0].length;
        else {
          add(next ?? '');
          i += 2;
        }
      } else if (powershell && word === null && text.startsWith('<#', i)) skipPast('#>', i);
      else if (ch === '#' && word === null) {
        const end = text.indexOf('\n', i);
        i = end === -1 ? text.length : end;
      } else if (powershell && /^@['"][ \t]*\r?\n/.test(text.slice(i, i + 40))) {
        const start = i;
        skipPast(`\n${text[i + 1]}@`, i + 2);
        add(text.slice(start, i));
      } else if (ch === "'") singleQuoted();
      else if (ch === '"') doubleQuoted();
      else if (ch === '$' && next === "'" && !powershell) ansiQuoted();
      else if (ch === '$' && next === '(') substitution('$(', ')');
      else if (ch === '`') substitution('`', '`');
      else if (ch === '$' && next === '{' && expansion()) continue;
      else if (ch === '(' && powershell) substitution('(', ')');
      else if (next === '(' && ch === '(' && isArithmetic()) i = ARITHMETIC.lastIndex;
      else if (ch === '(') {
        endCommand();
        i += 1;
        scan(')');
      } else if (ch === '<' && !powershell && next === '<' && text[i + 2] !== '<') {
        endWord();
        HEREDOC.lastIndex = i;
        const m = HEREDOC.exec(text);
        if (m) heredocs.push({ word: m[2] ?? m[3] ?? m[4], tabs: m[1] === '-', words });
        i += m ? m[0].length : 2;
      } else if (ch === '<' || ch === '>') redirect();
      else if (ch === '&' && next === '>') i += 1;
      else if (';|&)'.includes(ch)) {
        endCommand();
        i += 1;
      } else if (powershell && ch === '{') {
        // `HEAD@{1}`, `@{ key = 1 }` and `${name}` keep their braces; any other brace opens a script block.
        if (word !== null && '@$'.includes(text[i - 1])) {
          braces += 1;
          add(ch);
        } else endCommand();
        i += 1;
      } else if (powershell && ch === '}') {
        if (braces > 0) {
          braces -= 1;
          add(ch);
        } else endCommand();
        i += 1;
      } else if (powershell && ch === '=' && word?.length < 100 && /^\$[\w:]+$/.test(word)) {
        endWord();
        words.push('=');
        i += 1;
      } else {
        add(ch);
        i += 1;
      }
    }
    endCommand();
  }

  scan(null);
  return commands;
}
