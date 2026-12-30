import AsyncStorage from '@react-native-async-storage/async-storage';
import { RideLog, SavedPlace, SavedRoute } from './types';

// On-device storage for the MVP. Same interface can later be backed by an AWS API.
const ROUTES = 'moto.routes.v1';
const RIDES = 'moto.rides.v1';
const PLACES = 'moto.places.v1';
export const MAX_PLACES = 2; // saved starts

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
export async function updateRide(r: RideLog) {
  await save(RIDES, (await getRides()).map((x) => (x.id === r.id ? r : x)));
}

export const getPlaces = () => load<SavedPlace>(PLACES);
export async function addPlace(p: SavedPlace) {
  const places = await getPlaces();
  if (places.length < MAX_PLACES) await save(PLACES, [...places, p]);
}
export async function deletePlace(id: string) {
  await save(PLACES, (await getPlaces()).filter((p) => p.id !== id));
}

/** Adds items from a backup file after what's already saved. */
export async function mergeSaved(routes: SavedRoute[], rides: RideLog[], places: SavedPlace[]) {
  if (routes.length) await save(ROUTES, [...(await getRoutes()), ...routes]);
  if (rides.length) await save(RIDES, [...(await getRides()), ...rides]);
  if (places.length) await save(PLACES, [...(await getPlaces()), ...places]);
}
