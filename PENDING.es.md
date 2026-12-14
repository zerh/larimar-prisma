# Pendientes (decididos, a hacer cuando se pida)

- **Plantillas: `page(...)` pasa a llamarse `html(...)`.** Hoy cada plantilla genera la función `page(...)`
  (el HTML como texto) y la clase `Page` (para `ctx.render`), que solo se distinguen por la mayúscula. La
  clase se queda como `Page`; la función pasa a `html(...)` (`Welcome.html(user)`), y la de cada fragmento
  de `postListPage(...)` a `postListHtml(...)`. Toca el generador (`tools/prisma`), el ejemplo, el README y
  el manual.
