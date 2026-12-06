import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { CadastrosService } from '../services/cadastros.service';
import { LancamentosService } from '../services/lancamentos.service';
import {
  converterValor, FORMA_ROTULO, FORMAS, FormaPagamento, formatarMoeda, ItemComanda,
  lancamentosDaComanda, normalizarCategoria, paraISO, Produto, Servico, Taxas, valorParaTexto,
} from '../utils/financeiro';

// Produto na comanda: o preço fica como texto enquanto o funcionário digita
interface ProdutoTela {
  chave: string;
  ref_id: string;
  nome: string;
  quantidade: number;
  precoTexto: string; // preço da unidade (editável só nesta comanda)
}

interface PagamentoTela {
  forma: FormaPagamento;
  valorTexto: string;
}

const RASCUNHO = 'caixa-certo-comanda';

@Component({
  selector: 'app-comanda',
  imports: [FormsModule, RouterLink],
  template: `
    <main class="tela">
      <a class="link voltar" routerLink="/inicio">← Voltar</a>
      <h1>Nova comanda</h1>

      @if (fechada() !== null) {
        <section class="card sucesso" role="status">
          <p class="card-titulo">✓ Comanda fechada</p>
          <p class="total">{{ moeda(fechada()!) }}</p>
          <button type="button" class="botao botao-verde" (click)="fechada.set(null)">+ Nova comanda</button>
          <a class="link" routerLink="/inicio">Voltar para o início</a>
        </section>
      } @else {
        <form (ngSubmit)="fechar()">
          <label for="cliente">Nome do cliente</label>
          <input id="cliente" name="cliente" placeholder="Ex.: Ricardo" maxlength="80" autocomplete="off"
            [(ngModel)]="cliente" (ngModelChange)="salvarRascunho()" />

          <!-- Serviço: igual à antiga tela de Registrar entrada -->
          <label for="valorServico">Valor do serviço (R$)</label>
          <input id="valorServico" name="valorServico" inputmode="decimal" placeholder="0,00"
            [(ngModel)]="valorServico" (ngModelChange)="salvarRascunho()" />

          <label for="servico">Serviço</label>
          <input id="servico" name="servico" placeholder="Ex.: Corte"
            [(ngModel)]="nomeServico" (ngModelChange)="salvarRascunho()" />

          @if (servicos().length) {
            <div class="chips" role="group" aria-label="Serviços cadastrados">
              @for (s of servicos(); track s.id) {
                <button type="button" class="chip" [class.selecionada]="mesmoServico(s.nome)"
                  (click)="escolherServico(s)">
                  {{ mesmoServico(s.nome) ? '✓ ' : '' }}{{ s.nome }} · {{ moeda(s.preco) }}
                </button>
              }
            </div>
          }

          <!-- Produtos: como numa comanda, pode adicionar vários -->
          <p class="rotulo">Produtos</p>
          @if (produtosCadastrados().length === 0) {
            <p class="ajuda">Nenhum produto cadastrado. <a routerLink="/produtos">Cadastrar produtos</a></p>
          }
          <div class="chips" role="group" aria-label="Adicionar produto">
            @for (p of produtosCadastrados(); track p.id) {
              <button type="button" class="chip" (click)="adicionarProduto(p)">+ {{ p.nome }} · {{ moeda(p.preco_venda) }}</button>
            }
          </div>

          @for (item of produtos; track item.chave) {
            <div class="produto">
              <div class="produto-topo">
                <strong>{{ item.nome }}</strong>
                <button type="button" class="acao-texto perigo" (click)="removerProduto(item)"
                  [attr.aria-label]="'Remover ' + item.nome">Remover</button>
              </div>
              <div class="produto-linha">
                <div class="qtd" role="group" [attr.aria-label]="'Quantidade de ' + item.nome">
                  <button type="button" class="opcao mini" (click)="mudarQuantidade(item, -1)" aria-label="Diminuir">−</button>
                  <span aria-live="polite">{{ item.quantidade }}</span>
                  <button type="button" class="opcao mini" (click)="mudarQuantidade(item, 1)" aria-label="Aumentar">+</button>
                </div>
                <label class="preco">
                  <span>Valor un. (R$)</span>
                  <input inputmode="decimal" [name]="'preco-' + item.chave" [(ngModel)]="item.precoTexto"
                    (ngModelChange)="salvarRascunho()" />
                </label>
                <span class="subtotal">{{ moeda(subtotal(item)) }}</span>
              </div>
            </div>
          }

          <p class="linha total-linha"><span>Total da comanda</span><strong class="total">{{ moeda(total()) }}</strong></p>

          <!-- Pagamento -->
          <p class="rotulo">Forma de pagamento</p>
          @for (p of pagamentos; track $index; let i = $index) {
            <div class="pagamento" [class.dividido]="pagamentos.length > 1">
              <div class="grupo sem-margem" role="group" [attr.aria-label]="'Forma de pagamento ' + (i + 1)">
                @for (f of formas; track f) {
                  <button type="button" class="opcao" [class.selecionada]="p.forma === f"
                    [attr.aria-pressed]="p.forma === f" (click)="p.forma = f; salvarRascunho()">
                    {{ p.forma === f ? '✓ ' : '' }}{{ formaRotulo[f] }}
                  </button>
                }
              </div>
              @if (pagamentos.length > 1) {
                <div class="linha-valor">
                  <label class="preco">
                    <span>Valor (R$)</span>
                    <input inputmode="decimal" [name]="'pag-' + i" [(ngModel)]="p.valorTexto" (ngModelChange)="salvarRascunho()" />
                  </label>
                  <button type="button" class="acao-texto perigo" (click)="removerPagamento(i)">Remover</button>
                </div>
              }
            </div>
          }

          @if (pagamentos.length > 1) {
            @if (diferenca() > 0) {
              <p class="aviso" role="status">Falta {{ moeda(diferenca()) }}</p>
            } @else if (diferenca() < 0) {
              <p class="aviso" role="status">Passou {{ moeda(-diferenca()) }} do total</p>
            } @else {
              <p class="positivo" role="status">✓ Pagamento fechado</p>
            }
          }
          <button type="button" class="acao-texto" (click)="dividirPagamento()">+ Dividir pagamento (ex.: parte PIX, parte cartão)</button>

          <label for="data">Data</label>
          <input id="data" type="date" name="data" [(ngModel)]="data" />

          @if (erro()) {
            <p class="erro" role="alert">{{ erro() }}</p>
          }

          <button type="submit" class="botao botao-verde" [disabled]="salvando()">
            {{ salvando() ? 'Salvando...' : 'Salvar · ' + moeda(total()) }}
          </button>
          @if (temAlgo()) {
            <button type="button" class="link acao-texto perigo cancelar" (click)="cancelar()">Limpar comanda</button>
          }
        </form>
      }
    </main>
  `,
  styles: [`
    .produto { padding: 10px 0; border-bottom: 1px solid #eee; }
    .produto-topo { display: flex; justify-content: space-between; align-items: center; }
    .produto-linha { display: flex; align-items: flex-end; gap: 8px; }
    .qtd { display: flex; align-items: center; gap: 6px; }
    .mini { width: 44px; min-height: 44px; font-size: 20px; }
    .preco { flex: 1; margin: 0; font-weight: 400; font-size: 14px; }
    .preco input { margin-top: 4px; }
    .subtotal { min-width: 90px; text-align: right; font-weight: 700; line-height: 48px; }
    .total { font-size: 22px; font-weight: 700; }
    .total-linha { align-items: center; margin-top: 16px; padding-top: 12px; border-top: 2px solid #1a1a1a; }
    .dividido { padding: 8px 0; border-bottom: 1px solid #eee; }
    .linha-valor { display: flex; align-items: flex-end; gap: 8px; margin-top: 8px; }
    .sucesso { text-align: center; }
    .cancelar { width: 100%; }
  `],
})
export class Comanda implements OnInit {
  private cadastros = inject(CadastrosService);
  private lancamentos = inject(LancamentosService);

