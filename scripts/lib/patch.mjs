// The patch format Codex and OpenCode edit files with:
//   *** Begin Patch / *** Update File: <path> / @@ / " context" "-removed" "+added" / *** End Patch
// and the unified diffs OpenCode describes an edit with.

const FILE_HEADER = /^\*\*\* (Update|Add|Delete) File: (.*)$/;
const MOVE = /^\*\*\* Move to: (.*)$/;
const LINE_NUMBERS = /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/;

// The patch sits in a string field, or in an argument list, whose name differs per host.
function patchText(input) {
  for (const value of Object.values(input || {}).flat()) {
    if (typeof value === 'string' && /^\*\*\* (?:Update|Add|Delete) File: /m.test(value)) return value;
  }
  return '';
}

// Hunks as edits, like the Edit tool's old and new text. `@@ <line>` names the line the old text comes after.
function hunkEdits(lines) {
  const hunks = [{ anchor: '', old: [], new: [] }];
  for (const line of lines) {
    if (line.startsWith('@@')) hunks.push({ anchor: LINE_NUMBERS.test(line) ? '' : line.slice(2).trim(), old: [], new: [] });
    // Some models leave the space out of an empty context line.
    else if (line === '' || ' +-'.includes(line[0])) {
      if (line[0] !== '+') hunks.at(-1).old.push(line.slice(1));
      if (line[0] !== '-') hunks.at(-1).new.push(line.slice(1));
    }
  }
  return hunks
    .filter((hunk) => hunk.old.some(Boolean) || hunk.new.some(Boolean))
    .map((hunk) => ({ anchor: hunk.anchor, old_string: hunk.old.join('\n'), new_string: hunk.new.join('\n') }));
}

// Every file a patch touches. A moved file is its old name, deleted, and its new one with the edits.
export function patchedFiles(input) {
  const files = [];
  for (const line of patchText(input).split(/\r?\n/)) {
    const header = FILE_HEADER.exec(line);
    const move = MOVE.exec(line);
    const current = files.at(-1);
    if (header) files.push({ action: header[1].toLowerCase(), file: header[2].trim(), lines: [] });
    else if (move && current) {
      files.splice(-1, 0, { action: 'delete', file: current.file, lines: [] });
      current.file = move[1].trim();
    } else if (current && !line.startsWith('*** ')) current.lines.push(line);
  }
  return files.map(({ action, file, lines }) => ({
    action,
    file,
    content: action === 'add' ? lines.filter((line) => line.startsWith('+')).map((line) => line.slice(1)).join('\n') : '',
    edits: action === 'update' ? hunkEdits(lines) : [],
  }));
}

export function diffEdits(diff) {
  const text = String(diff || '');
  const start = text.search(/^@@ /m);
  return start === -1 ? [] : hunkEdits(text.slice(start).replace(/\n$/, '').split(/\r?\n/));
}
