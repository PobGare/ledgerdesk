#!/bin/sh
set -eu
: "${DATABASE:?Set a persistent PostgreSQL application connection}"
: "${AUTH_DATABASE:?Set the authentication connection}"
: "${KEY_ENCRYPTION:?Set the stable key-encryption secret}"
: "${PUBLIC_ORIGIN:?Set the HTTPS frontend origin}"
export ASPNETCORE_URLS="http://0.0.0.0:${PORT:-10000}"
exec dotnet Ledgerdesk.dll
