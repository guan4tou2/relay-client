'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { zstdCompressSync, zstdDecompressSync, constants } = require('node:zlib');

// electron-builder 已在解包時篩選語系。只處理輸出目錄內已驗證可省略的元件。
exports.default = async function afterPack({ appOutDir, electronPlatformName }) {
  const notices = path.join(appOutDir, 'LICENSES.chromium.html');
  if (fs.existsSync(notices) && zstdCompressSync) {
    const original = fs.readFileSync(notices);
    const compressed = zstdCompressSync(original, { params: { [constants.ZSTD_c_compressionLevel]: 19 } });
    if (!zstdDecompressSync(compressed).equals(original)) throw new Error('Chromium notices failed verification');
    fs.writeFileSync(notices + '.zst', compressed);
    fs.unlinkSync(notices);
  }
  if (electronPlatformName !== 'win32') return;

  // 目前的 Windows 介面只用 DOM / SVG。若加入 WebGPU 或 WebGL，須重新檢查此清單。
  const optional = ['vk_swiftshader.dll', 'vk_swiftshader_icd.json', 'vulkan-1.dll',
    'd3dcompiler_47.dll', 'dxcompiler.dll', 'dxil.dll'];
  for (const name of optional) fs.rmSync(path.join(appOutDir, name), { force: true });
};
