import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeAiStudioSourceUrls,
  isSafeRemoteUpdateUrl,
  compareSemver,
  selectNewestRemoteCandidate,
  findStrictWorkspaceDirector,
  filterWorkspacesByLevelAndQuery,
} from './multiChatUpdates.ts';

test('normalizeAiStudioSourceUrls cleans, dedupes, and ignores invalid schemes', () => {
  const out = normalizeAiStudioSourceUrls([
    'https://ais-pre-one.example.com/',
    'HTTPS://ais-pre-one.example.com?foo=bar',
    'javascript:alert(1)',
    'ftp://bad.example.com',
    'https://ais-pre-two.example.com\nhttps://ais-pre-three.example.com/',
  ]);
  assert.deepEqual(out, [
    'https://ais-pre-one.example.com',
    'https://ais-pre-two.example.com',
    'https://ais-pre-three.example.com',
  ]);
});

test('isSafeRemoteUpdateUrl blocks loopback, metadata, private IPs, and credentials', () => {
  assert.equal(isSafeRemoteUpdateUrl('https://ais-pre-abc.asia-southeast1.run.app'), true);
  assert.equal(isSafeRemoteUpdateUrl('http://localhost:3000'), false);
  assert.equal(isSafeRemoteUpdateUrl('http://127.0.0.1:8080'), false);
  assert.equal(isSafeRemoteUpdateUrl('http://169.254.169.254/latest/meta-data'), false);
  assert.equal(isSafeRemoteUpdateUrl('http://10.0.0.5'), false);
  assert.equal(isSafeRemoteUpdateUrl('http://192.168.1.10'), false);
  assert.equal(isSafeRemoteUpdateUrl('http://172.16.4.2'), false);
  assert.equal(isSafeRemoteUpdateUrl('https://user:pass@example.com'), false);
  assert.equal(isSafeRemoteUpdateUrl('file:///etc/passwd'), false);
});

test('selectNewestRemoteCandidate picks latest update across multiple AI Studio chats', () => {
  const winner = selectNewestRemoteCandidate([
    { sourceUrl: 'https://chat1.run.app', manifest: { version: '1.2.0', releasedAt: 1000 } },
    { sourceUrl: 'https://chat2.run.app', manifest: { version: '1.2.1', releasedAt: 2500 } },
    { sourceUrl: 'https://chat3.run.app', manifest: { version: '1.3.0', releasedAt: 2500 } },
  ]);
  assert.equal(winner?.sourceUrl, 'https://chat3.run.app');
  assert.equal(winner?.manifest.version, '1.3.0');
  assert.equal(compareSemver('2.0.0', '1.9.9') > 0, true);
});

test('findStrictWorkspaceDirector NEVER crosses workspace boundaries', () => {
  const workspaces = {
    ws_alpha: { users: [{ role: 'director', username: 'khan' }] },
    ws_beta: { users: [{ role: 'director', username: 'sara' }] },
    ws_empty: { users: [{ role: 'teacher', username: 't1' }] },
  };
  assert.equal(findStrictWorkspaceDirector(workspaces, 'ws_alpha')?.director.username, 'khan');
  assert.equal(findStrictWorkspaceDirector(workspaces, 'ws_beta')?.director.username, 'sara');
  assert.equal(findStrictWorkspaceDirector(workspaces, 'ws_empty'), null);
  assert.equal(findStrictWorkspaceDirector(workspaces, 'ws_missing'), null);
  assert.equal(findStrictWorkspaceDirector(workspaces, ''), null);
});

test('filterWorkspacesByLevelAndQuery filters strictly by level and keeps all on all', () => {
  const ws = [
    { id: '1', academyName: 'PIA', directorName: 'KHAN', directorUsername: 'khan', studentCount: 0, institutionLevel: 'school' as const },
    { id: '2', academyName: 'Apex College', directorName: 'ALI', directorUsername: 'ali', studentCount: 12, institutionLevel: 'college' as const },
    { id: '3', academyName: 'Global Campus', directorName: 'ZARA', directorUsername: 'zara', studentCount: 40, institutionLevel: 'all' as const },
  ];
  assert.equal(filterWorkspacesByLevelAndQuery(ws, 'all', '').length, 3);
  assert.deepEqual(filterWorkspacesByLevelAndQuery(ws, 'school', '').map((w) => w.id), ['1']);
  assert.deepEqual(filterWorkspacesByLevelAndQuery(ws, 'college', '').map((w) => w.id), ['2']);
  assert.deepEqual(filterWorkspacesByLevelAndQuery(ws, 'university', ''), []);
  assert.deepEqual(filterWorkspacesByLevelAndQuery(ws, 'all', 'khan').map((w) => w.id), ['1']);
  assert.deepEqual(filterWorkspacesByLevelAndQuery(ws, 'college', 'khan'), []);
});
