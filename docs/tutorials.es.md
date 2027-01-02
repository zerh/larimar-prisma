# Tutoriales de Prisma

Cinco aplicaciones, desde una página que busca hasta un servidor en internet. Cada una termina en algo que
funciona, y su código completo está en [`examples`](https://github.com/zerh/larimar-prisma/tree/main/examples). Los detalles de cada cosa están en el
[manual](manual.es.md).

También están [en inglés](tutorials.md).

Hace falta [Larimar](https://zerh.github.io/larimar/) 2.5.0 o posterior, y el comando `larimar prisma`, que se instala una vez:

```sh
git clone https://github.com/zerh/larimar-prisma
larimar run larimar-prisma/tools/prisma -- install
```

## 1. Un buscador que responde mientras escribes

Una página con una lista, y una caja que la filtra con cada letra. Sin escribir JavaScript: [htmx](https://htmx.org)
le pregunta al servidor, y el servidor responde con un pedazo de la misma plantilla.

### El proyecto

```sh
larimar prisma new people
cd people
```

### Los datos

Una clase, y una función que da las personas. Aquí es una lista; en el tutorial siguiente, una base de datos.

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

### Las plantillas

`base.html` es el marco: lo que toda página tiene alrededor. Trae htmx, y Tailwind para el aspecto.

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

- **La primera línea dice lo que la plantilla necesita**: una lista de `Person`. El compilador la revisa, y un
  `{p.nmae}` no compila.
- **`{#fragment id=results}`** es un pedazo con nombre: la página lo incluye, y también se puede enviar solo.
- **Los `hx-` de la caja** dicen: con cada letra, pide `/people/search` y pon lo que llegue en `#people`.

### El servidor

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

`home` envía la página completa y `search` solo el fragmento, con la misma plantilla. Ese es todo el truco.

### A correr

```sh
larimar prisma dev
```

Abre `http://localhost:8080/people` y escribe `an`. Cambia una plantilla y guárdala: `dev` vuelve a compilar solo.

El código completo: [`examples/search`](https://github.com/zerh/larimar-prisma/tree/main/examples/search).

## 2. Una aplicación con MySQL o MariaDB

Un equipo guardado en una base de datos: una página que lo muestra, y un formulario que añade personas.

### La base de datos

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

### El proyecto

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

### Las preguntas a la base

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

### La página

`templates/base.html` es la del tutorial 1. La lista y el formulario:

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

### El servidor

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

### A correr

```sh
DB_PASSWORD=change-me larimar prisma dev
```

Abre `http://localhost:8080/people`. El código completo: [`examples/team`](https://github.com/zerh/larimar-prisma/tree/main/examples/team).

### Con SQLite en su lugar

Para algo pequeño basta un archivo, y no hay servidor que instalar. Cambian tres cosas: `database.lar` es el de
[`examples/sqlite`](https://github.com/zerh/larimar/tree/main/examples/sqlite) de Larimar, `system` es `["sqlite3"]` sin el `include`, y `connect()` es
`return open("team.db");`. En la tabla, el `id` es `integer primary key`.

## 3. Registro e inicio de sesión

El equipo del tutorial 2, solo para quien tiene una cuenta. Sigue en el mismo proyecto.

### La tabla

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

### Las contraseñas

Una contraseña nunca se guarda: se guarda un hash hecho lento a propósito, para que quien robe la tabla no pueda probar millones
por segundo. SHA-256 no sirve para esto, porque es rápido. [libsodium](https://doc.libsodium.org) lo hace bien, con Argon2id, en dos
funciones:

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

### Los usuarios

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

`users` usa la conexión de `people`, así que en `src/people.lar` esa función pasa a ser `public`:

```larimar
public function connect(): Database throws DatabaseError {
```

Qué responder cuando la base falla ahora es de dos controllers, y va a un módulo:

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

### La página y su controller

Una plantilla sirve para las dos cosas, registrarse y entrar:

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

- **La sesión es una cookie firmada**: el navegador puede leerla, pero no cambiarla. Guarda solo el correo.
- **El mensaje no dice cuál de los dos está mal**, y los dos casos tardan lo mismo: así la entrada no cuenta quién
  tiene cuenta.

### Cerrar la puerta

En la lista, un botón para salir:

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

`r.before("/*", ...)` corre antes de cada ruta del controller: una ruta nueva nace protegida, sin acordarse.

### A correr

`PRISMA_SECRET` firma las sesiones. Sin él funcionan, pero se acaban cada vez que el servidor reinicia.

```sh
DB_PASSWORD=change-me PRISMA_SECRET=$(openssl rand -hex 32) larimar prisma dev
```

El código completo: [`examples/login`](https://github.com/zerh/larimar-prisma/tree/main/examples/login).

### Lo que falta para una de verdad

Comprobar que el correo es suyo, recuperar la contraseña, y limitar cuántas veces se puede intentar. Además, salir quita la cookie de
ese navegador, pero una copia de ella duraría hasta que venza (`sessionMaxAge`, 7 días).

## 4. Un chat en vivo

Salas donde lo que uno escribe aparece enseguida delante de los demás. Se hace con un WebSocket: una conexión que se queda abierta.

### El servidor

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

- **Tres momentos**: alguien entra (`opened`), escribe (`received`) o se va (`closed`).
- **`s.join(sala)`** lo mete en una sala y **`s.toRoom(sala, texto)`** les escribe a todos los que están en ella.
- **`s.set` y `s.get`** guardan lo que sabes de cada uno mientras dura la conexión.
- **`live`** escribe en una sala desde fuera: aquí, una ruta normal.

### La página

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

Lo que llega se pone con `textContent`, nunca con `innerHTML`: un mensaje con HTML se ve como texto y no ejecuta nada. Y si la
conexión se cae, la página lo intenta otra vez, cada vez un poco más tarde.

### A correr

```sh
larimar prisma dev
```

Abre `http://localhost:8080/#cafe` en dos ventanas y escribe. Y desde una terminal:

```sh
curl -d "Lunch is ready" localhost:8080/news/cafe
```

Esa ruta deja escribir a cualquiera: en una de verdad, protégela como en el tutorial 3. El código completo: [`examples/chat`](https://github.com/zerh/larimar-prisma/tree/main/examples/chat).

## 5. Ponerla en internet

La aplicación del tutorial 3, en un servidor Linux con dominio, HTTPS, y alguien que la levante si se cae. Es un solo programa: en el
servidor no hay que instalar nada de Larimar.

### Compilar y copiar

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

Y la base de datos, con los dos archivos `.sql` de los tutoriales 2 y 3.

### Los secretos

En un archivo que solo lee el administrador, nunca en el código ni en git:

```sh
sudo install -m 600 /dev/null /etc/team.env
echo "PRISMA_SECRET=$(openssl rand -hex 32)" | sudo tee -a /etc/team.env > /dev/null
sudo nano /etc/team.env          # añade la línea DB_PASSWORD=...
```

### El servicio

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

### HTTPS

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

### Una versión nueva

```sh
scp build/team servidor:/tmp/team
ssh -t servidor "sudo install /tmp/team /srv/team/team && sudo systemctl restart team"
```

Arranca en milisegundos. Y lo más importante, una copia de los datos cada día, guardada en otra máquina:

```sh
sudo mariadb-dump --single-transaction team | gzip > team-$(date +%F).sql.gz
```

Los archivos de este tutorial: [`examples/login/deploy`](https://github.com/zerh/larimar-prisma/tree/main/examples/login/deploy).
