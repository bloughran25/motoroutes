import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { fmtMiles } from '../export';
import { PLACE_KINDS, placeKey } from '../places';
import { Place, PlaceKind } from '../types';
import { Button, colors, s } from '../ui';

const FIRST = 6;

export default function PlacesAlong({ places, kinds, onKinds, onPick }: {
  places: Place[]; kinds: PlaceKind[]; onKinds: (k: PlaceKind[]) => void; onPick: (p: Place) => void;
}) {
  const [all, setAll] = useState(false);
  if (!places.length) return null;
  const list = places.filter((p) => kinds.includes(p.kind));
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontWeight: '700' }}>Places to stop</Text>
      <View style={[s.row, { flexWrap: 'wrap' }]}>
        {PLACE_KINDS.map(({ kind, icon, label }) => {
          const n = places.filter((p) => p.kind === kind).length, on = kinds.includes(kind);
          return n > 0 && (
            <Pressable key={kind} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
              onPress={() => onKinds(on ? kinds.filter((k) => k !== kind) : [...kinds, kind])}
              style={{ paddingVertical: 8, paddingHorizontal: 10, borderRadius: 18, borderWidth: 1, borderColor: on ? colors.text : colors.border, backgroundColor: '#fff', opacity: on ? 1 : 0.5 }}>
              <Text>{icon} {label} ({n})</Text>
            </Pressable>
          );
        })}
      </View>
      {(all ? list : list.slice(0, FIRST)).map((p) => (
        <View key={placeKey(p)} style={[s.row, { borderBottomWidth: 1, borderColor: colors.border }]}>
          <Pressable accessibilityRole="button" onPress={() => onPick(p)} style={{ flex: 1, minWidth: 0, paddingVertical: 8 }}>
            <Text style={{ fontWeight: '600' }}>{PLACE_KINDS.find((k) => k.kind === p.kind)!.icon} {p.name}</Text>
            <Text style={s.muted}>
              {p.atM < 160 ? 'At the start' : `${fmtMiles(p.atM)} into the ride`}
              {p.offM > 80 ? ` · about ${fmtMiles(p.offM)} off the route` : ' · on the route'}
              {p.walkMi ? ` · about ${p.walkMi} mi walk` : ''}
            </Text>
          </Pressable>
          <Pressable accessibilityRole="link" onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`)} style={{ padding: 8 }}>
            <Text style={{ color: colors.accent, fontWeight: '600' }}>Google</Text>
          </Pressable>
        </View>
      ))}
      {list.length > FIRST && <Button title={all ? 'Show fewer' : `Show all ${list.length}`} kind="secondary" onPress={() => setAll(!all)} />}
      <Text style={s.muted}>
        Tap a place to see it on the map. Check opening hours, parking and trail access before you count on one. Data: OpenStreetMap contributors, Overture Maps.
      </Text>
    </View>
  );
}
