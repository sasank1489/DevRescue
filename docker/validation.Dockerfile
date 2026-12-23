ARG NODE_BASE=node:24.19.0-alpine@sha256:d32cdf619f63fe0471182d08996dd516c6275bb5fd31ae06e55a570bd9e1ad43
FROM ${NODE_BASE}
LABEL devrescue.sandbox="checks-v1"
WORKDIR /opt/devrescue
COPY apps/demo/dist/fixture.js /opt/devrescue/fixture.mjs
COPY docker/validation-runner.mjs /opt/devrescue/runner.mjs
USER 65532:65532
ENTRYPOINT ["/usr/local/bin/node", "/opt/devrescue/runner.mjs"]
