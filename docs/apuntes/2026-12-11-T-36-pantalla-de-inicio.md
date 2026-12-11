# Apunte — T-36: la pantalla de Inicio

## 1. Qué se construyó

La app abre ahora en «Inicio», una pantalla con cinco tarjetas: ingresos del mes, por cobrar, vencido, leads nuevos y seguimientos atrasados.
Si todavía no hay contactos muestra un mensaje para empezar. Si no se puede leer, muestra un aviso con «Reintentar» y ningún número.
Los datos vienen del canal de T-35; esta tarea es solo la interfaz.

## 2. El flujo

1. Al abrir la app se muestra Inicio, que pide `window.api.getDashboard()`. Mientras espera dice «Cargando…» y no muestra números.
2. Si llega un error o la llamada se rechaza, `loadDashboard` lo convierte en un mensaje en español.
3. Si no hay contactos, muestra el estado vacío con el botón «Ir a Contactos».
4. Si hay datos, `dashboardCards` arma las cinco tarjetas con montos en colones y textos como «1 pago» o «3 cobros».
5. Se vuelve a pedir todo al entrar de nuevo a Inicio, al apretar «Reintentar» y cuando llega el informe de cambio de día.

## 3. Archivos tocados

| Archivo | Qué hace |
|---|---|
| `src/renderer/src/dashboard/dashboard-view.ts` | Funciones puras: carga y estados, textos, plurales, mes y fecha |
| `src/renderer/src/dashboard/DashboardScreen.tsx` | La pantalla y sus cuatro estados |
| `src/renderer/src/dashboard/DashboardScreen.module.css` | Tarjetas que bajan de fila si el monto es grande |
| `src/renderer/src/App.tsx` | Inicio es la primera sección y la que se ve al abrir |
| `src/renderer/src/assets/icons/lucide-icons.tsx` | Ícono nuevo del menú |
| `tests/dashboard-view.test.ts` | Pruebas de las funciones puras |

## 4. Conceptos nuevos

- **Respuesta fuera de orden:** si pedís los datos dos veces seguidas, la primera respuesta puede llegar después de la segunda. La pantalla numera cada pedido y solo acepta la respuesta del último (`requestCountRef`); si no, un dato viejo podría pisar a uno nuevo.
- **Estado de la pantalla como una unión:** `loading`, `failed`, `empty` o `ready`. Una pantalla no puede estar «cargando» y «con datos» a la vez, y TypeScript obliga a tratar cada caso.
- **Dónde va el foco:** al apretar «Reintentar», el botón desaparece. Si el foco no se mueve, queda en ninguna parte y quien usa el teclado se pierde; por eso pasa al título.

## 5. Por qué se hizo así

- Las funciones que deciden textos y estados viven aparte, en `dashboard-view.ts`, sin React. Se prueban rápido y sin abrir una ventana.
- Mientras carga no se muestran ceros: un «₡0» mentiría. Por eso, aun al recargar con datos ya visibles, las tarjetas desaparecen un instante.
- El estado vacío es «no hay contactos», no «todo da cero»: un mes flojo no es una app sin usar.

## 6. Qué podría romperse

- Si la generación de cobros falla de forma continua, el informe del vigilante llega cada minuto e Inicio vuelve a «Cargando…» cada vez, con pérdida del foco.
- Tras «Ir a Contactos» el foco queda en el cuerpo de la página.
- La guarda de respuestas fuera de orden solo se probó con la app real; ninguna prueba automática falla si alguien la quita.

## 7. Autoevaluación

1. ¿Por qué la pantalla numera cada pedido de datos?
2. ¿Por qué el estado vacío se decide con la cantidad de contactos y no con que las cinco cifras sean cero?
3. ¿Qué ve el coach si el canal devuelve un error?

**Respuestas**

1. Porque una respuesta vieja puede llegar después de una nueva; solo se acepta la del último pedido.
2. Porque con contactos y sin cobros los ceros son datos reales; confundirlos con una app sin usar sería engañoso.
3. «No se pudo cargar», el mensaje del error y el botón «Reintentar», sin ninguna tarjeta ni número.
