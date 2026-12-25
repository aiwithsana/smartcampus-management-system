import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
} from '@vis.gl/react-google-maps';
import { Bus, ExternalLink, MapPin, Navigation, School, ShieldCheck } from 'lucide-react';
import type { AcademyDB, InstitutionLevel, UserAccount } from '../types/academy';
import {
  ACADEMY_CAMPUS_CENTER,
  buildGoogleMapsDirectionsUrl,
  getCampusLocations,
  type CampusLocationPoint,
  haversineDistanceKm,
} from '../utils/campusData';
import { getEducationLevelFeatures, getInstitutionDescriptor, visibleStudentsForUser } from '../utils/academyLogic';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';

const CATEGORY_COLORS: Record<CampusLocationPoint['category'], { bg: string; border: string; label: string }> = {
  campus: { bg: '#1d4ed8', border: '#1e3a8a', label: 'Campus' },
  gate: { bg: '#047857', border: '#064e3b', label: 'Security Gate' },
  'bus-stop': { bg: '#d97706', border: '#92400e', label: 'Bus Stop' },
  landmark: { bg: '#7c3aed', border: '#4c1d95', label: 'Board Office' },
};

const MapFocusController: React.FC<{ selected: CampusLocationPoint }> = ({ selected }) => {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    map.panTo({ lat: selected.lat, lng: selected.lng });
    map.setZoom(15);
  }, [map, selected]);
  return null;
};

