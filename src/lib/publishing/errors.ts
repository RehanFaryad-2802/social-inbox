export class PublishingError extends Error {
  constructor(
    readonly message: string,
    readonly details: string,
    readonly reconnect = false,
    readonly externalId?: string,
    readonly externalUrl?: string,
    readonly tokenExpired = false,
  ) {
    super(message);
    this.name = "PublishingError";
  }
}

export function sanitizePublishingDetails(value: string, secrets: string[] = []) {
  let safe = value;
  for (const secret of secrets) {
    if (secret) safe = safe.replaceAll(secret, "[redacted]");
  }
  return safe
    .replace(/https?:\/\/\S+/gi, "[URL redacted]")
    .replace(/\b(?:ya29|EAAB)[A-Za-z0-9._-]{12,}\b/g, "[token redacted]")
    .slice(0, 3000);
}

export async function readProviderError(response: Response, secrets: string[] = []) {
  const body = await response.text();
  let parsed: unknown;
  try {
    parsed = body ? JSON.parse(body) : {};
  } catch {
    parsed = { message: `Provider returned HTTP ${response.status}.` };
  }
  const value = parsed && typeof parsed === "object"
    ? parsed as Record<string, unknown>
    : {};
  const nested = value.error && typeof value.error === "object"
    ? value.error as Record<string, unknown>
    : value;
  const errors = Array.isArray(nested.errors) ? nested.errors : [];
  const firstError = errors[0] && typeof errors[0] === "object"
    ? errors[0] as Record<string, unknown>
    : {};
  const reason = typeof firstError.reason === "string"
    ? firstError.reason
    : typeof nested.code === "string"
      ? nested.code
      : typeof nested.code === "number"
        ? String(nested.code)
        : "";
  const message = typeof nested.message === "string"
    ? nested.message
    : `Provider returned HTTP ${response.status}.`;
  const rawDetails = JSON.stringify({ status: response.status, reason, message });
  return {
    reason: reason.toLowerCase(),
    message: sanitizePublishingDetails(message, secrets),
    details: sanitizePublishingDetails(rawDetails, secrets),
    status: response.status,
  };
}
