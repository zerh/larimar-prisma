# Un buscador que responde mientras escribes

Una página con una lista, y una caja que la filtra con cada letra. Sin escribir JavaScript: [htmx](https://htmx.org)
le pregunta al servidor, y el servidor responde con un pedazo de la misma plantilla.

<picture><source srcset="img/search-light.webp" media="(prefers-color-scheme: light)"><img src="img/search-dark.webp" width="640" height="400" alt="El buscador, con las personas que encontró"></picture>

Necesitas [Larimar](https://zerh.github.io/larimar/) y el comando `larimar prisma` ([cómo se instala](../manual.es.md#el-comando-larimar-prisma)). También está [en inglés](search.md).

## El proyecto

```sh
larimar prisma new people
cd people
```

## Los datos

Una clase, y una función que da las personas. Aquí es una lista; con [MySQL](team.es.md), una base de datos.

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

## Las plantillas

`base.html` es el marco: lo que toda página tiene alrededor. Trae htmx, y Tailwind para el aspecto.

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

- **La primera línea dice lo que la plantilla necesita**: una lista de `Person`. El compilador la revisa, y un
  `{p.nmae}` no compila.
- **`{#fragment id=results}`** es un pedazo con nombre: la página lo incluye, y también se puede enviar solo.
- **Los `hx-` de la caja** dicen: con cada letra, pide `/people/search` y pon lo que llegue en `#people`.

## El servidor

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

`home` envía la página completa y `search` solo el fragmento, con la misma plantilla. Ese es todo el truco.

## A correr

```sh
larimar prisma dev
```

Abre `http://localhost:8080/people` y escribe `an`. Cambia una plantilla y guárdala: `dev` vuelve a compilar solo.

El código completo: [`examples/search`](https://github.com/zerh/larimar-prisma/tree/main/examples/search).
