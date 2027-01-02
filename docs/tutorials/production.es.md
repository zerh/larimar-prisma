# Ponerla en internet

La aplicación con [inicio de sesión](login.es.md), en un servidor Linux con dominio, HTTPS, y alguien que la levante si se cae. Es un solo programa: en el
servidor no hay que instalar nada de Larimar.

<picture><source srcset="img/production-light.webp" media="(prefers-color-scheme: light)"><img src="img/production-dark.webp" width="640" height="400" alt="Caddy delante, después la aplicación y su base de datos"></picture>

Necesitas [Larimar](https://zerh.github.io/larimar/) y el comando `larimar prisma` ([cómo se instala](../manual.es.md#el-comando-larimar-prisma)). También está [en inglés](production.md).

## Compilar y copiar

Compila en el mismo sistema que el del servidor, o en uno más viejo (la librería de C del sistema no puede ser más nueva):

```sh
larimar prisma
larimar build
scp build/team servidor:/tmp/team
```

Si la aplicación tiene archivos estáticos, copia también `public/`. En el servidor, el programa va con un usuario propio, y las dos
librerías de C que usa:

```sh
sudo apt install mariadb-server libmariadb3 libsodium23 caddy
sudo useradd --system team
sudo install -D /tmp/team /srv/team/team
```

Y la base de datos, con los dos archivos `.sql`: el del [equipo](team.es.md) y el del [inicio de sesión](login.es.md).

## Los secretos

En un archivo que solo lee el administrador, nunca en el código ni en git:

```sh
sudo install -m 600 /dev/null /etc/team.env
echo "PRISMA_SECRET=$(openssl rand -hex 32)" | sudo tee -a /etc/team.env > /dev/null
sudo nano /etc/team.env          # añade la línea DB_PASSWORD=...
```

## El servicio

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
journalctl -u team -f            # lo que escribe el programa
```

systemd la arranca con la máquina y otra vez si se cae (`Restart=always`), y el resto cierra lo que no necesita: el programa no puede
escribir en el disco ni ver las carpetas de los usuarios.

Al reiniciar, `Os.catchTermination()`, en `main`, deja terminar primero las peticiones que se están respondiendo.

## HTTPS

Prisma escucha solo dentro de la máquina (`127.0.0.1`), y [Caddy](https://caddyserver.com) delante consigue el certificado y lo renueva solo.
Apunta el dominio al servidor, abre los puertos 80 y 443, y escribe:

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

La línea de `Set-Cookie` marca las cookies como `Secure`, para que nunca viajen sin HTTPS: Prisma, detrás de un proxy, no sabe que lo hay.
Los WebSockets pasan tal cual.

## Una versión nueva

```sh
scp build/team servidor:/tmp/team
ssh -t servidor "sudo install /tmp/team /srv/team/team && sudo systemctl restart team"
```

Arranca en milisegundos. Y lo más importante, una copia de los datos cada día, guardada en otra máquina:

```sh
sudo mariadb-dump --single-transaction team | gzip > team-$(date +%F).sql.gz
```

Los archivos de este tutorial: [`examples/login/deploy`](https://github.com/zerh/larimar-prisma/tree/main/examples/login/deploy).
