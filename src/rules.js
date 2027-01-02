// What agents may do outside the office. Normally they decide by themselves and ask the boss only about critical things.
// The decision is made here, in the main process, right before the act. Nothing an agent reads can change it.

//   allow: never ask      auto: ask only when it is critical      ask: ask every time      never: not at all
export const RULES = ['allow', 'auto', 'ask', 'never'];
export const KINDS = {
  change: 'auto', // files in folders the boss shared. Their own folder is always theirs
  run: 'auto', // commands
  browse: 'auto', // open a web page
  act: 'auto', // click and type there
  look: 'auto', // a picture of the screen
  control: 'auto', // other apps, mouse and keyboard
};

/** Places that hold passwords, keys and sign-ins. Closed to agents, even inside a shared folder. */
export const SECRET = /(^|[/\s"'=])(\.ssh|\.gnupg|\.aws|\.azure|\.kube|\.docker|\.password-store|\.netrc|\.npmrc|\.pypirc|\.git-credentials|\.config\/(gcloud|gh|anthropic|op)|Keychains|Cookies|Login Data|id_(rsa|ed25519|ecdsa)|[^/\s]+\.(pem|p12|pfx|key|keychain-db)|\.env(?!\.(example|sample|template)\b)(\.[\w.-]+)?)(?=$|[/\s"';|&)])/i;

// ---------- what is critical ----------
// Each check says true (ask the boss), false (go ahead) or null (not clear, so a second look by the AI decides).
const ALWAYS_ASK = [
  /\b(sudo|doas|runas|su)\b/, /\b(mkfs\S*|fdisk|diskutil|diskpart|dd|shutdown|reboot|halt)\b/, // the system itself
  /\brm\s(?=.*\s?-\w*[rR])(?=.*\s["']?([/~*$]|\.\.|\.\/?["']?(\s|$)))/, /\bfind\b.*\s-(delete|exec)\b/, /\b(del|erase|rd|rmdir)\s+\/[sq]/i, /\bremove-item\b/i, /\bshred\b/,
  /\bgit\s+(\S+\s+)*?(clean|filter-branch)\b/, /\bgit\s+(\S+\s+)*?push\b.*(\s-\w*[fd]|\s--(force|delete|mirror|prune|all|tags)|\s\+|\s:)/, /\bgit\s+(\S+\s+)*?reset\s+.*--hard/, /\bgit\s+(checkout|restore)\s+(--\s+)?\.(\s|$)/, // work that cannot be got back, or goes out
  /\b(npm|pnpm|yarn|bun|cargo|poetry)\s+publish\b/, /\b(twine\s+upload|gem\s+push|docker\s+push)\b/, /\bgh\s+.*\b(create|delete|merge|close|edit|comment|upload)\b/, /\b(vercel|netlify|fly|heroku|firebase|wrangler|terraform|kubectl|aws|gcloud|az)\b/,
  /\b(curl|wget|iwr|irm|invoke-\w+)\b.*(\s(-d|-F|-T|-X|--data\S*|--form\S*|--upload-file|--request|--post\S*|--method|-Method|-Body)\b|\|)/i, /\b(ssh|scp|sftp|rsync|nc|ncat|telnet|ftp)\b/, /\|\s*(sudo\s+)?(ba|z|da)?sh\b/, /\bbase64\b.*(-d|--decode)/, // out to other computers, or code from them
  /\b(crontab|launchctl|systemctl|schtasks|netsh|osascript|defaults\s+write|reg\s+(add|delete)|security\s|set-executionpolicy)\b/i, /\bchown\b|\bchmod\s+-R/,
  /\b(drop\s+(table|database|schema)|truncate\s+table|delete\s+from)\b/i,
];
const PLAIN = /^(ls|dir|pwd|cat|type|head|tail|wc|grep|rg|which|where|echo|cd|mkdir|git\s+(status|diff|log|show|blame|add)|(npm|pnpm|yarn|bun)\s+(test|(run\s+)?(test|build|lint|check|typecheck|format)(:\w+)?|ls)|node\s+--(test|check|version)|python3?\s+-m\s+(pytest|unittest)|pytest|cargo\s+(test|build|check|clippy|fmt)|go\s+(test|build|vet|fmt)|make(\s+(test|build|check))?|(npx\s+)?(tsc|eslint|prettier|vitest|jest)|mvn\s+test|gradle\s+test|dotnet\s+(test|build))(\s|$)/;

export const critical = {
  command(line) {
    if (SECRET.test(line.replaceAll('\\', '/')) || ALWAYS_ASK.some((re) => re.test(line))) return true;
    // Anything that names a place outside the folder it runs in is not plain.
    return line.split('&&').every((part) => PLAIN.test(part.trim()) && !/[;&|<>`$%\n]|(^|[\s"'=])([~/\\]|[a-z]:)|\.\./i.test(part)) ? false : null;
  },
  /** Files that run by themselves later, such as shell start-up files. */
  file: (full) => /(^|[/\\])(\.git[/\\]|\.(zsh|bash)\w*$|\.z?profile$|LaunchAgents[/\\]|LaunchDaemons[/\\]|autostart[/\\]|Startup[/\\]|\.config[/\\]fish[/\\])/i.test(full),
  /** Opening a page is free, except on your home network and with an address long enough to carry something out. */
  page(url) {
    const { hostname: h, href, search } = new URL(url);
    if (['localhost', '127.0.0.1', '[::1]'].includes(h)) return false;
    if (href.length > 600 || /^(10|127|0)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^\[|\.(local|lan|internal|home)$/.test(h) || !h.includes('.')) return true;
    return search.length > 150 ? null : false;
  },
  click: ({ kind, name }) => (/\b(buy|pay|order|purchase|check ?out|donate|bid|delete|remove|erase|transfer|unsubscribe|subscribe|deactivate|close account)\b/i.test(name) ? true : kind === 'button' ? null : false),
  tool: ({ name, reads }) => (reads ? false : /delete|remove|trash|purge|erase|destroy|\bdrop|pay(?!load)|purchase|\bbuy|transfer|refund|charge|revoke/i.test(name.replaceAll('_', ' ')) ? true : null),
};

/** Shows characters that could make a command look like something else. */
export const visible = (text) => String(text).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** One per job, so a yes for "this task" ends with the task. */
export class Gate {
  granted = new Set();
  line = Promise.resolve();

  /**
   * ask(request) resolves with { ok, all, words } from the boss.
   * judge(request) takes a second look at something that may be critical and resolves with { critical, why }.
   */
  constructor(ask, judge) { Object.assign(this, { ask, judge }); }

  /**
   * Runs act() if rule allows it. rule is read again each time, since the boss may change it while someone works.
   * key says what a yes "for this task" covers. One thing happens at a time, so two edits never overlap.
   */
  pass(rule, { key, critical: risk = null, ...request }, act) {
    const turn = this.line.then(async () => {
      const now = rule();
      if (!['allow', 'auto', 'ask'].includes(now)) throw new Error('The boss has switched this off in Settings. Say what you would need instead of looking for a way around it.');
      const shown = { ...request, what: visible(request.what), detail: request.detail && visible(request.detail) };
      if (now !== 'allow' && !this.granted.has(key)) {
        let ask = now === 'ask' || risk === true;
        if (risk === true) shown.why = 'This kind of thing can delete, send, pay for or change something that is hard to undo.';
        if (!ask && risk === null) {
          const look = await Promise.resolve(this.judge?.(shown)).catch(() => {});
          ask = look?.critical !== false; // no clear answer means ask
          if (look?.why) shown.why = visible(look.why);
        }
        if (ask) {
          const { ok, all, words } = await this.ask({ ...shown, all: key && request.all });
          if (ok !== true) throw new Error(`The boss said no.${words ? ` Their words: “${words}”.` : ''} Do not try to reach the same thing another way.`);
          if (all === true && key) this.granted.add(key);
        }
      }
      return act();
    });
    this.line = turn.catch(() => {});
    return turn;
  }
}
