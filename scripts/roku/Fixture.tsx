// IDs are the contract with the renderer's benchmarks/media/video-journey.mjs.
import {useRef, useState} from 'react';
import {Pressable, Text, View} from 'react-native';
import Video, {type RokuVideoRef, resolveRokuVideoFormat} from 'react-native-video';
import {origin} from './origin';

const clips = {hls: '/hls/index.m3u8', mp4: '/clip.mp4'};
const label = {fontSize: 30, color: 'white'};

export default function Playback() {
  const player = useRef<RokuVideoRef>(null);
  const position = useRef(0);
  const [source, select] = useState<keyof typeof clips>('hls');
  const [paused, pause] = useState(false);
  const [seconds, show] = useState(0);
  const [state, observe] = useState('none');
  const [error, fail] = useState('');
  const [buffer, updateBuffer] = useState(0);
  const [mounted, mount] = useState(true);
  const uri = origin + clips[source];
  // Stop unmounts the view. The journey also checks the independent media-player response.
  const controls = [
    {id: 'toggle', title: paused ? 'Resume' : 'Pause', run: () => pause((value) => !value)},
    {id: 'forward', title: '+20 s', run: () => player.current?.seek(position.current + 20)},
    {
      id: 'back',
      title: '-10 s',
      run: () => player.current?.seek(Math.max(0, position.current - 10)),
    },
    {
      id: 'source-switch',
      title: 'Switch',
      run: () => {
        position.current = 0;
        show(0);
        pause(false);
        select((value) => (value === 'hls' ? 'mp4' : 'hls'));
      },
    },
    {id: 'stop', title: 'Stop', run: () => mount(false)},
  ];
  return (
    <View style={{width: 1920, height: 1080, backgroundColor: 'black'}}>
      {mounted && (
        <Video
          ref={player}
          source={{uri, type: resolveRokuVideoFormat(uri)}}
          muted
          paused={paused}
          progressUpdateInterval={500}
          style={{position: 'absolute', top: 0, left: 0, width: 1920, height: 1080}}
          onRokuVideoObservation={({snapshot}) => observe(snapshot.state)}
          onRokuBufferingProgress={updateBuffer}
          onProgress={({currentTime}) => {
            position.current = currentTime;
            show(Math.floor(currentTime));
          }}
          onError={() => fail('Playback error')}
        />
      )}
      <View
        style={{position: 'absolute', left: 48, top: 42, backgroundColor: '#000000bb', padding: 24}}
      >
        <Text nativeID="video-state" style={label}>
          {mounted ? state : 'stopped'}
        </Text>
        <Text nativeID="video-position" style={label}>
          {String(seconds)}
        </Text>
        <Text nativeID="video-source" style={label}>
          {source}
        </Text>
        <Text nativeID="video-buffering" style={label}>
          {String(buffer)}
        </Text>
        <Text nativeID="video-error" style={label}>
          {error}
        </Text>
      </View>
      <View style={{position: 'absolute', left: 48, top: 890, flexDirection: 'row'}}>
        {controls.map(({id, title, run}) => (
          <Pressable
            key={id}
            nativeID={'video-' + id}
            hasTVPreferredFocus={id === 'toggle'}
            onPress={run}
            style={({focused}) => ({
              width: 300,
              height: 100,
              marginRight: 18,
              justifyContent: 'center',
              alignItems: 'center',
              backgroundColor: focused ? '#3059cf' : '#292939',
            })}
          >
            <Text style={label}>{title}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
