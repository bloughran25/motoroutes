import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { fmtMiles, fmtTime } from '../export';
import { FOOD_ICON, FOOD_WINDOW_MIN, placeKey } from '../places';
import { Place } from '../types';
import { Button, colors, s } from '../ui';

const FIRST = 5;

export default function FoodAlong({ places, afterMin, rideS, onPick }: { places: Place[]; afterMin: number; rideS: number; onPick: (p: Place) => void }) {
  const [all, setAll] = useState(false);
  const onTime = places.filter((p) => Math.abs(p.minutes! - afterMin) <= FOOD_WINDOW_MIN);
  const list = onTime.length ? onTime : places.slice(0, 3);
  const when = fmtTime(afterMin * 60);
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontWeight: '700' }}>Casual food about {when} in</Text>
      {afterMin * 60 > rideS && <Text style={{ color: '#c92a2a' }}>This ride is only about {fmtTime(rideS)} long.</Text>}
      {!list.length && <Text style={s.muted}>No casual places found along this ride.</Text>}
      {!onTime.length && list.length > 0 && <Text style={s.muted}>Nothing within {FOOD_WINDOW_MIN} minutes of that. The closest:</Text>}
      {(all ? list : list.slice(0, FIRST)).map((p) => (
        <View key={placeKey(p)} style={[s.row, { borderBottomWidth: 1, borderColor: colors.border }]}>
          <Pressable accessibilityRole="button" onPress={() => onPick(p)} style={{ flex: 1, minWidth: 0, paddingVertical: 8 }}>
            <Text style={{ fontWeight: '600' }}>{FOOD_ICON} {p.name}</Text>
            <Text style={s.muted}>
              {p.serves} · ~{fmtTime(p.minutes! * 60)} into the ride{p.offM > 80 ? ` · about ${fmtMiles(p.offM)} off the route` : ' · on the route'}
            </Text>
          </Pressable>
          <Pressable accessibilityRole="link" onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.name} ${p.lat},${p.lng}`)}`)} style={{ padding: 8 }}>
            <Text style={{ color: colors.accent, fontWeight: '600' }}>Google</Text>
          </Pressable>
        </View>
      ))}
      {list.length > FIRST && <Button title={all ? 'Show fewer places' : `Show all ${list.length} places`} kind="secondary" onPress={() => setAll(!all)} />}
      {list.length > 0 && <Text style={s.muted}>Times are riding time only. Tap Google for reviews and hours, and make sure it's open before you go.</Text>}
    </View>
  );
}
