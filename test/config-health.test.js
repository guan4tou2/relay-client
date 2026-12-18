'use strict';
const { createConfigHealth, inspectConfig } = require('../src/main/config-health');
const { query } = require('../src/main/mcp-tools');

function fixture() {
  let split = { mode:'rule', defaultTarget:'gone', globalTarget:null, lanDirect:true,
    rules:[{id:'one',target:'gone',when:{app:{match:'path',value:'private'}}},
      {id:'two',target:'block',when:{port:'443'}}] };
  const routes = [{id:'first', localPort:12345, hops:['secret']}, {id:'other', localPort:8080, hops:['secret']}];
  const config = {
    getRoutes:()=>routes, getSplit:()=>split, getServerIds:()=>['secret'],
    saveSplit:jest.fn(patch => (split = {...split,...patch})),
  };
  const reload = jest.fn();
  return { config, reload, routes, ...createConfigHealth(config,reload) };
}
test('MCP returns the same issue positions without any identifiers or conditions',async()=>{
  const f = fixture();
  const result = await query('validate_config',{}, {config:f.config,routes:{runningRoutes:()=>[]}});
  expect(result.issues).toEqual([{issue:'missing_route',rule:1},{issue:'missing_default_route'}]);
  expect(f.scan().issues.map(p=>p.issue)).toEqual(result.issues.map(p=>p.issue));
  expect(f.config.saveSplit).not.toHaveBeenCalled();
});
test('preview is non-mutating, bulk repair saves once and undo restores only the targets',async()=>{
  const f = fixture(), original = structuredClone(f.config.getSplit());
  const {version,issues} = f.scan();
  expect(f.config.saveSplit).not.toHaveBeenCalled();
  const result = await f.repair({version,keys:issues.map(i=>i.key),target:'first'});
  expect(result.saved).toEqual({...original,defaultTarget:'first',rules:[{...original.rules[0],target:'first'},original.rules[1]]});
  expect(f.config.saveSplit).toHaveBeenCalledTimes(1);
  expect(f.reload).toHaveBeenCalledTimes(1);
  expect(f.scan()).toMatchObject({canUndo:true,issues:[]});
  await f.repair({version:f.scan().version,undo:true});
  expect(f.config.getSplit()).toEqual(original);
  expect(f.scan().canUndo).toBe(false);
});
test('bad ports, missing servers, empty chains and disabled routes cannot be picked',async()=>{
  const f=fixture();
  f.routes.push({id:'duplicate',localPort:12345,hops:['secret']},{id:'empty',localPort:7,hops:[]},
    {id:'bad',localPort:0,hops:['secret']},{id:'stale',localPort:9,hops:['gone']},
    {id:'disabled',localPort:8080,hops:['secret'],enabled:false});
  const {choices,issues,version}=f.scan();
  expect(choices.map(r=>r.id)).toEqual(['other']);
  expect(issues.map(p=>p.issue)).toEqual(expect.arrayContaining(['duplicate_port','empty_chain','invalid_port','missing_server']));
  for (const target of ['first','duplicate','empty','bad','stale','disabled','direct','block','unknown']) {
    await expect(f.repair({version,keys:['rule-1'],target})).rejects.toThrow();
  }
  await expect(f.repair({version,keys:['rule-2'],target:'other'})).rejects.toThrow();
  expect(f.config.saveSplit).not.toHaveBeenCalled();
});
test('bulk repair also restores global mode without enabling any engine',async()=>{
  const f=fixture();
  f.config.getSplit().mode='global';
  const {version}=f.scan();
  await f.repair({version,keys:['globalTarget'],target:'other'});
  expect(f.config.getSplit()).toMatchObject({mode:'global',globalTarget:'other',defaultTarget:'gone'});
  expect(f.scan().issues).toHaveLength(2);
});
test('stale preview, concurrent save and stale undo cannot overwrite another edit',async()=>{
  const f=fixture(), version=f.scan().version;
  f.routes[0].localPort=5555;
  await expect(f.repair({version,keys:['rule-1'],target:'first'})).rejects.toThrow(/變動/);
  const request = {version:f.scan().version,keys:['rule-1'],target:'first'};
  const saving=f.repair(request);
  await expect(f.repair(request)).rejects.toThrow(/正在/);
  await saving;
  expect(f.scan().issues).toEqual([{issue:'missing_default_route',key:'defaultTarget'}]);
  const before=f.scan().version;
  f.config.getSplit().defaultTarget='direct';
  expect(f.scan().canUndo).toBe(false);
  await expect(f.repair({version:before,undo:true})).rejects.toThrow();
  expect(f.config.saveSplit).toHaveBeenCalledTimes(1);
});
test('distinguishes failed writes from saved configuration with a failed reload',async()=>{
  const f=fixture(), request={version:f.scan().version,target:'first',keys:['defaultTarget']};
  f.config.saveSplit.mockImplementationOnce(()=>{throw Error('disk');});
  await expect(f.repair(request)).rejects.toThrow('disk');
  expect(f.scan().canUndo).toBe(false);
  expect(f.reload).not.toHaveBeenCalled();
  f.reload.mockRejectedValueOnce(Error('offline'));
  expect(await f.repair(request)).toMatchObject({saved:{defaultTarget:'first'},engineError:'offline'});
  expect(f.scan().canUndo).toBe(true);
});
test('valid direct and block actions are preserved, global and disabled targets flagged',()=>{
  const split={mode:'global',rules:[{target:'direct'},{target:'block'},{target:'old'}],defaultTarget:'direct'};
  const {issues}=inspectConfig([{id:'old',enabled:false,hops:['s'],localPort:8080}],split,['s']);
  expect(issues).toEqual([{issue:'disabled_route',rule:3},{issue:'missing_global_route'}]);
});
