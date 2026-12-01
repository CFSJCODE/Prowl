// Leitura e interpretação do LiDAR LDROBOT LD14P. C++ puro: compila no ESP32 e no PC.
//
// Pacote de medição (47 bytes, little-endian), conforme "LD14P Development Manual":
//   0x54 | 0x2C | velocidade(2, graus/s) | ângulo inicial(2, 0,01°) |
//   12 x { distância(2, mm), intensidade(1) } | ângulo final(2) | carimbo(2, ms) | CRC8
// Pacote de saúde (6 bytes): 0x54 | 0x1F | código(2) | modo(1) | CRC8
//
// Referencial do sensor: 0° = frente, ângulo cresce no sentido HORÁRIO (90° = direita).
// Referencial do robô (usado em todo o firmware): rumo 0 = frente, positivo = direita.
#pragma once
#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include <math.h>

constexpr uint8_t LD_TAM_MEDIDA = 47;
constexpr uint8_t LD_TAM_SAUDE = 6;
constexpr uint8_t LD_PONTOS = 12;
constexpr uint16_t LD_VOLTA_CDEG = 36000;
constexpr uint16_t LD_ARCO_MAX_CDEG = 2000;  // um pacote real cobre ~6° a 6 Hz

constexpr int NUM_SETORES = 72;  // setores de 5°; o setor 0 é centrado na frente
constexpr int GRAUS_POR_SETOR = 360 / NUM_SETORES;
constexpr uint16_t MIN_PONTOS_POR_VOLTA = 200;  // volta normal tem ~660 a 6 Hz

struct LdPonto {
  uint16_t angulo_cdeg;
  uint16_t dist_mm;
  uint8_t intensidade;
};

struct LdPacote {
  uint16_t velocidade_dps;
  uint16_t carimbo_ms;
  LdPonto ponto[LD_PONTOS];
};

struct LdLeitor {
  uint8_t buf[LD_TAM_MEDIDA];
  uint8_t n = 0;
  uint32_t pacotes_ok = 0;
  uint32_t pacotes_ruins = 0;
  uint16_t erro_bits = 0;   // último pacote de saúde
  uint8_t erro_modo = 0;    // 0 normal, 1 alerta, 2 erro
};

struct LdAjuste {
  int16_t offset_graus = 0;   // rotação de montagem, horário positivo
  bool invertido = false;     // sensor montado de cabeça para baixo
  uint8_t intensidade_min = 10;
  uint16_t dist_min_mm = 100;
  uint16_t dist_max_mm = 8000;
};

struct Nuvem;  // todos os pontos da volta no referencial do robô (controle.h)

// Uma volta resumida: menor distância confiável por setor (0 = sem leitura).
struct Varredura {
  const Nuvem *nuvem = nullptr;  // quando presente, as decisões usam a geometria ponto a ponto
  uint16_t dist_mm[NUM_SETORES] = {0};
  uint16_t pontos = 0;
  uint16_t validos = 0;
  uint16_t velocidade_dps = 0;
  uint32_t numero = 0;
};

struct LdMontador {
  uint16_t menor[NUM_SETORES] = {0};
  uint16_t pontos = 0;
  uint16_t validos = 0;
  uint32_t soma_velocidade = 0;
  uint16_t n_velocidade = 0;
  uint16_t angulo_anterior = 0;
  uint32_t voltas = 0;
  bool tem_anterior = false;
  bool sincronizado = false;  // a primeira volta é parcial e é descartada
};

inline uint16_t ld_u16(const uint8_t *p) { return (uint16_t)(p[0] | (p[1] << 8)); }

// CRC8, polinômio 0x4D, inicial 0 (equivale à tabela do manual).
inline uint8_t ld_crc8(const uint8_t *d, size_t n) {
  uint8_t crc = 0;
  while (n--) {
    crc ^= *d++;
    for (int b = 0; b < 8; b++) crc = (crc & 0x80) ? (uint8_t)((crc << 1) ^ 0x4D) : (uint8_t)(crc << 1);
  }
  return crc;
}

// Descarta bytes até o próximo cabeçalho a partir do índice `desde`.
inline void ld_ressincroniza(LdLeitor &l, uint8_t desde) {
  uint8_t i = desde;
  while (i < l.n && l.buf[i] != 0x54) i++;
  l.n = (uint8_t)(l.n - i);
  memmove(l.buf, l.buf + i, l.n);
}

inline bool ld_decodifica(const uint8_t *b, LdPacote &p) {
  const uint16_t ini = ld_u16(b + 4);
  const uint16_t fim = ld_u16(b + 42);
  if (ini >= LD_VOLTA_CDEG || fim >= LD_VOLTA_CDEG) return false;
  const uint32_t arco = (uint32_t)(fim + LD_VOLTA_CDEG - ini) % LD_VOLTA_CDEG;
  if (arco > LD_ARCO_MAX_CDEG) return false;
  p.velocidade_dps = ld_u16(b + 2);
  p.carimbo_ms = ld_u16(b + 44);
  for (uint8_t i = 0; i < LD_PONTOS; i++) {
    const uint8_t *q = b + 6 + 3 * i;
    p.ponto[i].angulo_cdeg = (uint16_t)((ini + arco * i / (LD_PONTOS - 1)) % LD_VOLTA_CDEG);
    p.ponto[i].dist_mm = ld_u16(q);
    p.ponto[i].intensidade = q[2];
  }
  return true;
}

