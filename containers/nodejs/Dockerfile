FROM node:22-alpine

ENV NPM_CONFIG_UPDATE_NOTIFIER=false
ENV NODE_ENV=production

# Create a non-root user/group
RUN addgroup -S runner \
  && adduser -S -G runner -h /sandbox runner

WORKDIR /sandbox

USER runner

# node - reads source code from stdin and executes it (Node.js 16+).
# No file volume mounts are needed — code is piped by the API.
CMD ["node", "-"]
