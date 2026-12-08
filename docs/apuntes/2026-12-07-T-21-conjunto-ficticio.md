# Apuntes — T-21: conjunto ficticio repetible

Fecha: 2026-12-07 · PR #50 · ficha en [docs/tareas/T-21-conjunto-ficticio.md](../tareas/T-21-conjunto-ficticio.md)

Aquí solo va lo nuevo. La transacción que se deshace solo si se lanza un error está en [T-19](2026-12-04-T-19-convertir-a-cliente.md). La vista previa y `expectedChargeCount`, también en T-19. `generateCharges`, la ventana de 7 días y el día 31, en [T-16](2026-11-26-T-16-reglas-dinero-calendario.md). El modo WAL y la copia previa, en [T-05](2026-11-24-T-05-migraciones-al-abrir.md) y [T-06](2026-11-26-T-06-copia-previa-a-migrar.md).

## 1. Qué se construyó

- Con `npm run dev:ficticio`, la app abre en desarrollo con un conjunto de datos inventado y siempre igual: planes, contactos en cada etapa, seguimientos y dos clientes con sus cobros.
- Esos datos van en un archivo aparte, que se borra y se vuelve a crear en cada arranque, así que nunca se mezclan con los que Gabriel carga a mano.
- La app instalada nunca hace nada de esto, aunque alguien ponga la variable.

## 2. El flujo: Gabriel corre `npm run dev:ficticio` el 7 de diciembre

1. `scripts/dev-ficticio.mjs` lanza `electron-vite dev` como proceso hijo, con la variable de entorno `COACHDESK_DATOS_FICTICIOS=1` agregada a las que ya había.
2. Al arrancar, `src/main/index.ts` llama a `shouldLoadFictitiousData({ isPackaged: app.isPackaged, env: process.env })`. Devuelve `true` solo si la app **no** está instalada y la variable vale exactamente `'1'`.
3. Con `true`, en vez de `openDatabase(datos.db)` llama a `openFictitiousDatabase(carpeta)`.
4. Esa función borra `datos-ficticios.db` con `rmSync(…, { force: true })`, que no falla si el archivo no existe. Si falla por otra causa (por ejemplo, el archivo está abierto en otro programa), lanza un `FictitiousDataError` con un mensaje claro.
5. Abre la base nueva con `openDatabase`, que corre las migraciones desde cero, igual que en la primera vez de un coach.
6. `loadFictitiousData` lee «hoy» **una sola vez** y abre una transacción `.immediate()`.
7. Dentro llama a los manejadores de la app, uno por uno: crear los 3 planes y desactivar «Promo 2025»; crear cada contacto; moverlo de etapa; fijarle el seguimiento; y, para los dos clientes, pedir la vista previa y convertir con la cantidad que dio.
8. Cada respuesta pasa por `required(pieza, resultado)`. Si es `ok: false`, `required` **lanza** un `FictitiousDataError` que dice qué pieza falló («convertir a cliente de Gabriela Ficticia Núñez»). El error deshace la transacción entera y no queda nada del conjunto.
9. Si todo sale bien, la ventana se abre con el título «CoachDesk (datos ficticios)».

## 3. Archivos tocados y qué hace cada uno

| Archivo | Qué hace |
|---|---|
| `src/main/dev/fictitious-data.ts` | La señal (`shouldLoadFictitiousData`), el contenido del conjunto, la carga por los manejadores (`loadFictitiousData`) y el borrado y la apertura del archivo (`openFictitiousDatabase`) |
| `src/main/index.ts` | Elige qué archivo abrir, pone el título y muestra el mensaje de un `FictitiousDataError` tal cual |
| `scripts/dev-ficticio.mjs`, `package.json` | El comando `npm run dev:ficticio`, sin dependencias nuevas |
| `tests/fictitious-data.test.ts` | El contenido exacto, los cobros del día 31 escritos a mano, la repetición, la señal, la falla a mitad, el archivo bloqueado, la carpeta de solo lectura y el `-wal` viejo |
| `CLAUDE.md`, `docs/tareas/T-21-…` | El comando nuevo y la ficha |

## 4. Conceptos nuevos

**Una variable de entorno como señal.** Cada proceso recibe del que lo lanzó una lista de pares nombre=valor, el *entorno* (`process.env` en Node). El script lanza `electron-vite` con una copia del entorno más una variable, y el proceso principal la lee al arrancar. Sirve para activar un modo sin agregar botones ni canales: la interfaz ni se entera. Se compara con `'1'` exacto porque un valor ambiguo («true», «sí», « 1») no debería encender algo que borra un archivo.

**Dos llaves en vez de una.** Para cargar hacen falta la variable **y** que la app no esté instalada (`app.isPackaged` es `false` cuando corre desde el código). Si alguien pusiera la variable en la computadora de un coach, la segunda llave la ignora. Además, la app instalada usa otra carpeta de datos (`coachapp` y no `coachapp-dev`), así que tampoco hay archivo ficticio que borrar ahí.

**Transacciones anidadas: puntos de guardado.** Cada manejador ya abre su propia transacción `.immediate()`. Cuando better-sqlite3 abre una transacción **dentro de otra**, no empieza una nueva: crea un *punto de guardado* (`SAVEPOINT`), una marca a la que se puede volver sin deshacer lo de afuera. Lo que guarda el manejador queda «aceptado» dentro de la transacción de afuera, pero no se escribe de verdad hasta que esa confirma. Si la de afuera se deshace, se va todo, incluido lo que los manejadores ya habían «confirmado». Por eso la carga es todo o nada sin tocar ningún manejador.

