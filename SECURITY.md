# Security Policy

## Supported Versions

Security fixes are applied to the latest commit on the `main` branch.

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Instead, please report them responsibly using one of the following methods:
1. Open a private security advisory via **GitHub Security → Advisories → Report a vulnerability** on this repository.
2. If private advisories are unavailable, contact the repository maintainer directly with a clear reproduction description and impact assessment.

We aim to acknowledge reports within 72 hours and provide a remediation timeline once confirmed.

## Deployment Security Best Practices

When self-hosting GrainScript:
- Always set a strong random `JWT_SECRET` (at least 32 bytes hex).
- Never enable `AUTH_BYPASS=true` or `EXPORT_FORCE_BYPASS=1` in production.
- Keep PostgreSQL bound to localhost or an internal Docker network rather than the public internet.
- Store upstream LLM API keys in `.env` (excluded from Git) or encrypted via the Admin Settings panel.
