// Everybody can have several chats with you, each in a project or in the office's own folder.
// The one you are in keeps its lines in office.chats, where everything else looks for them. The others keep their own.
const CHATS = 40; // for one person
const LINES = 150; // that a chat keeps when you leave it. Claude Code and Codex keep all of it themselves

/** The first thing you said, unless the chat has a name. */
export function titleOf(thread, lines = thread.lines ?? []) {
  const first = thread.title || lines.find((l) => l.who === 'boss')?.text;
  return first ? first.replace(/\s+/g, ' ').trim().slice(0, 80) : 'New chat';
}
export const folderName = (folder) => folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder;

/** A chat is { id, title, folder, app, session, fork }, and { at, lines } once you left it. session: where Claude Code or Codex keeps it. */
export function keepThreads(office, uid) {
  const of = (who) => ((office.threads ??= {})[who] ??= { now: { id: uid() }, old: [] });
  /** Puts the chat you are in with the others, unless nothing was said in it. Returns its id. */
  function leave(who) {
    const it = of(who);
    const lines = office.chats[who] ?? [];
    if (lines.some((l) => l.who !== 'note')) it.old = [{ ...it.now, title: titleOf(it.now, lines), at: Date.now(), lines: lines.slice(-LINES) }, ...it.old].slice(0, CHATS);
    return it.now.id;
  }
  return {
    now: (who) => of(who).now,
    old: (who) => of(who).old,
    /** Starts a chat, or goes on with one from elsewhere when it has lines. Returns the id of the one you left. */
    start(who, { lines = [], ...about } = {}) {
      const left = leave(who);
      of(who).now = { ...about, id: uid() };
      office.chats[who] = lines;
      return left;
    },
    go(who, id) {
      const it = of(who);
      const next = it.old.find((t) => t.id === id);
      if (!next) return null;
      it.old = it.old.filter((t) => t !== next);
      const left = leave(who);
      const { lines, at: _at, ...now } = next;
      it.now = now;
      office.chats[who] = lines;
      return left;
    },
    drop(who, id) { const it = of(who); it.old = it.old.filter((t) => t.id !== id); },
    /** Who already has this chat of Claude Code or Codex, and where. */
    holder(session) {
      for (const [who, { now, old }] of Object.entries(office.threads ?? {})) {
        const t = [now, ...old].find((x) => x.session === session);
        if (t) return { who, id: t.id };
      }
      return null;
    },
    forget(who) { const id = office.threads?.[who]?.now.id; delete office.threads?.[who]; return id; },
  };
}
