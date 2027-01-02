# Un buscador en tiempo real

Una lista que se filtra con cada pulsación, sin escribir JavaScript. [htmx](https://htmx.org) envía la petición y el servidor responde con un fragmento de la misma plantilla que genera la página.

<picture><source srcset="img/search-light.webp" media="(prefers-color-scheme: light)"><img src="img/search-dark.webp" width="640" height="400" alt="La lista, filtrada según el texto escrito"></picture>

**Requisitos:** [Larimar](https://zerh.github.io/larimar/) y el comando `larimar prisma` ([instrucciones de instalación](../manual.es.md#el-comando-larimar-prisma)). [Read it in English](search.md).

## Crear el proyecto

```sh
larimar prisma new people
cd people
```

## Los datos

Una clase para cada persona y una función que devuelve la lista. En este tutorial la lista es fija; en [el tutorial de MySQL](team.es.md) proviene de una base de datos.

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

`base.html` es el layout que comparten todas las páginas. Carga htmx, y Tailwind CSS para los estilos.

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

- **La primera línea declara lo que recibe la plantilla**: una lista de `Person`. El compilador la verifica, así que un error como `{p.nmae}` impide compilar.
- **`{#fragment id=results}`** da nombre a una parte de la página. Se genera con la página, y también puede enviarse por separado.
- **Los atributos `hx-`** del campo solicitan `/people/search` con cada pulsación y colocan la respuesta en `#people`.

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

`home` genera la página completa y `search` solo el fragmento. Ambos usan la misma plantilla, por lo que siempre coinciden.

## Ejecutar la aplicación

```sh
larimar prisma dev
```

Abre `http://localhost:8080/people` y escribe `an`. Cada vez que guardas un archivo, `dev` recompila y reinicia el servidor.

---

Código completo: [`examples/search`](https://github.com/zerh/larimar-prisma/tree/main/examples/search).
