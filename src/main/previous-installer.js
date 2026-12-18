'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {atomicWrite} = require('../store/durable');
const valid = v=>typeof v==='string' && /^\d+\.\d+\.\d+$/.test(v);
async function digest(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
function metadata(dir) {
  try {
    const item = JSON.parse(fs.readFileSync(path.join(dir,'previous.json'),'utf8'));
    if (valid(item.version) && /^[0-9a-f]{64}$/.test(item.hash)) return item;
  } catch {}
}
function filename(dir,item) {
  return path.join(dir,'RelayClient-Setup-'+item.version+'-'+item.hash.slice(0,12)+'.exe');
}
async function retainInstaller(dir,cache,version) {
  if (!cache || !valid(version)) return false;
  const source = path.join(cache,'installer.exe');
  if (!fs.existsSync(source)) return false;
  const folder = path.join(dir,'rollback');
  fs.mkdirSync(folder,{recursive:true});
  const old = metadata(folder);
  const item = {version,hash:await digest(source)};
  const file = filename(folder,item);
  if (old?.version===version && old.hash===item.hash && fs.existsSync(file) && await digest(file)===item.hash) return true;
  const temp = path.join(folder,crypto.randomUUID()+'.tmp');
  try {
    await fs.promises.copyFile(source,temp,fs.constants.COPYFILE_EXCL);
    if (await digest(temp)!==item.hash) throw new Error('安裝快取已變動，請重試');
    await fs.promises.rename(temp,file);
    atomicWrite(path.join(folder,'previous.json'),JSON.stringify(item));
    if (old && filename(folder,old)!==file) await fs.promises.unlink(filename(folder,old)).catch(()=>{});
    return true;
  } finally { await fs.promises.unlink(temp).catch(()=>{}); }
}
async function findInstaller(dir) {
  const folder=path.join(dir,'rollback'), item=metadata(folder);
  if (!item) return null;
  const file=filename(folder,item);
  if (await digest(file)!==item.hash) throw new Error('安裝檔校驗失敗');
  return file;
}
module.exports={retainInstaller,findInstaller};
