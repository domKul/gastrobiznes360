FROM node:24-bookworm-slim AS frontend
WORKDIR /ui
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@10.32.1
COPY frontend/package.json frontend/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY frontend/app ./app
COPY frontend/next.config.mjs frontend/next-env.d.ts frontend/tsconfig.json ./
RUN pnpm build

FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
RUN apt-get update \
    && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-pol tesseract-ocr-eng libgl1 libglib2.0-0t64 \
    && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend backend
COPY manage.py .
COPY static static
COPY --from=frontend /ui/out frontend/out
CMD ["gunicorn","--bind","0.0.0.0:8000","--workers","2","--timeout","120","backend.wsgi:application"]
