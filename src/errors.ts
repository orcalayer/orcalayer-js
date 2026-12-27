/** Errors thrown by the OrcaLayer client. Every one extends OrcaLayerError, so a single `instanceof` catches them all. */

const PRICING_URL = "https://orcalayer.com/pricing";

/** Base class. Thrown as is when the network fails or a request times out (see `cause`). */
export class OrcaLayerError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** A Premium method was called without an API key. No request was made. */
export class PremiumRequiredError extends OrcaLayerError {
  readonly endpoint: string;
  constructor(endpoint: string) {
    super(`'${endpoint}' is a Premium endpoint and requires an API key. Create one at ${PRICING_URL} and set ORCALAYER_API_KEY or pass new OrcaLayer({ apiKey }).`);
    this.endpoint = endpoint;
  }
}

/** The API key was rejected (HTTP 401 / 403). */
export class AuthenticationError extends OrcaLayerError {
  readonly statusCode: number;
  constructor(statusCode: number, detail = "", hint = "", hadKey = true) {
    super(`${hadKey ? `API key rejected (HTTP ${statusCode}).` : `This request needs a Premium API key (HTTP ${statusCode}).`}${detail ? ` Server said: ${detail.replace(/\.$/, "")}.` : ""}`
      + `${hadKey ? " Check your key at https://orcalayer.com/settings or get" : " Get"} one at ${PRICING_URL}.${hint ? ` ${hint}` : ""}`);
    this.statusCode = statusCode;
  }
}

/** The API refused the request (400, 404, 410, 422 ...), or its body is not JSON. The message has the server's words. */
export class APIError extends OrcaLayerError {
  readonly statusCode: number;
  readonly body: string;
  constructor(statusCode: number, body = "", note = "", said = "") {
    super(said ? `OrcaLayer API: ${said.slice(0, 400)} (HTTP ${statusCode})` : `Unexpected OrcaLayer API response (HTTP ${statusCode}).${note ? ` ${note}` : ""}${body ? ` Body: ${body.slice(0, 200)}` : ""}`);
    this.statusCode = statusCode;
    this.body = body;
  }
}

/** The wallet's numbers are still being computed (HTTP 202). Ask again after `retryAfter` seconds. */
export class WalletComputingError extends OrcaLayerError {
  /** seconds */
  readonly retryAfter: number;
  constructor(retryAfter: number) {
    super(`Wallet stats are still computing server-side; retry in ${Math.round(retryAfter)}s.`);
    this.retryAfter = retryAfter;
  }
}

/** Still over the rate limit after all retries, or a daily limit (HTTP 429). */
export class RateLimitError extends OrcaLayerError {
  /** seconds */
  readonly retryAfter: number;
  constructor(retryAfter: number, detail = "") {
    super(`Rate limit exceeded; retry after ${Math.round(retryAfter)}s.${detail ? ` Server said: ${detail}` : ""}`);
    this.retryAfter = retryAfter;
  }
}

/** An unexpected 5xx. */
export class ServerError extends OrcaLayerError {
  readonly statusCode: number;
  constructor(statusCode: number, detail = "") {
    super(`OrcaLayer API server error (HTTP ${statusCode}).${detail ? ` Body: ${detail.slice(0, 200)}` : ""}`);
    this.statusCode = statusCode;
  }
}
