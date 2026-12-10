export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: Record<string, string>;

  constructor(options: {
    status: number;
    code: string;
    message: string;
    fields?: Record<string, string>;
  }) {
    super(options.message);
    this.name = "ApiError";
    this.status = options.status;
    this.code = options.code;
    this.fields = options.fields;
  }
}

export interface RequestOptions extends Omit<RequestInit, "body"> {
  /** Serialized as JSON when present. */
  body?: unknown;
}

interface ErrorEnvelope {
  error: { code: string; message: string; fields?: unknown };
}

function isErrorEnvelope(value: unknown): value is ErrorEnvelope {
  if (typeof value !== "object" || value === null || !("error" in value)) return false;
  const error = value.error;
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string" &&
    "message" in error &&
    typeof error.message === "string"
  );
}

function toFields(value: unknown): Record<string, string> | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const fields: Record<string, string> = {};
  for (const [key, message] of Object.entries(value)) {
    if (typeof message === "string") fields[key] = message;
  }
  return fields;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, headers: initHeaders, ...init } = options;
  const headers = new Headers(initHeaders);
  let serializedBody: string | undefined;
  if (body !== undefined) {
    serializedBody = JSON.stringify(body);
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers,
      body: serializedBody,
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError({ status: 0, code: "network_error", message: "Can't reach the server." });
  }

  if (response.ok && response.status === 204) {
    // No body to parse. Callers that use request<void> expect undefined.
    return undefined as T;
  }

  const payload = await readJson(response);

  if (!response.ok) {
    if (isErrorEnvelope(payload)) {
      throw new ApiError({
        status: response.status,
        code: payload.error.code,
        message: payload.error.message,
        fields: toFields(payload.error.fields),
      });
    }
    throw new ApiError({
      status: response.status,
      code: "unknown_error",
      message: "Something went wrong. Please try again.",
    });
  }

  if (payload === undefined) {
    throw new ApiError({
      status: response.status,
      code: "unknown_error",
      message: "Something went wrong. Please try again.",
    });
  }
  return payload as T;
}
