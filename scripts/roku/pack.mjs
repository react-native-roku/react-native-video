// Only package tracked runtime sources. Never run the upstream release or prepare scripts.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const git = (...args) => execFileSync('git', args, {cwd: root, encoding: 'utf8'}).trimEnd();
const [output, mode, ...rest] = process.argv.slice(2);
assert.ok(
  !rest.length && (!output || !output.startsWith('-')) && (!mode || mode === '--snapshot'),
  'Usage: node scripts/roku/pack.mjs [DIRECTORY [--snapshot]]',
);
const snapshot = mode === '--snapshot';
if (!snapshot) assert.equal(git('status', '--porcelain'), '', 'Commit changes before packing');
const destination = resolve(output || 'artifacts/video');
mkdirSync(destination, {recursive: true});
const temp = mkdtempSync(join(tmpdir(), 'video-roku-'));
const stage = join(temp, 'package');
const project = JSON.parse(readFileSync(join(root, 'package.json')));
const renderer = project.peerDependencies['react-native-roku'];
assert.equal(project.private, true);
assert.equal(project.name, 'react-native-video');
assert.equal(renderer, '0.88.4-rc.0');
assert.match(project.version, /^6\.20\.0-roku\.[1-9]\d*$/);
const repo = 'https://github.com/react-native-roku/react-native-video';
const manifest = {
  name: '@react-native-roku/react-native-video-roku',
  version: project.version,
  private: snapshot,
  description: 'Independent react-native-video fork with a Roku adapter',
  author: project.author,
  license: project.license,
  homepage: repo,
  repository: {type: 'git', url: 'git+' + repo + '.git'},
  publishConfig: {access: 'public', tag: 'next'},
  main: project.main,
  types: project.types,
  source: project.source,
  'react-native': project['react-native'],
  'react-native-roku': project['react-native-roku'],
  peerDependencies: project.peerDependencies,
  peerDependenciesMeta: project.peerDependenciesMeta,
};
assert.equal(manifest.license, 'MIT');
assert.deepEqual(project.dependencies ?? {}, {});
const files = git(
  'ls-files',
  '-z',
  '--',
  'android',
  'ios',
  'windows',
  'src',
  'roku',
  'react-native-video.podspec',
  'LICENSE',
  'app.plugin.js',
)
  .split('\0')
  .filter(Boolean);
for (const file of files) {
  if (file.endsWith('.test.mjs') || /(^|\/)\./.test(file)) continue;
  assert.doesNotMatch(
    file,
    /\.(?:pem|p12|jks|keystore|key|zip|tgz|log)$|(^|\/)(?:local.properties|node_modules|build)(\/|$)/i,
  );
  assert.ok(lstatSync(join(root, file)).isFile(), file);
  mkdirSync(dirname(join(stage, file)), {recursive: true});
  copyFileSync(join(root, file), join(stage, file));
}
const licenses = ['LICENSE', 'roku/LICENSE'].map((path) =>
  readFileSync(join(stage, path), 'utf8').trim(),
);
writeFileSync(
  join(stage, 'VIDEO-LICENSES.txt'),
  'react-native-video 6.20.0\n\n' + licenses[0] + '\n\nRoku adapter\n\n' + licenses[1] + '\n',
);
copyFileSync(join(import.meta.dirname, 'README.md'), join(stage, 'README.md'));
writeFileSync(join(stage, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
// Emit the upstream JS and declarations. The independent apps check the public types.
const compiler = join(import.meta.dirname, 'node_modules/typescript/bin/tsc');
execFileSync(
  process.execPath,
  [
    compiler,
    '--noCheck',
    '--target',
    'ES2022',
    '--module',
    'commonjs',
    '--jsx',
    'react-jsx',
    '--esModuleInterop',
    '--declaration',
    '--rootDir',
    'src',
    '--outDir',
    'lib',
    ...files.filter((f) => /^src\/.*\.tsx?$/.test(f)),
  ],
  {cwd: stage, stdio: 'inherit'},
);
// npm preserves file permissions. Normalize only this private staging copy so
// generated files have the same modes on locked-down machines and hosted CI.
for (const file of readdirSync(stage, {recursive: true})) {
  const path = join(stage, file);
  const stat = lstatSync(path);
  if (stat.isDirectory()) continue;
  assert.ok(stat.isFile(), file);
  chmodSync(path, 0o644);
}
const [pack] = JSON.parse(
  execFileSync(
    'npm',
    ['pack', '--json', '--ignore-scripts', '--offline', '--pack-destination', destination],
    {cwd: stage, encoding: 'utf8', env: {...process.env, npm_config_cache: join(temp, 'cache')}},
  ),
);
const paths = new Set(pack.files.map((f) => f.path));
const bindings = manifest['react-native-roku'];
for (const required of [
  'LICENSE',
  'roku/LICENSE',
  'VIDEO-LICENSES.txt',
  'README.md',
  'lib/index.js',
  'lib/index.d.ts',
  'lib/expo-plugins/withRNVideo.js',
  'app.plugin.js',
  'react-native-video.podspec',
  'src/index.ts',
  'roku/standard.d.ts',
  'roku/standard.roku.d.ts',
  'roku/public.d.ts',
  manifest.types,
  bindings.entry,
  ...Object.values(bindings.nativeModules),
  ...Object.values(bindings.nativeComponents),
]) {
  assert.ok(paths.has(required.replace(/^\.\//, '')), required);
}
for (const path of paths)
  assert.match(
    path,
    /^(?:(?:src|lib|roku|android|ios|windows)\/|(?:VIDEO-LICENSES\.txt|package\.json|README\.md|LICENSE|react-native-video\.podspec|app\.plugin\.js)$)/,
  );
const archive = join(destination, pack.filename);
const packed = (file) =>
  execFileSync('tar', ['-xOzf', archive, 'package/' + file], {encoding: 'utf8'});
assert.deepEqual(JSON.parse(packed('package.json')), manifest);
for (const license of licenses) assert.ok(packed('VIDEO-LICENSES.txt').includes(license));
for (const file of paths) assert.doesNotMatch(file, /\.test\.|(?:^|\/)node_modules\//);
const receipt = {
  name: pack.name,
  version: pack.version,
  renderer,
  snapshot,
  commit: git('rev-parse', 'HEAD'),
  filename: pack.filename,
  files: paths.size,
  sha256: createHash('sha256').update(readFileSync(archive)).digest('hex'),
};
writeFileSync(join(destination, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
console.log(receipt);
