// How much AI the office has used, per month, and the limit the boss set.
const zero = () => ({ requests: 0, input: 0, output: 0, cost: 0, unpriced: 0 });
const month = (at) => new Date(at).toLocaleDateString('sv').slice(0, 7); // local time, 2027-01
const day = (at) => new Date(at).toLocaleDateString('sv').slice(8, 10);

export class Usage {
  constructor(data, save) { Object.assign(this, { data, save, limits: {} }); }

  now(at = Date.now()) { return (this.data[month(at)] ??= { total: zero(), models: {}, people: {}, days: {} }); }

  /** cost in dollars, or null when the price is not known. plan: covered by a subscription. */
  add({ provider, model, input, output, cost, plan }, who = 'Office', at = Date.now()) {
    const m = this.now(at);
    for (const row of [m.total, (m.models[`${provider}/${model}`] ??= zero()), (m.people[who] ??= zero()), (m.days[day(at)] ??= zero())]) {
      row.requests++;
      row.input += input;
      row.output += output;
      if (cost != null) row.cost += cost;
      else if (!plan) row.unpriced += input + output;
    }
    for (const old of Object.keys(this.data).sort().slice(0, -12)) delete this.data[old];
    this.save(this.data);
  }

  /** The reason no more work may start, or null. */
  over({ dollars, tokens } = {}) {
    const { total } = this.now();
    if (dollars > 0 && total.cost >= dollars) return `The office has used $${total.cost.toFixed(2)} this month and your limit is $${dollars}. Raise it under Settings, Usage.`;
    if (tokens > 0 && total.input + total.output >= tokens) return `The office has used ${(total.input + total.output).toLocaleString('en')} tokens this month and your limit is ${tokens.toLocaleString('en')}. Raise it under Settings, Usage.`;
    return null;
  }

  summary() { return { month: month(Date.now()), ...this.now(), limits: this.limits }; }
}
