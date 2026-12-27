FROM node:22-trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends stockfish && apt-get clean
WORKDIR /app
COPY app/src/main/assets/vendor/chess.mjs app/src/main/assets/vendor/openings.json app/src/main/assets/vendor/
COPY app/src/main/assets/core.mjs app/src/main/assets/review.mjs app/src/main/assets/engine.mjs app/src/main/assets/
COPY guest/*.mjs guest/
USER node
CMD ["node","guest/main.mjs"]
