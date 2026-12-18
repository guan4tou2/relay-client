const { fitBounds } = require('../src/main/window-layout');
const primary = {x:0,y:0,width:1920,height:1040};
const left = {x:-1440,y:-80,width:1440,height:860};

test('keeps a valid window on the secondary monitor', () => {
  const saved = {x:-1320,y:-40,width:920,height:640};
  expect(fitBounds(saved,[primary,left])).toEqual(saved);
});
test('unplugged display recenters a window on the primary desktop', () => {
  expect(fitBounds(left,[primary])).toEqual({x:240,y:90,width:1440,height:860});
});
test('taskbar or DPI changes keep all window controls reachable', () => {
  expect(fitBounds({x:1050,y:430,width:1080,height:720},[primary]))
    .toEqual({x:840,y:320,width:1080,height:720});
});
test('small work areas take precedence over the normal minimum size', () => {
  const small = {x:32,y:0,width:752,height:510};
  expect(fitBounds(primary,[small])).toEqual(small);
});
test.each([null,{}, {x:Infinity,y:0,width:900,height:600}, {x:0,y:0,width:-1,height:600}])('bad saved bounds use safe defaults %p', value=>{
  expect(fitBounds(value,[primary])).toEqual({x:400,y:140,width:1120,height:760});
});
test('mini window keeps its compact size after disconnect', () => {
  expect(fitBounds(left,[primary],true)).toEqual({x:790,y:454,width:340,height:132});
});
