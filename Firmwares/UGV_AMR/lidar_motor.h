#pragma once
#include <stdint.h>
#include <math.h>

// LD14P: alvo 2..8 Hz, nominal 6 Hz. PWM elétrico 1 kHz (config.h).
// Os limites de duty e os ganhos abaixo são do projeto, não valores do fabricante.
struct LidarMotor {
  float duty = .5f;
  uint32_t inicio = 0, saturado = 0;
  int alvo_anterior = 0;
  bool aguardando = true;

  static int alvo_valido(int hz) { return hz < 2 || hz > 8 ? 6 : hz; }
  static float limita(float x, float lo, float hi) {
    return x < lo ? lo : x > hi ? hi : x;
  }

  // Chamada a cada 200 ms, somente com velocidade proveniente de pacote CRC válido.
  float passo(uint32_t agora, int hz, uint16_t dps, uint32_t ultimo_pacote) {
    const int alvo = alvo_valido(hz);
    const bool fresco = ultimo_pacote != 0 && uint32_t(agora - ultimo_pacote) <= 500;
    if (alvo != alvo_anterior) { alvo_anterior = alvo; saturado = 0; }
    if (!fresco) { duty = .5f; aguardando = true; saturado = 0; return duty; }
    if (aguardando) { inicio = agora; aguardando = false; }
    // 50% por pelo menos 100 ms ativa controle externo; aguarda partida de até 3,5 s.
    if (uint32_t(agora - inicio) < 3500) return duty;
    const float erro = alvo * 360.0f - dps;
    if (fabsf(erro) > 18)  // zona morta de 0,05 Hz evita caçar ruído
      duty = limita(duty + limita(erro * .00001f, -.005f, .005f), .1f, .9f);
    if ((duty <= .1f || duty >= .9f) && fabsf(erro) > 72) {
      if (!saturado) saturado = agora;
      else if (uint32_t(agora - saturado) >= 5000) {
        duty = .5f; aguardando = true; saturado = 0;
      }
    } else saturado = 0;
    return duty;
  }
};
