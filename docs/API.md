# API Reference

Base URL: the deployed Life Replay backend.

## Health

### `GET /api/health`

Returns service health information. Use this endpoint for deployment health checks.

## Configuration

### `GET /api/config`

Returns safe public runtime configuration. Secrets must never be returned.

## Authentication

### `POST /api/auth/register`

Request:

```json
{
  "name": "Narsing",
  "email": "user@example.com",
  "password": "at-least-8-characters"
}
```

Returns a public user object and JWT token on success.

### `POST /api/auth/login`

Request:

```json
{
  "email": "user@example.com",
  "password": "at-least-8-characters"
}
```

Returns a public user object and JWT token on success.

## Current user

### `GET /api/me`

Requires:

```text
Authorization: Bearer <token>
```

## Memories

### `GET /api/memories`

Returns memories belonging to the authenticated user.

### `POST /api/memories`

Creates a memory using a multipart upload. Requires a Bearer token.

### `DELETE /api/memories/:id`

Deletes a memory owned by the authenticated user.

## Sharing

### `POST /api/share` and `POST /api/v1/shares`

Create a share link for explicitly selected memories. The authenticated request body must include `memoryIds` containing 1–100 memory IDs owned by the caller. Missing, foreign, deleted, or unknown memory IDs are rejected. Links expire after seven days by default; the versioned endpoint accepts an `expiresAt` no more than 90 days in the future. Neither endpoint defaults to sharing the entire account timeline.

Example request:

```json
{
  "memoryIds": ["memory-id-1"],
  "title": "A few favorite moments"
}
```

### `GET /api/share/:token` and `GET /api/v1/share/:token`

Read only the memories explicitly attached to a valid, unexpired, non-revoked share token. Legacy tokens created before selected-memory associations were recorded do not expose an account-wide timeline.

## Errors

Clients should treat non-2xx responses as failures and display the server's `error` message when present. Clients must not expose raw secrets, stack traces, or private database details to end users.
