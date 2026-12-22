# React Native Video for Roku

This independent MIT-licensed fork of [react-native-video 6.20.0](https://github.com/TheWidlarzGroup/react-native-video/tree/v6.20.0) adds a Roku implementation of RCTVideo and VideoManager. Keep the upstream and Roku licenses with redistributions.

This preview targets **react-native-roku 0.88.4-rc.0**. The stable 0.88.3 renderer has a bundled implementation. Do not combine the two. Both preview packages must be available before registry installation can work.

## App dependency

Keep imports under the upstream name. When published, the dependency entry for this preview will be

```json
{
  "react-native-video": "npm:@react-native-roku/react-native-video-roku@6.20.0-roku.1"
}
```

Use one copy in an app. The renderer discovers the installed dependency and binds the native view and module. The default entry and types remain available to ordinary React Native builds. For Roku, extend the renderer’s tsconfig.consumer.json to enable the Roku declarations.

```tsx
import Video from "react-native-video";

export function Clip({uri}: {uri: string}) {
  return <Video source={{uri, type: "mp4"}} style={{width: 960, height: 540}} />;
}
```

Use a supported stream and set the format explicitly for addresses without a recognizable extension. DRM sources are rejected. Use in-stream tracks for captions. Side-loaded captions, ad insertion and cropping are unsupported. Do not rely on the upstream feature list for Roku. Test native builds on their own platforms before adoption.

## Channel notices

The renderer includes its own notices. Include the Video notices in any channel you distribute. For the default build output, run the following after building and before signing or deploying the ZIP.

```sh
zip -qj dist/roku-app.zip node_modules/react-native-video/VIDEO-LICENSES.txt
```

This file contains both MIT licenses. The fork’s packed consumer test checks the copy inside the ZIP.
