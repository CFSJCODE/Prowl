// Testes da coleta HP-354: g++ -std=c++17 -Wall -Wextra -Werror tests/teste_coleta.cpp -o t && ./t
#include <stdio.h>
#include <string.h>

#include "../Firmwares/UGV_AMR/coleta.h"

static int falhas = 0, total = 0;
#define CONFERE(x)                                                    \
  do {                                                                \
    total++;                                                          \
    if (!(x)) { falhas++; printf("falhou linha %d: %s\n", __LINE__, #x); } \
  } while (0)

static Coleta c;

// Alimenta um ciclo inteiro; o sensor entrega o gás de cada passo ao fim da duração dele.
static uint8_t medida = 0;
static uint32_t agora = 1000;
static int ciclo(int pular = -1) {
  int guardadas = 0;
  for (uint8_t p = 0; p < 10; p++) {
    agora += COLETA_MULTIPLO[p] * COLETA_BASE_MS;
    medida += COLETA_MULTIPLO[p];
    if (p == pular) continue;
    guardadas += coleta_entra(c, 0xB0, medida, p, 25, 1010, 50, 1000.0f * (p + 1), agora);
  }
  return guardadas;
}

int main() {
  int soma = 0;
  for (uint16_t m : COLETA_MULTIPLO) soma += m;
  CONFERE(soma == 77);
  CONFERE(COLETA_CICLO_MS == 10780);

  CONFERE(!coleta_entra(c, 0xB0, 1, 0, 25, 1010, 50, 1e4f, 0));  // desligada

  coleta_inicia(c, COLETA_CONTINUA, 7);
  CONFERE(!coleta_entra(c, 0xB0, 1, 3, 25, 1010, 50, 1e4f, 0));  // só começa no passo 0
  CONFERE(!coleta_entra(c, 0x90, 2, 0, 25, 1010, 50, 1e4f, 0));  // gás inválido
  CONFERE(!coleta_entra(c, 0xA0, 3, 0, 25, 1010, 50, 1e4f, 0));  // aquecedor instável
  CONFERE(!coleta_entra(c, 0x30, 4, 0, 25, 1010, 50, 1e4f, 0));  // dado velho
  CONFERE(!coleta_entra(c, 0xB0, 5, 10, 25, 1010, 50, 1e4f, 0));  // passo inexistente
  CONFERE(coleta_entra(c, 0xB0, 6, 0, 25, 1010, 50, 1e4f, 10));
  CONFERE(!coleta_entra(c, 0xB0, 6, 0, 25, 1010, 50, 1e4f, 11));  // repetido
  CONFERE(c.prox_seq == 1);

  coleta_inicia(c, COLETA_CONTINUA, 8);
  for (int i = 0; i < 12; i++) CONFERE(ciclo() == 10);
  CONFERE(c.prox_seq == 120 && c.ciclo == 1 && !c.dormindo);

  coleta_inicia(c, COLETA_RDC_5_10, 9);
  for (int i = 1; i <= 5; i++) {
    CONFERE(ciclo() == 10);
    CONFERE(c.ciclo == (uint32_t)i);
  }
  CONFERE(c.dormindo);
  CONFERE(c.t_acorda == agora + 107800);
  CONFERE(ciclo() == 0);  // dormindo não guarda
  CONFERE(!coleta_acorda(c, c.t_acorda - 1));
  const uint32_t acordar = c.t_acorda;
  CONFERE(coleta_acorda(c, acordar));
  CONFERE(!coleta_acorda(c, acordar + 1));
  agora = acordar;
  CONFERE(ciclo() == 10 && c.ciclo == 1);

  // Linha perdida no meio: o ciclo seguinte continua numerado certo.
  CONFERE(ciclo(4) == 9 && c.ciclo == 2);
  CONFERE(ciclo() == 10 && c.ciclo == 3);
  // Perde o passo 9 do 5º ciclo: dorme assim que o 6º começaria.
  CONFERE(ciclo() == 10);
  CONFERE(ciclo(9) == 9 && c.ciclo == 5 && !c.dormindo);
  CONFERE(ciclo() == 0 && c.dormindo);

  // Relógio perto do estouro.
  coleta_inicia(c, COLETA_RDC_5_10, 10);
  agora = 0xFFFFFFFFu - 60000;
  for (int i = 0; i < 5; i++) ciclo();
  CONFERE(c.dormindo);
  CONFERE(!coleta_acorda(c, agora + 100));
  CONFERE(coleta_acorda(c, agora + COLETA_SONO_MS));

  // Fila circular e lotes.
  coleta_inicia(c, COLETA_CONTINUA, 11);
  for (int i = 0; i < 50; i++) ciclo();  // 500 linhas numa fila de 384
  LinhaColeta lote[COLETA_LOTE];
  uint8_t n = coleta_copia(c, 0, lote);
  CONFERE(n == COLETA_LOTE && lote[0].seq == 500 - COLETA_FILA);
  n = coleta_copia(c, 490, lote);
  CONFERE(n == 10 && lote[0].seq == 490 && lote[9].seq == 499 && lote[9].passo == 9);
  CONFERE(coleta_copia(c, 500, lote) == 0);
  CONFERE(coleta_copia(c, 9999, lote) == 0);

  // JSON no pior caso de tamanho cabe no buffer da placa.
  for (auto &l : lote) l = {4294967295u, 4294967295u, 4294967295u, -40.123f, 1100.123f, 100.0f, 200000000.0f, 9};
  char s[2600];
  const size_t t = coleta_json(s, sizeof(s), 4294967295u, 2, 4294967295u, "AABBCCDDEEFF", 4294967295u,
                               4294967295u, lote, COLETA_LOTE);
  CONFERE(t > 0 && t == strlen(s) && s[t - 1] == '}');
  printf("maior resposta: %zu bytes\n", t);
  volatile size_t pouco = 64;  // volatile: o compilador não reclama do corte proposital
  CONFERE(coleta_json(s, pouco, 1, 1, 1, "A", 1, 1, lote, 1) == 0);

  printf("%d verificacoes, %d falhas\n", total, falhas);
  return falhas ? 1 : 0;
}
