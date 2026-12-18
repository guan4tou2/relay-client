// Sample socket counters only on demand. Each accepted request owns one entry.
function failureCode(error) {
  const msg = String(error?.code || '')+' '+String(error?.message || '');
  if (/timeout|timed out|ETIMEDOUT|逾時/i.test(msg)) return 'timeout';
  if (/ECONNREFUSED|refused/i.test(msg)) return 'refused';
  if (/ENOTFOUND|EAI_AGAIN/i.test(msg)) return 'dns';
  if (/authenticat|407|驗證失敗/i.test(msg)) return 'auth';
  return 'connect_failed';
}

class Flows {
  constructor() {
    this.active = new Map();
    this.pending = 0;
    this.lastAttempt = null;
  }
  begin(client) {
    const entry = {start:Date.now(),source:client.remotePort,phase:'handshake',host:'',port:0};
    this.active.set(entry,()=>({...entry,up:0,down:0}));
    this.pending++;
    return entry;
  }
  connecting(entry, host, port) {
    entry.phase = 'connecting';
    entry.host = String(host).slice(0,255);
    entry.port = port;
  }
  finish(entry, error = null) {
    if (!this.active.delete(entry)) return;
    if (entry.phase !== 'established') this.pending--;
    if (error && entry.phase === 'connecting') {
      this.lastAttempt = {at:Date.now(),ok:false,reason:failureCode(error)};
    }
  }
  track(entry, upstream) {
    this.pending--;
    entry.phase = 'established';
    this.lastAttempt = {at:Date.now(),ok:true};
    const sent = upstream.bytesWritten, received = upstream.bytesRead;
    this.active.set(entry, () => ({
      ...entry,
      up: Math.max(0,upstream.bytesWritten-sent), down: Math.max(0,upstream.bytesRead-received),
    }));
  }
  stats() {
    return {pending:this.pending,established:this.active.size-this.pending,lastAttempt:this.lastAttempt};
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
module.exports = Object.assign(Flows,{failureCode});
