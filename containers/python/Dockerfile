FROM python:3.12-alpine

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

RUN addgroup -S runner \
  && adduser -S -G runner -h /sandbox runner

WORKDIR /sandbox

USER runner

CMD ["python", "/sandbox/main.py"]
