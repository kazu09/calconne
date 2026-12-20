import express from 'express';
import type { ChatDatabase } from '../db';
import { requireSession } from '../services/session';
import { SlidingWindowRateLimiter } from '../lib/rateLimit';
import { getUploadedImageFile, MAX_IMAGE_BYTES, saveUploadedImage } from '../lib/uploads';

export function createUploadRouter(db: ChatDatabase): express.Router {
  const router = express.Router();

  const limiter = new SlidingWindowRateLimiter(60000, 10);
  router.use(requireSession(db));
  router.post(
    '/image',
    (_req, res, next) => {
      if (!limiter.consume(res.locals.user.id)) {
        res.status(429).json({ error: '画像送信が集中しています。' });
        return;
      }
      next();
    },
    express.raw({
      inflate: false,
      type: ['image/png', 'image/jpeg', 'image/gif', 'image/webp'],
      limit: MAX_IMAGE_BYTES,
    }),
    requireSession(db),
    (req, res) => {
      if (!Buffer.isBuffer(req.body)) {
        res
          .status(400)
          .json({ error: '対応している画像形式は PNG / JPEG / GIF / WebP のみです。' });
        return;
      }

      const saved = saveUploadedImage(req.body, res.locals.user.id);
      if (!saved.ok) {
        res.status(400).json({ error: saved.error });
        return;
      }

      res.status(201).json({ imageUrl: saved.imageUrl });
    }
  );

  router.get('/:filename', (req, res) => {
    const user = res.locals.user;
    const fileInfo = getUploadedImageFile(String(req.params.filename ?? ''));
    if (!fileInfo) {
      res.status(404).json({ error: '画像が見つかりません。' });
      return;
    }

    if (!db.messages.canUserAccessUploadedImage(user.id, fileInfo.imageUrl)) {
      res.status(403).json({ error: 'この画像を閲覧する権限がありません。' });
      return;
    }

    res.setHeader('Content-Type', fileInfo.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', 'inline');
    res.sendFile(fileInfo.fullPath);
  });

  return router;
}
