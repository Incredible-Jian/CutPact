FROM node:22-bookworm-slim AS frontend
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/index.html web/vite.config.ts web/tsconfig.json ./
COPY web/src ./src
COPY cutpact/price_policy.json /cutpact/price_policy.json
COPY web/public ./public
RUN npm run build

FROM python:3.12-slim-bookworm AS service
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    CUTPACT_DATA=/var/lib/cutpact CUTPACT_MODELS=/opt/models \
    CUTPACT_BIND=0.0.0.0 CUTPACT_PORT=8793 HOME=/tmp
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libgl1 libglib2.0-0 libgomp1 ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd -g 11001 app && useradd -u 11001 -g app -M -s /usr/sbin/nologin app \
    && install -d -o app -g app /var/lib/cutpact /opt/models
COPY requirements.txt ./
RUN pip install --no-cache-dir --only-binary=:all: --disable-pip-version-check -r requirements.txt && pip check
COPY cutpact ./cutpact
COPY scripts ./scripts
COPY --from=frontend /web/dist ./web/dist
USER 11001:11001
EXPOSE 8793
HEALTHCHECK --interval=30s --timeout=6s --start-period=20s --retries=3 CMD ["python","-c","import urllib.request,json; assert json.load(urllib.request.urlopen('http://127.0.0.1:8793/api/health',timeout=4))['ok']"]
CMD ["python","-m","cutpact"]