  formas = FORMAS;
  formaRotulo = FORMA_ROTULO;
  moeda = formatarMoeda;

  servicos = signal<Servico[]>([]);
  produtosCadastrados = signal<Produto[]>([]);
  private taxas: Taxas = { taxa_debito: 0, taxa_credito: 0 };

  cliente = '';
  valorServico = '';
  nomeServico = '';
  produtos: ProdutoTela[] = [];
  pagamentos: PagamentoTela[] = [{ forma: 'pix', valorTexto: '' }];
  data = paraISO(new Date());

  erro = signal('');
  salvando = signal(false);
  fechada = signal<number | null>(null);

  async ngOnInit() {
    this.lerRascunho();
    try {
      const [servicos, produtos, taxas] = await Promise.all([
        this.cadastros.listarServicos(),
        this.cadastros.listarProdutos(),
        this.cadastros.obterTaxas(),
      ]);
      this.servicos.set(servicos);
      this.produtosCadastrados.set(produtos);
      this.taxas = taxas;
    } catch (e) {
      console.error('Erro ao carregar serviços e produtos:', e);
      this.erro.set('Não foi possível carregar os serviços e produtos.');
    }
  }

  // ---------- Serviço ----------
  escolherServico(s: Servico) {
    this.nomeServico = s.nome;
    this.valorServico = valorParaTexto(s.preco);
    this.salvarRascunho();
  }

