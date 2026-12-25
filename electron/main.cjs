'use strict';

const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { createProgrammerApiHandler } = require('./programmerHandler.cjs');
const { createDirectorSecurityHandler } = require('./directorSecurityHandler.cjs');

function probeWritableDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.bfa-write-probe-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`);
    fs.writeFileSync(probe, 'ok', 'utf8');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

function resolveWritableExportsDir() {
  const candidates = [];
  try {
    candidates.push(path.join(app.getPath('documents'), 'BFA Academy'));
  } catch {
    // ignore missing documents path
  }
  if (process.platform === 'win32') {
    if (process.env.LOCALAPPDATA) candidates.push(path.join(process.env.LOCALAPPDATA, 'BFA Academy'));
    if (process.env.APPDATA) candidates.push(path.join(process.env.APPDATA, 'BFA Academy'));
  } else if (process.platform === 'darwin') {
    candidates.push(path.join(os.homedir(), 'Library', 'Application Support', 'BFA Academy'));
  } else {
    candidates.push(path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'bfa-academy'));
  }
  try {
    candidates.push(path.join(app.getPath('userData'), 'BFA Academy'));
  } catch {
    // ignore missing userData path
  }
  candidates.push(path.join(os.homedir(), '.bfa-academy'));
  candidates.push(path.join(os.tmpdir(), 'BFA Academy'));
  const unique = Array.from(new Set(candidates.filter(Boolean).map((d) => path.resolve(d))));
  for (const dir of unique) {
    if (probeWritableDir(dir)) return dir;
  }
  return unique[0];
}

function atomicWriteFileSync(targetPath, data, options) {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmpPath, data, options);
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup failure
    }
    const code = err && err.code;
    if (code === 'ENOENT' || code === 'EPERM' || code === 'EBUSY' || code === 'EACCES' || code === 'EXDEV') {
      fs.writeFileSync(targetPath, data, options);
      return;
    }
    throw err;
  }
}

const EXPORTS_DIR = resolveWritableExportsDir();
const DEFAULT_VAULT_DIR = path.join(app.getPath('documents'), 'BFA Director Vault');
const EXTERNAL_VAULT_META_FILE = path.join(os.homedir(), '.bfa-academy-desktop-vault.json');
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const ACTIVE_DIST_DIRNAME = 'active-dist';
const DEFAULT_EXCEL_FILE = 'BFA_Academy_Database.xlsx';
const VAULT_XLSX_FILE = 'BFA_Director_Vault.xlsx';
const VAULT_PORTAL_FILE = 'BFA_Director_Vault_Portal.html';
const DEFAULT_SHARED_DB_FILE = 'bfa-academy-db.json';
const LAN_PORT = Number(process.env.BFA_PORT) || 3000;

function getSharedUpdateDirs() {
  const dirs = [];
  if (process.platform === 'win32') {
    if (process.env.LOCALAPPDATA) dirs.push(path.join(process.env.LOCALAPPDATA, 'BFA Academy'));
    if (process.env.APPDATA) dirs.push(path.join(process.env.APPDATA, 'BFA Academy'));
    for (const key of ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial']) {
      if (process.env[key]) dirs.push(path.join(process.env[key], 'Documents', 'BFA Academy'));
    }
  } else if (process.platform === 'darwin') {
    dirs.push(path.join(os.homedir(), 'Library', 'Application Support', 'BFA Academy'));
  } else {
    dirs.push(path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'bfa-academy'));
  }
  dirs.push(EXPORTS_DIR);
  dirs.push(path.join(os.homedir(), 'Documents', 'BFA Academy'));
  return Array.from(new Set(dirs.map((d) => path.resolve(d))));
}

function resolveActiveDistDir() {
  for (const base of getSharedUpdateDirs()) {
    const candidate = path.resolve(base, ACTIVE_DIST_DIRNAME);
    if (!candidate.startsWith(base + path.sep)) continue;
    if (fs.existsSync(path.join(candidate, 'index.html'))) {
      return candidate;
    }
  }
  return DIST_DIR;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

let embeddedServer = null;
let activeLanPort = 0;

function resolveConfinedExcelPath(rawName) {
  const safeBase =
    path.basename(String(rawName || DEFAULT_EXCEL_FILE)).replace(/[^\w.\-]/g, '_') ||
    DEFAULT_EXCEL_FILE;
  const finalName = safeBase.endsWith('.xlsx') ? safeBase : `${safeBase}.xlsx`;
  const target = path.resolve(EXPORTS_DIR, finalName);
  if (!target.startsWith(EXPORTS_DIR + path.sep)) {
    throw new Error('Invalid desktop Excel export path.');
  }
  return target;
}

function resolveSharedDbPath() {
  const target = path.resolve(EXPORTS_DIR, DEFAULT_SHARED_DB_FILE);
  if (!target.startsWith(EXPORTS_DIR + path.sep)) {
    throw new Error('Invalid shared database path.');
  }
  return target;
}

function readSharedDbRecord() {
  const target = resolveSharedDbPath();
  if (!fs.existsSync(target)) {
    return null;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(target, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || !parsed.db) return null;
    return {
      version: Number(parsed.version) || 1,
      updatedAt: Number(parsed.updatedAt) || Date.now(),
      db: parsed.db,
      workspaces: parsed.workspaces && typeof parsed.workspaces === 'object' ? parsed.workspaces : undefined,
      activeWorkspaceId: typeof parsed.activeWorkspaceId === 'string' ? parsed.activeWorkspaceId : undefined,
    };
  } catch {
    return null;
  }
}

function writeSharedDbRecord(dbPayload, workspacesPayload, activeWorkspaceId) {
  if (!dbPayload || typeof dbPayload !== 'object' || !Array.isArray(dbPayload.users) || !dbPayload.securityConfig) {
    return { ok: false, error: 'Invalid academy database payload.' };
  }
  const existing = readSharedDbRecord();
  const nextVersion = (existing ? existing.version : 0) + 1;
  const updatedAt = Date.now();
  const target = resolveSharedDbPath();
  fs.mkdirSync(EXPORTS_DIR, { recursive: true });
  const record = {
    version: nextVersion,
    updatedAt,
    db: dbPayload,
    ...(workspacesPayload && typeof workspacesPayload === 'object'
      ? { workspaces: workspacesPayload }
      : existing && existing.workspaces
      ? { workspaces: existing.workspaces }
      : {}),
    ...(typeof activeWorkspaceId === 'string'
      ? { activeWorkspaceId }
      : existing && existing.activeWorkspaceId
      ? { activeWorkspaceId: existing.activeWorkspaceId }
      : {}),
  };
  atomicWriteFileSync(target, JSON.stringify(record), 'utf8');
  return { ok: true, version: nextVersion, updatedAt };
}

function getLanUrls(port) {
  if (!port) return [];
  const lanList = [];
  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    for (const info of entries || []) {
      if (info && info.family === 'IPv4' && !info.internal && !info.address.startsWith('169.254.')) {
        lanList.push(`http://${info.address}:${port}`);
      }
    }
  }
  lanList.sort((a, b) => {
    const score = (u) =>
      u.includes('192.168.137.') ? 0 : u.includes('192.168.') ? 1 : u.includes('10.') ? 2 : u.includes('172.') ? 3 : 4;
    return score(a) - score(b);
  });
  return [`http://localhost:${port}`, ...lanList];
}

