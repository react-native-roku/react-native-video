// Exercise both module resolution modes in an empty project outside the checkout.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';
import {verifyRenderer} from './renderer.mjs';

const [folder, renderer, directory, variant] = process.argv.slice(2);
assert.ok(
  folder && renderer && directory && ['rn', 'tv'].includes(variant),
  'Usage: node scripts/roku/consumer.mjs PACK_DIR RENDERER.tgz NEW_APP_DIR rn|tv',
);
verifyRenderer(renderer);
const app = resolve(directory);
mkdirSync(app, {mode: 0o700});
const read = (file) => JSON.parse(readFileSync(file));
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const write = (name, value) =>
  writeFileSync(join(app, name), JSON.stringify(value, null, 2) + '\n');
const receipt = read(join(folder, 'receipt.json'));
const video = resolve(folder, receipt.filename);
assert.equal(sha(video), receipt.sha256);
const tv = variant === 'tv';
const metro = JSON.parse(
  execFileSync('tar', ['-xOzf', resolve(renderer), 'package/config/toolchain.json']),
).optionalPackages.metro;
const dependencies = {
  ...metro,
  react: '19.3.0',
  '@types/react': '19.2.14',
  'react-native': tv ? 'npm:react-native-tvos@0.88.1-0' : '0.88.1',
  'react-native-roku': 'file:' + resolve(renderer),
  'react-native-video': 'file:' + video,
};
const run = (cmd, ...args) =>
  execFileSync(cmd, args, {cwd: app, stdio: 'inherit', env: {...process.env, NODE_PATH: ''}});
write('package.json', {name: 'video-check', version: '1.0.0', private: true, dependencies});
write('pnpm-workspace.yaml', {
  nodeLinker: 'hoisted',
  autoInstallPeers: false,
  overrides: {
    'babel-plugin-jsx-dom-expressions>parse5': '8.1.1',
    'jest-junit>uuid': '11.1.1',
    'test-exclude>glob': '14.0.6',
    'jest-runtime>glob': '14.0.6',
    'jest-config>glob': '14.0.6',
    '@jest/reporters>glob': '14.0.6',
    'test-exclude>minimatch': '11.0.10',
    'glob@14.0.6>minimatch': '11.0.10',
  },
});
if (tv) copyFileSync(join(import.meta.dirname, 'tv-hook.cjs'), join(app, '.pnpmfile.cjs'));
run('pnpm', 'install', '--ignore-scripts', '--strict-peer-dependencies', '--prefer-offline');
run('pnpm', 'peers', 'check');
run('pnpm', 'audit');
const installed = (name) => read(join(app, 'node_modules', name, 'package.json'));
const pkg = installed('react-native-video');
assert.equal(pkg.name, '@react-native-roku/react-native-video-roku');
assert.equal(pkg.version, receipt.version);
assert.equal(pkg.peerDependencies['react-native-roku'], installed('react-native-roku').version);
assert.equal(pkg.private, receipt.snapshot);
assert.equal(pkg.scripts, undefined);
const origin = new URL(process.env.ROKU_MEDIA_ORIGIN || 'http://127.0.0.1:8099');
assert.ok(['http:', 'https:'].includes(origin.protocol));
writeFileSync(
  join(app, 'origin.ts'),
  'export const origin = ' + JSON.stringify(origin.origin) + ';\n',
);
copyFileSync(join(import.meta.dirname, 'Fixture.tsx'), join(app, 'Fixture.tsx'));
writeFileSync(
  join(app, 'standard.ts'),
  `
import Video, { type VideoRef } from "react-native-video";
declare const player: VideoRef;
player.seek(5);
void Video;
// @ts-expect-error The standard entry has no Roku extensions.
import { resolveRokuVideoFormat } from "react-native-video";
`,
);
write('tsconfig.json', {
  extends: './node_modules/react-native-roku/tsconfig.consumer.json',
  compilerOptions: {types: ['react'], allowImportingTsExtensions: true},
  files: ['Fixture.tsx'],
});
write('standard.json', {
  compilerOptions: {
    target: 'ES2022',
    module: 'ESNext',
    moduleResolution: 'bundler',
    types: ['react'],
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    jsx: 'react-jsx',
  },
  files: ['standard.ts'],
});
const tsc = join(import.meta.dirname, 'node_modules/typescript/bin/tsc');
for (const project of ['standard.json', 'tsconfig.json']) run(process.execPath, tsc, '-p', project);
const req = createRequire(join(app, 'package.json'));
const {prepareLibraryBindings, prepareRokuProject} = req('react-native-roku/build/project');
const config = {name: 'VideoPreview', entry: 'Fixture.tsx'};
write('roku.config.json', config);
const ports = prepareLibraryBindings(app);
assert.ok(ports.library.packages.has('react-native-video'));
for (const bundler of ['esbuild', 'metro']) {
  write('roku.config.json', {...config, bundler});
  await prepareRokuProject(app, {outputDirectory: join(app, '.roku', bundler)});
  console.log(variant, bundler, 'passed');
}
write('roku.config.json', config);
run(process.execPath, 'node_modules/react-native-roku/bin/react-native-roku.mjs', 'build');
const zip = join(app, 'dist/roku-app.zip');
const notice = join(app, 'node_modules/react-native-video/VIDEO-LICENSES.txt');
run('zip', '-qj', zip, notice);
run('unzip', '-tq', zip);
assert.deepEqual(execFileSync('unzip', ['-p', zip, 'VIDEO-LICENSES.txt']), readFileSync(notice));
write('result.json', {
  variant,
  video: sha(video),
  renderer: sha(renderer),
  zip: sha(zip),
  lock: sha(join(app, 'pnpm-lock.yaml')),
  fixture: sha(join(app, 'Fixture.tsx')),
});
