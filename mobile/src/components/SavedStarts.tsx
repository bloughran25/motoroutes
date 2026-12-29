import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { haversine } from '../routing/geo';
import { MAX_PLACES } from '../storage';
import { SavedPlace, Waypoint } from '../types';
import { Button, colors, s } from '../ui';

const SAME_SPOT_M = 30;

/** One button per saved start. */
export function SavedStartButtons({ places, onPick }: { places: SavedPlace[]; onPick: (w: Waypoint) => void }) {
  if (!places.length) return null;
  return (
    <View style={s.row}>
      {places.map((p) => (
        <Button key={p.id} title={p.name} kind="secondary" style={{ flex: 1 }} onPress={() => onPick({ lat: p.lat, lng: p.lng, label: p.name })} />
      ))}
    </View>
  );
}

/** Under a chosen start: save it, or remove it if it's already saved. */
export function SaveStart({ start, places, onAdd, onRemove }: {
  start: Waypoint; places: SavedPlace[]; onAdd: (name: string) => Promise<void>; onRemove: (id: string) => Promise<void>;
}) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const link = { color: colors.accent, fontWeight: '600' as const, paddingVertical: 8 };
  const saved = places.find((p) => haversine(p, start) < SAME_SPOT_M);
  if (saved) {
    return <Pressable accessibilityRole="button" onPress={() => onRemove(saved.id)}><Text style={[s.muted, { paddingVertical: 8 }]}>Remove “{saved.name}” from saved starts</Text></Pressable>;
  }
  if (places.length >= MAX_PLACES) {
    return <Text style={s.muted}>You have {MAX_PLACES} saved starts. To swap one, tap “change”, pick it, then remove it.</Text>;
  }
  if (!naming) {
    return <Pressable accessibilityRole="button" onPress={() => setNaming(true)}><Text style={link}>☆ Save this start</Text></Pressable>;
  }
  return (
    <View style={s.row}>
      <TextInput style={[s.input, { flex: 1, minWidth: 0 }]} placeholder="Name it, like Home" value={name} onChangeText={setName} maxLength={20} autoFocus />
      <Button title="Save" disabled={!name.trim()} onPress={async () => { await onAdd(name.trim()); setNaming(false); setName(''); }} />
      <Button title="Cancel" kind="secondary" onPress={() => { setNaming(false); setName(''); }} />
    </View>
  );
}
