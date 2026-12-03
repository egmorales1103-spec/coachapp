// API pública de las reglas de dinero y calendario (T-16). Todo es puro: sin
// base de datos, sin Electron y sin leer el reloj. Importar solo desde acá.
export * from '../result';
export * from './billing';
export * from './contact';
export * from './date';
export * from './follow-up';
export * from './membership';
export * from './money';
export * from './stage';
