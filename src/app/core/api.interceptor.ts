import {
  HttpErrorResponse,
  HttpEvent,
  HttpHandlerFn,
  HttpInterceptorFn,
  HttpRequest,
} from '@angular/common/http';
import { Injector, inject } from '@angular/core';
import { Observable, catchError, from, switchMap, throwError } from 'rxjs';

import { API_URL } from './api';
import { AuthService } from './auth.service';

// Rutas de autenticación: su 401 es una respuesta normal (credenciales incorrectas, sin sesión...), no una sesión
// caducada, y la gestiona quien las llama. Login y logout además envían su propio token CSRF desde AuthService.
// El segundo paso del login (/api/auth/2fa/verificar) es una ruta de autenticación más: su 401 significa que el desafío caducó.
const RUTAS_DE_AUTENTICACION = [
  '/api/auth/login',
  '/api/auth/2fa/verificar',
  '/api/auth/me',
  '/api/auth/logout',
  '/api/auth/csrf',
];

// Métodos que no modifican datos: el backend no exige token CSRF en ellos.
const METODOS_SIN_CSRF = ['GET', 'HEAD', 'OPTIONS'];

// Para las peticiones al backend:
//  - withCredentials: sin esto el navegador no envía ni guarda la cookie de sesión entre orígenes distintos.
//  - Token CSRF: las peticiones que modifican datos (POST, PUT, PATCH, DELETE) lo llevan en una cabecera. Se añade
//    aquí, en un solo sitio, para que ningún servicio (admin, categorías...) tenga que acordarse.
//  - 401 en cualquier otra ruta: la sesión ha caducado (caducidad por inactividad o absoluta); se vuelve al login.
export const apiInterceptor: HttpInterceptorFn = (peticion, siguiente) => {
  const api = inject(API_URL);
  // Con /api/ y no solo la base: en producción la base va vacía y cualquier URL empezaría por ella
  if (!peticion.url.startsWith(`${api}/api/`)) {
    return siguiente(peticion);
  }
  const injector = inject(Injector);
  const esDeAutenticacion = RUTAS_DE_AUTENTICACION.some((ruta) => peticion.url.startsWith(api + ruta));
  const conCredenciales = peticion.clone({ withCredentials: true });

  // El registro también lleva token: guarda estado en la sesión (el secreto del 2FA pendiente) y el backend lo exige.
  const necesitaCsrf = !METODOS_SIN_CSRF.includes(peticion.method) && !esDeAutenticacion;

  const envio = necesitaCsrf
    ? enviarConCsrf(conCredenciales, siguiente, injector.get(AuthService))
    : siguiente(conCredenciales);

  return envio.pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 401 && !esDeAutenticacion) {
        injector.get(AuthService).sesionCaducada();
      }
      return throwError(() => error);
    }),
  );
};

// Envía la petición con la cabecera CSRF. Si el servidor responde 403 (token caducado o de otra sesión) pide un token
// nuevo y reintenta UNA sola vez.
function enviarConCsrf(
  peticion: HttpRequest<unknown>,
  siguiente: HttpHandlerFn,
  auth: AuthService,
): Observable<HttpEvent<unknown>> {
  const enviar = () =>
    from(auth.tokenCsrf()).pipe(
      switchMap((csrf) => siguiente(peticion.clone({ setHeaders: { [csrf.headerName]: csrf.token } }))),
    );

  return enviar().pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 403) {
        auth.olvidarCsrf();
        return enviar(); // si este segundo intento también falla, el error sale tal cual (no hay más reintentos)
      }
      return throwError(() => error);
    }),
  );
}