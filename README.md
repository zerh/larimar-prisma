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
        r.get("/users/:id", self::show);
        r.post("/users", self::create);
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
                r.controller(Users {});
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

## How it works

- **`prisma.start({ ... })`** listens and serves until its `stop` (a `StopSignal`) says stop. Its fields:
  `host` (`"127.0.0.1"`), `port` (8080), `threads` (16), `stackSize` (64 KB per thread, enough with TLS),
  `tls` (an `OpenSslProvider`), `stop`, `maxBody` (1 MB) and `routes`.
- **Each thread builds its own `Router`**: `routes` is called once in each thread. The handlers and
  controllers of a thread are its own and need no lock; what the threads share goes in `synchronized`
  objects created in the default memory.
- **Routes:** `get`, `post`, `put`, `patch`, `delete`; `/users/:id` takes a parameter (`ctx.param("id")`),
  a last `*` takes the rest. No route: 404; the path with another method: 405. `HEAD` uses the `GET` route.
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
