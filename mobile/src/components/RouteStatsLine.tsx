import { Text } from 'react-native';
import { RouteStats } from '../types';
import { s } from '../ui';

const curvyLabel = (d: number) => (d > 260 ? 'very twisty' : d > 190 ? 'twisty' : d > 130 ? 'some curves' : 'straight-ish');

export default function RouteStatsLine({ stats }: { stats?: RouteStats }) {
  if (!stats) return null;
  return (
    <Text style={s.muted}>
      {Math.round(stats.backRoadShare * 100)}% back roads · {curvyLabel(stats.curvinessDegPerMi)}
      {stats.bigRoadShare > 0.03 ? ` · ${Math.round(stats.bigRoadShare * 100)}% busy roads` : ''}
      {stats.overlap > 0.05 ? ` · ${Math.min(100, Math.round(stats.overlap * 200))}% on roads used twice` : ''}
    </Text>
  );
}
