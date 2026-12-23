const CODE_FRAGMENT = /^#codigo=(.*)$/;

export function invitationFromHash(hash: string): string | null {
  const raw = CODE_FRAGMENT.exec(hash)?.[1];
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch (error) {
    if (error instanceof URIError) return raw;
    throw error;
  }
}

export function takeInvitationFromAddress(): string | null {
  const code = invitationFromHash(window.location.hash);
  if (code !== null || window.location.pathname !== '/') {
    const hash = code === null ? window.location.hash : '';
    window.history.replaceState(null, '', `/${hash}`);
  }
  return code;
}
