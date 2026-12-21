import { randomUUID } from 'node:crypto';
import { dataRoot } from '../paths';
import fs from 'node:fs';
import path from 'node:path';

export const UPLOADS_DIR = path.join(dataRoot, 'uploads');
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB

type AllowedImageExt = 'png' | 'jpg' | 'gif' | 'webp';

function detectImageExtension(buffer: Buffer): AllowedImageExt | null {
  if (buffer.length < 12) {
    return null;
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
    return 'png';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  // GIF: GIF87a / GIF89a
  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38 &&
    (buffer[4] === 55 || buffer[4] === 57) &&
    buffer[5] === 97
  ) {
    return 'gif';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export function ensureUploadsDir(): void {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const pending = new Map<string, string>();
let totalBytes: number | undefined;
const maxBytes = Number(process.env.UPLOAD_QUOTA_BYTES || 1024 ** 3);
if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw Error('UPLOAD_QUOTA_BYTES が不正です。');

export function canAttach(url: string, userId: string) {
  return pending.get(url) === userId;
}
export function finishUpload(url: string) {
  pending.delete(url);
}

export function saveUploadedImage(
  buffer: Buffer,
  userId: string
): { ok: true; imageUrl: string } | { ok: false; error: string } {
  if (buffer.length === 0) {
    return { ok: false, error: '画像ファイルが空です。' };
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    return { ok: false, error: '画像は5MB以内にしてください。' };
  }

  const ext = detectImageExtension(buffer);
  if (!ext) {
    return {
      ok: false,
      error: '対応している画像形式は PNG / JPEG / GIF / WebP のみです。',
    };
  }

  ensureUploadsDir();
  const filename = `${randomUUID()}.${ext}`;
  const fullPath = path.join(UPLOADS_DIR, filename);
  totalBytes ??= fs
    .readdirSync(UPLOADS_DIR)
    .reduce((sum, file) => sum + fs.statSync(path.join(UPLOADS_DIR, file)).size, 0);
  if (totalBytes + buffer.length > maxBytes || pending.size >= 10000)
    return { ok: false, error: '画像保存容量が上限に達しました。' };
  fs.writeFileSync(fullPath, buffer, { flag: 'wx', mode: 0o600 });
  totalBytes += buffer.length;
  pending.set('/uploads/' + filename, userId);
  return { ok: true, imageUrl: `/uploads/${filename}` };
}

const UPLOAD_FILENAME_PATTERN = /^[a-f0-9-]{36}\.(png|jpg|gif|webp)$/i;

const EXT_CONTENT_TYPES: Record<AllowedImageExt, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

export function isValidLocalUploadUrl(url: string): boolean {
  return /^\/uploads\/[a-f0-9-]{36}\.(png|jpg|gif|webp)$/i.test(url);
}

export function getUploadedImageFile(
  filename: string
): { fullPath: string; contentType: string; imageUrl: string } | null {
  const match = filename.match(UPLOAD_FILENAME_PATTERN);
  if (!match) {
    return null;
  }
  const ext = match[1].toLowerCase() as AllowedImageExt;
  const fullPath = path.join(UPLOADS_DIR, path.basename(filename));
  if (!fs.existsSync(fullPath)) {
    return null;
  }
  return {
    fullPath,
    contentType: EXT_CONTENT_TYPES[ext],
    imageUrl: `/uploads/${path.basename(filename)}`,
  };
}

export function removeUploadedImageIfExists(imageUrl: string | null | undefined): void {
  if (!imageUrl || !isValidLocalUploadUrl(imageUrl)) {
    return;
  }
  const filename = path.basename(imageUrl);
  const fullPath = path.join(UPLOADS_DIR, filename);
  try {
    if (fs.existsSync(fullPath)) {
      const size = fs.statSync(fullPath).size;
      fs.unlinkSync(fullPath);
      if (totalBytes !== undefined) totalBytes = Math.max(0, totalBytes - size);
    }
  } catch {
    // すでに削除済み等の場合は無視
  }
}

export function cleanupOrphanUploadFiles(
  referencedUrls: Set<string>,
  orphanMaxAgeMs: number
): number {
  if (!fs.existsSync(UPLOADS_DIR)) {
    return 0;
  }
  const cutoffMs = Date.now() - orphanMaxAgeMs;
  let removedCount = 0;

  try {
    const entries = fs.readdirSync(UPLOADS_DIR);
    for (const filename of entries) {
      const candidateUrl = `/uploads/${filename}`;
      if (!isValidLocalUploadUrl(candidateUrl)) {
        continue;
      }
      if (referencedUrls.has(candidateUrl)) {
        continue;
      }
      const fullPath = path.join(UPLOADS_DIR, filename);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isFile() && stat.mtimeMs < cutoffMs) {
          fs.unlinkSync(fullPath);
          pending.delete(candidateUrl);
          totalBytes = undefined;
          removedCount += 1;
        }
      } catch {
        // 競合等でアクセスできない場合は無視
      }
    }
  } catch {
    // ディレクトリ読み取り失敗時は無視
  }

  return removedCount;
}

// 元画像の参照先や削除期限を共有しない。通常の保存処理で容量制限も適用する。
export function duplicateUploadedImage(url: string, userId: string) {
  const source = isValidLocalUploadUrl(url) && getUploadedImageFile(path.basename(url));
  if (!source) return { ok: false, error: '元画像が見つかりません。' } as const;
  const copy = saveUploadedImage(fs.readFileSync(source.fullPath), userId);
  if (copy.ok) finishUpload(copy.imageUrl);
  return copy;
}
