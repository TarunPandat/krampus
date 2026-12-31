// Small, safe Markdown: everything is escaped first, then a few patterns are turned into tags.
const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const inline = (s) =>
  esc(s)
    .split(/(`[^`]+`)/)
    .map((part) =>
      part[0] === '`' && part.length > 2
        ? `<code>${part.slice(1, -1)}</code>`
        : part
            .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
            .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
            .replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>'),
    )
    .join('');

const cells = (row) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));

export function markdown(text) {
  const out = [];
  const lines = text.replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m;
    if (/^\s*```/.test(l)) {
      const code = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
      out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`);
    } else if ((m = l.match(/^(#{1,6})\s+(.*)/))) out.push(m[1].length < 3 ? `<h3>${inline(m[2])}</h3>` : `<h4>${inline(m[2])}</h4>`);
    else if (/^\s*([-*]|\d+[.)])\s+/.test(l)) {
      const tag = /^\s*\d/.test(l) ? 'ol' : 'ul';
      const items = [];
      for (; i < lines.length && /^\s*([-*]|\d+[.)])\s+/.test(lines[i]); i++) items.push(`<li>${inline(lines[i].replace(/^\s*([-*]|\d+[.)])\s+/, ''))}</li>`);
      i--;
      out.push(`<${tag}>${items.join('')}</${tag}>`);
    } else if (l.includes('|') && /^[\s|:-]+$/.test(lines[i + 1] ?? '') && lines[i + 1].includes('-')) {
      const head = cells(l).map((c) => `<th>${c}</th>`).join('');
      const rows = [];
      for (i += 2; i < lines.length && lines[i].includes('|'); i++) rows.push(`<tr>${cells(lines[i]).map((c) => `<td>${c}</td>`).join('')}</tr>`);
      i--;
      out.push(`<table><thead><tr>${head}</tr></thead><tbody>${rows.join('')}</tbody></table>`);
    } else if (l.trim() && !/^\s*(-{3,}|\*{3,})\s*$/.test(l)) {
      const para = [l];
      while (lines[i + 1]?.trim() && !/^\s*(```|#{1,6}\s|[-*]\s|\d+[.)]\s)/.test(lines[i + 1]) && !lines[i + 1].includes('|')) para.push(lines[++i]);
      out.push(`<p>${para.map(inline).join('<br>')}</p>`);
    }
  }
  return out.join('');
}
