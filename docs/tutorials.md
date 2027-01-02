# Prisma Tutorials

Five applications, from a page that searches to a server on the internet. Each one ends in something that
works, and its whole code is in [`examples`](https://github.com/zerh/larimar-prisma/tree/main/examples). The details of each thing are in the
[manual](manual.md).

They are also [in Spanish](tutorials.es.md).

You need [Larimar](https://zerh.github.io/larimar/) 2.5.0 or later, and the command `larimar prisma`, which is installed once:

```sh
git clone https://github.com/zerh/larimar-prisma
larimar run larimar-prisma/tools/prisma -- install
```

## 1. A search that answers while you type

A page with a list, and a box that filters it with each letter. Without writing JavaScript: [htmx](https://htmx.org)
asks the server, and the server answers with a piece of the same template.

### The project

```sh
larimar prisma new people
cd people
```

### The data

A class, and a function that gives the people. Here it is a list; in the next tutorial, a database.

**`src/models.lar`**

```larimar
public class Person {
    let name: String;
    let role: String;
}
```

**`src/team.lar`**

```larimar
import models { Person };

public function team(): Person[*] {
    // in a real application, from your database
    return [
        Person { name: "Ana Peralta", role: "Backend" },
        Person { name: "Luis Santana", role: "Design" },
        Person { name: "Eva Montero", role: "Data" },
        Person { name: "Juan Rosario", role: "Backend" }
    ];
}
```

### The templates

`base.html` is the layout: what every page has around it. It brings htmx, and Tailwind for the looks.

**`templates/base.html`**

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{#insert title}Search{/insert}</title>
  {! from a CDN to try it; in production, serve your own copies with staticFiles !}
  <script src="https://cdn.jsdelivr.net/npm/htmx.org@2.0.4/dist/htmx.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4.1.11/dist/index.global.js"></script>
</head>
<body class="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100">
  <main class="mx-auto max-w-md p-8">
    {#insert /}
  </main>
</body>
</html>
```

**`templates/people.html`**

```html
{@models.Person[] people}
{#include base}
{#title}People{/title}
<input name="q" placeholder="Search people" aria-label="Search people"
       hx-get="/people/search" hx-trigger="input"
       hx-target="#people"
       class="w-full rounded-lg p-3
              bg-slate-100 dark:bg-slate-800">

<ul id="people" class="divide-y divide-slate-500/20">
  {#fragment id=results}
  {#for p in people}
  <li class="flex justify-between py-3">
    <b class="font-medium">{p.name}</b>
    <span class="text-slate-500">{p.role}</span>
  </li>
  {/for}
  {/fragment}
</ul>
{/include}
```

- **The first line says what the template needs**: a list of `Person`. The compiler checks it, and a `{p.nmae}` does
  not build.
- **`{#fragment id=results}`** is a piece with a name: the page includes it, and it can also be sent alone.
- **The `hx-` of the box** say: with each letter, ask `/people/search` and put what comes in `#people`.

### The server

**`src/main.lar`**

```larimar
import prisma;
import prisma { Router, Context, Controller };
import std.net { NetError };
import std.net as Net;
import models { Person };
import team { team };
import templates.people as View;

class People implements Controller {
    override function routes(r: Router in self): void {
        r.get("/", self::home);
        r.get("/search", self::search);
    }

    function home(ctx: Context): void {
        ctx.render(View.Page { people: team() });
    }

    function search(ctx: Context): void {
        let q: String = (ctx.query("q") ?? "").toLowerCase();
        let found: Person[*] = team()
            .filter(p -> p.name.toLowerCase().contains(q));
        ctx.render(View.Results { people: found });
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

`home` sends the whole page and `search` only the fragment, with the same template. That is the whole trick.

### Run it

```sh
larimar prisma dev
```

Open `http://localhost:8080/people` and type `an`. Change a template and save it: `dev` builds again by itself.

The whole code: [`examples/search`](https://github.com/zerh/larimar-prisma/tree/main/examples/search).

## 2. An application with MySQL or MariaDB

A team kept in a database: a page that lists it, and a form that adds people.

### The database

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

### The project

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

### The questions to the database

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

### The page

`templates/base.html` is the one of tutorial 1. The list and the form:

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

### The server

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

### Run it

```sh
DB_PASSWORD=change-me larimar prisma dev
```

Open `http://localhost:8080/people`. The whole code: [`examples/team`](https://github.com/zerh/larimar-prisma/tree/main/examples/team).

### With SQLite instead

For something small, a file is enough, and there is no server to install. Three things change: `database.lar` is the one of
[`examples/sqlite`](https://github.com/zerh/larimar/tree/main/examples/sqlite) of Larimar, `system` is `["sqlite3"]` without the `include`, and `connect()` is
`return open("team.db");`. In the table, the `id` is `integer primary key`.

## 3. Sign up and log in

The team of tutorial 2, only for who has an account. It goes on in the same project.

### The table

**`users.sql`**

```sql
use team;
create table users (
    id int auto_increment primary key,
    email varchar(190) not null unique,
    password varchar(200) not null
);
```

```sh
sudo mariadb < users.sql
```

### The passwords

A password is never kept: what is kept is a hash made slow on purpose, so that whoever steals the table cannot try millions per
second. SHA-256 does not serve for this, because it is fast. [libsodium](https://doc.libsodium.org) does it well, with Argon2id, in two
functions:

```sh
sudo apt install libsodium-dev
```

**`larimar.toml`**

```toml
[c]
flags = ["-O2"]
include = ["/usr/include/mariadb"]
system = ["mariadb", "sodium"]
```

**`src/passwords.lar`**

```larimar
native interface Sodium "<sodium.h>", "<stdlib.h>", "<string.h>" {
    function free(text: String): void;

    function hash(password: String): String? released by free {
        if (sodium_init() < 0) return NULL;
        char* text = malloc(crypto_pwhash_STRBYTES);
        if (text != NULL && crypto_pwhash_str(text, password, strlen(password),
                crypto_pwhash_OPSLIMIT_INTERACTIVE, crypto_pwhash_MEMLIMIT_INTERACTIVE) == 0) return text;
        free(text);
        return NULL;
    }
    function verify(hash: String, password: String): bool {
        return sodium_init() >= 0 && crypto_pwhash_str_verify(hash, password, strlen(password)) == 0;
    }
}

/** The hash of a random password that nobody has. */
let NOBODY: String = "$argon2id$v=19$m=65536,t=2,p=1$k7BMrfIQOR0PYDM+3IxATw$XL2SOXN3ceVImOBXxxGZX/9BUM8HenjisQyrvUhQvmQ";

/** What is kept of a password; null when there is no memory for it. */
public function hash(password: String): String? { return Sodium.hash(password); }

/** Whether it is the password of that hash. Without one it takes the same time, so nobody learns who is registered. */
public function matches(hash: String?, password: String): bool {
    let right: bool = Sodium.verify(hash ?? NOBODY, password);
    return right && hash != null;
}
```

### The users

**`src/users.lar`**

```larimar
import database { DatabaseError };
import people { connect };

/** The hash of the password of that email, or null when it is not registered. */
public function passwordOf(email: String): String? throws DatabaseError {
    for (row in connect().query("select password from users where email = ?", [email])) { return row[0]; }
    return null;
}

public function register(email: String, hash: String): void throws DatabaseError {
    connect().query("insert into users (email, password) values (?, ?)", [email, hash]);
}
```

`users` uses the connection of `people`, so in `src/people.lar` that function becomes `public`:

```larimar
public function connect(): Database throws DatabaseError {
```

What to answer when the database fails is now for two controllers, and goes to a module:

**`src/failures.lar`**

```larimar
import prisma { Context };
import std.io.console as Console;
import database { DatabaseError };

/** What happened goes to the error output of the server; the person only sees that it is not their fault. */
public function failed(ctx: Context, e: DatabaseError): void {
    switch (e) {
        case CannotOpen -> Console.printError("database: cannot connect");
        case BadQuery { why } -> Console.printError("database: ${why}");
    }
    ctx.status(503);
    ctx.text("We cannot reach our data right now. Try again in a moment.");
}
```

### The page and its controller

One template serves for both, signing up and logging in:

**`templates/account.html`**

```html
{@bool isNew}
{@String email}
{@String token}
{@String problem}
{#include base}
{#title}{#if isNew}Sign up{#else}Log in{/if}{/title}
<h1 class="text-2xl font-bold">{#if isNew}Sign up{#else}Log in{/if}</h1>

{#if problem.length > 0}
<p role="alert" class="my-3 text-red-600 dark:text-red-400">{problem}</p>
{/if}
<form method="post" class="my-4 grid gap-3">
  <input type="hidden" name="_csrf" value="{token}">
  <input name="email" type="email" value="{email}" placeholder="Email" aria-label="Email"
         autocomplete="username" maxlength="190" required
         class="rounded-lg p-3 bg-slate-100 dark:bg-slate-800">
  <input name="password" type="password" placeholder="Password" aria-label="Password"
         autocomplete="{isNew ? "new-password" : "current-password"}" required
         class="rounded-lg p-3 bg-slate-100 dark:bg-slate-800">
  <button class="rounded-lg p-3 bg-indigo-600 text-white">{#if isNew}Sign up{#else}Log in{/if}</button>
</form>
{#if isNew}
<a class="underline" href="/login">I already have an account</a>
{#else}
<a class="underline" href="/signup">I do not have an account</a>
{/if}
{/include}
```

**`src/accounts.lar`**

```larimar
import prisma { Router, Context, Controller };
import database { DatabaseError };
import failures { failed };
import passwords { hash, matches };
import users { passwordOf, register };
import templates.account as View;

public class Accounts implements Controller {
    override function routes(r: Router in self): void {
        r.get("/signup", (ctx: Context) -> { page(ctx, true, "", ""); });
        r.get("/login", (ctx: Context) -> { page(ctx, false, "", ""); });
        r.post("/signup", self::signUp);
        r.post("/login", self::logIn);
        r.post("/logout", self::logOut);
    }

    function signUp(ctx: Context): void {
        let email: String = (ctx.form("email") ?? "").trim().toLowerCase();
        let password: String = ctx.form("password") ?? "";
        if (!email.contains("@") || email.length > 190 || password.length < 12) {
            page(ctx, true, email, "Write your email, and a password of 12 characters or more.");
            return;
        }
        try {
            if (passwordOf(email) != null) {
                page(ctx, true, email, "That email already has an account.");
                return;
            }
            register(email, hash(password)!);
            self.enter(ctx, email);
        } catch (DatabaseError e) {
            failed(ctx, e);
        }
    }

    function logIn(ctx: Context): void {
        let email: String = (ctx.form("email") ?? "").trim().toLowerCase();
        try {
            if (matches(passwordOf(email), ctx.form("password") ?? "")) {
                self.enter(ctx, email);
            } else {
                page(ctx, false, email, "The email or the password is wrong.");      // not which one
            }
        } catch (DatabaseError e) {
            failed(ctx, e);
        }
    }

    /** A new session, with who it is of: the one before does not count anymore. */
    function enter(ctx: Context, email: String): void {
        ctx.clearSession();
        ctx.setSession("user", email);
        ctx.redirect("/people");
    }

    function logOut(ctx: Context): void {
        ctx.clearSession();
        ctx.redirect("/login");
    }
}

function page(ctx: Context, isNew: bool, email: String, problem: String): void {
    if (problem != "") { ctx.status(422); }
    ctx.render(View.Page { isNew: isNew, email: email, token: ctx.csrfToken(), problem: problem });
}
```

- **The session is a signed cookie**: the browser can read it, but not change it. It keeps only the email.
- **The message does not say which of the two is wrong**, and both cases take the same time: that way the log in does not tell who has
  an account.

### Closing the door

In the list, a button to log out:

**`templates/people.html`**

```html
{@models.Person[] people}
{@String token}
{@String problem}
{@String me}
{#include base}
{#title}Team{/title}
<form method="post" action="/logout" class="flex items-center justify-between gap-2">
  <h1 class="text-2xl font-bold">Team</h1>
  <input type="hidden" name="_csrf" value="{token}">
  <button class="underline">Log out {me}</button>
</form>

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

**`src/main.lar`**

```larimar
import prisma;
import prisma { Router, Context, Controller };
import std.net { NetError };
import std.net as Net;
import std.os as Os;
import database { DatabaseError };
import models { Person };
import accounts { Accounts };
import failures { failed };
import people { everyone, add };
import templates.people as View;

class People implements Controller {
    override function routes(r: Router in self): void {
        r.before("/*", self::onlyMembers);
        r.get("/", self::list);
        r.post("/", self::create);
    }

    /** Runs before every route of this controller: without a session, to /login. */
    function onlyMembers(ctx: Context): void {
        if (ctx.session("user") != null) { return; }
        ctx.redirect("/login");
        ctx.halt();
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
            failed(ctx, e);
        }
    }

    function page(ctx: Context, problem: String): void {
        try {
            let people: Person[*] = everyone();
            ctx.render(View.Page {
                people: people, token: ctx.csrfToken(), problem: problem, me: ctx.session("user") ?? ""
            });
        } catch (DatabaseError e) {
            failed(ctx, e);
        }
    }
}

function main(): int32 {
    Os.catchTermination();                 // Ctrl+C or a restart: the requests being answered end first
    try {
        prisma.start({
            port: 8080,
            secret: Os.env("PRISMA_SECRET") ?? "",
            routes: (r: Router) -> {
                r.csrf();
                r.controller("", Accounts {});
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

`r.before("/*", ...)` runs before every route of the controller: a new route is born protected, without remembering it.

### Run it

`PRISMA_SECRET` signs the sessions. Without it they work, but they end each time the server restarts.

```sh
DB_PASSWORD=change-me PRISMA_SECRET=$(openssl rand -hex 32) larimar prisma dev
```

The whole code: [`examples/login`](https://github.com/zerh/larimar-prisma/tree/main/examples/login).

### What is missing for a real one

Checking that the email is theirs, recovering the password, and limiting how many times one can try. Also, logging out removes the cookie from
that browser, but a copy of it would last until it expires (`sessionMaxAge`, 7 days).

## 4. A live chat

Rooms where what one writes appears at once in front of the others. It is done with a WebSocket: a connection that stays open.

### The server

```sh
larimar prisma new chat
cd chat
```

**`src/main.lar`**

```larimar
import prisma;
import prisma { Router, Context };
import prisma.sockets { SocketHandler, Socket, Live };
import std.net { NetError };
import std.encoding.json as Json;

/** What a room does. It keeps nothing of its own: what it knows of each one is in their Socket. */
class Chat implements SocketHandler {
    override function opened(s: Socket): void {
        let room: String = s.param("room");
        s.set("room", room);
        s.set("name", s.request().query("name") ?? "someone");
        s.join(room);
        s.toRoom(room, line("", "${s.get("name")!} is here (${s.count(room)})"));
    }

    override function received(s: Socket, text: String): void {
        if (text.trim().length > 0) { s.toRoom(s.get("room")!, line(s.get("name")!, text)); }
    }

    override function closed(s: Socket): void {
        s.toOthers(s.get("room")!, line("", "${s.get("name")!} left"));
    }
}

function line(who: String, text: String): String { return Json.stringify({ who: who, text: text }); }

/** To write in the rooms from the rest of the server. */
let live: Live in default = {};

function main(): int32 {
    try {
        prisma.start({
            port: 8080,
            live: live,
            routes: (r: Router) -> {
                r.staticFiles("/", "public");
                r.socket("/rooms/:room", Chat {});
                r.post("/news/:room", (ctx: Context) -> {       // curl -d "Lunch is ready" localhost:8080/news/cafe
                    live.send(ctx.param("room"), line("", ctx.bodyText()));
                    ctx.text("told");
                });
            }
        });
    } catch (NetError e) {
        return 1;
    }
    return 0;
}
```

- **Three moments**: someone comes in (`opened`), writes (`received`) or leaves (`closed`).
- **`s.join(room)`** puts them in a room and **`s.toRoom(room, text)`** writes to everyone in it.
- **`s.set` and `s.get`** keep what you know of each one while the connection lasts.
- **`live`** writes in a room from outside: here, a normal route.

### The page

**`public/index.html`**

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Chat</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; }
  #lines { min-height: 300px; }
  #lines p { margin: 4px 0; }
  .note { color: #667; }
  form { display: flex; gap: 8px; }
  input { flex: 1; font: inherit; padding: 8px; }
</style>
</head>
<body>
<h1 id="title"></h1>
<div id="lines" role="log"></div>
<form><input id="text" autocomplete="off" aria-label="Your message"><button>Send</button></form>
<script>
  const room = decodeURIComponent(location.hash.slice(1)) || "cafe";
  const name = prompt("What do we call you?") || "someone";
  const lines = document.getElementById("lines"), text = document.getElementById("text");
  document.getElementById("title").textContent = room;
  let socket, wait = 1000;

  function connect() {
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    socket = new WebSocket(`${scheme}://${location.host}/rooms/${encodeURIComponent(room)}?name=${encodeURIComponent(name)}`);
    socket.onopen = () => { wait = 1000; };
    socket.onmessage = (e) => {
      const { who, text } = JSON.parse(e.data), p = document.createElement("p");
      p.textContent = who ? `${who}: ${text}` : text;             // as text, never as HTML
      if (!who) p.className = "note";
      lines.append(p);
    };
    // A browser does not come back by itself: a little later each time.
    socket.onclose = () => { setTimeout(connect, wait); wait = Math.min(wait * 2, 30000); };
  }

  document.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    if (socket.readyState !== WebSocket.OPEN) return;
    socket.send(text.value);
    text.value = "";
  };
  connect();
</script>
</body>
</html>
```

What arrives is put with `textContent`, never with `innerHTML`: a message with HTML is seen as text and runs nothing. And if the
connection falls, the page tries again, each time a little later.

### Run it

```sh
larimar prisma dev
```

Open `http://localhost:8080/#cafe` in two windows and write. And from a terminal:

```sh
curl -d "Lunch is ready" localhost:8080/news/cafe
```

That route lets anybody write: in a real one, protect it as in tutorial 3. The whole code: [`examples/chat`](https://github.com/zerh/larimar-prisma/tree/main/examples/chat).

## 5. Putting it on the internet

The application of tutorial 3, on a Linux server with a domain, HTTPS, and somebody who starts it again if it falls. It is one program:
there is nothing of Larimar to install on the server.

### Build and copy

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

And the database, with the two `.sql` files of the tutorials 2 and 3.

### The secrets

In a file that only the administrator reads, never in the code or in git:

```sh
sudo install -m 600 /dev/null /etc/team.env
echo "PRISMA_SECRET=$(openssl rand -hex 32)" | sudo tee -a /etc/team.env > /dev/null
sudo nano /etc/team.env          # add the line DB_PASSWORD=...
```

### The service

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

### HTTPS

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

### A new version

```sh
scp build/team server:/tmp/team
ssh -t server "sudo install /tmp/team /srv/team/team && sudo systemctl restart team"
```

It starts in milliseconds. And what matters most, a copy of the data each day, kept on another machine:

```sh
sudo mariadb-dump --single-transaction team | gzip > team-$(date +%F).sql.gz
```

The files of this tutorial: [`examples/login/deploy`](https://github.com/zerh/larimar-prisma/tree/main/examples/login/deploy).
