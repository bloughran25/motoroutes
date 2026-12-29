import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { geocode } from '../geocode';
import { Waypoint } from '../types';
import { Button, s } from '../ui';

export default function PlaceSearch({ placeholder, onPick, showLocate }: {
  placeholder: string; onPick: (w: Waypoint, accuracyM?: number) => void; showLocate?: boolean;
}) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Waypoint[]>([]);
  const [msg, setMsg] = useState('');

  const search = async () => {
    if (!q.trim()) return;
    setMsg('');
    try {
      const r = await geocode(q);
      setResults(r);
      if (!r.length) setMsg('No matches.');
    } catch (e: any) {
      setMsg(e.message);
    }
  };

  const locate = () => {
    const geo = (globalThis as any).navigator?.geolocation;
    if (!geo) return setMsg('Location not available.');
    setMsg('Locating…');
    geo.getCurrentPosition(
      (p: any) => { setMsg(''); onPick({ lat: p.coords.latitude, lng: p.coords.longitude, label: 'My location' }, p.coords.accuracy); },
      (e: any) => setMsg(e?.code === 1
        ? 'Location is turned off for this app. Allow it in your phone settings, or type your town above.'
        : 'Could not get your location. Try again, or type your town above.'),
      // Ask for GPS and a fresh reading: the default can be a rough guess that is miles off.
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
  };

  return (
    <View style={{ gap: 6 }}>
      <View style={s.row}>
        <TextInput style={[s.input, { flex: 1, minWidth: 0 }]} placeholder={placeholder} value={q} onChangeText={setQ} onSubmitEditing={search} />
        <Button title="Find" kind="secondary" onPress={search} />
        {showLocate && <Button title="📍" kind="secondary" onPress={locate} />}
      </View>
      {results.map((r, i) => (
        <Pressable key={i} onPress={() => { onPick({ ...r, label: r.label?.split(',').slice(0, 3).join(',') }); setResults([]); setQ(''); }}>
          <Text style={{ color: '#1c7ed6' }} numberOfLines={1}>+ {r.label}</Text>
        </Pressable>
      ))}
      {!!msg && <Text style={s.muted}>{msg}</Text>}
    </View>
  );
}
