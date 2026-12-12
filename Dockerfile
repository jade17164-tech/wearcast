FROM python:3.13-slim
WORKDIR /app
COPY wearcast_fitting.py wearcast_accounts.py wearcast-sample.html wearcast-auth.html ./
COPY wearcast-landing.html ./
COPY landing-assets ./landing-assets
COPY cloud/server.py ./cloud/server.py
ENV PYTHONDONTWRITEBYTECODE=1 WEARCAST_PORT=8080 WEARCAST_PUBLIC_ORIGIN=https://wearcast.jade17164.workers.dev WEARCAST_ACCOUNTS_STORE=d1
USER 65534:65534
EXPOSE 8080
CMD ["python", "-u", "cloud/server.py"]
