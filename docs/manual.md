# Prisma Manual

Prisma is a small web framework for [Larimar](https://zerh.github.io/larimar/), in the style of Javalin:
routes with lambdas or with classes, templates that the compiler checks, forms, sessions and static files.
It runs on `TcpServer` of `std.net`, with HTTP/1.1, keep-alive and optional TLS.

This manual is also [in Spanish](manual.es.md). To learn by making something, the [tutorials](https://zerh.github.io/larimar-prisma/tutorials.html).

## 1. Getting started

### What you need

[Larimar](https://zerh.github.io/larimar/) 2.5.0 or later, and the repository of Prisma:

```sh
git clone https://github.com/zerh/larimar-prisma
```

### The command `larimar prisma`

Prisma comes with a small program that adds the command `larimar prisma`. Install it once (it copies the
program to `$LARIMAR_HOME/bin` and writes `$LARIMAR_HOME/plugins/prisma.toml`):

```sh
larimar run larimar-prisma/tools/prisma -- install
```

The `--` separates what is for `larimar run` from what is for the program.

| Command | What it does |
|---|---|
| `larimar prisma new my-app` | a project that uses Prisma: a route, a layout, a page and a style sheet |
| `larimar prisma dev` | builds and runs the project, and again each time a file changes |
| `larimar prisma` | turns `templates/` into `src/templates/` |
| `larimar prisma templates <in> <out>` | the same, with other folders |

### A first application

```sh
larimar prisma new my-app
cd my-app
larimar prisma dev
```

Open `http://127.0.0.1:8080`. Change `templates/index.html` and reload the page: `dev` watches
`templates/`, `src/`, `public/` and `larimar.toml`, and when one changes it generates the templates, builds,
and runs the new server in place of the old one. If the build fails, the error is shown and the server that
was running stays. It restarts the program; it does not change it while it runs.

### Prisma in a project of your own

Name it in the `[dependencies]` of its `larimar.toml`, with the folder of the repository:

```toml
[dependencies]
prisma = "../larimar-prisma"
```

## 2. The server

```larimar
import prisma;
import prisma { Router, Context };
import std.net { NetError };

function main(): int32 {
    try {
        prisma.start({
            port: 8080,
            routes: (r: Router) -> {
                r.get("/", (ctx: Context) -> { ctx.text("Hola"); });
            }
        });
    } catch (NetError e) {
        return 1;
    }
    return 0;
}
```

`prisma.start({ ... })` listens and serves until its `stop` says stop; it throws `NetError` when it cannot
listen. Its fields:

| Field | Default | What it is |
|---|---|---|
| `host` | `"127.0.0.1"` | where it listens; `"0.0.0.0"` for every interface |
| `port` | `8080` | |
| `threads` | `8` | requests served at the same time; more when the handlers wait (a database, another server) |
| `stackSize` | 64 KB | the stack of each thread; 0 is the size of the system |
| `tls` | `null` | an `OpenSslProvider`: then it is https |
| `stop` | `null` | a `StopSignal`: `start` returns after its `stop()` |
| `maxBody` | 1 MB | the largest body of a request; a bigger one is answered 413 |
| `maxQueue` | 1024 | connections with a request waiting for a free thread; more are closed at once |
| `secret` | `""` | the key that signs the sessions (chapter 8) |
| `sessionMaxAge` | 7 days | how long a session lasts, in seconds |
| `routes` | | adds the routes |

**Each thread builds its own `Router`:** `routes` is called once in each thread. So the handlers and the
controllers of a thread are its own and need no lock. What every request must see goes in a
`synchronized` object created in the default memory (chapter 10).

**Each request has its own memory,** freed when its answer has been written: what a handler makes for one
request costs nothing after it.

## 3. Routes

```larimar
r.get("/", (ctx: Context) -> { ctx.text("home"); });
r.post("/users", (ctx: Context) -> { ctx.status(201); });
r.put("/users/:id", (ctx: Context) -> { ... });
r.patch("/users/:id", (ctx: Context) -> { ... });
r.delete("/users/:id", (ctx: Context) -> { ... });
```

- **`:name`** takes one segment of the path: `ctx.param("name")`, decoded (`/hello/ana%20m` gives
  `"ana m"`). It gives `""` when the route has no such parameter.
- **A last `*`** takes the rest: `/files/*`.
- **No route:** 404. **The path with another method:** 405.
- **`HEAD`** is answered by the `GET` route, without the body.
- **A last `/`** of the request is ignored: `/users/` is `/users`.

```larimar
// GET /hello/ana?times=3  ->  Hola, ana (3)
r.get("/hello/:name", (ctx: Context) -> {
    let times: String = ctx.query("times") ?? "1";
    ctx.text("Hola, ${ctx.param("name")} (${times})");
});
```

## 4. Controllers and prefixes

A class that implements `Controller` adds its routes in `routes`, as references to its methods:

```larimar
import prisma { Router, Context, Controller };

class Users implements Controller {
    override function routes(r: Router in self): void {
        r.before("/*", self::audit);         // only the paths of this controller
        r.get("/", self::list);              // GET /users
        r.get("/:id", self::show);           // GET /users/7
        r.post("/", self::create);           // POST /users
    }

    function audit(ctx: Context): void { ctx.setHeader("X-Controller", "users"); }
    function list(ctx: Context): void { ctx.json({ count: 2 }); }
    function show(ctx: Context): void { ctx.json({ id: ctx.param("id") }); }
    function create(ctx: Context): void {
        ctx.status(201);
        ctx.text("created: ${ctx.bodyText()}");
    }
}

r.controller("/users", Users {});
```

- **`r.controller(prefix, c)`** puts the routes, filters and static folders of `c` under the prefix: its
  `"/"` is `/users`, its `"/:id"` is `/users/:id`. `""` adds no prefix.
- **`Router in self`** in `routes` says that the router and the controller live in the same memory, so the
  router can keep the references to the methods (`self::list`).
- **The same controller** can be mounted twice: `r.controller("/api/v2/users", Users {})`.

**`r.path`** groups routes under a prefix without a class. Prefixes nest:

```larimar
r.path("/api/v1", (r: Router) -> {
    r.get("/ping", (ctx: Context) -> { ctx.text("pong"); });   // GET /api/v1/ping
    r.controller("/people", Users {});                         // GET /api/v1/people/7
});
```

## 5. The Context

The handlers get a `Context`: the request and the answer. The answer is written when the handler and the
afters return.

### The request

| Method | What it gives |
|---|---|
| `method()` | `"GET"`, `"POST"`... |
| `path()` | the path without the query: `"/users/7"` |
| `param(name)` | a parameter of the path, decoded |
| `query(name)` | a parameter of the query, decoded, or `null` |
| `header(name)` | a header (the name ignoring case), or `null` |
| `bodyText()` | the body as text |
| `bodyJson()` | the body parsed as JSON (a `Table`); throws `JsonError` |
| `form(name)`, `file(name)` | a field, a file of a form (chapter 7) |
| `cookie(name)` | a cookie, or `null` |
| `session(name)` | a value of the session, or `null` |

### The answer

| Method | What it does |
|---|---|
| `status(code)` | the status (200 unless another is set) |
| `render(t)` | a template (chapter 9): `ctx.render(Profile.Page { user: u })` |
| `text(s)`, `html(s)` | text, HTML |
| `json(t)` | a `Table` as JSON |
| `bytes(data, contentType)` | bytes: a file, an image, anything binary |
| `redirect(url)` | 302 to `url` (or the 3xx set before) |
| `setHeader(name, value)` | a header; a `\r` or `\n` in it is removed |
| `setCookie({...})`, `removeCookie(name)` | cookies (chapter 7) |
| `halt()` | in a `before`: the route does not run (chapter 6) |

### JSON in and out

```larimar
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

```larimar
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

The file is read whole: this is for files of a reasonable size.

## 6. Filters and errors

### Before and after

```larimar
// before: every path under /admin needs the token; halt() stops the route
r.before("/admin/*", (ctx: Context) -> {
    if ((ctx.header("Authorization") ?? "") != "Bearer secret") {
        ctx.status(401);
        ctx.text("Unauthorized");
        ctx.halt();
    }
});

// after: on every answer, even a 404 or a halted one
r.after("*", (ctx: Context) -> {
    ctx.setHeader("X-Content-Type-Options", "nosniff");
    println("${ctx.method()} ${ctx.path()} ${ctx.code}");
});
```

The order of a request: the befores that match its path, in the order they were added (one that calls
`halt()` stops the ones after it and the route); the route; the page of its status, if there is one; the
afters, always.

### Error pages

```larimar
r.error(404, (ctx: Context) -> { ctx.html("<h1>Not here: ${ctx.path()}</h1>"); });
r.error(500, (ctx: Context) -> { ctx.html("<h1>Something failed</h1>"); });
```

`r.error(code, h)` runs after the route when the answer has that status.

### When something fails

A handler cannot throw: in Larimar a lambda never does. So it catches what can fail and says the status,
and the page of that status answers:

```larimar
r.get("/report", (ctx: Context) -> {
    try {
        ctx.bytes(Files.readBytes("files/report.pdf"), "application/pdf");
    } catch (IoError e) {
        println("report: ${Files.message(e)}");
        ctx.status(500);
    }
});
```

A panic (an index out of range, `!` on null) in a handler ends that request, not the server: Prisma
answers it with a 500, the message of the panic goes to the error output, what the request made in its
own memory is freed, and the server goes on with the others. A panic is still a mistake to fix: look at the
error output. (With tcc, a panic still ends the program: run it under something that starts it again,
chapter 12.)

## 7. Forms, uploads and cookies

### Forms

`ctx.form(name)` reads `application/x-www-form-urlencoded` and `multipart/form-data` alike;
`ctx.file(name)` gives a file of a multipart form, an `Upload`:

```larimar
import prisma.http { Upload };

r.post("/photos", (ctx: Context) -> {
    let title: String = ctx.form("title") ?? "";
    let photo: Upload? = ctx.file("photo");
    if (photo == null) {
        ctx.status(400);
        ctx.text("no photo");
        return;
    }
    ctx.text("${title}: ${photo!.filename}, ${photo!.data.length} bytes");
});
```

An `Upload` has `field`, `filename` (without folders: `../../x.pdf` gives `x.pdf`), `contentType` and
`data` (the bytes). Never use the `filename` as a path as it is: choose the name of the file you save. A form
has at most 1000 parts, and all of it fits in `maxBody`. [A tutorial](tutorials/gallery.md) builds a photo gallery.

### Cookies

```larimar
r.get("/dark", (ctx: Context) -> {
    ctx.setCookie({ name: "theme", value: "dark", maxAge: 30 * 24 * 3600 });
    ctx.text("theme: ${ctx.cookie("theme") ?? "light"}");
});
r.get("/light", (ctx: Context) -> { ctx.removeCookie("theme"); });
```

A `Cookie` has `name`, `value`, `maxAge` (seconds; -1 until the browser closes, 0 removes it), `path`
(`"/"`), `domain`, `httpOnly` (`true`), `secure` (`false`) and `sameSite` (`"Lax"`). What a cookie cannot
hold (spaces, `;`, `,`, `"`, `\`, control bytes) is removed.

## 8. Sessions and CSRF

### Sessions

The session lives in a cookie (`prisma_session`) signed with HMAC-SHA256 and with a date when it ends: the
browser can read it, but not change it. Keep it small (a cookie holds about 4 KB) and without secrets: an
id, a name.

```larimar
import std.os as Os;

prisma.start({
    port: 8080,
    secret: Os.env("PRISMA_SECRET") ?? "",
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

| Method | What it does |
|---|---|
| `session(name)` | a value, or `null` |
| `setSession(name, value)` | keeps a value |
| `removeSession(name)` | removes one |
| `clearSession()` | ends the session (its cookie is removed) |

- **`secret`** is a long random text, from the environment or a file, never in the code. With `""` the
  server makes one when it starts, and the sessions end when it restarts.
- A cookie with a bad signature, or an old one, is no session.
- The cookie is `HttpOnly`, `SameSite=Lax`, and `Secure` when there is TLS.

### CSRF

`r.csrf()` checks every `POST`, `PUT`, `PATCH` and `DELETE`: the field `_csrf` of the form, or the header
`X-CSRF-Token`, must be `ctx.csrfToken()` of the session; otherwise it answers 403. It covers every route,
wherever it is called (inside `r.path` or a controller, only those under the prefix).

```larimar
r.csrf();
r.get("/login", (ctx: Context) -> {
    let token: String = ctx.csrfToken();
    ctx.html("<form method=post action=/login><input type=hidden name=_csrf value=${token}><input name=user><button>Enter</button></form>");
});
```

## 9. Templates

A template is an HTML file with tags of its own. They are written like [Quarkus Qute](https://quarkus.io/guides/qute-reference), with one
difference: **they are not interpreted at run time**. `larimar prisma` turns each one into a Larimar module, and the compiler builds
it with the rest. So:

- A name that does not exist, or a type that does not fit, **does not compile**. The error never reaches the users.
- No file is read or parsed on each request: rendering a page is concatenating texts.
- The templates are part of the executable. There is no `templates/` folder to copy to the server.

This chapter uses a small shop, whose whole code is in [`examples/shop`](https://github.com/zerh/larimar-prisma/tree/main/examples/shop).

### Location

```
shop/
├── templates/            what you write
│   ├── products.html
│   ├── layouts/base.html
│   └── parts/menu.html
└── src/
    └── templates/        what larimar prisma writes (do not edit it; it is in .gitignore)
```

`templates/layouts/base.html` becomes the module `templates.layouts.base`. Since they are names of modules, files and folders have only letters,
digits and `_`: `my-page.html` is not valid. `larimar prisma dev` generates them by itself; without it, run `larimar prisma` before
`larimar build`.

### A complete example

**`src/models.lar`**

```larimar
public class Product {
    let id: int32;
    let name: String;
    let price: float64;
    let stock: int32 = 0;
    let note: String? = null;

    function soldOut(): bool { return self.stock == 0; }
}
```

**`templates/products.html`**

```html
{@models.Product[] products}
{@String query}
{! the page of the products: its search changes only the rows !}
{#include layouts/base}
  {#title}{products.length} products{/title}

  <h1>Products</h1>
  <input name="q" value="{query}" hx-get="/products/search" hx-trigger="input" hx-target="#rows">

  <ul id="rows">
    {#fragment id=rows}
      {#for i, p in products}
        <li class="{p.soldOut() ? "gone" : "here"}">
          {i + 1}. {p.name}, {p.price} USD
          {#if p.soldOut()}
            <em>sold out</em>
          {#else if p.stock < 3}
            <em>only {p.stock} left</em>
          {/if}
          {#if p.note != null}
            <small>{p.note!}</small>
          {/if}
        </li>
      {/for}
      {#if products.length == 0}
        <li>Nothing found</li>
      {/if}
    {/fragment}
  </ul>

  {#fragment id=counter}
    <p id="counter" hx-swap-oob="true">{products.length} found</p>
  {/fragment}
{/include}
```

And to answer with it, each module has a class `Page`, whose fields are the parameters:

```larimar
import templates.products as Products;

r.get("/products", (ctx: Context) -> {
    ctx.render(Products.Page { products: stock(), query: "" });
});
```

The following sections explain each part.

### Parameters: `{@type name}`

The first lines say what the template needs. The type is written as in Larimar, and when it is yours, with its module in front:

| In the template | What the page receives |
|---|---|
| `{@String query}` | `query: String` |
| `{@bool admin}` | `admin: bool` |
| `{@String? note}` | a text that can be `null` |
| `{@models.Product product}` | a `Product` of `src/models.lar` |
| `{@models.Product[] products}` | a list of them |

Without one of them, `Products.Page { ... }` does not compile either: a page cannot be left without its data. A template sees only its
parameters, not the variables of the program.

### Values: `{expression}`

Between braces goes **an expression of Larimar**, not a small language apart: fields, methods, arithmetic, comparisons, `? :`, `??`.

```html
{p.name}
{p.price * 1.18}
{i + 1}
{p.soldOut() ? "gone" : "here"}
{p.name.toUpperCase()}
{tags.join(", ")}
```

- **It has to be able to be a text**: texts, numbers and `bool`. An object or a list whole is an error; use its fields, a `{#for}` or a `join`.
- **It starts with a letter, a digit or `_`.** `{"hello"}` or `{(a + b) * 2}` are left as they are, as text. Turn them around: `{2 * (a + b)}`.
- **What needs calculating goes in a method**, as `soldOut()` above. The template reads better, and the method serves elsewhere.

### Optional values

A `String?` cannot be written as it is: the compiler asks what to do when there is none. There are two answers:

```html
{p.note ?? "no notes"}

{#if p.note != null}
  <small>{p.note!}</small>
{/if}
```

### Escaping

Each `{expression}` is escaped: `&`, `<`, `>`, `"` and `'` go out as `&amp;`, `&lt;`, `&gt;`, `&quot;` and `&#39;`. If somebody calls their
product `<script>...`, it is seen as text and runs nothing. There is nothing to remember: it is what happens if you do nothing.

It protects in two places, which are nearly all: **the text** of the page, and **an attribute between quotes**. In others, escaping HTML is not
enough:

| Where | What to do |
|---|---|
| `<p class={x}>`, without quotes | put them: `<p class="{x}">` |
| Inside `<script>` | take the value to an attribute, `<div id="map" data-place="{place}">`, and read it with `dataset.place` |
| `href="{url}"`, when somebody else writes the address | check that it starts with `https://`: a `javascript:` has nothing to escape |
| In a query, `href="/search?q={q}"` | `Url.encode(q)` of `std.encoding.url`, in a method or before rendering |

`{expression.raw}` writes without escaping. It is for HTML that **your program** made, such as the one of another template; never for what comes in a
form.

### Conditions: `{#if}`

```html
{#if p.soldOut()}
  <em>sold out</em>
{#else if p.stock < 3}
  <em>only {p.stock} left</em>
{#else}
  <em>{p.stock} left</em>
{/if}
```

The condition is a `bool`, as in Larimar: a text or a list do not count as true by themselves (`{#if products.length > 0}`). It also goes in the
middle of a tag: `<input type="checkbox" {#if done}checked{/if}>`.

### Loops: `{#for}`

```html
{#for p in products}<li>{p.name}</li>{/for}
{#for i, p in products}<li>{i + 1}. {p.name}</li>{/for}
{#for page in 1..total + 1}<a href="?page={page}">{page}</a>{/for}
```

`i` starts at 0, and a range does not include its end. There is no `{#else}` in a loop: when the list may be empty, `{#if products.length == 0}`
after it.

### Layouts: `{#include}` and `{#insert}`

What all the pages share is written once. The layout says **where** each thing goes, with `{#insert}`:

**`templates/layouts/base.html`**

```html
<!doctype html>
<html lang="en">
  <head>
    <title>{#insert title}My shop{/insert}</title>
    <script src="https://cdn.jsdelivr.net/npm/htmx.org@2.0.4/dist/htmx.min.js"></script>
    {#insert head /}
  </head>
  <body>
    {#include parts/menu /}
    {#insert /}
  </body>
</html>
```

And the page says **what** goes there, inside `{#include layouts/base}`:

```html
{#include layouts/base}
  {#title}{products.length} products{/title}
  <h1>Products</h1>
{/include}
```

- `{#title}...{/title}` fills `{#insert title}`. Everything outside a section fills `{#insert /}`, the one without a name.
- What is inside an `{#insert title}` is what goes when the page does not say it: here, `My shop`.
- A section the layout does not have is an error: `'layouts/base' has no {#insert titel}`.
- The name is the path from `templates/`, without `.html`.

**A layout has no parameters.** What it shows of each page, such as the name of who is logged in, goes as a section: `{#insert user /}` in the layout
and `{#user}{me}{/user}` in the page.

**A layout can be inside another.** It includes it and passes on the sections it wants to leave open:

**`templates/layouts/admin.html`**

```html
{#include layouts/base}
  {#title}Admin: {#insert title /}{/title}
  {#head}{#insert head /}{/head}
  <aside>Only for the team</aside>
  {#insert /}
{/include}
```

### Reusable components

A component without data is included directly: `{#include parts/menu /}`.

A component **with** data is a template with parameters, and it cannot be included. It is rendered as text and passed as a parameter, with `.raw` because
it is already HTML:

**`templates/parts/price.html`**

```html
{@float64 amount}
<span class="price">{amount} USD</span>
```

```larimar
import templates.parts.price as Price;

ctx.render(Offer.Page { price: Price.html(3.5) });      // in offer.html: {@String price} ... {price.raw}
```

### Fragments and htmx

A fragment is a named part of a page. It goes in the page as if it were not there, and **it can also be answered alone**, which is what
[htmx](https://htmx.org) needs to change a part without loading the whole page:

```html
<ul id="rows">
  {#fragment id=rows}
    {#for p in products}<li>{p.name}</li>{/for}
  {/fragment}
</ul>
```

Each one has its class, with its name in capitals, and only the parameters it uses: here, `products` but not `query`.

```larimar
ctx.render(Products.Rows { products: found });
```

So the rows are written in a single place, and the page and the search cannot end up different.

**Several in one answer.** Each fragment also has a function that gives it as text, `rowsHtml`. With them two parts of the page are changed at once: htmx
puts the first where `hx-target` says, and the one with `hx-swap-oob="true"` where its `id` is:

```larimar
ctx.html("${Products.rowsHtml(found)}${Products.counterHtml(found)}");
```

- **`{#fragment id=notice rendered=false}`** is not in the page: it exists only to be answered alone.
- A fragment can be inside an `{#if}` or another fragment, but not inside a `{#for}`, because alone it would not know which turn it is. For one row, make it
  a template of its own.

### As text: mails, files and tests

Each module has `html(...)`, which gives the page as a `String`, with the parameters in the order they were written:

```larimar
mail.send(user.email, "Welcome", Welcome.html(user));
```

That makes them easy to test, without a server:

```larimar
import std.test { check };
import models { Product };
import templates.products as Products;

test function aNameCannotAddHtml(): void {
    let products: Product[*] = [Product { id: 1, name: "<script>", price: 1.0 }];
    let html: String = Products.rowsHtml(products);
    check(html.contains("&lt;script&gt;"), "the name is escaped");
    check(!html.contains("<script>"), "and there is no tag");
}
```

### CSS, JavaScript and other braces

A `{` is of the template only when a letter, a digit, `_`, `#`, `/`, `@`, `!` or `|` comes right after. So CSS and JavaScript written with spaces
need nothing: `p { color: red }`, `() => { send(); }`. Neither does an object, `{a: 1}`.

What does not fit is **code without spaces** (`{return 1}`) and **the repetitions of a pattern**: `pattern="[0-9]{4}"` goes out as `[0-9]4`. Between `{|` and
`|}` everything is left as it is:

```html
<input name="year" {| pattern="[0-9]{4}" |}>
```

What is long goes better in a file of `public/`, which the templates do not touch.

### Spaces

A line that has only a block tag or a comment leaves nothing, not even an empty line, so the HTML comes out clean. In the middle of a line they are respected:
`{#if a}x{/if} y` leaves the space.

### Generated code

It is good to have seen it once, because the errors of the compiler speak of it. This template:

```html
{@models.Product p}
{#if p.stock > 0}
  <b>{p.name}</b>
{/if}
```

is this function in `src/templates/`:

```larimar
public function render(prismaOut: StringBuilder, p: Product): void {
    // templates/card.html:2
    if (p.stock > 0) {
        prismaOut.add("<b>");
        // templates/card.html:3
        escapeHtmlInto(prismaOut, "${p.name}");
        prismaOut.add("</b>\n");
    }
}
```

### Build errors

There are two kinds of error. **Of the template**, with its file and its line:

| Message | What happens |
|---|---|
| `{#if} without {/if}` | it was not closed |
| `{/if} where {/for} was expected` | they are crossed |
| `'layouts/base' has no {#insert titel}` | a section the layout does not have |
| `no template 'nope' to include` | the path goes from `templates/`, without `.html` |
| `'parts/price' has parameters` | it is not included: it is rendered as text and passed |
| `a {#fragment} cannot be inside a {#for}` | make it a template of its own |
| `{#let} is not a tag here` | there are no more tags than the ones below |

**Of the compiler**, in the generated file. Above the line it says there is a comment with the place of the template:

| Message | What happens |
|---|---|
| `'models.Product' has no field 'nmae'` | a name is wrong |
| `Use of undeclared variable 'total'` | its `{@...}` is missing |
| `A value of type String? cannot be put inside a string` | it can be `null`: `??`, or an `{#if}` and `!` |
| `A value of type models.Product cannot be put inside a string` | it is an object: one of its fields is missing |

### Tag reference

| Tag | What it does |
|---|---|
| `{@models.User user}` | a parameter |
| `{expr}` | a value, escaped |
| `{expr.raw}` | a value without escaping |
| `{#if c}`, `{#else if c}`, `{#else}`, `{/if}` | conditions |
| `{#for p in list}`, `{#for i, p in list}`, `{/for}` | a loop |
| `{#include layout}` ... `{/include}` | the page inside a layout |
| `{#include part /}` | a component without data |
| `{#insert name}default{/insert}`, `{#insert /}` | in a layout: where a section goes, and where the rest |
| `{#name}` ... `{/name}` | in an include: what goes in `{#insert name}` |
| `{#fragment id=name}` ... `{/fragment}` | a part that can also be answered alone; `rendered=false`, only alone |
| `{! comment !}` | nothing: it does not reach the page either |
| `{\| text \|}` | the text as it is |
| `{/}` | closes the last block |

They do not declare variables or call functions of the program: what is missing is prepared in the handler or in a method of the data.

## 10. Static files and shared state

### Static files

```larimar
r.staticFiles("/assets", "public");      // /assets/app.css -> public/app.css
```

- A folder answers with its `index.html`.
- Only for `GET` and `HEAD`, and only when no route matches.
- The Content-Type comes from the extension (`html`, `css`, `js`, `json`, `svg`, `png`, `jpg`, `webp`,
  `woff2`, `pdf`, `wasm`...); any other is `application/octet-stream`.
- A path with `..`, `.`, `\` or `:` (also written `%2e%2e`) is a 404: nothing outside the folder is sent.
- The file is read whole; a file over `r.maxFile` (10 MB) is a 404.

### State shared by the threads

Each thread has its own Router, so what every request must see goes in a `synchronized` object created in
the default memory:

```larimar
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

## 11. WebSockets

A WebSocket is a connection that stays open: the browser and the server send texts to each other whenever they
want. It is for what changes in front of the person: a chat, a game, a board. `r.socket` gives those of a path to
a class that implements `SocketHandler`:

```larimar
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

There is a whole one in `examples/chat`, with its page.

- **All of them run in one thread**, apart from the ones that serve requests, so what your class keeps needs no
  lock. For the same reason, what takes long (a database, another server) would stop everybody: do it in another
  thread, and send the answer with a `Live`.
- **A `Socket` is only for that call.** What you want to remember of each one goes in `s.set(name, value)`, and
  `s.get(name)` gives it back while the connection lasts.
- **Rooms:** `join`, `leave`, `isIn`, `count(room)`, `toRoom(room, text)` and `toOthers(room, text)`, which is the
  same without the one who speaks. A room exists while someone is in it.
- `s.request()` is the request that opened it: its query, its cookies and its session. `s.close(4000, "why")`
  ends it (1000, or a code of yours from 4000 to 4999).
- Only texts, for now: a binary message closes the connection (1003).

### From the rest of the server

```larimar
import prisma.sockets { Live };

let live: Live in default = {};                                // in the default memory: every thread sees it

prisma.start({
    live: live,
    routes: (r: Router) -> {
        r.post("/news/:room", (ctx: Context) -> {
            live.send(ctx.param("room"), ctx.bodyText());
            ctx.text("${live.connected()}");                   // how many are connected
        });
    }
});
```

`live.send` can be called from any thread: a request, or one of yours that listens to something else.

### Who may open one

- The `before` of the path run first, as in a route: one that calls `ctx.halt()` refuses it, with its answer.
- **Only the pages of the same host.** Any page of the internet could open one, and the browser would send the
  cookies of the person with it. For others, `origins: "https://app.example.com"` in `prisma.start` (with commas),
  or `"*"` for any. A program that is not a browser sends no `Origin`, and is let in: check who it is.

### Limits

| Field of `prisma.start` | |
|---|---|
| `maxSockets` (10000) | how many at once; one more is answered 503. The system has its own limit too: `LimitNOFILE` in systemd |
| `maxMessage` (64 KB) | the longest message; past it, the connection closes with 1009 |
| `maxPending` (256 KB) | what waits for a client that does not read; past it, the connection ends |

A quiet connection is asked if it is there every 30 seconds, and it ends after 75 without a word. The browser does
not come back by itself: the page of `examples/chat` shows how.

**With TLS, put a proxy in front.** WebSockets do not work yet with the `tls` of Prisma (501). With Caddy it is one
line, and nothing else to say:

```
example.com {
    reverse_proxy 127.0.0.1:8080
}
```

## 12. Production

### Stopping the server

```larimar
import std.net { NetError, StopSignal };

let quit: StopSignal in default = {};
prisma.start({ port: 8080, stop: quit, routes: (r: Router) -> { ... } });   // returns after quit.stop()
```

### HTTPS

```larimar
import std.net { OpenSslProvider };

let tls: OpenSslProvider in default = {};
tls.open("fullchain.pem", "privkey.pem");          // inside the try of main: it throws NetError
prisma.start({ port: 8443, tls: tls, routes: (r: Router) -> { ... } });
```

Certificates of Let's Encrypt (Certbot) work as they are. A proxy in front (Caddy, nginx) is also a good
way: it does TLS, and Prisma gets plain HTTP, whose idle connections wait without holding a thread.

### Running it as a service

A panic in a handler ends only its request, but anything can stop a program (the machine restarts, a
panic outside a handler): run it under something that starts it again. With systemd:

```ini
[Service]
ExecStart=/srv/my-app/build/my-app
WorkingDirectory=/srv/my-app
Environment=PRISMA_SECRET=a-long-random-text
Restart=always
```

### Threads and memory

`threads` requests are served at the same time; the connections that wait between requests (keep-alive)
wait without a thread. Each thread has a stack of `stackSize` (64 KB): 1000 threads reserve about 64 MB. A
deep recursion, or big fixed arrays in local variables, need more.

## 13. Security

What Prisma does:

- **The parser refuses what opens request smuggling** instead of guessing: a request with both
  `Content-Length` and `Transfer-Encoding` (400), two `Content-Length` (400), a folded header (400), a bare
  CR or LF (400), a space before `:` (400), no `Host` in HTTP/1.1 (400), a coding other than `chunked`
  (501), another version (505), a head over 16 KB (431), a body over `maxBody` (413).
- **Templates escape every `{expression}`** for HTML; `.raw` is the only way out.
- **Headers and cookies** lose the bytes that could add headers (`\r`, `\n`).
- **Sessions are signed** and checked in constant time; **CSRF** with `r.csrf()`.
- **Static files** never leave their folder.
- **The timeouts of `TcpServer`** close the clients that are too slow.

What is the application's:

- Checking passwords (store them hashed with a slow function), and who may do what.
- Validating what comes in forms and JSON.
- Never using a `filename` of an upload as a path.
- Keeping `secret` out of the code.

## 14. Reference

### `prisma`

| | |
|---|---|
| `start(app: Prisma in default)` | listens and serves (chapter 2) |
| `Prisma` | the fields of the server |
| `Router` | `get`, `post`, `put`, `patch`, `delete`, `before`, `after`, `error`, `controller`, `path`, `staticFiles`, `socket`, `csrf`, `maxFile` |
| `Controller` | `routes(r: Router in self)` |
| `Template` | `render(out: StringBuilder)`: what the classes of the templates implement |
| `Context` | chapter 5 |
| `Cookie` | chapter 7 |
| `escapeHtml(s)` | `&`, `<`, `>`, `"` and `'` as entities |
| `contentTypeOf(path)` | the Content-Type of a file by its extension |
| `joinPath(prefix, path)` | a path under a prefix |

### `prisma.sockets`

| | |
|---|---|
| `SocketHandler` | `opened(s)`, `received(s, text)`, `closed(s)` (chapter 11) |
| `Socket` | `send`, `join`, `leave`, `isIn`, `count`, `toRoom`, `toOthers`, `set`, `get`, `param`, `request`, `close` |
| `Live` | `send(room, text)` and `connected()`, from any thread |

### `prisma.http`

| | |
|---|---|
| `Upload` | a file of a form: `field`, `filename`, `contentType`, `data` |
| `Head`, `Header`, `HttpProblem` | the request line and headers, and why a request was refused |
| `Form` | the fields and files of a form |
| `reason(status)` | `"OK"`, `"Not Found"`... |

### Not yet

A database of its own (meanwhile, [a tutorial](tutorials/team.md) uses MySQL, MariaDB or SQLite), `Last-Modified`/`ETag` and 304
for static files, the `Date` header, an access log, CORS, sending big files by parts, SSE, HTTP/2.

## 15. Measurements

How fast Prisma is, and how to repeat the test. The numbers were taken on
January 1, 2027, with Larimar 2.6.3, Prisma 0.2.1 and gcc 13.3 (`-O2`), on a shared virtual machine with Linux and
two cores of an Intel Xeon at 2.1 GHz. The program is `examples/bench`, with 8 threads.

| What | Result |
|---|---|
| Responses per second, `/plaintext` (13 bytes) | 121,284 (from 108,940 to 128,119) |
| Responses per second, `/json` (50 objects, 2.7 KB) | 20,231 (from 19,500 to 21,226) |
| 99 of every 100 answers came in | 2.8 ms for `/plaintext`, 20 ms for `/json` |
| Most memory used (RSS), `/json` | 3.2 MB |
| From starting the program to its first answer | 1.3 ms |
| Size of the program | 283 KB |

- The server had one core and the generator of load, `wrk`, the other, with 64 open connections. Each number is
  the median of 5 runs of 4 seconds; the start, of 20.
- The server was at its limit all the time: with less work, the answers wait less.
- A shared machine varies: the same test gave up to 15% more or less. Measure on yours before deciding.

```sh
cd examples/bench
larimar build
taskset -c 0 build/bench
taskset -c 1 wrk -t1 -c64 -d4s --latency http://127.0.0.1:8080/plaintext      # in another terminal
```

A handler that waits (a database, another server) holds its thread while it does: there, what counts is `threads`
([chapter 12](#threads-and-memory)).
