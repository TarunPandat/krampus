import test from 'node:test';
import assert from 'node:assert/strict';
import { markdown } from '../app/markdown.js';
import { rowsOf } from '../app/diff.js';
import { keepThreads, titleOf } from '../app/threads.js';

test('formats the basics', () => {
  assert.equal(markdown('# Hi\n\n- a **b**\n- c\n\ntext `x*y*`'), '<h3>Hi</h3><ul><li>a <strong>b</strong></li><li>c</li></ul><p>text <code>x*y*</code></p>');
  assert.match(markdown('| a | b |\n|---|--:|\n| 1 | 2 |'), /<th>a<\/th><th>b<\/th>.*<td>1<\/td><td>2<\/td>/);
});
test('formats what Claude Code writes: quotes, lists in lists, code in bold, files and links', () => {
  assert.equal(markdown('> Hi Jeff,\n>\n> - one\n\nafter'), '<blockquote><p>Hi Jeff,</p><ul><li>one</li></ul></blockquote><p>after</p>');
  assert.equal(markdown('1. a\n   - b\n   - c\n\n   more\n2. d\n\nend'), '<ol><li>a<ul><li>b</li><li>c</li></ul><p>more</p></li><li>d</li></ol><p>end</p>');
  assert.equal(markdown('3. a\n\n4. b'), '<ol start="3"><li>a</li><li>b</li></ol>');
  assert.equal(markdown('- a\n  ```js\n  if (x) {\n    y\n  }\n  ```\n- b').replace(/<div><span>.*?<\/div>/, ''), '<ul><li>a<div class="code"><pre><code>if (x) {\n  y\n}</code></pre></div></li><li>b</li></ul>');
  assert.equal(markdown('**`npm test`** and snake_case_name, _so_'), '<p><strong><code>npm test</code></strong> and snake_case_name, <em>so</em></p>');
  assert.equal(markdown('[`a.js`](src/a.js:4) https://x.io/a_b_c.'), '<p><button type="button" class="path" data-file="src/a.js:4"><code>a.js</code></button> <a href="https://x.io/a_b_c" target="_blank" rel="noreferrer">https://x.io/a_b_c</a>.</p>');
  assert.equal(markdown('- [x] done\n- [ ] open\n\n---'), '<ul><li class="tick">☑ done</li><li class="tick">☐ open</li></ul><hr>');
  for (const odd of ['- ', '>', '```', '1.', '- a\n\n', '\t- a\n- b', '- a\n      b\n c', '|\n|-', '**', '[](x)', '\0' + '0\0', '- a\n1. b\n- c']) assert.equal(typeof markdown(odd), 'string', odd); // half a message, while it is being written
});
test('never lets markup from a model through', () => {
  for (const bad of ['<img src=x onerror=alert(1)>', '```\n<script>x</script>\n```', '```"><script>\nx\n```', '[x](javascript:alert(1))', '[x](https://a.b/"onclick="y)', '[x](a"onclick="y)', '> <b>', '- <i>\n  - <b>', '[<b>](x)', '`<b>`', '| <b> |\n|--|\n| <i> |']) {
    assert.doesNotMatch(markdown(bad), /<(img|script|b|i)\b|href="javascript|" ?onclick="/i, bad);
  }
});
test('reads what Git writes', () => {
  const rows = rowsOf('diff --git a/x b/x\nindex 1..2 100644\n--- a/x\n+++ b/x\n@@ -3,3 +3,3 @@ function a() {\n same\n--- old\n+++ new\n\\ No newline at end of file\n');
  assert.deepEqual(rows, [{ kind: 'gap', text: 'function a() {' }, { was: 3, is: 3, text: 'same' }, { kind: 'cut', was: 4, text: '-- old' }, { kind: 'add', is: 4, text: '++ new' }]);
  assert.deepEqual(rowsOf('+a\n+'), [{ kind: 'add', is: 1, text: 'a' }, { kind: 'add', is: 2, text: '' }]);
  assert.deepEqual(rowsOf('(Not a text file.)'), [{ kind: 'note', text: '(Not a text file.)' }]);
  assert.deepEqual(rowsOf('diff --git a/x b/x\nBinary files a/x and b/x differ'), [{ kind: 'note', text: 'Binary files a/x and b/x differ' }]);
});
test('keeps several chats with one person', () => {
  let n = 0;
  const office = { chats: { a: [{ who: 'note', text: 'hired' }] } };
  const t = keepThreads(office, () => `t${++n}`);
  assert.equal(t.start('a'), 't1');
  assert.equal(t.old('a').length, 0); // nothing was said yet
  office.chats.a.push({ who: 'boss', text: 'Hello\nthere' }, { who: 'agent', text: 'Hi' });
  Object.assign(t.now('a'), { session: 's1', app: 'claudecode' });
  t.start('a', { folder: '/p/shop', session: 's2', lines: [{ who: 'boss', text: 'Fix it' }] });
  assert.equal(titleOf(t.old('a')[0]), 'Hello there');
  assert.equal(t.now('a').folder, '/p/shop');
  assert.deepEqual(t.holder('s1'), { who: 'a', id: 't2' });
  assert.equal(t.go('a', 't2'), 't3');
  assert.deepEqual([t.now('a').session, office.chats.a.length, t.old('a').map((x) => x.id)], ['s1', 2, ['t3']]);
  assert.ok(!('lines' in t.now('a')));
  t.drop('a', 't3');
  assert.equal(t.holder('s2'), null);
  assert.equal(JSON.stringify(office).includes('undefined'), false);
});