function writeValidatedWorkbook(base64, fileName) {
  if (!base64 || typeof base64 !== 'string') {
    return { ok: false, error: 'Missing workbook payload' };
  }
  const buf = Buffer.from(base64, 'base64');
  if (buf.length < 22 || buf.length > 15 * 1024 * 1024) {
    return { ok: false, error: 'Invalid workbook size' };
  }
  if (buf[0] !== 0x50 || buf[1] !== 0x4b || buf[2] !== 0x03 || buf[3] !== 0x04) {
    return { ok: false, error: 'Invalid XLSX format' };
  }
  const target = resolveConfinedExcelPath(fileName);
  const existed = fs.existsSync(target);
  fs.mkdirSync(EXPORTS_DIR, { recursive: true });
  fs.writeFileSync(target, buf);
  return { ok: true, path: target, recreated: !existed, sizeBytes: buf.length };
}

function startEmbeddedLanServer() {
  return new Promise((resolve) => {
    if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
      resolve(0);
      return;
    }

    const programmerApi = createProgrammerApiHandler({
      exportsDir: EXPORTS_DIR,
      readSharedDbRecord,
      writeSharedDbRecord,
    });

    const directorSecurityApi = createDirectorSecurityHandler({
      exportsDir: EXPORTS_DIR,
      defaultVaultDir: DEFAULT_VAULT_DIR,
      onSaveVaultDir: saveStoredDesktopVaultDir,
      readSharedDbRecord,
      writeSharedDbRecord,
    });

    const server = http.createServer(async (req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);

      if (req.method === 'GET' && urlPath === '/api/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            ok: true,
            app: 'bfa-academy',
            desktopLanHost: true,
            geminiConfigured: false,
            port: activeLanPort,
          })
        );
        return;
      }

      if (
        urlPath === '/api/gemini/search' ||
        urlPath === '/api/gemini/assistant' ||
        urlPath === '/api/gemini/assistant/stream'
      ) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            error:
              'Cloud AI & Web Search require Internet and the web server with GEMINI_API_KEY. Use the "Offline Records" tab for 100% free offline student & class intelligence.',
          })
        );
        return;
      }

      if (req.method === 'GET' && urlPath === '/api/lan-info') {
        const lanUrls = getLanUrls(activeLanPort).filter((u) => !u.includes('://localhost:'));
        const remoteIp = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
        const isLoopbackClient = remoteIp === '127.0.0.1' || remoteIp === '::1';
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(
          JSON.stringify({
            ok: true,
            desktopLanHost: true,
            port: activeLanPort,
            urls: lanUrls,
            isLoopbackClient,
          })
        );
        return;
      }

      if (req.method === 'GET' && urlPath === '/api/db') {
        try {
          const record = readSharedDbRecord();
          res.writeHead(200, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
          });
          if (!record) {
            res.end(JSON.stringify({ ok: true, exists: false, version: 0 }));
            return;
          }
          res.end(
            JSON.stringify({
              ok: true,
              exists: true,
              version: record.version,
              updatedAt: record.updatedAt,
              db: record.db,
              workspaces: record.workspaces,
              activeWorkspaceId: record.activeWorkspaceId,
            })
          );
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: err.message || 'Database read failed' }));
        }
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/db') {
        const chunks = [];
        let totalBytes = 0;
        req.on('data', (chunk) => {
          totalBytes += chunk.length;
          if (totalBytes <= 16 * 1024 * 1024) chunks.push(chunk);
        });
        req.on('end', () => {
          if (totalBytes > 16 * 1024 * 1024) {
            res.writeHead(413, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Database payload too large' }));
            return;
          }
          try {
            const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const incoming = body && body.db ? body.db : null;
            const existing = readSharedDbRecord();
            if (
              existing &&
              existing.db &&
              existing.db.securityConfig &&
              existing.db.securityConfig.directorRegistered &&
              incoming &&
              incoming.securityConfig &&
              !incoming.securityConfig.directorRegistered &&
              !body.forceReset
            ) {
              res.writeHead(409, { 'Content-Type': 'application/json' });
              res.end(
                JSON.stringify({
                  error: 'Server already has a registered Director account.',
                  version: existing.version,
                })
              );
              return;
            }
            const result = writeSharedDbRecord(incoming, body.workspaces, body.activeWorkspaceId);
            if (!result.ok) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: result.error }));
              return;
            }
            if (incoming && typeof incoming === 'object') {
              const wsKey =
                typeof body.activeWorkspaceId === 'string' && body.activeWorkspaceId.trim()
                  ? body.activeWorkspaceId.trim()
                  : 'default';
              directorSecurityApi.scheduleBackgroundVaultSync(wsKey, incoming);
            }
            res.writeHead(200, {
              'Content-Type': 'application/json',
              'Cache-Control': 'no-store',
            });
            res.end(JSON.stringify(result));
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Invalid database JSON payload' }));
          }
        });
        return;
      }

      if (req.method === 'GET' && urlPath === '/api/excel/status') {
        try {
          const target = resolveConfinedExcelPath(DEFAULT_EXCEL_FILE);
          if (!fs.existsSync(target)) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true, exists: false, fileName: DEFAULT_EXCEL_FILE, path: target }));
            return;
          }
          const st = fs.statSync(target);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              ok: true,
              exists: true,
              fileName: DEFAULT_EXCEL_FILE,
              path: target,
              sizeBytes: st.size,
              updatedAt: st.mtimeMs,
            })
          );
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: err.message || 'Status error' }));
        }
        return;
      }

      if (req.method === 'POST' && urlPath === '/api/excel/sync') {
        const chunks = [];
        let totalBytes = 0;
        req.on('data', (chunk) => {
          totalBytes += chunk.length;
          if (totalBytes <= 14 * 1024 * 1024) chunks.push(chunk);
        });
        req.on('end', () => {
          if (totalBytes > 14 * 1024 * 1024) {
            res.writeHead(413, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Payload too large' }));
            return;
          }
          try {
            const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const result = writeValidatedWorkbook(body.workbookBase64, DEFAULT_EXCEL_FILE);
            if (!result.ok) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: result.error }));
              return;
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                ok: true,
                fileName: DEFAULT_EXCEL_FILE,
                path: result.path,
                recreated: result.recreated,
                sizeBytes: result.sizeBytes,
                updatedAt: Date.now(),
              })
            );
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Invalid JSON payload' }));
          }
        });
        return;
      }

      if (req.method === 'GET' && urlPath === '/api/excel/download') {
        const target = resolveConfinedExcelPath(DEFAULT_EXCEL_FILE);
        if (!fs.existsSync(target)) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Excel file not generated yet' }));
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${DEFAULT_EXCEL_FILE}"`,
        });
        fs.createReadStream(target).pipe(res);
        return;
      }

      if (await programmerApi.handleRequest(req, res, urlPath, req.url || urlPath)) {
        return;
      }

      if (await directorSecurityApi.handleRequest(req, res, urlPath, req.url || urlPath)) {
        return;
      }

      if (urlPath.startsWith('/api/')) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, error: `Desktop API endpoint not found: ${urlPath}` }));
        return;
      }

      const activeDist = resolveActiveDistDir();
      const relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      let filePath = path.resolve(activeDist, relPath);
      if (!filePath.startsWith(activeDist + path.sep) && filePath !== activeDist) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(activeDist, 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        ...(ext === '.html' ? { 'Cache-Control': 'no-store' } : {}),
      });
      fs.createReadStream(filePath).pipe(res);
    });

    server.on('upgrade', (request, socket) => {
      try {
        const wsKey = request.headers['sec-websocket-key'];
        if (!wsKey || !(request.url || '').startsWith('/live')) {
          socket.destroy();
          return;
        }
        const accept = crypto
          .createHash('sha1')
          .update(wsKey + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
          .digest('base64');
        socket.write(
          'HTTP/1.1 101 Switching Protocols\r\n' +
            'Upgrade: websocket\r\n' +
            'Connection: Upgrade\r\n' +
            `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
        );
        const payload = Buffer.from(
          JSON.stringify({
            error:
              'Live Voice Tutor requires Internet and GEMINI_API_KEY on the web server. Offline campus records search works anytime on the first tab.',
          }),
          'utf8'
        );
        const len = payload.length;
        const header =
          len < 126
            ? Buffer.from([0x81, len])
            : Buffer.from([0x81, 126, (len >> 8) & 0xff, len & 0xff]);
        socket.write(Buffer.concat([header, payload]));
        socket.end(Buffer.from([0x88, 0x00]));
      } catch {
        socket.destroy();
      }
    });

    function probeExistingBfaServer(port) {
      return new Promise((done) => {
        const req = http.get(`http://127.0.0.1:${port}/api/health`, { timeout: 1200 }, (res) => {
          let raw = '';
          res.on('data', (chunk) => {
            raw += chunk;
          });
          res.on('end', () => {
            try {
              const parsed = JSON.parse(raw);
              done(Boolean(parsed && parsed.ok && parsed.app === 'bfa-academy'));
            } catch {
              done(false);
            }
          });
        });
        req.on('error', () => done(false));
        req.on('timeout', () => {
          req.destroy();
          done(false);
        });
      });
    }

    server.on('error', async () => {
      // If another BFA Academy server (e.g. npm run dev / server.ts) already owns port 3000,
      // connect directly to it so Desktop App, Website, and Mobile always share one live /api/db.
      const reuseExisting = await probeExistingBfaServer(LAN_PORT);
      if (reuseExisting) {
        activeLanPort = LAN_PORT;
        embeddedServer = null;
        resolve(LAN_PORT);
        return;
      }
      // Otherwise retry on an ephemeral port if port 3000 is held by a non-BFA process
      const fallback = server.listen(0, () => {
        const addr = fallback.address();
        activeLanPort = addr && typeof addr === 'object' ? addr.port : 0;
        embeddedServer = fallback;
        resolve(activeLanPort);
      });
    });

    try {
      server.listen(LAN_PORT, () => {
        const addr = server.address();
        activeLanPort = addr && typeof addr === 'object' ? addr.port : LAN_PORT;
        embeddedServer = server;
        resolve(activeLanPort);
      });
    } catch {
      server.listen(LAN_PORT, '0.0.0.0', () => {
        const addr = server.address();
        activeLanPort = addr && typeof addr === 'object' ? addr.port : LAN_PORT;
        embeddedServer = server;
        resolve(activeLanPort);
      });
    }
  });
}

