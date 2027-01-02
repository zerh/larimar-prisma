# An application with MySQL or MariaDB

A team kept in a database: a page that lists it, and a form that adds people.

<picture><source srcset="img/team-light.webp" media="(prefers-color-scheme: light)"><img src="img/team-dark.webp" width="640" height="400" alt="The list of the team and the form that adds to it"></picture>

You need [Larimar](https://zerh.github.io/larimar/) and the command `larimar prisma` ([how to install it](../manual.md#the-command-larimar-prisma)). It is also [in Spanish](team.es.md).

## The database

On Debian and Ubuntu, the server and the C library that the program will use:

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

Put a password of yours instead of `change-me`, and run it:

```sh
sudo mariadb < team.sql
```

The application has a user of its own, which can only read and write in its tables.

## The project

```sh
larimar prisma new team
cd team
```

Prisma brings no database: the program talks to the C library. In `larimar.toml`, `[c]` says which one:

**`larimar.toml`**

```toml
[c]
flags = ["-O2"]
include = ["/usr/include/mariadb"]
system = ["mariadb"]
```

With MySQL's own client they are `/usr/include/mysql` and `mysqlclient`; on another system,
`mariadb_config --include --libs` says where it is.

What talks to it is a module of some 80 lines that is already written, an example of Larimar. Copy it:

```sh
curl -o src/database.lar https://raw.githubusercontent.com/zerh/larimar/main/examples/mysql/src/database.lar
```

It gives `open(...)` and a `Database` with one method, `query(sql, values)`.

## The questions to the database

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

- **The values go in the `?`, never inside the text.** That way a name like `O'Neill` breaks nothing, and nobody can
  write SQL in the form.
- **Each request opens its connection**, because a connection is for one thread. It closes by itself when the function
  ends.
- **The password comes from the environment**, not from the code.

## The page

The layout is the one of [the search](search.md): Tailwind, for the looks.

```sh
curl -o templates/base.html https://raw.githubusercontent.com/zerh/larimar-prisma/main/examples/team/templates/base.html
```

The list and the form:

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

## The server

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

- **`r.csrf()`** refuses a form that does not come from a page of yours; that is why the form carries `_csrf`.
- **After adding, a `redirect`**: if the person reloads the page, the form is not sent twice.
- **If the database does not answer**, the reason goes to the log of the server and the person gets a 503.

## Run it

```sh
DB_PASSWORD=change-me larimar prisma dev
```

Open `http://localhost:8080/people`. The whole code: [`examples/team`](https://github.com/zerh/larimar-prisma/tree/main/examples/team).

## With SQLite instead

For something small, a file is enough, and there is no server to install. Three things change: `database.lar` is the one of
[`examples/sqlite`](https://github.com/zerh/larimar/tree/main/examples/sqlite) of Larimar, `system` is `["sqlite3"]` without the `include`, and `connect()` is
`return open("team.db");`. In the table, the `id` is `integer primary key`.
