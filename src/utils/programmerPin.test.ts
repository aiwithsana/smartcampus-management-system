import assert from 'node:assert/strict';
import test from 'node:test';
import {
  emptyPinAttemptState,
  evaluatePinCooldown,
  formatPinCooldownLabel,
  isValidFourDigitPin,
  normalizePinInput,
  PROGRAMMER_PIN_COOLDOWN_MS,
  PROGRAMMER_PIN_MAX_ATTEMPTS,
  recordPinAttemptFailure,
  shouldAutoLockProgrammerArea,
  validatePinSetupInput,
} from './programmerPin.ts';

test('normalizePinInput keeps only digits and truncates to 4 characters', () => {
  assert.equal(normalizePinInput('12a34b56'), '1234');
  assert.equal(normalizePinInput(' 09-8 '), '098');
  assert.equal(normalizePinInput('abcd'), '');
});

test('isValidFourDigitPin accepts exactly 4 digits', () => {
  assert.equal(isValidFourDigitPin('0000'), true);
  assert.equal(isValidFourDigitPin('4829'), true);
  assert.equal(isValidFourDigitPin('123'), false);
  assert.equal(isValidFourDigitPin('12345'), false);
  assert.equal(isValidFourDigitPin('12a4'), false);
  assert.equal(isValidFourDigitPin(''), false);
});

test('validatePinSetupInput checks format, confirmation, and existing credential requirement', () => {
  assert.equal(
    validatePinSetupInput({ newPin: '1234', confirmPin: '1234', hasExistingPin: false }).ok,
    true
  );
  assert.equal(
    validatePinSetupInput({ newPin: '12', confirmPin: '12', hasExistingPin: false }).ok,
    false
  );
  assert.equal(
    validatePinSetupInput({ newPin: '1234', confirmPin: '4321', hasExistingPin: false }).ok,
    false
  );
  assert.equal(
    validatePinSetupInput({ newPin: '5678', confirmPin: '5678', hasExistingPin: true }).ok,
    false
  );
  assert.equal(
    validatePinSetupInput({
      newPin: '5678',
      confirmPin: '5678',
      hasExistingPin: true,
      currentPin: '1234',
    }).ok,
    true
  );
  assert.equal(
    validatePinSetupInput({
      newPin: '5678',
      confirmPin: '5678',
      hasExistingPin: true,
      masterPassword: 'MasterPassword1!',
    }).ok,
    true
  );
});

test('recordPinAttemptFailure locks out after 5 consecutive failures and resets after cooldown expires', () => {
  const start = 1_000_000;
  let state = emptyPinAttemptState();
  for (let i = 1; i < PROGRAMMER_PIN_MAX_ATTEMPTS; i++) {
    const step = recordPinAttemptFailure(state, start + i * 1000);
    state = step.nextState;
    assert.equal(step.justLocked, false);
    assert.equal(step.attemptsRemaining, PROGRAMMER_PIN_MAX_ATTEMPTS - i);
    assert.equal(evaluatePinCooldown(state, start + i * 1000).locked, false);
  }
  const locked = recordPinAttemptFailure(state, start + 5000);
  assert.equal(locked.justLocked, true);
  assert.equal(locked.attemptsRemaining, 0);
  assert.equal(evaluatePinCooldown(locked.nextState, start + 6000).locked, true);
  assert.equal(
    evaluatePinCooldown(locked.nextState, start + 5000 + PROGRAMMER_PIN_COOLDOWN_MS).locked,
    false
  );
  assert.equal(formatPinCooldownLabel(125), '2m 05s');
  assert.equal(formatPinCooldownLabel(42), '42s');
});

test('shouldAutoLockProgrammerArea only locks when PIN exists, not locked yet, and file picker is closed', () => {
  assert.equal(
    shouldAutoLockProgrammerArea({ hasQuickPin: false, isLocked: false, isFilePickerOpen: false }),
    false
  );
  assert.equal(
    shouldAutoLockProgrammerArea({ hasQuickPin: true, isLocked: true, isFilePickerOpen: false }),
    false
  );
  assert.equal(
    shouldAutoLockProgrammerArea({ hasQuickPin: true, isLocked: false, isFilePickerOpen: true }),
    false
  );
  assert.equal(
    shouldAutoLockProgrammerArea({ hasQuickPin: true, isLocked: false, isFilePickerOpen: false }),
    true
  );
});
