import { Text } from 'react-native';
import { RouteStats } from '../types';
import { s } from '../ui';

const curvyLabel = (d: number) => (d > 260 ? 'very twisty' : d > 190 ? 'twisty' : d > 130 ? 'some curves' : 'straight-ish');

export default function RouteStatsLine({ stats }: { stats?: RouteStats }) {
  if (!stats) return null;
  return (
    <Text style={s.muted}>
      {stats.calmShare !== undefined
        ? `${Math.round(stats.calmShare * 100)}% on roads 40 mph or less, one lane each way`
        : `${Math.round(stats.backRoadShare * 100)}% back roads`}
      {' · '}{curvyLabel(stats.curvinessDegPerMi)}
      {stats.calmShare === undefined && stats.bigRoadShare > 0.03 ? ` · ${Math.round(stats.bigRoadShare * 100)}% busy roads` : ''}
      {(stats.mainRoadShare ?? 0) > 0.01 ? ` · ${Math.round(stats.mainRoadShare! * 100)}% on main roads like Rt 28 and 30` : ''}
      {(stats.highwayM ?? 0) > 170 ? ` · up to ${(stats.highwayM! / 1609.34).toFixed(1)} mi at a time on a main highway` : ''}
      {(stats.unpavedM ?? 0) > 160 ? ` · ${(stats.unpavedM! / 1609.34).toFixed(1)} mi unpaved` : ''}
      {stats.overlap > 0.05 ? ` · ${Math.min(100, Math.round(stats.overlap * 200))}% on roads used twice` : ''}
    </Text>
  );
}
