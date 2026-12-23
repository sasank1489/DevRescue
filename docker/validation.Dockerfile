FROM node:24.24.0-alpine3.24@sha256:0a86784c21bbebb1d901d01fcfb06659da580c0d7e81a712d93e4fa2fb3a89f0 AS prepared
COPY docker/.validation-apk/*.apk /tmp/validation-apk/
RUN --network=none apk add --no-network \
    /tmp/validation-apk/busybox-1.37.0-r35.apk \
    /tmp/validation-apk/busybox-binsh-1.37.0-r35.apk \
    /tmp/validation-apk/ssl_client-1.37.0-r35.apk \
    /tmp/validation-apk/libcrypto3-3.5.10-r0.apk \
    /tmp/validation-apk/libssl3-3.5.10-r0.apk \
    /tmp/validation-apk/zlib-1.4-r0.apk \
    && rm -rf /tmp/validation-apk /usr/local/lib/node_modules /opt/yarn-v* \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
       /usr/local/bin/yarn /usr/local/bin/yarnpkg /usr/local/bin/docker-entrypoint.sh

# Carry forward the installed Alpine package database so the final runtime can be scanned.
FROM scratch
COPY --from=prepared / /
LABEL devrescue.sandbox="checks-v1"
WORKDIR /opt/devrescue
COPY apps/demo/dist/fixture.js /opt/devrescue/fixture.mjs
COPY docker/validation-runner.mjs /opt/devrescue/runner.mjs
USER 65532:65532
ENTRYPOINT ["/usr/local/bin/node", "/opt/devrescue/runner.mjs"]
