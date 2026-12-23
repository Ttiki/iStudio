FROM eclipse-temurin:17-jdk-jammy AS build

RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /src

COPY build.sh update-ipathway.sh ./
COPY src/ ./src/

RUN chmod +x update-ipathway.sh \
    && sh build.sh

FROM eclipse-temurin:17-jre-jammy

WORKDIR /app

COPY --from=build --chown=10001:10001 /src/build/istudio.jar /app/istudio.jar

ENV ISTUDIO_HOST=0.0.0.0 \
    ISTUDIO_PORT=8765

USER 10001:10001

EXPOSE 8765

ENTRYPOINT ["java", "-Djava.awt.headless=true", "-jar", "/app/istudio.jar"]