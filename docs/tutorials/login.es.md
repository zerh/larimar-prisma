# Registro e inicio de sesión

Cuentas de usuario para la aplicación del [tutorial de MySQL](team.es.md), de modo que solo los usuarios registrados puedan ver el equipo. Continúa en el mismo proyecto.

<picture><source srcset="img/login-light.webp" media="(prefers-color-scheme: light)"><img src="img/login-dark.webp" width="640" height="400" alt="La página de inicio de sesión"></picture>

**Requisitos:** [Larimar](https://zerh.github.io/larimar/) y el comando `larimar prisma` ([instrucciones de instalación](../manual.es.md#el-comando-larimar-prisma)). [Read it in English](login.md).

## La tabla de usuarios

**`users.sql`**

```sql
use team;
create table users (
    id int auto_increment primary key,
    email varchar(190) not null unique,
    password varchar(200) not null
);
```

**macOS**

```sh
mariadb < users.sql
```

**Windows (PowerShell)**

```powershell
Get-Content users.sql | & (Resolve-Path "C:\Program Files\MariaDB *\bin\mariadb.exe") -u root -p
```

**Linux (Debian, Ubuntu)**

```sh
sudo mariadb < users.sql
```

## Guardar las contraseñas de forma segura

Una contraseña nunca debe guardarse. Se guarda un hash lento por diseño, para que un atacante que obtenga la tabla no pueda probar millones de contraseñas por segundo. Un hash de uso general como SHA-256 no es adecuado, porque es rápido. [libsodium](https://doc.libsodium.org) ofrece Argon2id, el algoritmo recomendado:

**macOS**

```sh
brew install libsodium
```

**Windows (PowerShell)**

```powershell
C:\msys64\usr\bin\pacman -S --needed mingw-w64-ucrt-x86_64-libsodium
```

**Linux (Debian, Ubuntu)**

```sh
sudo apt install libsodium-dev
```

Añádela a `larimar.toml`:

**`larimar.toml`**

```toml
[c]
flags = ["-O2"]
system = ["mariadb", "sodium"]

[c.linux]
include = ["/usr/include/mariadb"]

[c.macos]                      # Apple Silicon; with Intel, /usr/local instead of /opt/homebrew
include = ["/opt/homebrew/opt/mariadb-connector-c/include/mariadb", "/opt/homebrew/include"]
flags = ["-L/opt/homebrew/opt/mariadb-connector-c/lib", "-L/opt/homebrew/lib"]

[c.windows]
include = ["C:/msys64/ucrt64/include/mariadb"]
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

## Gestionar los usuarios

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

Este módulo reutiliza la conexión de `people`, por lo que esa función debe ser `public`. En `src/people.lar`:

```larimar
public function connect(): Database throws DatabaseError {
```

La respuesta ante un fallo de la base de datos ahora la comparten dos controllers, así que pasa a un módulo propio:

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

## Las páginas de registro e inicio de sesión

Una sola plantilla sirve para ambas páginas:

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

- **La sesión es una cookie firmada**: el navegador puede leerla, pero no modificarla. Contiene únicamente el correo electrónico.
- **El mensaje de error no revela si la cuenta existe**, y ambos casos tardan lo mismo en responder.

## Restringir el acceso

La lista muestra ahora quién inició sesión y un botón para cerrarla:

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

`r.before("/*", ...)` se ejecuta antes de cada ruta del controller, de modo que cualquier ruta que se añada más adelante queda protegida por defecto.

## Ejecutar la aplicación

`PRISMA_SECRET` es la clave que firma las sesiones. Sin ella, las sesiones terminan cada vez que se reinicia el servidor.

**macOS**

```sh
export DB_PASSWORD=change-me
export PRISMA_SECRET=$(openssl rand -hex 32)
larimar prisma dev
```

**Windows (PowerShell)**

```powershell
$env:DB_PASSWORD = "change-me"
$env:PRISMA_SECRET = [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")
larimar prisma dev
```

**Linux (Debian, Ubuntu)**

```sh
export DB_PASSWORD=change-me
export PRISMA_SECRET=$(openssl rand -hex 32)
larimar prisma dev
```

Abre `http://localhost:8080/people`: redirige a la página de inicio de sesión.

## Antes de usarlo en producción

Un sistema completo también debe verificar el correo electrónico, ofrecer la recuperación de la contraseña y limitar los intentos de inicio de sesión. Además, cerrar la sesión elimina la cookie del navegador, pero una copia seguiría siendo válida hasta su vencimiento (`sessionMaxAge`, 7 días por defecto).

---

Código completo: [`examples/login`](https://github.com/zerh/larimar-prisma/tree/main/examples/login).
