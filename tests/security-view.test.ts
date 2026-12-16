import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CHOSEN_KEY_FILE_UNREAD_MESSAGE,
  chooseKeyFileMessage,
  codeFeedbackFrom,
  gateLoadFrom,
  LOSS_WARNING,
  NOTHING_SAVED,
  passwordProblemFrom,
  readStatusFrom,
  saveLockAfter,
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
    expect(screenFor('create')).toBe('create');
    expect(screenFor('protect-existing')).toBe('create');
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

describe('contraseña nueva', () => {
  it('acepta una contraseña válida repetida igual', () => {
    expect(passwordProblemFrom('gimnasio-2026', 'gimnasio-2026')).toBeNull();
  });

  it('con 9 caracteres señala el primer campo con la regla', () => {
    expect(passwordProblemFrom('123456789', '123456789')).toEqual({
      field: 'password',
      message: 'La contraseña debe tener al menos 10 caracteres.',
    });
  });

  it('con repetición distinta señala el segundo campo', () => {
    expect(passwordProblemFrom('gimnasio-2026', 'gimnasio-2027')).toEqual({
      field: 'passwordRepeat',
      message: 'Las dos contraseñas no coinciden.',
    });
  });
});

describe('código reescrito', () => {
  const shown = 'ABCD-EFGH-JK01-MNPQ-RSTV';

  it.each([shown, 'abcdefghjkolmnpqrstv', 'ABCD EFGH JKOI MNPQ RSTV'])('acepta %s', (typed) => {
    expect(codeFeedbackFrom(typed, shown)).toMatchObject({ isMatch: true, error: null });
  });

  it('dice qué grupo está mal sin mostrar el correcto', () => {
    const feedback = codeFeedbackFrom('ABCD-EFGX-JK01-MNPQ-RSTV', shown);

    expect(feedback).toEqual({
      isMatch: false,
      hint: null,
      error: 'El grupo 2 no coincide. Revisalo en tu papel.',
    });
    expect(feedback.error).not.toContain('EFGH');
  });

  it('nombra todos los grupos equivocados, también con caracteres que no existen', () => {
    expect(codeFeedbackFrom('UUUU-EFGH-JK01-MNPQ-AAAA', shown).error).toContain(
      'Los grupos 1 y 5 no coinciden',
    );
  });

  it('incompleto no coincide y cuenta lo escrito', () => {
    expect(codeFeedbackFrom('ABCD-EF', shown)).toEqual({
      isMatch: false,
      hint: 'Llevás 6 de 20.',
      error: null,
    });
  });

  it('con caracteres de más no coincide', () => {
    expect(codeFeedbackFrom(`${shown}A`, shown)).toMatchObject({ isMatch: false });
    expect(codeFeedbackFrom(`${shown}A`, shown).error).toContain('Sobran caracteres');
  });
});

describe('qué se puede cambiar después de un guardado fallido', () => {
  const locked = { isLocked: true, isKeySaved: false };
  const saved = { isLocked: true, isKeySaved: true };

  it.each([
    ['create', 'create'],
    ['create', 'protect-existing'],
    ['create', 'unlock'],
    ['recovery', 'unlock'],
  ] as const)('sin respuesta, %s queda bloqueado aunque el estado sea %s', (flow, status) => {
    expect(saveLockAfter(NOTHING_SAVED, { flow, isAnswered: false, status }).isLocked).toBe(true);
  });

  it.each(['create', 'recovery'] as const)(
    'si no se puede leer el estado, %s queda bloqueado sin afirmar que se guardó',
    (flow) => {
      expect(saveLockAfter(NOTHING_SAVED, { flow, isAnswered: true, status: null })).toEqual(
        locked,
      );
    },
  );

  it('un estado ilegible no olvida que ya se había guardado', () => {
    expect(saveLockAfter(saved, { flow: 'create', isAnswered: false, status: null })).toEqual(
      saved,
    );
  });

  it('al crear, si ya existe el archivo de clave quedó guardado y no se cambia', () => {
    expect(
      saveLockAfter(NOTHING_SAVED, { flow: 'create', isAnswered: true, status: 'unlock' }),
    ).toEqual(saved);
  });

  it.each([
    ['create', 'create'],
    ['create', 'protect-existing'],
    ['recovery', 'unlock'],
  ] as const)('con respuesta de fallo, %s en estado %s deja corregir', (flow, status) => {
    expect(saveLockAfter(locked, { flow, isAnswered: true, status })).toEqual(NOTHING_SAVED);
  });
});

describe('leer el estado después de un fallo', () => {
  it('entrega el estado del canal', async () => {
    await expect(
      readStatusFrom(() => Promise.resolve(ok({ status: 'unlocked', waitSeconds: 0 }))),
    ).resolves.toBe('unlocked');
  });

  it('un rechazo, un fallo o el silencio quedan como estado desconocido', async () => {
    vi.useFakeTimers();
    await expect(readStatusFrom(() => Promise.reject(new Error('caido')))).resolves.toBeNull();
    await expect(
      readStatusFrom(() => Promise.resolve(fail('startup-failed', 'No se pudo leer.'))),
    ).resolves.toBeNull();
    const silent = expect(readStatusFrom(() => new Promise(() => {}))).resolves.toBeNull();

    await vi.advanceTimersByTimeAsync(10_000);

    await silent;
  });
});
