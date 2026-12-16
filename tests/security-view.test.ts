import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CHOSEN_KEY_FILE_UNREAD_MESSAGE,
  chooseKeyFileMessage,
  gateLoadFrom,
  LOSS_WARNING,
  screenFor,
  secondsLeft,
  UNREACHABLE_MESSAGE,
  unlockFailureFrom,
  waitMessage,
  withTimeLimit,
} from '../src/renderer/src/security/security-view';
import { fail, ok } from '../src/shared/result';
import { fixedSecurityError } from '../src/shared/security';

const errorsOf = (code: string, message = 'mensaje del canal') => {
  const result = fail(code, message);
  return result.ok ? [] : result.errors;
};

afterEach(() => {
  vi.useRealTimers();
});

describe('pantalla según el estado', () => {
  it('solo desbloqueada o con datos ficticios entra a la app', () => {
    expect(screenFor('unlocked')).toBe('app');
    expect(screenFor('fictitious')).toBe('app');
    expect(screenFor('unlock')).toBe('unlock');
    expect(screenFor('missing-key-file')).toBe('missing-key-file');
    expect(screenFor('create')).toBe('pending-creation');
    expect(screenFor('protect-existing')).toBe('pending-creation');
  });

  it('un estado que no se pudo leer queda como fallo con el mensaje del canal', () => {
    expect(gateLoadFrom(ok({ status: 'unlock', waitSeconds: 12 }))).toEqual({
      status: 'loaded',
      state: { status: 'unlock', waitSeconds: 12 },
    });
    expect(gateLoadFrom(fail('startup-failed', 'No se pudo leer la carpeta.'))).toEqual({
      status: 'failed',
      message: 'No se pudo leer la carpeta.',
    });
    expect(gateLoadFrom({ ok: false, errors: [] })).toEqual({
      status: 'failed',
      message: UNREACHABLE_MESSAGE,
    });
  });

  it('el aviso de pérdida nombra la contraseña, el código y a Master Solution', () => {
    expect(LOSS_WARNING).toContain('contraseña y el código');
    expect(LOSS_WARNING).toContain('tampoco Master Solution');
  });
});

describe('fallos al desbloquear', () => {
  it('con contraseña incorrecta vacía el campo y muestra el mensaje del canal', () => {
    expect(unlockFailureFrom(errorsOf('wrong-password'))).toEqual({
      message: 'mensaje del canal',
      clearsPassword: true,
      isRetryable: false,
      isKeyFileGone: false,
      isOnlyWait: false,
    });
  });

  it('con demasiados intentos deja que hable la cuenta regresiva', () => {
    const { code, message } = fixedSecurityError('too-many-attempts', 30);

    expect(unlockFailureFrom(errorsOf(code, message))).toMatchObject({
      isOnlyWait: true,
      clearsPassword: true,
    });
  });

  it.each([
    'encryption-not-enough-space',
    'encryption-failed',
    'key-derivation-failed',
    'key-file-unreadable',
    'key-file-write-failed',
  ])('%s se puede reintentar sin volver a escribir', (code) => {
    expect(unlockFailureFrom(errorsOf(code))).toMatchObject({
      isRetryable: true,
      clearsPassword: false,
    });
  });

  it.each(['key-file-damaged', 'key-file-unsupported-version', 'startup-failed'])(
    '%s se muestra tal cual, sin ofrecer reintento',
    (code) => {
      expect(unlockFailureFrom(errorsOf(code))).toMatchObject({
        message: 'mensaje del canal',
        isRetryable: false,
        isKeyFileGone: false,
      });
    },
  );

  it('al desbloquear, el archivo elegido que ya no está devuelve a buscarlo', () => {
    expect(unlockFailureFrom(errorsOf('key-file-not-chosen')).isKeyFileGone).toBe(true);
  });
});

describe('buscar el archivo de clave', () => {
  it('cancelar el diálogo no muestra error', () => {
    expect(chooseKeyFileMessage(errorsOf('key-file-not-chosen'))).toBeNull();
  });

  it('un archivo elegido que desaparece o está dañado sí se dice', () => {
    expect(chooseKeyFileMessage(errorsOf('wrong-state'))).toBe(CHOSEN_KEY_FILE_UNREAD_MESSAGE);
    expect(chooseKeyFileMessage(errorsOf('key-file-damaged'))).toBe('mensaje del canal');
  });
});

describe('cuenta regresiva', () => {
  it('redondea hacia arriba y no baja de cero', () => {
    expect(secondsLeft(30_000, 0)).toBe(30);
    expect(secondsLeft(30_000, 29_001)).toBe(1);
    expect(secondsLeft(30_000, 30_000)).toBe(0);
    expect(secondsLeft(30_000, 90_000)).toBe(0);
  });

  it('usa singular en el último segundo', () => {
    expect(waitMessage(30)).toContain('Faltan 30 segundos');
    expect(waitMessage(1)).toContain('Falta 1 segundo ');
  });
});

describe('límite de espera de un canal', () => {
  it('entrega la respuesta que llega a tiempo', async () => {
    await expect(withTimeLimit(Promise.resolve('listo'), 1000)).resolves.toBe('listo');
  });

  it('propaga el rechazo del canal', async () => {
    await expect(withTimeLimit(Promise.reject(new Error('sin canal')), 1000)).rejects.toThrow(
      'sin canal',
    );
  });

  it('rechaza si el canal nunca responde', async () => {
    vi.useFakeTimers();
    const outcome = expect(withTimeLimit(new Promise(() => {}), 1000)).rejects.toThrow(
      UNREACHABLE_MESSAGE,
    );

    await vi.advanceTimersByTimeAsync(1000);

    await outcome;
  });
});