// Entrega um byte da UART. Retorna true quando `p` recebeu um pacote de medição válido.
// Em caso de CRC errado, procura o próximo cabeçalho dentro do que já chegou.
inline bool ld_alimenta(LdLeitor &l, uint8_t byte, LdPacote &p) {
  if (l.n < LD_TAM_MEDIDA) l.buf[l.n++] = byte;
  while (l.n > 0) {
    if (l.buf[0] != 0x54) { ld_ressincroniza(l, 0); continue; }
    if (l.n < 2) return false;
    const uint8_t tam = l.buf[1] == 0x2C ? LD_TAM_MEDIDA : (l.buf[1] == 0x1F ? LD_TAM_SAUDE : 0);
    if (tam == 0) { ld_ressincroniza(l, 1); continue; }
    if (l.n < tam) return false;
    if (ld_crc8(l.buf, tam - 1) != l.buf[tam - 1]) {
      l.pacotes_ruins++;
      ld_ressincroniza(l, 1);
      continue;
    }
    bool medida = false;
    if (tam == LD_TAM_MEDIDA) {
      medida = ld_decodifica(l.buf, p);
      if (medida) l.pacotes_ok++; else l.pacotes_ruins++;
    } else {
      l.erro_bits = ld_u16(l.buf + 2);
      l.erro_modo = l.buf[4];
    }
    l.n = (uint8_t)(l.n - tam);
    memmove(l.buf, l.buf + tam, l.n);
    if (medida) return true;
  }
  return false;
}

// Compensação geométrica LD14P (2300/4000 Hz), equação do SDK LDROBOT:
// ldlidar_sl_sdk/ldlidar_driver/src/sl_transform.cpp, revisão a1a8bfbc4512.
// Distância em mm; preserva o referencial horário. Zero não possui correção.
inline uint16_t ld_corrige_angulo(uint16_t angulo_cdeg, uint16_t distancia_mm) {
  if (!distancia_mm) return angulo_cdeg;
  const float desvio = atan2f(distancia_mm * 0.11923f - 18.975571f,
                              distancia_mm + 5.9f) * 5729.5779513f;
  int32_t corrigido = (int32_t)angulo_cdeg - (int32_t)lroundf(desvio);
  corrigido = (corrigido % LD_VOLTA_CDEG + LD_VOLTA_CDEG) % LD_VOLTA_CDEG;
  return (uint16_t)corrigido;
}

// Converte ângulo corrigido do sensor em setor do referencial do robô.
inline int ld_setor(uint16_t angulo_cdeg, const LdAjuste &a) {
  int32_t r = a.invertido ? (LD_VOLTA_CDEG - angulo_cdeg) : angulo_cdeg;
  r = (r + a.offset_graus * 100) % LD_VOLTA_CDEG;
  if (r < 0) r += LD_VOLTA_CDEG;
  const int32_t largura = GRAUS_POR_SETOR * 100;
  return (int)(((r + largura / 2) / largura) % NUM_SETORES);
}

// Rumo (graus) do centro de um setor, em [-180, 180). Positivo = direita.
inline int ld_rumo(int setor) {
  const int g = setor * GRAUS_POR_SETOR;
  return g >= 180 ? g - 360 : g;
}

inline void ld_limpa_volta(LdMontador &m) {
  memset(m.menor, 0, sizeof(m.menor));
  m.pontos = m.validos = 0;
  m.soma_velocidade = 0;
  m.n_velocidade = 0;
}

// Fecha a volta. Preserva o menor retorno: um obstáculo fino não pode ser
// descartado como ruído só por ocupar um ponto dentro de um setor.
inline bool ld_fecha_volta(LdMontador &m, Varredura &v) {
  const bool completa = m.sincronizado && m.pontos >= MIN_PONTOS_POR_VOLTA;
  if (completa) {
    for (int i = 0; i < NUM_SETORES; i++) v.dist_mm[i] = m.menor[i];
    v.pontos = m.pontos;
    v.validos = m.validos;
    v.velocidade_dps = m.n_velocidade ? (uint16_t)(m.soma_velocidade / m.n_velocidade) : 0;
    v.numero = ++m.voltas;
  }
  m.sincronizado = true;
  ld_limpa_volta(m);
  return completa;
}

// Acrescenta um pacote. Retorna true quando uma volta completa foi escrita em `v`.
inline bool ld_monta(LdMontador &m, const LdPacote &p, const LdAjuste &a, Varredura &v) {
  bool pronta = false;
  for (uint8_t i = 0; i < LD_PONTOS; i++) {
    const LdPonto &q = p.ponto[i];
    // Virada de 359° para 0° no referencial do sensor.
    if (m.tem_anterior && q.angulo_cdeg + LD_VOLTA_CDEG / 2 < m.angulo_anterior)
      pronta = ld_fecha_volta(m, v) || pronta;
    m.angulo_anterior = q.angulo_cdeg;
    m.tem_anterior = true;
    m.pontos++;
    if (q.dist_mm == 0 || q.dist_mm > a.dist_max_mm || q.intensidade < a.intensidade_min) continue;
    // Retorno abaixo do mínimo ainda é um obstáculo: conta como `dist_min_mm`, não como vazio.
    const uint16_t dist = q.dist_mm < a.dist_min_mm ? a.dist_min_mm : q.dist_mm;
    m.validos++;
    const int s = ld_setor(ld_corrige_angulo(q.angulo_cdeg, q.dist_mm), a);
    if (m.menor[s] == 0 || dist < m.menor[s]) m.menor[s] = dist;
  }
  m.soma_velocidade += p.velocidade_dps;
  m.n_velocidade++;
  return pronta;
}

// Menor distância da volta inteira (0 = nada detectado).
inline uint16_t ld_mais_proximo(const Varredura &v) {
  uint16_t menor = 0;
  for (int i = 0; i < NUM_SETORES; i++)
    if (v.dist_mm[i] && (!menor || v.dist_mm[i] < menor)) menor = v.dist_mm[i];
  return menor;
}
