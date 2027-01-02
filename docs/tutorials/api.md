# A JSON API

An API that lists, adds, changes and removes tasks, for an application of a phone or a page made apart. It keeps them in a SQLite file, so there is no
server of databases to install.

<picture><source srcset="img/api-light.webp" media="(prefers-color-scheme: light)"><img src="img/api-dark.webp" width="640" height="400" alt="The API, answering in a terminal"></picture>

You need [Larimar](https://zerh.github.io/larimar/) and the command `larimar prisma` ([how to install it](../manual.md#the-command-larimar-prisma)). It is also [in Spanish](api.es.md).

## The project

```sh
sudo apt install libsqlite3-dev        # Debian and Ubuntu; macOS has it
larimar prisma new api
cd api
```

**`larimar.toml`**

```toml
[c]
flags = ["-O2"]
system = ["sqlite3"]
```

What talks to SQLite is a module that is already written, an example of Larimar:

```sh
curl -o src/database.lar https://raw.githubusercontent.com/zerh/larimar/main/examples/sqlite/src/database.lar
```

## The tasks

Each function is a question to the database, and gives a `Table`: what Prisma turns into JSON.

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

- **The values go in the `?`**, never inside the SQL.
- **`returning`** gives the row as it was kept, with its `id`: there is no need to ask again.

## The server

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

- **Each thing has its status**: 201 when it is created, 204 when there is nothing to say, 400 if the body is not JSON, 401 without the key, 404 if there is no
  such task and 422 if the data is not valid.
- **What comes in is not trusted.** `body.title is String t` asks if it is there and if it is a text; a number, or nothing, goes to the 422.
- **The errors have all the same shape**, `{"error": "..."}`, so who uses the API reads them in one way.
- **The key is compared with `sameBytes`**, which takes the same time wherever it differs: with `==` it could be guessed letter by letter.
- **An empty list** goes out by hand as `[]`, because an empty `Table` is written `{}`.

## Run it

```sh
API_KEY=secret larimar prisma dev
```

And from another terminal:

```sh
curl localhost:8080/api/tasks -H "Authorization: Bearer secret" -d '{"title": "Buy coffee"}'
curl -X PATCH localhost:8080/api/tasks/1 -H "Authorization: Bearer secret" -d '{"done": true}'
curl "localhost:8080/api/tasks?done=true"
curl -X DELETE localhost:8080/api/tasks/1 -H "Authorization: Bearer secret"
```

The third one answers:

```js
[{"id": 1, "title": "Buy coffee", "done": true}]
```

The whole code: [`examples/api`](https://github.com/zerh/larimar-prisma/tree/main/examples/api).
