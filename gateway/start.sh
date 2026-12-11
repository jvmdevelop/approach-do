export GATEWAY_BIND="0.0.0.0:${PORT:-8787}"

if [ -z "$BACKUP_BUCKET" ]; then
  exec mydoc-gateway
fi

if litestream restore -if-db-not-exists -if-replica-exists "$GATEWAY_DB"; then
  exec litestream replicate -exec mydoc-gateway
fi

echo "database restore failed, running without backup" >&2
exec mydoc-gateway
