export interface ComputedRoute {
  distanceKm: number;
  durationSec: number;
  etaMin: number;
  delayMin: number;
  summary: string;
  labels: string[];
  encodedPolyline: string;
  nextTurn: string;
}

export interface DiscoveredHospital {
  osm_id: string;
  name: string;
  lat: number;
  lng: number;
  address?: string;
  phone?: string;
  openNow?: boolean;
  rating?: number;
  specialties: string[];
  distanceKm?: number;
  etaMin?: number;
  delayMin?: number;
  routeSummary?: string;
  nextTurn?: string;
  isFastest?: boolean;
}

/** Decode Google encoded polyline string into {lat, lng}[] (zero dependencies). */
export function decodePolyline(encoded: string): { lat: number; lng: number }[] {
  const path: { lat: number; lng: number }[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let b: number;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    path.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return path;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Clean blush-clinical Google Maps styling matching GoldenHour's Stitch palette. */
export const GOLDENHOUR_MAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#fbf5f6' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#4d3a40' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#ffffff' }, { weight: 3 }] },
  { featureType: 'poi.business', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.medical', elementType: 'geometry', stylers: [{ color: '#fad4dc' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#e9f2ea' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#ffffff' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#ecd6db' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#fde6eb' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#eab8c3' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#e2ecf5' }] },
];

type GoogleMapsGlobal = { maps: any };
let mapsLoadPromise: Promise<any> | null = null;

export function loadGoogleMaps(apiKey: string): Promise<any> {
  const win = window as unknown as { google?: GoogleMapsGlobal };
  if (win.google?.maps?.Map) return Promise.resolve(win.google.maps);
  if (mapsLoadPromise) return mapsLoadPromise;

  mapsLoadPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-gh-gmaps="1"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(win.google?.maps));
      existing.addEventListener('error', reject);
      return;
    }
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&libraries=geometry`;
    script.async = true;
    script.defer = true;
    script.dataset.ghGmaps = '1';
    script.onload = () => {
      if (win.google?.maps?.Map) resolve(win.google.maps);
      else reject(new Error('Google Maps failed to initialize'));
    };
    script.onerror = () => reject(new Error('Failed to load Google Maps script'));
    document.head.appendChild(script);
  });

  return mapsLoadPromise;
}

/**
 * Discover real nearest emergency hospitals via Google Places (New) server proxy,
 * falling back to OpenStreetMap Overpass if proxy is unavailable.
 */
export async function discoverNearbyHospitals(
  lat: number,
  lng: number,
  specialtyQuery?: string | null,
): Promise<{ hospitals: DiscoveredHospital[]; source: 'google' | 'osm' }> {
  try {
    const res = await fetch('/api/hospitals/nearby', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat, lng, radiusMeters: 12000, query: specialtyQuery || '' }),
    });
    if (res.ok) {
      const data = (await res.json()) as { hospitals?: DiscoveredHospital[] };
      const local = (data.hospitals ?? [])
        .map((h) => ({ ...h, distanceKm: Number(haversineKm(lat, lng, h.lat, h.lng).toFixed(1)) }))
        .filter((h) => (h.distanceKm ?? 0) <= 30)
        .sort((a, b) => (a.distanceKm ?? 99) - (b.distanceKm ?? 99));
      if (local.length > 0) return { hospitals: local.slice(0, 6), source: 'google' };
    }
  } catch {
    // Fall back to Overpass
  }

  const q = `[out:json][timeout:10];node["amenity"="hospital"](around:8000,${lat},${lng});out 8;`;
  const res = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: q });
  if (!res.ok) throw new Error('Nearby hospital lookup unavailable');
  const json = (await res.json()) as {
    elements?: { id: number; lat: number; lon: number; tags?: { name?: string; 'healthcare:speciality'?: string } }[];
  };
  const found = (json.elements ?? [])
    .filter((el) => el.tags?.name)
    .slice(0, 6)
    .map((el) => ({
      osm_id: `osm-${el.id}`,
      name: el.tags!.name!,
      lat: el.lat,
      lng: el.lon,
      distanceKm: Number(haversineKm(lat, lng, el.lat, el.lon).toFixed(1)),
      specialties: el.tags?.['healthcare:speciality']
        ? el.tags['healthcare:speciality'].split(';').map((s) => s.trim())
        : ['Emergency'],
    }))
    .sort((a, b) => (a.distanceKm ?? 99) - (b.distanceKm ?? 99));
  return { hospitals: found, source: 'osm' };
}

/**
 * Compute traffic-aware routes (primary + alternatives) via Google Routes API proxy,
 * falling back to OSRM driving route if unavailable.
 */
export async function computeRoutes(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
  alternatives = true,
): Promise<{ routes: ComputedRoute[]; source: 'google' | 'osrm' }> {
  try {
    const res = await fetch('/api/routes/compute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin, destination, alternatives }),
    });
    if (res.ok) {
      const data = (await res.json()) as { routes?: ComputedRoute[] };
      if (data.routes?.length) return { routes: data.routes, source: 'google' };
    }
  } catch {
    // Fallback to OSRM
  }

  const url = `https://router.project-osrm.org/route/v1/driving/${origin.lng},${origin.lat};${destination.lng},${destination.lat}?overview=full&geometries=polyline`;
  const r = await fetch(url);
  if (r.ok) {
    const data = (await r.json()) as {
      routes?: { distance: number; duration: number; geometry: string }[];
    };
    const rt = data.routes?.[0];
    if (rt) {
      return {
        source: 'osrm',
        routes: [
          {
            distanceKm: Number((rt.distance / 1000).toFixed(1)),
            durationSec: rt.duration,
            etaMin: Math.max(1, Math.round(rt.duration / 60)),
            delayMin: 0,
            summary: 'Road route (OSRM)',
            labels: ['DEFAULT_ROUTE'],
            encodedPolyline: rt.geometry,
            nextTurn: '',
          },
        ],
      };
    }
  }

  const km = Number(haversineKm(origin.lat, origin.lng, destination.lat, destination.lng).toFixed(1));
  return {
    source: 'osrm',
    routes: [
      {
        distanceKm: km,
        durationSec: (km / 35) * 3600,
        etaMin: Math.max(1, Math.round((km / 35) * 60)),
        delayMin: 0,
        summary: 'Estimated direct distance',
        labels: [],
        encodedPolyline: '',
        nextTurn: '',
      },
    ],
  };
}

