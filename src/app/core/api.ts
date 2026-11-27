import { InjectionToken, isDevMode } from '@angular/core';

// URL base del backend, en un único sitio.
// - En desarrollo, front y back van en puertos distintos: las peticiones son entre orígenes y llevan credenciales
//   (ver api.interceptor.ts), y el backend admite el origen localhost:43127 (app.cors.allowed-origin).
// - En producción va vacía: se llama a rutas relativas (/api/...) y Render las reenvía al backend con una regla de
//   Rewrite del sitio estático. Así la cookie de sesión es del mismo sitio que el front.
export const URL_BACKEND = isDevMode() ? 'http://localhost:8080' : '';

export const API_URL = new InjectionToken<string>('API_URL', {
  providedIn: 'root',
  factory: () => URL_BACKEND,
});
