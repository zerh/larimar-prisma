# Un chat en vivo

Salas donde lo que uno escribe aparece enseguida delante de los demás. Se hace con un WebSocket: una conexión que se queda abierta.

<picture><source srcset="img/chat-light.webp" media="(prefers-color-scheme: light)"><img src="img/chat-dark.webp" width="640" height="400" alt="Una sala del chat"></picture>

Necesitas [Larimar](https://zerh.github.io/larimar/) y el comando `larimar prisma` ([cómo se instala](../manual.es.md#el-comando-larimar-prisma)). También está [en inglés](chat.md).

## El servidor

```sh
larimar prisma new chat
cd chat
```

**`src/main.lar`**

```larimar
import prisma;
import prisma { Router, Context };
import prisma.sockets { SocketHandler, Socket, Live };
import std.net { NetError };
import std.encoding.json as Json;

/** What a room does. It keeps nothing of its own: what it knows of each one is in their Socket. */
class Chat implements SocketHandler {
    override function opened(s: Socket): void {
        let room: String = s.param("room");
        s.set("room", room);
        s.set("name", s.request().query("name") ?? "someone");
        s.join(room);
        s.toRoom(room, line("", "${s.get("name")!} is here (${s.count(room)})"));
    }

    override function received(s: Socket, text: String): void {
        if (text.trim().length > 0) { s.toRoom(s.get("room")!, line(s.get("name")!, text)); }
    }

    override function closed(s: Socket): void {
        s.toOthers(s.get("room")!, line("", "${s.get("name")!} left"));
    }
}

function line(who: String, text: String): String { return Json.stringify({ who: who, text: text }); }

/** To write in the rooms from the rest of the server. */
let live: Live in default = {};

function main(): int32 {
    try {
        prisma.start({
            port: 8080,
            live: live,
            routes: (r: Router) -> {
                r.staticFiles("/", "public");
                r.socket("/rooms/:room", Chat {});
                r.post("/news/:room", (ctx: Context) -> {       // curl -d "Lunch is ready" localhost:8080/news/cafe
                    live.send(ctx.param("room"), line("", ctx.bodyText()));
                    ctx.text("told");
                });
            }
        });
    } catch (NetError e) {
        return 1;
    }
    return 0;
}
```

- **Tres momentos**: alguien entra (`opened`), escribe (`received`) o se va (`closed`).
- **`s.join(sala)`** lo mete en una sala y **`s.toRoom(sala, texto)`** les escribe a todos los que están en ella.
- **`s.set` y `s.get`** guardan lo que sabes de cada uno mientras dura la conexión.
- **`live`** escribe en una sala desde fuera: aquí, una ruta normal.

## La página

**`public/index.html`**

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Chat</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 16px/1.5 system-ui, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; }
  #lines { min-height: 300px; }
  #lines p { margin: 4px 0; }
  .note { color: #788; }
  form { display: flex; gap: 8px; }
  input { flex: 1; font: inherit; padding: 8px; }
</style>
</head>
<body>
<h1 id="title"></h1>
<div id="lines" role="log"></div>
<form><input id="text" autocomplete="off" aria-label="Your message"><button>Send</button></form>
<script>
  const room = decodeURIComponent(location.hash.slice(1)) || "cafe";
  const name = prompt("What do we call you?") || "someone";
  const lines = document.getElementById("lines"), text = document.getElementById("text");
  document.getElementById("title").textContent = room;
  let socket, wait = 1000;

  function connect() {
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    socket = new WebSocket(`${scheme}://${location.host}/rooms/${encodeURIComponent(room)}?name=${encodeURIComponent(name)}`);
    socket.onopen = () => { wait = 1000; };
    socket.onmessage = (e) => {
      const { who, text } = JSON.parse(e.data), p = document.createElement("p");
      p.textContent = who ? `${who}: ${text}` : text;             // as text, never as HTML
      if (!who) p.className = "note";
      lines.append(p);
    };
    // A browser does not come back by itself: a little later each time.
    socket.onclose = () => { setTimeout(connect, wait); wait = Math.min(wait * 2, 30000); };
  }

  document.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    if (socket.readyState !== WebSocket.OPEN) return;
    socket.send(text.value);
    text.value = "";
  };
  connect();
</script>
</body>
</html>
```

Lo que llega se pone con `textContent`, nunca con `innerHTML`: un mensaje con HTML se ve como texto y no ejecuta nada. Y si la
conexión se cae, la página lo intenta otra vez, cada vez un poco más tarde.

## A correr

```sh
larimar prisma dev
```

Abre `http://localhost:8080/#cafe` en dos ventanas y escribe. Y desde una terminal:

```sh
curl -d "Lunch is ready" localhost:8080/news/cafe
```

Esa ruta deja escribir a cualquiera: en una de verdad, pide una clave, como en [la API](api.es.md). El código completo: [`examples/chat`](https://github.com/zerh/larimar-prisma/tree/main/examples/chat).
