# Una galería de fotos

Subir imágenes con vista previa, mostrarlas en una cuadrícula y eliminarlas. Las fotos se guardan en una carpeta del servidor, por lo que no hay que instalar ninguna base de datos.

<picture><source srcset="img/gallery-light.webp" media="(prefers-color-scheme: light)"><img src="img/gallery-dark.webp" width="640" height="400" alt="La galería, con el formulario de subida y su vista previa"></picture>

**Requisitos:** [Larimar](https://zerh.github.io/larimar/) y el comando `larimar prisma` ([instrucciones de instalación](../manual.es.md#el-comando-larimar-prisma)). [Read it in English](gallery.md).

## Crear el proyecto

```sh
larimar prisma new gallery
cd gallery
```

## Guardar los archivos

Un archivo subido es un dato externo, y no se puede confiar en su nombre ni en el tipo que declara. Este módulo decide qué se acepta y dónde se guarda:

**`src/photos.lar`**

```larimar
import std.crypto as Crypto;
import std.encoding.hex as Hex;
import std.io { IoError };
import std.io.files as Files;
import std.time as Time;

let FOLDER: String = "photos";

public function prepare(): void throws IoError { Files.createDirectories(FOLDER); }

/** The names of the stored photos, the newest first: each one starts with the time it was uploaded. */
public function all(): String[*] throws IoError {
    let names: String[*] = Files.list(FOLDER).filter(n -> !n.startsWith("."));
    names.sort((a: String, b: String) -> { return b.compareTo(a); });
    return names;
}

/** Stores a photo under a name of our own; false if the file is not a JPEG, PNG or WebP image. */
public function save(data: byte[]): bool throws IoError {
    let extension: String? = imageType(data);
    if (extension == null) { return false; }
    let name: String = "${Time.now()}-${Hex.encode(Crypto.randomBytes(8))}.${extension!}";
    Files.writeBytes("${FOLDER}/${name}", data);
    return true;
}

/** Deletes a photo, only if it is one of the stored ones: a name such as "../main.lar" is not in the list. */
public function remove(name: String): bool throws IoError {
    if (!all().contains(name)) { return false; }
    Files.delete("${FOLDER}/${name}");
    return true;
}

/** The real type of an image, from its first bytes: the name and the type the browser sends can be false. */
function imageType(data: byte[]): String? {
    if (startsWith(data, 0, [0xFF, 0xD8, 0xFF])) { return "jpg"; }
    if (startsWith(data, 0, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])) { return "png"; }
    if (startsWith(data, 0, "RIFF".bytes()) && startsWith(data, 8, "WEBP".bytes())) { return "webp"; }
    return null;
}

function startsWith(data: byte[], from: int32, bytes: byte[]): bool {
    if (data.length < from + bytes.length) { return false; }
    for (i, b in bytes) {
        if (data[from + i] != b) { return false; }
    }
    return true;
}
```

- **La aplicación genera el nombre del archivo.** Usar el que envía el navegador permitiría a un usuario sobrescribir archivos o escribir fuera de la carpeta.
- **El tipo se determina a partir del contenido**, leyendo los primeros bytes del archivo. Una página HTML renombrada como `foto.jpg` se rechaza.
- **Solo se pueden eliminar fotos existentes.** El nombre recibido se busca en la lista de fotos guardadas, de modo que una ruta como `../src/main.lar` nunca coincide.

## Las plantillas

**`templates/base.html`**

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>{#insert title}Photos{/insert}</title>
    {! from a CDN to try it; in production, serve your own copy with staticFiles !}
    <script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4.1.11/dist/index.global.js"></script>
    <script src="/assets/upload.js" defer></script>
  </head>
  <body class="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100">
    <main class="mx-auto max-w-3xl p-8">
      {#insert /}
    </main>
  </body>
</html>
```

**`templates/gallery.html`**

```html
{@String[] photos}
{@String token}
{@String problem}
{#include base}
  <h1 class="text-2xl font-bold">Photos</h1>

  <form method="post" action="/photos" enctype="multipart/form-data" id="upload"
        class="my-6 flex flex-wrap items-center gap-4 rounded-lg p-4 bg-slate-100 dark:bg-slate-800">
    <input type="hidden" name="_csrf" value="{token}">
    <img id="preview" alt="Preview of the selected photo" hidden class="h-16 w-16 rounded object-cover">
    <input type="file" name="photo" accept="image/jpeg,image/png,image/webp" required
           aria-label="Photo" class="min-w-0 flex-1">
    <button class="rounded-lg px-4 py-2 bg-indigo-600 text-white">Upload</button>
    <p id="problem" role="alert" class="w-full text-red-600 empty:hidden dark:text-red-400">{problem}</p>
  </form>

  {#if photos.length == 0}
    <p class="text-slate-500">There are no photos yet.</p>
  {/if}
  <ul class="grid grid-cols-2 gap-4 sm:grid-cols-3">
    {#for i, photo in photos}
      <li class="relative">
        <img src="/images/{photo}" alt="Photo {i + 1}" loading="lazy"
             class="aspect-square w-full rounded-lg object-cover">
        <form method="post" action="/photos/{photo}/delete" class="absolute right-2 top-2">
          <input type="hidden" name="_csrf" value="{token}">
          <button aria-label="Delete photo {i + 1}"
                  class="rounded-full px-2.5 py-1 text-sm bg-black/60 text-white">✕</button>
        </form>
      </li>
    {/for}
  </ul>
{/include}
```

`enctype="multipart/form-data"` es necesario para que un formulario envíe archivos; sin él, el navegador solo envía el nombre.

## La vista previa

Un script breve muestra la foto seleccionada antes de subirla y comprueba su tamaño:

**`public/upload.js`**

```js
const LIMIT = 8 * 1024 * 1024;
const form = document.getElementById("upload");
const input = form.querySelector("input[type=file]");
const preview = document.getElementById("preview");
const problem = document.getElementById("problem");

input.addEventListener("change", () => {
  const file = input.files[0];
  const tooLarge = file && file.size > LIMIT;
  problem.textContent = tooLarge ? "The photo is larger than 8 MB." : "";
  if (tooLarge) input.value = "";
  if (preview.src) URL.revokeObjectURL(preview.src);
  preview.hidden = !file || tooLarge;
  if (!preview.hidden) preview.src = URL.createObjectURL(file);
});
```

Esta comprobación es una comodidad para el usuario, no una medida de seguridad: el servidor aplica su propio límite. Cuando una petición lo supera, Prisma cierra la conexión sin leer el resto, y el navegador solo puede mostrar un error de conexión. Comprobar antes el tamaño permite mostrar un mensaje claro.

## El servidor

**`src/main.lar`**

```larimar
import prisma;
import prisma { Router, Context, Controller };
import prisma.http { Upload };
import std.io { IoError };
import std.io.console as Console;
import std.io.files as Files;
import std.net { NetError };
import std.net as Net;
import photos { prepare, all, save, remove };
import templates.gallery as View;

class Gallery implements Controller {
    override function routes(r: Router in self): void {
        r.csrf();
        r.get("/", (ctx: Context) -> { page(ctx, 200, ""); });
        r.post("/photos", self::upload);
        r.post("/photos/:name/delete", self::delete);
    }

    function upload(ctx: Context): void {
        let photo: Upload? = ctx.file("photo");
        if (photo == null || photo!.data.length == 0) {
            page(ctx, 422, "Select a photo.");
            return;
        }
        try {
            if (save(photo!.data)) {
                ctx.redirect("/");
            } else {
                page(ctx, 422, "The file is not a JPEG, PNG or WebP image.");
            }
        } catch (IoError e) { failed(ctx, e); }
    }

    function delete(ctx: Context): void {
        try {
            if (remove(ctx.param("name"))) { ctx.redirect("/"); } else { page(ctx, 404, "That photo no longer exists."); }
        } catch (IoError e) { failed(ctx, e); }
    }
}

function page(ctx: Context, status: int32, problem: String): void {
    try {
        let names: String[*] = all();
        ctx.status(status);
        ctx.render(View.Page { photos: names, token: ctx.csrfToken(), problem: problem });
    } catch (IoError e) { failed(ctx, e); }
}

function failed(ctx: Context, e: IoError): void {
    Console.printError("photos: ${Files.message(e)}");
    ctx.status(500);
    ctx.text("The photos are not available right now. Try again in a moment.");
}

function main(): int32 {
    try {
        prepare();
        prisma.start({
            port: 8080,
            maxBody: 9 * 1024 * 1024,                     // 8 MB for the photo, and the rest of the form
            routes: (r: Router) -> {
                r.controller("", Gallery {});
                r.staticFiles("/assets", "public");
                r.staticFiles("/images", "photos");
                r.after("*", (ctx: Context) -> { ctx.setHeader("X-Content-Type-Options", "nosniff"); });
            }
        });
    } catch (IoError e) {
        println("photos: ${Files.message(e)}");
        return 1;
    } catch (NetError e) {
        println("prisma: ${Net.message(e)}");
        return 1;
    }
    return 0;
}
```

- **`maxBody`** es el tamaño máximo de petición que acepta el servidor. Por defecto es de 1 MB, insuficiente para la mayoría de las fotos.
- **`staticFiles("/images", "photos")`** sirve las fotos guardadas, y nunca un archivo de fuera de esa carpeta.
- **La cabecera `nosniff`** impide que el navegador interprete un archivo como un tipo distinto del declarado.
- **La eliminación es un `POST` con token CSRF**, nunca un enlace: un enlace podría seguirlo un buscador o activarse desde otro sitio.

## Ejecutar la aplicación

```sh
larimar prisma dev
```

Abre `http://localhost:8080` y sube una foto.

## Antes de usarla en producción

- **Restringe quién puede subir y eliminar**, como en [el tutorial de inicio de sesión](login.es.md). En este ejemplo, cualquiera puede hacerlo.
- **Elimina los metadatos.** Las fotos tomadas con un teléfono suelen incluir la ubicación donde se tomaron, y cualquiera que las descargue puede leerla.
- **Limita el espacio total** por usuario, para evitar que se llene el disco.
- **Permite escribir en la carpeta.** Con el servicio de systemd del [tutorial de despliegue](production.es.md), añade `ReadWritePaths=/srv/gallery/photos`, e incluye esa carpeta en las copias de seguridad.

---

Código completo: [`examples/gallery`](https://github.com/zerh/larimar-prisma/tree/main/examples/gallery).
