import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, SafeAreaView, Text, View } from 'react-native';
import PlanScreen from './src/screens/PlanScreen';
import RidesScreen from './src/screens/RidesScreen';
import { SavedRoute } from './src/types';
import { colors } from './src/ui';

type Tab = 'plan' | 'rides';

export default function App() {
  const [tab, setTab] = useState<Tab>('plan');
  const [opened, setOpened] = useState<SavedRoute | null>(null);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style="dark" />
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, gap: 18, borderBottomWidth: 1, borderColor: colors.border, backgroundColor: '#fff' }}>
        <View>
          <Text style={{ fontSize: 18, fontWeight: '800', color: colors.accent }}>🏍 Biker's Detour</Text>
          <Text style={{ fontSize: 12, fontStyle: 'italic', color: colors.muted }}>Let's get lost together...</Text>
        </View>
        {(['plan', 'rides'] as Tab[]).map((t) => (
          <Pressable key={t} onPress={() => setTab(t)}>
            <Text style={{ fontSize: 15, fontWeight: tab === t ? '700' : '400', color: tab === t ? colors.text : colors.muted }}>
              {t === 'plan' ? 'Plan' : 'My Rides'}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={{ flex: 1 }}>
        {tab === 'plan' ? (
          <PlanScreen initial={opened} onSaved={() => { setOpened(null); setTab('rides'); }} />
        ) : (
          <RidesScreen onOpen={(r) => { setOpened(r); setTab('plan'); }} />
        )}
      </View>
    </SafeAreaView>
  );
}
