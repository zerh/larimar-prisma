# Real-time chat

Chat rooms in which every message reaches the other participants immediately. They use WebSockets: connections that remain open between the browser and the server.

<picture><source srcset="img/chat-light.webp" media="(prefers-color-scheme: light)"><img src="img/chat-dark.webp" width="640" height="400" alt="A chat room with several messages"></picture>

**Requirements:** [Larimar](https://zerh.github.io/larimar/) and the `larimar prisma` command ([installation](../manual.md#the-command-larimar-prisma)). [Léelo en español](chat.es.md).

## Create the project

```sh
larimar prisma new chat
cd chat
```

## The server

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

- **A handler responds to three events**: a user connects (`opened`), sends a message (`received`) or disconnects (`closed`).
- **`s.join(room)`** adds the user to a room, and **`s.toRoom(room, text)`** sends a message to everyone in it.
- **`s.set` and `s.get`** store data about each user for as long as the connection lasts.
- **`live`** sends messages to a room from any other part of the server; in this case, from a regular route.

## The page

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

Messages are inserted with `textContent`, never with `innerHTML`, so any HTML in them is displayed as text and is not executed. If the connection is lost, the page reconnects, waiting a little longer after each attempt.

## Run the application

```sh
larimar prisma dev
```

Open `http://localhost:8080/#cafe` in two windows and write in either of them. To send a message from the server:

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

That route accepts messages from anyone. In a real application, require a key, as in [the REST API tutorial](api.md).

---

Complete code: [`examples/chat`](https://github.com/zerh/larimar-prisma/tree/main/examples/chat).
