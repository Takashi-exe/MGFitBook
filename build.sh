#!/usr/bin/env bash
# Render build script for the MG Fit Book web service (see render.yaml).
# Runs from the repository root on every deploy.
set -o errexit
set -o pipefail

echo "==> Building the frontend (Vite + PWA)"
cd frontend
npm ci --include=dev
npm run build
cd ..

echo "==> Installing backend dependencies"
python -m pip install --upgrade pip
python -m pip install -r backend/requirements.txt

cd backend

echo "==> Collecting Django static files (admin, WhiteNoise)"
python manage.py collectstatic --no-input

echo "==> Applying database migrations"
python manage.py migrate --noinput

echo "==> Ensuring the fixed measurement fields exist"
# On the first deploy there is no designer account yet, so this is a no-op;
# create_designer (run from a laptop against Neon) seeds the fields for it.
python manage.py seed_fields --skip-if-no-users

echo "==> Build complete"
