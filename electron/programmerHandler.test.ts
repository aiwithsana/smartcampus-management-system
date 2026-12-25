import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  createProgrammerApiHandler,
  hashPassword,
  verifyPassword,
} = require('./programmerHandler.cjs');
const { createDirectorSecurityHandler } = require('./directorSecurityHandler.cjs');

async function startTestServer() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bfa-prog-handler-'));
  const vaultDir = path.join(tmpDir, 'vault');
  let sharedRecord: Record<string, unknown> | null = null;

  const readSharedDbRecord = () => sharedRecord as any;
  const writeSharedDbRecord = (db: unknown, workspaces: unknown, activeWorkspaceId: unknown) => {
    const nextVersion = Number((sharedRecord as { version?: number } | null)?.version || 0) + 1;
    sharedRecord = {
      version: nextVersion,
      updatedAt: Date.now(),
      db,
      workspaces,
      activeWorkspaceId,
    };
    return { ok: true, version: nextVersion };
  };

  const handler = createProgrammerApiHandler({
    exportsDir: tmpDir,
    readSharedDbRecord,
    writeSharedDbRecord,
  });

  const secHandler = createDirectorSecurityHandler({
    exportsDir: tmpDir,
    defaultVaultDir: vaultDir,
    readSharedDbRecord,
    writeSharedDbRecord,
  });

  const server = http.createServer(async (req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (await handler.handleRequest(req, res, urlPath, req.url || urlPath)) return;
    if (await secHandler.handleRequest(req, res, urlPath, req.url || urlPath)) return;
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    tmpDir,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

test('hashPassword matches iterated SHA-256 verification', () => {
  const digest = hashPassword('MasterPass99', 'salthex1234', 1500);
  assert.equal(verifyPassword('MasterPass99', 'salthex1234', digest, 1500), true);
  assert.equal(verifyPassword('WrongPass99', 'salthex1234', digest, 1500), false);
});

test('Programmer setup, login, remote unlock, Director creation, OTP lock & updates work on desktop server', async () => {
  const srv = await startTestServer();
  try {
    // 1. Initial status
    const st0 = await fetch(`${srv.baseUrl}/api/programmer/status?deviceId=DEV-OWNER-1`);
    assert.equal(st0.status, 200);
    const st0Json = (await st0.json()) as { ok: boolean; status: { initialized: boolean } };
    assert.equal(st0Json.ok, true);
    assert.equal(st0Json.status.initialized, false);

    // 2. Setup Programmer Master Account & Bind Device
    const setupResp = await fetch(`${srv.baseUrl}/api/programmer/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Sanaullah',
        username: 'progmaster',
        phone: '03001234567',
        password: 'OwnerPass99',
        deviceId: 'DEV-OWNER-1',
        deviceLabel: 'Owner Windows PC',
      }),
    });
    assert.equal(setupResp.status, 200);
    const setupJson = (await setupResp.json()) as {
      ok: boolean;
      token: string;
      status: { initialized: boolean; isAuthorizedDevice: boolean };
    };
    assert.equal(setupJson.ok, true);
    assert.ok(setupJson.token.length >= 32);
    assert.equal(setupJson.status.initialized, true);
    assert.equal(setupJson.status.isAuthorizedDevice, true);

    // 3. Duplicate setup blocked
    const dupResp = await fetch(`${srv.baseUrl}/api/programmer/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Other',
        username: 'other',
        phone: '03009998887',
        password: 'OtherPass99',
        deviceId: 'DEV-OTHER',
      }),
    });
    assert.equal(dupResp.status, 409);

    // 4. Non-owner device blocked on standard login, unlocked via owner Google email + master password
    const blockedLogin = await fetch(`${srv.baseUrl}/api/programmer/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'progmaster',
        password: 'OwnerPass99',
        deviceId: 'DEV-REMOTE-2',
      }),
    });
    assert.equal(blockedLogin.status, 403);

    const remoteUnlock = await fetch(`${srv.baseUrl}/api/programmer/unlock-with-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'manymadsanaullah@gmail.com',
        emailVerified: true,
        password: 'OwnerPass99',
        deviceId: 'DEV-REMOTE-2',
        authorizeDevice: true,
      }),
    });
    assert.equal(remoteUnlock.status, 200);
    const remoteJson = (await remoteUnlock.json()) as {
      ok: boolean;
      token: string;
      status: { allowAnyDevicePasswordLogin?: boolean; isAuthorizedDevice: boolean };
    };
    assert.equal(remoteJson.ok, true);
    assert.equal(remoteJson.status.allowAnyDevicePasswordLogin, true);
    assert.equal(remoteJson.status.isAuthorizedDevice, true);

    // 4b. After one-time email verification, ANY brand-new device can sign in with Programmer credentials
    const newDeviceStatus = await fetch(`${srv.baseUrl}/api/programmer/status?deviceId=DEV-BRAND-NEW-PC-3`);
    assert.equal(newDeviceStatus.status, 200);
    const newDeviceStatusJson = (await newDeviceStatus.json()) as {
      ok: boolean;
      status: { isAuthorizedDevice: boolean; allowAnyDevicePasswordLogin?: boolean };
    };
    assert.equal(newDeviceStatusJson.status.isAuthorizedDevice, true);
    assert.equal(newDeviceStatusJson.status.allowAnyDevicePasswordLogin, true);

    const newDeviceLoginOk = await fetch(`${srv.baseUrl}/api/programmer/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'progmaster',
        password: 'OwnerPass99',
        deviceId: 'DEV-BRAND-NEW-PC-3',
      }),
    });
    assert.equal(newDeviceLoginOk.status, 200);

    const newDeviceLoginWrongPw = await fetch(`${srv.baseUrl}/api/programmer/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'progmaster',
        password: 'WrongPassword123',
        deviceId: 'DEV-BRAND-NEW-PC-3',
      }),
    });
    assert.equal(newDeviceLoginWrongPw.status, 401);

    // 5. Create Director workspace & verify console analytics
    const createDir = await fetch(`${srv.baseUrl}/api/programmer/directors`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${setupJson.token}`,
      },
      body: JSON.stringify({
        academyName: 'BFA Swat Campus',
        directorName: 'Tariq Director',
        username: 'tariqdir',
        phone: '03017776655',
        password: 'Director99',
        institutionLevel: 'school',
      }),
    });
    assert.equal(createDir.status, 200);
    const dirJson = (await createDir.json()) as { ok: boolean; workspaceId: string };
    assert.equal(dirJson.ok, true);
    assert.ok(dirJson.workspaceId.startsWith('ws_'));

    // 6. Toggle Director workspace disabled/enabled
    const toggleResp = await fetch(`${srv.baseUrl}/api/programmer/directors/${dirJson.workspaceId}/toggle`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${setupJson.token}`,
      },
      body: JSON.stringify({ disabled: true }),
    });
    assert.equal(toggleResp.status, 200);
    const toggleJson = (await toggleResp.json()) as { ok: boolean; disabled: boolean };
    assert.equal(toggleJson.disabled, true);

    // 7. Request & resolve Director 5-day OTP lock
    const reqTicket = await fetch(`${srv.baseUrl}/api/director-reset-ticket/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: dirJson.workspaceId }),
    });
    assert.equal(reqTicket.status, 200);
    const ticketJson = (await reqTicket.json()) as { ok: boolean; ticketId: string };
    assert.equal(ticketJson.ok, true);

    const consoleResp = await fetch(`${srv.baseUrl}/api/programmer/console`, {
      headers: { Authorization: `Bearer ${setupJson.token}` },
    });
    const consoleJson = (await consoleResp.json()) as {
      ok: boolean;
      tickets: Array<{ id: string; otpPreview?: string }>;
    };
    const pendingTicket = consoleJson.tickets.find((t) => t.id === ticketJson.ticketId);
    assert.ok(pendingTicket?.otpPreview);

    const resolveResp = await fetch(`${srv.baseUrl}/api/director-reset-ticket/resolve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${setupJson.token}`,
      },
      body: JSON.stringify({
        ticketId: ticketJson.ticketId,
        otp: pendingTicket.otpPreview,
        newPassword: 'DirectorUpdated99',
      }),
    });
    assert.equal(resolveResp.status, 200);

    // 8. Publish and accept selective software update
    const pubResp = await fetch(`${srv.baseUrl}/api/updates`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${setupJson.token}`,
      },
      body: JSON.stringify({
        version: '2.2.0',
        title: '3D Smart Notice Board',
        summary: 'Interactive notices',
      }),
    });
    assert.equal(pubResp.status, 200);
    const pubJson = (await pubResp.json()) as { ok: boolean; release: { id: string } };

    const accResp = await fetch(`${srv.baseUrl}/api/updates/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspaceId: dirJson.workspaceId,
        programmerPassword: 'OwnerPass99',
        selectedUpdateIds: [pubJson.release.id],
      }),
    });
    assert.equal(accResp.status, 200);
    const accJson = (await accResp.json()) as { ok: boolean; acceptedIds: string[] };
    assert.deepEqual(accJson.acceptedIds, [pubJson.release.id]);

    // 9. Verify Desktop School Director workspace classes strictly exclude College/University classes
    const dirWithWs = dirJson as {
      ok: boolean;
      workspaceId: string;
      workspaces: Record<string, { classes: string[]; homeworkAssignments?: unknown[] }>;
    };
    const schoolWs = dirWithWs.workspaces[dirWithWs.workspaceId];
    assert.ok(Array.isArray(schoolWs.classes));
    assert.equal(schoolWs.classes.some((c) => /fsc|dit|bs|phd|mphil|semester/i.test(c)), false);
    assert.ok(Array.isArray(schoolWs.homeworkAssignments));

    // 9b. Desktop AI Studio change detection + locked-by-default Director notification + Director password acceptance
    const detectResp = await fetch(`${srv.baseUrl}/api/programmer/detect-aistudio-changes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${setupJson.token}`,
      },
      body: JSON.stringify({}),
    });
    assert.equal(detectResp.status, 200);
    const detectJson = (await detectResp.json()) as {
      ok: boolean;
      downloadedToPc: boolean;
      detectedPackage: { id: string; version: string; title: string; summary: string; details: string[] };
    };
    assert.equal(detectJson.downloadedToPc, true);

    const broadcastResp = await fetch(`${srv.baseUrl}/api/programmer/broadcast-director-update`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${setupJson.token}`,
      },
      body: JSON.stringify({
        manifest: detectJson.detectedPackage,
        lockDirectorsByDefault: true,
      }),
    });
    assert.equal(broadcastResp.status, 200);
    const broadcastJson = (await broadcastResp.json()) as {
      ok: boolean;
      lockedByDefault: boolean;
      release: { id: string };
    };
    assert.equal(broadcastJson.lockedByDefault, true);

    // Director tries entering their own Director Password BEFORE Programmer grants permission -> 403
    const lockedDirTry = await fetch(`${srv.baseUrl}/api/updates/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspaceId: dirJson.workspaceId,
        directorPassword: 'DirectorUpdated99',
        selectedUpdateIds: [broadcastJson.release.id],
      }),
    });
    assert.equal(lockedDirTry.status, 403);

    // Programmer enables updates-access for this Director
    const updAccResp = await fetch(`${srv.baseUrl}/api/programmer/directors/${dirJson.workspaceId}/updates-access`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${setupJson.token}`,
      },
      body: JSON.stringify({ updatesAllowed: true }),
    });
    assert.equal(updAccResp.status, 200);
    const updAccJson = (await updAccResp.json()) as { ok: boolean; updatesAllowed: boolean };
    assert.equal(updAccJson.updatesAllowed, true);

    // Wrong Director password is rejected -> 401
    const wrongDirPwTry = await fetch(`${srv.baseUrl}/api/updates/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspaceId: dirJson.workspaceId,
        directorPassword: 'WrongDirectorPassword',
        selectedUpdateIds: [broadcastJson.release.id],
      }),
    });
    assert.equal(wrongDirPwTry.status, 401);

    // Correct Director password succeeds -> 200 with acceptedBy: 'director-password'
    const rightDirPwTry = await fetch(`${srv.baseUrl}/api/updates/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspaceId: dirJson.workspaceId,
        directorPassword: 'DirectorUpdated99',
        selectedUpdateIds: [broadcastJson.release.id],
      }),
    });
    assert.equal(rightDirPwTry.status, 200);
    const rightDirJson = (await rightDirPwTry.json()) as { ok: boolean; acceptedBy: string; acceptedIds: string[] };
    assert.equal(rightDirJson.acceptedBy, 'director-password');
    assert.ok(rightDirJson.acceptedIds.includes(broadcastJson.release.id));

    const levelResp = await fetch(`${srv.baseUrl}/api/programmer/directors/${dirJson.workspaceId}/level`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${setupJson.token}`,
      },
      body: JSON.stringify({ institutionLevel: 'all' }),
    });
    assert.equal(levelResp.status, 200);
    const levelJson = (await levelResp.json()) as {
      ok: boolean;
      institutionLevel: string;
      workspaces: Record<string, { securityConfig: { institutionLevel: string }; classes: string[] }>;
    };
    assert.equal(levelJson.institutionLevel, 'all');
    const upgradedWs = levelJson.workspaces[dirJson.workspaceId];
    assert.equal(upgradedWs.securityConfig.institutionLevel, 'all');
    assert.ok(upgradedWs.classes.some((c) => /fsc|dit/i.test(c)));
    assert.ok(upgradedWs.classes.some((c) => /phd|bs/i.test(c)));

    // 10. Desktop Director OTP status & phone saved by Programmer Director creation
    const otpStatusResp = await fetch(
      `${srv.baseUrl}/api/director-otp/status?workspaceId=${encodeURIComponent(dirJson.workspaceId)}`
    );
    assert.equal(otpStatusResp.status, 200);
    const otpStatusJson = (await otpStatusResp.json()) as { ok: boolean; hasDirectorPhone: boolean };
    assert.equal(otpStatusJson.hasDirectorPhone, true);

    // 11. Desktop Director Vault verify, config, and download
    const vaultVerifyResp = await fetch(`${srv.baseUrl}/api/director-vault/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspaceId: dirJson.workspaceId,
        directorUsername: 'tariqdir',
        directorPassword: 'DirectorUpdated99',
      }),
    });
    assert.equal(vaultVerifyResp.status, 200);

    const vaultCfgResp = await fetch(`${srv.baseUrl}/api/director-vault/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspaceId: dirJson.workspaceId,
        directorUsername: 'tariqdir',
        directorPassword: 'DirectorUpdated99',
        readOnlyGuard: false,
      }),
    });
    assert.equal(vaultCfgResp.status, 200);
    const vaultCfgJson = (await vaultCfgResp.json()) as { ok: boolean; enabled: boolean; xlsxPath: string; portalPath: string };
    assert.equal(vaultCfgJson.enabled, true);
    assert.equal(fs.existsSync(vaultCfgJson.xlsxPath), true);
    assert.equal(fs.existsSync(vaultCfgJson.portalPath), true);

    const vaultDlResp = await fetch(
      `${srv.baseUrl}/api/director-vault/download?file=xlsx&workspaceId=${encodeURIComponent(dirJson.workspaceId)}`
    );
    assert.equal(vaultDlResp.status, 200);

    // 12. Desktop Batch Parent Alerts endpoint
    const batchResp = await fetch(`${srv.baseUrl}/api/parent-alerts/send-batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: '2026-12-15',
        academyName: 'BFA Swat Campus',
        recipients: [{ studentId: 'S1', studentName: 'Ayesha', phone: '03001234567', status: 'Absent' }],
      }),
    });
    assert.equal(batchResp.status, 200);
    const batchJson = (await batchResp.json()) as { ok: boolean; count: number };
    assert.equal(batchJson.count, 1);
  } finally {
    await srv.close();
  }
});

