import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLocalhostOriginUrl,
  buildLoopbackIpOriginUrl,
  formatCloudAuthError,
  getCloudLoginStepHint,
  isLocalhostHost,
  isLoopbackIpHost,
} from './cloudAuthHelpers';

test('loopback helpers convert cleanly between 127.0.0.1 and localhost', () => {
  assert.equal(isLoopbackIpHost('127.0.0.1'), true);
  assert.equal(isLoopbackIpHost('localhost'), false);
  assert.equal(isLocalhostHost('localhost'), true);
  assert.equal(isLocalhostHost('127.0.0.1'), false);
  assert.equal(
    buildLocalhostOriginUrl('http://127.0.0.1:3000/?foo=1'),
    'http://localhost:3000/?foo=1'
  );
  assert.equal(buildLocalhostOriginUrl('http://localhost:3000/'), null);
  assert.equal(
    buildLoopbackIpOriginUrl('http://localhost:3000/?foo=1'),
    'http://127.0.0.1:3000/?foo=1'
  );
  assert.equal(buildLoopbackIpOriginUrl('http://127.0.0.1:3000/'), null);
});

test('formatCloudAuthError translates Firebase Auth codes into actionable guidance with host name', () => {
  assert.match(
    formatCloudAuthError(new Error('Firebase: Error (auth/popup-blocked).')),
    /allow popups/i
  );
  assert.match(
    formatCloudAuthError(
      new Error('Firebase: Error (auth/unauthorized-domain).'),
      'google',
      'localhost'
    ),
    /127\.0\.0\.1.*Authorized domains/i
  );
  assert.match(
    formatCloudAuthError(
      new Error('Firebase: Error (auth/unauthorized-domain).'),
      'google',
      '127.0.0.1'
    ),
    /127\.0\.0\.1.*localhost/i
  );
  assert.match(
    formatCloudAuthError(
      new Error('Firebase: Error (auth/unauthorized-domain).'),
      'google',
      'ais-pre-demo.run.app'
    ),
    /ais-pre-demo\.run\.app.*Authorized domains/i
  );
  assert.match(
    formatCloudAuthError(new Error('Firebase: Error (auth/invalid-credential).'), 'email'),
    /Invalid cloud email or password/i
  );
  assert.match(
    formatCloudAuthError(new Error('Firebase: Error (auth/operation-not-allowed).'), 'email'),
    /Email\/Password sign-in is not enabled/i
  );
});

test('getCloudLoginStepHint guides owner and invited staff step by step', () => {
  const step1 = getCloudLoginStepHint({
    hasUser: false,
    emailVerified: false,
    hasMember: false,
    isBootstrapAdmin: false,
    pendingInvitesCount: 0,
    bootstrapEmail: 'manymadsanaullah@gmail.com',
  });
  assert.equal(step1.stepBadge, 'Step 1 of 2');
  assert.match(step1.summary, /manymadsanaullah@gmail\.com/);

  const step2Bootstrap = getCloudLoginStepHint({
    hasUser: true,
    emailVerified: true,
    hasMember: false,
    isBootstrapAdmin: true,
    pendingInvitesCount: 0,
    bootstrapEmail: 'manymadsanaullah@gmail.com',
  });
  assert.equal(step2Bootstrap.stepBadge, 'Step 2 of 2');
  assert.match(step2Bootstrap.summary, /Create Central Cloud School/i);

  const step2Invite = getCloudLoginStepHint({
    hasUser: true,
    emailVerified: true,
    hasMember: false,
    isBootstrapAdmin: false,
    pendingInvitesCount: 1,
    bootstrapEmail: 'manymadsanaullah@gmail.com',
  });
  assert.match(step2Invite.summary, /Join Cloud Campus/i);
});
