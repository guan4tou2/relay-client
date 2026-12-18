'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { watchQuitFile } = require('../src/main/quit-watch');

jest.mock('electron', () => ({ app: { isPackaged: true, getVersion: () => '1.3.9' } }));
jest.mock('../src/main/state', () => ({ send: jest.fn() }));
jest.mock('../src/main/log', () => ({ addLog: jest.fn() }));
jest.mock('../src/update-cache', () => ({ cacheDirFrom: jest.fn(), clearStaleUpdateCache: jest.fn() }));
jest.mock('electron-updater', () => ({
  autoUpdater: {
    on: jest.fn(), checkForUpdates: jest.fn(async () => ({})),
    downloadUpdate: jest.fn(async () => {}), quitAndInstall: jest.fn()
  }
}));
const updater = require('../src/main/updater');
const { autoUpdater } = require('electron-updater');
const cache = require('../src/update-cache');

const previousRoot = process.resourcesPath;
const previousPortable = process.env.PORTABLE_EXECUTABLE_FILE;
let dir, file, stop;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-idle-'));
  file = path.join(dir, 'quit-request');
  process.resourcesPath = dir;
  delete process.env.PORTABLE_EXECUTABLE_FILE;
  jest.clearAllMocks();
});
afterEach(() => {
  stop?.();
  stop = null;
  jest.restoreAllMocks();
  jest.useRealTimers();
  if (previousRoot === undefined) delete process.resourcesPath;
  else process.resourcesPath = previousRoot;
  if (previousPortable === undefined) delete process.env.PORTABLE_EXECUTABLE_FILE;
  else process.env.PORTABLE_EXECUTABLE_FILE = previousPortable;
  fs.rmSync(dir, { recursive:true, force:true });
});

test('desktop shutdown listens for a new request, ignores stale and unrelated files', async () => {
  fs.writeFileSync(file, 'old');
  const done = jest.fn();
  const received = new Promise(resolve => {
    stop = watchQuitFile(file, () => { done(); resolve(); });
  });
  expect(fs.existsSync(file)).toBe(false);
  fs.writeFileSync(path.join(dir, 'window.json'), '{}');
  await new Promise(resolve => setTimeout(resolve, 40));
  expect(done).not.toHaveBeenCalled();
  fs.writeFileSync(file, 'new');
  await received;
  expect(done).toHaveBeenCalledTimes(1);
  expect(fs.existsSync(file)).toBe(false);
});

test('watcher does not poll while idle and falls back if the OS stops delivering events', () => {
  jest.useFakeTimers();
  const events = Object.assign(new EventEmitter(), { close:jest.fn() });
  jest.spyOn(fs, 'watch').mockReturnValue(events);
  const done = jest.fn();
  stop = watchQuitFile(file, done);
  expect(jest.getTimerCount()).toBe(0);
  events.emit('error', new Error('watch unavailable'));
  fs.writeFileSync(file, 'new');
  jest.advanceTimersByTime(800);
  expect(done).toHaveBeenCalledTimes(1);
  expect(jest.getTimerCount()).toBe(0);
});

test('unavailable watcher uses fallback and releases its timer on shutdown', () => {
  jest.useFakeTimers();
  jest.spyOn(fs, 'watch').mockImplementation(() => { throw new Error('unavailable'); });
  const done = jest.fn();
  stop = watchQuitFile(file, done);
  expect(jest.getTimerCount()).toBe(1);
  stop();
  fs.writeFileSync(file, 'new');
  jest.advanceTimersByTime(1600);
  expect(done).not.toHaveBeenCalled();
  expect(jest.getTimerCount()).toBe(0);
});

function handlers() {
  const actions = {};
  updater.registerIpc({ handle: (name, fn) => { actions[name] = fn; } });
  return actions;
}

test('portable EXE with packaged update metadata cannot launch the installer or touch its cache', async () => {
  jest.useFakeTimers();
  process.env.PORTABLE_EXECUTABLE_FILE = path.join(dir, 'Portable.exe');
  fs.writeFileSync(path.join(dir, 'app-update.yml'), 'provider: github');
  const actions = handlers();
  updater.checkUpdatesOnStartup();
  updater.sweepStaleUpdateCache();
  jest.advanceTimersByTime(5000);
  for (const name of ['check-for-updates','download-update','quit-and-install']) {
    expect(await actions[name]()).toMatchObject({ ok:false, error:expect.stringContaining('免安裝版') });
  }
  expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
  expect(autoUpdater.downloadUpdate).not.toHaveBeenCalled();
  expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
  expect(cache.clearStaleUpdateCache).not.toHaveBeenCalled();
});

test('installed build can check for updates when its metadata exists', async () => {
  jest.useFakeTimers();
  const actions = handlers();
  expect(await actions['check-for-updates']()).toMatchObject({ ok:false });
  fs.writeFileSync(path.join(dir, 'app-update.yml'), 'provider: github');
  updater.checkUpdatesOnStartup();
  jest.advanceTimersByTime(4000);
  expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
  expect(await actions['check-for-updates']()).toMatchObject({ ok:true });
});
