import { Injectable, inject, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';

// Senha do dono (PIN): esconde o saldo e o resumo do funcionário.
// O PIN nunca fica no app: quem confere se está certo é o banco (função verificar_pin).
// Regra: o PIN é pedido TODA VEZ (não fica liberado por um tempo).
@Injectable({ providedIn: 'root' })
export class PinService {
  private supabase = inject(SupabaseService);

  // null = ainda não consultou o banco
  temPin = signal<boolean | null>(null);

  // "Passe" de uma entrada só: o PIN certo libera abrir o resumo UMA vez
  private passe = false;

  // O dono já criou um PIN? (consulta sempre, para pegar um PIN criado em outro aparelho)
  async carregar(): Promise<boolean> {
    const { data, error } = await this.supabase.client.rpc('tem_pin');
    if (error) throw error;
    this.temPin.set(Boolean(data));
    return Boolean(data);
  }

  // Sem PIN cadastrado, nada fica escondido
  semPin(): boolean {
    return this.temPin() === false;
  }

  // Só confere o PIN (usado no olhinho do saldo)
  async verificar(pin: string): Promise<boolean> {
    const { data, error } = await this.supabase.client.rpc('verificar_pin', { pin });
    if (error) throw error;
    return data === true;
  }

  // Confere o PIN e dá o passe para abrir o resumo uma vez
  async desbloquear(pin: string): Promise<boolean> {
    const certo = await this.verificar(pin);
    this.passe = certo;
    return certo;
  }

  // Usado pelo guard: pode entrar? O passe é gasto na hora
  usarPasse(): boolean {
    const pode = this.semPin() || this.passe;
    this.passe = false;
    return pode;
  }

  bloquear() {
    this.passe = false;
  }

  // Criar o PIN (pinAtual vazio) ou trocar (precisa do PIN atual)
  async definir(pinAtual: string, pinNovo: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('definir_pin', {
      pin_atual: pinAtual || null,
      pin_novo: pinNovo,
    });
    if (error) throw error;
    this.temPin.set(true);
    this.bloquear();
  }
}