/**
 * Parallel traffic-aware ETA ranking across discovered hospitals.
 * Marks the fastest reachable hospital (`isFastest: true`).
 */
export async function rankHospitalsByTrafficEta(
  origin: { lat: number; lng: number },
  list: DiscoveredHospital[],
): Promise<DiscoveredHospital[]> {
  const enriched = await Promise.all(
    list.slice(0, 5).map(async (h) => {
      try {
        const { routes } = await computeRoutes(origin, { lat: h.lat, lng: h.lng }, false);
        const best = routes[0];
        if (best) {
          return {
            ...h,
            distanceKm: best.distanceKm,
            etaMin: best.etaMin,
            delayMin: best.delayMin,
            routeSummary: best.summary,
            nextTurn: best.nextTurn,
          };
        }
      } catch {
        // leave straight-line distance
      }
      return h;
    }),
  );

  const sorted = [...enriched, ...list.slice(5)].sort((a, b) => {
    const aEta = a.etaMin ?? 999;
    const bEta = b.etaMin ?? 999;
    if (aEta !== bEta) return aEta - bEta;
    return (a.distanceKm ?? 999) - (b.distanceKm ?? 999);
  });

  return sorted.map((h, i) => ({ ...h, isFastest: i === 0 && h.etaMin != null }));
}
