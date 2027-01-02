# A search that answers while you type

A page with a list, and a box that filters it with each letter. Without writing JavaScript: [htmx](https://htmx.org)
asks the server, and the server answers with a piece of the same template.

<picture><source srcset="img/search-light.webp" media="(prefers-color-scheme: light)"><img src="img/search-dark.webp" width="640" height="400" alt="The search, with two people found"></picture>

You need [Larimar](https://zerh.github.io/larimar/) and the command `larimar prisma` ([how to install it](../manual.md#the-command-larimar-prisma)). It is also [in Spanish](search.es.md).

## The project

```sh
larimar prisma new people
cd people
```

## The data

A class, and a function that gives the people. Here it is a list; with [MySQL](team.md), a database.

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

## The templates

`base.html` is the layout: what every page has around it. It brings htmx, and Tailwind for the looks.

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

- **The first line says what the template needs**: a list of `Person`. The compiler checks it, and a `{p.nmae}` does
  not build.
- **`{#fragment id=results}`** is a piece with a name: the page includes it, and it can also be sent alone.
- **The `hx-` of the box** say: with each letter, ask `/people/search` and put what comes in `#people`.

## The server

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

`home` sends the whole page and `search` only the fragment, with the same template. That is the whole trick.

## Run it

```sh
larimar prisma dev
```

Open `http://localhost:8080/people` and type `an`. Change a template and save it: `dev` builds again by itself.

The whole code: [`examples/search`](https://github.com/zerh/larimar-prisma/tree/main/examples/search).
