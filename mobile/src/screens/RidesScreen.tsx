import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { downloadGpx, fmtMiles, fmtTime, openInGoogleMaps } from '../export';
import { addRide, deleteRoute, getRides, getRoutes, uid } from '../storage';
import RouteStatsLine from '../components/RouteStatsLine';
import { RideLog, SavedRoute } from '../types';
import { Button, colors, s } from '../ui';

const stars = (n: number) => '★'.repeat(Math.round(n)) + '☆'.repeat(5 - Math.round(n));

function LogRideForm({ route, onDone }: { route: SavedRoute; onDone: () => void }) {
  const [date, setDate] = useState(new Date().toLocaleDateString('en-CA')); // local YYYY-MM-DD
  const [duration, setDuration] = useState(String(Math.round(route.timeS / 60)));
  const [rating, setRating] = useState(4);
  const [notes, setNotes] = useState('');

  const submit = async () => {
    await addRide({ id: uid(), routeId: route.id, date, durationMin: Number(duration) || 0, rating, notes });
    onDone();
  };

  return (
    <View style={{ gap: 8, borderTopWidth: 1, borderColor: colors.border, paddingTop: 10 }}>
      <View style={s.row}>
        <TextInput style={[s.input, { flex: 1 }]} value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" />
        <TextInput style={[s.input, { width: 110 }]} value={duration} onChangeText={setDuration} keyboardType="numeric" placeholder="minutes" />
        <Text style={s.muted}>min</Text>
      </View>
      <View style={s.row}>
        <Text>How was it?</Text>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable key={n} onPress={() => setRating(n)}>
            <Text style={{ fontSize: 24, color: n <= rating ? '#f59f00' : colors.border }}>★</Text>
          </Pressable>
        ))}
      </View>
      <TextInput
        style={[s.input, { minHeight: 60 }]}
        multiline
        value={notes}
        onChangeText={setNotes}
        placeholder="Notes: traffic, road surface, gravel, good lunch stop, construction…"
      />
      <Button title="Save ride log" onPress={submit} />
    </View>
  );
}

export default function RidesScreen({ onOpen }: { onOpen: (r: SavedRoute) => void }) {
  const [routes, setRoutes] = useState<SavedRoute[]>([]);
  const [rides, setRides] = useState<RideLog[]>([]);
  const [logging, setLogging] = useState<string | null>(null);
  const [sort, setSort] = useState<'recent' | 'rating' | 'short'>('recent');

  const refresh = useCallback(async () => {
    setRoutes(await getRoutes());
    setRides(await getRides());
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const ridesFor = (id: string) => rides.filter((r) => r.routeId === id);
  const avg = (id: string) => {
    const r = ridesFor(id);
    return r.length ? r.reduce((a, b) => a + b.rating, 0) / r.length : 0;
  };
  const sorted = [...routes].sort((a, b) =>
    sort === 'rating' ? avg(b.id) - avg(a.id) : sort === 'short' ? a.timeS - b.timeS : b.createdAt.localeCompare(a.createdAt),
  );

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12, maxWidth: 760, width: '100%', alignSelf: 'center' }}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={s.h2}>My routes & rides</Text>
        <View style={s.row}>
          {(['recent', 'rating', 'short'] as const).map((k) => (
            <Pressable key={k} onPress={() => setSort(k)}>
              <Text style={{ color: sort === k ? colors.accent : colors.muted, fontWeight: sort === k ? '700' : '400' }}>
                {k === 'recent' ? 'Recent' : k === 'rating' ? 'Best rated' : 'Shortest'}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {!routes.length && <Text style={s.muted}>No saved routes yet. Plan one and hit "Save route".</Text>}

      {sorted.map((r) => {
        const logs = ridesFor(r.id);
        return (
          <View key={r.id} style={s.card}>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={{ fontSize: 16, fontWeight: '700', flex: 1 }}>{r.name}</Text>
              {logs.length > 0 && <Text style={{ color: '#f59f00' }}>{stars(avg(r.id))}</Text>}
            </View>
            <Text style={s.muted}>
              {fmtMiles(r.distanceM)} · ~{fmtTime(r.timeS)} planned{r.roundTrip ? ' · loop' : ''} · ridden {logs.length}×
            </Text>
            <RouteStatsLine stats={r.stats} />
            <View style={[s.row, { flexWrap: 'wrap' }]}>
              <Button title="View" kind="secondary" onPress={() => onOpen(r)} />
              <Button title="Google Maps" kind="secondary" onPress={() => openInGoogleMaps(r, 'ride')} />
              <Button title="GPX" kind="secondary" onPress={() => downloadGpx(r, r.name)} />
              <Button title={logging === r.id ? 'Cancel' : 'Log a ride'} onPress={() => setLogging(logging === r.id ? null : r.id)} />
              <Button title="Delete" kind="danger" onPress={async () => { await deleteRoute(r.id); refresh(); }} />
            </View>
            {logging === r.id && <LogRideForm route={r} onDone={() => { setLogging(null); refresh(); }} />}
            {logs.map((l) => (
              <View key={l.id} style={{ borderTopWidth: 1, borderColor: colors.border, paddingTop: 6 }}>
                <Text>
                  <Text style={{ fontWeight: '600' }}>{l.date}</Text> · {l.durationMin} min ·{' '}
                  <Text style={{ color: '#f59f00' }}>{stars(l.rating)}</Text>
                </Text>
                {!!l.notes && <Text style={s.muted}>{l.notes}</Text>}
              </View>
            ))}
          </View>
        );
      })}
    </ScrollView>
  );
}
