'use strict';
/* global window, document, showTab */
// Local UI fixture. No native API, user data, or external connections.
const sampleRoute = { id:'r0', label:'Sample', hops:['s1'], kind:'http', localPort:10810, enabled:true };
const fixture = {
  getRoutes:[sampleRoute], getRouteStatus:[{ ...sampleRoute, running:true }],
  getServers:[{ id:'s1', name:'Demo', host:'example.invalid', type:'http', port:8080 }],
  getSplit:{ mode:'rule', rules:[] }, getAppInfo:{ version:'demo' },
  getSettings:{}, getSystemProxy:{ enabled:false }, getEngineStatus:{ state:'off' },
  getLoginItem:false, usage:{ days:30, rows:[] }, history:{ items:[], current:{} }
};
window.api = new Proxy({}, { get:(_, name) => async () => structuredClone(fixture[name] ?? []) });
const failSample = () => { document.title = 'RC_ERROR'; };
window.addEventListener('error', failSample);
window.addEventListener('unhandledrejection', failSample);
window.addEventListener('load', async () => {
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  while (!window.__boot?.restLoaded) await delay(20);
  for (const tab of ['home','usage','servers','settings','logs','archive','inbox','creds','split','dashboard']) {
    showTab(tab);
    await delay(100);
  }
  if (!document.getElementById('powerBtn')?.offsetWidth) return failSample();
  await delay(1500);
  document.title = 'RC_READY';
  await delay(10500);
  document.title = 'RC_DONE';
});
