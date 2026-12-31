// electron-builder settings. Windows signing turns on only when its settings are present, so the
// same file makes unsigned test builds. Mac signing and notarization follow the CSC_* and APPLE_*
// environment variables, which electron-builder reads by itself.
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const { notShipped } = require('../scripts/not-shipped.cjs');

const ROOT = path.join(__dirname, '..');
// Windows signing needs all seven Azure values, the same set the release workflow checks. With only
// some of them electron-builder would call Trusted Signing without credentials or a profile and fail
// the build, so a part-filled set builds unsigned instead.
const azureValues = ['AZURE_TENANT_ID', 'AZURE_CLIENT_ID', 'AZURE_CLIENT_SECRET', 'AZURE_SIGNING_ENDPOINT', 'AZURE_SIGNING_ACCOUNT', 'AZURE_CERT_PROFILE', 'AZURE_PUBLISHER_NAME'].map(name => process.env[name]);
const azure = azureValues.every(Boolean) ? process.env.AZURE_SIGNING_ACCOUNT : '';

// node_modules/@napi-rs only ever holds the binding for the machine that ran `npm install`
// (here, darwin-arm64). A Mac build for the other Intel/Apple Silicon arch needs its own
// native binding, at the same @napi-rs/canvas version, unpacked alongside it.
// `npm install` (even with --no-save --os --cpu) reconciles the whole tree for that other
// platform and deletes the arm64 binding this machine needs; `npm pack` just downloads the
// one tarball and never touches node_modules or the lockfile, so that is used instead.
// npm pack only checks the registry's own metadata, so the tarball is also checked against
// the hash package-lock.json recorded, the same check `npm ci` makes.
async function ensureCanvasBinding(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const { Arch } = require('electron-builder');
  const archName = Arch[context.arch];
  const pkgName = `@napi-rs/canvas-darwin-${archName}`;
  const dest = path.join(ROOT, 'node_modules', pkgName);
  const version = require('@napi-rs/canvas/package.json').version;
  const present = (() => { try { return JSON.parse(fs.readFileSync(path.join(dest, 'package.json'), 'utf8')).version; } catch { return null; } })();
  if (present === version) return;
  const locked = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8')).packages[`node_modules/${pkgName}`];
  if (!locked?.integrity || locked.version !== version) throw new Error(`package-lock.json has no ${pkgName}@${version} entry with an integrity hash. Run npm install, then build again.`);
  console.log(`fetching ${pkgName}@${version} for the ${archName} build`);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'script-glow-canvas-'));
  // Unpacked next to the destination, then renamed into place, so a failed copy never leaves a
  // half-filled folder that a later build would take as complete.
  const staging = `${dest}.partial`;
  try {
    // npm 11 prints a list, npm 12 an object keyed by package name.
    const packed = Object.values(JSON.parse(execFileSync('npm', ['pack', `${pkgName}@${version}`, '--pack-destination', tmpDir, '--json'], { cwd: ROOT }).toString()))[0];
    const tarball = path.join(tmpDir, packed.filename);
    const integrity = `sha512-${createHash('sha512').update(fs.readFileSync(tarball)).digest('base64')}`;
    if (integrity !== locked.integrity) throw new Error(`${pkgName}@${version} does not match package-lock.json (got ${integrity}, expected ${locked.integrity}).`);
    fs.rmSync(staging, { recursive: true, force: true });
    fs.mkdirSync(staging, { recursive: true });
    execFileSync('tar', ['xzf', tarball, '-C', staging, '--strip-components=1']);
    fs.rmSync(dest, { recursive: true, force: true });
    fs.renameSync(staging, dest);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

// onnxruntime (the built-in voices) needs four Microsoft Visual C++ files that a Windows computer only
// has when some other program installed them. Microsoft allows shipping them unmodified from Visual
// Studio's own redist folder. They must sit beside onnxruntime_binding.node: Windows looks there for
// what a native module loads, and not beside Script Glow.exe.
const VC_FILES = ['msvcp140.dll', 'msvcp140_1.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'];
function visualCppFolder(arch) {
  const vswhere = path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  let installs = [];
  try { installs = execFileSync(vswhere, ['-all', '-products', '*', '-sort', '-property', 'installationPath']).toString().split(/\r?\n/).filter(Boolean); } catch { /* no Visual Studio */ }
  const list = dir => { try { return fs.readdirSync(dir); } catch { return []; } };
  for (const install of installs) {
    const redist = path.join(install, 'VC', 'Redist', 'MSVC');
    const versions = list(redist).filter(name => /^\d+(\.\d+)+$/.test(name)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
    for (const version of versions) for (const name of list(path.join(redist, version, arch)).filter(folder => /^Microsoft\.VC\d+\.CRT$/.test(folder))) {
      const folder = path.join(redist, version, arch, name);
      if (VC_FILES.every(file => fs.existsSync(path.join(folder, file)))) return folder;
    }
  }
  return null;
}
function addVisualCppFiles(context) {
  if (context.electronPlatformName !== 'win32') return;
  const arch = require('electron-builder').Arch[context.arch], from = visualCppFolder(arch);
  if (!from) {
    const problem = `The Visual C++ files (${VC_FILES.join(', ')}) were not found. Install the Visual Studio Build Tools with the C++ workload.`;
    // A release must never go out without them. A test build on a developer's own computer may.
    if (process.env.CI || azure) throw new Error(problem);
    console.warn(`${problem} The built-in voices will only start where Windows already has them.`);
    return;
  }
  const to = path.join(context.appOutDir, 'resources', 'app.asar.unpacked', 'node_modules', 'onnxruntime-node', 'bin', 'napi-v6', 'win32', arch);
  for (const file of VC_FILES) fs.copyFileSync(path.join(from, file), path.join(to, file));
  console.log(`added the Visual C++ files from ${from}`);
}

// The Kokoro and Chatterbox workers run from app.asar.unpacked, like the PDF worker, so every package they can import
// is unpacked with them (onnxruntime-node also loads native libraries, which cannot load from an
// archive). The list follows package-lock.json, so a new dependency is never missed.
function unpackedTree(...roots) {
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8')).packages;
  const found = new Set(), waiting = [...roots];
  while (waiting.length) {
    const name = waiting.shift(), entry = lock[`node_modules/${name}`];
    if (found.has(name) || !entry || entry.dev) continue;
    found.add(name);
    waiting.push(...Object.keys({ ...entry.dependencies, ...entry.optionalDependencies }));
  }
  return [...found].sort().map(name => `node_modules/${name}/**`);
}

// Playwright's electron.launch drives the app through --inspect, so the unsigned CI smoke-test
// build may keep that one fuse on. A build with signing settings is always strict.
const inspectable = process.env.SCRIPT_GLOW_INSPECTABLE_BUILD === '1';
if (inspectable && (process.env.CSC_LINK || azure)) throw new Error('SCRIPT_GLOW_INSPECTABLE_BUILD is for unsigned test builds only.');

module.exports = {
  appId: 'io.github.mariano215.scriptglow',
  productName: 'Script Glow',
  directories: { output: 'release' },
  // Left out: packages the app never loads (scripts/not-shipped.cjs), and the parts of transformers.js
  // its Node build (dist/transformers.node.mjs, what both workers import) never reads: the
  // browser builds, source maps, TypeScript types and the unbundled source.
  files: ['desktop/**', 'server/**', 'dist/**', 'package.json', ...notShipped().map(name => `!node_modules/${name}{,/**}`),
    '!node_modules/@huggingface/transformers/{src,types}{,/**}', '!node_modules/@huggingface/transformers/dist/!(transformers.node.mjs|transformers.node.cjs)'],
  beforePack: ensureCanvasBinding,
  afterPack: addVisualCppFiles,
  // No running the app binary as Node, no NODE_OPTIONS, no --inspect, and the app code only from
  // app.asar: a local program cannot borrow the app's camera and microphone access that way.
  // Flipping a fuse edits the binary, so an unsigned Mac build is signed ad hoc again or Apple
  // silicon refuses to start it. A signed build is signed properly after this step.
  electronFuses: { runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: inspectable, onlyLoadAppFromAsar: true, resetAdHocDarwinSignature: true },
  // pdfjs-dist's legacy build needs @napi-rs/canvas (a native module) at runtime for its
  // DOMMatrix/Path2D polyfills outside a browser. The worker's own files are named directly;
  // it needs no other sibling from server/.
  asarUnpack: ['server/pdf-worker.js', 'server/pdf-text.js', 'node_modules/pdfjs-dist/**', 'node_modules/@napi-rs/**',
    'server/kokoro/**', 'server/chatterbox/worker.js', ...unpackedTree('@huggingface/transformers', 'onnxruntime-node', 'number-to-words')],
  // Next to the app, where anyone can read it: the licenses of everything shipped or downloaded.
  extraResources: [{ from: 'THIRD_PARTY_NOTICES.md', to: 'THIRD_PARTY_NOTICES.md' },
    { from: 'licenses/onnxruntime-1.23.2-ThirdPartyNotices.txt', to: 'onnxruntime-1.23.2-ThirdPartyNotices.txt' }],
  mac: {
    // onnxruntime-node carries its runtime for every system; each build keeps only its own.
    files: ['!node_modules/onnxruntime-node/bin/napi-v6/!(darwin){,/**}', '!node_modules/onnxruntime-node/bin/napi-v6/darwin/!(${arch}){,/**}'],
    // Spelled out rather than ${productName}: the space in "Script Glow" survives into the zip's
    // .blockmap name, GitHub turns it into a dot on upload, and electron-updater (which derives
    // that URL by appending .blockmap to the zip URL) then 404s and downloads the whole archive.
    artifactName: 'Script-Glow-${version}-${arch}.${ext}',
    target: [{ target: 'dmg', arch: ['arm64', 'x64'] }, { target: 'zip', arch: ['arm64', 'x64'] }],
    icon: 'public/brand/script-glow-mark-v2.png',
    category: 'public.app-category.entertainment',
    hardenedRuntime: true,
    // With a Mac certificate supplied, a build that cannot find its identity has to fail instead of
    // quietly shipping an unsigned, unnotarized app (electron-builder only warns). This sits under
    // mac, so the Windows build, which is allowed to go unsigned, is not affected.
    forceCodeSigning: Boolean(process.env.CSC_LINK),
    entitlements: 'desktop/entitlements.mac.plist',
    entitlementsInherit: 'desktop/entitlements.mac.plist',
    extendInfo: {
      NSCameraUsageDescription: 'Script Glow uses the camera to record your self-tapes.',
      NSMicrophoneUsageDescription: 'Script Glow uses the microphone to record your self-tapes and your own voice.',
    },
  },
  win: {
    files: ['!node_modules/onnxruntime-node/bin/napi-v6/!(win32){,/**}', '!node_modules/onnxruntime-node/bin/napi-v6/win32/!(${arch}){,/**}'],
    target: 'nsis',
    icon: 'public/brand/script-glow-mark-v2.png',
    ...(azure ? { azureSignOptions: { endpoint: process.env.AZURE_SIGNING_ENDPOINT, codeSigningAccountName: azure, certificateProfileName: process.env.AZURE_CERT_PROFILE, publisherName: process.env.AZURE_PUBLISHER_NAME } } : {}),
  },
  linux: {
    // The last two are onnxruntime's GPU providers, 343 MB of them. They are not in the package:
    // its install script downloads them on Linux x64, which package.json's "allowScripts" denies.
    // Script Glow only ever asks for the CPU provider, so a tree installed before that policy, or
    // past it, must still not turn into an AppImage that carries them.
    files: ['!node_modules/onnxruntime-node/bin/napi-v6/!(linux){,/**}', '!node_modules/onnxruntime-node/bin/napi-v6/linux/!(${arch}){,/**}',
      '!node_modules/onnxruntime-node/bin/napi-v6/linux/${arch}/libonnxruntime_providers_cuda.so',
      '!node_modules/onnxruntime-node/bin/napi-v6/linux/${arch}/libonnxruntime_providers_tensorrt.so'],
    // No version in the name: the updater renames an AppImage whose name has one, and the menu entry
    // or shortcut someone made for it then points at a file that is gone.
    artifactName: 'Script-Glow-${arch}.${ext}',
    // AppImage over .deb: one file, no package manager, runs on any distribution. Unsigned, as
    // AppImage always is.
    // Only the architecture of the machine doing the build. Unlike the Mac, where ensureCanvasBinding
    // fetches the other arch's @napi-rs/canvas, a Linux runner only ever has its own: npm ci installs
    // canvas-linux-x64-gnu on an x64 runner and the arm64 binding on an arm64 one. Naming both here
    // would wrap the wrong native code in the other AppImage, which then dies at the voice engine.
    // The release matrix runs ubuntu-latest and ubuntu-24.04-arm, so both are still built.
    target: [{ target: 'AppImage', arch: [process.arch === 'arm64' ? 'arm64' : 'x64'] }],
    icon: 'public/brand/script-glow-mark-v2.png',
    category: 'AudioVideo',
  },
  // The default AppImage launcher needs libfuse2, which Arch, Omarchy and other current systems no
  // longer install, so the app stopped before it opened. This one carries its own copy. Its start
  // script adds --no-sandbox by itself only where the system forbids unprivileged user namespaces.
  toolsets: { appimage: '1.0.3' },
  nsis: { oneClick: true, perMachine: false },
  publish: { provider: 'github', owner: 'Mariano215', repo: 'script-glow', releaseType: 'draft' },
};
