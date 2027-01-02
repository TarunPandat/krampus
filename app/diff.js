// Turns what Git writes about one file into rows with line numbers.

/** kind: add, cut, gap (lines left out), note, or nothing for a line that stayed. was and is: its number before and after. */
export function rowsOf(diff) {
  const rows = [];
  let was = 1;
  let is = 1;
  let on = !/^@@ /m.test(diff); // a file that is new to Git comes without a heading
  for (const l of diff.replace(/\n$/, '').split('\n')) {
    const gap = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)/.exec(l);
    if (gap) {
      on = true;
      [was, is] = [Number(gap[1]), Number(gap[2])];
      if (was > 1 || is > 1) rows.push({ kind: 'gap', text: gap[3] });
    } else if (!on || l[0] === '\\') continue;
    else if (l[0] === '+') rows.push({ kind: 'add', is: is++, text: l.slice(1) });
    else if (l[0] === '-') rows.push({ kind: 'cut', was: was++, text: l.slice(1) });
    else if (l[0] === ' ') rows.push({ was: was++, is: is++, text: l.slice(1) });
    else if (l && !/^(diff|index|new file|deleted file|old mode|new mode|similarity|rename)\b/.test(l)) rows.push({ kind: 'note', text: l });
  }
  return rows;
}