function createWindow(port) {
  const win = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 960,
    minHeight: 680,
    title: 'SmartCampus Management System',
    frame: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.hostname === 'console.firebase.google.com') {
        void shell.openExternal(url);
        return { action: 'deny' };
      }
      const allowedHost =
        parsed.hostname === 'accounts.google.com' ||
        parsed.hostname.endsWith('.google.com') ||
        parsed.hostname.endsWith('.firebaseapp.com') ||
        parsed.hostname.endsWith('.web.app') ||
        parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1';
      if (allowedHost) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 520,
            height: 680,
            autoHideMenuBar: true,
          },
        };
      }
    } catch {
      // ignore invalid URL
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.BFA_DEV_URL;
  if (devUrl && /^https?:\/\/localhost(:\d+)?/.test(devUrl)) {
    win.loadURL(devUrl);
  } else if (port) {
    win.loadURL(`http://localhost:${port}`);
  } else {
    win.loadFile(path.join(DIST_DIR, 'index.html'));
  }
}

ipcMain.handle('bfa:write-live-excel', async (_event, payload) => {
  try {
    const base64 = payload && typeof payload.base64 === 'string' ? payload.base64 : '';
    const fileName = payload && typeof payload.fileName === 'string' ? payload.fileName : DEFAULT_EXCEL_FILE;
    return writeValidatedWorkbook(base64, fileName);
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : 'Write failed' };
  }
});

