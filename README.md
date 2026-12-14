# Dune Edu

School results app built on the Dune engine ([dune_v1](https://github.com/metafounder10/dune_v1)).
Phase 1 is a pilot for one school: Class 11 and 12, Tamil Nadu State Board groups, made-up data only.

## What it does

- **Principal / correspondent (admin):** whole-school dashboard, every class and student, data uploads with row-level checks.
- **Teacher:** home page with their own classes and students who need attention; can correct marks only for the subjects they teach. Every correction is kept with who, when and why.
- **Parent:** sees only their own ward(s).
- **Set up (principal):** school details and calendar, classes and groups, starting lists from Excel or CSV (checked before saving), sign-ins in bulk with printable slips, and a go-live checklist. Everyone picks their own password at first sign-in.
- **Ask Dune:** questions in plain words, answered only from results the user is allowed to see.

Access rules are enforced in the engine (in SQL), not only in the UI. A teacher or parent asking for a student outside their scope gets "not found".

## How it fits together

```
browser ──> dune_edu backend (FastAPI, users + login) ──API──> Dune engine (dune_v1, Postgres)
```

The backend keeps users and parent–ward links, builds each user's scope from the engine's teaching assignments,
and calls the engine with the product's API key. Marks, the analytics mart and Ask Dune all live in the engine.

## Run it locally

1. Start the engine and load the sample school (see the dune_v1 README): it serves on `http://localhost:8100`.
2. Backend:
   ```
   cd backend
   pip install -r requirements.txt
   python -m app.seed          # demo users, password demo123
   uvicorn app.main:app --port 8000
   ```
3. Frontend:
   ```
   cd frontend
   npm install
   npm run dev                 # http://localhost:5173, proxies /api to :8000
   ```
   or `npm run build` and the backend serves `frontend/dist` itself.

Demo users: `principal`, `correspondent`, teachers by last name (e.g. `ganesh` for Maths, `kalaiselvi` for Botany and Zoology),
`parent1` (twins in 11-A), `parent2` (12-B). Password `demo123` for all.

Settings use the `EDU_` prefix (`EDU_DUNE_URL`, `EDU_DUNE_KEY`, `EDU_JWT_SECRET`, `EDU_DATABASE_URL`). Change the JWT secret before any real use.

## Install at a school

See [deploy/README.md](deploy/README.md): Docker Compose on the school's own computer, a first-admin command,
the go-live checklist under **Set up**, and daily backups.

## Click-through preview

`npm run build:demo` makes one self-contained page (`frontend/dist-demo/dune-edu-preview.html`) that runs without the
engine, on a snapshot of the sample school with a role switcher at the top. To refresh the snapshot, run the full stack
and then `python scripts/capture_demo.py` from `frontend/`. Mark corrections in the preview stay in the browser tab.

## Tests

```
cd backend && DUNE_V1_PATH=../../dune_v1 DUNE_DATABASE_URL=postgresql+psycopg://... pytest
```
