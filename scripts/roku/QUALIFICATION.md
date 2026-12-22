# Validate the Roku preview

Use Node 24.18.1, npm 11.16.0 and pnpm 11.23.0. Run from a clean checkout. The upstream root is private. Only the scoped archive produced by the package command is eligible for release. It contains the upstream source and native platforms, plugin, declarations and both licenses.

```sh
set -eu
work=$(mktemp -d)
npm ci --prefix scripts/roku --ignore-scripts
node --test roku/*.test.mjs
node scripts/roku/renderer.mjs "$work/renderer.tgz"
node scripts/roku/pack.mjs "$work/video"
node scripts/roku/pack.mjs "$work/repeat"
cmp "$work/video/"*.tgz "$work/repeat/"*.tgz
for variant in rn tv; do
  node scripts/roku/consumer.mjs "$work/video" "$work/renderer.tgz" "$work/app-$variant" "$variant"
done
node scripts/roku/alias.mjs "$work/video" "$work/renderer.tgz"
```

The renderer comes from the public npm registry. The downloader and consumers check its SHA-256, signed release commit reference and clean release provenance against [release.json](release.json). The alias check uses a disposable loopback registry for Video only. It checks npm integrity for both packages, strict peers, discovery and esbuild.

The compiler emits upstream JavaScript and declarations without checking upstream implementation types. Both consumer apps check the public declarations twice, verify the platform types stay separate, check peers and audit the lockfile. They exercise esbuild and Metro and build a production ZIP with both Video licenses. The TV fixture corrects the peer range only for the reviewed virtualized-lists 0.88.1-0 manifest. Each app records package, renderer, fixture, lock and ZIP digests in result.json.

## Native library checks

Use the ordinary RN consumer created above. These fixtures build the installed library in isolation. They do not sign, install or launch an app. Keep the resulting AAR and simulator library with the candidate receipt. Review Windows and native device behavior separately.

For Android use Gradle 9.4.1, JDK 17, SDK 37 and build tools 37.0.0. The fixture substitutes react-android 0.88.1 and applies the Java 17 target used by the React Native Gradle plugin. It uses the legacy Android DSL and Kotlin plugin compatibility settings.

```sh
cp -R scripts/roku/native/android "$work/app-rn/android"
gradle -p "$work/app-rn/android" :react-native-video:assembleDebug
```

For the arm64 iOS simulator use Xcode, CocoaPods and Ruby with the xcodeproj gem. The generated project is disposable. Use a Ruby environment where the gem is visible.

```sh
cp -R scripts/roku/native/ios "$work/app-rn/ios"
(
  cd "$work/app-rn/ios"
  ruby -rxcodeproj -e 'p=Xcodeproj::Project.new("VideoCheck.xcodeproj"); p.new_target(:application,"VideoCheck",:ios,"16.0"); p.save'
  RCT_NEW_ARCH_ENABLED=1 pod install
  xcodebuild -project Pods/Pods.xcodeproj -scheme react-native-video -configuration Debug \
    -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
    -derivedDataPath "$work/build-ios" CODE_SIGNING_ALLOWED=NO ONLY_ACTIVE_ARCH=YES ARCHS=arm64 build
)
```

## Physical playback

Set ROKU_MEDIA_ORIGIN to the test server origin before building. Use the generated clip and HLS playlist in the [renderer media guide](https://github.com/react-native-roku/react-native-roku/blob/v0.88.4-rc.0/benchmarks/media/README.md). The fixture exposes the labels expected by the Video journey. It uses Video callbacks for state and position and unmounts on Stop. Verify native playback independently. Reserve the device and verify the current idle channel and matching rollback ZIP before installation. Run the journey inside a device session that restores and verifies the previous ZIP even on failure. Retain the original reports with result.json. The journey alone does not restore the prior channel.

## Release controls

A review branch push runs package checks and retains the candidate archive and receipt. Pull requests and manual dispatches cannot enter the staging job. Keep the reviewed archive digest in release.json. After any change to the archive, repeat native and device qualification before updating that digest. Verify the candidate locally with the intended tag name.

```sh
node scripts/roku/verify.mjs "$work/video" "$(git rev-parse HEAD)" v6.20.0-roku.1
```

Before creating an immutable tag, confirm npm staging access for the scope in the protected npm-release environment. For first publication, arrange a narrowly scoped staging credential in NPM_BOOTSTRAP_STAGE_TOKEN if needed. Never put a token in the repository. Commit and tag signatures must verify against the approved RELEASE_SIGNING_PUBLIC_KEY. Review the exact tag, commit, checks, tarball hash and receipt before approving the environment.

Only a new protected v6.20.0-roku.1 tag in the public Roku fork can request staging. The job downloads the tested artifact by ID, verifies the signed source and pinned bytes, and stages the public scoped package on next. Download and compare the staged tarball before separate npm owner approval. After publication, verify the real public alias in a fresh app before rolling out other adapters.
