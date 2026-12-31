import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const config = createRequire(import.meta.url)('../desktop/builder.cjs');

// Unset or '0.0.0' is electron-builder's old launcher, which stops with "AppImages require FUSE to
// run" on a system without libfuse2, such as a new Arch or Omarchy install.
test('the Linux AppImage uses the launcher that does not need libfuse2', () => {
  assert.match(config.toolsets?.appimage ?? '', /^[1-9]/);
});

// electron-updater keeps the name of an AppImage only when it has no version in it.
test('the Linux AppImage keeps its name when it updates, so a menu entry still finds it', () => {
  assert.doesNotMatch(config.linux.artifactName, /version/);
  assert.match(config.linux.artifactName, /-\$\{arch\}\.\$\{ext\}$/, 'The README and docs/install-with-ai.md find the file by this ending');
});
