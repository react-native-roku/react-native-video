# Validate this fork

Use Node 24.18.1, npm 11.16.0 and pnpm 11.23.0. Run from the root of a clean fork checkout. The root stays private to prevent releasing the upstream name. The package command builds a scoped tarball in a separate directory. It preserves the upstream source, native platform trees, plugin, declarations and both licenses. It excludes development scripts and tests.

```sh
work=$(mktemp -d)
npm ci --prefix scripts/roku --ignore-scripts
node --test roku/*.test.mjs
node scripts/roku/pack.mjs "$work/video"
git clone https://github.com/react-native-roku/react-native-roku.git "$work/renderer"
(
  cd "$work/renderer"
  git checkout --detach bf495b5ee8d1de7d914667120729ad63efe8990c
  pnpm install --frozen-lockfile --ignore-scripts
  pnpm pack --out "$work/renderer.tgz"
  node scripts/release.mjs --verify-archive="$work/renderer.tgz" --mode=development
)
for variant in rn tv; do
  node scripts/roku/consumer.mjs "$work/video" "$work/renderer.tgz" "$work/app-$variant" "$variant"
done
```

The compiler emits upstream JavaScript and declarations without checking upstream implementation types. Both test apps typecheck the public entry twice, verify the platform declarations stay separate, check peers and audit the lockfile. They exercise esbuild and Metro and run the production Roku build. The TV fixture corrects the peer range only for the reviewed virtualized-lists 0.88.1-0 manifest. Each app records package, renderer, fixture, lock and ZIP digests in result.json. Tests use a file dependency under the original import name. Validate actual registry aliases separately once a compatible renderer is available.

For physical playback, set ROKU_MEDIA_ORIGIN to the test server origin before building. Use only the generated clip and HLS playlist documented in the pinned renderer’s benchmarks/media/README.md. The fixture exposes the labels expected by the renderer’s video journey. It uses Video callbacks for state and position and unmounts on Stop. Verify native playback independently. Reserve the test device and verify the current idle channel and matching rollback ZIP before installation. Run the journey inside a device session that restores and verifies the previous ZIP even on failure. Retain the original reports with result.json. The journey alone does not restore the prior channel.

The checks never publish. Keep development renderer results separate from release qualification. Before staging a preview, qualify the same bytes with a published compatible renderer, review native builds, test the registry alias in a clean app, and verify the signed release tag and protected environment. Keep prereleases on next.
