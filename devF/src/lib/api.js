const CONFIGURED_API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, '');
let resolvedApiBase = null;

const COMPANY_ID_KEY = 'constructly_company_id';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

export class ApiError extends Error {
  constructor({ status, code, message, fields = {} }) {
    super(message || 'An unexpected API error occurred.');
    this.name = 'ApiError';
    this.status = status;
    this.code = code || 'UNKNOWN_ERROR';
    this.fields = fields;
  }
}

export function getCompanyId() {
  return localStorage.getItem(COMPANY_ID_KEY);
}

export function setCompanyId(companyId) {
  if (companyId) {
    localStorage.setItem(COMPANY_ID_KEY, String(companyId));
  }
}

export function clearCompanyId() {
  localStorage.removeItem(COMPANY_ID_KEY);
}

export function generateIdempotencyKey() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function isLocalBrowserContext() {
  if (typeof window === 'undefined' || !window.location) return false;
  if (window.location.protocol === 'file:') return true;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

function getCandidateApiBases() {
  const candidates = [];
  const add = (base) => {
    if (typeof base !== 'string') return;
    const normalized = base.replace(/\/+$/, '');
    if (normalized && !candidates.includes(normalized)) {
      candidates.push(normalized);
    }
  };

  if (resolvedApiBase) {
    add(resolvedApiBase);
  }
  add(CONFIGURED_API_BASE);

  if (isLocalBrowserContext()) {
    if (window.location.protocol !== 'file:') {
      add('/api');
    }
    add('http://127.0.0.1:8000');
    add('http://localhost:8000');
  }

  return candidates;
}

function buildTargetUrl(base, path) {
  let normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (base.endsWith('/api') && (normalizedPath === '/api' || normalizedPath.startsWith('/api/'))) {
    normalizedPath = normalizedPath.slice(4) || '/';
  }
  return `${base}${normalizedPath}`;
}

async function parseErrorResponse(res) {
  try {
    const body = await res.json();
    if (body?.error) {
      return new ApiError({
        status: res.status,
        code: body.error.code || `HTTP_${res.status}`,
        message: body.error.message || res.statusText,
        fields: body.error.fields || {},
      });
    }
    if (typeof body?.detail === 'string') {
      return new ApiError({
        status: res.status,
        code: `HTTP_${res.status}`,
        message: body.detail,
      });
    }
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      const fields = {};
      const parts = [];
      for (const [k, v] of Object.entries(body)) {
        const msg = Array.isArray(v) ? v.join(' ') : String(v);
        fields[k] = msg;
        parts.push(`${k}: ${msg}`);
      }
      if (parts.length > 0) {
        return new ApiError({
          status: res.status,
          code: `HTTP_${res.status}`,
          message: parts.join(' | '),
          fields,
        });
      }
    }
    return new ApiError({
      status: res.status,
      code: `HTTP_${res.status}`,
      message: body?.message || res.statusText || 'Request failed',
    });
  } catch {
    return new ApiError({
      status: res.status,
      code: `HTTP_${res.status}`,
      message: res.statusText || 'Request failed',
    });
  }
}