**De `fail` a excepción.** En T-19 vimos que una transacción solo se deshace si se **lanza** un error; un `return fail(...)` la confirma. Los manejadores devuelven `Result`, así que `required` convierte cada `ok: false` en una excepción. Es lo que hace que un manejador que dice «no» a mitad de la carga deshaga también lo que guardaron los anteriores.

**Cargar por las reglas, no por SQL.** Escribir los datos con `INSERT` directos sería más corto, pero podría crear cosas que la app nunca produciría, como un cliente sin membresía o un cobro mal calculado. Al pasar por los manejadores, cada dato cumple las mismas reglas que si lo cargara el coach. Además, si una regla cambia y el conjunto deja de cumplirla, la carga falla con un mensaje y la prueba lo detecta en CI. Una prueba revisa que el módulo no tenga `INSERT`, `UPDATE`, `DELETE`, `prepare` ni `exec`.

**Un `-wal` viejo no se mezcla.** En modo WAL, SQLite escribe los cambios primero en `datos-ficticios.db-wal` y después los pasa al archivo principal. Si una sesión se corta, ese `-wal` puede quedar en la carpeta. Al borrar solo el archivo principal y crearlo de nuevo, SQLite ve un archivo vacío y descarta el `-wal` viejo, que no le corresponde. Una prueba lo comprueba cargando con otro día, reponiendo el `-wal` y comparando la base entera con una carga limpia.

## 5. Por qué se hizo así y no de otra forma

- **Una variable y no un botón (decisión 1).** Un botón solo en desarrollo suma un canal y superficie en la interfaz. Un script aparte con Node puro no sirve: better-sqlite3 está compilado para Electron, no para Node.
- **Un archivo aparte (decisión 2).** Cargar en `datos.db` obligaría a borrarlo a mano para repetir, y mezclaría los datos ficticios con los de las pruebas manuales.
- **Ex cliente fuera (decisión 5).** Hoy solo se llega a ex cliente cerrando una membresía (T-29). Escribirlo por SQL crearía un ex cliente con membresía abierta. Lo agrega T-34.
- **Teléfonos `1000 000x` (decisión 6).** En Costa Rica no se asignan a personas, así que un enlace de WhatsApp de prueba no le escribe a nadie real.
- **Inicio fijo el 31 de enero de 2026 (decisión 7).** Pasa por febrero (28) y por los meses de 30 días, y los cobros se calculan a mano fácil. Con un inicio relativo a hoy, según el mes, podría no pasar por ningún mes corto.
- **La app instalada no cambia (decisión 9).** La primera versión ampliaba los errores que se muestran como «problema con el archivo», pero eso también cambiaba lo que vería un coach real, a veces con un consejo equivocado. Se revirtió: los errores del archivo ficticio tienen su propio mensaje, solo en desarrollo.

## 6. Qué podría romperse

- **Una regla nueva que el conjunto no cumple.** Por ejemplo, si T-26 exigiera algo al convertir. La carga va a fallar con «falló «pieza» (código)»: hay que actualizar el conjunto, no saltarse la regla.
- **El conjunto crece con el tiempo.** El cliente del día 31 tiene un cobro más cada mes. Las pruebas fijan hoy = 2026-12-07; quien revise la app a mano a mediados de marzo de 2027 va a ver 14 cobros, y es lo correcto.
- **El mensaje del archivo puede no ser exacto.** Si existiera una carpeta llamada `datos-ficticios.db`, el mensaje nombra causas que no son la real. Se aceptó: es rarísimo, solo en desarrollo, y el error original queda en `cause`.
- **Un manejador que cambie de firma.** Si un manejador deja de aceptar `today`, la carga vuelve a usar el reloj real y el conjunto deja de ser repetible. TypeScript avisa si cambia el tipo, pero no si se ignora el parámetro.

## 7. Tres preguntas de autoevaluación

1. Cada manejador abre su propia transacción y la confirma. ¿Por qué, si falla la conversión del segundo cliente, no queda guardado el primero?
2. Alguien cambia `required` para que, en vez de lanzar, haga `console.error` y siga. ¿Qué queda en `datos-ficticios.db` si falla un manejador a mitad?
3. ¿Por qué no alcanza con revisar solo la variable de entorno para decidir si se carga el conjunto?

### Respuestas

1. Porque, dentro de la transacción de `loadFictitiousData`, las transacciones de los manejadores son puntos de guardado: lo que confirman no se escribe hasta que confirma la de afuera. La falla del segundo cliente lanza un error en `required`, la transacción de afuera se deshace y se lleva todo, incluido el primero.
2. Un conjunto a medias: todo lo que se cargó antes de la falla, más lo que venga después, porque la función terminaría normalmente y la transacción se confirmaría. Ya no sería el «mismo conjunto» que pide la ficha, y nadie se enteraría salvo que mirara la consola.
3. Porque una variable de entorno la puede poner cualquiera, también en la computadora de un coach. La segunda llave, `app.isPackaged`, garantiza que en la app instalada no se borra ni se carga nada, aunque la variable esté puesta.
