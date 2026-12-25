import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LocateFixed, Layers, Navigation } from 'lucide-react';
import {
  computeRoutes,
  decodePolyline,
  discoverNearbyHospitals,
  GOLDENHOUR_MAP_STYLE,
  haversineKm,
  loadGoogleMaps,
  rankHospitalsByTrafficEta,
  type ComputedRoute,
  type DiscoveredHospital,
} from '../lib/maps';
import type { Hospital } from '../types/domain';

export { haversineKm };

interface LiveRoutingMapProps {
  originLat: number | null;
  originLng: number | null;
  hospitals: Hospital[];
  selectedHospitalId: string | null;
  specialtyQuery?: string | null;
  onLocationUpdate: (lat: number, lng: number) => void;
  onHospitalsDiscovered: (list: (Omit<Hospital, 'id' | 'updated_at'> & Partial<DiscoveredHospital>)[]) => void;
  onRouteInfo?: (distanceKm: number, etaMin: number, delayMin?: number, nextTurn?: string) => void;
  compact?: boolean;
}

const GMAPS_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';

export function LiveRoutingMap({
  originLat,
  originLng,
  hospitals,
  selectedHospitalId,
  specialtyQuery,
  onLocationUpdate,
  onHospitalsDiscovered,
  onRouteInfo,
  compact = false,
}: LiveRoutingMapProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const gmapRef = useRef<any>(null);
  const gOverlaysRef = useRef<any[]>([]);
  const gTrafficRef = useRef<any>(null);
  const gMapsLibRef = useRef<any>(null);

  const lmapRef = useRef<L.Map | null>(null);
  const lLayerRef = useRef<L.LayerGroup | null>(null);

  const [engine, setEngine] = useState<'google' | 'leaflet'>(GMAPS_KEY ? 'google' : 'leaflet');
  const [showTraffic, setShowTraffic] = useState(true);
  const [geoStatus, setGeoStatus] = useState<'idle' | 'locating' | 'live' | 'ready' | 'error'>('idle');
  const [gpsMeta, setGpsMeta] = useState<{ accuracy?: number; speedKmh?: number }>({});
  const [routeLabel, setRouteLabel] = useState<string>('Tap Live GPS for tracking');
  const [delayMin, setDelayMin] = useState<number>(0);
  const [nextTurn, setNextTurn] = useState<string>('');
  const [routeSource, setRouteSource] = useState<'google' | 'osrm' | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const lastPushRef = useRef<{ ts: number; lat: number; lng: number } | null>(null);
  const didDiscoverRef = useRef(false);

  const selected = hospitals.find((h) => h.id === selectedHospitalId) ?? null;

  // Clean up live GPS watch on unmount
  useEffect(() => {
    return () => {
      if (watchIdRef.current != null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, []);

  // Initialize Google Maps JS API (or fall back seamlessly to Leaflet)
  useEffect(() => {
    if (!hostRef.current) return;
    let cancelled = false;

    const initLeaflet = () => {
      if (cancelled || !hostRef.current || lmapRef.current) return;
      setEngine('leaflet');
      const map = L.map(hostRef.current, {
        zoomControl: false,
        attributionControl: false,
      }).setView([originLat ?? 20.5937, originLng ?? 78.9629], originLat ? 13 : 5);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18 }).addTo(map);
      map.on('click', (e: L.LeafletMouseEvent) => {
        onLocationUpdate(e.latlng.lat, e.latlng.lng);
        setGeoStatus('ready');
      });
      lLayerRef.current = L.layerGroup().addTo(map);
      lmapRef.current = map;
    };

    if (!GMAPS_KEY) {
      initLeaflet();
      return () => {
        cancelled = true;
        lmapRef.current?.remove();
        lmapRef.current = null;
        lLayerRef.current = null;
      };
    }

    loadGoogleMaps(GMAPS_KEY)
      .then((gmaps) => {
        if (cancelled || !hostRef.current || gmapRef.current) return;
        gMapsLibRef.current = gmaps;
        const map = new gmaps.Map(hostRef.current, {
          center: { lat: originLat ?? 17.385, lng: originLng ?? 78.4867 },
          zoom: originLat ? 13 : 11,
          styles: GOLDENHOUR_MAP_STYLE,
          disableDefaultUI: true,
          clickableIcons: false,
          gestureHandling: 'greedy',
        });
        const traffic = new gmaps.TrafficLayer();
        traffic.setMap(showTraffic ? map : null);
        gTrafficRef.current = traffic;

        map.addListener('click', (e: any) => {
          const lat = e.latLng?.lat();
          const lng = e.latLng?.lng();
          if (typeof lat === 'number' && typeof lng === 'number') {
            onLocationUpdate(lat, lng);
            setGeoStatus('ready');
            void runHospitalDiscovery(lat, lng);
          }
        });
        gmapRef.current = map;
        setEngine('google');
      })
      .catch(() => {
        initLeaflet();
      });

    return () => {
      cancelled = true;
      gOverlaysRef.current.forEach((o) => o.setMap?.(null));
      gOverlaysRef.current = [];
      gTrafficRef.current?.setMap?.(null);
      gTrafficRef.current = null;
      gmapRef.current = null;
      lmapRef.current?.remove();
      lmapRef.current = null;
      lLayerRef.current = null;
    };
  }, []);

  // Toggle Google live TrafficLayer
  useEffect(() => {
    if (gTrafficRef.current && gmapRef.current) {
      gTrafficRef.current.setMap(showTraffic ? gmapRef.current : null);
    }
  }, [showTraffic]);

  const clearGoogleOverlays = () => {
    gOverlaysRef.current.forEach((o) => o.setMap?.(null));
    gOverlaysRef.current = [];
  };

  const drawGoogleScene = (routes: ComputedRoute[] = []) => {
    const gmaps = gMapsLibRef.current;
    const map = gmapRef.current;
    if (!gmaps || !map) return;

    clearGoogleOverlays();
    const bounds = new gmaps.LatLngBounds();
    const routeBounds = new gmaps.LatLngBounds();
    let hasBounds = false;
    let hasRouteBounds = false;

    // Scene / ambulance pin with soft pulse halo
    if (originLat != null && originLng != null) {
      const pos = { lat: originLat, lng: originLng };
      bounds.extend(pos);
      routeBounds.extend(pos);
      hasBounds = true;
      hasRouteBounds = true;

      const halo = new gmaps.Circle({
        map,
        center: pos,
        radius: 180,
        strokeColor: '#E55A73',
        strokeOpacity: 0.45,
        strokeWeight: 1,
        fillColor: '#E55A73',
        fillOpacity: 0.16,
      });
      const marker = new gmaps.Marker({
        map,
        position: pos,
        title: 'Scene / Ambulance',
        zIndex: 999,
        icon: {
          path: gmaps.SymbolPath.CIRCLE,
          scale: 9,
          fillColor: '#C83E58',
          fillOpacity: 1,
          strokeColor: '#FFFFFF',
          strokeWeight: 3,
        },
      });
      gOverlaysRef.current.push(halo, marker);
    }

    // Hospital pins (selected / fastest highlighted)
    for (const h of hospitals) {
      const pos = { lat: h.lat, lng: h.lng };
      bounds.extend(pos);
      hasBounds = true;
      const isSel = h.id === selectedHospitalId;
      const isFast = Boolean(h.isFastest);
      const marker = new gmaps.Marker({
        map,
        position: pos,
        title: `${h.name}${h.etaMin ? ` · ${h.etaMin} min` : ''}`,
        zIndex: isSel ? 900 : isFast ? 850 : 700,
        label: h.etaMin
          ? {
              text: `${h.etaMin}m`,
              color: isSel ? '#FFFFFF' : '#181113',
              fontSize: '11px',
              fontWeight: '700',
            }
          : undefined,
        icon: {
          path: gmaps.SymbolPath.CIRCLE,
          scale: isSel ? 15 : h.etaMin ? 13 : 9,
          fillColor: isSel ? '#C83E58' : isFast ? '#FFE4EA' : '#FFFFFF',
          fillOpacity: 1,
          strokeColor: isSel || isFast ? '#C83E58' : '#181113',
          strokeWeight: isSel ? 2.5 : 2,
        },
      });
      gOverlaysRef.current.push(marker);
    }

    // Draw alternative routes first (dashed slate), fastest route on top (glowing rose)
    const sorted = [...routes].sort((a, b) => b.durationSec - a.durationSec);
    sorted.forEach((rt, idx) => {
      const isBest = idx === sorted.length - 1;
      const path = rt.encodedPolyline ? decodePolyline(rt.encodedPolyline) : [];
      if (!path.length) return;
      path.forEach((pt) => {
        bounds.extend(pt);
        routeBounds.extend(pt);
      });
      hasBounds = true;
      hasRouteBounds = true;

      if (isBest) {
        const glow = new gmaps.Polyline({
          map,
          path,
          strokeColor: '#E55A73',
          strokeOpacity: 0.28,
          strokeWeight: 12,
          zIndex: 50,
        });
        const line = new gmaps.Polyline({
          map,
          path,
          strokeColor: '#C83E58',
          strokeOpacity: 0.96,
          strokeWeight: 5,
          zIndex: 60,
        });
        gOverlaysRef.current.push(glow, line);
      } else {
        const alt = new gmaps.Polyline({
          map,
          path,
          strokeOpacity: 0,
          icons: [
            {
              icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.65, strokeColor: '#64748B', scale: 3 },
              offset: '0',
              repeat: '12px',
            },
          ],
          zIndex: 40,
        });
        gOverlaysRef.current.push(alt);
      }
    });

    if (sorted.length > 0 && hasRouteBounds) {
      map.fitBounds(routeBounds, { top: 82, right: 28, bottom: 52, left: 28 });
    } else if (hasBounds) {
      map.fitBounds(bounds, { top: 44, right: 24, bottom: 48, left: 24 });
    }
  };

  const drawLeafletScene = (routes: ComputedRoute[] = []) => {
    const map = lmapRef.current;
    const group = lLayerRef.current;
    if (!map || !group) return;
    group.clearLayers();

    if (originLat != null && originLng != null) {
      L.circleMarker([originLat, originLng], {
        radius: 8,
        color: '#FFFFFF',
        weight: 2.5,
        fillColor: '#C83E58',
        fillOpacity: 1,
      }).addTo(group);
    }

    for (const h of hospitals) {
      const isSel = h.id === selectedHospitalId;
      L.circleMarker([h.lat, h.lng], {
        radius: isSel ? 9 : 6,
        color: isSel ? '#C83E58' : '#181113',
        weight: isSel ? 3 : 1.5,
        fillColor: isSel ? '#FAD4DC' : '#FFFFFF',
        fillOpacity: 1,
      })
        .bindTooltip(h.etaMin ? `${h.name} · ${h.etaMin}m` : h.name, { direction: 'top' })
        .addTo(group);
    }

    const best = routes[0];
    if (best?.encodedPolyline) {
      const coords: [number, number][] = decodePolyline(best.encodedPolyline).map((p) => [p.lat, p.lng]);
      L.polyline(coords, { color: '#C83E58', weight: 5, opacity: 0.92 }).addTo(group);
      map.fitBounds(L.latLngBounds(coords).pad(0.2));
    } else if (originLat != null && originLng != null) {
      map.setView([originLat, originLng], 13);
    }
  };

  // Recompute routes & redraw whenever origin, hospitals, or selected hospital changes
  useEffect(() => {
    let cancelled = false;

    const update = async () => {
      if (originLat != null && originLng != null && selected) {
        try {
          const { routes, source } = await computeRoutes(
            { lat: originLat, lng: originLng },
            { lat: selected.lat, lng: selected.lng },
            true,
          );
          if (cancelled) return;
          setRouteSource(source);
          const best = routes[0];
          if (best) {
            setDelayMin(best.delayMin);
            setNextTurn(best.nextTurn);
            const altNote = routes.length > 1 ? ` · +${routes.length - 1} alt` : '';
            setRouteLabel(`${best.distanceKm} km · ${best.etaMin} min${altNote}`);
            onRouteInfo?.(best.distanceKm, best.etaMin, best.delayMin, best.nextTurn);
          }
          if (engine === 'google') drawGoogleScene(routes);
          else drawLeafletScene(routes);
        } catch {
          if (cancelled) return;
          if (engine === 'google') drawGoogleScene();
          else drawLeafletScene();
        }
      } else {
        setDelayMin(0);
        setNextTurn('');
        if (engine === 'google') drawGoogleScene();
        else drawLeafletScene();
      }
    };

    void update();
    return () => {
      cancelled = true;
    };
  }, [originLat, originLng, hospitals, selectedHospitalId, engine]);

  const runHospitalDiscovery = async (lat: number, lng: number) => {
    setRouteLabel('Finding nearest emergency hospitals…');
    try {
      const { hospitals: found, source } = await discoverNearbyHospitals(lat, lng, specialtyQuery);
      if (!found.length) {
        setRouteLabel('No hospitals nearby — click map to adjust');
        return;
      }
      setRouteLabel('Ranking by live traffic ETA…');
      const ranked = await rankHospitalsByTrafficEta({ lat, lng }, found);
      onHospitalsDiscovered(
        ranked.map((h) => ({
          ...h,
          total_beds: 0,
          free_bays: 0,
          held_bays: 0,
          busy_bays: 0,
        })),
      );
      const top = ranked[0];
      setRouteLabel(
        top?.etaMin != null
          ? `${source === 'google' ? 'Live traffic' : 'OSM'} · ${ranked.length} hospitals (fastest ${top.etaMin}m)`
          : `Found ${ranked.length} nearby hospitals`,
      );
    } catch {
      setRouteLabel('GPS ready — hospital lookup unavailable');
    }
  };

  const stopLiveGps = () => {
    if (watchIdRef.current != null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setGpsMeta({});
    setGeoStatus('ready');
    setRouteLabel((prev) => (prev.startsWith('GPS Live') ? 'GPS paused — tap to resume' : prev));
  };

  const handleLocateAndFetchHospitals = () => {
    if (!navigator.geolocation) {
      setGeoStatus('error');
      setRouteLabel('Geolocation unavailable — click map to pin');
      return;
    }

    // Toggle off if already streaming live GPS
    if (watchIdRef.current != null) {
      stopLiveGps();
      return;
    }

    setGeoStatus('locating');
    setRouteLabel('Starting live GPS…');
    didDiscoverRef.current = false;
    lastPushRef.current = null;

    const handlePos = async (pos: GeolocationPosition) => {
      const { latitude, longitude, accuracy, speed } = pos.coords;
      const speedKmh = typeof speed === 'number' && speed > 0.3 ? Math.round(speed * 3.6) : undefined;
      setGpsMeta({ accuracy: Math.round(accuracy), speedKmh });
      setGeoStatus('live');

      // Throttle Supabase + route updates to >=8s or >=40m movement
      const now = Date.now();
      const prev = lastPushRef.current;
      const movedKm = prev ? haversineKm(prev.lat, prev.lng, latitude, longitude) : 99;
      if (!prev || now - prev.ts >= 8000 || movedKm >= 0.04) {
        lastPushRef.current = { ts: now, lat: latitude, lng: longitude };
        onLocationUpdate(latitude, longitude);
        if (!didDiscoverRef.current) {
          didDiscoverRef.current = true;
          await runHospitalDiscovery(latitude, longitude);
        }
      }
    };

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        void handlePos(pos);
      },
      () => {
        stopLiveGps();
        setGeoStatus('error');
        setRouteLabel('Location denied — click map to pin scene');
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 12000 },
    );
  };

  return (
    <div className="relative flex-1 min-h-0 rounded-md border border-outline/80 overflow-hidden bg-surface-container-low">
      <div
        ref={hostRef}
        className="w-full h-full"
        style={engine === 'leaflet' ? { filter: 'saturate(0.75) hue-rotate(-14deg) brightness(1.03)' } : undefined}
      />

      {/* Top Controls: Locate + Live Traffic Toggle */}
      <div className="absolute top-2 left-2 right-2 z-[400] flex items-center justify-between gap-1.5 pointer-events-none">
        {engine === 'google' ? (
          <button
            type="button"
            onClick={() => setShowTraffic((v) => !v)}
            className={`pointer-events-auto min-h-[28px] px-2.5 rounded-full border font-label text-[11px] font-bold inline-flex items-center gap-1 shadow-md backdrop-blur-md transition-colors ${
              showTraffic
                ? 'bg-[#181113]/90 text-white border-white/40'
                : 'bg-white/95 text-on-surface border-outline'
            }`}
          >
            <Layers className="w-3 h-3" aria-hidden="true" />
            <span>Traffic</span>
          </button>
        ) : (
          <span />
        )}

        <button
          type="button"
          onClick={handleLocateAndFetchHospitals}
          className={`pointer-events-auto min-h-[28px] px-2.5 rounded-full border font-label text-[11px] font-bold inline-flex items-center gap-1 shadow-md transition-colors ${
            geoStatus === 'live'
              ? 'bg-emerald-600 text-white border-white/50'
              : 'bg-white/95 text-on-surface border-outline hover:border-primary/60'
          }`}
        >
          {geoStatus === 'live' ? (
            <span className="w-2 h-2 rounded-full bg-white animate-pulse" aria-hidden="true" />
          ) : (
            <LocateFixed className="w-3.5 h-3.5 text-rose-deep" aria-hidden="true" />
          )}
          <span>
            {geoStatus === 'locating'
              ? 'Locating…'
              : geoStatus === 'live'
              ? `Live GPS${gpsMeta.speedKmh != null ? ` · ${gpsMeta.speedKmh} km/h` : ''}`
              : 'Live GPS'}
          </span>
        </button>
      </div>

      {/* Next Turn Navigation Pill (only when routing with instruction) */}
      {!compact && nextTurn && (
        <div className="absolute top-11 left-2 right-2 z-[400] px-2.5 py-1.5 rounded-md bg-[#181113]/90 text-white backdrop-blur-md shadow-md flex items-center gap-1.5 pointer-events-none">
          <Navigation className="w-3.5 h-3.5 text-[#FAD4DC] shrink-0" aria-hidden="true" />
          <span className="font-label text-[11px] font-semibold leading-tight truncate">{nextTurn}</span>
        </div>
      )}

      {/* Bottom Live ETA + Traffic Delay + GPS Accuracy Badge */}
      <div className={`absolute bottom-1.5 left-1.5 right-1.5 z-[400] px-2.5 ${compact ? 'py-1' : 'py-1.5'} rounded-full bg-white/95 backdrop-blur-md border border-outline/80 shadow-md flex items-center justify-center gap-1.5`}>
        <p className="font-label text-[11px] font-bold text-on-surface truncate">{routeLabel}</p>
        {geoStatus === 'live' && gpsMeta.accuracy != null && (
          <span className="px-1.5 py-0.5 rounded-full text-[9.5px] font-extrabold shrink-0 bg-emerald-500/12 text-emerald-700 font-mono tabular-nums">
            ±{gpsMeta.accuracy}m
          </span>
        )}
        {selected && routeSource === 'google' && (
          <span
            className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-extrabold shrink-0 ${
              delayMin > 2
                ? 'bg-rose-deep/12 text-rose-deep'
                : 'bg-emerald-500/12 text-emerald-700'
            }`}
          >
            {delayMin > 0 ? `+${delayMin}m` : 'Clear'}
          </span>
        )}
      </div>
    </div>
  );
}
