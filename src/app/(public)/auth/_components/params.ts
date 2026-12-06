const SAFE_INVITE_REGEX = /^[A-Za-z0-9_-]{1,256}$/;

export type PageSearchParams = Promise<
  Record<string, string | string[] | undefined>
>;

export function readSearchParam(
  params: Record<string, string | string[] | undefined>,
  key: string,
): string | undefined {
  const value = params[key];
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    return value[0];
  }
  return undefined;
}

export function sanitizeInviteToken(raw: string | undefined): string | undefined {
  if (!raw) {
    return undefined;
  }
  const trimmed = raw.trim();
  return SAFE_INVITE_REGEX.test(trimmed) ? trimmed : undefined;
}

export function buildAuthQueryString(options: {
  invite?: string;
  next?: string;
  email?: string;
}): string {
  const params = new URLSearchParams();
  if (options.invite) {
    params.set("invite", options.invite);
  }
  if (options.next) {
    params.set("next", options.next);
  }
  if (options.email) {
    params.set("email", options.email);
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}
