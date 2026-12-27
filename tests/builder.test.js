import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const config = createRequire(import.meta.url)('../desktop/builder.cjs');

// Unset or '0.0.0' is electron-builder's old launcher, which stops with "AppImages require FUSE to
// run" on a system without libfuse2, such as a new Arch or Omarchy install.
test('the Linux AppImage uses the launcher that does not need libfuse2', () => {
  assert.match(config.toolsets?.appimage ?? '', /^[1-9]/);
});
