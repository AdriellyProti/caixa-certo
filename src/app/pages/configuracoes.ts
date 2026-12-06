import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { CadastrosService } from '../services/cadastros.service';
import { PinService } from '../services/pin.service';
import { converterValor, valorParaTexto } from '../utils/financeiro';

@Component({
  selector: 'app-configuracoes',
  imports: [FormsModule, RouterLink],
  template: `
    <main class="tela">
      <a class="link voltar" routerLink="/inicio">← Voltar</a>
      <h1>Taxas e senha</h1>

      <h2>Taxas da maquininha</h2>
      <p class="ajuda">
        Informe a porcentagem que a maquininha cobra. O app desconta a taxa das entradas no
        débito e no crédito e mostra quanto você realmente recebeu.
      </p>

      <form (ngSubmit)="salvar()">
        <label for="debito">Taxa do débito (%)</label>
        <input id="debito" name="debito" inputmode="decimal" placeholder="Ex.: 1,99" [(ngModel)]="debito" />

        <label for="credito">Taxa do crédito à vista (%)</label>
        <input id="credito" name="credito" inputmode="decimal" placeholder="Ex.: 3,49" [(ngModel)]="credito" />

        <p class="ajuda">A nova taxa vale para os próximos lançamentos; os antigos não mudam.</p>

        @if (erro()) {
          <p class="erro" role="alert">{{ erro() }}</p>
        }
        @if (salvo()) {
          <p class="positivo" role="status">✓ Taxas salvas.</p>
        }

        <button type="submit" class="botao botao-verde" [disabled]="salvando()">
          {{ salvando() ? 'Salvando...' : 'Salvar taxas' }}
        </button>
      </form>

      <!-- Senha do dono: esconde o saldo de hoje e o resumo -->
      <form class="card" (ngSubmit)="salvarPin()">
        <p class="card-titulo">🔒 Senha do dono (PIN)</p>
        <p class="ajuda">
          Esconde o saldo de hoje e o resumo. O funcionário continua podendo registrar e usar a comanda.
        </p>

        @if (pinService.temPin()) {
          <label for="pinAtual">PIN atual</label>
          <input id="pinAtual" name="pinAtual" type="password" inputmode="numeric" maxlength="6"
            autocomplete="off" [(ngModel)]="pinAtual" />
        }

        <label for="pinNovo">{{ pinService.temPin() ? 'Novo PIN' : 'Criar PIN' }} (4 a 6 números)</label>
        <input id="pinNovo" name="pinNovo" type="password" inputmode="numeric" maxlength="6"
          autocomplete="off" [(ngModel)]="pinNovo" />

        <label for="pinConfirma">Repita o PIN</label>
        <input id="pinConfirma" name="pinConfirma" type="password" inputmode="numeric" maxlength="6"
          autocomplete="off" [(ngModel)]="pinConfirma" />

        @if (erroPin()) {
          <p class="erro" role="alert">{{ erroPin() }}</p>
        }
        @if (pinSalvo()) {
          <p class="positivo" role="status">✓ PIN salvo.</p>
        }

        <button type="submit" class="botao botao-verde" [disabled]="salvandoPin()">
          {{ salvandoPin() ? 'Salvando...' : (pinService.temPin() ? 'Trocar PIN' : 'Criar PIN') }}
        </button>
      </form>
    </main>
  `,
})
export class Configuracoes implements OnInit {
  private cadastros = inject(CadastrosService);
  pinService = inject(PinService);

  pinAtual = '';
  pinNovo = '';
  pinConfirma = '';
  erroPin = signal('');
  pinSalvo = signal(false);
  salvandoPin = signal(false);

  debito = '';
  credito = '';
  erro = signal('');
  salvo = signal(false);
  salvando = signal(false);

  async ngOnInit() {
    this.pinService.carregar().catch((e) => console.error('Erro ao consultar o PIN:', e));
    try {
      const taxas = await this.cadastros.obterTaxas();
      this.debito = valorParaTexto(taxas.taxa_debito);
      this.credito = valorParaTexto(taxas.taxa_credito);
    } catch (e) {
      console.error('Erro ao carregar taxas:', e);
    }
  }

  async salvar() {
    this.erro.set('');
    this.salvo.set(false);
    const debito = this.debito.trim() ? converterValor(this.debito) : 0;
    const credito = this.credito.trim() ? converterValor(this.credito) : 0;

    const valida = (t: number) => !Number.isNaN(t) && t >= 0 && t <= 100;
    if (!valida(debito) || !valida(credito)) {
      this.erro.set('As taxas devem ser porcentagens entre 0 e 100.');
      return;
    }

    this.salvando.set(true);
    try {
      await this.cadastros.salvarTaxas({ taxa_debito: debito, taxa_credito: credito });
      this.salvo.set(true);
    } catch (e) {
      console.error('Erro ao salvar taxas:', e);
      this.erro.set('Não foi possível salvar. Tente de novo.');
    } finally {
      this.salvando.set(false);
    }
  }

  async salvarPin() {
    this.erroPin.set('');
    this.pinSalvo.set(false);

    if (!/^[0-9]{4,6}$/.test(this.pinNovo)) {
      this.erroPin.set('O PIN deve ter de 4 a 6 números.');
      return;
    }
    if (this.pinNovo !== this.pinConfirma) {
      this.erroPin.set('Os dois PINs não são iguais.');
      return;
    }
    if (this.pinService.temPin() && !this.pinAtual) {
      this.erroPin.set('Digite o PIN atual.');
      return;
    }

    this.salvandoPin.set(true);
    try {
      await this.pinService.definir(this.pinAtual, this.pinNovo);
      this.pinAtual = this.pinNovo = this.pinConfirma = '';
      this.pinSalvo.set(true);
    } catch (e) {
      console.error('Erro ao salvar o PIN:', e);
      const mensagem = (e as { message?: string })?.message ?? '';
      this.erroPin.set(mensagem.includes('PIN atual incorreto') ? 'PIN atual incorreto.' : 'Não foi possível salvar o PIN.');
    } finally {
      this.salvandoPin.set(false);
    }
  }
}
