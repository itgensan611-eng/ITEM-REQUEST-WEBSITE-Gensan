import type {
  AdminRole,
  AuthStatusResponse,
  EmailLog,
  ItAdmin,
  ItemRequest,
  ItTeamMember,
  StageId,
} from '../types';

let inMemoryAdminToken: string | null = null;

export function setAdminToken(token: string | null) {
  inMemoryAdminToken = token;
}

export function getAdminToken(): string | null {
  return inMemoryAdminToken;
}

async function apiFetch<T>(
  url: string,
  options: RequestInit & { gmailToken?: string | null } = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (inMemoryAdminToken) {
    headers.set('Authorization', `Bearer ${inMemoryAdminToken}`);
  }
  if (options.gmailToken) {
    headers.set('X-Gmail-Access-Token', options.gmailToken);
  }

  const res = await fetch(url, {
    ...options,
    credentials: 'include',
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getAuthStatus: () => apiFetch<AuthStatusResponse>('/api/auth/status'),

  loginAdmin: (payload: { identifier: string; password: string }) =>
    apiFetch<{ token: string; admin: ItAdmin }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  loginWithFirebaseIdToken: (idToken: string) =>
    apiFetch<{ token: string; admin: ItAdmin }>('/api/auth/firebase-login', {
      method: 'POST',
      body: JSON.stringify({ idToken }),
    }),

  logoutAdmin: () =>
    apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  submitPublicRequest: (payload: {
    department: string;
    employeeName: string;
    employeeEmail: string;
    itemRequest: string;
    itemRequestOther: string;
    quantity: number;
    requestDetails: string;
    dateNeeded: string;
    checkedByIt: string;
  }) =>
    apiFetch<{ request: ItemRequest }>('/api/requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getRequests: () =>
    apiFetch<{ requests: ItemRequest[]; itTeam: ItTeamMember[] }>('/api/requests'),

  restoreRequestsFromCloud: (requests: Array<Record<string, unknown>>) =>
    apiFetch<{ restored: number }>('/api/requests/restore', {
      method: 'POST',
      body: JSON.stringify({ requests }),
    }),

  updateRequestFields: (id: number, fields: Partial<ItemRequest>) =>
    apiFetch<{ request: ItemRequest }>(`/api/requests/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(fields),
    }),

  transitionRequest: (
    id: number,
    payload: {
      targetStage: StageId;
      fields: Partial<ItemRequest>;
      sendEmail?: boolean;
    },
    gmailToken?: string | null
  ) =>
    apiFetch<{
      request: ItemRequest;
      emailLog: EmailLog | null;
      gmailAuthExpired: boolean;
    }>(`/api/requests/${id}/transition`, {
      method: 'POST',
      body: JSON.stringify(payload),
      gmailToken,
    }),

  deleteRequest: (id: number) =>
    apiFetch<{ ok: boolean }>(`/api/requests/${id}`, { method: 'DELETE' }),

  getEmailLogs: () => apiFetch<{ logs: EmailLog[] }>('/api/email-logs'),

  resendEmailLog: (id: number, gmailToken?: string | null) =>
    apiFetch<{ log: EmailLog; gmailAuthExpired: boolean }>(
      `/api/email-logs/${id}/resend`,
      {
        method: 'POST',
        gmailToken,
      }
    ),

  getAdmins: () => apiFetch<{ admins: ItAdmin[] }>('/api/admins'),

  createAdmin: (payload: {
    fullName: string;
    username: string;
    email: string;
    role: AdminRole;
    password: string;
  }) =>
    apiFetch<{ admin: ItAdmin }>('/api/admins', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAdmin: (
    id: number,
    payload: {
      fullName?: string;
      email?: string;
      role?: AdminRole;
      isActive?: boolean;
      password?: string;
    }
  ) =>
    apiFetch<{ admin: ItAdmin }>(`/api/admins/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteAdmin: (id: number) =>
    apiFetch<{ ok: boolean }>(`/api/admins/${id}`, { method: 'DELETE' }),

  getDatabaseOverview: () =>
    apiFetch<{
      dbFile: string;
      counts: { itemRequests: number; itAdmins: number; emailLogs: number };
      requests: ItemRequest[];
      admins: ItAdmin[];
      emailLogs: EmailLog[];
    }>('/api/database/overview'),
};
