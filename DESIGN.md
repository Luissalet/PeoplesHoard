# Diseño

Las superficies, la letra, los botones, los campos y las tablas son los de la familia: `client/src/hoard-theme.css`, que se copia y no se edita aquí. `client/src/comun.css` lleva las piezas de composición (barra, lateral, página, avisos, menús) y `client/src/people.css` lo propio.

## Composición

- **Personas**: la lista queda siempre junto a la ficha. La ficha pone primero lo pendiente entre vosotros, después lo hablado y las cosas que compartís; al lado, lo que se sabe de la persona, que se edita en su sitio.
- **Agenda** y **Compromisos**: una columna por orden de urgencia y, al lado, a quién toca hablar o el saldo con cada persona.
- **Contextos**: lista y ficha. Historial y Ajustes son páginas de una columna.

## Reglas

- Un solo botón ámbar por pantalla: lo principal. El ámbar también señala lo elegido.
- Lo que se usa de vez en cuando va en el menú «…»; lo que se usa siempre, a la vista. En pantallas táctiles nada depende de pasar por encima.
- Los textos nombran las cosas. No explican la pantalla ni la adornan.
- Cada persona, página o cosa lleva `data-hoard-thing`: la barra espaciadora, Ctrl K y arrastrar funcionan sobre ella.
- Lo que se puede deshacer se hace y ofrece **Deshacer**; solo pregunta antes lo que no tiene vuelta.
- Todo texto pasa por `L("español", "inglés")`.
- Se comprueba en oscuro y claro, a 1440 × 900 y a 390 × 844.
