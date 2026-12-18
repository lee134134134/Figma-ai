FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY apps/ai-service/requirements.txt ./requirements.txt
# Install Chromium + system deps manually: playwright 1.49.1's --with-deps uses
# obsolete ttf-* package names that fail on Debian trixie (python:3.12-slim).
RUN pip install --no-cache-dir -r requirements.txt \
    && apt-get update \
    && apt-get install -y --no-install-recommends \
       libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libatspi2.0-0t64 \
       libcairo2 libcups2t64 libdbus-1-3 libdrm2 libgbm1 libglib2.0-0t64 \
       libnspr4 libnss3 libpango-1.0-0 libx11-6 libxcb1 libxcomposite1 \
       libxdamage1 libxext6 libxfixes3 libxkbcommon0 libxrandr2 libxshmfence1 \
       fonts-liberation fonts-noto-color-emoji fonts-unifont \
    && playwright install chromium \
    && apt-get clean && rm -rf /var/lib/apt/lists/*
COPY apps/ai-service/app ./app
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
