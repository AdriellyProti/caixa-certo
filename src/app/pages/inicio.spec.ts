import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { Inicio } from './inicio';
import { SupabaseService } from '../services/supabase.service';
import { LancamentosService } from '../services/lancamentos.service';
import { CadastrosService } from '../services/cadastros.service';
import { PinService } from '../services/pin.service';

describe('Inicio: saldo de hoje escondido com o olhinho', () => {

  async function abrir() {
    const pinFalso = {
      temPin: signal<boolean | null>(true),
      carregar: async () => true,
      semPin: () => false,
      verificar: async (pin: string) => pin === '1234',
      bloquear: () => undefined,
    };

    await TestBed.configureTestingModule({
      imports: [Inicio],
      providers: [
        provideRouter([]),
        { provide: SupabaseService, useValue: { client: { from: () => ({ select: () => ({ single: async () => ({ data: { nome_negocio: 'JP' } }) }) }) } } },
        { provide: LancamentosService, useValue: { listarDesde: async () => [{ tipo: 'entrada', valor: 120, data: '2026-12-06', forma_pagamento: 'pix', categoria: 'Corte' }], contasPagasEntre: async () => new Set() } },
        { provide: CadastrosService, useValue: { listarProdutos: async () => [], listarContas: async () => [] } },
        { provide: PinService, useValue: pinFalso },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(Inicio);
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    await fixture.whenStable();
    return fixture;
  }

  const texto = (f: { nativeElement: HTMLElement }) => f.nativeElement.textContent!.replace(/\s+/g, ' ');

  it('começa escondido e com o botão de comanda', async () => {
    const f = await abrir();
    expect(texto(f)).toContain('R$ ••••');
    expect(texto(f)).not.toContain('120,00');
    expect(texto(f)).toContain('Nova comanda');
  });

  it('olhinho pede o PIN; PIN errado não mostra, PIN certo mostra', async () => {
    const f = await abrir();
    const tela = f.componentInstance;

    await tela.alternarSaldo();
    expect(tela.pedindoPin()).toBe(true);

    tela.pin = '0000';
    await tela.confirmarPin();
    expect(tela.saldoVisivel()).toBe(false);
    expect(tela.erroPin()).toBe('PIN incorreto.');

    tela.pin = '1234';
    await tela.confirmarPin();
    await f.whenStable();
    expect(tela.saldoVisivel()).toBe(true);
    expect(texto(f)).toContain('R$ 120,00');
  });

  it('depois de esconder, o olhinho pede o PIN de novo', async () => {
    const f = await abrir();
    const tela = f.componentInstance;
    await tela.alternarSaldo();
    tela.pin = '1234';
    await tela.confirmarPin();
    expect(tela.saldoVisivel()).toBe(true);

    await tela.alternarSaldo(); // esconde
    await tela.alternarSaldo(); // tenta mostrar de novo
    expect(tela.saldoVisivel()).toBe(false);
    expect(tela.pedindoPin()).toBe(true);
  });
});
