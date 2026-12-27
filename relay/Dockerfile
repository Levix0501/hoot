# Built from the root of the repository:
#
#   docker build -t hoot-relay -f relay/Dockerfile .
FROM node:24-alpine
WORKDIR /hoot
COPY package.json ./
COPY src/main/remote/certificate.ts src/main/remote/
COPY src/shared/relay.ts src/shared/
COPY relay/*.ts relay/
USER node
EXPOSE 4678
CMD ["node", "relay/main.ts"]
