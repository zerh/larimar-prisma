# Una aplicación con MySQL o MariaDB

Un equipo guardado en una base de datos: una página que lo muestra, y un formulario que añade personas.

<picture><source srcset="img/team-light.webp" media="(prefers-color-scheme: light)"><img src="img/team-dark.webp" width="640" height="400" alt="La lista del equipo y el formulario para añadir"></picture>

Necesitas [Larimar](https://zerh.github.io/larimar/) y el comando `larimar prisma` ([cómo se instala](../manual.es.md#el-comando-larimar-prisma)). También está [en inglés](team.md).

## La base de datos

En Debian y Ubuntu, el servidor y la librería de C que usará el programa:

```sh
sudo apt install mariadb-server libmariadb-dev
```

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

Pon una contraseña tuya en lugar de `change-me`, y ejecútalo:

```sh
sudo mariadb < team.sql
```

La aplicación tiene un usuario propio, que solo puede leer y escribir en sus tablas.

## El proyecto

```sh
larimar prisma new team
cd team
```

Prisma no trae base de datos: el programa habla con la librería de C. En `larimar.toml`, `[c]` dice con cuál:

**`larimar.toml`**

```toml
[c]
flags = ["-O2"]
include = ["/usr/include/mariadb"]
system = ["mariadb"]
```

Con el cliente propio de MySQL son `/usr/include/mysql` y `mysqlclient`; en otro sistema,
`mariadb_config --include --libs` dice dónde está.

Lo que habla con ella es un módulo de unas 80 líneas que ya está escrito, un ejemplo de Larimar. Cópialo:

```sh
curl -o src/database.lar https://raw.githubusercontent.com/zerh/larimar/main/examples/mysql/src/database.lar
```

Da `open(...)` y un `Database` con un método, `query(sql, valores)`.

## Las preguntas a la base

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

- **Los valores van en los `?`, nunca dentro del texto.** Así un nombre como `O'Neill` no rompe nada, y nadie puede
  escribir SQL en el formulario.
- **Cada petición abre su conexión**, porque una conexión es de un solo hilo. Se cierra sola cuando termina la
  función.
- **La contraseña viene del entorno**, no del código.

## La página

El marco es el del [buscador](search.es.md): Tailwind, para el aspecto.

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

- **`r.csrf()`** rechaza un formulario que no venga de una página tuya; por eso el formulario lleva `_csrf`.
- **Después de añadir, un `redirect`**: si la persona recarga la página, el formulario no se envía dos veces.
- **Si la base no responde**, el motivo va al registro del servidor y la persona recibe un 503.

## A correr

```sh
DB_PASSWORD=change-me larimar prisma dev
```

Abre `http://localhost:8080/people`. El código completo: [`examples/team`](https://github.com/zerh/larimar-prisma/tree/main/examples/team).

## Con SQLite en su lugar

Para algo pequeño basta un archivo, y no hay servidor que instalar. Cambian tres cosas: `database.lar` es el de
[`examples/sqlite`](https://github.com/zerh/larimar/tree/main/examples/sqlite) de Larimar, `system` es `["sqlite3"]` sin el `include`, y `connect()` es
`return open("team.db");`. En la tabla, el `id` es `integer primary key`.
