FROM node:22-alpine

# Disable npm update check noise inside the runner
ENV NPM_CONFIG_UPDATE_NOTIFIER=false
ENV NODE_ENV=production

# Create a non-root user identical to the Python runner convention
RUN addgroup -S runner \
  && adduser -S -G runner -h /sandbox runner

WORKDIR /sandbox

# Switch to non-root before the default command executes
USER runner

# The API mounts user code at /sandbox/main.js (read-only volume)
CMD ["node", "/sandbox/main.js"]
