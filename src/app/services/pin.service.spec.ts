import { TestBed } from '@angular/core/testing';
import { PinService } from './pin.service';
import { SupabaseService } from './supabase.service';

describe('PinService: o PIN é pedido toda vez', () => {
  let temPin: boolean;

  function criar(): PinService {
    TestBed.configureTestingModule({
      providers: [{
        provide: SupabaseService,
        useValue: {
          client: {
            rpc: async (nome: string, args?: { pin: string }) => {
              if (nome === 'tem_pin') return { data: temPin, error: null };
              return { data: args?.pin === '1234', error: null };
            },
          },
        },
      }],
    });
    return TestBed.inject(PinService);
  }

  it('com PIN: sem digitar, não entra no resumo', async () => {
    temPin = true;
    const pin = criar();
    await pin.carregar();
    expect(pin.usarPasse()).toBe(false);
  });

  it('PIN certo libera UMA entrada; a próxima pede de novo', async () => {
    temPin = true;
    const pin = criar();
    await pin.carregar();

    expect(await pin.desbloquear('1234')).toBe(true);
    expect(pin.usarPasse()).toBe(true);
    expect(pin.usarPasse()).toBe(false);
  });

  it('PIN errado não libera', async () => {
    temPin = true;
    const pin = criar();
    await pin.carregar();

    expect(await pin.desbloquear('0000')).toBe(false);
    expect(pin.usarPasse()).toBe(false);
  });

  it('olhinho (verificar) não libera o resumo', async () => {
    temPin = true;
    const pin = criar();
    await pin.carregar();

    expect(await pin.verificar('1234')).toBe(true);
    expect(pin.usarPasse()).toBe(false);
  });

  it('sem PIN cadastrado: entra direto', async () => {
    temPin = false;
    const pin = criar();
    await pin.carregar();
    expect(pin.usarPasse()).toBe(true);
  });
});
