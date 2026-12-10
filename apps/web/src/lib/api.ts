const API_BASE = "http://localhost:3001";

/** Any Zod schema (kept structural so the web app needn't depend on zod). */
export interface ResponseSchema<T> {
  safeParse(data: unknown): { success: true; data: T } | { success: false; error: { message: string } };
}

/** The server answered 2xx but the body didn't match the shared schema. */
class ResponseShapeError extends Error {
  constructor(
    public path: string,
    detail: string,
  ) {
    super(`Unexpected response from ${path}`);
    this.name = "ResponseShapeError";
    console.error(`${this.message}:`, detail);
  }
}

class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * The API sends `error` either as a string or as a flattened Zod error
 * ({ formErrors, fieldErrors }); turn either into a readable message.
 */
export function errorMessage(error: unknown, status: number): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object") {
    const { formErrors = [], fieldErrors = {} } = error as {
      formErrors?: string[];
      fieldErrors?: Record<string, string[] | undefined>;
    };
    if (formErrors[0]) return formErrors[0];
    for (const [field, messages] of Object.entries(fieldErrors)) {
      if (messages?.[0]) return `${field}: ${messages[0]}`;
    }
  }
  return `Request failed: ${status}`;
}

function getToken(): string | null {
  return localStorage.getItem("auth_token");
}

async function request<T>(
  path: string,
  schema: ResponseSchema<T>,
  options: RequestInit = {},
): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    // Only declare JSON when there is a body: Fastify rejects an empty body
    // labelled application/json, which broke every DELETE.
    ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
    ...((options.headers as Record<string, string>) ?? {}),
  };

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new ApiError(response.status, errorMessage(body.error, response.status));
  }

  const result = schema.safeParse(await response.json());
  if (!result.success) throw new ResponseShapeError(path, result.error.message);
  return result.data;
}

/** Every call names the shared schema its response must match. */
export const api = {
  get: <T>(path: string, schema: ResponseSchema<T>) => request(path, schema),

  post: <T>(path: string, schema: ResponseSchema<T>, body?: unknown) =>
    request(path, schema, {
      method: "POST",
      body: body ? JSON.stringify(body) : undefined,
    }),

  put: <T>(path: string, schema: ResponseSchema<T>, body?: unknown) =>
    request(path, schema, {
      method: "PUT",
      body: body ? JSON.stringify(body) : undefined,
    }),

  delete: <T>(path: string, schema: ResponseSchema<T>) =>
    request(path, schema, { method: "DELETE" }),
};

export { ApiError, ResponseShapeError };
