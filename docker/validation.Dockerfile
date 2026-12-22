ARG NODE_BASE=node:24.19.0-alpine
FROM ${NODE_BASE}
LABEL devrescue.sandbox="checks-v1"
WORKDIR /opt/devrescue
COPY apps/demo/dist/fixture.js /opt/devrescue/fixture.mjs
COPY docker/validation-runner.mjs /opt/devrescue/runner.mjs
USER 65532:65532
ENTRYPOINT ["/usr/local/bin/node", "/opt/devrescue/runner.mjs"]
