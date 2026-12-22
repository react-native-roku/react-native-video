// Exercise the release checks on the exact candidate before creating a tag.
import assert from 'node:assert/strict';
import {copyFileSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, join} from 'node:path';
import {verifyRenderer} from './renderer.mjs';
import {verifyCandidate} from './verify.mjs';
import release from './release.json' with {type: 'json'};

const [folder, commit] = process.argv.slice(2);
const tag = 'v' + release.video.version;
const archive = verifyCandidate(folder, commit, tag);
assert.throws(() => verifyCandidate(folder, commit, tag + '0'), assert.AssertionError);
assert.throws(() => verifyCandidate(folder, '0'.repeat(40), tag), assert.AssertionError);
assert.throws(() => verifyRenderer(archive), /Renderer differs/);
const temp = mkdtempSync(join(tmpdir(), 'video-release-check-'));
const receipt = readFileSync(join(folder, 'receipt.json'));
const candidate = join(temp, basename(archive));
copyFileSync(archive, candidate);
writeFileSync(join(temp, 'receipt.json'), JSON.stringify({...JSON.parse(receipt), snapshot: true}));
assert.throws(() => verifyCandidate(temp, commit, tag), assert.AssertionError);
writeFileSync(join(temp, 'receipt.json'), receipt);
writeFileSync(candidate, 'changed');
assert.throws(() => verifyCandidate(temp, commit, tag), /Video differs/);
console.log('Verified reviewed package and rejection of mismatched release inputs');
