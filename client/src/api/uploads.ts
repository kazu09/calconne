import { SERVER_URL, apiFetch } from './http';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
] as const;

const blobUrlCache = new Map<string, string>();
const inFlightRequests = new Map<string, Promise<string>>();

function toProtectedApiUrl(imageUrl: string): string {
  const filename = imageUrl.replace(/^\/uploads\//, '');
  return `${SERVER_URL}/api/uploads/${encodeURIComponent(filename)}`;
}

export async function fetchProtectedImageBlobUrl(imageUrl: string, token: string): Promise<string> {
  const cacheKey = `${token}:${imageUrl}`;
  const cached = blobUrlCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const existingPromise = inFlightRequests.get(cacheKey);
  if (existingPromise) {
    return existingPromise;
  }

  const promise = (async () => {
    const response = await apiFetch(toProtectedApiUrl(imageUrl), {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    if (!response.ok) {
      throw new Error('画像の読み込みに失敗しました。');
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    blobUrlCache.set(cacheKey, objectUrl);
    return objectUrl;
  })();

  inFlightRequests.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    inFlightRequests.delete(cacheKey);
  }
}

export function revokeProtectedImageCache(): void {
  for (const objectUrl of blobUrlCache.values()) {
    URL.revokeObjectURL(objectUrl);
  }
  blobUrlCache.clear();
  inFlightRequests.clear();
}

export async function uploadChatImage(file: File, token: string): Promise<string> {
  if (!(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(file.type)) {
    throw new Error('対応している画像形式は PNG / JPEG / GIF / WebP のみです。');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('画像は 5MB 以内にしてください。');
  }

  const response = await apiFetch(`${SERVER_URL}/api/uploads/image`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': file.type,
    },
    body: file,
  });

  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    // ignore parse error
  }

  if (!response.ok || typeof data.imageUrl !== 'string') {
    throw new Error(
      typeof data.error === 'string' ? data.error : '画像のアップロードに失敗しました。'
    );
  }
  return data.imageUrl;
}
