import AsyncStorage from '@react-native-async-storage/async-storage';
import { RideLog, SavedRoute } from './types';

// On-device storage for the MVP. Same interface can later be backed by an AWS API.
const ROUTES = 'moto.routes.v1';
const RIDES = 'moto.rides.v1';

async function load<T>(key: string): Promise<T[]> {
  const raw = await AsyncStorage.getItem(key);
  return raw ? JSON.parse(raw) : [];
}
const save = (key: string, v: unknown) => AsyncStorage.setItem(key, JSON.stringify(v));

export const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

export const getRoutes = () => load<SavedRoute>(ROUTES);
export const getRides = () => load<RideLog>(RIDES);

export async function addRoute(r: SavedRoute) {
  await save(ROUTES, [r, ...(await getRoutes())]);
}
export async function deleteRoute(id: string) {
  await save(ROUTES, (await getRoutes()).filter((r) => r.id !== id));
  await save(RIDES, (await getRides()).filter((r) => r.routeId !== id));
}
export async function addRide(r: RideLog) {
  await save(RIDES, [r, ...(await getRides())]);
}
