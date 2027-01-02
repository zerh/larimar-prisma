# Manual de Prisma

Prisma es un framework web pequeño para [Larimar](https://zerh.github.io/larimar/), al estilo de Javalin:
rutas con lambdas o con clases, plantillas que revisa el compilador, formularios, sesiones y archivos
estáticos. Corre sobre `TcpServer` de `std.net`, con HTTP/1.1, keep-alive y TLS opcional.

Este manual también está [en inglés](manual.md). Para aprender haciendo algo, los [tutoriales](https://zerh.github.io/larimar-prisma/tutorials.html).

## 1. Empezar

### Qué hace falta

[Larimar](https://zerh.github.io/larimar/) 2.5.0 o posterior, y el repositorio de Prisma:

```sh
git clone https://github.com/zerh/larimar-prisma
```

### El comando `larimar prisma`

Prisma trae un programa pequeño que agrega el comando `larimar prisma`. Se instala una vez (copia el
programa a `$LARIMAR_HOME/bin` y escribe `$LARIMAR_HOME/plugins/prisma.toml`):

```sh
larimar run larimar-prisma/tools/prisma -- install
```

El `--` separa lo que es para `larimar run` de lo que es para el programa.

| Comando | Qué hace |
|---|---|
| `larimar prisma new mi-app` | un proyecto que usa Prisma: una ruta, un layout, una página y una hoja de estilos |
| `larimar prisma dev` | compila y corre el proyecto, y otra vez cada vez que cambia un archivo |
| `larimar prisma` | convierte `templates/` en `src/templates/` |
| `larimar prisma templates <entrada> <salida>` | lo mismo, con otras carpetas |

### Una primera aplicación

```sh
larimar prisma new mi-app
cd mi-app
larimar prisma dev
```

Abre `http://127.0.0.1:8080`. Cambia `templates/index.html` y recarga la página: `dev` vigila
`templates/`, `src/`, `public/` y `larimar.toml`, y cuando algo cambia genera las plantillas, compila y
pone el servidor nuevo en lugar del viejo. Si la compilación falla, muestra el error y el servidor que
corría se queda. Reinicia el programa; no lo cambia mientras corre.

### Prisma en un proyecto propio

Se nombra en las `[dependencies]` de su `larimar.toml`, con la carpeta del repositorio:

```toml
[dependencies]
prisma = "../larimar-prisma"
```

## 2. El servidor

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

`prisma.start({ ... })` escucha y atiende hasta que su `stop` diga basta; lanza `NetError` cuando no puede
escuchar. Sus campos:

| Campo | Por defecto | Qué es |
|---|---|---|
| `host` | `"127.0.0.1"` | dónde escucha; `"0.0.0.0"` para todas las interfaces |
| `port` | `8080` | |
| `threads` | `8` | peticiones atendidas a la vez; más cuando los handlers esperan (una base de datos, otro servidor) |
| `stackSize` | 64 KB | la pila de cada hilo; 0 es el tamaño del sistema |
| `tls` | `null` | un `OpenSslProvider`: entonces es https |
| `stop` | `null` | un `StopSignal`: `start` vuelve después de su `stop()` |
| `maxBody` | 1 MB | el cuerpo más grande de una petición; uno mayor se responde con 413 |
| `maxQueue` | 1024 | conexiones con una petición esperando un hilo libre; las que sobran se cierran |
| `secret` | `""` | la clave que firma las sesiones (capítulo 8) |
| `sessionMaxAge` | 7 días | cuánto dura una sesión, en segundos |
| `routes` | | agrega las rutas |

**Cada hilo arma su propio `Router`:** `routes` se llama una vez en cada hilo. Así los handlers y los
controllers de un hilo son suyos y no necesitan candado. Lo que todas las peticiones deben ver va en un
objeto `synchronized` creado en la memoria por defecto (capítulo 10).

**Cada petición tiene su propia memoria,** que se libera cuando su respuesta se escribió: lo que un handler
crea para una petición no cuesta nada después.

## 3. Rutas

```larimar
r.get("/", (ctx: Context) -> { ctx.text("inicio"); });
r.post("/users", (ctx: Context) -> { ctx.status(201); });
r.put("/users/:id", (ctx: Context) -> { ... });
r.patch("/users/:id", (ctx: Context) -> { ... });
r.delete("/users/:id", (ctx: Context) -> { ... });
```

- **`:nombre`** toma un segmento de la ruta: `ctx.param("nombre")`, decodificado (`/hello/ana%20m` da
  `"ana m"`). Da `""` cuando la ruta no tiene ese parámetro.
- **Un `*` al final** toma el resto: `/files/*`.
- **Sin ruta:** 404. **La ruta con otro método:** 405.
- **`HEAD`** lo responde la ruta `GET`, sin el cuerpo.
- **Una `/` al final** de la petición se ignora: `/users/` es `/users`.

```larimar
// GET /hello/ana?times=3  ->  Hola, ana (3)
r.get("/hello/:name", (ctx: Context) -> {
    let times: String = ctx.query("times") ?? "1";
    ctx.text("Hola, ${ctx.param("name")} (${times})");
});
```

## 4. Controllers y prefijos

Una clase que implementa `Controller` agrega sus rutas en `routes`, como referencias a sus métodos:

```larimar
import prisma { Router, Context, Controller };

class Users implements Controller {
    override function routes(r: Router in self): void {
        r.before("/*", self::audit);         // solo las rutas de este controller
        r.get("/", self::list);              // GET /users
        r.get("/:id", self::show);           // GET /users/7
        r.post("/", self::create);           // POST /users
    }

    function audit(ctx: Context): void { ctx.setHeader("X-Controller", "users"); }
    function list(ctx: Context): void { ctx.json({ count: 2 }); }
    function show(ctx: Context): void { ctx.json({ id: ctx.param("id") }); }
    function create(ctx: Context): void {
        ctx.status(201);
        ctx.text("creado: ${ctx.bodyText()}");
    }
}

r.controller("/users", Users {});
```

- **`r.controller(prefijo, c)`** pone las rutas, filtros y carpetas estáticas de `c` bajo el prefijo: su
  `"/"` es `/users`, su `"/:id"` es `/users/:id`. `""` no agrega prefijo.
- **`Router in self`** en `routes` dice que el router y el controller viven en la misma memoria, así el
  router puede guardar las referencias a los métodos (`self::list`).
- **El mismo controller** se puede montar dos veces: `r.controller("/api/v2/users", Users {})`.

**`r.path`** agrupa rutas bajo un prefijo sin una clase. Los prefijos se anidan:

```larimar
r.path("/api/v1", (r: Router) -> {
    r.get("/ping", (ctx: Context) -> { ctx.text("pong"); });   // GET /api/v1/ping
    r.controller("/people", Users {});                         // GET /api/v1/people/7
});
```

## 5. El Context

Los handlers reciben un `Context`: la petición y la respuesta. La respuesta se escribe cuando el handler y
los afters terminan.

### La petición

| Método | Qué da |
|---|---|
| `method()` | `"GET"`, `"POST"`... |
| `path()` | la ruta sin la consulta: `"/users/7"` |
| `param(nombre)` | un parámetro de la ruta, decodificado |
| `query(nombre)` | un parámetro de la consulta, decodificado, o `null` |
| `header(nombre)` | un encabezado (el nombre sin importar mayúsculas), o `null` |
| `bodyText()` | el cuerpo como texto |
| `bodyJson()` | el cuerpo leído como JSON (una `Table`); lanza `JsonError` |
| `form(nombre)`, `file(nombre)` | un campo, un archivo de un formulario (capítulo 7) |
| `cookie(nombre)` | una cookie, o `null` |
| `session(nombre)` | un valor de la sesión, o `null` |

### La respuesta

| Método | Qué hace |
|---|---|
| `status(código)` | el código (200 si no se pone otro) |
| `render(t)` | una plantilla (capítulo 9): `ctx.render(Profile.Page { user: u })` |
| `text(s)`, `html(s)` | texto, HTML |
| `json(t)` | una `Table` como JSON |
| `bytes(datos, contentType)` | bytes: un archivo, una imagen, cualquier cosa binaria |
| `redirect(url)` | 302 a `url` (o el 3xx puesto antes) |
| `setHeader(nombre, valor)` | un encabezado; un `\r` o `\n` en él se quita |
| `setCookie({...})`, `removeCookie(nombre)` | cookies (capítulo 7) |
| `halt()` | en un `before`: la ruta no corre (capítulo 6) |

### JSON de entrada y salida

```larimar
import std.encoding.json { JsonError };

r.post("/echo", (ctx: Context) -> {
    try {
        let body: Table = ctx.bodyJson();
        ctx.json({ received: body });
    } catch (JsonError e) {
        ctx.status(400);
        ctx.json({ error: "no es JSON" });
    }
});
```

### Devolver un archivo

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

El archivo se lee entero: es para archivos de un tamaño razonable.

## 6. Filtros y errores

### Before y after

```larimar
// before: toda ruta bajo /admin necesita el token; halt() detiene la ruta
r.before("/admin/*", (ctx: Context) -> {
    if ((ctx.header("Authorization") ?? "") != "Bearer secret") {
        ctx.status(401);
        ctx.text("Unauthorized");
        ctx.halt();
    }
});

// after: en toda respuesta, incluso un 404 o una detenida
r.after("*", (ctx: Context) -> {
    ctx.setHeader("X-Content-Type-Options", "nosniff");
    println("${ctx.method()} ${ctx.path()} ${ctx.code}");
});
```

El orden de una petición: los befores que coinciden con su ruta, en el orden en que se agregaron (uno que
llama a `halt()` detiene los siguientes y la ruta); la ruta; la página de su código, si hay una; los
afters, siempre.

### Páginas de error

```larimar
r.error(404, (ctx: Context) -> { ctx.html("<h1>No existe: ${ctx.path()}</h1>"); });
r.error(500, (ctx: Context) -> { ctx.html("<h1>Algo falló</h1>"); });
```

`r.error(código, h)` corre después de la ruta cuando la respuesta tiene ese código.

### Cuando algo falla

Un handler no puede lanzar errores: en Larimar una lambda nunca lo hace. Así que captura lo que puede
fallar y pone el código, y responde la página de ese código:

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

Un panic (un índice fuera de rango, `!` sobre null) en un handler termina esa petición, no el servidor:
Prisma la responde con un 500, el mensaje del panic va a la salida de errores, lo que la petición creó en
su propia memoria se libera, y el servidor sigue con las demás. Un panic sigue siendo un error que hay que
corregir: mira la salida de errores. (Con tcc, un panic sigue terminando el programa: córrelo bajo algo que
lo vuelva a arrancar, capítulo 12.)

## 7. Formularios, archivos subidos y cookies

### Formularios

`ctx.form(nombre)` lee igual `application/x-www-form-urlencoded` y `multipart/form-data`;
`ctx.file(nombre)` da un archivo de un formulario multipart, un `Upload`:

```larimar
import prisma.http { Upload };

r.post("/photos", (ctx: Context) -> {
    let title: String = ctx.form("title") ?? "";
    let photo: Upload? = ctx.file("photo");
    if (photo == null) {
        ctx.status(400);
        ctx.text("sin foto");
        return;
    }
    ctx.text("${title}: ${photo!.filename}, ${photo!.data.length} bytes");
});
```

Un `Upload` tiene `field`, `filename` (sin carpetas: `../../x.pdf` da `x.pdf`), `contentType` y `data`
(los bytes). Nunca uses el `filename` como ruta tal cual: elige tú el nombre del archivo que guardas. Un
formulario tiene a lo sumo 1000 partes, y todo cabe en `maxBody`. [Un tutorial](tutorials/gallery.es.md) construye una galería de fotos.

### Cookies

```larimar
r.get("/dark", (ctx: Context) -> {
    ctx.setCookie({ name: "theme", value: "dark", maxAge: 30 * 24 * 3600 });
    ctx.text("tema: ${ctx.cookie("theme") ?? "claro"}");
});
r.get("/light", (ctx: Context) -> { ctx.removeCookie("theme"); });
```

Una `Cookie` tiene `name`, `value`, `maxAge` (segundos; -1 hasta que se cierre el navegador, 0 la borra),
`path` (`"/"`), `domain`, `httpOnly` (`true`), `secure` (`false`) y `sameSite` (`"Lax"`). Lo que una
cookie no puede contener (espacios, `;`, `,`, `"`, `\`, bytes de control) se quita.

## 8. Sesiones y CSRF

### Sesiones

La sesión vive en una cookie (`prisma_session`) firmada con HMAC-SHA256 y con fecha de vencimiento: el
navegador puede leerla, pero no cambiarla. Mantenla pequeña (una cookie guarda unos 4 KB) y sin secretos:
un id, un nombre.

```larimar
import std.os as Os;

prisma.start({
    port: 8080,
    secret: Os.env("PRISMA_SECRET") ?? "",
    routes: (r: Router) -> {
        r.post("/login", (ctx: Context) -> {
            // primero revisa ctx.form("user") y ctx.form("password") contra tus usuarios
            ctx.setSession("user", ctx.form("user") ?? "");
            ctx.redirect("/me");
        });
        r.get("/me", (ctx: Context) -> { ctx.text("usuario: ${ctx.session("user") ?? "nadie"}"); });
        r.post("/logout", (ctx: Context) -> {
            ctx.clearSession();
            ctx.redirect("/");
        });
    }
});
```

| Método | Qué hace |
|---|---|
| `session(nombre)` | un valor, o `null` |
| `setSession(nombre, valor)` | guarda un valor |
| `removeSession(nombre)` | quita uno |
| `clearSession()` | termina la sesión (su cookie se borra) |

- **`secret`** es un texto largo y aleatorio, del entorno o de un archivo, nunca en el código. Con `""` el
  servidor crea uno al arrancar, y las sesiones terminan cuando se reinicia.
- Una cookie con una firma mala, o vencida, no es una sesión.
- La cookie es `HttpOnly`, `SameSite=Lax`, y `Secure` cuando hay TLS.

### CSRF

`r.csrf()` revisa todo `POST`, `PUT`, `PATCH` y `DELETE`: el campo `_csrf` del formulario, o el encabezado
`X-CSRF-Token`, debe ser `ctx.csrfToken()` de la sesión; si no, responde 403. Cubre todas las rutas,
donde sea que se llame (dentro de `r.path` o de un controller, solo las de su prefijo).

```larimar
r.csrf();
r.get("/login", (ctx: Context) -> {
    let token: String = ctx.csrfToken();
    ctx.html("<form method=post action=/login><input type=hidden name=_csrf value=${token}><input name=user><button>Entrar</button></form>");
});
```

## 9. Plantillas

Una plantilla es un archivo HTML con etiquetas propias. Se escriben como en [Quarkus Qute](https://quarkus.io/guides/qute-reference), con una
diferencia: **no se interpretan durante la ejecución**. `larimar prisma` convierte cada una en un módulo de Larimar, y el compilador la
construye con el resto. Por eso:

- Un nombre que no existe, o un tipo que no encaja, **impide compilar**. El error no llega a los usuarios.
- En cada petición no se lee ni se analiza ningún archivo: generar la página consiste en concatenar textos.
- Las plantillas forman parte del ejecutable. No es necesario copiar `templates/` al servidor.

Este capítulo usa como ejemplo una tienda pequeña, cuyo código completo está en [`examples/shop`](https://github.com/zerh/larimar-prisma/tree/main/examples/shop).

### Ubicación

```
shop/
├── templates/            lo que escribes
│   ├── products.html
│   ├── layouts/base.html
│   └── parts/menu.html
└── src/
    └── templates/        lo que escribe larimar prisma (no se edita; está en .gitignore)
```

`templates/layouts/base.html` se convierte en el módulo `templates.layouts.base`. Como son nombres de módulos, los archivos y carpetas llevan solo
letras, dígitos y `_`: `mi-pagina.html` no es válido. `larimar prisma dev` las genera automáticamente; sin él, ejecuta `larimar prisma` antes de
`larimar build`.

### Ejemplo completo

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

Para responder con ella, cada módulo tiene una clase `Page`, cuyos campos son los parámetros:

```larimar
import templates.products as Products;

r.get("/products", (ctx: Context) -> {
    ctx.render(Products.Page { products: stock(), query: "" });
});
```

Las secciones siguientes explican cada parte.

### Parámetros: `{@tipo nombre}`

Las primeras líneas declaran los datos que recibe la plantilla. El tipo se escribe como en Larimar; los tipos propios llevan delante su módulo:

| En la plantilla | Lo que recibe la página |
|---|---|
| `{@String query}` | `query: String` |
| `{@bool admin}` | `admin: bool` |
| `{@String? note}` | un texto que puede ser `null` |
| `{@models.Product product}` | un `Product` de `src/models.lar` |
| `{@models.Product[] products}` | una lista de ellos |

Si falta alguno, `Products.Page { ... }` no compila, por lo que una página nunca se genera sin sus datos. Una plantilla solo tiene acceso a sus
parámetros, no a las variables del programa.

### Valores: `{expresión}`

Entre llaves se escribe **una expresión de Larimar**, no un lenguaje aparte: campos, métodos, operaciones, comparaciones, `? :`, `??`.

```html
{p.name}
{p.price * 1.18}
{i + 1}
{p.soldOut() ? "gone" : "here"}
{p.name.toUpperCase()}
{tags.join(", ")}
```

- **Debe poder convertirse en texto**: textos, números y `bool`. Un objeto o una lista completos son un error; usa sus campos, un `{#for}` o un `join`.
- **Debe empezar por una letra, un dígito o `_`.** `{"hola"}` o `{(a + b) * 2}` se conservan como texto. La alternativa es `{2 * (a + b)}`.
- **Los cálculos se colocan en un método**, como `soldOut()` en el ejemplo. La plantilla queda más legible y el método se puede reutilizar.

### Valores opcionales

Un `String?` no se puede escribir directamente: el compilador exige indicar qué hacer cuando es `null`. Hay dos opciones:

```html
{p.note ?? "sin notas"}

{#if p.note != null}
  <small>{p.note!}</small>
{/if}
```

### Escape de HTML

El resultado de cada `{expresión}` se escapa automáticamente: `&`, `<`, `>`, `"` y `'` se escriben como `&amp;`, `&lt;`, `&gt;`, `&quot;` y `&#39;`. Si un usuario registra un producto con el nombre
`<script>...`, se muestra como texto y no se ejecuta.

El escape protege **el texto** de la página y **los atributos entre comillas**. En otros contextos no es
suficiente:

| Contexto | Solución |
|---|---|
| `<p class={x}>`, sin comillas | añadir comillas: `<p class="{x}">` |
| Dentro de `<script>` | pasar el valor mediante un atributo, `<div id="map" data-place="{place}">`, y leerlo con `dataset.place` |
| `href="{url}"`, cuando la dirección la proporciona un usuario | comprobar que empieza por `https://`, porque el escape no impide una dirección `javascript:` |
| En los parámetros de una URL, `href="/search?q={q}"` | `Url.encode(q)` de `std.encoding.url`, en un método o antes de generar la página |

`{expresión.raw}` escribe el valor sin escapar. Está destinado al HTML generado por **la propia aplicación**, como el de otra plantilla; nunca a datos recibidos de un
formulario.

### Condiciones: `{#if}`

```html
{#if p.soldOut()}
  <em>agotado</em>
{#else if p.stock < 3}
  <em>solo quedan {p.stock}</em>
{#else}
  <em>quedan {p.stock}</em>
{/if}
```

La condición es un `bool`, como en Larimar: un texto o una lista no se evalúan como verdaderos (`{#if products.length > 0}`). También puede usarse
dentro de una etiqueta: `<input type="checkbox" {#if done}checked{/if}>`.

### Bucles: `{#for}`

```html
{#for p in products}<li>{p.name}</li>{/for}
{#for i, p in products}<li>{i + 1}. {p.name}</li>{/for}
{#for page in 1..total + 1}<a href="?page={page}">{page}</a>{/for}
```

`i` empieza en 0, y un rango no incluye su final. En un bucle no hay `{#else}`: si la lista puede estar vacía, añade después
`{#if products.length == 0}`.

### Layouts: `{#include}` e `{#insert}`

La estructura común a todas las páginas se escribe una sola vez, en un layout. Con `{#insert}`, el layout define **dónde** se coloca cada sección:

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

La página define **el contenido** de cada sección, dentro de `{#include layouts/base}`:

```html
{#include layouts/base}
  {#title}{products.length} productos{/title}
  <h1>Productos</h1>
{/include}
```

- `{#title}...{/title}` se coloca en `{#insert title}`. Todo lo que está fuera de una sección se coloca en `{#insert /}`, el que no tiene nombre.
- El contenido de `{#insert title}` es el valor por defecto cuando la página no define la sección; en este caso, `My shop`.
- Una sección que el layout no tiene es un error: `'layouts/base' has no {#insert titel}`.
- El nombre es la ruta desde `templates/`, sin `.html`.

**Un layout no tiene parámetros.** Los datos que dependen de la página, como el nombre del usuario, se pasan como sección: `{#insert user /}` en el layout
y `{#user}{me}{/user}` en la página.

**Un layout puede estar dentro de otro.** Lo incluye y vuelve a definir las secciones que deja disponibles:

**`templates/layouts/admin.html`**

```html
{#include layouts/base}
  {#title}Admin: {#insert title /}{/title}
  {#head}{#insert head /}{/head}
  <aside>Only for the team</aside>
  {#insert /}
{/include}
```

### Componentes reutilizables

Un componente sin datos se incluye directamente: `{#include parts/menu /}`.

Un componente **con** datos es una plantilla con parámetros, y no se puede incluir. Se genera como texto y se pasa como parámetro, con `.raw` porque
ya es HTML:

**`templates/parts/price.html`**

```html
{@float64 amount}
<span class="price">{amount} USD</span>
```

```larimar
import templates.parts.price as Price;

ctx.render(Offer.Page { price: Price.html(3.5) });      // en offer.html: {@String price} ... {price.raw}
```

### Fragmentos y htmx

Un fragmento es una parte de la página con nombre. Se genera con la página y **también puede enviarse por separado**, que es lo que
necesita [htmx](https://htmx.org) para actualizar una parte sin recargar la página completa:

```html
<ul id="rows">
  {#fragment id=rows}
    {#for p in products}<li>{p.name}</li>{/for}
  {/fragment}
</ul>
```

Cada fragmento tiene su propia clase, con el nombre en mayúscula y solo los parámetros que utiliza: aquí, `products` pero no `query`.

```larimar
ctx.render(Products.Rows { products: found });
```

De este modo las filas se definen en un solo lugar, y la página y la búsqueda siempre coinciden.

**Varios fragmentos en una respuesta.** Cada fragmento tiene también una función que lo devuelve como texto, `rowsHtml`. Así se pueden actualizar dos partes de la página a la
vez: htmx coloca la primera en el elemento indicado por `hx-target`, y la que lleva `hx-swap-oob="true"` en el elemento con su mismo `id`:

```larimar
ctx.html("${Products.rowsHtml(found)}${Products.counterHtml(found)}");
```

- **`{#fragment id=notice rendered=false}`** no se genera con la página: solo se envía por separado.
- Un fragmento puede estar dentro de un `{#if}` o de otro fragmento, pero no dentro de un `{#for}`, porque por separado no tendría acceso a la variable del bucle. Para una fila,
  crea una plantilla independiente.

### Como texto: correos, archivos y pruebas

Cada módulo tiene `html(...)`, que devuelve la página como un `String`, con los parámetros en el orden en que se declararon:

```larimar
mail.send(user.email, "Bienvenido", Welcome.html(user));
```

Esto permite probarlas sin iniciar un servidor:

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

### CSS, JavaScript y llaves literales

Una `{` inicia una etiqueta de plantilla solo si va seguida inmediatamente de una letra, un dígito, `_`, `#`, `/`, `@`, `!` o `|`. Por eso el CSS y el JavaScript escritos con
espacios no requieren ningún cambio: `p { color: red }`, `() => { send(); }`. Tampoco un objeto, `{a: 1}`.

Las excepciones son **el código sin espacios** (`{return 1}`) y **los cuantificadores de una expresión regular**: `pattern="[0-9]{4}"` se escribiría como `[0-9]4`. El texto entre `{|` y
`|}` se conserva sin cambios:

```html
<input name="year" {| pattern="[0-9]{4}" |}>
```

El código extenso debe ir en un archivo de `public/`, que las plantillas no procesan.

### Espacios en blanco

Una línea que tiene solo una etiqueta de bloque o un comentario no genera ninguna línea en el resultado. Dentro de una línea, los espacios se
conservan: en `{#if a}x{/if} y` el espacio se mantiene.

### Código generado

Conviene conocerlo, porque los errores del compilador hacen referencia a este código. Esta plantilla:

```html
{@models.Product p}
{#if p.stock > 0}
  <b>{p.name}</b>
{/if}
```

genera esta función en `src/templates/`:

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

### Errores de compilación

Hay dos tipos de error. **De la plantilla**, con su archivo y su línea:

| Mensaje | Causa |
|---|---|
| `{#if} without {/if}` | la etiqueta no está cerrada |
| `{/if} where {/for} was expected` | las etiquetas están cruzadas |
| `'layouts/base' has no {#insert titel}` | una sección que el layout no tiene |
| `no template 'nope' to include` | la ruta va desde `templates/`, sin `.html` |
| `'parts/price' has parameters` | los componentes con datos se generan como texto y se pasan como parámetro |
| `a {#fragment} cannot be inside a {#for}` | crea una plantilla independiente |
| `{#let} is not a tag here` | la etiqueta no existe; consulta la tabla siguiente |

**Del compilador**, en el archivo generado. Sobre la línea indicada hay un comentario con la posición en la plantilla:

| Mensaje | Causa |
|---|---|
| `'models.Product' has no field 'nmae'` | el nombre del campo es incorrecto |
| `Use of undeclared variable 'total'` | falta declarar el parámetro con `{@...}` |
| `A value of type String? cannot be put inside a string` | el valor puede ser `null`: usa `??`, o `{#if}` y `!` |
| `A value of type models.Product cannot be put inside a string` | es un objeto: indica uno de sus campos |

### Referencia de etiquetas

| Etiqueta | Qué hace |
|---|---|
| `{@models.User user}` | un parámetro |
| `{expr}` | un valor, escapado |
| `{expr.raw}` | un valor sin escapar |
| `{#if c}`, `{#else if c}`, `{#else}`, `{/if}` | condiciones |
| `{#for p in list}`, `{#for i, p in list}`, `{/for}` | un bucle |
| `{#include layout}` ... `{/include}` | la página dentro de un layout |
| `{#include part /}` | un componente sin datos |
| `{#insert nombre}por defecto{/insert}`, `{#insert /}` | en un layout: la posición de una sección, y la del contenido restante |
| `{#nombre}` ... `{/nombre}` | en un include: el contenido de `{#insert nombre}` |
| `{#fragment id=nombre}` ... `{/fragment}` | una parte que también puede enviarse por separado; con `rendered=false`, solo por separado |
| `{! comentario !}` | no aparece en la página |
| `{\| texto \|}` | el texto sin procesar |
| `{/}` | cierra el último bloque |

Las plantillas no pueden declarar variables ni llamar a funciones del programa: los datos adicionales se preparan en el handler o en un método del modelo.

## 10. Archivos estáticos y estado compartido

### Archivos estáticos

```larimar
r.staticFiles("/assets", "public");      // /assets/app.css -> public/app.css
```

- Una carpeta responde con su `index.html`.
- Solo para `GET` y `HEAD`, y solo cuando ninguna ruta coincide.
- El Content-Type sale de la extensión (`html`, `css`, `js`, `json`, `svg`, `png`, `jpg`, `webp`,
  `woff2`, `pdf`, `wasm`...); cualquier otra es `application/octet-stream`.
- Una ruta con `..`, `.`, `\` o `:` (también escrita `%2e%2e`) es un 404: nada fuera de la carpeta se
  envía.
- El archivo se lee entero; un archivo de más de `r.maxFile` (10 MB) es un 404.

### Estado compartido entre hilos

Cada hilo tiene su propio Router, así que lo que todas las peticiones deben ver va en un objeto
`synchronized` creado en la memoria por defecto:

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
                r.get("/count", (ctx: Context) -> { ctx.text("visita ${hits.add()}"); });
            }
        });
    } catch (NetError e) {
        return 1;
    }
    return 0;
}
```

## 11. WebSockets

Un WebSocket es una conexión que se queda abierta: el navegador y el servidor se mandan textos cuando quieren.
Es para lo que cambia delante de la persona: un chat, un juego, un tablero. `r.socket` le da los de una ruta a una
clase que implementa `SocketHandler`:

```larimar
import prisma.sockets { SocketHandler, Socket };

class Chat implements SocketHandler {
    override function opened(s: Socket): void {
        s.join(s.param("room"));
        s.set("name", s.request().query("name") ?? "alguien");
    }

    override function received(s: Socket, text: String): void {
        s.toRoom(s.param("room"), "${s.get("name")!}: ${text}");
    }

    override function closed(s: Socket): void { s.toRoom(s.param("room"), "${s.get("name")!} se fue"); }
}

r.socket("/chat/:room", Chat {});
```

```js
const socket = new WebSocket("wss://example.com/chat/cafe?name=ana");
socket.onmessage = (e) => { line.textContent = e.data; };      // como texto, nunca como HTML
socket.send("hola");
```

Hay uno completo en `examples/chat`, con su página.

- **Todos corren en un solo hilo**, aparte de los que atienden peticiones, así que lo que guarde tu clase no
  necesita candado. Por lo mismo, lo que tarda (una base de datos, otro servidor) detendría a todos: hazlo en otro
  hilo, y manda la respuesta con un `Live`.
- **Un `Socket` es solo para esa llamada.** Lo que quieras recordar de cada uno va en `s.set(nombre, valor)`, y
  `s.get(nombre)` lo devuelve mientras dure la conexión.
- **Salas:** `join`, `leave`, `isIn`, `count(sala)`, `toRoom(sala, texto)` y `toOthers(sala, texto)`, que es lo
  mismo sin quien habla. Una sala existe mientras haya alguien en ella.
- `s.request()` es la petición con que empezó: su query, sus cookies y su sesión. `s.close(4000, "por qué")` la
  termina (1000, o un código tuyo de 4000 a 4999).
- Solo textos, por ahora: un mensaje binario cierra la conexión (1003).

### Desde el resto del servidor

```larimar
import prisma.sockets { Live };

let live: Live in default = {};                                // en la memoria por defecto: todos los hilos lo ven

prisma.start({
    live: live,
    routes: (r: Router) -> {
        r.post("/news/:room", (ctx: Context) -> {
            live.send(ctx.param("room"), ctx.bodyText());
            ctx.text("${live.connected()}");                   // cuántos hay conectados
        });
    }
});
```

`live.send` se puede llamar desde cualquier hilo: una petición, o uno tuyo que escucha otra cosa.

### Quién puede abrir uno

- Los `before` de la ruta corren primero, como en cualquiera: uno que llama a `ctx.halt()` lo rechaza, con su
  respuesta.
- **Solo las páginas del mismo host.** Cualquier página de internet podría abrir uno, y el navegador mandaría con
  él las cookies de la persona. Para otras, `origins: "https://app.example.com"` en `prisma.start` (con comas), o
  `"*"` para todas. Un programa que no es un navegador no manda `Origin`, y entra: revisa quién es.

### Límites

| Campo de `prisma.start` | |
|---|---|
| `maxSockets` (10000) | cuántos a la vez; a uno más se le responde 503. El sistema también tiene su límite: `LimitNOFILE` en systemd |
| `maxMessage` (64 KB) | el mensaje más largo; si se pasa, la conexión se cierra con 1009 |
| `maxPending` (256 KB) | lo que espera por un cliente que no lee; si se pasa, la conexión termina |

A una conexión callada se le pregunta cada 30 segundos si sigue ahí, y termina tras 75 sin una palabra. El
navegador no vuelve por sí solo: la página de `examples/chat` enseña cómo.

**Con TLS, pon un proxy delante.** Los WebSockets todavía no funcionan con el `tls` de Prisma (501). Con Caddy es
una línea, y no hay que decir nada más:

```
example.com {
    reverse_proxy 127.0.0.1:8080
}
```

## 12. Producción

### Detener el servidor

```larimar
import std.net { NetError, StopSignal };

let quit: StopSignal in default = {};
prisma.start({ port: 8080, stop: quit, routes: (r: Router) -> { ... } });   // vuelve después de quit.stop()
```

### HTTPS

```larimar
import std.net { OpenSslProvider };

let tls: OpenSslProvider in default = {};
tls.open("fullchain.pem", "privkey.pem");          // dentro del try de main: lanza NetError
prisma.start({ port: 8443, tls: tls, routes: (r: Router) -> { ... } });
```

Los certificados de Let's Encrypt (Certbot) sirven tal cual. Un proxy delante (Caddy, nginx) también es
una buena forma: hace el TLS, y Prisma recibe HTTP plano, cuyas conexiones inactivas esperan sin ocupar un
hilo.

### Correrlo como servicio

Un panic en un handler termina solo su petición, pero cualquier cosa puede detener un programa (la
máquina se reinicia, un panic fuera de un handler): córrelo bajo algo que lo vuelva a arrancar. Con
systemd:

```ini
[Service]
ExecStart=/srv/mi-app/build/mi-app
WorkingDirectory=/srv/mi-app
Environment=PRISMA_SECRET=un-texto-largo-y-aleatorio
Restart=always
```

### Hilos y memoria

Se atienden `threads` peticiones a la vez; las conexiones que esperan entre peticiones (keep-alive)
esperan sin un hilo. Cada hilo tiene una pila de `stackSize` (64 KB): 1000 hilos reservan unos 64 MB. Una
recursión profunda, o arreglos fijos grandes en variables locales, necesitan más.

## 13. Seguridad

Lo que hace Prisma:

- **El parser rechaza lo que abre el request smuggling** en vez de adivinar: una petición con
  `Content-Length` y `Transfer-Encoding` a la vez (400), dos `Content-Length` (400), un encabezado
  doblado (400), un CR o LF suelto (400), un espacio antes de `:` (400), sin `Host` en HTTP/1.1 (400), una
  codificación que no sea `chunked` (501), otra versión (505), una cabecera de más de 16 KB (431), un cuerpo
  de más de `maxBody` (413).
- **Las plantillas escapan cada `{expresión}`** para HTML; `.raw` es la única salida.
- **Encabezados y cookies** pierden los bytes que podrían agregar encabezados (`\r`, `\n`).
- **Las sesiones van firmadas** y se revisan en tiempo constante; **CSRF** con `r.csrf()`.
- **Los archivos estáticos** nunca salen de su carpeta.
- **Los timeouts de `TcpServer`** cierran a los clientes demasiado lentos.

Lo que es de la aplicación:

- Revisar contraseñas (guárdalas con un hash lento), y quién puede hacer qué.
- Validar lo que llega en formularios y JSON.
- Nunca usar el `filename` de un archivo subido como ruta.
- Mantener `secret` fuera del código.

## 14. Referencia

### `prisma`

| | |
|---|---|
| `start(app: Prisma in default)` | escucha y atiende (capítulo 2) |
| `Prisma` | los campos del servidor |
| `Router` | `get`, `post`, `put`, `patch`, `delete`, `before`, `after`, `error`, `controller`, `path`, `staticFiles`, `socket`, `csrf`, `maxFile` |
| `Controller` | `routes(r: Router in self)` |
| `Template` | `render(out: StringBuilder)`: lo que implementan las clases de las plantillas |
| `Context` | capítulo 5 |
| `Cookie` | capítulo 7 |
| `escapeHtml(s)` | `&`, `<`, `>`, `"` y `'` como entidades |
| `contentTypeOf(ruta)` | el Content-Type de un archivo por su extensión |
| `joinPath(prefijo, ruta)` | una ruta bajo un prefijo |

### `prisma.sockets`

| | |
|---|---|
| `SocketHandler` | `opened(s)`, `received(s, text)`, `closed(s)` (capítulo 11) |
| `Socket` | `send`, `join`, `leave`, `isIn`, `count`, `toRoom`, `toOthers`, `set`, `get`, `param`, `request`, `close` |
| `Live` | `send(sala, texto)` y `connected()`, desde cualquier hilo |

### `prisma.http`

| | |
|---|---|
| `Upload` | un archivo de un formulario: `field`, `filename`, `contentType`, `data` |
| `Head`, `Header`, `HttpProblem` | la línea y los encabezados de la petición, y por qué se rechazó una |
| `Form` | los campos y archivos de un formulario |
| `reason(código)` | `"OK"`, `"Not Found"`... |

### Todavía no

Una base de datos propia (mientras tanto, [un tutorial](tutorials/team.es.md) usa MySQL, MariaDB o SQLite), `Last-Modified`/`ETag` y
304 para los archivos estáticos, el encabezado `Date`, un log de acceso, CORS, envío de archivos grandes
por partes, SSE, HTTP/2.

## 15. Mediciones

Cuánto rinde Prisma, y cómo repetir la prueba. Los números se tomaron el 1 de enero de
2027, con Larimar 2.6.3, Prisma 0.2.1 y gcc 13.3 (`-O2`), en una máquina virtual compartida con Linux y dos núcleos
de un Intel Xeon a 2,1 GHz. El programa es `examples/bench`, con 8 hilos.

| Qué | Resultado |
|---|---|
| Respuestas por segundo, `/plaintext` (13 bytes) | 121.284 (de 108.940 a 128.119) |
| Respuestas por segundo, `/json` (50 objetos, 2,7 KB) | 20.231 (de 19.500 a 21.226) |
| 99 de cada 100 respuestas llegaron en | 2,8 ms en `/plaintext`, 20 ms en `/json` |
| Memoria máxima usada (RSS), `/json` | 3,2 MB |
| Del arranque del programa a su primera respuesta | 1,3 ms |
| Tamaño del programa | 283 KB |

- El servidor tuvo un núcleo y el generador de carga, `wrk`, el otro, con 64 conexiones abiertas. Cada número es la
  mediana de 5 repeticiones de 4 segundos; el arranque, de 20.
- El servidor estuvo al límite todo el tiempo: con menos trabajo, las respuestas esperan menos.
- Una máquina compartida varía: la misma prueba dio hasta un 15 % más o menos. Mide en la tuya antes de decidir.

```sh
cd examples/bench
larimar build
taskset -c 0 build/bench
taskset -c 1 wrk -t1 -c64 -d4s --latency http://127.0.0.1:8080/plaintext      # en otra terminal
```

Un handler que espera (una base de datos, otro servidor) ocupa su hilo mientras lo hace: ahí lo que cuenta es
`threads` ([capítulo 12](#hilos-y-memoria)).
