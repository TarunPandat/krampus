// Dances and other movements. The agents make them up from these parts, so there is no list of dances to keep.
export const BEAT = 0.45; // seconds
export const ARMS = ['down', 'up', 'wide', 'forward', 'hips', 'wave', 'clap', 'pump', 'swing', 'roll', 'robot', 'flap'];
export const BODY = ['stand', 'bounce', 'sway', 'step', 'kick', 'jump', 'squat', 'spin', 'bow'];

/** Keeps what can be danced: at most 16 moves of 1 to 8 beats. */
export const tidyMoves = (moves) => (Array.isArray(moves) ? moves : []).filter((m) => ARMS.includes(m?.arms) && BODY.includes(m?.body)).slice(0, 16).map(({ arms, body, beats }) => ({ arms, body, beats: Math.min(8, Math.max(1, Math.round(beats) || 2)) }));

/** The move at this beat. at: beats since it began. part: how much of it is done, from 0 to 1. Starts over at the end. */
export function moveAt(moves, beat) {
  const all = moves.reduce((n, m) => n + m.beats, 0);
  let at = ((beat % all) + all) % all;
  for (const m of moves) {
    if (at < m.beats) return { ...m, at, part: at / m.beats };
    at -= m.beats;
  }
  return { ...moves[0], at: 0, part: 0 };
}

/** Puts a move into a pose, see Figure.animate. Arms: a swings forward, z out to the side, e bends the elbow. */
export function strike(p, { arms, body, beats, at, part }) {
  const slow = Math.sin(at * Math.PI); // left on one beat, right on the next
  const fast = Math.sin(at * Math.PI * 2);
  const hop = Math.abs(slow);
  const both = (a, z, e) => { p.aL = p.aR = a; p.zL = p.zR = z; p.eL = p.eR = e; };
  ({
    down() {},
    up: () => both(-2.9 + fast * 0.15, 0.25 + hop * 0.15, -0.1),
    wide: () => both(0, 1.4 + fast * 0.12, -0.15),
    forward: () => both(-1.45, 0.05, -0.1 - hop * 0.3),
    hips: () => both(0.3, 0.7, -1.5),
    wave() { p.aR = -2.75; p.zR = 0.3 + fast * 0.35; p.eR = -0.3; },
    clap: () => both(-1.25, 0.4 - hop * 0.6, -0.5),
    pump() { both(0, 0.2, -0.6); p.aL = -2.1 - slow * 0.8; p.aR = -2.1 + slow * 0.8; },
    swing() { p.aL = slow * 1.1; p.aR = -slow * 1.1; p.eL = p.eR = -0.7; },
    roll() { both(0, -0.1, 0); p.aL = -1.1 + fast * 0.25; p.aR = -1.1 - fast * 0.25; p.eL = -1.2 + Math.cos(at * Math.PI * 2) * 0.35; p.eR = -1.2 - Math.cos(at * Math.PI * 2) * 0.35; },
    robot() { const left = Math.floor(at) % 2; both(0, 0.15, 0); p[left ? 'aL' : 'aR'] = -1.5; p[left ? 'aR' : 'aL'] = 0.2; p[left ? 'eL' : 'eR'] = -1.5; p.hy = left ? 0.5 : -0.5; },
    flap: () => both(0.1, 0.6 + fast * 0.45, -1.5),
  })[arms]();
  const bend = (much) => { p.y -= 0.19 * much; p.lL = p.lR = -1.1 * much; p.kL = p.kR = 1.7 * much; }; // the feet stay on the floor
  ({
    stand() {},
    bounce: () => bend(hop * 0.35),
    sway() { p.tilt = slow * 0.16; bend(0.1); },
    step() { p.lL = -Math.max(0, slow) * 0.7; p.kL = Math.max(0, slow) * 1.1; p.lR = -Math.max(0, -slow) * 0.7; p.kR = Math.max(0, -slow) * 1.1; p.tilt = -slow * 0.05; },
    kick() { p.lL = -Math.max(0, slow) * 1.25; p.lR = -Math.max(0, -slow) * 1.25; p.y += hop * 0.03; },
    jump() { const up = Math.sin(at * Math.PI * 2 - Math.PI / 2); if (up > 0) p.y += up * 0.24; else bend(-up * 0.45); },
    squat: () => bend((1 - Math.cos(at * Math.PI)) / 2),
    spin() { p.turn = part * Math.PI * 2 * Math.max(1, Math.round(beats / 4)); p.y += hop * 0.02; },
    bow() { const down = Math.sin(part * Math.PI); p.lean = down * 0.9; p.lL = p.lR = -p.lean; p.hx = down * 0.35; },
  })[body]();
}
