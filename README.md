# Larimar Prisma

**Site and manual:** https://zerh.github.io/larimar-prisma/ ([manual](https://zerh.github.io/larimar-prisma/manual.html), [tutorials](https://zerh.github.io/larimar-prisma/tutorials.html))

A small web framework for [Larimar](https://github.com/zerh/larimar) (2.5.0 or later), in the style of Javalin: routes with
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

## Getting started

The command `larimar prisma` comes in this repository (`tools/prisma`). Install it once, as a command of
`larimar` (a plugin: it copies the program to `$LARIMAR_HOME/bin` and writes
`$LARIMAR_HOME/plugins/prisma.toml`):

```sh
git clone https://github.com/zerh/larimar-prisma
larimar run larimar-prisma/tools/prisma -- install
```

Then:

```sh
larimar prisma new my-app      # a project with Prisma, a layout, a page and a route
cd my-app
larimar prisma dev             # builds and runs it, and again each time you save a file
```

`larimar prisma dev` watches `templates/`, `src/`, `public/` and `larimar.toml`: when one changes it
generates the templates, builds, and runs the new server in place of the old one. If the build fails, the
error is shown and the server that was running stays. It restarts the program; it does not change it while
it runs.

To use Prisma in a project of your own, name it in its `larimar.toml`:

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

### Errors and error pages

A handler cannot throw (a lambda in Larimar never does), so it catches what can fail and says the status;
`r.error(code, ...)` gives that status a page of its own:

```actionscript
r.error(404, (ctx: Context) -> { ctx.html("<h1>Not here: ${ctx.path()}</h1>"); });
r.error(500, (ctx: Context) -> { ctx.html("<h1>Something failed</h1>"); });

r.get("/report", (ctx: Context) -> {
    try {
        ctx.bytes(Files.readBytes("files/report.pdf"), "application/pdf");
    } catch (IoError e) {
        println("report: ${Files.message(e)}");
        ctx.status(500);                     // the page of r.error(500) answers
    }
});
```

A panic (an index out of range, `!` on null) in a handler ends that request with a 500, not the server;
its message goes to the error output.

### Forms and uploads

```actionscript
import prisma.http { Upload };

// <form method="post" enctype="multipart/form-data"> with the fields "title" and "photo"
r.post("/photos", (ctx: Context) -> {
    let title: String = ctx.form("title") ?? "";
    let photo: Upload? = ctx.file("photo");
    if (photo == null) {
        ctx.status(400);
        ctx.text("no photo");
        return;
    }
    // photo!.filename ("a.png", without folders), photo!.contentType, photo!.data (the bytes)
    ctx.text("${title}: ${photo!.filename}, ${photo!.data.length} bytes");
});
```

`ctx.form(name)` reads `application/x-www-form-urlencoded` and `multipart/form-data` alike. Never use the
`filename` the browser sent as a path as it is: choose the name of the file you save.

### Cookies

```actionscript
r.get("/dark", (ctx: Context) -> {
    ctx.setCookie({ name: "theme", value: "dark", maxAge: 30 * 24 * 3600 });   // HttpOnly, SameSite=Lax, Path=/
    ctx.text("theme: ${ctx.cookie("theme") ?? "light"}");
});
r.get("/light", (ctx: Context) -> { ctx.removeCookie("theme"); });
```

### Sessions and login

The session lives in a cookie signed with HMAC-SHA256: the browser can read it but not change it. Keep it
small (an id, a name) and without secrets.

```actionscript
import std.os as Os;

prisma.start({
    port: 8080,
    secret: Os.env("PRISMA_SECRET") ?? "", // a long random text; with "" sessions end when the server restarts
    sessionMaxAge: 7 * 24 * 3600,          // seconds
    routes: (r: Router) -> {
        r.post("/login", (ctx: Context) -> {
            // check ctx.form("user") and ctx.form("password") against your users first
            ctx.setSession("user", ctx.form("user") ?? "");
            ctx.redirect("/me");
        });
        r.get("/me", (ctx: Context) -> { ctx.text("user: ${ctx.session("user") ?? "nobody"}"); });
        r.post("/logout", (ctx: Context) -> {
            ctx.clearSession();
            ctx.redirect("/");
        });
    }
});
```

### CSRF

`r.csrf()` checks every `POST`, `PUT`, `PATCH` and `DELETE`: the field `_csrf` of the form, or the header
`X-CSRF-Token`, must be the token of the session; otherwise it answers 403. It covers every route, wherever
it is called (inside `r.path` or a controller, only those under the prefix).

```actionscript
r.csrf();
r.get("/login", (ctx: Context) -> {
    let token: String = ctx.csrfToken();
    ctx.html("<form method=post action=/login><input type=hidden name=_csrf value=${token}><input name=user><button>Enter</button></form>");
});
```

### WebSockets

```actionscript
import prisma.sockets { SocketHandler, Socket };

class Chat implements SocketHandler {
    override function opened(s: Socket): void {
        s.join(s.param("room"));
        s.set("name", s.request().query("name") ?? "someone");
    }

    override function received(s: Socket, text: String): void {
        s.toRoom(s.param("room"), "${s.get("name")!}: ${text}");
    }

    override function closed(s: Socket): void { s.toRoom(s.param("room"), "${s.get("name")!} left"); }
}

r.socket("/chat/:room", Chat {});
```

```js
const socket = new WebSocket("wss://example.com/chat/cafe?name=ana");
socket.onmessage = (e) => { line.textContent = e.data; };      // as text, never as HTML
socket.send("hello");
```

All of them run in one thread, and `live.send(room, text)` (a `Live`) reaches a room from any other. Only the pages of
the same host may open one (`origins`). With TLS, put a proxy in front (Caddy, nginx). There is a whole chat in
`examples/chat`, and the rest is in the [manual](docs/manual.md).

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
  `host` (`"127.0.0.1"`), `port` (8080), `threads` (8), `stackSize` (64 KB per thread, enough with TLS),
  `tls` (an `OpenSslProvider`), `stop`, `maxBody` (1 MB), `secret` (signs the sessions), `sessionMaxAge`
  (7 days) and `routes`.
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
  `bytes(data, contentType)`, `render(template)`, `redirect(url)`, and `halt()`. The answer is written when the handler and the
  afters return. `Files.readBytes(path)` (`std.io.files`) gives a whole file as bytes, for
  `ctx.bytes`.
- **Error pages:** `r.error(code, h)` runs after the route (and before the afters) when the answer has that
  status.
- **Forms, cookies and sessions:** `ctx.form(name)`, `ctx.file(name)` (an `Upload`), `ctx.cookie(name)`,
  `ctx.setCookie({ ... })` (a `Cookie`: `maxAge`, `path`, `domain`, `httpOnly`, `secure`, `sameSite`),
  `ctx.removeCookie(name)`, `ctx.session(name)`, `ctx.setSession(name, value)`, `ctx.removeSession(name)`,
  `ctx.clearSession()`, `ctx.csrfToken()`; `r.csrf()`. The session cookie is `prisma_session` (HttpOnly,
  SameSite=Lax, Secure with TLS).
- **Each request has its own memory**, freed when its answer has been written.

## Templates

Templates are written like [Quarkus Qute](https://quarkus.io/guides/qute-reference) and turned into Larimar
modules by `larimar prisma` (see [Getting started](#getting-started)). The compiler then checks
their expressions and types, and they run as plain code: no interpreter at run time.

```
my-app/
├── templates/            the templates you write
│   ├── base.html
│   └── profile.html
└── src/
    └── templates/        what the tool writes (do not edit; add it to .gitignore)
        ├── base.lar
        └── profile.lar
```

`larimar prisma dev` generates them by itself. Without it, before `larimar build`:

```sh
larimar prisma                                # templates/ -> src/templates/
larimar prisma templates views src/views      # other folders
```

`templates/profile.html` becomes the module `templates.profile`:

```html
{@models.User user}
{@models.Post[] posts}
{! a comment !}
{#include base}
  {#title}Profile of {user.name}{/title}
  <h1>Hola, {user.name}</h1>
  <p>{user.bio.raw}</p>
  {#fragment id=postList}
    <ul id="posts">
      {#for p in posts}
        <li>{p.title}{#if p.likes > 10} (popular){#else if p.likes == 0} (new){/if}</li>
      {/for}
    </ul>
  {/fragment}
{/include}
```

and `templates/base.html` is the layout:

```html
<!doctype html>
<html>
  <head><title>{#insert title}Prisma{/insert}</title></head>
  <body>
    {#insert /}
  </body>
</html>
```

```actionscript
import templates.profile as Profile;

r.get("/profile", (ctx: Context) -> { ctx.render(Profile.Page { user: user, posts: posts }); });
r.get("/profile/posts", (ctx: Context) -> { ctx.render(Profile.PostList { posts: posts }); });   // the fragment alone (htmx)
```

| Template | What it does |
|---|---|
| `{@models.User user}` | a parameter: `import models { User };` and `user: User` |
| `{expr}` | the value of a Larimar expression, escaped for HTML (`&`, `<`, `>`, `"`, `'`) |
| `{expr.raw}` | the value without escaping: only for HTML you trust |
| `{#if c}`, `{#else if c}`, `{#else}`, `{/if}` | conditions (Larimar expressions) |
| `{#for p in posts}` ... `{/for}` | a loop (also `{#for i, p in posts}`) |
| `{#include base}` ... `{/include}` | uses `base` as layout: `{#title}...{/title}` fills its `{#insert title}`, the rest its `{#insert /}` |
| `{#insert name}default{/insert}` | in a layout: where a section goes, with what goes when none is given |
| `{#fragment id=list}` ... `{/fragment}` | a part that is also rendered alone: `listHtml(...)`, with only the parameters it uses; `rendered=false` leaves it out of the page |
| `{! comment !}` | nothing |
| `{| text |}` | the text as it is, braces included |
| `{/}` | closes the last block |

Each module has a class `Page` whose fields are the parameters, for `ctx.render(Profile.Page { ... })`, and
one for each fragment, named after it (`PostList`). It also has `html(params): String`, the HTML as text
(for an email, say), and `render(out, params)`, and the same pair for each fragment (`postListHtml`,
`postList`). A `{` followed by a space or a line break, or by `name:`, is text, so
CSS and JavaScript need nothing special. A line with only a block tag or a comment leaves no empty line.
The generated code has `// templates/profile.html:7` above each expression, to find what an error of the
compiler is about.

## The parser

`prisma.http` reads HTTP/1.1 (RFC 9112) and refuses what lenient parsers guess at, because that is where
request smuggling comes from: a request with both `Content-Length` and `Transfer-Encoding` (400), two
`Content-Length` (400), a folded header (400), a bare CR or LF (400), a space before `:` (400), no `Host`
in HTTP/1.1 (400), a coding other than `chunked` (501), another version (505), a head over 16 KB (431), a
body over `maxBody` (413). Pipelined requests are answered in order.

## Not yet

A database, `Last-Modified`/`ETag` and 304 for static files, the `Date` header, an access log,
CORS, sending big files by parts, SSE, HTTP/2.

## License

MIT: see [LICENSE](LICENSE).
