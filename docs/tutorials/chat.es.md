# Un chat en tiempo real

Salas de chat en las que cada mensaje llega de inmediato a los demás participantes. Usan WebSockets: conexiones que permanecen abiertas entre el navegador y el servidor.

<picture><source srcset="img/chat-light.webp" media="(prefers-color-scheme: light)"><img src="img/chat-dark.webp" width="640" height="400" alt="Una sala de chat con varios mensajes"></picture>

**Requisitos:** [Larimar](https://zerh.github.io/larimar/) y el comando `larimar prisma` ([instrucciones de instalación](../manual.es.md#el-comando-larimar-prisma)). [Read it in English](chat.md).

## Crear el proyecto

```sh
larimar prisma new chat
cd chat
```

## El servidor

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

- **Un handler responde a tres eventos**: un usuario se conecta (`opened`), envía un mensaje (`received`) o se desconecta (`closed`).
- **`s.join(room)`** añade al usuario a una sala, y **`s.toRoom(room, text)`** envía un mensaje a todos sus participantes.
- **`s.set` y `s.get`** guardan datos de cada usuario mientras dura la conexión.
- **`live`** envía mensajes a una sala desde cualquier otra parte del servidor; en este caso, desde una ruta normal.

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

Los mensajes se insertan con `textContent`, nunca con `innerHTML`, de modo que cualquier HTML que contengan se muestra como texto y no se ejecuta. Si se pierde la conexión, la página vuelve a conectarse, con una espera algo mayor tras cada intento.

## Ejecutar la aplicación

```sh
larimar prisma dev
```

Abre `http://localhost:8080/#cafe` en dos ventanas y escribe en cualquiera de ellas. Para enviar un mensaje desde el servidor:

**macOS**

```sh
curl -d "Lunch is ready" http://localhost:8080/news/cafe
```

**Windows (PowerShell)**

```powershell
curl.exe -d "Lunch is ready" http://localhost:8080/news/cafe
```

**Linux (Debian, Ubuntu)**

```sh
curl -d "Lunch is ready" http://localhost:8080/news/cafe
```

Esa ruta acepta mensajes de cualquiera. En una aplicación real, exige una clave, como en [el tutorial de la API REST](api.es.md).

---

Código completo: [`examples/chat`](https://github.com/zerh/larimar-prisma/tree/main/examples/chat).
