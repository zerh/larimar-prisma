# Una API JSON

Una API que lista, añade, cambia y quita tareas, para la aplicación de un teléfono o una página hecha aparte. Las guarda en un archivo de SQLite, así que
no hay un servidor de base de datos que instalar.

<picture><source srcset="img/api-light.webp" media="(prefers-color-scheme: light)"><img src="img/api-dark.webp" width="640" height="400" alt="La API, respondiendo en una terminal"></picture>

Necesitas [Larimar](https://zerh.github.io/larimar/) y el comando `larimar prisma` ([cómo se instala](../manual.es.md#el-comando-larimar-prisma)). También está [en inglés](api.md).

## El proyecto

```sh
sudo apt install libsqlite3-dev        # Debian y Ubuntu; macOS la trae
larimar prisma new api
cd api
```

**`larimar.toml`**

```toml
[c]
flags = ["-O2"]
system = ["sqlite3"]
```

Lo que habla con SQLite es un módulo que ya está escrito, un ejemplo de Larimar:

```sh
curl -o src/database.lar https://raw.githubusercontent.com/zerh/larimar/main/examples/sqlite/src/database.lar
```

## Las tareas

Cada función es una pregunta a la base, y da una `Table`: lo que Prisma convierte en JSON.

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

- **Los valores van en los `?`**, nunca dentro del SQL.
- **`returning`** da la fila como quedó guardada, con su `id`: no hay que volver a preguntar.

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

- **Cada cosa tiene su código**: 201 cuando se crea, 204 cuando no hay nada que decir, 400 si el cuerpo no es JSON, 401 sin la clave, 404 si no existe esa
  tarea y 422 si los datos no valen.
- **Lo que llega no se da por bueno.** `body.title is String t` pregunta si está y si es un texto; un número, o nada, va al 422.
- **Los errores tienen todos la misma forma**, `{"error": "..."}`, así que quien usa la API los lee de una sola manera.
- **La clave se compara con `sameBytes`**, que tarda lo mismo sin importar dónde difiera: con `==` se podría adivinar letra por letra.
- **Una lista vacía** sale a mano como `[]`, porque una `Table` vacía se escribe `{}`.

## A correr

```sh
API_KEY=secret larimar prisma dev
```

Y desde otra terminal:

```sh
curl localhost:8080/api/tasks -H "Authorization: Bearer secret" -d '{"title": "Buy coffee"}'
curl -X PATCH localhost:8080/api/tasks/1 -H "Authorization: Bearer secret" -d '{"done": true}'
curl "localhost:8080/api/tasks?done=true"
curl -X DELETE localhost:8080/api/tasks/1 -H "Authorization: Bearer secret"
```

La tercera responde:

```js
[{"id": 1, "title": "Buy coffee", "done": true}]
```

El código completo: [`examples/api`](https://github.com/zerh/larimar-prisma/tree/main/examples/api).