test('Programmer governance write falls back cleanly without ENOENT when exportsDir is blocked', async () => {
  const baseTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bfa-prog-blocked-'));
  const blockedDir = path.join(baseTmp, 'blocked-exports');
  const fallbackRoot = path.join(baseTmp, 'fallback-xdg');
  const origXdg = process.env.XDG_CONFIG_HOME;
  const origLocalAppData = process.env.LOCALAPPDATA;
  fs.writeFileSync(blockedDir, 'not-a-directory', 'utf8');
  fs.mkdirSync(fallbackRoot, { recursive: true });
  process.env.XDG_CONFIG_HOME = fallbackRoot;
  process.env.LOCALAPPDATA = fallbackRoot;

  let sharedRecord: Record<string, unknown> | null = null;
  const handler = createProgrammerApiHandler({
    exportsDir: blockedDir,
    readSharedDbRecord: () => sharedRecord as any,
    writeSharedDbRecord: (db: unknown, workspaces: unknown, activeWorkspaceId: unknown) => {
      sharedRecord = { version: 1, updatedAt: Date.now(), db, workspaces, activeWorkspaceId };
      return { ok: true, version: 1 };
    },
  });

  const server = http.createServer(async (req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (await handler.handleRequest(req, res, urlPath, req.url || urlPath)) return;
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    const setupResp = await fetch(`http://127.0.0.1:${port}/api/programmer/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Sanaullah',
        username: 'progfallback',
        phone: '03001234567',
        password: 'FallbackPass99',
        deviceId: 'DEV-WIN-BLOCKED',
      }),
    });
    assert.equal(setupResp.status, 200);
    const json = (await setupResp.json()) as { ok: boolean; status: { initialized: boolean } };
    assert.equal(json.ok, true);
    assert.equal(json.status.initialized, true);
    const statusResp = await fetch(`http://127.0.0.1:${port}/api/programmer/status?deviceId=DEV-WIN-BLOCKED`);
    const statusJson = (await statusResp.json()) as { ok: boolean; status: { initialized: boolean } };
    assert.equal(statusJson.status.initialized, true);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (origXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = origXdg;
    if (origLocalAppData === undefined) delete process.env.LOCALAPPDATA;
    else process.env.LOCALAPPDATA = origLocalAppData;
    fs.rmSync(baseTmp, { recursive: true, force: true });
  }
});

