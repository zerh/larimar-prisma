# Deploying to production

The application of [the login tutorial](login.md) on a Linux server, with a domain, HTTPS, automatic restarts and backups. You can develop on macOS, Windows or Linux; the server runs Linux.

<picture><source srcset="img/production-light.webp" media="(prefers-color-scheme: light)"><img src="img/production-dark.webp" width="640" height="400" alt="Caddy in front of the application, which uses MariaDB"></picture>

**Requirements:** [Larimar](https://zerh.github.io/larimar/) and the `larimar prisma` command ([installation](../manual.md#the-command-larimar-prisma)). [Léelo en español](production.es.md).

## Build for the server

The result is a single executable: Larimar does not need to be installed on the server. It must be built for the same system as the server, so on macOS and Windows it is built inside a Linux container, with [Docker](https://www.docker.com/products/docker-desktop/). On Linux, build on the same distribution and version as the server.

**`deploy/Dockerfile`**

```dockerfile
# Builds the application for the server from macOS or Windows: the program it makes is a Linux one.
# Use the same distribution and version as the server.
FROM ubuntu:24.04
RUN apt-get update && apt-get install -y curl git gcc libmariadb-dev libsodium-dev
RUN curl -fsSL https://zerh.github.io/larimar/install.sh | sh
ENV PATH="/root/.larimar/bin:${PATH}"
RUN git clone --depth 1 https://github.com/zerh/larimar-prisma /opt/larimar-prisma \
 && larimar run /opt/larimar-prisma/tools/prisma -- install
WORKDIR /work
```

Run these commands from the folder that contains both `larimar-prisma` and `team`, because the project refers to Prisma by its relative path:

**macOS**

```sh
docker build --platform linux/amd64 -t larimar-build team/deploy
docker run --rm --platform linux/amd64 -v "$PWD:/work" -w /work/team larimar-build \
  sh -c "larimar prisma && larimar build"
scp team/build/team server:/tmp/team
```

**Windows (PowerShell)**

```powershell
docker build --platform linux/amd64 -t larimar-build team/deploy
docker run --rm --platform linux/amd64 -v "${PWD}:/work" -w /work/team larimar-build `
  sh -c "larimar prisma && larimar build"
scp team/build/team server:/tmp/team
```

**Linux (Debian, Ubuntu)**

```sh
cd team
larimar prisma && larimar build
scp build/team server:/tmp/team
```

For a server with an ARM processor, use `linux/arm64`. If the application serves static files, copy the `public/` folder as well.

## Prepare the server

From here on, every command runs on the server. Install the database, the libraries the application uses and the web server, and create a dedicated system user:

```sh
sudo apt install mariadb-server libmariadb3 libsodium23 caddy
sudo useradd --system team
sudo install -D /tmp/team /srv/team/team
```

Create the database with the scripts of the previous tutorials, `team.sql` and `users.sql`.

## Store the secrets

Keep the passwords in a file that only the administrator can read, never in the source code or in the repository:

```sh
sudo install -m 600 /dev/null /etc/team.env
echo "PRISMA_SECRET=$(openssl rand -hex 32)" | sudo tee -a /etc/team.env > /dev/null
sudo nano /etc/team.env          # add the line DB_PASSWORD=...
```

## Run it as a service

**`/etc/systemd/system/team.service`**

```ini
[Unit]
Description=Team
After=network.target mariadb.service

[Service]
ExecStart=/srv/team/team
WorkingDirectory=/srv/team
EnvironmentFile=/etc/team.env
User=team
Restart=always
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now team
journalctl -u team -f            # follow the log of the application
```

systemd starts the application with the server and restarts it if it fails (`Restart=always`). The remaining options reduce its privileges: it cannot write to the disk or access the home folders of other users. When the service restarts, `Os.catchTermination()` in `main` allows the requests in progress to finish first.

## Enable HTTPS

Prisma only accepts connections from the server itself (`127.0.0.1`). [Caddy](https://caddyserver.com) receives the public traffic, and obtains and renews the certificate automatically. Point the domain to the server, open ports 80 and 443, and configure it:

**`/etc/caddy/Caddyfile`**

```
team.example.com {
	header Strict-Transport-Security "max-age=31536000"
	reverse_proxy 127.0.0.1:8080 {
		header_down Set-Cookie "^(.*)$" "$1; Secure"
	}
}
```

```sh
sudo systemctl reload caddy
```

The `Set-Cookie` line marks the cookies as `Secure`, so that the browser only sends them over HTTPS. WebSockets need no additional configuration.

## Publish a new version

Build it again, copy it and restart the service:

```sh
scp team/build/team server:/tmp/team
ssh -t server "sudo install /tmp/team /srv/team/team && sudo systemctl restart team"
```

## Back up the database

Schedule a daily backup and store it on a different machine:

```sh
sudo mariadb-dump --single-transaction team | gzip > team-$(date +%F).sql.gz
```

---

Complete code: [`examples/login/deploy`](https://github.com/zerh/larimar-prisma/tree/main/examples/login/deploy).
