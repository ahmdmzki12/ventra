# ADR-0001 — Initial stack (proposed, 11 Dec 2026)
Status: proposed; confirm in Phase 0 with the team.
- Backend: Python 3.10+, FastAPI, Pydantic. Deterministic logic isolated in `ventra_core` (no network, no LLM).
- Frontend: Next.js + TypeScript + Tailwind (`frontend/`, not yet created).
- Data: Supabase (PostgreSQL, Auth, private Storage). `supabase/migrations/0001_init.sql` is **untested** until run against a real project.
- Orchestration (LangGraph) and the LLM/search adapters are Phase 3-4 and are intentionally absent.
- Auth is a development-only placeholder (`X-Dev-User`, only when `APP_ENV=development`).
- `InMemoryRepo` is for tests/dev only; it is not persistence.
