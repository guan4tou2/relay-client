'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {atomicWrite} = require('./durable');
const { randomUUID } = require('node:crypto');

// Snapshots never cross IPC. Only the index and a summary of changes do.
function summary(data) {
  const settings = data.settings || {};
  return { servers: data.servers?.length || 0, routes: settings.routes?.length || 0,
    rules: settings.split?.rules?.length || 0, creds: data.creds?.length || 0 };
}

class History {
  constructor(dir, cipher, read, replace) {
    this.dir = dir;
    this.cipher = cipher;
    this.read = read;
    this.replace = replace;
    fs.mkdirSync(dir, { recursive: true });
    this.items = [];
    for (const name of fs.readdirSync(dir)) {
      if (!/^[a-f0-9-]{36}\.json$/.test(name)) continue;
      try {
        const item = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
        if (name === item.id + '.json' && item.at) this.items.push(item);
      } catch { /* Keep damaged files for manual recovery. */ }
    }
    this.items.sort((a, b) => b.at - a.at);
    this.undo = this.items.filter(i => !i.named).slice(0, 50);
    this.redo = [];
    this.pointer = path.join(this.dir, 'stack.json');
    try {
      const saved = JSON.parse(fs.readFileSync(this.pointer, 'utf8'));
      if (saved.latest === this.undo[0]?.id) {
        const byId = new Map(this.undo.map(item => [item.id, item]));
        this.undo = saved.undo.map(id => byId.get(id)).filter(Boolean);
        this.redo = saved.redo.map(id => byId.get(id)).filter(Boolean);
      }
    } catch { /* Older backups may have no timeline. */ }
    this.version = 0;
  }

  checkpoint() {
    const pointer = { latest:this.items.find(i => !i.named)?.id, undo:this.undo.map(x => x.id), redo:this.redo.map(x => x.id) };
    try {
      atomicWrite(this.pointer,JSON.stringify(pointer));
    } catch { /* The snapshots survive even if only the timeline cannot be saved. */ }
  }

  list() {
    return { version: this.version, items: this.items, undo: this.undo[0]?.id, redo: this.redo[0]?.id, current: summary(this.read()) };
  }

  save(label, named = false) {
    const data = this.read();
    const id = randomUUID();
    const at = Math.max(Date.now(), (this.items[0]?.at || 0) + 1);
    const item = { id, label: String(label).trim().slice(0, 64), at, named, ...summary(data) };
    const blob = this.cipher.encrypt(JSON.stringify(data));
    atomicWrite(path.join(this.dir, id + '.bin'), blob);
    try { atomicWrite(path.join(this.dir, id + '.json'), JSON.stringify(item)); }
    catch (error) { fs.unlinkSync(path.join(this.dir, id + '.bin')); throw error; }
    this.items.unshift(item);
    return item;
  }

  drop(item) {
    if (!item || !this.items.includes(item)) return;
    for (const ext of ['.bin', '.json']) fs.rmSync(path.join(this.dir, item.id + ext), { force: true });
    this.items = this.items.filter(x => x !== item);
    this.undo = this.undo.filter(x => x !== item);
    this.redo = this.redo.filter(x => x !== item);
  }

  trim() {
    for (const item of this.items.filter(i => !i.named).slice(50)) {
      try { this.drop(item); } catch { /* Retry at the next checkpoint. */ }
    }
  }

  change(label, write) {
    const item = this.save(label);
    try { write(); } catch (error) { this.drop(item); throw error; }
    this.undo.unshift(item);
    this.redo = [];
    this.version++;
    this.trim();
    this.checkpoint();
  }

  load(id) {
    const item = this.items.find(i => i.id === id);
    if (!item) throw new Error('找不到這份備份');
    const blob = fs.readFileSync(path.join(this.dir, item.id + '.bin'));
    const data = JSON.parse(this.cipher.decrypt(blob));
    if (!data?.settings || !Array.isArray(data.servers) || !Array.isArray(data.creds)) throw new Error('備份格式不完整');
    return data;
  }

  preview(id) {
    const before = this.read(), after = this.load(id);
    const sections = d => {
      const { routes, split, ...settings } = d.settings;
      return { '伺服器': d.servers, '路由': routes, '分流': split, '憑證': d.creds, '偏好設定': settings };
    };
    const a = sections(before), b = sections(after);
    const details = [];
    const diff = (category, left, right) => {
      const index = rows => new Map((Array.isArray(rows) ? rows : []).map((row,i) => [row.id ?? i, row]));
      const prev = index(left), next = index(right);
      for (const key of new Set([...prev.keys(), ...next.keys()])) {
        const x = prev.get(key), y = next.get(key);
        if (JSON.stringify(x) === JSON.stringify(y)) continue;
        const action = !x ? '新增' : !y ? '移除' : '修改';
        const item = y || x;
        details.push(category + ' · ' + action + ' ' + String(item.name || item.label || '未命名').slice(0,100));
      }
    };
    for (const section of ['路由','伺服器','憑證']) diff(section, a[section], b[section]);
    diff('規則', a.分流?.rules, b.分流?.rules);
    for (const section of ['分流','偏好設定']) {
      const left = a[section] || {}, right = b[section] || {};
      for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
        if (key !== 'rules' && JSON.stringify(left[key]) !== JSON.stringify(right[key])) details.push(section + ' · ' + key);
      }
    }
    return { details, current: summary(before), target: summary(after), version: this.version,
      changes: Object.keys(a).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])) };
  }

  restore(id, mode, version) {
    if (version !== this.version) throw new Error('設定已變動，請重新確認');
    if (mode === 'undo' && this.undo[0]?.id !== id || mode === 'redo' && this.redo[0]?.id !== id) throw new Error('操作紀錄已更新');
    const data = this.load(id);
    const backup = this.save('還原前的設定');
    try { this.replace(data); } catch (e) { this.drop(backup); throw e; }
    if (mode === 'undo') { this.undo.shift(); this.redo.unshift(backup); }
    else {
      if (mode === 'redo') this.redo.shift(); else this.redo = [];
      this.undo.unshift(backup);
    }
    this.version++;
    this.trim();
    this.checkpoint();
  }
}
module.exports = History;
