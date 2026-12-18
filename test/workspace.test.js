const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const History = require('../src/store/history');
const { Usage } = require('../src/main/usage');
const mockCipher = { encrypt: s => Buffer.from(s), decrypt: b => b.toString() };
let dir, archive, data;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-test-history-'));
  data = { servers: [], settings: { routes: [] }, creds: [] };
  archive = new History(dir, mockCipher, () => data, value => { data = value; });
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

test('undo/redo supports several steps and invalidates stale previews', () => {
  const id = archive.save('empty', true).id;
  const stale = archive.preview(id);
  for (const name of ['one','two','three']) archive.change('add', () => data.servers.push({ name }));
  expect(() => archive.restore(id,'restore',stale.version)).toThrow(/變動/);
  for (const mode of ['undo','undo','redo']) archive.restore(archive.list()[mode], mode, archive.version);
  expect(data.servers.map(s => s.name)).toEqual(['one','two']);
  const reopened = new History(dir, mockCipher, () => data, () => {});
  expect(reopened.list().redo).toBe(archive.list().redo);
  expect(reopened.list().undo).toBe(archive.list().undo);
  expect(archive.preview(id).changes).toEqual(['伺服器']);
  archive.restore(id, 'restore', archive.version);
  expect(data.servers).toHaveLength(0);
  expect(archive.list().redo).toBeUndefined();
  expect(JSON.stringify(archive.list())).not.toContain('"one"');
});
test('50 automatic revisions plus named profiles survive a restart', () => {
  const profile = archive.save('work', true);
  for (let n = 0; n < 55; n++) archive.change('update', () => { data.settings.n = n; });
  const reloaded = new History(dir, mockCipher, () => data, () => {});
  expect(reloaded.items).toHaveLength(51);
  expect(reloaded.load(profile.id).settings.n).toBeUndefined();
  expect(reloaded.load(reloaded.list().undo).settings.n).toBe(53);
});
test('failed writes, failed restore and corrupted profile leave live data unchanged', () => {
  expect(() => archive.change('test', () => { throw Error('failed'); })).toThrow();
  expect(archive.items).toHaveLength(0);
  const saved = archive.save('saved', true);
  archive.replace = () => { throw Error('failed'); };
  expect(() => archive.restore(saved.id, 'restore', 0)).toThrow('failed');
  expect(archive.items).toHaveLength(1);
  fs.writeFileSync(path.join(dir, saved.id + '.bin'), 'invalid');
  expect(() => archive.restore(saved.id, 'restore', 0)).toThrow();
  expect(archive.version).toBe(0);
});
test('hour boundaries, cumulative counters, reconnect, retention', () => {
  const u = new Usage([],7), h = 3600000;
  u.sample('a',{ bytesUp:3,bytesDown:10 },h-500);
  u.sample('a',{ bytesUp:9,bytesDown:14 },h+200);
  u.stop('a',h+400);
  u.sample('a',{ bytesUp:2,bytesDown:1 },h+500);
  expect(u.snapshot(h+600)).toEqual([
    {id:'a',time:0,up:3,down:10,ms:500},
    {id:'a',time:h,up:8,down:5,ms:500}
  ]);
  u.stop('a',h+600);
  expect(u.snapshot(9*24*h)).toEqual([]);
});
test('72 virtual hours with one sample per second', () => {
  const u = new Usage();
  for (let n=0; n<72*3600; n++) {
    u.sample('r',{bytesUp:n, bytesDown:n*4},n*1000);
    if (n%60 === 0) u.snapshot(n*1000);
  }
  const rows = u.snapshot(72*3600000);
  expect(rows).toHaveLength(72);
  expect(rows.reduce((n,r) => n+r.down,0)).toBe(4*(72*3600-1));
  expect(rows.reduce((n,r) => n+r.ms,0)).toBe(72*3600000);
});

test('idle usage avoids rescanning unchanged history and respects shorter retention', () => {
  const hour = 3600000;
  const u = new Usage([{ id:'a', time:hour }, { id:'b', time:2 * hour }], 30);
  const iterator = jest.spyOn(u.rows, Symbol.iterator);
  u.advance(169 * hour);
  for (let min = 0; min < 60; min++) u.advance(169 * hour + min * 60000);
  expect(iterator).toHaveBeenCalledTimes(1);
  u.days = 7;
  expect(u.snapshot(170 * hour).map(r => r.id)).toEqual(['b']);
  expect(u.snapshot(171 * hour)).toEqual([]);
  u.bucket('c', 172 * hour);
  expect(u.snapshot(341 * hour)).toEqual([]);
  expect(u.dirty).toBe(true);
});

test('restore details use display names and omit secret values', () => {
  data.servers.push({id:'old',name:'A',password:'private1'});
  data.creds.push({id:'cred',name:'B',pass:'private2'});
  data.settings.split = {rules:[{id:'rule', name:'C', when:{dest:'private3'}}]};
  const id = archive.save('details',true).id;
  data.servers = [{id:'other',name:'D',host:'private4'}];
  data.creds[0].pass = 'private5';
  data.settings.split.rules = [];
  const preview = archive.preview(id);
  expect(preview.details).toEqual(expect.arrayContaining(['伺服器 · 新增 A','伺服器 · 移除 D','憑證 · 修改 B','規則 · 新增 C']));
  expect(JSON.stringify(preview)).not.toContain('private');
});
