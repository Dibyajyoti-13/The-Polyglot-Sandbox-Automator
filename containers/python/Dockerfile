FROM python:3.12-alpine

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

# Create a non-root user/group
RUN addgroup -S runner \
  && adduser -S -G runner -h /sandbox runner

WORKDIR /sandbox

USER runner

# python3 - reads source code from stdin and executes it.
# No file volume mounts are needed — code is piped by the API.
CMD ["python3", "-"]
