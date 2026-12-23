const MARK_KEY = 'coachdesk-cierre-pendiente';
const MARK_VALUE = 'si';

export interface ExitMark {
  isSet: () => boolean;
  set: () => boolean;
  clear: () => boolean;
}

export function createExitMark(getStorage: () => Storage = () => localStorage): ExitMark {
  const attempt = (work: (storage: Storage) => boolean): boolean => {
    try {
      return work(getStorage());
    } catch (error) {
      if (error instanceof DOMException) return false;
      throw error;
    }
  };
  return {
    isSet: () => attempt((storage) => storage.getItem(MARK_KEY) !== null),
    set: () =>
      attempt((storage) => {
        storage.setItem(MARK_KEY, MARK_VALUE);
        return true;
      }),
    clear: () =>
      attempt((storage) => {
        storage.removeItem(MARK_KEY);
        return true;
      }),
  };
}
