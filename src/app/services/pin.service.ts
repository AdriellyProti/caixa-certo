import { Injectable, inject, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';

// Quanto tempo o app fica liberado depois de digitar o PIN
const MINUTOS_LIBERADO = 10;
const CHAVE = 'caixa-certo-liberado-ate';

// Senha do dono (PIN): esconde o saldo e o resumo do funcionário.
// O PIN nunca fica no app: quem confere se está certo é o banco (função verificar_pin).
@Injectable({ providedIn: 'root' })
export class PinService {
  private supabase = inject(SupabaseService);

  // null = ainda não consultou o banco
  temPin = signal<boolean | null>(null);
  private liberadoAte = signal<number>(this.lerValidade());

  // O dono já criou um PIN?
  async carregar(): Promise<boolean> {
    if (this.temPin() !== null) return this.temPin()!;
    const { data, error } = await this.supabase.client.rpc('tem_pin');
    if (error) throw error;
    this.temPin.set(Boolean(data));
    return Boolean(data);
  }

  // Liberado = não tem PIN cadastrado, ou o PIN foi digitado há menos de 10 minutos
  estaLiberado(): boolean {
    return this.temPin() === false || Date.now() < this.liberadoAte();
  }

  // Confere o PIN no banco; se estiver certo, libera por 10 minutos
  async desbloquear(pin: string): Promise<boolean> {
    const { data, error } = await this.supabase.client.rpc('verificar_pin', { pin });
    if (error) throw error;
    if (data === true) {
      this.salvarValidade(Date.now() + MINUTOS_LIBERADO * 60 * 1000);
      return true;
    }
    return false;
  }

  bloquear() {
    this.salvarValidade(0);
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

  // O prazo fica no sessionStorage: fechou o navegador, bloqueia de novo
  private lerValidade(): number {
    try {
      return Number(sessionStorage.getItem(CHAVE)) || 0;
    } catch {
      return 0;
    }
  }

  private salvarValidade(ate: number) {
    this.liberadoAte.set(ate);
    try {
      sessionStorage.setItem(CHAVE, String(ate));
    } catch {
      // Sem sessionStorage (modo privado): vale só enquanto a tela estiver aberta
    }
  }
}
