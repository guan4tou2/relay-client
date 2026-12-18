const { ports, testChain, register, hit } = require('../src/main/operations');
const Engine = require('../src/engine/singbox');
const { HitParser } = require('../src/engine/hit-parser');

test('loopback alias is exact and respects the LAN switch', async () => {
  const engine = new Engine();
  for (const host of ['localhost','LOCALHOST.','127.0.0.1']) {
    expect(await engine.matchTarget({host,defaultTarget:'r'})).toMatchObject({builtin:true,target:'direct'});
  }
  expect((await engine.matchTarget({host:'localhost.example',defaultTarget:'r'})).target).toBe('r');
  expect((await engine.matchTarget({host:'localhost',lanDirect:false,defaultTarget:'r'})).target).toBe('r');
});
test('port status distinguishes our own listener, occupied, free and invalid',async()=>{
  const rows = [8001,8001,8002,8003,0].map((localPort,id)=>({localPort,id}));
  const checkPortFree = jest.fn(async p=>p===8002);
  const out = await ports({config:{getRoutes:()=>rows},runningRoutes:()=>[rows[0]],checkPortFree});
  expect(out.map(x=>x.status)).toEqual(['running','occupied','free','occupied','invalid']);
  expect(checkPortFree).toHaveBeenCalledTimes(2);
});
test('no outbound test without explicit target or all hops',async()=>{
  const connect = jest.fn();
  const settings = {};
  const config = {getSettings:()=>settings,getRoutes:()=>[{id:'r',hops:['a','b']}]};
  const deps = {config,resolveRoute:()=>({hops:[{}]})};
  expect((await testChain(deps,'r',connect)).error).toBeTruthy();
  settings.testTarget = {host:'example.org',port:443};
  expect((await testChain(deps,'r',connect)).error).toBeTruthy();
  expect(connect).not.toHaveBeenCalled();
});
test('process basename and rule tracked without storing full path',async()=>{
  const parser = new HitParser({onHit:c=>hit(c,'r',1)});
  parser.consume('[12345 0ms] inbound connection to example.org:443');
  parser.consume('[12345 2ms] router: found process path: /private/app.exe');
  parser.consume('[12345 4ms] outbound connection to example.org:443');
  const handlers={};
  register({handle:(k,v)=>{handlers[k]=v;}},{getRouteManager:()=>null,runningRoutes:()=>[]});
  const {hits} = await handlers['live-connections']();
  expect(hits[0]).toMatchObject({exe:'app.exe',dest:'example.org:443',rule:1});
  expect(JSON.stringify(hits)).not.toContain('private');
});
