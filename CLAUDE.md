# Reglas para agentes (Claude) en SM CACAO

El dueño habla español sencillo: responde siempre en español claro, corto y sin tecnicismos.

## Datos: solo lectura
- **Los agentes solo LEEN la base de datos.** Nunca hagas INSERT, UPDATE ni DELETE en ventas, compras, caja, gastos, pagos, inventario, lotes, notas, aportes, banco ni asistencias. Filtra siempre por la empresa.
- Las ventas, compras, secados, cobros y pagos se registran **solo desde la app** (index.html / SM Notas). Sus funciones descuentan el inventario, anotan la plata en la caja y revisan los números. Si escribes directo en la base, eso no pasa (ya ocurrió: una venta en quintales quedó anotada como libras y sin entrar a la caja).
- La base tiene un candado (`trg_bloquear_sql_directo`) que rechaza escrituras que no vengan de la app. Solo se salta con `set local smcacao.permitir_sql = 'si';` dentro de una transacción, y **solo** si el dueño lo pide de forma expresa para ese caso; dile antes qué vas a cambiar.
- Si el dueño pide anotar algo, explícale cómo hacerlo en la app.

## Unidades
- Todo se guarda en **libras**. 1 quintal = 100 lb. 1 tacho de baba = 50 lb.
- Precios normales por libra: baba $0.40–$1.20, semi seco $0.80–$2.50, seco $1.20–$5.00. Si sale fuera de eso, es casi seguro un error de unidad o de punto decimal.

## Código
- La app se publica con GitHub Pages desde `main`.
- Antes de subir, revisa que los `<script>` de las páginas no tengan errores de sintaxis.
