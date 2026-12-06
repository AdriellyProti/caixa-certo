import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { PinService } from './services/pin.service';

// Telas do dono (ex.: Resumo): se tiver PIN, pede o PIN toda vez que for abrir
export const pinGuard: CanActivateFn = async (_rota, estado) => {
  const pin = inject(PinService);
  const router = inject(Router);

  try {
    await pin.carregar();
  } catch (e) {
    console.error('Erro ao consultar o PIN:', e);
    return router.createUrlTree(['/desbloquear'], { queryParams: { voltar: estado.url } });
  }

  return pin.usarPasse()
    ? true
    : router.createUrlTree(['/desbloquear'], { queryParams: { voltar: estado.url } });
};
