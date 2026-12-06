import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { SupabaseService } from '../services/supabase.service';
import { LancamentosService } from '../services/lancamentos.service';
import { CadastrosService } from '../services/cadastros.service';
import { PinService } from '../services/pin.service';
import {
  calcularResumo, dataInicial, estoqueBaixo, formatarMoeda, intervaloPeriodo, situacaoConta,
} from '../utils/financeiro';

@Component({
  selector: 'app-inicio',
  imports: [RouterLink, FormsModule],
  template: `
    <main class="tela">
      <h1>Caixa Certo</h1>
      <p>Olá, {{ nomeNegocio() }}</p>

      <section class="card" aria-label="Saldo de hoje">
        <div class="topo-saldo">
          <p class="card-titulo">Saldo de hoje</p>
          <!-- Olhinho, igual app de banco: mostrar o saldo pede o PIN -->
          <button type="button" class="olho" (click)="alternarSaldo()"
            [attr.aria-label]="saldoVisivel() ? 'Esconder saldo' : 'Mostrar saldo'"
            [attr.aria-pressed]="saldoVisivel()">
            {{ saldoVisivel() ? '🙈' : '👁' }}
          </button>
        </div>
        @if (carregando()) {
          <p>Carregando...</p>
        } @else if (saldoVisivel()) {
          <p class="saldo" [class.positivo]="saldo() > 0" [class.negativo]="saldo() < 0">
            {{ simbolo() }} {{ moeda(saldo()) }}
          </p>
        } @else {
          <p class="saldo" aria-label="Saldo escondido">R$ ••••</p>
        }

        @if (pedindoPin()) {
          <form class="form-pin" (ngSubmit)="confirmarPin()">
            <label for="pinSaldo">PIN do dono</label>
            <div class="linha-pin">
              <input id="pinSaldo" name="pinSaldo" type="password" inputmode="numeric" maxlength="6"
                autocomplete="off" [(ngModel)]="pin" />
              <button type="submit" class="botao botao-verde ok">OK</button>
            </div>
            @if (erroPin()) {
              <p class="erro" role="alert">{{ erroPin() }}</p>
            }
          </form>
        }
      </section>


      <!-- Entrada agora é pela comanda: serviço, produtos, cliente e pagamento dividido -->
      <a class="botao botao-verde acao" routerLink="/comanda">+ Nova comanda</a>
      <a class="botao botao-vermelho acao" routerLink="/registrar" [queryParams]="{ tipo: 'saida' }">
        − Registrar despesa
      </a>
      <a class="botao botao-contorno acao" routerLink="/resumo">
        {{ pinService.temPin() ? '🔒 ' : '' }}Ver resumo
      </a>

      @if (pinService.temPin() === false) {
        <p class="ajuda">
          Dica: crie a <a routerLink="/configuracoes">senha do dono</a> para esconder o saldo e o resumo do funcionário.
        </p>
      }

      <!-- Alertas: estoque baixo e contas fixas pendentes -->
      @if (estoqueBaixoQtd() > 0) {
        <a class="aviso alerta-link" routerLink="/produtos">
          ⚠ {{ estoqueBaixoQtd() }} produto(s) com estoque baixo
        </a>
      }
      @if (contasPendentes() > 0) {
        <a class="aviso alerta-link" routerLink="/contas-fixas">
          ⚠ {{ contasPendentes() }} conta(s) fixa(s) vencida(s) ou vencendo hoje
        </a>
      }

      <nav class="menu" aria-label="Cadastros">
        <a class="opcao item-menu" routerLink="/servicos">Serviços</a>
        <a class="opcao item-menu" routerLink="/produtos">Produtos e estoque</a>
        <a class="opcao item-menu" routerLink="/contas-fixas">Contas fixas</a>
        <a class="opcao item-menu" routerLink="/configuracoes">Taxas e senha</a>
      </nav>

      <button class="link sair" type="button" (click)="sair()">Sair</button>
    </main>
  `,
  styles: [`
    .card { border: 1px solid #ddd; border-radius: 12px; padding: 16px; margin: 16px 0 8px; }
    .card-titulo { margin: 0; color: #555; }
    .saldo { font-size: 28px; font-weight: 700; margin: 8px 0 0; }
    .positivo { color: #2E7D32; }
    .negativo { color: #C62828; }
    .acao { text-align: center; line-height: 48px; text-decoration: none; }
    .alerta-link { display: block; color: #1a1a1a; text-decoration: none; min-height: 44px; }
    .menu { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 24px; }
    .item-menu { display: flex; align-items: center; justify-content: center; text-align: center; padding: 4px 8px; text-decoration: none; color: #1a1a1a; }
    .topo-saldo { display: flex; justify-content: space-between; align-items: center; }
    .olho { min-width: 44px; min-height: 44px; font-size: 22px; background: none; border: none; cursor: pointer; }
    .form-pin label { margin-top: 8px; }
    .linha-pin { display: flex; gap: 8px; }
    .ok { width: 80px; margin-top: 0; }
    .sair { width: 100%; background: none; border: none; font-size: 16px; text-decoration: underline; cursor: pointer; }
  `],
})
export class Inicio implements OnInit {
  private supabase = inject(SupabaseService);
  private lancamentos = inject(LancamentosService);
  private cadastros = inject(CadastrosService);
  private router = inject(Router);
  pinService = inject(PinService);

