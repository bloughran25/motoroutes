import { Text, View } from 'react-native';
import { downloadGpx, openInGoogleMaps } from '../export';
import { mapsParts } from '../routing/parts';
import { PlannedRoute } from '../types';
import { Button, s } from '../ui';

/** atStart: the route was just planned from the phone's own location, so the rider is already there. */
export default function MapsButtons({ route, name, atStart = false }: { route: PlannedRoute; name: string; atStart?: boolean }) {
  const parts = Array.from({ length: mapsParts(route) }, (_, i) => i);
  const split = parts.length > 1;
  return (
    <>
      <Text style={{ fontWeight: '700' }}>Ride with Google Maps</Text>
      {route.stats?.highwayM === undefined && (
        <Text style={{ color: '#c92a2a' }}>
          This ride hasn't been checked for highways, so Google may use them. {route.roundTrip ? 'Find a new loop to be sure.' : ''}
        </Text>
      )}
      {(route.pinHighwayM ?? 0) > 170 && <Text style={{ color: '#c92a2a' }}>Google may use a main highway for part of this ride.</Text>}
      <View style={s.row}>
        {parts.map((i) => (
          <Button key={i} title={split ? `Ride part ${i + 1}` : 'Start riding'} kind="secondary" style={{ flex: 1, paddingHorizontal: 4 }}
            onPress={() => openInGoogleMaps(route, 'ride', i, atStart && i === 0)} />
        ))}
      </View>
      <Text style={s.muted}>
        {atStart ? 'Spoken directions, starting from where you are.' : "Spoken directions from where you are now: first to the route's start, then along it. Google picks the way to the start, so that bit may use highways."}
        {split ? ' Google only allows a few stops at a time, so this ride is split up to keep it on the back roads. When a part ends, pull over, come back here and tap the next one.' : ''}
      </Text>
      <Text style={{ fontWeight: '700' }}>Just look at it in Google Maps</Text>
      <View style={s.row}>
        {parts.map((i) => (
          <Button key={i} title={split ? `Preview part ${i + 1}` : 'Preview'} kind="secondary" style={{ flex: 1, paddingHorizontal: 4 }}
            onPress={() => openInGoogleMaps(route, 'preview', i)} />
        ))}
        <Button title="GPX" kind="secondary" onPress={() => downloadGpx(route, name || 'route')} />
      </View>
    </>
  );
}