ipcMain.handle('bfa:open-excel-folder', async () => {
  fs.mkdirSync(EXPORTS_DIR, { recursive: true });
  await shell.openPath(EXPORTS_DIR);
  return { ok: true, path: EXPORTS_DIR };
});

ipcMain.handle('bfa:platform-info', async () => {
  return {
    platform: process.platform,
    exportsDir: EXPORTS_DIR,
  };
});

function readStoredDesktopVaultDir() {
  try {
    if (fs.existsSync(EXTERNAL_VAULT_META_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(EXTERNAL_VAULT_META_FILE, 'utf8'));
      if (parsed && typeof parsed.folderPath === 'string' && path.isAbsolute(parsed.folderPath)) {
        return parsed.folderPath;
      }
    }
  } catch {
    // ignore read failure
  }
  return null;
}

function saveStoredDesktopVaultDir(folderPath) {
  try {
    fs.writeFileSync(
      EXTERNAL_VAULT_META_FILE,
      JSON.stringify({ folderPath: path.resolve(folderPath), updatedAt: new Date().toISOString() }, null, 2),
      'utf8'
    );
  } catch {
    // ignore non-fatal meta write failure
  }
}

ipcMain.handle('bfa:get-vault-folder', async () => {
  return { ok: true, path: readStoredDesktopVaultDir() || DEFAULT_VAULT_DIR };
});

