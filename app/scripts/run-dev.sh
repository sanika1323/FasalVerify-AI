#!/usr/bin/env sh
# FasalVerify AI: local development on macOS / Linux
set -eu
cd "$(dirname "$0")/.."
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip install --quiet -r backend/requirements.txt
(cd frontend && npm install --no-audit --no-fund)
(cd frontend && node build.mjs)
echo "FasalVerify AI is starting at http://localhost:8000  (Ctrl+C to stop)"
echo "Demo sign-in: officer.amravati@fasalverify.demo / FasalVerify@2026"
cd backend && ../.venv/bin/python -m uvicorn app.main:app --reload --port 8000
