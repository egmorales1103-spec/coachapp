export const DEBUGGING_SWITCHES = [
  'remote-debugging-port',
  'remote-debugging-pipe',
  'gpu-launcher',
  'renderer-cmd-prefix',
  'utility-cmd-prefix',
  'browser-subprocess-path',
  'no-sandbox',
] as const;

const SWITCH_PATTERN = new RegExp(`^(?:--|-|/)(?:${DEBUGGING_SWITCHES.join('|')})(?:=|$)`, 'i');

export interface Launch {
  isPackaged: boolean;
  argv: readonly string[];
  hasSwitch: (name: string) => boolean;
}

export function isDebuggingLaunch({ isPackaged, argv, hasSwitch }: Launch): boolean {
  if (!isPackaged) return false;
  return (
    DEBUGGING_SWITCHES.some((name) => hasSwitch(name)) ||
    argv.some((argument) => SWITCH_PATTERN.test(argument.trim()))
  );
}
