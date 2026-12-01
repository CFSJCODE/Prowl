// Índice relativo de qualidade do ar do BME688 (0 a 100, maior = melhor). C++ puro e testável no PC.
//
// O sensor de gás é uma única resistência que cai com vários gases e vapores ao mesmo tempo: ele NÃO
// identifica quais gases estão presentes nem mede concentração. Este índice não é o IAQ da Bosch
// (biblioteca BSEC): compara a resistência com a do ar mais limpo visto desde que a placa ligou
// (75 % da nota) e a umidade com 40 % (25 %).
#pragma once
#include <math.h>
#include <stdint.h>

constexpr uint32_t AR_AQUECIMENTO_MS = 5UL * 60 * 1000;  // a resistência ainda deriva ao ligar
constexpr float AR_ESQUECIMENTO_S = 4.0f * 3600;         // constante de tempo para baixar a referência
constexpr float AR_UMIDADE_IDEAL = 40.0f;

struct IndiceAr {
  bool iniciado = false;
  uint32_t t_inicio = 0, t_ultimo = 0;
  float referencia = 0;  // kOhm do ar mais limpo conhecido
};

// Retorna 0..100, ou -1 enquanto aquece ou se a leitura não serve.
inline int ar_indice(IndiceAr &a, float gas_kohm, float umidade, uint32_t agora_ms) {
  if (!(gas_kohm > 0) || !(umidade >= 0 && umidade <= 100)) return -1;
  if (!a.iniciado) {
    a.iniciado = true;
    a.t_inicio = a.t_ultimo = agora_ms;
  }
  const float dt = (uint32_t)(agora_ms - a.t_ultimo) / 1000.0f;
  a.t_ultimo = agora_ms;
  if ((uint32_t)(agora_ms - a.t_inicio) < AR_AQUECIMENTO_MS) return -1;
  if (a.referencia <= 0) a.referencia = gas_kohm;
  else if (gas_kohm > a.referencia) a.referencia += 0.2f * (gas_kohm - a.referencia);  // um pico não domina
  else a.referencia -= (a.referencia - gas_kohm) * fminf(dt / AR_ESQUECIMENTO_S, 0.01f);
  const float desvio = umidade - AR_UMIDADE_IDEAL;
  const float nota_umidade = desvio > 0 ? (100 - AR_UMIDADE_IDEAL - desvio) / (100 - AR_UMIDADE_IDEAL)
                                        : (AR_UMIDADE_IDEAL + desvio) / AR_UMIDADE_IDEAL;
  const float nota_gas = fminf(gas_kohm / a.referencia, 1.0f);
  return (int)lroundf(100.0f * (0.25f * fmaxf(nota_umidade, 0.0f) + 0.75f * nota_gas));
}
