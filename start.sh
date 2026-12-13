#!/bin/sh
set -eu
export ASPNETCORE_URLS="http://0.0.0.0:${PORT:-10000}"
if [ -z "${DATABASE:-}" ]; then
  export PGDATA="$(mktemp -d)"
  initdb -D "$PGDATA" --encoding=UTF8 --auth-local=peer --auth-host=reject
  pg_ctl -D "$PGDATA" -o "-k $PGDATA -c listen_addresses='' -c shared_buffers=24MB -c max_connections=24" -w start
  export DATABASE="Host=$PGDATA;Username=postgres;Database=postgres;Maximum Pool Size=10"
fi
exec ./Ledgerdesk