ipcMain.handle('bfa:choose-vault-folder', async () => {
  try {
    const res = await dialog.showOpenDialog({
      title: 'Select Permanent Folder for Encrypted Director Excel Vault',
      defaultPath: readStoredDesktopVaultDir() || DEFAULT_VAULT_DIR,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths || !res.filePaths[0]) {
      return { ok: false, cancelled: true };
    }
    const chosen = path.resolve(res.filePaths[0]);
    saveStoredDesktopVaultDir(chosen);
    return { ok: true, path: chosen };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : 'Folder selection failed' };
  }
});

ipcMain.handle('bfa:write-encrypted-vault', async (_event, payload) => {
  try {
    const rawDir = (payload && typeof payload.folderPath === 'string' && payload.folderPath) || readStoredDesktopVaultDir() || DEFAULT_VAULT_DIR;
    const baseDir = path.resolve(rawDir);
    if (baseDir === path.parse(baseDir).root) {
      return { ok: false, error: 'Cannot save vault directly at filesystem root.' };
    }
    const base64 = payload && typeof payload.xlsxBase64 === 'string' ? payload.xlsxBase64 : '';
    const portalHtml = payload && typeof payload.portalHtml === 'string' ? payload.portalHtml : '';
    if (!base64) return { ok: false, error: 'Missing encrypted workbook payload' };
    const buf = Buffer.from(base64, 'base64');
    const isCfbf = buf.length >= 8 && buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0;
    const isZip = buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
    if (!isCfbf && !isZip) {
      return { ok: false, error: 'Invalid workbook format' };
    }

    fs.mkdirSync(baseDir, { recursive: true });
    const xlsxTarget = path.resolve(baseDir, VAULT_XLSX_FILE);
    const portalTarget = path.resolve(baseDir, VAULT_PORTAL_FILE);
    if (!xlsxTarget.startsWith(baseDir + path.sep) || !portalTarget.startsWith(baseDir + path.sep)) {
      return { ok: false, error: 'Invalid vault file path.' };
    }

    for (const f of [xlsxTarget, portalTarget]) {
      try {
        if (fs.existsSync(f)) fs.chmodSync(f, 0o644);
      } catch {}
    }

    fs.writeFileSync(`${xlsxTarget}.tmp`, buf);
    fs.renameSync(`${xlsxTarget}.tmp`, xlsxTarget);
    if (portalHtml) {
      fs.writeFileSync(`${portalTarget}.tmp`, portalHtml, 'utf8');
      fs.renameSync(`${portalTarget}.tmp`, portalTarget);
    }

    if (payload && payload.readOnlyGuard) {
      for (const f of [xlsxTarget, portalTarget]) {
        try {
          if (fs.existsSync(f)) fs.chmodSync(f, 0o444);
        } catch {}
      }
    }

    saveStoredDesktopVaultDir(baseDir);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    return { ok: true, xlsxPath: xlsxTarget, portalPath: portalTarget, sha256 };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : 'Vault write failed' };
  }
});

