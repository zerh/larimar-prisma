# Despliegue en producción

La aplicación del [tutorial de inicio de sesión](login.es.md) en un servidor Linux, con dominio, HTTPS, reinicio automático y copias de seguridad. Puedes desarrollar en macOS, Windows o Linux; el servidor ejecuta Linux.

<picture><source srcset="img/production-light.webp" media="(prefers-color-scheme: light)"><img src="img/production-dark.webp" width="640" height="400" alt="Caddy delante de la aplicación, que usa MariaDB"></picture>

**Requisitos:** [Larimar](https://zerh.github.io/larimar/) y el comando `larimar prisma` ([instrucciones de instalación](../manual.es.md#el-comando-larimar-prisma)). [Read it in English](production.md).

## Compilar para el servidor

El resultado es un único ejecutable: no es necesario instalar Larimar en el servidor. Debe compilarse para el mismo sistema que el servidor, por lo que en macOS y Windows se compila dentro de un contenedor de Linux, con [Docker](https://www.docker.com/products/docker-desktop/). En Linux, compila en la misma distribución y versión que el servidor.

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

Ejecuta estos comandos desde la carpeta que contiene tanto `larimar-prisma` como `team`, porque el proyecto hace referencia a Prisma por su ruta relativa:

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

Para un servidor con procesador ARM, usa `linux/arm64`. Si la aplicación sirve archivos estáticos, copia también la carpeta `public/`.

## Preparar el servidor

A partir de aquí, todos los comandos se ejecutan en el servidor. Instala la base de datos, las librerías que usa la aplicación y el servidor web, y crea un usuario del sistema dedicado:

```sh
sudo apt install mariadb-server libmariadb3 libsodium23 caddy
sudo useradd --system team
sudo install -D /tmp/team /srv/team/team
```

Crea la base de datos con los scripts de los tutoriales anteriores, `team.sql` y `users.sql`.

## Guardar los secretos

Conserva las contraseñas en un archivo que solo pueda leer el administrador, nunca en el código fuente ni en el repositorio:

```sh
sudo install -m 600 /dev/null /etc/team.env
echo "PRISMA_SECRET=$(openssl rand -hex 32)" | sudo tee -a /etc/team.env > /dev/null
sudo nano /etc/team.env          # añade la línea DB_PASSWORD=...
```

## Ejecutarla como servicio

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
journalctl -u team -f            # muestra el registro de la aplicación
```

systemd inicia la aplicación con el servidor y la reinicia si falla (`Restart=always`). Las demás opciones reducen sus privilegios: no puede escribir en el disco ni acceder a las carpetas personales de otros usuarios. Al reiniciar el servicio, `Os.catchTermination()` en `main` permite que terminen primero las peticiones en curso.

## Habilitar HTTPS

Prisma solo acepta conexiones desde el propio servidor (`127.0.0.1`). [Caddy](https://caddyserver.com) recibe el tráfico público, y obtiene y renueva el certificado automáticamente. Apunta el dominio al servidor, abre los puertos 80 y 443, y configúralo:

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

La línea `Set-Cookie` marca las cookies como `Secure`, para que el navegador solo las envíe por HTTPS. Los WebSockets no requieren configuración adicional.

## Publicar una versión nueva

Compila de nuevo, copia el ejecutable y reinicia el servicio:

```sh
scp team/build/team server:/tmp/team
ssh -t server "sudo install /tmp/team /srv/team/team && sudo systemctl restart team"
```

## Copias de seguridad de la base de datos

Programa una copia diaria y guárdala en otra máquina:

```sh
sudo mariadb-dump --single-transaction team | gzip > team-$(date +%F).sql.gz
```

---

Código completo: [`examples/login/deploy`](https://github.com/zerh/larimar-prisma/tree/main/examples/login/deploy).
