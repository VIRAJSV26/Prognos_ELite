FROM python:3.11-slim
WORKDIR /app
COPY backend /app/backend
RUN pip install --no-cache-dir /app/backend
COPY scripts /app/scripts
COPY data /app/data
ENV PYTHONPATH=/app/backend
