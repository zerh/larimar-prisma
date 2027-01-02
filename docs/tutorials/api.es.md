# Una API REST con JSON

Una API que lista, crea, actualiza y elimina tareas, para una aplicación móvil o un front end independiente. Los datos se guardan en SQLite, por lo que no hay que instalar un servidor de base de datos.

<picture><source srcset="img/api-light.webp" media="(prefers-color-scheme: light)"><img src="img/api-dark.webp" width="640" height="400" alt="Respuestas de la API en una terminal"></picture>

**Requisitos:** [Larimar](https://zerh.github.io/larimar/) y el comando `larimar prisma` ([instrucciones de instalación](../manual.es.md#el-comando-larimar-prisma)). [Read it in English](api.md).

## Crear el proyecto

Primero, instala la librería de SQLite. macOS ya la incluye.

**macOS**

```sh
xcode-select --install        # solo si aún no tienes las herramientas de línea de comandos
```

**Windows (PowerShell)**

```powershell
winget install -e --id MSYS2.MSYS2
C:\msys64\usr\bin\pacman -S --needed mingw-w64-ucrt-x86_64-gcc mingw-w64-ucrt-x86_64-sqlite3
[Environment]::SetEnvironmentVariable("Path", [Environment]::GetEnvironmentVariable("Path", "User") + ";C:\msys64\ucrt64\bin", "User")
```

**Linux (Debian, Ubuntu)**

```sh
sudo apt install libsqlite3-dev gcc
```

En Windows, [MSYS2](https://www.msys2.org) proporciona el compilador de C y la librería; la última línea los añade al `Path`, por lo que después hay que abrir una terminal nueva.

```sh
larimar prisma new api
cd api
```

**`larimar.toml`**

```toml
[c]
flags = ["-O2"]
system = ["sqlite3"]
```

El ejemplo de Larimar para SQLite es un módulo que llama a la librería de C; descárgalo en el proyecto:

**macOS**

```sh
curl -o src/database.lar https://raw.githubusercontent.com/zerh/larimar/main/examples/sqlite/src/database.lar
```

**Windows (PowerShell)**

```powershell
curl.exe -o src/database.lar https://raw.githubusercontent.com/zerh/larimar/main/examples/sqlite/src/database.lar
```

**Linux (Debian, Ubuntu)**

```sh
curl -o src/database.lar https://raw.githubusercontent.com/zerh/larimar/main/examples/sqlite/src/database.lar
```

## Acceso a los datos

Cada función ejecuta una consulta y devuelve una `Table`, que Prisma convierte en JSON.

**`src/tasks.lar`**

```larimar
import database { open, DatabaseError };

let FILE: String = "tasks.db";

public function prepare(): void throws DatabaseError {
    open(FILE).query("create table if not exists tasks (id integer primary key, title text not null, done int not null default 0)", []);
}

/** All of them, or only the ones that are done (or not). */
public function all(done: String?): Table throws DatabaseError {
    let list: Table = {};
    for (row in open(FILE).query("select id, title, done from tasks where ? = '' or done = ? order by id", [done ?? "", done ?? ""])) {
        list.push(taskOf(row));
    }
    return list;
}

/** The new task, as it was kept. */
public function add(title: String): Table throws DatabaseError {
    let rows: String?[*][*] = open(FILE).query("insert into tasks (title) values (?) returning id, title, done", [title]);
    return taskOf(rows[0]);
}

/** Marks it as done or not; null when there is no such task. */
public function mark(id: String, done: bool): Table? throws DatabaseError {
    let rows: String?[*][*] = open(FILE).query("update tasks set done = ? where id = ? returning id, title, done", [done ? "1" : "0", id]);
    if (rows.length == 0) { return null; }
    return taskOf(rows[0]);
}

/** Whether there was one to remove. */
public function remove(id: String): bool throws DatabaseError {
    return open(FILE).query("delete from tasks where id = ? returning id", [id]).length > 0;
}

/** A row of the table, as the JSON that goes out. */
function taskOf(row: String?[]): Table {
    return { id: row[0]!.toInt() ?? 0, title: row[1]!.clone(), done: row[2]! == "1" };
}
```

- **Los valores se pasan mediante cada `?`**, nunca concatenados en el SQL.
- **`returning`** devuelve la fila guardada, incluido su `id`, sin necesidad de una segunda consulta.

## El servidor

**`src/main.lar`**

```larimar
import prisma;
import prisma { Router, Context, Controller };
import std.crypto as Crypto;
import std.encoding.json { JsonError };
import std.io.console as Console;
import std.net { NetError };
import std.net as Net;
import std.os as Os;
import database { DatabaseError };
import tasks { prepare, all, add, mark, remove };

class Tasks implements Controller {
    override function routes(r: Router in self): void {
        r.before("/*", self::onlyWithKey);
        r.get("/", self::list);
        r.post("/", self::create);
        r.patch("/:id", self::change);
        r.delete("/:id", self::delete);
    }

    /** Reading is for everyone; writing, for who brings the key. */
    function onlyWithKey(ctx: Context): void {
        if (ctx.method() == "GET") { return; }
        let given: String = ctx.header("Authorization") ?? "";
        let expected: String = "Bearer ${Os.env("API_KEY") ?? ""}";
        if (expected != "Bearer " && Crypto.sameBytes(given.bytes(), expected.bytes())) { return; }
        problem(ctx, 401, "the key is missing or wrong");
        ctx.halt();
    }

    function list(ctx: Context): void {
        let done: String? = ctx.query("done");
        try {
            let tasks: Table = all(done == null ? null : done! == "true" ? "1" : "0");
            if (tasks.length == 0) { ctx.bytes("[]".bytes(), "application/json"); } else { ctx.json(tasks); }   // {} is the empty table
        } catch (DatabaseError e) { failed(ctx, e); }
    }

    function create(ctx: Context): void {
        try {
            let body: Table = ctx.bodyJson();
            let title: String = body.title is String t ? t.trim() : "";
            if (title == "" || title.length > 200) {
                problem(ctx, 422, "title: a text of up to 200 characters");
                return;
            }
            ctx.status(201);
            ctx.json(add(title));
        } catch (JsonError e) { problem(ctx, 400, "the body is not JSON"); }
        catch (DatabaseError e) { failed(ctx, e); }
    }

    function change(ctx: Context): void {
        try {
            let body: Table = ctx.bodyJson();
            if (body.done is bool done) {
                let task: Table? = mark(ctx.param("id"), done);
                if (task != null) { ctx.json(task!); } else { problem(ctx, 404, "there is no such task"); }
            } else {
                problem(ctx, 422, "done: true or false");
            }
        } catch (JsonError e) { problem(ctx, 400, "the body is not JSON"); }
        catch (DatabaseError e) { failed(ctx, e); }
    }

    function delete(ctx: Context): void {
        try {
            if (remove(ctx.param("id"))) { ctx.status(204); } else { problem(ctx, 404, "there is no such task"); }
        } catch (DatabaseError e) { failed(ctx, e); }
    }
}

/** Every error goes out with the same shape: who calls the API reads it in one way. */
function problem(ctx: Context, status: int32, why: String): void {
    ctx.status(status);
    ctx.json({ error: why });
}

function failed(ctx: Context, e: DatabaseError): void {
    switch (e) {
        case CannotOpen -> Console.printError("database: cannot open");
        case BadQuery { why } -> Console.printError("database: ${why}");
    }
    problem(ctx, 503, "try again in a moment");
}

function main(): int32 {
    try {
        prepare();
        prisma.start({
            port: 8080,
            routes: (r: Router) -> {
                r.controller("/api/tasks", Tasks {});
            }
        });
    } catch (DatabaseError e) {
        println("cannot prepare tasks.db");
        return 1;
    } catch (NetError e) {
        println("prisma: ${Net.message(e)}");
        return 1;
    }
    return 0;
}
```

- **Cada resultado tiene su código de estado**: 201 cuando se crea una tarea, 204 cuando se elimina, 400 si el cuerpo no es JSON válido, 401 sin la clave, 404 si la tarea no existe y 422 si los datos no son válidos.
- **Los datos de entrada siempre se validan.** `body.title is String t` comprueba que el campo existe y es un texto; en caso contrario, la respuesta es un 422.
- **Todos los errores tienen el mismo formato**, `{"error": "..."}`, de modo que los clientes pueden tratarlos en un solo lugar.
- **La clave se compara con `sameBytes`**, que tarda un tiempo constante. Compararla con `==` permitiría a un atacante deducirla carácter a carácter.
- **Una lista vacía se envía explícitamente como `[]`**, porque una `Table` vacía se serializa como `{}`.

## Ejecutar la aplicación

**macOS**

```sh
API_KEY=secret larimar prisma dev
```

**Windows (PowerShell)**

```powershell
$env:API_KEY = "secret"
larimar prisma dev
```

**Linux (Debian, Ubuntu)**

```sh
API_KEY=secret larimar prisma dev
```

Desde otra terminal, crea una tarea, márcala como completada, lista las completadas y elimínala:

**macOS**

```sh
KEY="Authorization: Bearer secret"
curl http://localhost:8080/api/tasks -H "$KEY" -d '{"title": "Buy coffee"}'
curl -X PATCH http://localhost:8080/api/tasks/1 -H "$KEY" -d '{"done": true}'
curl "http://localhost:8080/api/tasks?done=true"
curl -X DELETE http://localhost:8080/api/tasks/1 -H "$KEY"
```

**Windows (PowerShell)**

```powershell
$api = "http://localhost:8080/api/tasks"
$key = @{ Authorization = "Bearer secret" }
Invoke-RestMethod $api -Method Post -Headers $key -Body '{"title": "Buy coffee"}'
Invoke-RestMethod "$api/1" -Method Patch -Headers $key -Body '{"done": true}'
Invoke-RestMethod "${api}?done=true"
Invoke-RestMethod "$api/1" -Method Delete -Headers $key
```

**Linux (Debian, Ubuntu)**

```sh
KEY="Authorization: Bearer secret"
curl http://localhost:8080/api/tasks -H "$KEY" -d '{"title": "Buy coffee"}'
curl -X PATCH http://localhost:8080/api/tasks/1 -H "$KEY" -d '{"done": true}'
curl "http://localhost:8080/api/tasks?done=true"
curl -X DELETE http://localhost:8080/api/tasks/1 -H "$KEY"
```

La lista de tareas completadas es:

```js
[{"id": 1, "title": "Buy coffee", "done": true}]
```

---

Código completo: [`examples/api`](https://github.com/zerh/larimar-prisma/tree/main/examples/api).