ipcMain.handle('bfa:open-folder-path', async (_event, payload) => {
  const dir = (payload && typeof payload.targetPath === 'string' && path.resolve(payload.targetPath)) || readStoredDesktopVaultDir() || EXPORTS_DIR;
  fs.mkdirSync(dir, { recursive: true });
  await shell.openPath(dir);
  return { ok: true, path: dir };
});

ipcMain.handle('bfa:lan-info', async () => {
  return {
    port: activeLanPort,
    urls: getLanUrls(activeLanPort),
  };
});

ipcMain.handle('bfa:restart-app', async () => {
  try {
    app.relaunch();
    app.exit(0);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : 'Unable to restart app.' };
  }
});

ipcMain.handle('bfa:window-minimize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && !win.isDestroyed()) win.minimize();
  return { ok: true };
});

ipcMain.handle('bfa:window-toggle-maximize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && !win.isDestroyed()) {
    if (win.isMaximized()) {
      win.unmaximize();
    } else {
      win.maximize();
    }
    return { ok: true, maximized: win.isMaximized() };
  }
  return { ok: false, maximized: false };
});

ipcMain.handle('bfa:window-close', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && !win.isDestroyed()) win.close();
  return { ok: true };
});

ipcMain.handle('bfa:window-is-maximized', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  return Boolean(win && !win.isDestroyed() && win.isMaximized());
});

