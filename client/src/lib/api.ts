import { connectionErrorMessage, DEV_API_ORIGIN, DEV_API_PORT, resolveApiBaseUrl } from './apiBaseUrl';

type RequestOptions = Omit<RequestInit, 'body'> & {
  body?: unknown;
  token?: string | null;
  responseType?: 'blob';
};

type RefreshResponse = {
  access_token: string;
};

type RefreshResult = {
  token: string | null;
  sessionCleared: boolean;
};

export class ApiError extends Error {
  status: number;
  payload: unknown;

  constructor(status: number, message: string, payload: unknown, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

const CONNECTION_ERROR = connectionErrorMessage();

const STATUS_MESSAGES: Record<number, string> = {
  401: 'Phiên đăng nhập hết hạn hoặc chưa đăng nhập. Vui lòng đăng nhập lại.',
  403: 'Bạn không có quyền thực hiện thao tác này.',
  404: 'Không tìm thấy yêu cầu này trên hệ thống.',
  502: 'Hệ thống tạm thời không phản hồi. Vui lòng thử lại.',
  503: 'Hệ thống tạm thời không khả dụng. Vui lòng thử lại.',
  504: 'Hệ thống phản hồi quá thời gian chờ. Vui lòng thử lại.',
};

export const API_BASE_URL = resolveApiBaseUrl();

const ACCESS_TOKEN_KEY = 'eco_access_token';
const REFRESH_TOKEN_KEY = 'eco_refresh_token';
const USER_PROFILE_KEY = 'eco_user_profile';
const ACTIVE_HUBS_PATH = '/hubs/active';
const ACTIVE_HUBS_CACHE_TTL_MS = 5 * 60 * 1000;
const DIRECTORY_CACHE_TTL_MS = 60 * 1000;

let refreshPromise: Promise<RefreshResult> | null = null;
const responseCache = new Map<string, { expiresAt: number; payload: unknown }>();
const pendingCachedRequests = new Map<string, Promise<unknown>>();
let cacheGeneration = 0;

const clearResponseCache = () => {
  cacheGeneration++;
  responseCache.clear();
  pendingCachedRequests.clear();
};

const redirectToLogin = () => {
  if (typeof window === 'undefined') return;
  if (window.location.pathname === '/login') return;

  const returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const loginUrl = new URL('/login', window.location.origin);
  loginUrl.searchParams.set('redirect', returnTo);
  window.location.replace(`${loginUrl.pathname}${loginUrl.search}`);
};

const dispatchAuthCleared = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('eco-auth-cleared'));
  }
};

/** Storage đang giữ refresh token (ưu tiên), tránh ghi nhầm local/session. */
const getAuthStorage = (): Storage | null => {
  if (typeof window === 'undefined') return null;
  if (sessionStorage.getItem(REFRESH_TOKEN_KEY)) return sessionStorage;
  if (localStorage.getItem(REFRESH_TOKEN_KEY)) return localStorage;
  if (sessionStorage.getItem(ACCESS_TOKEN_KEY)) return sessionStorage;
  if (localStorage.getItem(ACCESS_TOKEN_KEY)) return localStorage;
  return null;
};

export const hasAuthSession = () => Boolean(getStoredAccessToken() || getStoredRefreshToken());

const getStoredAccessToken = () => {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(ACCESS_TOKEN_KEY) || sessionStorage.getItem(ACCESS_TOKEN_KEY);
};

const getStoredRefreshToken = () => {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(REFRESH_TOKEN_KEY) || sessionStorage.getItem(REFRESH_TOKEN_KEY);
};

export const clearAuthSession = () => {
  if (typeof window === 'undefined') return;
  [localStorage, sessionStorage].forEach((storage) => {
    storage.removeItem(ACCESS_TOKEN_KEY);
    storage.removeItem(REFRESH_TOKEN_KEY);
    storage.removeItem(USER_PROFILE_KEY);
  });
  clearResponseCache();
  dispatchAuthCleared();
};

const getErrorMessage = (payload: unknown, fallback: string) => {
  if (payload && typeof payload === 'object' && 'message' in payload) {
    const message = (payload as { message: unknown }).message;
    if (Array.isArray(message)) return message.join(', ');
    if (typeof message === 'string' && message.trim()) return message;
  }

  return fallback;
};

async function readResponsePayload(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text.trim()) return null;

  try {
    return JSON.parse(text) as unknown;
  } catch {
    const trimmed = text.trimStart();
    if (trimmed.startsWith('<!') || trimmed.startsWith('<html')) {
      const status = response.ok ? 502 : response.status;
      const message = import.meta.env.DEV
        ? `API trả về HTML thay vì JSON. Kiểm tra server ở ${DEV_API_ORIGIN}/api/v1/health và URL API hiện tại: ${API_BASE_URL}.`
        : STATUS_MESSAGES[status] ?? 'Hệ thống trả về phản hồi không hợp lệ. Vui lòng thử lại.';
      throw new ApiError(status, message, null);
    }
    const plain = enrichPlainTextApiError(response.status, text);
    return { message: plain ?? text.slice(0, 280) };
  }
}

function enrichPlainTextApiError(status: number, text: string): string | null {
  const trimmed = text.trim();
  if (!/^Cannot (GET|POST|PUT|PATCH|DELETE)\s/i.test(trimmed)) return null;
  if (status === 404 && import.meta.env.DEV) {
    return (
      `${trimmed} — Request không tới NestJS hoặc route chưa có. ` +
      'Kiểm tra: (1) cd server && pnpm dev, log có Mapped .../vendors/active; ' +
      `(2) mở ${DEV_API_ORIGIN}/api/v1/health phải trả JSON ok:true; ` +
      `(3) client chạy pnpm dev cổng 6060 (proxy /api → ${DEV_API_PORT}).`
    );
  }
  return STATUS_MESSAGES[status] ?? trimmed;
}

