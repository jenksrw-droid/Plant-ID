import type {
  ApiEnvelope,
  HistorySummaryItem,
  IdentificationPayload,
  PlantOrgan,
  SavedPlantItem,
  SupportedLanguage,
  UserProfile,
} from '../types.ts';

// Keep session bearer token strictly in JS memory (never localStorage/sessionStorage)
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'PlantID');
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });

  const json = (await res.json()) as ApiEnvelope<T>;
  if (!res.ok || !json.success || json.data === null) {
    throw new Error(json.error?.message || `Request failed with status ${res.status}`);
  }
  return json.data;
}

export async function initSession(): Promise<{ token: string; user: UserProfile }> {
  const data = await requestJson<{ token: string; user: UserProfile }>('/api/auth/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  setAuthToken(data.token);
  return data;
}

export async function updateProfile(updates: {
  name?: string;
  country?: string;
  preferred_language?: SupportedLanguage;
}): Promise<{ user: UserProfile }> {
  return requestJson<{ user: UserProfile }>('/api/auth/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
}

export async function fetchPrivateImageBlobUrl(
  url: string,
  signal?: AbortSignal
): Promise<string> {
  const headers = new Headers();
  headers.set('X-Requested-With', 'PlantID');
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(url, {
    method: 'GET',
    headers,
    credentials: 'include',
    signal,
  });

  if (!res.ok) {
    throw new Error(`Unable to load image (${res.status})`);
  }

  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function registerAccount(params: {
  email: string;
  password: string;
  name?: string;
}): Promise<{ token: string; user: UserProfile }> {
  const data = await requestJson<{ token: string; user: UserProfile }>('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  setAuthToken(data.token);
  return data;
}

export async function loginAccount(params: {
  email: string;
  password: string;
}): Promise<{ token: string; user: UserProfile }> {
  const data = await requestJson<{ token: string; user: UserProfile }>('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  setAuthToken(data.token);
  return data;
}

export async function logoutSession(): Promise<{ token: string; user: UserProfile }> {
  const data = await requestJson<{ token: string; user: UserProfile }>('/api/auth/logout', {
    method: 'POST',
  });
  setAuthToken(data.token);
  return data;
}

export async function identifyPlant(params: {
  images: Array<{ file: File; organ: PlantOrgan }>;
  language: SupportedLanguage;
  country: string;
}): Promise<IdentificationPayload> {
  const form = new FormData();
  for (const item of params.images) {
    form.append('images', item.file, item.file.name);
    form.append('organs', item.organ);
  }
  form.append('language', params.language);
  form.append('country', params.country);

  return requestJson<IdentificationPayload>('/api/identify', {
    method: 'POST',
    body: form,
  });
}

export async function fetchIdentificationById(id: string): Promise<IdentificationPayload> {
  return requestJson<IdentificationPayload>(`/api/identifications/${encodeURIComponent(id)}`);
}

export async function fetchHistory(
  page = 1,
  limit = 20
): Promise<{ items: HistorySummaryItem[]; total: number; page: number; limit: number }> {
  return requestJson(`/api/history?page=${page}&limit=${limit}`);
}

export async function fetchSavedPlants(): Promise<{ items: SavedPlantItem[] }> {
  return requestJson('/api/saved-plants');
}

export async function savePlantToGarden(params: {
  identification_id: string;
  nickname: string;
  location: string;
  notes: string;
}): Promise<SavedPlantItem> {
  return requestJson<SavedPlantItem>('/api/saved-plants', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function removeSavedPlant(id: string): Promise<{ deleted_id: string }> {
  return requestJson<{ deleted_id: string }>(`/api/saved-plants/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}


export async function fetchHealth(): Promise<{
  status: string;
  plantnet_configured: boolean;
  make_webhook_configured: boolean;
  gemini_configured: boolean;
}> {
  return requestJson('/api/health');
}
