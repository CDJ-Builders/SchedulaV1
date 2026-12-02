# SchedulaML inference service (FastAPI). Build context: ./schedulaml
#   docker build -t schedula-ml ./schedulaml
# Python 3.15; model_loader.py pins the validated Python and ML dependency set.
FROM python:3.15-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# LightGBM needs the OpenMP runtime, which the slim image does not ship.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /srv

# Runtime dependencies only: pytest and httpx are test tools.
COPY requirements.txt .
RUN grep -vE '^(pytest|httpx)==' requirements.txt > requirements.runtime.txt \
    && pip install -r requirements.runtime.txt

COPY app app
COPY artifacts artifacts

RUN useradd --system --create-home --uid 10001 schedula
USER schedula

EXPOSE 8001

# /healthz is unauthenticated liveness (see docs/plans/DEPLOYMENT_PLAN.md task ML-1).
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD python -c "import os,urllib.request as u; u.urlopen('http://127.0.0.1:%s/healthz' % os.getenv('PORT','8001'), timeout=4)" || exit 1

# Render injects PORT; default 8001 locally. Shell form so ${PORT} expands.
CMD uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8001}
