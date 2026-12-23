// The patch format Codex and OpenCode edit files with:
//   *** Begin Patch / *** Update File: <path> / @@ / " context" "-removed" "+added" / *** End Patch

const FILE_HEADER = /^\*\*\* (Update|Add|Delete) File: (.+?)\s*$/;

// The patch sits in a string field, or in an argument list, whose name differs per host.
function patchText(input) {
  for (const value of Object.values(input || {}).flat()) {
    if (typeof value === 'string' && /^\*\*\* (?:Update|Add|Delete) File: /m.test(value)) return value;
  }
  return '';
}

// Every file a patch touches. An update carries its hunks as edits, like the Edit tool's old and new text.
export function patchedFiles(input) {
  const files = [];
  let hunk = null;
  for (const line of patchText(input).split(/\r?\n/)) {
    const header = FILE_HEADER.exec(line);
    const file = files.at(-1);
    if (header) {
      files.push({ action: header[1].toLowerCase(), file: header[2], content: [], edits: [] });
      hunk = null;
    } else if (!file || line.startsWith('*** ')) hunk = null;
    else if (file.action === 'add') {
      if (line.startsWith('+')) file.content.push(line.slice(1));
    } else if (line.startsWith('@@')) hunk = null;
    else if (/^[ +-]/.test(line)) {
      if (!hunk) file.edits.push((hunk = { old: [], new: [] }));
      if (line[0] !== '+') hunk.old.push(line.slice(1));
      if (line[0] !== '-') hunk.new.push(line.slice(1));
    }
  }
  return files.map(({ action, file, content, edits }) => ({
    action,
    file,
    content: content.join('\n'),
    edits: edits.map((e) => ({ old_string: e.old.join('\n'), new_string: e.new.join('\n') })),
  }));
}
