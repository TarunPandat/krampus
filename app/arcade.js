// The game on the arcade machine: letters fall, you catch them in your tray. Meetings you had better dodge.
export const [WIDE, HIGH] = [320, 240];
const TRAY = 26; // half its width
const KINDS = { letter: { points: 1, color: '#fff7df' }, coffee: { points: 3, color: '#8a5230' }, meeting: { points: 0, color: '#d0303a' } };

export class Inbox {
  constructor(rng = Math.random) { Object.assign(this, { rng, best: 0 }); this.start(); }

  start() { Object.assign(this, { x: WIDE / 2, falling: [], score: 0, lives: 3, over: false, next: 0.4, time: 0 }); }

  /** steer: -1 to 1, or further when the mouse was moved. */
  step(dt, steer) {
    if (this.over) return;
    this.time += dt;
    this.x = Math.min(WIDE - TRAY, Math.max(TRAY, this.x + steer * 210 * dt));
    if ((this.next -= dt) <= 0) {
      const luck = this.rng();
      this.falling.push({ kind: luck < 0.2 ? 'meeting' : luck < 0.32 ? 'coffee' : 'letter', x: 16 + this.rng() * (WIDE - 32), y: -10 });
      this.next = Math.max(0.42, 1.15 - this.time * 0.012);
    }
    const speed = Math.min(170, 62 + this.time * 1.4);
    for (const f of this.falling) {
      f.y += speed * dt;
      const caught = f.y > HIGH - 26 && f.y < HIGH - 8 && Math.abs(f.x - this.x) < TRAY + 6;
      if (!caught && f.y < HIGH + 10) continue;
      f.gone = true;
      if (caught) this.score += KINDS[f.kind].points;
      if (caught === (f.kind === 'meeting')) this.lives -= f.kind === 'coffee' ? 0 : 1; // a missed coffee is only sad
    }
    this.falling = this.falling.filter((f) => !f.gone);
    this.best = Math.max(this.best, this.score);
    this.over = this.lives <= 0;
  }

  draw(c) {
    c.fillStyle = '#10182a';
    c.fillRect(0, 0, WIDE, HIGH);
    c.textAlign = 'center';
    for (const f of this.falling) {
      c.fillStyle = KINDS[f.kind].color;
      if (f.kind === 'coffee') { c.fillRect(f.x - 6, f.y - 6, 12, 13); c.fillRect(f.x + 6, f.y - 3, 4, 6); continue; }
      c.fillRect(f.x - 10, f.y - 7, 20, 14);
      c.strokeStyle = f.kind === 'letter' ? '#a08f63' : '#ffffff';
      c.lineWidth = 1.5;
      c.beginPath();
      if (f.kind === 'letter') { c.moveTo(f.x - 10, f.y - 7); c.lineTo(f.x, f.y + 1); c.lineTo(f.x + 10, f.y - 7); } else { c.moveTo(f.x - 5, f.y - 3); c.lineTo(f.x + 5, f.y + 4); c.moveTo(f.x + 5, f.y - 3); c.lineTo(f.x - 5, f.y + 4); }
      c.stroke();
    }
    c.fillStyle = '#ffd23f';
    c.fillRect(this.x - TRAY, HIGH - 16, TRAY * 2, 5);
    for (const side of [-1, 1]) c.fillRect(this.x + side * (TRAY - 2) - 2, HIGH - 24, 4, 10);
    c.font = '700 15px "Barlow Semi Condensed", sans-serif';
    c.fillStyle = '#bff4ff';
    c.textAlign = 'left';
    c.fillText(`Caught ${this.score}`, 10, 20);
    c.textAlign = 'right';
    c.fillText(`${this.lives} ${this.lives === 1 ? 'life' : 'lives'}`, WIDE - 10, 20);
    if (!this.over) return;
    c.textAlign = 'center';
    c.fillStyle = '#10182acc';
    c.fillRect(0, 76, WIDE, 84);
    c.fillStyle = '#ffffff';
    c.font = '700 26px "Barlow Semi Condensed", sans-serif';
    c.fillText('Inbox full', WIDE / 2, 110);
    c.font = '600 15px "Barlow Semi Condensed", sans-serif';
    c.fillText(`You caught ${this.score}. Best ${this.best}. Space plays again.`, WIDE / 2, 138);
  }
}
