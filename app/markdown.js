// Small, safe Markdown: everything is escaped first, then a few patterns are turned into tags.
const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const WEB = /^https:\/\//;
const link = (words, to) => (WEB.test(to) ? `<a href="${to}" target="_blank" rel="noreferrer">${words}</a>` : `<button type="button" class="path" data-file="${to}">${words}</button>`); // a file they mention. app.js shows it in its folder
/** Code and links are taken out first and put back last, so that nothing inside them counts as a sign. */
function inline(s) {
  const kept = [];
  const keep = (html) => `\0${kept.push(html) - 1}\0`;
  const back = (t) => t.replace(/\0(\d+)\0/g, (_all, n) => back(kept[n]));
  return back(esc(s)
    .replace(/(`+)(.+?)\1/g, (_all, _ticks, code) => keep(`<code>${code.trim()}</code>`))
    .replace(/\[([^\]]+)\]\(([^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\)/g, (_all, words, to) => keep(link(words, to)))
    .replace(/(^|[\s(])(https:\/\/[^\s<)\0]*[^\s<)\0.,;:!?*])/g, (_all, before, to) => `${before}${keep(link(to, to))}`)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/~~(.+?)~~/g, '<s>$1</s>')
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])_([^_\s][^_]*)_(?!\w)/g, '$1<em>$2</em>'));
}

const cells = (row) => row.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => inline(c.trim().replaceAll('\\|', '|')));
const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)/;
const BLOCK = /^\s*(```|~~~|#{1,6}\s|>|([-*+]|\d+[.)])\s)|^\s*(-{3,}|\*{3,}|_{3,})\s*$/;
const RULE = /^\s*(-{3,}|\*{3,}|_{3,})\s*$/;
const deep = (l) => /^\s*/.exec(l)[0].replace(/\t/g, '    ').length;

/** A list with everything inside it. Returns its HTML and the line after it. */
function list(lines, i) {
  const depth = deep(lines[i]);
  const first = ITEM.exec(lines[i])[2];
  const tag = /\d/.test(first) ? 'ol' : 'ul';
  const items = [];
  while (i < lines.length) {
    const m = ITEM.exec(lines[i]);
    if (!m || RULE.test(lines[i]) || deep(lines[i]) < depth || /\d/.test(m[2]) !== (tag === 'ol')) break;
    const inside = [m[3]];
    for (i++; i < lines.length; i++) { // what is further in than its sign belongs to it, also after an empty line
      const next = lines[i].trim() ? i : lines.findIndex((l, n) => n > i && l.trim());
      if (next < 0 || (deep(lines[next]) <= depth && (next > i || BLOCK.test(lines[i]) || !lines[i - 1].trim()))) break;
      inside.push(lines[i].replace(/\t/g, '    ').slice(Math.min(deep(lines[i]), depth + m[2].length + 1)));
    }
    const next = lines.findIndex((l, n) => n >= i && l.trim());
    if (next > i && ITEM.test(lines[next]) && deep(lines[next]) === depth) i = next; // one list, with air in it
    const box = /^\[([ xX])\]\s+/.exec(inside[0]);
    if (box) inside[0] = `${box[1] === ' ' ? '☐' : '☑'} ${inside[0].slice(box[0].length)}`;
    items.push(`<li${box ? ' class="tick"' : ''}>${blocks(inside).replace(/^<p>([\s\S]*?)<\/p>/, '$1')}</li>`);
  }
  return [`<${tag}${tag === 'ol' && parseInt(first, 10) !== 1 ? ` start="${parseInt(first, 10)}"` : ''}>${items.join('')}</${tag}>`, i];
}

function blocks(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m;
    if ((m = /^\s*(```+|~~~+)\s*([\w+#.-]*)/.exec(l))) {
      const code = [];
      while (++i < lines.length && !lines[i].trim().startsWith(m[1])) code.push(lines[i]);
      out.push(`<div class="code"><div><span>${esc(m[2])}</span><button type="button" class="copy">Copy</button></div><pre><code>${esc(code.join('\n'))}</code></pre></div>`);
    } else if ((m = l.match(/^\s*(#{1,6})\s+(.*)/))) out.push(m[1].length < 3 ? `<h3>${inline(m[2])}</h3>` : `<h4>${inline(m[2])}</h4>`);
    else if (/^\s*>/.test(l)) {
      const said = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) said.push(lines[i].replace(/^\s*> ?/, ''));
      i--;
      out.push(`<blockquote>${blocks(said)}</blockquote>`);
    } else if (RULE.test(l)) out.push('<hr>');
    else if (ITEM.test(l)) {
      const [html, next] = list(lines, i);
      out.push(html);
      i = next - 1;
    } else if (l.includes('|') && /^[\s|:-]+$/.test(lines[i + 1] ?? '') && lines[i + 1].includes('-')) {
      const head = cells(l).map((c) => `<th>${c}</th>`).join('');
      const rows = [];
      for (i += 2; i < lines.length && lines[i].includes('|'); i++) rows.push(`<tr>${cells(lines[i]).map((c) => `<td>${c}</td>`).join('')}</tr>`);
      i--;
      out.push(`<table><thead><tr>${head}</tr></thead><tbody>${rows.join('')}</tbody></table>`);
    } else if (l.trim()) {
      const para = [l];
      while (lines[i + 1]?.trim() && !BLOCK.test(lines[i + 1]) && !(lines[i + 1].includes('|') && /^[\s|:-]+$/.test(lines[i + 2] ?? ''))) para.push(lines[++i]);
      out.push(`<p>${para.map((x) => inline(x.trim())).join('<br>')}</p>`);
    }
  }
  return out.join('');
}

export const markdown = (text) => blocks(text.replace(/[\r\0]/g, '').split('\n'));