const normalizeRequestPath = (path: string) => (path.startsWith('/') ? path : `/${path}`);
const copyResponsePayload = <T>(payload: T): T => {
  if (payload === null || typeof payload !== 'object') return payload;
  return typeof structuredClone === 'function' ? structuredClone(payload) : JSON.parse(JSON.stringify(payload)) as T;
};

const getCacheTtl = (requestPath: string, options: RequestOptions) => {
  const method = String(options.method || 'GET').toUpperCase();
  if (method !== 'GET') return 0;
  const pathname = requestPath.split('?')[0];
  if (pathname === ACTIVE_HUBS_PATH) return ACTIVE_HUBS_CACHE_TTL_MS;
  if (pathname === '/vendors/active' || pathname === '/routes/active') return DIRECTORY_CACHE_TTL_MS;
  return 0;
};

const invalidateRelatedCache = (options: RequestOptions) => {
  const method = String(options.method || 'GET').toUpperCase();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) clearResponseCache();
};

async function performApiRequest<T>(requestPath: string, options: RequestOptions): Promise<T> {
  const { body, headers, token, responseType, ...requestOptions } = options;
  const buildRequest = (accessToken: string | null) => ({
    ...requestOptions,
    headers: {
      Accept: 'application/json',
      ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...headers,
    },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${requestPath}`, buildRequest(token ?? getStoredAccessToken()));
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError(0, CONNECTION_ERROR, null, { cause: error });
  }

  if (response.status === 401 && requestPath !== '/auth/login' && requestPath !== '/auth/refresh') {
    const refreshResult = await refreshAccessToken();
    if (refreshResult.token) {
      try {
        response = await fetch(`${API_BASE_URL}${requestPath}`, buildRequest(refreshResult.token));
      } catch {
        throw new ApiError(0, 'Không kết nối được server sau khi làm mới phiên.', null);
      }
    } else if (!refreshResult.sessionCleared) {
      throw new ApiError(0, 'Không kết nối được server để làm mới phiên. Vui lòng thử lại khi mạng ổn định.', null);
    }
  }

  if (response.status === 401 && requestPath !== '/auth/login' && requestPath !== '/auth/refresh') {
    clearAuthSession();
    redirectToLogin();
  }

  if (response.ok && responseType === 'blob') {
    const file = await response.blob();
    invalidateRelatedCache(options);
    return file as T;
  }
  const payload = await readResponsePayload(response);

  if (!response.ok) {
    const fallback = STATUS_MESSAGES[response.status] ?? 'Yêu cầu thất bại. Vui lòng thử lại.';
    throw new ApiError(response.status, getErrorMessage(payload, fallback), payload);
  }

  invalidateRelatedCache(options);
  return payload as T;
}

export function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const requestPath = normalizeRequestPath(path);
  invalidateRelatedCache(options);
  const canShareRequest = String(options.method || 'GET').toUpperCase() === 'GET'
    && !options.signal && Object.keys(options).every((key) => ['method', 'token', 'signal'].includes(key));
  if (!canShareRequest) return performApiRequest<T>(requestPath, options);
  const generation = cacheGeneration;
  const authorization = options.token ?? getStoredAccessToken();
  const cacheKey = JSON.stringify([generation, authorization, requestPath]);
  const cacheTtl = getCacheTtl(requestPath, options);
  const cached = responseCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return Promise.resolve(copyResponsePayload(cached.payload as T));
  }
  if (cached) responseCache.delete(cacheKey);
  const pending = pendingCachedRequests.get(cacheKey);
  if (pending) return (pending as Promise<T>).then(copyResponsePayload);

  const request = performApiRequest<T>(requestPath, options).then((payload) => {
    if (cacheTtl && generation === cacheGeneration && authorization === (options.token ?? getStoredAccessToken())) {
      if (responseCache.size >= 64) responseCache.delete(responseCache.keys().next().value!);
      responseCache.set(cacheKey, { expiresAt: Date.now() + cacheTtl, payload });
    }
    return payload;
  });

  pendingCachedRequests.set(cacheKey, request);
  const clearPending = () => {
    if (pendingCachedRequests.get(cacheKey) === request) pendingCachedRequests.delete(cacheKey);
  };
  void request.then(clearPending, clearPending);

  return request.then(copyResponsePayload);
}

/** Làm mới access token (dùng khi focus tab / interval). Không xóa phiên khi server tạm ngắt. */
export async function refreshAccessToken(): Promise<RefreshResult> {
  const refreshToken = getStoredRefreshToken();
  if (!refreshToken) return { token: null, sessionCleared: false };

  refreshPromise ??= fetch(`${API_BASE_URL}/auth/refresh`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ refresh_token: refreshToken }),
  })
    .then(async (response) => {
      const payload = await readResponsePayload(response);
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          clearAuthSession();
          return { token: null, sessionCleared: true };
        }
        return { token: null, sessionCleared: false };
      }

      const tokens = payload as RefreshResponse | null;
      if (!tokens?.access_token) {
        clearAuthSession();
        return { token: null, sessionCleared: true };
      }

      const storage = getAuthStorage();
      storage?.setItem(ACCESS_TOKEN_KEY, tokens.access_token);
      return { token: tokens.access_token, sessionCleared: false };
    })
    .catch(() => {
      return { token: null, sessionCleared: false };
    })
    .finally(() => {
      refreshPromise = null;
    });

  return refreshPromise;
}
