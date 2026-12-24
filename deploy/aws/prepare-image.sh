#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."

# Fetch approved inputs before the offline build. The runtime never pulls.
docker --host unix:///var/run/docker.sock pull --platform linux/amd64 \
  node:24.24.0-alpine3.24@sha256:0a86784c21bbebb1d901d01fcfb06659da580c0d7e81a712d93e4fa2fb3a89f0
/opt/node/bin/node scripts/prepare-validation.mjs
docker --host unix:///var/run/docker.sock build --pull=false --network none --platform linux/amd64 \
  -f docker/validation.Dockerfile -t devrescue-validation:local .
docker --host unix:///var/run/docker.sock image inspect --format '{{.Id}}' devrescue-validation:local
