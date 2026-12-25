export interface CampusLocationPoint {
  id: string;
  name: string;
  category: 'campus' | 'gate' | 'bus-stop' | 'landmark';
  lat: number;
  lng: number;
  address: string;
  details: string;
}

// Anchored around Mingora / Swat educational hub for realistic BISE Swat & SmartCampus coordinates
export const ACADEMY_CAMPUS_CENTER = { lat: 34.7717, lng: 72.3602 };

export const CAMPUS_LOCATIONS: CampusLocationPoint[] = [
  {
    id: 'LOC-MAIN',
    name: 'SmartCampus Main Campus',
    category: 'campus',
    lat: 34.7717,
    lng: 72.3602,
    address: 'College Colony Road, Saidu Sharif, Swat',
    details: 'Academic Wing, Admin Office, Science & Computer Labs',
  },
  {
    id: 'LOC-GATE1',
    name: 'Main Gate #1 Security Post',
    category: 'gate',
    lat: 34.7723,
    lng: 72.3596,
    address: 'North Entrance, College Colony, Saidu Sharif',
    details: 'Biometric Visitor Check-In & Student Drop-Off Zone',
  },
  {
    id: 'LOC-STOP-1',
    name: 'Mingora Nishat Chowk Bus Stop',
    category: 'bus-stop',
    lat: 34.7795,
    lng: 72.3626,
    address: 'Nishat Chowk, Mingora, Swat',
    details: 'Route A · Morning Pickup 7:20 AM',
  },
  {
    id: 'LOC-STOP-2',
    name: 'Grassygate / Makanbagh Bus Stop',
    category: 'bus-stop',
    lat: 34.7764,
    lng: 72.3712,
    address: 'Makanbagh Main Road, Mingora, Swat',
    details: 'Route B · Morning Pickup 7:25 AM',
  },
  {
    id: 'LOC-STOP-3',
    name: 'Green Chowk & Model Town Stop',
    category: 'bus-stop',
    lat: 34.7848,
    lng: 72.3554,
    address: 'Green Chowk, Mingora, Swat',
    details: 'Route C · Morning Pickup 7:15 AM',
  },
  {
    id: 'LOC-BISE',
    name: 'BISE Swat Examination Office',
    category: 'landmark',
    lat: 34.7568,
    lng: 72.3541,
    address: 'Saidu Sharif Road, Swat',
    details: 'Board Examination & DMC Verification Center',
  },
];

export function haversineDistanceKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)) * 100) / 100;
}

export function buildGoogleMapsDirectionsUrl(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number }
): string {
  return `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lng}&destination=${destination.lat},${destination.lng}`;
}

export function getCampusLocations(academyName?: string): CampusLocationPoint[] {
  const brand = (academyName || 'SmartCampus').trim() || 'SmartCampus';
  return CAMPUS_LOCATIONS.map((loc) =>
    loc.id === 'LOC-MAIN' ? { ...loc, name: `${brand} Main Campus` } : loc
  );
}
