'use strict';

// Electron reports work areas in logical pixels. Negative origins are valid.
function validBounds(b) {
  return !!b && [b.x,b.y,b.width,b.height].every(Number.isSafeInteger)
    && b.width > 0 && b.height > 0;
}

function fitBounds(saved, workAreas, mini = false) {
  let area = workAreas[0], largest = 0;
  const valid = validBounds(saved);
  if (valid) {
    for (const a of workAreas) {
      const w = Math.min(a.x+a.width,saved.x+saved.width)-Math.max(a.x,saved.x);
      const h = Math.min(a.y+a.height,saved.y+saved.height)-Math.max(a.y,saved.y);
      if (w>0 && h>0 && w*h>largest) { area=a; largest=w*h; }
    }
  }
  const width = Math.min(area.width,mini ? 340 : Math.max(800,valid ? saved.width : 1120));
  const height = Math.min(area.height,mini ? 132 : Math.max(550,valid ? saved.height : 760));
  const position = (start,room,value) => start + (largest ? Math.max(0,Math.min(room,value-start)) : Math.floor(room/2));
  return {
    x:position(area.x,area.width-width,saved?.x),
    y:position(area.y,area.height-height,saved?.y),
    width,height
  };
}
module.exports = { fitBounds };
