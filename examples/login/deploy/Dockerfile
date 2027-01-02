# Builds the application for the server from macOS or Windows: the program it makes is a Linux one.
# Use the same distribution and version as the server.
FROM ubuntu:24.04
RUN apt-get update && apt-get install -y curl git gcc libmariadb-dev libsodium-dev
RUN curl -fsSL https://zerh.github.io/larimar/install.sh | sh
ENV PATH="/root/.larimar/bin:${PATH}"
RUN git clone --depth 1 https://github.com/zerh/larimar-prisma /opt/larimar-prisma \
 && larimar run /opt/larimar-prisma/tools/prisma -- install
WORKDIR /work
