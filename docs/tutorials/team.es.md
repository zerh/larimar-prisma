# Una aplicación con MySQL o MariaDB

Un equipo guardado en una base de datos: una página que muestra sus miembros y un formulario para añadir nuevos.

<picture><source srcset="img/team-light.webp" media="(prefers-color-scheme: light)"><img src="img/team-dark.webp" width="640" height="400" alt="La lista del equipo y el formulario para añadir miembros"></picture>

**Requisitos:** [Larimar](https://zerh.github.io/larimar/) y el comando `larimar prisma` ([instrucciones de instalación](../manual.es.md#el-comando-larimar-prisma)). [Read it in English](team.md).

## Instalar la base de datos

Se necesitan el servidor MariaDB y su librería cliente de C, con la que se enlaza la aplicación.

**macOS**

```sh
brew install mariadb mariadb-connector-c
brew services start mariadb
```

**Windows (PowerShell)**

```powershell
winget install -e --id MariaDB.Server
winget install -e --id MSYS2.MSYS2
C:\msys64\usr\bin\pacman -S --needed mingw-w64-ucrt-x86_64-gcc mingw-w64-ucrt-x86_64-libmariadbclient
[Environment]::SetEnvironmentVariable("Path", [Environment]::GetEnvironmentVariable("Path", "User") + ";C:\msys64\ucrt64\bin", "User")
```

**Linux (Debian, Ubuntu)**

```sh
sudo apt install mariadb-server libmariadb-dev gcc
```

En Windows, [MSYS2](https://www.msys2.org) proporciona el compilador de C y la librería; la última línea los añade al `Path`, por lo que después hay que abrir una terminal nueva. Si el instalador de MariaDB pide una contraseña para `root`, consérvala: se usa en el paso siguiente.

## Crear el proyecto

```sh
larimar prisma new team
cd team
```

En `larimar.toml`, la sección `[c]` declara la librería, y cada sistema indica dónde está instalada:

**`larimar.toml`**

```toml
[c]
flags = ["-O2"]
system = ["mariadb"]

[c.linux]
include = ["/usr/include/mariadb"]

[c.macos]                      # Apple Silicon; with Intel, /usr/local instead of /opt/homebrew
include = ["/opt/homebrew/opt/mariadb-connector-c/include/mariadb"]
flags = ["-L/opt/homebrew/opt/mariadb-connector-c/lib"]

[c.windows]
include = ["C:/msys64/ucrt64/include/mariadb"]
```

Con la librería cliente propia de MySQL, se usa `mysqlclient` y su carpeta de cabeceras.

## Crear las tablas

**`team.sql`**

```sql
create database team character set utf8mb4;
create user 'team'@'localhost' identified by 'change-me';
grant select, insert, update, delete on team.* to 'team'@'localhost';

use team;
create table people (
    id int auto_increment primary key,
    name varchar(80) not null,
    role varchar(80) not null
);
insert into people (name, role) values ('Ana Peralta', 'Backend'), ('Luis Santana', 'Design');
```

Sustituye `change-me` por una contraseña propia y ejecuta el script:

**macOS**

```sh
mariadb < team.sql
```

**Windows (PowerShell)**

```powershell
Get-Content team.sql | & (Resolve-Path "C:\Program Files\MariaDB *\bin\mariadb.exe") -u root -p
```

**Linux (Debian, Ubuntu)**

```sh
sudo mariadb < team.sql
```

La aplicación dispone de su propio usuario de la base de datos, con permiso únicamente para leer y escribir en sus tablas.

## Conectar con la base de datos

Prisma no incluye un controlador de base de datos. El ejemplo de Larimar para MySQL es un módulo de unas 80 líneas que llama a la librería de C; descárgalo en el proyecto:

**macOS**

```sh
curl -o src/database.lar https://raw.githubusercontent.com/zerh/larimar/main/examples/mysql/src/database.lar
```

**Windows (PowerShell)**

```powershell
curl.exe -o src/database.lar https://raw.githubusercontent.com/zerh/larimar/main/examples/mysql/src/database.lar
```

**Linux (Debian, Ubuntu)**

```sh
curl -o src/database.lar https://raw.githubusercontent.com/zerh/larimar/main/examples/mysql/src/database.lar
```

Ofrece `open(...)` y una clase `Database` con un método, `query(sql, values)`. Con él, las consultas de la aplicación son breves:

**`src/models.lar`**

```larimar
public class Person {
    let name: String;
    let role: String;
}
```

**`src/people.lar`**

```larimar
import std.os as Os;
import database { open, Database, DatabaseError };
import models { Person };

/** A connection for this request: it closes by itself when the function that asked for it ends. */
function connect(): Database throws DatabaseError {
    return open("127.0.0.1", 3306, "team", Os.env("DB_PASSWORD") ?? "", "team");
}

public function everyone(): Person[*] throws DatabaseError {
    let people: Person[*] = [];
    for (row in connect().query("select name, role from people order by name", [])) {
        people.push(Person { name: row[0]!, role: row[1]! });
    }
    return people;
}

public function add(name: String, role: String): void throws DatabaseError {
    connect().query("insert into people (name, role) values (?, ?)", [name, role]);
}
```

- **Los valores se pasan por separado, mediante cada `?`**, y nunca se concatenan en el SQL. Así se evita la inyección de SQL, y un nombre como `O'Neill` no requiere ningún tratamiento especial.
- **Cada petición abre su propia conexión**, porque una conexión pertenece a un solo hilo. Se cierra automáticamente al terminar la función.
- **La contraseña se lee del entorno**, no del código fuente.

## La página

El layout es el del [tutorial del buscador](search.es.md):

**macOS**

```sh
curl -o templates/base.html https://raw.githubusercontent.com/zerh/larimar-prisma/main/examples/team/templates/base.html
```

**Windows (PowerShell)**

```powershell
curl.exe -o templates/base.html https://raw.githubusercontent.com/zerh/larimar-prisma/main/examples/team/templates/base.html
```

**Linux (Debian, Ubuntu)**

```sh
curl -o templates/base.html https://raw.githubusercontent.com/zerh/larimar-prisma/main/examples/team/templates/base.html
```

La lista y el formulario:

**`templates/people.html`**

```html
{@models.Person[] people}
{@String token}
{@String problem}
{#include base}
  {#title}Team{/title}
  <h1 class="text-2xl font-bold">Team</h1>

  <ul class="my-4 divide-y divide-slate-500/20">
    {#for p in people}
      <li class="flex justify-between py-3">
        <b class="font-medium">{p.name}</b>
        <span class="text-slate-500">{p.role}</span>
      </li>
    {/for}
  </ul>

  {#if problem.length > 0}
    <p role="alert" class="my-3 text-red-600 dark:text-red-400">{problem}</p>
  {/if}
  <form method="post" action="/people" class="flex gap-2">
    <input type="hidden" name="_csrf" value="{token}">
    <input name="name" placeholder="Name" aria-label="Name" maxlength="80" required
           class="min-w-0 flex-1 rounded-lg p-3 bg-slate-100 dark:bg-slate-800">
    <input name="role" placeholder="Role" aria-label="Role" maxlength="80" required
           class="min-w-0 flex-1 rounded-lg p-3 bg-slate-100 dark:bg-slate-800">
    <button class="rounded-lg px-4 bg-indigo-600 text-white">Add</button>
  </form>
{/include}
```

## El servidor

**`src/main.lar`**

```larimar
import prisma;
import prisma { Router, Context, Controller };
import std.net { NetError };
import std.net as Net;
import std.io.console as Console;
import database { DatabaseError };
import models { Person };
import people { everyone, add };
import templates.people as View;

class People implements Controller {
    override function routes(r: Router in self): void {
        r.csrf();
        r.get("/", self::list);
        r.post("/", self::create);
    }

    function list(ctx: Context): void { self.page(ctx, ""); }

    function create(ctx: Context): void {
        let name: String = (ctx.form("name") ?? "").trim();
        let role: String = (ctx.form("role") ?? "").trim();
        if (name == "" || role == "" || name.length > 80 || role.length > 80) {
            ctx.status(422);
            self.page(ctx, "Write a name and a role, of up to 80 characters.");
            return;
        }
        try {
            add(name, role);
            ctx.redirect("/people");
        } catch (DatabaseError e) {
            self.failed(ctx, e);
        }
    }

    function page(ctx: Context, problem: String): void {
        try {
            let people: Person[*] = everyone();
            ctx.render(View.Page { people: people, token: ctx.csrfToken(), problem: problem });
        } catch (DatabaseError e) {
            self.failed(ctx, e);
        }
    }

    /** What happened goes to the error output of the server; the person only sees that it is not their fault. */
    function failed(ctx: Context, e: DatabaseError): void {
        switch (e) {
            case CannotOpen -> Console.printError("database: cannot connect");
            case BadQuery { why } -> Console.printError("database: ${why}");
        }
        ctx.status(503);
        ctx.text("We cannot reach our data right now. Try again in a moment.");
    }
}

function main(): int32 {
    try {
        prisma.start({
            port: 8080,
            routes: (r: Router) -> {
                r.controller("/people", People {});
            }
        });
    } catch (NetError e) {
        println("prisma: ${Net.message(e)}");
        return 1;
    }
    return 0;
}
```

- **`r.csrf()`** rechaza cualquier formulario que no provenga de las páginas de la aplicación; ese es el propósito del campo `_csrf`.
- **Después de insertar, el handler redirige**, de modo que recargar la página no vuelve a enviar el formulario.
- **Si la base de datos no está disponible**, la causa se escribe en el registro del servidor y el usuario recibe una respuesta 503.

## Ejecutar la aplicación

**macOS**

```sh
DB_PASSWORD=change-me larimar prisma dev
```

**Windows (PowerShell)**

```powershell
$env:DB_PASSWORD = "change-me"
larimar prisma dev
```

**Linux (Debian, Ubuntu)**

```sh
DB_PASSWORD=change-me larimar prisma dev
```

Abre `http://localhost:8080/people`.

## Usar SQLite

Para una aplicación pequeña, SQLite no necesita servidor: toda la base de datos es un archivo. Se usa en [el tutorial de la API REST](api.es.md). En esta aplicación, toma el `database.lar` de ese tutorial, define `system = ["sqlite3"]` y haz que `connect()` devuelva `open("team.db")`. En la tabla, `id` es `integer primary key`.

---

Código completo: [`examples/team`](https://github.com/zerh/larimar-prisma/tree/main/examples/team).
