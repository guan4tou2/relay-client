'use strict';

// Summarize RELAY_HIDDEN_ONLY samples without treating CPU time as electrical energy.
const fs = require('node:fs');
const os = require('node:os');
function summarizeIdle(rows) {
  if (rows.length < 2) throw new Error('Wait for at least two samples.');
  const first = rows[0], last = rows.at(-1);
  const privateMiB = rows.map(r=>r.processes.reduce((n,p)=>n+p.privateKiB,0)/1024);
  const elapsed = (last.elapsed-first.elapsed)/1000;
  let cpu = 0, restarts = 0;
  for (let i=1;i<rows.length;i++) {
    const prev = new Map(rows[i-1].processes.map(p=>[p.id,p.cpu]));
    for (const p of rows[i].processes) {
      if (!prev.has(p.id)) restarts++;
      else cpu += Math.max(0,p.cpu-prev.get(p.id));
    }
  }
  return {
    samples:rows.length, elapsedSeconds:elapsed, rendererErrors:last.errors, newProcesses:restarts,
    largestSampleGapSeconds:Math.max(...rows.slice(1).map((r,i)=>r.elapsed-rows[i].elapsed))/1000,
    cpuSeconds:cpu, cpuPercentOfMachine:100*cpu/elapsed/os.cpus().length,
    privateMiB:{first:privateMiB[0],last:privateMiB.at(-1),peak:Math.max(...privateMiB)}
  };
}
module.exports = { summarizeIdle };

if (require.main === module) {
  const file = process.argv[2];
  if (!file) throw new Error('Please supply the path of the idle JSONL file.');
  const rows = fs.readFileSync(file,'utf8').split(/\r?\n/).filter(s=>s.startsWith('{')).map(s=>JSON.parse(s));
  console.log(JSON.stringify(summarizeIdle(rows),null,2));
}
