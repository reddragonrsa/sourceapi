# DFS API

A serverless API backend designed for Vercel.

## Endpoints

- `GET /api` - API health and service information.
- `GET /api/v1/modules` - Lists API modules and their current status.

## Module status

Modules are marked `planned` until their provider endpoints have been tested and verified. No unverified provider is advertised as working.

## Deploy

Import this repository into Vercel. Vercel detects the handlers in the `api/` directory automatically.
