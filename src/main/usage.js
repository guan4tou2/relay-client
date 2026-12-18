'use strict';

// Store hourly byte totals only. No destinations, payloads or account data.
const hour = 3600000;
class Usage {
  constructor(rows = [], days = 30) {
    this.days = days;
    this.rows = new Map(rows.map(r => [r.time + ':' + r.id, r]));
    this.previous = new Map();
    this.active = new Map();
    this.dirty = false;
    this.oldest = -Infinity; // Scan restored rows once, then only when a bucket can expire.
  }
  bucket(id, now) {
    const time = Math.floor(now / hour) * hour;
    const key = time + ':' + id;
    if (!this.rows.has(key)) {
      this.rows.set(key, { id, time, up: 0, down: 0, ms: 0 });
      this.oldest = Math.min(this.oldest, time);
    }
    this.dirty = true;
    return this.rows.get(key);
  }
  sample(id, s, now = Date.now()) {
    if (!this.active.has(id)) this.active.set(id, now);
    const prior = this.previous.get(id) || { up: 0, down: 0 };
    const up = Math.max(0, Number(s.bytesUp ?? prior.up) || 0);
    const down = Math.max(0, Number(s.bytesDown ?? prior.down) || 0);
    const row = this.bucket(id, now);
    row.up += up < prior.up ? up : up - prior.up;
    row.down += down < prior.down ? down : down - prior.down;
    this.previous.set(id, { up, down });
  }
  tick(id, now) {
    let start = Math.max(this.active.get(id) ?? now, now - this.days * 24 * hour);
    while (start < now) {
      const row = this.bucket(id, start);
      const end = Math.min(now, row.time + hour);
      row.ms += end - start;
      start = end;
    }
    this.active.set(id, now);
  }
  stop(id, now = Date.now()) {
    this.tick(id, now);
    this.active.delete(id);
    this.previous.delete(id);
  }
  advance(now = Date.now()) {
    for (const id of this.active.keys()) this.tick(id, now);
    const cutoff = now - (this.days * 24 + 1) * hour;
    if (this.oldest > cutoff) return;
    this.oldest = Infinity;
    for (const [key, row] of this.rows) {
      if (row.time <= cutoff) {
        this.rows.delete(key);
        this.dirty = true;
      } else this.oldest = Math.min(this.oldest, row.time);
    }
  }
  snapshot(now = Date.now()) {
    this.advance(now);
    return [...this.rows.values()];
  }
}

let usage, db, timer, logError;
function flush() {
  if (!usage) return;
  usage.advance();
  if (!usage.dirty) return;
  try { db.set('rows', [...usage.rows.values()]); usage.dirty = false; }
  catch (e) { logError('warn', 'system', '流量統計寫入失敗', e.message); }
}
function start(ipc, Store, log) {
  logError = log;
  db = new Store({ name: 'usage' });
  usage = new Usage(db.get('rows', []), db.get('days', 30));
  timer = setInterval(flush, 60000);
  timer.unref();
  ipc.handle('usage-read', () => ({ days: usage.days, rows: usage.snapshot() }));
  ipc.handle('usage-retain', (_, days) => {
    if (![7, 30, 90, 365].includes(days)) throw new Error('不支援的保留期限');
    db.set('days', days);
    usage.days = days; flush();
  });
}
function attach(manager) {
  manager.on('stats', (id, stats) => usage?.sample(id, stats));
  manager.on('started', id => { if (usage && !usage.active.has(id)) usage.active.set(id, Date.now()); });
  manager.on('stopped', id => usage?.stop(id));
  manager.on('settled', () => {
    if (!usage) return;
    const live = new Set(manager.status().filter(s => s.running).map(s => s.id));
    for (const id of usage.active.keys()) if (!live.has(id)) usage.stop(id);
  });
}
module.exports = { Usage, start, attach, flush };
