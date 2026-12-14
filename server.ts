import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  cleanupExpiredSessionsAndOrphanedUploads,
  createUserAndSession,
  deleteSavedPlantForUser,
  deleteSessionToken,
  getIdentificationForUser,
  getSavedPlantsForUser,
  getUserBySessionToken,
  getUserHistory,
  loginWithEmailAndPassword,
  registerAccountWithPassword,
  registerUploadedImages,
  saveIdentificationRecord,
  savePlantForUser,
  unregisterUploadedImages,
  updateUserProfile,
  userOwnsUploadedImage,
} from './server/db.ts';
import {
  assessPlantDiseaseWithVision,
  enrichPlantDetails,
  identifySpeciesWithGeminiFallback,
} from './server/services/geminiVision.ts';
import { identifyViaMakeWebhook } from './server/services/makeWebhook.ts';
import {
  identifyWithPlantNet,
  type UploadedImageBuffer,
} from './server/services/plantnet.ts';
import type {
  ApiEnvelope,
  IdentificationPayload,
  PlantOrgan,
  SupportedLanguage,
  UserProfile,
} from './src/types.ts';

const PORT = 3000;
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_FILES = 5;
const DISCLAIMER_TEXT =
  'Plant identification is probabilistic. Do not eat, touch, or treat a plant based solely on this result. Confirm with a qualified expert.';

const ALLOWED_ORGANS = new Set<PlantOrgan>(['leaf', 'flower', 'fruit', 'bark', 'habit', 'auto']);
const ALLOWED_LANGUAGES = new Set<SupportedLanguage>(['en', 'fr', 'es', 'pt']);
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
const WEBHOOK_IMAGE_SIGNING_SECRET =
  process.env.WEBHOOK_IMAGE_SIGNING_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

interface AuthenticatedRequest extends Request {
  user?: UserProfile;
  sessionToken?: string;
}

function createSignedWebhookImageQuery(filename: string): string {
  const exp = Date.now() + 2 * 60 * 1000;
  const sig = crypto
    .createHmac('sha256', WEBHOOK_IMAGE_SIGNING_SECRET)
    .update(`${filename}:${exp}`)
    .digest('hex');
  return `w_exp=${exp}&w_sig=${sig}`;
}

function verifySignedWebhookImageQuery(filename: string, expRaw: unknown, sigRaw: unknown): boolean {
  if (!process.env.MAKE_IDENTIFY_WEBHOOK_URL?.trim()) return false;
  const exp = Number(expRaw);
  const sig = typeof sigRaw === 'string' ? sigRaw : '';
  if (!Number.isFinite(exp) || Date.now() > exp || !/^[a-f0-9]{64}$/i.test(sig)) {
    return false;
  }
  const expected = crypto
    .createHmac('sha256', WEBHOOK_IMAGE_SIGNING_SECRET)
    .update(`${filename}:${exp}`)
    .digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    return false;
  }
}

