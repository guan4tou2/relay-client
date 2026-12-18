'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');

function atomicWrite(file,data) {
  const tmp = path.join(path.dirname(file),'.relay-'+randomUUID()+'.tmp');
  let fd;
  try {
    fd = fs.openSync(tmp,'wx',0o600);
    fs.writeFileSync(fd,data);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tmp,file);
  } catch (error) {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch {} }
    try { fs.unlinkSync(tmp); } catch {}
    if (error.code === 'ENOSPC' || error.code === 'EDQUOT') {
      throw Object.assign(new Error('磁碟空間不足，未能儲存。請釋放空間後重試。'),{code:error.code});
    }
    throw error;
  }
}

// Config and usage are JSON stores. Never fall back to truncating the live file.
function durableStore(Store) {
  return class extends Store {
    constructor(options) { super(options); }
    _write(value) { atomicWrite(this.path,JSON.stringify(value)); }
  };
}
function parseConfig(text) {
  const data = JSON.parse(text);
  const record = x=>x && typeof x==='object' && !Array.isArray(x);
  if (!record(data) || (data.settings !== undefined && !record(data.settings)) ||
      [data.servers,data.creds,data.settings?.routes,data.settings?.split?.rules]
        .some(rows=>rows!==undefined && (!Array.isArray(rows) || !rows.every(record)))) {
    throw new SyntaxError('設定檔格式不完整');
  }
  return data;
}
function beginSession(dir,version) {
  const file = path.join(dir,'desktop-session.json');
  const previous = fs.existsSync(file);
  atomicWrite(file,JSON.stringify({version,at:Date.now()}));
  return {previous,finish:()=>fs.rmSync(file,{force:true})};
}
module.exports = {atomicWrite,durableStore,parseConfig,beginSession};
