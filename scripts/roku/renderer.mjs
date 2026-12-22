// Verify the reviewed registry bytes before reading any files from the archive.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import release from './release.json' with {type: 'json'};
const {renderer} = release;

export function verifyRenderer(file) {
  const bytes = readFileSync(file);
  assert.equal(
    createHash('sha256').update(bytes).digest('hex'),
    renderer.sha256,
    'Renderer differs from reviewed npm release',
  );
  const provenance = JSON.parse(
    execFileSync('tar', ['-xOzf', resolve(file), 'package/provenance.json']),
  );
  assert.equal(provenance.name, 'react-native-roku');
  assert.equal(provenance.mode, 'release');
  assert.equal(provenance.clean, true);
  assert.equal(provenance.version, renderer.version);
  assert.equal(provenance.tag, 'v' + renderer.version);
  assert.equal(provenance.commit, renderer.commit);
  return bytes;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [output] = process.argv.slice(2);
  assert.ok(output, 'Usage: node scripts/roku/renderer.mjs NEW_ARCHIVE.tgz');
  const url =
    'https://registry.npmjs.org/react-native-roku/-/react-native-roku-' + renderer.version + '.tgz';
  const response = await fetch(url, {redirect: 'error', signal: AbortSignal.timeout(90000)});
  assert.equal(response.status, 200);
  writeFileSync(output, Buffer.from(await response.arrayBuffer()), {flag: 'wx'});
  verifyRenderer(output);
  console.log('Verified published renderer', renderer.version, renderer.sha256);
}
