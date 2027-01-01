// Is the team the right size for the work? Counted here, so that the AI is asked only when there is something to decide.
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
export const SMALLEST = 3; // below this nobody is let go by themselves
export const AT_ONCE = 2; // how many may be let go in one look

/** What everybody has to do. free: how long they have had nothing, in ms. ready(task) says whether it could start now. */
export function workload(team, tasks, ready, now = Date.now()) {
  return team.map((a) => {
    const mine = tasks.filter((t) => t.to === a.id);
    const open = mine.filter((t) => ['working', 'asking', 'waiting'].includes(t.status));
    return {
      a, open,
      queue: open.filter(ready),
      done: mine.filter((t) => t.status === 'done').length,
      failed: mine.filter((t) => t.status === 'failed').length,
      free: open.length ? 0 : now - Math.max(a.since ?? now, ...mine.map((t) => t.ended ?? t.at)),
    };
  });
}

/** Who could be let go without anyone missing them. keep(a): somebody who always stays. */
export const spare = (loads, keep, least = DAY) => (loads.length <= SMALLEST ? [] : loads.filter((l) => !l.open.length && l.free >= least && !l.a.keep && !keep(l.a)).map((l) => l.a));

/** Why it is time to look at the team, or null. last: when it was looked at, { crowded, spare }. */
export function reason(loads, tasks, { keep, openings, last = {}, now = Date.now() }) {
  const full = loads.filter((l) => l.queue.length >= 2 && l.open.length > l.queue.length); // busy, and more could start
  if (full.length && (openings || loads.some((l) => !l.open.length)) && now - (last.crowded ?? 0) > 15 * MINUTE) return 'crowded';
  // Nobody is called idle while the whole company rests.
  const moving = tasks.some((t) => t.status === 'done' && now - (t.ended ?? t.at) < DAY);
  return moving && spare(loads, keep).length && now - (last.spare ?? 0) > 20 * HOUR ? 'spare' : null;
}

const long = (ms) => (ms < HOUR ? `${Math.round(ms / MINUTE)} minutes` : ms < 2 * DAY ? `${Math.round(ms / HOUR)} hours` : `${Math.round(ms / DAY)} days`);
/** The numbers in words, for whoever decides. */
export const report = (loads) => loads.map(({ a, open, queue, done, failed, free }) => `- ${a.name}, ${a.role} in ${a.dept}${a.lead ? ', leads it' : ''}: ${open.length ? `${open.length} open (${queue.length} could start now but wait for them): ${open.map((t) => `“${t.title}” ${t.status}`).join('; ')}` : `nothing to do for ${long(free)}`}. Finished ${done}, failed ${failed}.`).join('\n');
