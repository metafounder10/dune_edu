# Dune Edu app: the built screens plus the backend, in one image. Build from the dune_edu folder:
#   docker build -f deploy/Dockerfile -t dune-edu .
FROM node:22-slim AS screens
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
WORKDIR /app/backend
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ ./
COPY --from=screens /src/dist /app/frontend/dist
ENV EDU_DATABASE_URL=sqlite:////data/dune_edu.db
VOLUME /data
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