ipcMain.handle('bfa:open-hotspot-settings', async () => {
  try {
    if (process.platform === 'win32') {
      await shell.openExternal('ms-settings:network-mobilehotspot');
      return { ok: true, message: 'Opened Windows Mobile Hotspot settings.' };
    }
    if (process.platform === 'darwin') {
      await shell.openExternal('x-apple.systempreferences:com.apple.preferences.sharing');
      return { ok: true, message: 'Opened Mac Sharing / Internet Sharing settings.' };
    }
    return { ok: false, message: 'Open your system Wi-Fi Hotspot settings manually.' };
  } catch (err) {
    return { ok: false, message: err && err.message ? err.message : 'Unable to open Hotspot settings.' };
  }
});

ipcMain.handle('bfa:allow-firewall-port', async () => {
  const port = activeLanPort || LAN_PORT;
  if (process.platform !== 'win32') {
    return { ok: true, port, message: `Ensure TCP port ${port} is open on your local network.` };
  }
  const ruleName = `BFA Academy Offline Portal (Port ${port})`;
  return new Promise((resolve) => {
    execFile(
      'netsh',
      [
        'advfirewall',
        'firewall',
        'add',
        'rule',
        `name=${ruleName}`,
        'dir=in',
        'action=allow',
        'protocol=TCP',
        `localport=${port}`,
      ],
      (err, stdout, stderr) => {
        if (!err) {
          resolve({ ok: true, port, message: `Windows Firewall now allows campus phones on TCP port ${port}.` });
          return;
        }
        const detail = String(stderr || stdout || err.message || '').trim();
        resolve({
          ok: false,
          port,
          message:
            detail ||
            `Run as Administrator or allow port ${port} in Windows Defender Firewall so Hotspot phones can connect.`,
        });
      }
    );
  });
});

app.whenReady().then(async () => {
  const port = await startEmbeddedLanServer();
  createWindow(port);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(activeLanPort);
  });
});

app.on('window-all-closed', () => {
  if (embeddedServer) {
    try {
      embeddedServer.close();
    } catch {
      // ignore close errors
    }
  }
  if (process.platform !== 'darwin') app.quit();
});
