# An application with MySQL or MariaDB

A team stored in a database: a page that lists its members and a form that adds new ones.

<picture><source srcset="img/team-light.webp" media="(prefers-color-scheme: light)"><img src="img/team-dark.webp" width="640" height="400" alt="The team list and the form that adds members"></picture>

**Requirements:** [Larimar](https://zerh.github.io/larimar/) and the `larimar prisma` command ([installation](../manual.md#the-command-larimar-prisma)). [Léelo en español](team.es.md).

## Install the database

You need the MariaDB server and its C client library, which the application links against.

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

On Windows, [MSYS2](https://www.msys2.org) provides the C compiler and the library; the last line adds them to your `Path`, so open a new terminal afterwards. If the MariaDB installer asks for a password for `root`, keep it: you will use it in the next step.

## Create the project

```sh
larimar prisma new team
cd team
```

In `larimar.toml`, the `[c]` section declares the library, and each system says where it is installed:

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

With MySQL's own client library, use `mysqlclient` and its include folder instead.

## Create the tables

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

Replace `change-me` with a password of your own and run the script:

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

The application gets its own database user, with permission only to read and write its tables.

## Connect to the database

Prisma does not include a database driver. The example of Larimar for MySQL is a module of about 80 lines that calls the C library; download it into the project:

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

It provides `open(...)` and a `Database` class with one method, `query(sql, values)`. With it, the queries of the application are short:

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

- **Values are passed separately, through each `?`**, and never concatenated into the SQL. This prevents SQL injection, and a name such as `O'Neill` needs no special treatment.
- **Each request opens its own connection**, because a connection belongs to a single thread. It is closed automatically when the function returns.
- **The password is read from the environment**, not from the source code.

## The page

The layout is the one from [the live search tutorial](search.md):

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

- **`r.csrf()`** rejects any form that was not served by your own pages; that is the purpose of the `_csrf` field.
- **After inserting, the handler redirects**, so reloading the page does not submit the form again.
- **If the database is not available**, the cause is written to the server log and the user receives a 503 response.

## Run the application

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

Open `http://localhost:8080/people`.

## Use SQLite instead

For a small application, SQLite needs no server: the whole database is a file. [The REST API tutorial](api.md) uses it. In this application, take the `database.lar` of that tutorial, set `system = ["sqlite3"]`, and make `connect()` return `open("team.db")`. In the table, `id` is `integer primary key`.

---

Complete code: [`examples/team`](https://github.com/zerh/larimar-prisma/tree/main/examples/team).