  mesmoServico(nome: string): boolean {
    return normalizarCategoria(this.nomeServico) === normalizarCategoria(nome);
  }

  valorDoServico(): number {
    const v = converterValor(this.valorServico);
    return v > 0 ? v : 0;
  }

  // ---------- Produtos ----------
  adicionarProduto(p: Produto) {
    // Mesmo produto de novo: só aumenta a quantidade
    const existente = this.produtos.find((i) => i.ref_id === p.id);
    if (existente) {
      existente.quantidade++;
    } else {
      this.produtos.push({ chave: novoId(), ref_id: p.id!, nome: p.nome, quantidade: 1, precoTexto: valorParaTexto(p.preco_venda) });
    }
    this.salvarRascunho();
  }

  mudarQuantidade(item: ProdutoTela, passo: number) {
    item.quantidade = Math.max(1, item.quantidade + passo);
    this.salvarRascunho();
  }

  removerProduto(item: ProdutoTela) {
    this.produtos = this.produtos.filter((i) => i !== item);
    this.salvarRascunho();
  }

  subtotal(item: ProdutoTela): number {
    const preco = converterValor(item.precoTexto);
    return preco > 0 ? Math.round(preco * item.quantidade * 100) / 100 : 0;
  }

  total(): number {
    const produtos = this.produtos.reduce((soma, i) => soma + this.subtotal(i), 0);
    return Math.round((this.valorDoServico() + produtos) * 100) / 100;
  }

  temAlgo(): boolean {
    return Boolean(this.cliente || this.valorServico || this.nomeServico || this.produtos.length);
  }

  // ---------- Pagamento ----------
  dividirPagamento() {
    // Ao dividir, a primeira forma recebe o total e a nova começa vazia
    if (this.pagamentos.length === 1) {
      this.pagamentos[0].valorTexto = valorParaTexto(this.total());
    }
    this.pagamentos.push({ forma: 'credito', valorTexto: '' });
    this.salvarRascunho();
  }

  removerPagamento(indice: number) {
    this.pagamentos.splice(indice, 1);
    this.salvarRascunho();
  }

  // Positivo = falta pagar; negativo = passou do total
  diferenca(): number {
    const pago = this.pagamentos.reduce((soma, p) => soma + (converterValor(p.valorTexto) || 0), 0);
    return Math.round((this.total() - pago) * 100) / 100;
  }

