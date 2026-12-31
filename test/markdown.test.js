import test from 'node:test';
import assert from 'node:assert/strict';
import { markdown } from '../app/markdown.js';

test('formats the basics', () => {
  assert.equal(markdown('# Hi\n\n- a **b**\n- c\n\ntext `x*y*`'), '<h3>Hi</h3><ul><li>a <strong>b</strong></li><li>c</li></ul><p>text <code>x*y*</code></p>');
  assert.match(markdown('| a | b |\n|---|--:|\n| 1 | 2 |'), /<th>a<\/th><th>b<\/th>.*<td>1<\/td><td>2<\/td>/);
});
test('never lets markup from a model through', () => {
  for (const bad of ['<img src=x onerror=alert(1)>', '```\n<script>x</script>\n```', '[x](javascript:alert(1))', '[x](https://a.b/"onclick="y)', '| <b> |\n|--|\n| <i> |']) {
    assert.doesNotMatch(markdown(bad), /<(img|script|b|i)\b|href="javascript|" ?onclick="/i, bad);
  }
});
