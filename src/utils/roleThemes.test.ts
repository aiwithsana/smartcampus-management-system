import assert from 'node:assert/strict';
import test from 'node:test';
import { ROLE_SECTIONS } from './academyLogic.ts';
import { buildGoogleMapsDirectionsUrl, CAMPUS_LOCATIONS, haversineDistanceKm } from './campusData.ts';
import { getRoleTheme, ROLE_THEMES } from './roleThemes.ts';
import type { UserRole } from '../types/academy.ts';

const ALL_ROLES: UserRole[] = ['director', 'operator', 'teacher', 'student', 'class4', 'bodyguard'];

test('getRoleTheme returns distinct visual profiles for every academy role', () => {
  const keys = new Set<string>();
  const backgrounds = new Set<string>();
  const sidebars = new Set<string>();

  for (const role of ALL_ROLES) {
    const theme = getRoleTheme(role);
    assert.equal(theme.role, role);
    assert.ok(theme.atmosphereTitle.length > 0);
    assert.ok(theme.canvasBackground.length > 0);
    assert.ok(theme.sidebarGradient.length > 0);
    keys.add(theme.themeKey);
    backgrounds.add(theme.canvasBackground);
    sidebars.add(theme.sidebarGradient);
  }

  assert.equal(keys.size, ALL_ROLES.length);
  assert.equal(backgrounds.size, ALL_ROLES.length);
  assert.equal(sidebars.size, ALL_ROLES.length);
  assert.equal(ROLE_THEMES.student.default3dWorld, 'observatory');
  assert.equal(ROLE_THEMES.teacher.default3dWorld, 'pavilion');
  assert.equal(ROLE_THEMES.director.default3dWorld, 'campus');
});

test('all roles can access campus3d and campusMap without losing role scoping', () => {
  for (const role of ALL_ROLES) {
    assert.ok(ROLE_SECTIONS[role].includes('campus3d'), `${role} missing campus3d`);
    assert.ok(ROLE_SECTIONS[role].includes('campusMap'), `${role} missing campusMap`);
  }
  assert.equal(ROLE_SECTIONS.student.includes('fees'), false);
  assert.equal(ROLE_SECTIONS.class4.includes('userManagement'), false);
});

test('campusData distance calculation and Google Maps directions URL work accurately', () => {
  const campus = CAMPUS_LOCATIONS[0];
  const stop = CAMPUS_LOCATIONS[2];
  const dist = haversineDistanceKm(campus, stop);
  assert.ok(dist > 0.2 && dist < 5, `Unexpected distance: ${dist}`);
  assert.equal(haversineDistanceKm(campus, campus), 0);

  const dirUrl = buildGoogleMapsDirectionsUrl(campus, stop);
  assert.ok(dirUrl.startsWith('https://www.google.com/maps/dir/?api=1&origin='));
  assert.ok(dirUrl.includes(String(campus.lat)));
  assert.ok(dirUrl.includes(String(stop.lng)));
});

test('CANVAS_PRESETS and resolveCanvasBackdrop expose Midnight Dark and luminous backdrops', async () => {
  const { CANVAS_PRESETS, resolveCanvasBackdrop } = await import('./roleThemes.ts');
  assert.equal(CANVAS_PRESETS.length, 5);
  assert.ok(CANVAS_PRESETS.some((p) => p.id === 'obsidian-indigo' && p.isDark));

  const roleDefault = resolveCanvasBackdrop('role-default', 'student');
  assert.equal(roleDefault.isDark, false);
  assert.equal(roleDefault.resolvedBackground, ROLE_THEMES.student.canvasBackground);

  const darkPreset = resolveCanvasBackdrop('obsidian-indigo', 'director');
  assert.equal(darkPreset.isDark, true);
  assert.ok(darkPreset.resolvedBackground.includes('#070b14'));
});