function sendEnvelope<T>(
  res: Response,
  status: number,
  payload: ApiEnvelope<T>
): void {
  res.status(status).json(payload);
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `plantid_session=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${30 * 24 * 60 * 60}`,
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    'plantid_session=',
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function detectImageExtension(buffer: Buffer, mimeType: string): string | null {
  if (buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'png';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  // HEIC / HEIF ISO BMFF ftyp box with verified HEIF/HEIC brand
  if (
    buffer.subarray(4, 8).toString('ascii') === 'ftyp' &&
    (mimeType === 'image/heic' || mimeType === 'image/heif')
  ) {
    const brand = buffer.subarray(8, 12).toString('ascii').toLowerCase();
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) {
      return 'heic';
    }
  }
  return null;
}

// Per-user sliding window rate limiter for /api/identify
const rateLimitStore = new Map<string, number[]>();
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 15;

function checkIdentifyRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  // Periodically prune expired entries to prevent unbounded memory growth
  if (rateLimitStore.size > 500) {
    for (const [k, tsList] of rateLimitStore.entries()) {
      if (tsList.length === 0 || now - tsList[tsList.length - 1] >= RATE_LIMIT_WINDOW_MS) {
        rateLimitStore.delete(k);
      }
    }
  }
  const timestamps = (rateLimitStore.get(key) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldest = timestamps[0];
    const retryAfterSec = Math.ceil((RATE_LIMIT_WINDOW_MS - (now - oldest)) / 1000);
    rateLimitStore.set(key, timestamps);
    return { allowed: false, retryAfterSec: Math.max(1, retryAfterSec) };
  }
  timestamps.push(now);
  rateLimitStore.set(key, timestamps);
  return { allowed: true, retryAfterSec: 0 };
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  let token = '';
  let fromCookie = false;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.plantid_session) {
      token = cookies.plantid_session;
      fromCookie = true;
    }
  }

  if (fromCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const origin = req.headers.origin;
    const expectedHost = (req.headers['x-forwarded-host'] || req.headers.host || '').toString();
    const hasCustomHeader = req.headers['x-requested-with'] === 'PlantID';
    let originMatchesHost = false;
    if (origin && expectedHost) {
      try {
        originMatchesHost = new URL(origin).host === expectedHost;
      } catch {
        originMatchesHost = false;
      }
    }
    if (!originMatchesHost && !hasCustomHeader) {
      sendEnvelope(res, 403, {
        success: false,
        data: null,
        error: { code: 'CSRF_CHECK_FAILED', message: 'Request origin verification failed.' },
      });
      return;
    }
  }

  if (!token) {
    sendEnvelope(res, 401, {
      success: false,
      data: null,
      error: { code: 'UNAUTHORIZED', message: 'Missing session token. Please refresh your session.' },
    });
    return;
  }

  const user = getUserBySessionToken(token);
  if (!user) {
    sendEnvelope(res, 401, {
      success: false,
      data: null,
      error: { code: 'SESSION_EXPIRED', message: 'Your session has expired. Please start a new session.' },
    });
    return;
  }

  req.user = user;
  req.sessionToken = token;
  next();
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: MAX_FILES,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype.toLowerCase())) {
      cb(new Error('Unsupported file format. Please upload JPEG, PNG, WEBP, or HEIC images only.'));
      return;
    }
    cb(null, true);
  },
});

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Startup cleanup + hourly scheduled Scenario E job
  cleanupExpiredSessionsAndOrphanedUploads(UPLOADS_DIR);
  const cleanupTimer = setInterval(() => {
    cleanupExpiredSessionsAndOrphanedUploads(UPLOADS_DIR);
  }, 60 * 60 * 1000);
  cleanupTimer.unref();

  // Never cache private API responses or user-uploaded images across shared caches/browsers
  app.use(['/api', '/uploads'], (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Vary', 'Authorization, Cookie');
    next();
  });

  // Confined & strictly user-owned upload serving
  app.get('/uploads/:filename', (req: AuthenticatedRequest, res: Response) => {
    const rawName = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9._-]+$/.test(rawName)) {
      res.status(400).send('Invalid file name');
      return;
    }

    // Allow short-lived HMAC-signed access only for Make.com webhook fetches when enabled
    if (verifySignedWebhookImageQuery(rawName, req.query.w_exp, req.query.w_sig)) {
      const resolved = path.resolve(UPLOADS_DIR, rawName);
      if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
        res.status(404).send('Not found');
        return;
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.sendFile(resolved);
      return;
    }

    requireAuth(req, res, () => {
      if (!userOwnsUploadedImage(req.user!.id, rawName)) {
        sendEnvelope(res, 403, {
          success: false,
          data: null,
          error: { code: 'FORBIDDEN', message: 'Access denied for this image.' },
        });
        return;
      }

      const resolved = path.resolve(UPLOADS_DIR, rawName);
      if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
        res.status(404).send('Not found');
        return;
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.sendFile(resolved);
    });
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    sendEnvelope(res, 200, {
      success: true,
      data: {
        status: 'ok',
        plantnet_configured: Boolean(process.env.PLANTNET_API_KEY?.trim()),
        make_webhook_configured: Boolean(process.env.MAKE_IDENTIFY_WEBHOOK_URL?.trim()),
        gemini_configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      },
      error: null,
    });
  });

  // Auth / Session initialization
  app.post('/api/auth/session', (req: Request, res: Response) => {
    const cookies = parseCookies(req.headers.cookie);
    const authHeader = req.headers.authorization;
    const existingToken =
      (authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '') ||
      cookies.plantid_session ||
      '';

    if (existingToken) {
      const existingUser = getUserBySessionToken(existingToken);
      if (existingUser) {
        setSessionCookie(req, res, existingToken);
        sendEnvelope(res, 200, {
          success: true,
          data: { token: existingToken, user: existingUser },
          error: null,
        });
        return;
      }
    }

    const body = (req.body || {}) as { country?: string; language?: SupportedLanguage };
    const lang = ALLOWED_LANGUAGES.has(body.language as SupportedLanguage)
      ? (body.language as SupportedLanguage)
      : 'en';
    const created = createUserAndSession({
      country:
        typeof body.country === 'string' && body.country.trim()
          ? body.country.trim().slice(0, 80)
          : 'Jamaica',
      language: lang,
    });

    setSessionCookie(req, res, created.token);
    sendEnvelope(res, 201, {
      success: true,
      data: { token: created.token, user: created.user },
      error: null,
    });
  });

  app.patch('/api/auth/profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body || {}) as {
      name?: string;
      country?: string;
      preferred_language?: SupportedLanguage;
    };
    const updated = updateUserProfile(req.user!.id, {
      name: typeof body.name === 'string' ? body.name : undefined,
      country: typeof body.country === 'string' ? body.country : undefined,
      preferred_language: ALLOWED_LANGUAGES.has(body.preferred_language as SupportedLanguage)
        ? body.preferred_language
        : undefined,
    });

    if (!updated) {
      sendEnvelope(res, 404, {
        success: false,
        data: null,
        error: { code: 'USER_NOT_FOUND', message: 'User profile not found.' },
      });
      return;
    }

    sendEnvelope(res, 200, { success: true, data: { user: updated }, error: null });
  });

  app.post('/api/auth/register', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body || {}) as { email?: string; password?: string; name?: string };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      sendEnvelope(res, 400, {
        success: false,
        data: null,
        error: { code: 'INVALID_EMAIL', message: 'Please enter a valid email address.' },
      });
      return;
    }

    if (password.length < 8 || password.length > 128) {
      sendEnvelope(res, 400, {
        success: false,
        data: null,
        error: { code: 'WEAK_PASSWORD', message: 'Password must be at least 8 characters long.' },
      });
      return;
    }

    const result = registerAccountWithPassword({
      currentUserId: req.user!.is_anonymous ? req.user!.id : undefined,
      email,
      password,
      name: typeof body.name === 'string' ? body.name : undefined,
    });

    if (!result.ok) {
      sendEnvelope(res, 409, {
        success: false,
        data: null,
        error: {
          code: 'EMAIL_EXISTS',
          message: 'An account with that email already exists. Please sign in with your password.',
        },
      });
      return;
    }

    if (req.sessionToken) {
      deleteSessionToken(req.sessionToken);
    }
    setSessionCookie(req, res, result.token);
    sendEnvelope(res, 201, {
      success: true,
      data: { token: result.token, user: result.user },
      error: null,
    });
  });

  app.post('/api/auth/login', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body || {}) as { email?: string; password?: string };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password || password.length > 128) {
      sendEnvelope(res, 400, {
        success: false,
        data: null,
        error: { code: 'MISSING_CREDENTIALS', message: 'Valid email and password are required.' },
      });
      return;
    }

    const verified = loginWithEmailAndPassword({ email, password });
    if (!verified) {
      sendEnvelope(res, 401, {
        success: false,
        data: null,
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' },
      });
      return;
    }

    if (req.sessionToken) {
      deleteSessionToken(req.sessionToken);
    }
    setSessionCookie(req, res, verified.token);
    sendEnvelope(res, 200, {
      success: true,
      data: { token: verified.token, user: verified.user },
      error: null,
    });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (req.sessionToken) {
      deleteSessionToken(req.sessionToken);
    }
    clearSessionCookie(req, res);
    const fresh = createUserAndSession();
    setSessionCookie(req, res, fresh.token);
    sendEnvelope(res, 200, {
      success: true,
      data: { token: fresh.token, user: fresh.user },
      error: null,
    });
  });

  // Scenario A: Identify Plant (Direct Mode: Pl@ntNet + Gemini Vision, or Make.com Webhook when configured)
  app.post('/api/identify', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    upload.array('images', MAX_FILES)(req, res, async (uploadErr: unknown) => {
      if (uploadErr) {
        const msg =
          uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE'
            ? 'Each image must be 10 MB or smaller.'
            : uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_COUNT'
            ? 'You can upload up to 5 images per identification.'
            : uploadErr instanceof Error
            ? uploadErr.message
            : 'Invalid file upload.';
        sendEnvelope(res, 400, {
          success: false,
          data: null,
          error: { code: 'UPLOAD_VALIDATION_ERROR', message: msg },
        });
        return;
      }

      const rateStatus = checkIdentifyRateLimit(req.user!.id);
      if (!rateStatus.allowed) {
        sendEnvelope(res, 429, {
          success: false,
          data: null,
          error: {
            code: 'RATE_LIMITED',
            message: `Too many identification requests. Please wait ${rateStatus.retryAfterSec} seconds before trying again.`,
          },
        });
        return;
      }

      const files = (req.files as Express.Multer.File[] | undefined) || [];
      if (files.length === 0) {
        sendEnvelope(res, 400, {
          success: false,
          data: null,
          error: { code: 'NO_IMAGES', message: 'Please capture or upload a plant photo.' },
        });
        return;
      }

      const rawOrgans = Array.isArray(req.body?.organs)
        ? (req.body.organs as string[])
        : typeof req.body?.organs === 'string'
        ? [req.body.organs as string]
        : [];
      const language: SupportedLanguage = ALLOWED_LANGUAGES.has(req.body?.language)
        ? req.body.language
        : req.user!.preferred_language || 'en';
      const country =
        typeof req.body?.country === 'string' && req.body.country.trim()
          ? req.body.country.trim().slice(0, 80)
          : req.user!.country || 'Jamaica';

      const publicBase = (
        process.env.PUBLIC_APP_URL?.trim() ||
        process.env.APP_URL?.trim() ||
        `${req.secure || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'}://${
          req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000'
        }`
      ).replace(/\/+$/, '');

      const uploadedBuffers: UploadedImageBuffer[] = [];
      const webhookImages: Array<{ url: string; organ: PlantOrgan }> = [];
      const savedImageUrls: string[] = [];
      const storedFilenames: Array<{ filename: string; mimeType: string }> = [];

      try {
        for (let i = 0; i < Math.min(MAX_FILES, files.length); i++) {
          const file = files[i];
          const ext = detectImageExtension(file.buffer, file.mimetype.toLowerCase());
          if (!ext) {
            for (const f of storedFilenames) {
              const p = path.resolve(UPLOADS_DIR, f.filename);
              if (p.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(p)) {
                fs.unlinkSync(p);
              }
            }
            sendEnvelope(res, 400, {
              success: false,
              data: null,
              error: {
                code: 'INVALID_IMAGE_BYTES',
                message: `File "${file.originalname}" is not a valid JPEG, PNG, WEBP, or HEIC image.`,
              },
            });
            return;
          }

          const rawOrgan = String(rawOrgans[i] || 'auto').toLowerCase() as PlantOrgan;
          const organ: PlantOrgan = ALLOWED_ORGANS.has(rawOrgan) ? rawOrgan : 'auto';

          const storedName = `${crypto.randomUUID()}.${ext}`;
          const destPath = path.resolve(UPLOADS_DIR, storedName);
          if (!destPath.startsWith(UPLOADS_DIR + path.sep)) {
            throw new Error('Invalid upload path.');
          }
          fs.writeFileSync(destPath, file.buffer);

          const normalizedMime =
            file.mimetype.toLowerCase() === 'image/jpg' ? 'image/jpeg' : file.mimetype.toLowerCase();
          storedFilenames.push({ filename: storedName, mimeType: normalizedMime });

          const localUrl = `/uploads/${storedName}`;
          savedImageUrls.push(localUrl);
          webhookImages.push({
            url: `${publicBase}${localUrl}?${createSignedWebhookImageQuery(storedName)}`,
            organ,
          });
          uploadedBuffers.push({
            buffer: file.buffer,
            mimeType: normalizedMime,
            filename: storedName,
            organ,
          });
        }

        registerUploadedImages(req.user!.id, storedFilenames);

        const submissionId = `sub_${crypto.randomUUID()}`;
        const identificationId = `idn_${crypto.randomUUID()}`;
        const diseaseId = `dis_${crypto.randomUUID()}`;

        const makeWebhookUrl = process.env.MAKE_IDENTIFY_WEBHOOK_URL?.trim();
        let payload: IdentificationPayload;

        if (makeWebhookUrl) {
          payload = await identifyViaMakeWebhook({
            images: webhookImages,
            language,
            country,
            localImageUrls: savedImageUrls,
            submissionId,
            identificationId,
            diseaseId,
            disclaimer: DISCLAIMER_TEXT,
          });
        } else {
          const plantNetKey = process.env.PLANTNET_API_KEY?.trim();
          let sourceEngine: IdentificationPayload['source_engine'] = 'gemini_vision';
          let plantOutcome;

          if (plantNetKey) {
            sourceEngine = 'plantnet';
            plantOutcome = await identifyWithPlantNet({
              images: uploadedBuffers,
              language,
              apiKey: plantNetKey,
            });
          } else {
            plantOutcome = await identifySpeciesWithGeminiFallback({
              images: uploadedBuffers,
              language,
            });
          }

          const top = plantOutcome.primary;
          const isLowConfidence = plantOutcome.isLowConfidence || !top;
          const speciesForContext = isLowConfidence
            ? 'Unconfirmed plant specimen'
            : top?.scientific_name || 'Unconfirmed plant specimen';

          const [enrichment, diseaseResult] = await Promise.all([
            enrichPlantDetails({
              scientificName: speciesForContext,
              commonNames: isLowConfidence ? [] : top?.common_names || [],
              country,
              language,
              isLowConfidence,
            }),
            assessPlantDiseaseWithVision({
              images: uploadedBuffers,
              speciesName: speciesForContext,
              isLowConfidence,
              language,
            }),
          ]);

          payload = {
            submission_id: submissionId,
            identification_id: identificationId,
            created_at: new Date().toISOString(),
            language,
            country,
            image_urls: savedImageUrls,
            organs: uploadedBuffers.map((u) => u.organ),
            source_engine: sourceEngine,
            primary_match: {
              scientific_name: speciesForContext,
              scientific_authorship: isLowConfidence ? '' : top?.scientific_authorship || '',
              common_names: isLowConfidence ? [] : top?.common_names || [],
              local_names: isLowConfidence ? [] : enrichment.local_names || [],
              local_names_source: enrichment.local_names_source,
              family: isLowConfidence ? 'Unconfirmed' : top?.family || 'Unknown',
              genus: isLowConfidence ? 'Unconfirmed' : top?.genus || 'Unknown',
              score: top?.score || 0,
              confidence_percent: top?.confidence_percent || 0,
              confidence_label: top?.confidence_label || 'Low',
              is_low_confidence: isLowConfidence,
              low_confidence_message: plantOutcome.lowConfidenceMessage,
              description: enrichment.description,
            },
            alternatives: plantOutcome.alternatives,
            care: enrichment.care,
            disease: {
              ...diseaseResult,
              id: diseaseId,
            },
            disclaimer: DISCLAIMER_TEXT,
            saved_plant_id: null,
          };
        }

        saveIdentificationRecord({
          userId: req.user!.id,
          submissionId,
          identificationId,
          diseaseId,
          imageUrls: savedImageUrls,
          organs: uploadedBuffers.map((u) => u.organ),
          country,
          language,
          sourceEngine: payload.source_engine,
          primaryMatch: payload.primary_match,
          alternatives: payload.alternatives,
          care: payload.care,
          disease: payload.disease,
          disclaimer: DISCLAIMER_TEXT,
        });

        sendEnvelope(res, 200, { success: true, data: payload, error: null });
      } catch (err) {
        // Remove orphaned temporary uploads if identification failed before persistence
        for (const f of storedFilenames) {
          const p = path.resolve(UPLOADS_DIR, f.filename);
          if (p.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(p)) {
            try {
              fs.unlinkSync(p);
            } catch {
              // ignore cleanup failure
            }
          }
        }
        unregisterUploadedImages(
          req.user!.id,
          storedFilenames.map((f) => f.filename)
        );

        console.error('Identify error:', err);
        const message =
          err instanceof Error && err.message.trim()
            ? err.message.trim()
            : 'Unable to complete plant identification right now. Please try again.';
        sendEnvelope(res, 502, {
          success: false,
          data: null,
          error: {
            code: 'IDENTIFICATION_FAILED',
            message,
          },
        });
      }
    });
  });

  // Get single identification (with strict ownership check)
  app.get('/api/identifications/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id || '');
    const record = getIdentificationForUser(id, req.user!.id);
    if (!record) {
      sendEnvelope(res, 404, {
        success: false,
        data: null,
        error: { code: 'NOT_FOUND', message: 'Identification not found or access denied.' },
      });
      return;
    }
    sendEnvelope(res, 200, { success: true, data: record, error: null });
  });

  // Scenario C: Paginated history
  app.get('/api/history', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const rawPage = Math.trunc(Number(req.query.page));
    const rawLimit = Math.trunc(Number(req.query.limit));
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
    const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(50, rawLimit) : 20;
    const history = getUserHistory(req.user!.id, page, limit);
    sendEnvelope(res, 200, { success: true, data: history, error: null });
  });

  // Saved Garden plants
  app.get('/api/saved-plants', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const items = getSavedPlantsForUser(req.user!.id);
    sendEnvelope(res, 200, { success: true, data: { items }, error: null });
  });

  // Scenario B: Save plant with ownership check
  app.post('/api/saved-plants', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body || {}) as {
      identification_id?: string;
      nickname?: string;
      location?: string;
      notes?: string;
    };
    const identificationId = typeof body.identification_id === 'string' ? body.identification_id.trim() : '';
    if (!identificationId) {
      sendEnvelope(res, 400, {
        success: false,
        data: null,
        error: { code: 'MISSING_IDENTIFICATION_ID', message: 'identification_id is required.' },
      });
      return;
    }

    const saved = savePlantForUser({
      userId: req.user!.id,
      identificationId,
      nickname: typeof body.nickname === 'string' ? body.nickname.slice(0, 80) : '',
      location: typeof body.location === 'string' ? body.location.slice(0, 80) : '',
      notes: typeof body.notes === 'string' ? body.notes.slice(0, 500) : '',
    });

    if (!saved) {
      sendEnvelope(res, 404, {
        success: false,
        data: null,
        error: { code: 'NOT_FOUND', message: 'Identification not found for your account.' },
      });
      return;
    }

    sendEnvelope(res, 201, { success: true, data: saved, error: null });
  });

  app.delete('/api/saved-plants/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id || '');
    const deleted = deleteSavedPlantForUser(id, req.user!.id);
    if (!deleted) {
      sendEnvelope(res, 404, {
        success: false,
        data: null,
        error: { code: 'NOT_FOUND', message: 'Saved plant not found or access denied.' },
      });
      return;
    }
    sendEnvelope(res, 200, { success: true, data: { deleted_id: id }, error: null });
  });

  app.all(['/api/blueprints', '/api/blueprints/*', '/docs', '/docs/*'], (_req: Request, res: Response) => {
    res.status(404).send('Not found');
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PlantID server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PlantID server:', err);
  process.exit(1);
});
