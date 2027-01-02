# Putting it on the internet

The application with [log in](login.md), on a Linux server with a domain, HTTPS, and somebody who starts it again if it falls. It is one program:
there is nothing of Larimar to install on the server.

<picture><source srcset="img/production-light.webp" media="(prefers-color-scheme: light)"><img src="img/production-dark.webp" width="640" height="400" alt="Caddy in front, then the application and its database"></picture>

You need [Larimar](https://zerh.github.io/larimar/) and the command `larimar prisma` ([how to install it](../manual.md#the-command-larimar-prisma)). It is also [in Spanish](production.es.md).

## Build and copy

Build on the same system as the server, or an older one (the C library of the system must not be newer):

```sh
larimar prisma
larimar build
scp build/team server:/tmp/team
```

If the application has static files, copy `public/` too. On the server, the program goes with a user of its own, and the two C libraries
it uses:

```sh
sudo apt install mariadb-server libmariadb3 libsodium23 caddy
sudo useradd --system team
sudo install -D /tmp/team /srv/team/team
```

And the database, with the two `.sql` files of [the team](team.md) and [the log in](login.md).

## The secrets

In a file that only the administrator reads, never in the code or in git:

```sh
sudo install -m 600 /dev/null /etc/team.env
echo "PRISMA_SECRET=$(openssl rand -hex 32)" | sudo tee -a /etc/team.env > /dev/null
sudo nano /etc/team.env          # add the line DB_PASSWORD=...
```

## The service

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
journalctl -u team -f            # what the program writes
```

systemd starts it with the machine and again if it falls (`Restart=always`), and the rest closes what it does not need: the program cannot
write on the disk or see the homes of the users.

When it restarts, `Os.catchTermination()`, in `main`, lets the requests being answered end first.

## HTTPS

Prisma listens only inside the machine (`127.0.0.1`), and [Caddy](https://caddyserver.com) in front gets the certificate and renews it by itself.
Point the domain to the server, open the ports 80 and 443, and write:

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

The line of `Set-Cookie` marks the cookies as `Secure`, so that they never travel without HTTPS: Prisma, behind a proxy, does not know that there is.
WebSockets pass as they are.

## A new version

```sh
scp build/team server:/tmp/team
ssh -t server "sudo install /tmp/team /srv/team/team && sudo systemctl restart team"
```

It starts in milliseconds. And what matters most, a copy of the data each day, kept on another machine:

```sh
sudo mariadb-dump --single-transaction team | gzip > team-$(date +%F).sql.gz
```

The files of this tutorial: [`examples/login/deploy`](https://github.com/zerh/larimar-prisma/tree/main/examples/login/deploy).
