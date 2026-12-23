# Volver a la versión anterior de CoachDesk

Usá estos pasos solo si soporte te lo indica, después de una actualización que salió mal. Tardan unos 10 minutos.

**Lo que anotaste después de actualizar se pierde.** Antes de empezar, apuntá en papel los pagos y contactos nuevos de esos días para volver a registrarlos.

## Qué necesitás

- El instalador de la versión anterior, el que te mandó soporte.
- Tu contraseña de CoachDesk. Si la cambiaste con el código de recuperación después de actualizar, usá la nueva.

## Caso 1: la app dijo «No se pudo actualizar tu base de datos»

Tus datos quedaron como estaban. No hace falta restaurar nada.

1. Cerrá CoachDesk.
2. Abrí el instalador de la versión anterior y seguí sus pasos. No desinstales la versión nueva antes.
3. Abrí CoachDesk y escribí tu contraseña. Tus datos tienen que estar completos.

## Caso 2: la actualización funcionó, pero hay que volver atrás

### A. Instalar la versión anterior

1. Cerrá CoachDesk.
2. Abrí el instalador de la versión anterior y seguí sus pasos. No desinstales la versión nueva antes.
3. Abrí CoachDesk y escribí tu contraseña.
4. Va a aparecer el aviso «Tus datos fueron guardados por una versión más nueva de la aplicación…». Es lo esperado: no se modificó nada. Tocá **OK** y la app se cierra.

### B. Apartar el archivo de datos

No borres ningún archivo en estos pasos: solo los cambiás de carpeta.

5. Abrí la carpeta de datos:
   - apretá las teclas **Windows + R**;
   - escribí `%APPDATA%\coachapp`;
   - apretá **Enter**.
6. Para ver los nombres completos, en esa ventana tocá **Ver** → **Mostrar** → **Extensiones de nombre de archivo**.
7. Creá una carpeta nueva dentro de esa misma carpeta, con el nombre `apartado` y la fecha de hoy. Por ejemplo: `apartado-2026-12-20`.
8. Mové a la carpeta `apartado-…` estos archivos, los que estén:
   - `datos.db`
   - `datos.db-wal`
   - `datos.db-shm`

   **No muevas** `datos.db.clave` ni ningún archivo que termine en `.bak` o en `.bak.clave`.

### C. Restaurar la copia de antes de actualizar

9. Abrí CoachDesk y escribí tu contraseña. La app entra vacía, sin contactos: es normal.
10. Andá a **Respaldo**. En «Restaurar una copia», buscá la fila:
    - con Tipo **Antes de actualizar**;
    - con la fecha del día en que actualizaste;
    - y con tus contactos y cobros (no elijas una fila con 0 contactos).

    Si hay varias iguales de ese día, elegí cualquiera: tienen los mismos datos.
11. Tocá **Restaurar**, leé el aviso y tocá **Restaurar y reiniciar**.
12. La app se cierra y se vuelve a abrir sola. Escribí tu contraseña.
13. Revisá en **Inicio** y en **Cobros** que estén tus datos. Volvé a registrar lo que anotaste en papel.

No borres la carpeta `apartado-…` hasta que soporte te lo diga.

## Si algo no sale como dice acá

- **El instalador no deja instalar la versión anterior:** desinstalá CoachDesk desde Configuración → Aplicaciones y después instalá la versión anterior. Desinstalar no borra tus datos.
- **En el paso 9 vuelve a salir el aviso de versión más nueva:** quedó el archivo `datos.db` en la carpeta. Repetí el paso 8.
- **En el paso 10 una fila dice «Es de una versión más nueva de la app»:** esa copia la hizo la versión nueva y no se puede usar. Elegí la de **Antes de actualizar**.
- **No aparece ninguna fila «Antes de actualizar»:** no sigas y llamá a soporte. Tus datos siguen en la carpeta `apartado-…`.
