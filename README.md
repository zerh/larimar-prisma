# Larimar Prisma

A small web framework for [Larimar](https://github.com/zerh/larimar) (2.1.0 or later), in the style of Javalin: routes with
lambdas, or classes that implement `Controller`. It runs on `TcpServer` (`std.net`), with HTTP/1.1,
keep-alive and optional TLS.

```actionscript
import prisma;
import prisma { Router, Context, Controller };
import std.net { NetError };

class Users implements Controller {
    override function routes(r: Router in self): void {
        r.get("/:id", self::show);           // GET  /users/:id
        r.post("/", self::create);           // POST /users
    }

    function show(ctx: Context): void { ctx.json({ id: ctx.param("id") }); }

    function create(ctx: Context): void {
        ctx.status(201);
        ctx.text("created: ${ctx.bodyText()}");
    }
}

function main(): int32 {
    try {
        prisma.start({
            port: 8080,
            routes: (r: Router) -> {
                r.get("/", (ctx: Context) -> { ctx.html("<h1>Hola</h1>"); });
                r.controller("/users", Users {});
            }
        });
    } catch (NetError e) {
        return 1;
    }
    return 0;
}
```

In the program's `larimar.toml`:

```toml
[dependencies]
prisma = "../larimar-prisma"
```

## Examples

Each one goes inside `routes: (r: Router) -> { ... }`. They were compiled and run with Larimar 2.1.0.

### Path and query parameters

```actionscript
// GET /hello/ana?times=3  ->  Hola, ana (3)
r.get("/hello/:name", (ctx: Context) -> {
    let times: String = ctx.query("times") ?? "1";
    ctx.text("Hola, ${ctx.param("name")} (${times})");
});
```

Both come decoded (`/hello/ana%20m` gives `"ana m"`). `param` gives `""` when the route has no such
parameter; `query` gives `null` when the query has no such name.

### JSON in and out

```actionscript
import std.encoding.json { JsonError };

r.post("/echo", (ctx: Context) -> {
    try {
        let body: Table = ctx.bodyJson();
        ctx.json({ received: body });
    } catch (JsonError e) {
        ctx.status(400);
        ctx.json({ error: "not JSON" });
    }
});
```

### Returning a file

```actionscript
import std.io { IoError };
import std.io.files as Files;

r.get("/report", (ctx: Context) -> {
    try {
        ctx.bytes(Files.readBytes("files/report.pdf"), "application/pdf");
        ctx.setHeader("Content-Disposition", "attachment; filename=\"report.pdf\"");
    } catch (IoError e) {
        ctx.status(404);
        ctx.text("Not Found");
    }
});
```

`ctx.bytes` takes any bytes: a file, an image made in the program, a zip. The file is read whole, so this is
for files of a reasonable size.

### Static files

```actionscript
// /assets/app.css -> public/app.css, /assets/ -> public/index.html
r.staticFiles("/assets", "public");
```

### Before and after

```actionscript
// Before: every path under /admin needs the token; halt() stops the route.
r.before("/admin/*", (ctx: Context) -> {
    if ((ctx.header("Authorization") ?? "") != "Bearer secret") {
        ctx.status(401);
        ctx.text("Unauthorized");
        ctx.halt();
    }
});

// After: on every answer, even a 404 or a halted one.
r.after("*", (ctx: Context) -> {
    ctx.setHeader("X-Content-Type-Options", "nosniff");
    println("${ctx.method()} ${ctx.path()} ${ctx.code}");   // GET /admin/stats 401
});

r.get("/admin/stats", (ctx: Context) -> { ctx.json({ ok: true }); });
```

### Controllers and groups under a prefix

```actionscript
class Users implements Controller {
    override function routes(r: Router in self): void {
        r.before("/*", self::audit);         // only the paths of this controller
        r.get("/", self::list);              // GET /users
        r.get("/:id", self::show);           // GET /users/7
    }
    function audit(ctx: Context): void { ctx.setHeader("X-Controller", "users"); }
    function list(ctx: Context): void { ctx.json({ count: 2 }); }
    function show(ctx: Context): void { ctx.json({ id: ctx.param("id") }); }
}

r.controller("/users", Users {});
r.path("/api/v1", (r: Router) -> {           // routes under a prefix, without a class
    r.get("/ping", (ctx: Context) -> { ctx.text("pong"); });           // GET /api/v1/ping
    r.controller("/people", Users {});                                 // GET /api/v1/people/7
});
```

### Redirects and status codes

```actionscript
r.get("/old", (ctx: Context) -> { ctx.redirect("/hello/ana"); });        // 302

r.post("/users", (ctx: Context) -> {
    ctx.status(201);
    ctx.text("created");
});
```

### State shared by the threads

Each thread has its own Router, so what every request must see goes in a `synchronized` object created in
the default memory:

```actionscript
synchronized class Hits {
    let n: int64 = 0;
    function add(): int64 { self.n += 1; return self.n; }
}

function main(): int32 {
    let hits: Hits in default = {};
    try {
        prisma.start({
            port: 8080,
            routes: (r: Router) -> {
                r.get("/count", (ctx: Context) -> { ctx.text("visit ${hits.add()}"); });
            }
        });
    } catch (NetError e) {
        return 1;
    }
    return 0;
}
```

### Stopping the server

```actionscript
import std.net { NetError, StopSignal };

let quit: StopSignal in default = {};
prisma.start({
    port: 8080,
    stop: quit,                    // start() returns after quit.stop()
    routes: (r: Router) -> {
        r.get("/stop", (ctx: Context) -> {
            quit.stop();
            ctx.text("bye");
        });
    }
});
```

### HTTPS

```actionscript
import std.net { OpenSslProvider };

let tls: OpenSslProvider in default = {};
tls.open("fullchain.pem", "privkey.pem");          // inside the try of main: it throws NetError
prisma.start({ port: 8443, tls: tls, routes: (r: Router) -> { ... } });
```

## Reference

- **`prisma.start({ ... })`** listens and serves until its `stop` (a `StopSignal`) says stop. Its fields:
  `host` (`"127.0.0.1"`), `port` (8080), `threads` (16), `stackSize` (64 KB per thread, enough with TLS),
  `tls` (an `OpenSslProvider`), `stop`, `maxBody` (1 MB) and `routes`.
- **Each thread builds its own `Router`**: `routes` is called once in each thread. The handlers and
  controllers of a thread are its own and need no lock; what the threads share goes in `synchronized`
  objects created in the default memory.
- **Routes:** `get`, `post`, `put`, `patch`, `delete`; `/users/:id` takes a parameter (`ctx.param("id")`),
  a last `*` takes the rest. No route: 404; the path with another method: 405. `HEAD` uses the `GET` route.
  A last `/` in the request is ignored (`/users/` is `/users`).
- **Prefixes:** `r.controller("/users", c)` puts the routes, filters and static folders of a `Controller`
  under `/users` (its `"/"` is `/users`); `r.path("/api", (r: Router) -> { ... })` does it without a class.
  They nest; `""` adds no prefix.
- **Filters:** `r.before("/api/*", h)` runs before the route of the paths it matches (`"*"` for all), in
  the order they were added; one that calls `ctx.halt()` stops the ones after it and the route.
  `r.after("*", h)` runs after the route, always (after a 404 or a `halt()` too).
- **Static files:** `r.staticFiles("/assets", "public")` answers `/assets/app.css` with `public/app.css`,
  and a folder with its `index.html`, for `GET` and `HEAD` when no route matches. The Content-Type comes
  from the extension. A path with `..`, `.`, `\` or `:` (also as `%2e%2e`) is a 404, so nothing outside the
  folder is sent; a file over `r.maxFile` (10 MB) too, because the file is read whole.
- **`Context`:** `method()`, `path()`, `param(name)`, `query(name)`, `header(name)`, `bodyText()`,
  `bodyJson()`; the answer with `status(code)`, `setHeader(name, value)`, `text`, `html`, `json`,
  `bytes(data, contentType)`, `redirect(url)`, and `halt()`. The answer is written when the handler and the
  afters return. `Files.readBytes(path)` (`std.io.files`) gives a whole file as bytes, for
  `ctx.bytes`.
- **Each request has its own memory**, freed when its answer has been written.

## The parser

`prisma.http` reads HTTP/1.1 (RFC 9112) and refuses what lenient parsers guess at, because that is where
request smuggling comes from: a request with both `Content-Length` and `Transfer-Encoding` (400), two
`Content-Length` (400), a folded header (400), a bare CR or LF (400), a space before `:` (400), no `Host`
in HTTP/1.1 (400), a coding other than `chunked` (501), another version (505), a head over 16 KB (431), a
body over `maxBody` (413). Pipelined requests are answered in order.

## Not yet

HTTP/2, `Last-Modified`/`ETag` and 304 for static files, sending big files by parts, templates,
WebSockets and SSE.
