import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import release from './release.json' with {type: 'json'};

export function verifyCandidate(directory, commit, tag) {
  const {video, renderer} = release;
  assert.match(commit, /^[a-f0-9]{40}$/);
  assert.equal(tag, 'v' + video.version);
  assert.equal(video.name, '@react-native-roku/react-native-video-roku');
  assert.match(video.version, /^6\.20\.0-roku\.[1-9]\d*$/);
  const filename = 'react-native-roku-react-native-video-roku-' + video.version + '.tgz';
  const receipt = JSON.parse(readFileSync(join(directory, 'receipt.json')));
  const archive = resolve(directory, filename);
  const digest = createHash('sha256').update(readFileSync(archive)).digest('hex');
  assert.equal(digest, video.sha256, 'Video differs from the reviewed native and device builds');
  assert.deepEqual(receipt, {
    name: video.name,
    version: video.version,
    renderer: renderer.version,
    snapshot: false,
    commit,
    filename,
    files: execFileSync('tar', ['-tzf', archive], {encoding: 'utf8'}).trimEnd().split('\n').length,
    sha256: digest,
  });
  const unpack = (file) =>
    execFileSync('tar', ['-xOzf', archive, 'package/' + file], {encoding: 'utf8'});
  const pkg = JSON.parse(unpack('package.json'));
  assert.equal(pkg.name, video.name);
  assert.equal(pkg.version, video.version);
  assert.equal(pkg.private, false);
  assert.equal(pkg.scripts, undefined);
  assert.equal(pkg.peerDependencies['react-native-roku'], renderer.version);
  assert.deepEqual(pkg.publishConfig, {access: 'public', tag: 'next'});
  const notices = unpack('VIDEO-LICENSES.txt');
  for (const file of ['LICENSE', 'roku/LICENSE']) {
    const license = unpack(file).trim();
    assert.match(license, /Permission is hereby granted/);
    assert.ok(notices.includes(license), file);
  }
  return archive;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [folder, commit, tag] = process.argv.slice(2);
  console.log(verifyCandidate(folder, commit, tag));
}
