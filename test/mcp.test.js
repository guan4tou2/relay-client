const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { createInterface } = require('node:readline');
const { createMcp } = require('../src/main/mcp');
const { session } = require('../src/main/mcp-server');

function fixture() {
  let key = null;
  const split = { mode: 'rule', defaultTarget: 'direct', lanDirect: true,
    rules: [{ id: 'secret', name: 'secret', target: 'private', when: { app: { value: 'secret' } } }] };
  return {
    version: '1',
    config: {
      getMcpKey: () => key, setMcpKey: k => { key = k; },
      getServerIds: () => ['secret'], getSettings: () => ({ password: 'secret' }), getSplit: () => split,
      getRoutes: () => [{ id: 'private', localPort: 1080, label: 'secret', hops: ['secret'] }],
    },
    ks: { getState: () => ({ reason: 'secret' }) }, systemProxy: { isEnabled: () => true },
    engine: { getEngine: () => null, simulateRule: async () => ({ ruleId: 'secret', target: 'private', detail: 'secret' }) },
    routes: { runningRoutes: () => [{ id: 'private' }], getTraffic: () => ({ bytesUp: 123, raw: 'secret' }) },
  };
}
const rpc = (method, params = {}, id = 1) => JSON.stringify({ jsonrpc: '2.0', method, params, id });
const init = rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });

test('MCP separates static validation, pending requests and real upstream outcomes',async()=>{
  const deps = fixture();
  const send = session(deps);
  await send(init);
  const read = async name=>JSON.parse((await send(rpc('tools/call',{name}))).result.content[0].text);
  deps.config.getServerTests = ()=>[{id:'secret',latency:-1,lastTest:1,lastError:'secret connection timed out'}];
  deps.routes.getTraffic = ()=>({connections:1,pending:1,established:0});
  expect(await read('validate_config')).toEqual({issues:[]});
  const diagnostics = await read('get_diagnostics');
  expect(diagnostics.routeHealth[0]).toMatchObject({pending:1,lastResult:'failed',source:'server_test',reason:'timeout'});
  expect(JSON.stringify(diagnostics)).not.toMatch(/secret|private/);
  expect((await read('get_traffic_stats'))[0]).toMatchObject({connections:1,pending:1,established:0});
  deps.routes.getTraffic=()=>({lastAttempt:{at:2,ok:true}});
  expect((await read('get_diagnostics')).routeHealth[0]).toMatchObject({lastResult:'connected',reason:null});
  deps.routes.getTraffic=()=>({lastAttempt:{at:3,ok:false,reason:'secret'}});
  expect((await read('get_diagnostics')).routeHealth[0]).toMatchObject({lastResult:'failed',reason:'connect_failed'});
});

test('MCP restricts tools, validates arguments and redacts output', async () => {
  const deps = fixture();
  const send = session(deps);
  expect((await send(rpc('tools/list'))).error).toBeDefined();
  expect((await send(init)).result.protocolVersion).toBe('2025-06-18');
  expect(await send('{"jsonrpc":"2.0","method":"notifications/initialized"}')).toBeUndefined();
  const { tools } = (await send(rpc('tools/list'))).result;
  expect(tools).toHaveLength(7);
  const call = (name, args = {}) => send(rpc('tools/call', { name, arguments: args }));
  for (const t of tools) {
    expect(t.annotations.readOnlyHint).toBe(true);
    const out = await call(t.name, t.name === 'simulate_rule' ? { host: 'example.org' } : {});
    expect(out.result.isError).toBeFalsy();
    expect(out.result.content[0].text).not.toMatch(/secret|private/);
  }
  expect((await call('get_traffic_stats')).result.content[0].text).toContain('123');
  for (const name of ['update-settings', 'get_status', 'simulate_rule', 'constructor']) {
    expect((await call(name, { host: '--help' })).error.code).toBe(-32602);
  }
  deps.engine.simulateRule = () => { throw new Error('secret'); };
  const result = await call('simulate_rule', { host: '::1' });
  expect(result.result.isError).toBe(true);
  expect(JSON.stringify(result)).not.toContain('secret');
});

test('default off, stdio round trip, restart persistence, disconnect and key rotation', async () => {
  const deps = fixture();
  const handlers = {};
  function make() {
    const service = createMcp({ getVersion: () => '1' }, deps);
    service.registerIpc({ handle: (name, fn) => { handlers[name] = fn; } });
    return service;
  }
  let service = make();
  let child;
  try {
    expect((await service.start()).enabled).toBe(false);
    expect(handlers['mcp-config']).toThrow();
    await handlers['mcp-enable'](null, true);
    const { command, args, env } = handlers['mcp-config']().mcpServers.relayclient;
    service.shutdown();
    service = make();
    expect((await service.start()).enabled).toBe(true);
    child = spawn(command, args, { env: { ...process.env, ...env }, windowsHide: true });
    const exit = once(child, 'exit');
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    child.stdin.write(init + '\n' + rpc('tools/list', {}, 2) + '\n');
    expect(JSON.parse((await lines.next()).value).result.serverInfo.name).toBe('RelayClient');
    expect(JSON.parse((await lines.next()).value).result.tools).toHaveLength(7);
    expect(await handlers['mcp-test']()).toBe(true);
    child.stdin.write(rpc('tools/call',{name:'get_status',arguments:{}},3)+'\n');
    await lines.next();
    const activity = handlers['mcp-activity']();
    expect(activity.clients).toBeGreaterThan(0);
    expect(activity.recent).toEqual([{name:'get_status',ok:true,at:expect.any(Number)}]);
    await handlers['mcp-rotate']();
    expect(deps.config.getMcpKey()).not.toBe(env.RELAY_MCP_KEY);
    expect(handlers['mcp-activity']().clients).toBe(0);
    await handlers['mcp-enable'](null, false);
    await exit;
    expect(deps.config.getMcpKey()).toBeNull();
    await handlers['mcp-enable'](null, true);
    expect(deps.config.getMcpKey()).not.toBe(env.RELAY_MCP_KEY);
  } finally {
    service.shutdown();
    if (child && child.exitCode === null) child.kill();
  }
});
