# Self-Hosting & Brand Customization

## Brand & Institution Customization

GrainScript ships with neutral open-source branding out of the box, and lets laboratories or institutions customize the header, footer, and page metadata via environment variables:

```bash
NEXT_PUBLIC_SITE_NAME=MyLab Writer
NEXT_PUBLIC_SITE_ENGLISH_NAME=GrainScript
NEXT_PUBLIC_ORG_NAME=Computational Materials Group
NEXT_PUBLIC_SITE_TAGLINE=Evidence-grounded AI writing workbench for our research group
NEXT_PUBLIC_LOGO_URL=/custom-logo.png
```

Place `custom-logo.png` inside `public/` (or mount it into `/app/public/` in Docker).

## Feature Module Toggles

Disable specialized modules you do not need by setting flags to `"false"` in `.env`:

```bash
NEXT_PUBLIC_ENABLE_XRD=false
NEXT_PUBLIC_ENABLE_PLAGIARISM=true
NEXT_PUBLIC_ENABLE_CHART=true
```

## Production Security Checklist

1. Generate a strong `JWT_SECRET`:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
2. Never set `AUTH_BYPASS=true` or `EXPORT_FORCE_BYPASS=1` in production.
3. Keep PostgreSQL bound to localhost or Docker's internal bridge network.
4. Put Nginx or Caddy with HTTPS in front of port `3000`, and disable proxy buffering (`proxy_buffering off;`) so SSE writing streams arrive in real time.
5. Tune concurrency for smaller servers (e.g. 8 GB RAM VPS):
   ```bash
   WRITING_MAX_CONCURRENT=2
   WRITING_DEFAULT_MODE=fast
   ```
