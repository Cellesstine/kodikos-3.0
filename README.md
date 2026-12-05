# Kodikos 3.0 (Ontrack) — Django backend + React frontend

```
kodikos-3.0-sas/
├── src/        Django REST API  (http://127.0.0.1:8000)
├── devF/       React + Vite UI  (http://localhost:5173)
├── dev.sh      starts both, runs migrations and seeds demo data
└── .requirements/requirements.txt
```

## How they are linked
The UI calls `/api/...`. Vite (`devF/vite.config.js`) proxies `/api` to Django
(`VITE_BACKEND_URL`, default `http://127.0.0.1:8000`) and strips the `/api` prefix.
`devF/.env` sets `VITE_API_BASE_URL=/api`. The UI sends the `X-Company-Id` header, which
Django reads in `apps/core/permissions.py`.

## Run (Linux / Fedora)
Needs Python 3.12+ and Node 20+.

```bash
cd kodikos-3.0-sas
python3 -m venv .venv
.venv/bin/pip install -r .requirements/requirements.txt
npm --prefix devF install
cp src/.env.example src/.env      # put your NEW Groq key here (only used by /lmodel/quest/)
./dev.sh
```
Open http://localhost:5173 . Backend check: http://127.0.0.1:8000/

Manual alternative (two terminals):
```bash
.venv/bin/python src/manage.py migrate && .venv/bin/python src/manage.py seed_demo
.venv/bin/python src/manage.py runserver 127.0.0.1:8000
npm --prefix devF run dev
```
Tests: `.venv/bin/python src/manage.py test apps`
