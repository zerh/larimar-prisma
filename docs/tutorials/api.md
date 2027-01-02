# A REST API with JSON

An API that lists, creates, updates and deletes tasks, for a mobile application or a separate front end. The data is stored in SQLite, so there is no database server to install.

<picture><source srcset="img/api-light.webp" media="(prefers-color-scheme: light)"><img src="img/api-dark.webp" width="640" height="400" alt="Responses of the API in a terminal"></picture>

**Requirements:** [Larimar](https://zerh.github.io/larimar/) and the `larimar prisma` command ([installation](../manual.md#the-command-larimar-prisma)). [Léelo en español](api.es.md).

## Create the project

First, install the SQLite library. macOS already includes it.

**macOS**

```sh
xcode-select --install        # only if you do not have the command line tools yet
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

On Windows, [MSYS2](https://www.msys2.org) provides the C compiler and the library; the last line adds them to your `Path`, so open a new terminal afterwards.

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

The example of Larimar for SQLite is a module that calls the C library; download it into the project:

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

## Data access

Each function runs one query and returns a `Table`, which Prisma converts to JSON.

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

- **Values are passed through each `?`**, never concatenated into the SQL.
- **`returning`** gives back the stored row, including its `id`, without a second query.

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

- **Each outcome has its status code**: 201 when a task is created, 204 when it is deleted, 400 if the body is not valid JSON, 401 without the key, 404 if the task does not exist and 422 if the data is not valid.
- **Input is always validated.** `body.title is String t` checks that the field exists and is a text; otherwise, the response is a 422.
- **All errors have the same format**, `{"error": "..."}`, so clients can handle them in one place.
- **The key is compared with `sameBytes`**, which takes constant time. Comparing with `==` would allow an attacker to deduce it character by character.
- **An empty list is sent explicitly as `[]`**, because an empty `Table` is serialized as `{}`.

## Run the application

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

From another terminal, create a task, mark it as done, list the completed ones and delete it:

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

The list of completed tasks is:

```js
[{"id": 1, "title": "Buy coffee", "done": true}]
```

---

Complete code: [`examples/api`](https://github.com/zerh/larimar-prisma/tree/main/examples/api).
