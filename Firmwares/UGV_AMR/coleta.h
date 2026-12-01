// Coleta do BME688 com o perfil de 10 passos HP-354, para o BME AI-Studio. C++ puro e testável no PC.
//
// Cada linha é a medida de gás de um passo do aquecedor. O arquivo .bmerawdata é montado no PC
// (Codigos_Python/UGV_AMR_BME688_BoschExporter/collectors/coletar_hp354.py).
#pragma once
#include <stdint.h>
#include <stdio.h>

// Perfil HP-354 do AI-Studio (o mesmo do exemplo bme688_dev_kit da Bosch).
constexpr uint16_t COLETA_TEMPERATURA[10] = {320, 100, 100, 100, 200, 200, 200, 320, 320, 320};
constexpr uint16_t COLETA_MULTIPLO[10] = {5, 2, 10, 30, 5, 5, 5, 5, 5, 5};
constexpr uint16_t COLETA_BASE_MS = 140;
constexpr uint32_t COLETA_CICLO_MS = 77UL * COLETA_BASE_MS;  // soma dos múltiplos = 77
constexpr uint8_t COLETA_VARREDURAS = 5;                     // RDC-5-10: 5 ciclos medindo...
constexpr uint32_t COLETA_SONO_MS = 10UL * COLETA_CICLO_MS;  // ...e 10 ciclos dormindo
constexpr uint8_t COLETA_STATUS_VALIDO = 0xB0;  // dado novo + gás válido + aquecedor estável

constexpr uint16_t COLETA_FILA = 384;  // cerca de 6 min de linhas se o PC parar de ler
constexpr uint8_t COLETA_LOTE = 24;    // linhas por resposta HTTP
constexpr uint32_t COLETA_SEM_LEITOR_MS = 10UL * 60 * 1000;  // desliga sozinha sem o coletor

enum ModoColeta : uint8_t { COLETA_DESLIGADA = 0, COLETA_CONTINUA = 1, COLETA_RDC_5_10 = 2 };

struct LinhaColeta {
  uint32_t seq, t_ms, ciclo;
  float temp, pres_hpa, umid, gas_ohm;
  uint8_t passo;
};

struct Coleta {
  ModoColeta modo = COLETA_DESLIGADA;
  uint32_t sessao = 0;       // muda a cada início: o PC percebe reinício da placa
  uint32_t prox_seq = 0;     // linhas guardadas nesta sessão
  uint32_t ciclo = 0;        // posição no bloco do duty cycle (sempre 1 no contínuo)
  uint32_t t_acorda = 0;
  int16_t ultima_medida = -1;
  uint8_t passo_anterior = 0;
  bool em_ciclo = false;
  bool dormindo = false;
  LinhaColeta fila[COLETA_FILA];
};

inline void coleta_inicia(Coleta &c, ModoColeta modo, uint32_t sessao) {
  c.modo = modo;
  c.sessao = sessao;
  c.prox_seq = c.ciclo = c.t_acorda = 0;
  c.ultima_medida = -1;
  c.passo_anterior = 0;
  c.em_ciclo = c.dormindo = false;
}

// Recebe um campo lido do sensor. Retorna true se guardou a linha. Depois do último passo do 5º ciclo
// no RDC-5-10, marca c.dormindo: quem chama põe o sensor em sono.
inline bool coleta_entra(Coleta &c, uint8_t status, uint8_t medida, uint8_t passo, float temp,
                         float pres_hpa, float umid, float gas_ohm, uint32_t agora_ms) {
  if (c.modo == COLETA_DESLIGADA || c.dormindo) return false;
  if ((status & COLETA_STATUS_VALIDO) != COLETA_STATUS_VALIDO || passo > 9) return false;
  if (medida == c.ultima_medida) return false;  // o mesmo campo lido duas vezes
  c.ultima_medida = medida;
  if (!c.em_ciclo) {
    if (passo != 0) return false;  // começa sempre num ciclo inteiro
    c.em_ciclo = true;
    c.ciclo = 1;
  } else if (passo <= c.passo_anterior) {
    c.ciclo = c.modo == COLETA_RDC_5_10 ? c.ciclo + 1 : 1;
  }
  c.passo_anterior = passo;
  if (c.modo == COLETA_RDC_5_10 && c.ciclo > COLETA_VARREDURAS) {  // perdeu o fim do bloco
    c.dormindo = true;
    c.t_acorda = agora_ms + COLETA_SONO_MS;
    return false;
  }
  c.fila[c.prox_seq % COLETA_FILA] = {c.prox_seq, agora_ms, c.ciclo, temp, pres_hpa, umid, gas_ohm, passo};
  c.prox_seq++;
  if (c.modo == COLETA_RDC_5_10 && c.ciclo == COLETA_VARREDURAS && passo == 9) {
    c.dormindo = true;
    c.t_acorda = agora_ms + COLETA_SONO_MS;
  }
  return true;
}

// True uma única vez quando o sono acaba: quem chama religa o modo paralelo.
inline bool coleta_acorda(Coleta &c, uint32_t agora_ms) {
  if (!c.dormindo || (int32_t)(agora_ms - c.t_acorda) < 0) return false;
  c.dormindo = c.em_ciclo = false;
  c.ultima_medida = -1;
  return true;
}

// Copia até COLETA_LOTE linhas a partir de `desde` (ou da mais antiga que ainda está na fila).
inline uint8_t coleta_copia(const Coleta &c, uint32_t desde, LinhaColeta *saida) {
  const uint32_t antiga = c.prox_seq > COLETA_FILA ? c.prox_seq - COLETA_FILA : 0;
  uint32_t i = desde < antiga ? antiga : desde;
  uint8_t n = 0;
  while (n < COLETA_LOTE && i < c.prox_seq) saida[n++] = c.fila[i++ % COLETA_FILA];
  return n;
}

// {"sessao":..,"modo":..,"sensor":..,"placa":"..","agora":..,"total":..,"l":[[seq,ms,ciclo,passo,t,p,u,gas],..]}
// Retorna o tamanho escrito, ou 0 se não couber.
inline size_t coleta_json(char *s, size_t cap, uint32_t sessao, uint8_t modo, uint32_t sensor,
                          const char *placa, uint32_t agora_ms, uint32_t total, const LinhaColeta *l,
                          uint8_t n) {
  size_t p = 0;
  int k = snprintf(s, cap,
                   "{\"sessao\":%lu,\"modo\":%u,\"sensor\":%lu,\"placa\":\"%s\",\"agora\":%lu,\"total\":%lu,\"l\":[",
                   (unsigned long)sessao, (unsigned)modo, (unsigned long)sensor, placa,
                   (unsigned long)agora_ms, (unsigned long)total);
  if (k < 0 || (size_t)k >= cap) return 0;
  p = k;
  for (uint8_t i = 0; i < n; i++) {
    k = snprintf(s + p, cap - p, "%s[%lu,%lu,%lu,%u,%.3f,%.3f,%.3f,%.3f]", i ? "," : "",
                 (unsigned long)l[i].seq, (unsigned long)l[i].t_ms, (unsigned long)l[i].ciclo,
                 (unsigned)l[i].passo, l[i].temp, l[i].pres_hpa, l[i].umid, l[i].gas_ohm);
    if (k < 0 || (size_t)k >= cap - p) return 0;
    p += k;
  }
  k = snprintf(s + p, cap - p, "]}");
  if (k < 0 || (size_t)k >= cap - p) return 0;
  return p + k;
}
