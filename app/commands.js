// What can be typed after a / in every chat box. app.js says what each command does.

/** also: other names for it, mostly from Claude Code. arg: what comes after it. */
export const COMMANDS = [
  { name: 'help', also: ['commands'], words: 'Everything you can type here' },
  { name: 'status', also: ['tasks', 'bashes', 'running', 'ps', 'ports', 'doctor'], words: 'What is in use and running: people, programs, ports, skills' },
  { name: 'skills', also: ['plugin', 'plugins', 'marketplace', 'reload-skills'], words: 'See, add and write skills' },
  { name: 'install', also: ['install-skill', 'add-skill'], words: 'Install a skill from a link', arg: 'link' },
  { name: 'model', also: ['ai'], words: 'Choose the AI model', arg: 'name' },
  { name: 'effort', also: ['think'], words: 'How hard they think before they answer', arg: 'level' },
  { name: 'permissions', also: ['allowed-tools', 'rules', 'sandbox'], words: 'What they may do without asking you' },
  { name: 'mcp', also: ['connections', 'connectors'], words: 'Connected services, such as mail and calendar' },
  { name: 'agents', also: ['team', 'people', 'company'], words: 'Everyone who works here' },
  { name: 'hire', also: [], words: 'Bring in somebody new' },
  { name: 'staff', also: ['headcount', 'workload'], words: 'Check the workload now, and hire or let go to fit it' },
  { name: 'memory', also: ['learned'], words: 'What they have learned and remember' },
  { name: 'library', also: ['docs', 'policies'], words: 'Policies and documents they work by' },
  { name: 'usage', also: ['cost', 'stats', 'limits'], words: 'What you used this month, and your limits' },
  { name: 'plan', also: ['ultraplan'], words: 'Get a plan first, before anybody starts', arg: 'what you want' },
  { name: 'review', also: [], words: 'Have the latest code changes checked', arg: 'project' },
  { name: 'security-review', also: [], words: 'Have a project checked for security problems', arg: 'project' },
  { name: 'init', also: [], words: 'Have a project described in an AGENTS.md file', arg: 'project' },
  { name: 'add-dir', also: ['share'], words: 'Share a folder on this computer with them' },
  { name: 'todos', also: ['board', 'work'], words: 'The board with all tasks' },
  { name: 'stop', also: ['cancel'], words: 'Stop what they are doing' },
  { name: 'clear', also: ['reset', 'new'], words: 'Empty this chat' },
  { name: 'copy', also: [], words: 'Copy the last answer' },
  { name: 'export', also: [], words: 'Copy this whole chat' },
  { name: 'voice', also: ['speak'], words: 'Talk with them live' },
  { name: 'theme', also: ['color'], words: 'Change the colours', arg: 'name' },
  { name: 'config', also: ['settings'], words: 'All settings' },
  { name: 'login', also: ['logout', 'setup'], words: 'Sign in to an AI, or out of one' },
];
/** Commands of Claude Code that have no place here, and why. */
const KEPT = 'Every chat is kept. Click a person to go on where you left off.';
const SHORT = 'Chats stay short by themselves: only the last 30 lines go to the AI.';
const TERMINAL = 'That one is for Claude Code’s terminal, and Krampus has no terminal.';
export const ELSEWHERE = {
  resume: KEPT, continue: KEPT, rewind: KEPT, checkpoint: KEPT, fork: KEPT, branch: KEPT, rename: KEPT, compact: SHORT, context: SHORT,
  ...Object.fromEntries(['hooks', 'statusline', 'vim', 'ide', 'terminal-setup', 'keybindings', 'output-style', 'fast', 'bug', 'feedback', 'release-notes', 'upgrade', 'remote-control', 'install-github-app', 'install-slack-app', 'exit', 'quit'].map((k) => [k, TERMINAL])),
};

/** "/model opus" becomes { name: 'model', rest: 'opus' }. A path such as /Users/me is not a command. */
export function split(text) {
  const m = /^\/([a-z][\w:.-]*)(?:\s+([\s\S]*))?$/i.exec(text.trim());
  return m && { name: m[1].toLowerCase(), rest: (m[2] ?? '').trim() };
}
export const commandNamed = (name) => COMMANDS.find((c) => c.name === name || c.also.includes(name));

/** What fits what was typed so far, the closest first. Each thing in the list has a name, and maybe a label and other names. */
export function matching(list, typed, most = 60) {
  const t = typed.toLowerCase();
  const near = (x) => {
    const names = [x.name, ...(x.also ?? []), x.label ?? ''].map((n) => n.toLowerCase());
    if (names[0] === t) return 0;
    if (names[0].startsWith(t)) return 1;
    if (names.some((n) => n.startsWith(t))) return 2;
    if (names.some((n) => n.split(/[\s:-]/).some((w) => w.startsWith(t)))) return 3;
    return names.some((n) => n.includes(t)) ? 4 : 9;
  };
  return list.map((x) => [near(x), x]).filter(([n]) => n < 9).sort((a, b) => a[0] - b[0]).slice(0, most).map(([, x]) => x);
}
