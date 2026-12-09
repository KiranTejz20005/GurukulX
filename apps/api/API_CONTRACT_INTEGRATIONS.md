# Integrations API contract (media, api-keys, mail, storage)

All routes require login (Bearer JWT or `x-api-key`) and operate on the caller's workspace. Another tenant's ids return 404.
Errors: `{statusCode,message,...}` (sanitized). Validation failures 400.

## Media
Roles: list/get/storage = any member; upload/upload-url/complete/delete = INSTRUCTOR or ADMIN (403 otherwise).
Media item: `{ id, filename, mimeType, size, status: 'READY'|'PENDING'|'FAILED', url: string|null, uploadedById, createdAt }`.
`url` is null for stored files (external-link rows only); never use it to download — use `downloadUrl`.

- `GET /media?page=1&pageSize=20&type=all|image|video|document|other` -> `{ items: (Media & { downloadUrl }) [], total, page, pageSize }` (READY only; `downloadUrl` is a signed URL valid ~5 min).
- `GET /media/storage` -> `{ totalBytes, count, breakdown:{image,video,document,other}, limitBytes, remainingBytes }`.
- `POST /media/upload` multipart/form-data, field `file` (max `MEDIA_MAX_BYTES`, default 100 MB) -> 201 Media. 415 disallowed type, 413 too large/quota exceeded, 400 no file, 503 storage not configured, 502 storage failure.
- `POST /media/upload-url` JSON `{ filename, mimeType, size }` -> 201 `{ media (status PENDING), uploadUrl, method:'PUT', headers:{'Content-Type':mimeType}, expiresIn:900 }`. Client PUTs the raw bytes to `uploadUrl` with exactly those headers, then calls complete. Pending rows older than 1h are removed.
- `POST /media/:id/complete` -> 200 Media (READY). 400 if object missing or size differs from declared (row becomes FAILED, object deleted).
- `GET /media/:id` -> `Media & { downloadUrl, downloadUrlExpiresIn }` (fresh signed URL each call).
- `DELETE /media/:id` -> `{ deleted: true, id }`. Object deleted first; on storage error returns 502 and the row is kept.
- Allowed types: png, jpeg, gif, webp, avif, svg, mp4, webm, pdf, doc/docx, xls/xlsx, ppt/pptx, txt, csv, md. There is no endpoint to register an arbitrary URL.

## API keys (ADMIN only; API keys themselves get 403)
Item: `{ id, name, keyPrefix, scopes: string[], createdAt, lastUsedAt, expiresAt, revokedAt, createdById }` (never the key or hash).
- `GET /api-keys` -> item[] (plain array, newest first).
- `POST /api-keys` `{ name (<=100), scopes?: string[], expiresInDays?: 1..3650 }` -> 201 item + `key` (full `gk_live_...`, shown ONCE).
- `DELETE /api-keys/:id` -> revokes (sets `revokedAt`); returns the item. Revoked/expired keys get 401. Key use: header `x-api-key: gk_live_...`. Keys act as INSTRUCTOR at most.

## Mail (server-side only)
`MailService.send({to,subject,text,html?})` rejects if SMTP is not configured or the server rejects. Templates in `src/mail/templates.ts`: `passwordResetTemplate({name?,resetUrl,expiresInMinutes?})`, `workspaceInviteTemplate({inviterName?,workspaceName,role,inviteUrl})` -> `{subject,text,html}` (values HTML-escaped).

## Env vars
SMTP: `SMTP_HOST SMTP_PORT(587) SMTP_USER SMTP_PASS SMTP_SECURE SMTP_FROM_EMAIL SMTP_FROM_NAME`.
Storage: `S3_ENDPOINT S3_REGION(auto) S3_BUCKET S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY S3_FORCE_PATH_STYLE` (aliases `R2_ACCOUNT_ID R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_BUCKET_NAME`). Bucket CORS must allow PUT from the web origin for presigned uploads.
Media: `MEDIA_MAX_BYTES MEDIA_MAX_PRESIGNED_BYTES MEDIA_WORKSPACE_LIMIT_BYTES`.
