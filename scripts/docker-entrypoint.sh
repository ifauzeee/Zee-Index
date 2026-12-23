#!/bin/sh
set -e

if [ -n "$DATABASE_URL" ]; then
  echo "Checking database existence..."
  # A symbol in the password that is not percent-encoded splits the URL in the
  # wrong place, which otherwise shows up as an endless wait or a login error.
  AUTHORITY="${DATABASE_URL#*://}"
  AUTHORITY="${AUTHORITY%%[/?#]*}"
  if ! printf '%s' "$AUTHORITY" | grep -Eq '^([^@%]|%[0-9A-Fa-f]{2})+@[^@%]+$'; then
    echo "DATABASE_URL is not valid. This usually means the database password contains @ / ? # or %." >&2
    echo "Docker Compose: use only letters and digits in POSTGRES_PASSWORD. If the database already exists, change its password there too." >&2
    echo "Your own DATABASE_URL: percent-encode those characters, for example @ as %40." >&2
    exit 1
  fi

  # libpq rejects Prisma's own parameters, such as ?schema=public.
  DB_URL="${DATABASE_URL%%\?*}"
  DB_NAME="${DB_URL##*/}"
  ADMIN_URL="${DB_URL%/*}/postgres"

  echo "Waiting for postgres to be ready..."
  TRIES=0
  until pg_isready -d "$ADMIN_URL"; do
    TRIES=$((TRIES + 1))
    if [ "$TRIES" -ge 60 ]; then
      echo "PostgreSQL did not answer after 60 attempts. Check the host and port in DATABASE_URL and that the database is running." >&2
      exit 1
    fi
    sleep 1
  done

  echo "Ensuring database $DB_NAME exists..."
  DB_EXISTS=$(psql "$ADMIN_URL" -tAc "SELECT 1 FROM pg_database WHERE datname = '$DB_NAME'" 2>/dev/null || echo "0")
  if [ "$DB_EXISTS" != "1" ]; then
    echo "Creating database $DB_NAME..."
    psql "$ADMIN_URL" -c "CREATE DATABASE \"$DB_NAME\"" || echo "Database may already exist"
  fi
fi

echo "Running database migrations..."
if [ -d "prisma/migrations" ]; then
  prisma migrate deploy
else
  # Never fall back to "db push --accept-data-loss": a missing migrations
  # folder is a broken image, and that command can drop columns and data.
  echo "prisma/migrations is missing from the image; refusing to start." >&2
  exit 1
fi

exec "$@"
