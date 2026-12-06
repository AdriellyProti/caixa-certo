import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { PinService } from '../services/pin.service';

@Component({
  selector: 'app-desbloquear',
  imports: [FormsModule, RouterLink],
  template: `
    <main class="tela">
      <a class="link voltar" routerLink="/inicio">← Voltar</a>
      <h1>🔒 Área do dono</h1>
      <p>Digite o PIN para ver esta parte.</p>

      <form (ngSubmit)="entrar()">
        <label for="pin">PIN</label>
        <input id="pin" name="pin" type="password" inputmode="numeric" autocomplete="off"
          maxlength="6" [(ngModel)]="pin" />

        @if (erro()) {
          <p class="erro" role="alert">{{ erro() }}</p>
        }

        <button type="submit" class="botao botao-verde" [disabled]="conferindo()">
          {{ conferindo() ? 'Conferindo...' : 'Entrar' }}
        </button>
      </form>
    </main>
  `,
})
export class Desbloquear {
  private pinService = inject(PinService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  pin = '';
  erro = signal('');
  conferindo = signal(false);

  async entrar() {
    this.erro.set('');
    if (!this.pin) {
      this.erro.set('Digite o PIN.');
      return;
    }

    this.conferindo.set(true);
    try {
      if (await this.pinService.desbloquear(this.pin)) {
        const voltar = this.route.snapshot.queryParamMap.get('voltar') || '/inicio';
        this.router.navigateByUrl(voltar);
      } else {
        this.erro.set('PIN incorreto.');
        this.pin = '';
      }
    } catch (e) {
      console.error('Erro ao conferir o PIN:', e);
      this.erro.set('Não foi possível conferir o PIN. Tente de novo.');
    } finally {
      this.conferindo.set(false);
    }
  }
}
