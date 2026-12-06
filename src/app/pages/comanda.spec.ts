import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Comanda } from './comanda';
import { CadastrosService } from '../services/cadastros.service';
import { LancamentosService } from '../services/lancamentos.service';
import { Lancamento } from '../utils/financeiro';

describe('Comanda (integração: tela + regras da comanda)', () => {
  let gravados: Lancamento[][];

  async function abrir() {
    gravados = [];
    try { sessionStorage.clear(); } catch { /* sem storage */ }
    await TestBed.configureTestingModule({
      imports: [Comanda],
      providers: [
        provideRouter([]),
        {
          provide: CadastrosService,
          useValue: {
            listarServicos: async () => [{ id: 's1', nome: 'Corte + barba', preco: 129 }],
            listarProdutos: async () => [{ id: 'p1', nome: 'Perfume', preco_custo: 50, preco_venda: 100, estoque: 5, estoque_minimo: 1 }],
            obterTaxas: async () => ({ taxa_debito: 0, taxa_credito: 2 }),
          },
        },
        { provide: LancamentosService, useValue: { registrarVarios: async (l: Lancamento[]) => { gravados.push(l); } } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(Comanda);
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    return fixture.componentInstance;
  }

  it('serviço com valor editado, produtos, cliente e uma forma de pagamento', async () => {
    const tela = await abrir();
    tela.cliente = '  Ricardo  ';
    tela.escolherServico(tela.servicos()[0]);
    tela.valorServico = '120,00'; // desconto no serviço
    tela.adicionarProduto(tela.produtosCadastrados()[0]);
    tela.adicionarProduto(tela.produtosCadastrados()[0]); // mesmo produto: quantidade 2

    expect(tela.total()).toBe(320);

    tela.pagamentos[0].forma = 'debito';
    await tela.fechar();

    expect(gravados[0].map((l) => [l.categoria, l.valor, l.forma_pagamento, l.quantidade, l.cliente, l.servico_id, l.produto_id])).toEqual([
      ['Corte + barba', 120, 'debito', 1, 'Ricardo', 's1', null],
      ['Perfume', 200, 'debito', 2, 'Ricardo', null, 'p1'],
    ]);
    expect(tela.fechada()).toBe(320);
    expect(tela.produtos).toHaveLength(0);
  });

  it('serviço digitado na hora (sem cadastro)', async () => {
    const tela = await abrir();
    tela.cliente = 'Ana';
    tela.nomeServico = 'pezinho';
    tela.valorServico = '35';
    await tela.fechar();

    expect(gravados[0][0]).toMatchObject({ categoria: 'Pezinho', valor: 35, servico_id: null, cliente: 'Ana' });
  });

  it('pagamento dividido: PIX + crédito', async () => {
    const tela = await abrir();
    tela.cliente = 'Ricardo';
    tela.escolherServico(tela.servicos()[0]); // 129
    tela.adicionarProduto(tela.produtosCadastrados()[0]); // 100

    tela.dividirPagamento();
    tela.pagamentos[0].valorTexto = '150,00';
    tela.pagamentos[1].valorTexto = '79,00';
    expect(tela.diferenca()).toBe(0);

    await tela.fechar();

    expect(gravados[0].map((l) => [l.categoria, l.valor, l.forma_pagamento, l.pagamento_parcial])).toEqual([
      ['Corte + barba', 129, 'pix', false],
      ['Perfume', 21, 'pix', false],
      ['Perfume', 79, 'credito', true],
    ]);
  });

  it('não salva quando o pagamento dividido não bate com o total', async () => {
    const tela = await abrir();
    tela.cliente = 'Ricardo';
    tela.escolherServico(tela.servicos()[0]);
    tela.dividirPagamento();
    tela.pagamentos[0].valorTexto = '30,00';
    tela.pagamentos[1].valorTexto = '10,00';

    await tela.fechar();

    expect(gravados).toHaveLength(0);
    expect(tela.erro()).toContain('soma dos pagamentos');
  });

  it('não salva sem o nome do cliente', async () => {
    const tela = await abrir();
    tela.escolherServico(tela.servicos()[0]);
    await tela.fechar();
    expect(gravados).toHaveLength(0);
    expect(tela.erro()).toBe('Informe o nome do cliente.');
  });

  it('não salva comanda vazia', async () => {
    const tela = await abrir();
    tela.cliente = 'Ricardo';
    await tela.fechar();
    expect(gravados).toHaveLength(0);
    expect(tela.erro()).toBe('Informe um serviço ou adicione um produto.');
  });
});
