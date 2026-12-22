// Exercise npm's real alias resolution without uploading an unpublished candidate.
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {verifyRenderer} from './renderer.mjs';
import release from './release.json' with {type: 'json'};

const [folder, renderer] = process.argv.slice(2);
const read = (file) => JSON.parse(readFileSync(file));
const receipt = read(join(folder, 'receipt.json'));
const archive = join(folder, receipt.filename);
const bytes = readFileSync(archive);
assert.equal(createHash('sha256').update(bytes).digest('hex'), receipt.sha256);
const pkg = JSON.parse(execFileSync('tar', ['-xOzf', archive, 'package/package.json']));
assert.equal(pkg.name, release.video.name);
assert.equal(pkg.version, release.video.version);
const integrity = (data) => 'sha512-' + createHash('sha512').update(data).digest('base64');
const rendererIntegrity = integrity(verifyRenderer(renderer));
const dir = mkdtempSync(join(tmpdir(), 'video-alias-'));
const file = (path) => join(dir, path);
const server = createServer((req, res) => {
  if (req.method !== 'GET' || req.headers.authorization) return res.writeHead(403).end();
  if (req.url === '/video.tgz')
    return res.writeHead(200, {'Content-Type': 'application/octet-stream'}).end(bytes);
  if (req.url.toLowerCase().replaceAll('%2f', '/') !== '/' + pkg.name)
    return res.writeHead(404).end();
  const dist = {integrity: integrity(bytes), tarball: origin + '/video.tgz'};
  res.writeHead(200, {'Content-Type': 'application/json'});
  res.end(
    JSON.stringify({
      name: pkg.name,
      'dist-tags': {next: pkg.version},
      versions: {
        [pkg.version]: {...pkg, dist},
      },
    }),
  );
});
await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
const origin = 'http://127.0.0.1:' + server.address().port;
try {
  writeFileSync(file('.npmrc'), '@react-native-roku:registry=' + origin + '/\n');
  writeFileSync(
    file('package.json'),
    JSON.stringify({
      name: 'video-alias-check',
      private: true,
      dependencies: {
        react: '19.3.0',
        'react-native': '0.88.1',
        'react-native-roku': release.renderer.version,
        'react-native-video': 'npm:' + pkg.name + '@' + pkg.version,
      },
      overrides: {
        '@roku-sdk/dev-tools': {
          parse5: '8.1.1',
          uuid: '11.1.1',
          glob: '14.0.6',
          minimatch: '11.0.10',
        },
      },
    }),
  );
  writeFileSync(file('roku.config.json'), JSON.stringify({name: 'AliasCheck', entry: 'App.tsx'}));
  writeFileSync(
    file('App.tsx'),
    'import Video from "react-native-video";export default function App(){return <Video paused />}',
  );
  const code = await new Promise((ok, fail) => {
    spawn('npm', ['install', '--strict-peer-deps', '--ignore-scripts', '--no-audit', '--no-fund'], {
      cwd: dir,
      env: {
        PATH: process.env.PATH,
        HOME: dir,
        npm_config_userconfig: file('empty'),
        npm_config_registry: 'https://registry.npmjs.org/',
      },
      stdio: 'inherit',
    })
      .once('error', fail)
      .once('exit', ok);
  });
  assert.equal(code, 0);
  const lock = read(file('package-lock.json')).packages;
  assert.equal(lock['node_modules/react-native-video'].integrity, integrity(bytes));
  assert.equal(lock['node_modules/react-native-roku'].integrity, rendererIntegrity);
  const req = createRequire(file('package.json'));
  assert.equal(req('react-native-video/package.json').name, pkg.name);
  const {prepareLibraryBindings, prepareRokuProject} = req('react-native-roku/build/project');
  assert.ok(prepareLibraryBindings(dir).library.packages.has('react-native-video'));
  await prepareRokuProject(dir, {outputDirectory: file('.roku')});
  console.log('npm alias, both integrities, strict peers, discovery and esbuild passed');
} finally {
  server.close();
  server.closeAllConnections();
}