  // ---------- Salvar ----------
  async fechar() {
    this.erro.set('');

    if (!this.cliente.trim()) {
      this.erro.set('Informe o nome do cliente.');
      return;
    }
    const temServico = Boolean(this.nomeServico.trim() || this.valorServico.trim());
    if (temServico && this.valorDoServico() <= 0) {
      this.erro.set('Informe o valor do serviço.');
      return;
    }
    if (!temServico && this.produtos.length === 0) {
      this.erro.set('Informe um serviço ou adicione um produto.');
      return;
    }
    const semPreco = this.produtos.find((i) => !(converterValor(i.precoTexto) > 0));
    if (semPreco) {
      this.erro.set(`Informe o valor de "${semPreco.nome}".`);
      return;
    }
    if (!this.data) {
      this.erro.set('Informe a data.');
      return;
    }
    if (this.pagamentos.length > 1 && this.diferenca() !== 0) {
      this.erro.set('A soma dos pagamentos precisa ser igual ao total da comanda.');
      return;
    }

    // Uma forma só: paga o total inteiro nela
    const pagamentos = this.pagamentos.length === 1
      ? [{ forma: this.pagamentos[0].forma, valor: this.total() }]
      : this.pagamentos.map((p) => ({ forma: p.forma, valor: converterValor(p.valorTexto) || 0 }));

    const itens: ItemComanda[] = [];
    if (temServico) {
      const nome = normalizarCategoria(this.nomeServico) ?? 'Serviço';
      const cadastrado = this.servicos().find((s) => normalizarCategoria(s.nome) === nome);
      itens.push({ chave: 'servico', tipo: 'servico', ref_id: cadastrado?.id ?? null, nome, preco: this.valorDoServico(), quantidade: 1 });
    }
    for (const p of this.produtos) {
      itens.push({ chave: p.chave, tipo: 'produto', ref_id: p.ref_id, nome: p.nome, preco: converterValor(p.precoTexto), quantidade: p.quantidade });
    }

    this.salvando.set(true);
    try {
      const total = this.total();
      const cliente = this.cliente.trim().replace(/\s+/g, ' ') || null;
      const lancamentos = lancamentosDaComanda(itens, pagamentos, this.data, this.taxas, novoId(), cliente);
      await this.lancamentos.registrarVarios(lancamentos);
      this.limpar();
      this.fechada.set(total);
    } catch (e) {
      console.error('Erro ao salvar a comanda:', e);
      this.erro.set('Não foi possível salvar. Tente de novo.');
    } finally {
      this.salvando.set(false);
    }
  }

  cancelar() {
    if (!confirm('Limpar esta comanda?')) return;
    this.limpar();
  }

  private limpar() {
    this.cliente = '';
    this.valorServico = '';
    this.nomeServico = '';
    this.produtos = [];
    this.pagamentos = [{ forma: 'pix', valorTexto: '' }];
    this.data = paraISO(new Date());
    this.erro.set('');
    this.salvarRascunho();
  }

  // Rascunho: se o funcionário sair da tela sem querer, a comanda continua lá
  salvarRascunho() {
    try {
      const { cliente, valorServico, nomeServico, produtos, pagamentos } = this;
      sessionStorage.setItem(RASCUNHO, JSON.stringify({ cliente, valorServico, nomeServico, produtos, pagamentos }));
    } catch {
      // Sem sessionStorage: a comanda vale só enquanto a tela estiver aberta
    }
  }

  private lerRascunho() {
    try {
      const r = JSON.parse(sessionStorage.getItem(RASCUNHO) ?? 'null');
      if (!r) return;
      this.cliente = r.cliente ?? '';
      this.valorServico = r.valorServico ?? '';
      this.nomeServico = r.nomeServico ?? '';
      this.produtos = Array.isArray(r.produtos) ? r.produtos : [];
      if (Array.isArray(r.pagamentos) && r.pagamentos.length) this.pagamentos = r.pagamentos;
    } catch {
      // Rascunho inválido: começa uma comanda nova
    }
  }
}

function novoId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  // Navegadores antigos: gera um UUID v4 simples
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