  nomeNegocio = signal('');
  saldo = signal(0);
  carregando = signal(true);
  estoqueBaixoQtd = signal(0);
  contasPendentes = signal(0);
  saldoVisivel = signal(false);
  pedindoPin = signal(false);
  erroPin = signal('');
  pin = '';
  moeda = formatarMoeda;

  async ngOnInit() {
    try {
      const [perfil, deHoje] = await Promise.all([
        this.supabase.client.from('usuarios').select('nome_negocio').single(),
        this.lancamentos.listarDesde(dataInicial('hoje')),
      ]);
      this.nomeNegocio.set(perfil.data?.nome_negocio ?? '');
      this.saldo.set(calcularResumo(deHoje).resultado);
    } catch (e) {
      console.error('Erro ao carregar a tela inicial:', e);
    } finally {
      this.carregando.set(false);
    }
    this.carregarAlertas();
    this.pinService.carregar().catch((e) => console.error('Erro ao consultar o PIN:', e));
  }

  // Olhinho: se já digitou o PIN (ou não tem PIN), mostra direto; senão, pede o PIN
  async alternarSaldo() {
    if (this.saldoVisivel()) {
      this.saldoVisivel.set(false);
      return;
    }
    try {
      await this.pinService.carregar();
    } catch {
      // Sem conseguir consultar, pede o PIN por segurança
    }
    if (this.pinService.estaLiberado()) {
      this.saldoVisivel.set(true);
    } else {
      this.erroPin.set('');
      this.pedindoPin.set(true);
    }
  }

  async confirmarPin() {
    this.erroPin.set('');
    try {
      if (await this.pinService.desbloquear(this.pin)) {
        this.pedindoPin.set(false);
        this.saldoVisivel.set(true);
      } else {
        this.erroPin.set('PIN incorreto.');
      }
    } catch (e) {
      console.error('Erro ao conferir o PIN:', e);
      this.erroPin.set('Não foi possível conferir o PIN.');
    } finally {
      this.pin = '';
    }
  }

  // Alertas não travam a tela: se falharem, a tela inicial continua funcionando
  private async carregarAlertas() {
    try {
      const mes = intervaloPeriodo('mes');
      const [produtos, contas, pagas] = await Promise.all([
        this.cadastros.listarProdutos(),
        this.cadastros.listarContas(),
        this.lancamentos.contasPagasEntre(mes.inicio, mes.fim),
      ]);
      this.estoqueBaixoQtd.set(produtos.filter(estoqueBaixo).length);
      this.contasPendentes.set(contas.filter((c) => {
        const s = situacaoConta(c, pagas.has(c.id ?? ''));
        return s === 'atrasada' || s === 'vence_hoje';
      }).length);
    } catch (e) {
      console.error('Erro ao carregar alertas:', e);
    }
  }

  // Acessibilidade: o resultado não depende só da cor (símbolo + cor)
  simbolo(): string {
    if (this.saldo() > 0) return '▲';
    if (this.saldo() < 0) return '▼';
    return '';
  }

  async sair() {
    this.pinService.bloquear();
    await this.supabase.sair();
    this.router.navigate(['/login']);
  }
}