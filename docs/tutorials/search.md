# Live search

A list that is filtered with every keystroke, without writing JavaScript. [htmx](https://htmx.org) sends the request, and the server answers with a fragment of the same template that renders the page.

<picture><source srcset="img/search-light.webp" media="(prefers-color-scheme: light)"><img src="img/search-dark.webp" width="640" height="400" alt="The list, filtered by the text typed"></picture>

**Requirements:** [Larimar](https://zerh.github.io/larimar/) and the `larimar prisma` command ([installation](../manual.md#the-command-larimar-prisma)). [Léelo en español](search.es.md).

## Create the project

```sh
larimar prisma new people
cd people
```

## The data

A class for each person and a function that returns the list. In this tutorial the list is fixed; in [the MySQL tutorial](team.md) it comes from a database.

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

`base.html` is the layout shared by every page. It loads htmx, and Tailwind CSS for the styles.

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

- **The first line declares what the template receives**: a list of `Person`. The compiler checks it, so a typo such as `{p.nmae}` is a build error.
- **`{#fragment id=results}`** names a part of the page. It is rendered with the page, and it can also be sent on its own.
- **The `hx-` attributes** of the input request `/people/search` on every keystroke and place the response in `#people`.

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

`home` renders the whole page and `search` renders only the fragment. Both use the same template, so they always match.

## Run the application

```sh
larimar prisma dev
```

Open `http://localhost:8080/people` and type `an`. Every time you save a file, `dev` rebuilds and restarts the server.

---

Complete code: [`examples/search`](https://github.com/zerh/larimar-prisma/tree/main/examples/search).