async function executeAttempt(base, normalizedPath, fetchOptions) {
  const targetUrl = buildTargetUrl(base, normalizedPath);
  let response;
  try {
    response = await fetch(targetUrl, fetchOptions);
  } catch (networkErr) {
    if (networkErr?.name === 'AbortError') {
      throw networkErr;
    }
    const rawMsg = networkErr?.message || '';
    return {
      ok: false,
      retryable: true,
      error: new ApiError({
        status: 0,
        code: 'BACKEND_UNREACHABLE',
        message: `Serveur API inaccessible (${targetUrl}): ${rawMsg || 'échec réseau'}.`,
      }),
    };
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();

  // Relative /api hitting a static server without proxy returns HTML or non-JSON 404.
  if (
    base.startsWith('/') &&
    (contentType.includes('text/html') || (response.status === 404 && !contentType.includes('application/json')))
  ) {
    return {
      ok: false,
      retryable: true,
      error: new ApiError({
        status: response.status,
        code: 'PROXY_UNAVAILABLE',
        message: `Proxy /api indisponible sur ${targetUrl} (réponse ${response.status}).`,
      }),
    };
  }

  // Proxy gateway errors (e.g. Vite proxy returning 502 when Django is down or on another loopback host)
  if ([502, 503, 504].includes(response.status)) {
    const parsed = await parseErrorResponse(response);
    return {
      ok: false,
      retryable: true,
      error: new ApiError({
        status: response.status,
        code: parsed.code === `HTTP_${response.status}` ? 'BACKEND_UNREACHABLE' : parsed.code,
        message: parsed.message,
        fields: parsed.fields,
      }),
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      retryable: false,
      error: await parseErrorResponse(response),
    };
  }

  if (response.status === 204) {
    return { ok: true, data: null };
  }

  if (contentType.includes('application/json')) {
    return { ok: true, data: await response.json() };
  }
  return { ok: true, data: await response.text() };
}

export async function apiRequest(path, options = {}) {
  const {
    method = 'GET',
    body,
    headers = {},
    idempotencyKey,
    signal,
  } = options;

  const upperMethod = method.toUpperCase();
  const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(upperMethod);

  const requestHeaders = {
    Accept: 'application/json',
    ...headers,
  };

  if (body !== undefined && !(body instanceof FormData)) {
    requestHeaders['Content-Type'] = 'application/json';
  }

  const storedCompanyId = getCompanyId();
  const hasExplicitCompanyHeader = Boolean(requestHeaders['X-Company-Id']);
  if (storedCompanyId && !hasExplicitCompanyHeader) {
    requestHeaders['X-Company-Id'] = storedCompanyId;
  }

  if (isMutation && !requestHeaders['Idempotency-Key']) {
    requestHeaders['Idempotency-Key'] = idempotencyKey || generateIdempotencyKey();
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const serializedBody =
    body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body);

  const candidates = getCandidateApiBases();
  let lastError = null;

  for (const base of candidates) {
    const fetchOptions = {
      method: upperMethod,
      headers: requestHeaders,
      body: serializedBody,
      signal,
    };

    let result = await executeAttempt(base, normalizedPath, fetchOptions);

    // Recover automatically if localStorage holds a deleted/stale company UUID.
    if (
      !result.ok &&
      !result.retryable &&
      result.error?.status === 404 &&
      !hasExplicitCompanyHeader &&
      storedCompanyId &&
      /company not found/i.test(result.error?.message || '')
    ) {
      clearCompanyId();
      const retryHeaders = { ...requestHeaders };
      delete retryHeaders['X-Company-Id'];
      result = await executeAttempt(base, normalizedPath, {
        ...fetchOptions,
        headers: retryHeaders,
      });
    }

    if (result.ok) {
      resolvedApiBase = base;
      return result.data;
    }

    if (!result.retryable) {
      resolvedApiBase = base;
      throw result.error;
    }

    lastError = result.error;
  }

  resolvedApiBase = null;
  throw new ApiError({
    status: lastError?.status || 0,
    code: 'BACKEND_UNREACHABLE',
    message:
      'Serveur API Django inaccessible. Démarrez le projet avec "./dev.sh" ou lancez le backend avec ".venv/bin/python src/manage.py runserver 127.0.0.1:8000".',
  });
}

export function unwrapList(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.results)) return payload.results;
  return [];
}

export async function downloadBlob(path, { method = 'POST', body } = {}) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const headers = { Accept: 'application/pdf, application/json' };
  const storedCompanyId = getCompanyId();
  if (storedCompanyId) headers['X-Company-Id'] = storedCompanyId;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const candidates = getCandidateApiBases();
  for (const base of candidates) {
    const targetUrl = buildTargetUrl(base, normalizedPath);
    try {
      const res = await fetch(targetUrl, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (base.startsWith('/') && (ct.includes('text/html') || (res.status === 404 && !ct.includes('application/pdf')))) {
        continue;
      }
      if (!res.ok) {
        throw await parseErrorResponse(res);
      }
      return await res.blob();
    } catch (err) {
      if (err instanceof ApiError) throw err;
    }
  }
  throw new ApiError({ status: 0, code: 'BACKEND_UNREACHABLE', message: 'Impossible de télécharger le PDF.' });
}

export const api = {
  get: (path, options) => apiRequest(path, { ...options, method: 'GET' }),
  post: (path, body, options) => apiRequest(path, { ...options, method: 'POST', body }),
  put: (path, body, options) => apiRequest(path, { ...options, method: 'PUT', body }),
  patch: (path, body, options) => apiRequest(path, { ...options, method: 'PATCH', body }),
  delete: (path, options) => apiRequest(path, { ...options, method: 'DELETE' }),
  downloadBlob,
};
