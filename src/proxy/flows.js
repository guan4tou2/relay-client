// Read counters on demand to avoid an IPC event for every packet.
class Flows {
  constructor() { this.active = new Map(); }
  track(client, upstream, host, port) {
    const start = Date.now(), sent = upstream.bytesWritten, received = upstream.bytesRead;
    this.active.set(upstream, () => ({
      start, host: String(host).slice(0,255), port, source: client.remotePort,
      up: Math.max(0,upstream.bytesWritten-sent), down: Math.max(0,upstream.bytesRead-received),
    }));
    upstream.once('close', () => this.active.delete(upstream));
  }
  list(limit) {
    const out = [];
    for (const sample of this.active.values()) {
      if (out.length >= limit) break;
      out.push(sample());
    }
    return out;
  }
}
module.exports = Flows;
