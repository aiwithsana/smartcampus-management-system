import test from 'node:test';
import assert from 'node:assert/strict';
import {
  handleLocalProgrammerRequest,
  programmerApiFetch,
  safeParseJsonResponse,
  type StorageLike,
} from './programmerClientFallback';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

test('safeParseJsonResponse safely rejects HTML responses without throwing', async () => {
  const htmlResp = new Response('<!doctype html><html><body>BFA</body></html>', {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
  const parsed = await safeParseJsonResponse(htmlResp);
  assert.equal(parsed.isJson, false);

  const jsonResp = new Response(JSON.stringify({ ok: true, count: 3 }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
  const parsedJson = await safeParseJsonResponse<{ ok: boolean; count: number }>(jsonResp);
  assert.equal(parsedJson.isJson, true);
  if (parsedJson.isJson) {
    assert.equal(parsedJson.data.ok, true);
    assert.equal(parsedJson.data.count, 3);
  }
});

test('local Programmer setup, login, Director creation & update flow work end-to-end when server routes return HTML', async () => {
  const storage = createMemoryStorage();

  // 1. Setup fails cleanly on weak password
  const badSetup = handleLocalProgrammerRequest('/api/programmer/setup', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Sanaullah',
      username: 'prog',
      phone: '03001234567',
      password: '123',
      deviceId: 'DEV-LOCAL-1',
    }),
  }, storage);
  assert.equal(badSetup.ok, false);
  assert.equal(badSetup.status, 400);

  // 2. Valid setup initializes account and returns token + status
  const goodSetup = await programmerApiFetch<{
    ok: boolean;
    token: string;
    status: { initialized: boolean; isAuthorizedDevice: boolean };
  }>(
    '/api/programmer/setup',
    {
      method: 'POST',
      body: JSON.stringify({
        name: 'Sanaullah',
        username: 'prog',
        phone: '03001234567',
        password: 'MasterPass99',
        deviceId: 'DEV-LOCAL-1',
        deviceLabel: 'Owner Windows PC',
      }),
    },
    { forceLocalOnly: true, storage }
  );
  assert.equal(goodSetup.ok, true);
  assert.equal(goodSetup.data.status.initialized, true);
  assert.equal(goodSetup.data.status.isAuthorizedDevice, true);
  assert.ok(goodSetup.data.token.length >= 32);

  // 3. Console loads & creates a Director workspace
  const createDir = await programmerApiFetch<{ ok: boolean; workspaceId: string }>(
    '/api/programmer/directors',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${goodSetup.data.token}` },
      body: JSON.stringify({
        academyName: 'BFA Swat',
        directorName: 'Director Khan',
        username: 'dirkhan',
        phone: '03009998877',
        password: 'DirectorPass99',
        institutionLevel: 'all',
      }),
    },
    { forceLocalOnly: true, storage }
  );
  assert.equal(createDir.ok, true);
  assert.ok(createDir.data.workspaceId.startsWith('ws_'));

  const consoleRes = await programmerApiFetch<{
    ok: boolean;
    analytics: { totalWorkspaces: number };
  }>(
    '/api/programmer/console',
    { headers: { Authorization: `Bearer ${goodSetup.data.token}` } },
    { forceLocalOnly: true, storage }
  );
  assert.equal(consoleRes.ok, true);
  assert.equal(consoleRes.data.analytics.totalWorkspaces, 1);

  // 4. Switch Director registered level from 'all' -> 'school' and back to 'all'
  const lockSchoolRes = await programmerApiFetch<{
    ok: boolean;
    institutionLevel: string;
    workspaces: Record<string, { securityConfig: { institutionLevel: string }; classes: string[] }>;
  }>(
    `/api/programmer/directors/${encodeURIComponent(createDir.data.workspaceId)}/level`,
    {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${goodSetup.data.token}` },
      body: JSON.stringify({ institutionLevel: 'school' }),
    },
    { forceLocalOnly: true, storage }
  );
  assert.equal(lockSchoolRes.ok, true);
  assert.equal(lockSchoolRes.data.institutionLevel, 'school');
  assert.equal(lockSchoolRes.data.workspaces[createDir.data.workspaceId].securityConfig.institutionLevel, 'school');

  const restoreAllRes = await programmerApiFetch<{
    ok: boolean;
    institutionLevel: string;
    workspaces: Record<string, { securityConfig: { institutionLevel: string }; classes: string[] }>;
  }>(
    `/api/programmer/directors/${encodeURIComponent(createDir.data.workspaceId)}/level`,
    {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${goodSetup.data.token}` },
      body: JSON.stringify({ institutionLevel: 'all' }),
    },
    { forceLocalOnly: true, storage }
  );
  assert.equal(restoreAllRes.ok, true);
  assert.equal(restoreAllRes.data.institutionLevel, 'all');
  const restoredWs = restoreAllRes.data.workspaces[createDir.data.workspaceId];
  assert.equal(restoredWs.securityConfig.institutionLevel, 'all');
  assert.ok(restoredWs.classes.some((c) => /fsc|dit/i.test(c)));
  assert.ok(restoredWs.classes.some((c) => /phd|bs/i.test(c)));

  // 5. Before owner email verification, an unknown device is blocked (403)
  const blockedBefore = await programmerApiFetch<{ error?: string }>(
    '/api/programmer/login',
    {
      method: 'POST',
      body: JSON.stringify({
        username: 'prog',
        password: 'MasterPass99',
        deviceId: 'DEV-NEW-2',
      }),
    },
    { forceLocalOnly: true, storage }
  );
  assert.equal(blockedBefore.ok, false);
  assert.equal(blockedBefore.status, 403);

  // One-time owner email verification + master password unlocks password login on any device
  const verifiedUnlock = await programmerApiFetch<{
    ok: boolean;
    status: { allowAnyDevicePasswordLogin?: boolean; isAuthorizedDevice: boolean };
  }>(
    '/api/programmer/unlock-with-email',
    {
      method: 'POST',
      body: JSON.stringify({
        email: 'manymadsanaullah@gmail.com',
        emailVerified: true,
        password: 'MasterPass99',
        deviceId: 'DEV-NEW-2',
        authorizeDevice: true,
      }),
    },
    { forceLocalOnly: true, storage }
  );
  assert.equal(verifiedUnlock.ok, true);
  assert.equal(verifiedUnlock.data.status.allowAnyDevicePasswordLogin, true);

  const anyDeviceOk = await programmerApiFetch<{ ok: boolean; token: string }>(
    '/api/programmer/login',
    {
      method: 'POST',
      body: JSON.stringify({
        username: 'prog',
        password: 'MasterPass99',
        deviceId: 'DEV-COMPLETELY-DIFFERENT-3',
      }),
    },
    { forceLocalOnly: true, storage }
  );
  assert.equal(anyDeviceOk.ok, true);
  assert.equal(anyDeviceOk.status, 200);

  const anyDeviceWrongPw = await programmerApiFetch<{ error?: string }>(
    '/api/programmer/login',
    {
      method: 'POST',
      body: JSON.stringify({
        username: 'prog',
        password: 'WrongPassword1',
        deviceId: 'DEV-COMPLETELY-DIFFERENT-3',
      }),
    },
    { forceLocalOnly: true, storage }
  );
  assert.equal(anyDeviceWrongPw.ok, false);
  assert.equal(anyDeviceWrongPw.status, 401);
});
