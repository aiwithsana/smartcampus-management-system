export const PROGRAMMER_PIN_LENGTH = 4;
export const PROGRAMMER_PIN_MAX_ATTEMPTS = 5;
export const PROGRAMMER_PIN_COOLDOWN_MS = 5 * 60_000;

export interface PinAttemptState {
  failedCount: number;
  lockedUntil: number;
  lastFailedAt?: number;
}

export interface PinCooldownEvaluation {
  locked: boolean;
  remainingMs: number;
  remainingSeconds: number;
  attemptsRemaining: number;
}

export interface PinSetupValidationResult {
  ok: boolean;
  error?: string;
}

export function normalizePinInput(raw: string): string {
  return String(raw || '').replace(/\D/g, '').slice(0, PROGRAMMER_PIN_LENGTH);
}

export function isValidFourDigitPin(pin: string): boolean {
  return /^\d{4}$/.test(String(pin || ''));
}

export function validatePinSetupInput(params: {
  newPin: string;
  confirmPin: string;
  hasExistingPin: boolean;
  currentPin?: string;
  masterPassword?: string;
}): PinSetupValidationResult {
  if (!isValidFourDigitPin(params.newPin)) {
    return { ok: false, error: 'PIN must be exactly 4 numeric digits (0–9).' };
  }
  if (params.newPin !== params.confirmPin) {
    return { ok: false, error: 'New 4-digit PIN and Confirm PIN do not match.' };
  }
  if (params.hasExistingPin) {
    const hasCurrentPin = Boolean((params.currentPin || '').trim());
    const hasMasterPw = Boolean((params.masterPassword || '').trim());
    if (!hasCurrentPin && !hasMasterPw) {
      return {
        ok: false,
        error: 'Enter your current 4-digit PIN (or Programmer Master Password to reset it).',
      };
    }
    if (hasCurrentPin && !isValidFourDigitPin(params.currentPin || '')) {
      return { ok: false, error: 'Current PIN must be exactly 4 numeric digits.' };
    }
  }
  return { ok: true };
}

export function emptyPinAttemptState(): PinAttemptState {
  return { failedCount: 0, lockedUntil: 0 };
}

export function evaluatePinCooldown(
  state: PinAttemptState | undefined,
  nowMs: number = Date.now()
): PinCooldownEvaluation {
  const safeFailed = Math.max(0, Number(state?.failedCount) || 0);
  const lockedUntil = Math.max(0, Number(state?.lockedUntil) || 0);
  if (lockedUntil > nowMs) {
    const remainingMs = lockedUntil - nowMs;
    return {
      locked: true,
      remainingMs,
      remainingSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
      attemptsRemaining: 0,
    };
  }
  return {
    locked: false,
    remainingMs: 0,
    remainingSeconds: 0,
    attemptsRemaining: Math.max(0, PROGRAMMER_PIN_MAX_ATTEMPTS - (safeFailed >= PROGRAMMER_PIN_MAX_ATTEMPTS ? 0 : safeFailed)),
  };
}

export function recordPinAttemptFailure(
  state: PinAttemptState | undefined,
  nowMs: number = Date.now()
): { nextState: PinAttemptState; justLocked: boolean; attemptsRemaining: number; lockedUntil: number } {
  const prevLockedUntil = Math.max(0, Number(state?.lockedUntil) || 0);
  const baseFailed =
    prevLockedUntil > 0 && prevLockedUntil <= nowMs
      ? 0
      : Math.max(0, Number(state?.failedCount) || 0);
  const nextFailed = baseFailed + 1;
  if (nextFailed >= PROGRAMMER_PIN_MAX_ATTEMPTS) {
    const lockedUntil = nowMs + PROGRAMMER_PIN_COOLDOWN_MS;
    return {
      nextState: {
        failedCount: 0,
        lockedUntil,
        lastFailedAt: nowMs,
      },
      justLocked: true,
      attemptsRemaining: 0,
      lockedUntil,
    };
  }
  return {
    nextState: {
      failedCount: nextFailed,
      lockedUntil: 0,
      lastFailedAt: nowMs,
    },
    justLocked: false,
    attemptsRemaining: PROGRAMMER_PIN_MAX_ATTEMPTS - nextFailed,
    lockedUntil: 0,
  };
}

export function shouldAutoLockProgrammerArea(params: {
  hasQuickPin: boolean;
  isLocked: boolean;
  isFilePickerOpen: boolean;
}): boolean {
  if (!params.hasQuickPin) return false;
  if (params.isLocked) return false;
  if (params.isFilePickerOpen) return false;
  return true;
}

export function formatPinCooldownLabel(remainingSeconds: number): string {
  const sec = Math.max(0, Math.floor(remainingSeconds));
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  if (mins > 0) {
    return `${mins}m ${String(rem).padStart(2, '0')}s`;
  }
  return `${rem}s`;
}
