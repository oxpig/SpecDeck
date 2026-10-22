FROM node:22-bookworm-slim
ARG CODEX_VERSION=0.163.0
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git ripgrep libxrender1 libxext6 libglib2.0-0 libsm6 && rm -rf /var/lib/apt/lists/*
RUN npm install -g @openai/codex@${CODEX_VERSION}
ENV SPECDECK_SCIENCE_HOME=/opt/specdeck-science
COPY plugin/runtime /opt/runtime-plugin/runtime
COPY plugin/src/science-runtime.mjs plugin/src/paths.mjs /opt/runtime-plugin/src/
COPY plugin/scripts/science.mjs /opt/runtime-plugin/scripts/
RUN node /opt/runtime-plugin/scripts/science.mjs runtime setup
WORKDIR /workspace
