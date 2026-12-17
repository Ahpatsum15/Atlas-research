export class ApiError extends Error {
  status: number;
  data?: unknown;
  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function localFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await localFetch(path, init);
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const msg =
      typeof data === 'object' && data && 'error' in data
        ? String((data as { error: unknown }).error)
        : `Request failed with status ${res.status}`;
    throw new ApiError(msg, res.status, data);
  }
  return data as T;
}

export async function apiUploadPdfs<T>(files: File[]): Promise<T> {
  const formData = new FormData();
  for (const file of files) {
    formData.append('files', file);
  }
  const res = await localFetch('/api/papers/upload', {
    method: 'POST',
    body: formData,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new ApiError(data?.error || 'PDF upload failed', res.status, data);
  }
  return data as T;
}

export async function openPaperPdfBlob(paperId: string): Promise<string> {
  const res = await localFetch(`/api/papers/${encodeURIComponent(paperId)}/pdf`);
  if (!res.ok) {
    throw new ApiError('PDF file could not be loaded.', res.status);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