const CampusMarkerWithWindow: React.FC<{
  point: CampusLocationPoint;
  defaultPoint: CampusLocationPoint;
  isSelected: boolean;
  onSelect: (p: CampusLocationPoint) => void;
}> = ({ point, defaultPoint, isSelected, onSelect }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const colors = CATEGORY_COLORS[point.category];

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: point.lat, lng: point.lng }}
        title={point.name}
        onClick={() => onSelect(point)}
      >
        <Pin background={colors.bg} borderColor={colors.border} glyphColor="#ffffff" scale={isSelected ? 1.25 : 1} />
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow anchor={marker} maxWidth={260} onCloseClick={() => onSelect(defaultPoint)}>
          <div className="space-y-1 p-1 text-slate-900">
            <div className="text-xs font-bold">{point.name}</div>
            <div className="text-[11px] text-slate-600">{point.address}</div>
            <div className="text-[11px] text-slate-500">{point.details}</div>
            <a
              href={buildGoogleMapsDirectionsUrl(ACADEMY_CAMPUS_CENTER, point)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline"
            >
              Directions from Campus <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

export const MapsSection: React.FC<{
  db: AcademyDB;
  user: UserAccount;
  institutionScope?: InstitutionLevel;
}> = ({ db, user, institutionScope }) => {
  const academyName = db.securityConfig?.academyName || 'SmartCampus';
  const effectiveLevel = institutionScope || db.securityConfig?.institutionLevel || 'all';
  const instDesc = getInstitutionDescriptor(academyName, effectiveLevel);
  const levelFeatures = useMemo(() => getEducationLevelFeatures(effectiveLevel), [effectiveLevel]);
  const campusLocations = useMemo(() => getCampusLocations(academyName), [academyName]);

  const [categoryFilter, setCategoryFilter] = useState<'all' | CampusLocationPoint['category']>('all');
  const [selectedPoint, setSelectedPoint] = useState<CampusLocationPoint>(() => campusLocations[0]);
  const [mapLoadError, setMapLoadError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedPoint((prev) => campusLocations.find((l) => l.id === prev.id) || campusLocations[0]);
  }, [campusLocations]);

  useEffect(() => {
    const onQuota = () => {
      setMapLoadError(
        'Google Maps Platform daily free quota reached. Campus coordinates, distance calculator, and direct Google Maps links remain active below.'
      );
    };
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const visibleStudents = useMemo(() => visibleStudentsForUser(db, user), [db, user]);

  const filteredLocations = useMemo(() => {
    return campusLocations.filter((loc) => categoryFilter === 'all' || loc.category === categoryFilter);
  }, [campusLocations, categoryFilter]);

  const handleSelect = useCallback((p: CampusLocationPoint) => {
    setSelectedPoint(p);
  }, []);

  const distFromCampus = haversineDistanceKm(ACADEMY_CAMPUS_CENTER, selectedPoint);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg font-bold text-slate-900">{academyName} — Campus &amp; Bus Route Map</h1>
          <p className="text-xs text-slate-500">
            Interactive campus gates, {instDesc.toLowerCase()} bus stops, and {levelFeatures.mapLandmarkLabel} exam office distance tracker.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
          {(
            [
              { id: 'all', label: 'All Pins' },
              { id: 'campus', label: 'Campus' },
              { id: 'gate', label: 'Gates' },
              { id: 'bus-stop', label: 'Bus Stops' },
              { id: 'landmark', label: levelFeatures.mapLandmarkLabel },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryFilter(tab.id)}
              className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                categoryFilter === tab.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3 items-stretch">
        {/* Interactive Google Map Canvas */}
        <div className="lg:col-span-2 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs flex flex-col">
          {MAPS_API_KEY && !mapLoadError ? (
            <APIProvider
              apiKey={MAPS_API_KEY}
              libraries={['marker']}
              language="en"
              region="PK"
              onLoad={() => setMapLoadError(null)}
            >
              <div className="h-[500px] w-full">
                <GoogleMap
                  mapId="DEMO_MAP_ID"
                  defaultCenter={ACADEMY_CAMPUS_CENTER}
                  defaultZoom={14}
                  gestureHandling="greedy"
                  internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                  style={{ width: '100%', height: '100%' }}
                >
                  <MapFocusController selected={selectedPoint} />
                  {filteredLocations.map((loc) => (
                    <CampusMarkerWithWindow
                      key={loc.id}
                      point={loc}
                      defaultPoint={campusLocations[0]}
                      isSelected={selectedPoint.id === loc.id}
                      onSelect={handleSelect}
                    />
                  ))}
                </GoogleMap>
              </div>
            </APIProvider>
          ) : (
            <div className="flex h-[500px] flex-col justify-between bg-slate-50 p-6">
              <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                <MapPin className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
                <div>
                  <div className="font-bold">
                    {mapLoadError ? 'Google Maps Interactive Layer Temporarily Unavailable' : 'Google Maps Interactive Tile Layer Pending Key'}
                  </div>
                  <p className="mt-1 text-amber-800">
                    {mapLoadError ? (
                      mapLoadError
                    ) : (
                      <>
                        Configure <code className="font-mono">VITE_GOOGLE_MAPS_API_KEY</code> in your environment secrets to display live Google Maps tiles and Advanced Markers. All campus coordinates, route distances, and external Google Maps navigation links remain active below.
                      </>
                    )}
                  </p>
                </div>
              </div>

              {/* Clean Coordinate Radar Directory Preview */}
              <div className="my-4 flex-1 rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-center">
                <div className="text-xs font-semibold text-slate-500">Selected Destination</div>
                <div className="mt-1 text-xl font-bold text-slate-900">{selectedPoint.name}</div>
                <div className="mt-1 text-xs text-slate-600">{selectedPoint.address}</div>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[11px] text-slate-500">Coordinates</div>
                    <div className="mt-0.5 font-mono-num text-xs font-bold text-slate-900">
                      {selectedPoint.lat.toFixed(4)}, {selectedPoint.lng.toFixed(4)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[11px] text-slate-500">Distance from Campus</div>
                    <div className="mt-0.5 font-mono-num text-xs font-bold text-blue-700">
                      {distFromCampus} km
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[11px] text-slate-500">Zone Category</div>
                    <div className="mt-0.5 text-xs font-bold text-slate-900">
                      {CATEGORY_COLORS[selectedPoint.category].label}
                    </div>
                  </div>
                </div>
                <div className="mt-4">
                  <a
                    href={buildGoogleMapsDirectionsUrl(ACADEMY_CAMPUS_CENTER, selectedPoint)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    Open Route in Google Maps
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>

              <div className="text-[11px] text-slate-500">
                Using @vis.gl/react-google-maps · AdvancedMarkerElement · Map ID DEMO_MAP_ID
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Campus Points & Student Transport Directory */}
        <div className="flex flex-col gap-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
            <h2 className="text-sm font-bold text-slate-900">Campus &amp; Transport Stops</h2>
            <div className="space-y-2 max-h-[290px] overflow-y-auto pr-1">
              {filteredLocations.map((loc) => {
                const active = selectedPoint.id === loc.id;
                const d = haversineDistanceKm(ACADEMY_CAMPUS_CENTER, loc);
                return (
                  <button
                    key={loc.id}
                    type="button"
                    onClick={() => setSelectedPoint(loc)}
                    className={`w-full rounded-xl border p-3 text-left transition-colors ${
                      active
                        ? 'border-blue-500 bg-blue-50/70'
                        : 'border-slate-200 bg-slate-50/60 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                        {loc.category === 'bus-stop' ? (
                          <Bus className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                        ) : loc.category === 'gate' ? (
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                        ) : (
                          <School className="h-3.5 w-3.5 text-blue-700 shrink-0" />
                        )}
                        <span className="truncate">{loc.name}</span>
                      </span>
                      <span className="font-mono-num text-[11px] font-semibold text-slate-600 shrink-0">
                        {d} km
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-600">{loc.details}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
            <h2 className="text-sm font-bold text-slate-900">
              Authorized Student Addresses ({visibleStudents.length})
            </h2>
            <div className="space-y-1.5 max-h-[175px] overflow-y-auto pr-1">
              {visibleStudents.slice(0, 8).map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{s.name}</div>
                    <div className="text-[11px] text-slate-500 truncate">{s.address || 'Address not set'}</div>
                  </div>
                  <span className="text-[11px] font-medium text-slate-600 shrink-0">{s.className}</span>
                </div>
              ))}
              {visibleStudents.length === 0 && (
                <p className="py-3 text-center text-xs text-slate-500">No student addresses visible for this role.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
