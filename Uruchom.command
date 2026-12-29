#!/bin/zsh
set -eu
cd "${0:A:h}"
umask 077
if [[ ! -f .env ]]; then
  {
    echo "POSTGRES_PASSWORD=$(openssl rand -hex 32)"
    echo "DJANGO_SECRET_KEY=$(openssl rand -hex 48)"
  } > .env
fi
docker compose up -d --build
echo "GastroBiznes360: http://127.0.0.1:8765/"
