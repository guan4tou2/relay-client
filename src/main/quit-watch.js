'use strict';

const fs = require('node:fs');
const path = require('node:path');

// The installer may request shutdown from a second process. Watch only the
// containing directory because the request file is created and removed each time.
function watchQuitFile(file, onRequest) {
  const name = path.basename(file);
  let watcher, poll, retry, stopped = false;
  function stop() {
    stopped = true;
    watcher?.close();
    clearInterval(poll);
    clearTimeout(retry);
  }
  function consume() {
    if (stopped) return;
    try { fs.unlinkSync(file); }
    catch (error) {
      // Windows can report file creation before the writer has closed its handle.
      if (error.code !== 'ENOENT' && !poll && !retry) {
        retry = setTimeout(() => { retry = null; consume(); }, 800);
        retry.unref();
      }
      return;
    }
    stop();
    onRequest();
  }
  function fallback() {
    if (stopped || poll) return;
    watcher?.close();
    poll = setInterval(consume, 800);
    poll.unref();
  }

  try { fs.unlinkSync(file); } catch {} // Discard a request from a previous run.
  try {
    watcher = fs.watch(path.dirname(file), { persistent: false }, (_, changed) => {
      if (!changed || changed === name) consume();
    });
    watcher.on('error', fallback);
  } catch { fallback(); }
  // Close the gap between clearing the old file and registering the watcher.
  if (fs.existsSync(file)) consume();
  return stop;
}

module.exports = { watchQuitFile };
