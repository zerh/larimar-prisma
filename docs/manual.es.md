# Manual de Prisma

Prisma es un framework web pequeño para [Larimar](https://zerh.github.io/larimar/), al estilo de Javalin:
rutas con lambdas o con clases, plantillas que revisa el compilador, formularios, sesiones y archivos
estáticos. Corre sobre `TcpServer` de `std.net`, con HTTP/1.1, keep-alive y TLS opcional.

Este manual también está [en inglés](manual.md). Para aprender haciendo algo, los [tutoriales](tutorials.es.md).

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
formulario tiene a lo sumo 1000 partes, y todo cabe en `maxBody`.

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

Las plantillas se escriben como en [Quarkus Qute](https://quarkus.io/guides/qute-reference), y
`larimar prisma` las convierte en módulos Larimar. Después el compilador revisa sus expresiones y sus
tipos, y corren como código normal.

### Dónde van

```
mi-app/
├── templates/            las plantillas que escribes
│   ├── base.html
│   └── profile.html
└── src/
    └── templates/        lo que escribe larimar prisma (no se edita; está en .gitignore)
```

`templates/users/list.html` se convierte en el módulo `templates.users.list`. `larimar prisma dev` las
genera solo; sin él, corre `larimar prisma` antes de `larimar build`.

### Una plantilla

```html
{@models.User user}
{@models.Post[] posts}
{! un comentario !}
{#include base}
  {#title}Perfil de {user.name}{/title}
  <h1>Hola, {user.name}</h1>
  <p>{user.bio.raw}</p>
  {#fragment id=postList}
  <ul id="posts">
    {#for p in posts}
    <li>{p.title}{#if p.likes > 10} (popular){#else if p.likes == 0} (nuevo){/if}</li>
    {/for}
  </ul>
  {/fragment}
{/include}
```

y su layout, `templates/base.html`:

```html
<!doctype html>
<html>
<head><title>{#insert title}Prisma{/insert}</title></head>
<body>
  {#insert /}
</body>
</html>
```

Cada módulo tiene una clase `Page` cuyos campos son los parámetros, para `ctx.render`, y una para cada
fragmento, con su nombre (`postList` da `PostList`, con solo los parámetros que usa):

```larimar
import templates.profile as Profile;

r.get("/profile", (ctx: Context) -> { ctx.render(Profile.Page { user: user, posts: posts }); });
r.get("/profile/posts", (ctx: Context) -> { ctx.render(Profile.PostList { posts: posts }); });   // el fragmento solo
```

Para tener el HTML como texto (un correo, un archivo, una prueba), cada módulo tiene también
`html(parámetros)`, y cada fragmento el suyo (`postListHtml(posts)`):

```larimar
mail.send(user.email, "Bienvenido", Welcome.html(user));
```

### Las etiquetas

| Etiqueta | Qué hace |
|---|---|
| `{@models.User user}` | un parámetro: `import models { User };` y `user: User` |
| `{expr}` | el valor de una expresión Larimar, escapado para HTML (`&`, `<`, `>`, `"`, `'`) |
| `{expr.raw}` | el valor sin escapar: solo para HTML de confianza |
| `{#if c}`, `{#else if c}`, `{#else}`, `{/if}` | condiciones |
| `{#for p in posts}` ... `{/for}` | un bucle (también `{#for i, p in posts}`) |
| `{#include base}` ... `{/include}` | `base` como layout: `{#title}...{/title}` llena su `{#insert title}`, el resto su `{#insert /}` |
| `{#insert nombre}por defecto{/insert}` | en un layout: dónde va una sección, y qué va cuando no se da |
| `{#fragment id=list}` ... `{/fragment}` | una parte que también se pinta sola (`listHtml`), con solo los parámetros que usa |
| `{! comentario !}` | nada |
| `{| texto |}` | el texto tal cual, llaves incluidas |
| `{/}` | cierra el último bloque |

- **Las expresiones son Larimar:** `{p.title ?? "sin título"}`, `{user.age + 1}`. Un error en una es un
  error del compilador, en el `.lar` generado, que tiene `// templates/profile.html:7` sobre cada
  expresión.
- **CSS y JavaScript no necesitan nada especial:** una `{` seguida de un espacio, un salto de línea, o
  `nombre:` (`{a: 1}`) es texto.
- **Una línea con solo una etiqueta de bloque o un comentario** no deja una línea vacía.
- **Un layout** solo tiene `{#insert}`, sin parámetros.
- **Un fragmento** no puede estar dentro de un `{#for}`; con `rendered=false` no está en la página, solo
  aparte.

### Fragmentos y htmx

Un fragmento es una parte de una página que se puede enviar sola: lo que necesita htmx para cambiar una
parte sin cargar la página entera.

```html
<button hx-post="/posts" hx-target="#posts" hx-swap="outerHTML">Agregar</button>
```

```larimar
r.post("/posts", (ctx: Context) -> {
    // agrega el post, y responde solo la lista
    ctx.render(Profile.PostList { posts: posts });
});
```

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

Una base de datos propia (mientras tanto, el [tutorial 2](tutorials.es.md#2-una-aplicación-con-mysql-o-mariadb) usa MySQL, MariaDB o SQLite), `Last-Modified`/`ETag` y
304 para los archivos estáticos, el encabezado `Date`, un log de acceso, CORS, envío de archivos grandes
por partes, SSE, HTTP/2.

## 15. Mediciones

Los números de la [página](https://zerh.github.io/larimar-prisma/), y cómo repetirlos. Se tomaron el 1 de enero de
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
