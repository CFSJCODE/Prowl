// Testes no PC das partes sem hardware (ld14p.h e controle.h).
//   g++ -std=c++17 -Wall -Wextra -Werror -O2 tests/teste_ugv_amr.cpp -o teste && ./teste
#include <cstdio>
#include <cstdlib>
#include <vector>
#include "../Firmwares/UGV_AMR/controle.h"
#include "../Firmwares/UGV_AMR/ar.h"
#include "../Firmwares/UGV_AMR/ld14p.h"

static int falhas = 0, total = 0;
#define CONFERE(c) do { total++; if (!(c)) { falhas++; printf("FALHOU %s:%d  %s\n", __FILE__, __LINE__, #c); } } while (0)

// Pacote de exemplo documentado do protocolo LD14P/LD20.
static const uint8_t EXEMPLO[47] = {
  0x54, 0x2C, 0x68, 0x08, 0xAB, 0x7E, 0xE0, 0x00, 0xE4, 0xDC, 0x00, 0xE2, 0xD9, 0x00, 0xE5, 0xD5,
  0x00, 0xE3, 0xD3, 0x00, 0xE4, 0xD0, 0x00, 0xE9, 0xCD, 0x00, 0xE4, 0xCA, 0x00, 0xE2, 0xC7, 0x00,
  0xE9, 0xC5, 0x00, 0xE5, 0xC2, 0x00, 0xE5, 0xC0, 0x00, 0xE5, 0xBE, 0x82, 0x3A, 0x1A, 0x50};

static std::vector<uint8_t> pacote(uint16_t ini, uint16_t fim, uint16_t dist, uint8_t inten = 200) {
  std::vector<uint8_t> b(47, 0);
  auto u16 = [&](int i, uint16_t v) { b[i] = v & 255; b[i + 1] = v >> 8; };
  b[0] = 0x54; b[1] = 0x2C;
  u16(2, 2160); u16(4, ini); u16(42, fim);
  for (int i = 0; i < 12; i++) { u16(6 + 3 * i, dist); b[8 + 3 * i] = inten; }
  b[46] = ld_crc8(b.data(), 46);
  return b;
}

static int alimenta(LdLeitor &l, const std::vector<uint8_t> &b, LdPacote &p) {
  int n = 0;
  for (uint8_t x : b) n += ld_alimenta(l, x, p);
  return n;
}

// Uma volta de um mundo em que `dist(grau_sensor)` dá a distância.
template <typename F> static bool volta(LdMontador &m, const LdAjuste &a, Varredura &v, F dist) {
  bool pronta = false;
  for (int ini = 0; ini < 36000; ini += 600) {
    LdPacote p{};
    p.velocidade_dps = 2160;
    for (int i = 0; i < 12; i++)
      p.ponto[i] = {(uint16_t)(ini + 50 * i), (uint16_t)dist((ini + 50 * i) / 100), 200};
    pronta = ld_monta(m, p, a, v) || pronta;
  }
  return pronta;
}

static Varredura uniforme(uint16_t mm) {
  Varredura v;
  for (auto &d : v.dist_mm) d = mm;
  return v;
}
// Obstáculo entre dois rumos (graus, positivo = direita).
static void obstaculo(Varredura &v, int de, int ate, uint16_t mm) {
  for (int i = 0; i < NUM_SETORES; i++)
    if (ld_rumo(i) >= de && ld_rumo(i) <= ate) v.dist_mm[i] = mm;
}

int main() {
  // Geometria oficial LD14P: resultados de referência arredondados a 0,01 grau.
  CONFERE(ld_corrige_angulo(9000, 200) == 8864);
  CONFERE(ld_corrige_angulo(9000, 500) == 8541);
  CONFERE(ld_corrige_angulo(9000, 2000) == 8376);
  CONFERE(ld_corrige_angulo(0, 2000) == 35376);
  CONFERE(ld_corrige_angulo(9000, 0) == 9000);
  // --- CRC contra os comandos de referência do manual de desenvolvimento ---
  const uint8_t ref[][8] = {
    {0x54, 0xA0, 4, 0, 0, 0, 0, 0x5E}, {0x54, 0xA1, 4, 0, 0, 0, 0, 0x4A},
    {0x54, 0xA2, 4, 0xD8, 0x09, 0, 0, 0x16}, {0x54, 0xA2, 4, 0x70, 0x08, 0, 0, 0xA1},
    {0x54, 0xA3, 4, 0, 0, 0, 0, 0x62}};
  for (auto &r : ref) CONFERE(ld_crc8(r, 7) == r[7]);

  // --- pacote documentado ---
  {
    LdLeitor l; LdPacote p{};
    CONFERE(alimenta(l, {EXEMPLO, EXEMPLO + 47}, p) == 1);
    CONFERE(p.velocidade_dps == 2152);
    CONFERE(p.carimbo_ms == 6714);
    CONFERE(p.ponto[0].angulo_cdeg == 32427 && p.ponto[11].angulo_cdeg == 33470);
    CONFERE(p.ponto[0].dist_mm == 224 && p.ponto[0].intensidade == 228);
    CONFERE(p.ponto[11].dist_mm == 192);
    CONFERE(l.pacotes_ok == 1 && l.pacotes_ruins == 0);
  }
  // --- lixo e pacote truncado antes de um pacote bom: ressincroniza sem perdê-lo ---
  {
    LdLeitor l; LdPacote p{};
    std::vector<uint8_t> fluxo = {0x00, 0x54, 0x11, 0x54, 0x54};
    auto bom = pacote(100, 700, 500);
    fluxo.insert(fluxo.end(), bom.begin(), bom.begin() + 20);  // truncado
    fluxo.insert(fluxo.end(), bom.begin(), bom.end());
    fluxo.insert(fluxo.end(), bom.begin(), bom.end());
    CONFERE(alimenta(l, fluxo, p) == 2);
    CONFERE(p.ponto[0].dist_mm == 500);
  }
  // --- corrompido é rejeitado; o seguinte passa ---
  {
    LdLeitor l; LdPacote p{};
    auto ruim = pacote(100, 700, 500);
    ruim[10] ^= 0xFF;
    CONFERE(alimenta(l, ruim, p) == 0);
    CONFERE(l.pacotes_ruins >= 1);
    CONFERE(alimenta(l, pacote(700, 1300, 600), p) == 1);
  }
  // --- ângulos impossíveis com CRC certo são rejeitados ---
  {
    LdLeitor l; LdPacote p{};
    CONFERE(alimenta(l, pacote(40000, 100, 500), p) == 0);
    CONFERE(alimenta(l, pacote(100, 20000, 500), p) == 0);
  }
  // --- virada em 360° dentro do pacote ---
  {
    LdLeitor l; LdPacote p{};
    CONFERE(alimenta(l, pacote(35700, 300, 500), p) == 1);
    CONFERE(p.ponto[0].angulo_cdeg == 35700 && p.ponto[11].angulo_cdeg == 300);
    CONFERE(p.ponto[6].angulo_cdeg < 200);
  }
  // --- pacote de saúde (bit 5: motor travado) ---
  {
    LdLeitor l; LdPacote p{};
    std::vector<uint8_t> s = {0x54, 0x1F, 0x20, 0x00, 0x02, 0};
    s[5] = ld_crc8(s.data(), 5);
    CONFERE(alimenta(l, s, p) == 0);
    CONFERE(l.erro_bits == 0x20 && l.erro_modo == 2);
    CONFERE(alimenta(l, pacote(0, 600, 300), p) == 1);
  }
  // --- convenção angular: 90° do sensor é a DIREITA ---
  {
    LdMontador m; LdAjuste a; Varredura v;
    auto mundo = [](int g) { return g > 75 && g < 105 ? 400 : 2000; };
    CONFERE(!volta(m, a, v, mundo));  // primeira volta é descartada
    volta(m, a, v, mundo);
    CONFERE(volta(m, a, v, mundo));
    CONFERE(v.dist_mm[90 / 5] == 400);
    CONFERE(ld_rumo(90 / 5) == 90);
    CONFERE(v.dist_mm[270 / 5] == 2000);
    CONFERE(v.velocidade_dps == 2160 && v.pontos == 720);
    CONFERE(ld_mais_proximo(v) == 400);
    a.invertido = true;
    volta(m, a, v, mundo); volta(m, a, v, mundo);
    CONFERE(v.dist_mm[270 / 5] == 400);
    a.invertido = false; a.offset_graus = -90;
    volta(m, a, v, mundo); volta(m, a, v, mundo);
    CONFERE(v.dist_mm[0] == 400);
  }
  // --- um obstáculo fino não desaparece entre retornos distantes ---
  {
    LdMontador m; LdAjuste a; Varredura v;
    auto limpo = [](int) { return 1500; };
    volta(m, a, v, limpo); volta(m, a, v, limpo);
    // Volta seguinte com UM único ponto curto no setor frontal.
    LdPacote p{};
    p.velocidade_dps = 2160;
    for (int ini = 0; ini < 36000; ini += 600) {
      for (int i = 0; i < 12; i++) p.ponto[i] = {(uint16_t)(ini + 50 * i), 1500, 200};
      if (ini == 0) p.ponto[2].dist_mm = 150;
      ld_monta(m, p, a, v);
    }
    for (int i = 0; i < 12; i++) p.ponto[i] = {(uint16_t)(50 * i), 1500, 200};
    CONFERE(ld_monta(m, p, a, v));
    CONFERE(v.dist_mm[0] == 150);
  }
  // --- zona cega: retorno curto continua sendo obstáculo; vazio à frente bloqueia ---
  {
    LdMontador m; LdAjuste a; Varredura v;
    auto colado = [](int g) { return (g < 10 || g > 350) ? 80 : 2000; };
    volta(m, a, v, colado); volta(m, a, v, colado); volta(m, a, v, colado);
    CONFERE(v.dist_mm[0] == a.dist_min_mm);
    CONFERE(distancia_livre(v, 0, 116) <= 250);
    Varredura furo = uniforme(2000);
    obstaculo(furo, -10, 10, 0);                  // vazio com bordas longe: vale até a borda do vão
    CONFERE(fabsf(distancia_livre(furo, 0, 116) - (2000 - LIDAR_ATE_FRENTE_MM)) < 1);
    obstaculo(furo, -15, -15, 450);
    CONFERE(fabsf(distancia_livre(furo, 0, 116) - (450 - LIDAR_ATE_FRENTE_MM)) < 12);
    obstaculo(furo, -15, -15, 200);               // borda perto: algo pode estar encostando
    CONFERE(distancia_livre(furo, 0, 116) == 0);
    CONFERE(distancia_livre(furo, 180, 116) > 1900);
  }
  // --- mistura e rampa ---
  {
    float e, d;
    misturar(1, 0, e, d);  CONFERE(e == 1 && d == 1);
    misturar(0, 1, e, d);  CONFERE(e == 1 && d == -1);   // direita: esquerda avança
    misturar(1, 1, e, d);  CONFERE(e == 1 && d == 0);
    // mistura do operador: curva para o lado da tecla, na frente e na ré
    misturar_manual(0.6f, 0, 0.5f, e, d);       CONFERE(e == 0.6f && d == 0.6f);
    misturar_manual(0.6f, -0.6f, 0.5f, e, d);   CONFERE(fabsf(e - 0.3f) < 1e-5f && d == 0.6f);    // W+A
    misturar_manual(0.6f, 0.6f, 0.5f, e, d);    CONFERE(e == 0.6f && fabsf(d - 0.3f) < 1e-5f);    // W+D
    misturar_manual(-0.6f, -0.6f, 0.5f, e, d);  CONFERE(fabsf(e + 0.3f) < 1e-5f && d == -0.6f);   // S+A
    misturar_manual(-0.6f, 0.6f, 0.5f, e, d);   CONFERE(e == -0.6f && fabsf(d + 0.3f) < 1e-5f);   // S+D
    misturar_manual(1, -1, 1.0f, e, d);         CONFERE(e == 0 && d == 1);                        // curva 100 %
    misturar_manual(0, -0.4f, 0.5f, e, d);      CONFERE(e == -0.4f && d == 0.4f);                 // giro no lugar
    // impulso de partida: sai do repouso, acaba, respeita o intervalo e vale na inversão
    Partida pt;
    CONFERE(!partida_ativa(pt, 0, 1000, 100));
    CONFERE(partida_ativa(pt, 0.01f, 1000, 100));
    CONFERE(partida_ativa(pt, 0.01f, 1099, 100));
    CONFERE(!partida_ativa(pt, 0.01f, 1100, 100));
    CONFERE(!partida_ativa(pt, 0, 1150, 100));
    CONFERE(!partida_ativa(pt, 0.5f, 1200, 100));      // cedo demais para outro impulso
    CONFERE(!partida_ativa(pt, 0, 1250, 100));
    CONFERE(partida_ativa(pt, 0.5f, 1400, 100));
    CONFERE(!partida_ativa(pt, 0, 1420, 100));         // parar encerra o impulso na hora
    CONFERE(partida_ativa(pt, -0.5f, 1800, 100));
    CONFERE(partida_ativa(pt, 0.5f, 2200, 100));       // inversão direta
    // ponte: modo solto e modo com freio
    const DutyPonte sf = duty_ponte(400, true, false, 1023);   CONFERE(sf.frente == 400 && sf.tras == 0);
    const DutyPonte sr = duty_ponte(400, false, false, 1023);  CONFERE(sr.frente == 0 && sr.tras == 400);
    const DutyPonte ff = duty_ponte(400, true, true, 1023);    CONFERE(ff.frente == 1023 && ff.tras == 623);
    const DutyPonte fr = duty_ponte(400, false, true, 1023);   CONFERE(fr.frente == 623 && fr.tras == 1023);
    for (int freio = 0; freio < 2; freio++) {
      const DutyPonte parado = duty_ponte(0, true, freio, 1023);
      CONFERE(parado.frente == 0 && parado.tras == 0);         // parado nunca freia nem aciona
      const DutyPonte cheio = duty_ponte(5000, true, freio, 1023);
      CONFERE(cheio.frente == 1023 && cheio.tras == 0);
    }
    // curva: o lado lento recebe a mesma proporção da tensão, mesmo abaixo do piso
    CONFERE(duty_lado(0.5f, 0.5f, 8000, 6000, 3000, 1023) == duty_motor(0.5f, 8000, 6000, 3000, 1023));
    {
      const uint32_t fora = duty_lado(0.5f, 0.5f, 8000, 6000, 3000, 1023);
      const uint32_t dentro = duty_lado(-0.25f, 0.5f, 8000, 6000, 3000, 1023);
      CONFERE(abs((int)dentro * 2 - (int)fora) <= 1);
      CONFERE(duty_lado(0, 0.5f, 8000, 6000, 3000, 1023) == 0);
      CONFERE(duty_lado(0.5f, 0.5f, 5900, 6000, 3000, 1023) == 0);
    }
    // nuvem: referencial, ponto espúrio isolado e folga a partir da borda
    {
      static Nuvem nv;
      LdAjuste a;
      LdPonto volta_p[9] = {{35800, 1000, 200}, {35900, 1002, 200}, {0, 1000, 200}, {9000, 700, 200},
                            {9100, 2500, 200}, {18000, 200, 200}, {27000, 90, 200}, {27100, 1500, 2}, {27200, 0, 200}};
      monta_nuvem(nv, volta_p, 9, a);
      CONFERE(nv.n == 5);                       // 3 à frente, 1 perto atrás, 1 colado; isolados e fracos saem
      CONFERE(nv.x[2] == 1000 && nv.y[2] == 0);
      a.offset_graus = -90;
      monta_nuvem(nv, volta_p, 3, a);
      CONFERE(nv.n == 3 && abs(nv.x[2]) <= 1 && nv.y[2] == -1000);
      std::vector<LdPonto> lenta(2000, {0, 200, 200});
      lenta.back().angulo_cdeg = 18000;
      a.offset_graus = 0;
      monta_nuvem(nv, lenta.data(), (uint16_t)lenta.size(), a);
      CONFERE(nv.n == 2000);  // não corta o fim da volta a 2 Hz
      CONFERE(nv.x[1999] == -200);
      Varredura vv = uniforme(3000);
      nv.n = 1; nv.x[0] = 500; nv.y[0] = 0; vv.nuvem = &nv;
      CONFERE(fabsf(distancia_livre(vv, 0, 116) - (500 - LIDAR_ATE_FRENTE_MM)) < 1);
      nv.x[0] = 60; nv.y[0] = 100;              // ao lado do corpo: não bloqueia
      CONFERE(distancia_livre(vv, 0, 116) > 2500);
      nv.x[0] = 125; nv.y[0] = 20;              // encostado na dianteira: sem folga
      CONFERE(distancia_livre(vv, 0, 116) == 0);
      nv.x[0] = -400; nv.y[0] = 0;
      CONFERE(fabsf(distancia_livre(vv, 180, 116) - (400 - LIDAR_ATE_TRAS_MM)) < 1);
    }
    // índice do ar: aquece, referencia o ar limpo e cai quando o gás derruba a resistência
    {
      IndiceAr ar;
      CONFERE(ar_indice(ar, 100, 40, 1000) == -1);
      CONFERE(ar_indice(ar, 100, 40, AR_AQUECIMENTO_MS) == -1);
      CONFERE(ar_indice(ar, 200, 40, AR_AQUECIMENTO_MS + 1000) == 100);
      CONFERE(ar_indice(ar, 100, 40, AR_AQUECIMENTO_MS + 3000) >= 61 && ar_indice(ar, 20, 40, AR_AQUECIMENTO_MS + 5000) < 35);
      CONFERE(ar_indice(ar, 200, 100, AR_AQUECIMENTO_MS + 7000) <= 75);
      CONFERE(ar_indice(ar, 0, 40, 1) == -1 && ar_indice(ar, 10, 140, 1) == -1);
    }
    Partida desligada;
    CONFERE(!partida_ativa(desligada, 1, 10, 0));
    CONFERE(duty_motor(0.01f, 8000, 6000, 4800, 1023, true) == 1023);
    CONFERE(duty_motor(0, 8000, 6000, 4800, 1023, true) == 0);
    CONFERE(duty_motor(1, 6000, 6000, 4800, 1023, true) == 0);     // proteções valem no impulso
    CONFERE(duty_motor(1, 8701, 6000, 4800, 1023, true) == 0);
    CONFERE(duty_motor(0.01f, 6200, 6000, 4800, 1023) * 6200.0f / 1023 > 4790.0f);  // vmin mantido
    CONFERE(rampa(0.5f, -1.0f, 1.0f, 3, 8) == 0.0f);     // inversão passa por zero
    CONFERE(fabsf(rampa(0, 1, 0.02f, 3, 8) - 0.06f) < 1e-5f);
  }
  // --- tensão no motor nunca passa do limite ---
  for (uint32_t vbat = 5000; vbat <= 12600; vbat += 100)
    for (int c = -100; c <= 100; c += 5) {
      const uint32_t duty = duty_motor(c / 100.0f, vbat, 4800, 1500, 1023);
      CONFERE(duty * (float)vbat / 1023 <= 4801.0f);
    }
  CONFERE(duty_motor(0, 8000, 4800, 1500, 1023) == 0);
  CONFERE(duty_motor(1, 0, 4800, 1500, 1023) == 0);
  // --- qualquer comando nao nulo move o robo: sem faixa morta entre 0 e vmin_mv ---
  CONFERE(duty_motor(0.01f, 8000, 4800, 1500, 1023) > 0);   // 1%: ja aplica vmin_mv
  CONFERE(duty_motor(-0.01f, 8000, 4800, 1500, 1023) > 0);  // 1% em re, mesmo piso
  CONFERE(duty_motor(0.01f, 8000, 4800, 1500, 1023) * (float)8000 / 1023 >= 1499.0f);
  CONFERE(duty_motor(0.01f, 8000, 4800, 1500, 1023) < duty_motor(1, 8000, 4800, 1500, 1023));
  CONFERE(duty_motor(1, 5999, 4800, 1500, 1023) == 0);
  CONFERE(duty_motor(1, 8701, 4800, 1500, 1023) == 0);
  CONFERE(duty_motor(1, 8700, 4800, 1500, 1023) > 0);
  // --- fade gradual perto do piso (6000-7000 mV), em vez de corte abrupto ---
  CONFERE(duty_motor(1, 6000, 4800, 1500, 1023) == 0);       // no piso: fator 0%
  CONFERE(duty_motor(1, 7000, 4800, 1500, 1023) > 0);        // a partir daqui: fator 100%
  CONFERE(duty_motor(1, 6500, 4800, 1500, 1023) > 0);
  CONFERE(duty_motor(1, 6500, 4800, 1500, 1023) < duty_motor(1, 7000, 4800, 1500, 1023));
  CONFERE(duty_motor(1, 6200, 4800, 1500, 1023) < duty_motor(1, 6800, 4800, 1500, 1023));
  // Acima de 7000 mV o fator já é 100%: duty segue só tensao/vbat, igual a antes do fade.
  CONFERE(duty_motor(1, 8000, 4800, 1500, 1023) == (uint32_t)(4800.0f / 8000.0f * 1023));
  // folgas largas e explícitas: os cenários abaixo testam a lógica, não o padrão de campo
  // (cenários parados no tempo: a vigia de movimento fica desligada e é testada à parte)
  const auto folgado = [] { ParamNav p; p.meia_largura_mm = 116; p.parar_mm = 150; p.retomar_mm = 100; p.travado_ms = 0; return p; };
  // --- corredor, assistido e autônomo ---
  {
    ParamNav p = folgado();
    Varredura v = uniforme(2000);
    CONFERE(fabsf(distancia_livre(v, 0, p.meia_largura_mm) - (2000 - LIDAR_ATE_FRENTE_MM)) < 20);
    obstaculo(v, -10, 10, 200);
    CONFERE(distancia_livre(v, 0, p.meia_largura_mm) < p.parar_mm);
    CONFERE(assistir(v, p, {1, 0}).v == 0);                // bloqueia avanço
    CONFERE(assistir(v, p, {-1, 0}).v == -1);              // ré livre
    CONFERE(assistir(v, p, {0, 1}).w == 1);                // giro livre
    const Comando curva = assistir(v, p, {1, -1});
    CONFERE(curva.v == 0 && curva.w == 0);                 // curva bloqueada para por inteiro
    obstaculo(v, 160, 179, 200); obstaculo(v, -180, -160, 200);
    CONFERE(assistir(v, p, {-1, 0}).v == 0);               // bloqueia ré
    Varredura cega;
    CONFERE(distancia_livre(cega, 0, p.meia_largura_mm) == 0);  // sem dado não é livre
    CONFERE(assistir(cega, p, {1, 0}).v == 0);
    CONFERE(assistir(cega, p, {0, 1}).w == 0);
    EstadoNav n;
    const Comando bloqueado = navegar(cega, p, n, 1000);
    CONFERE(bloqueado.v == 0 && bloqueado.w == 0);
  }
  {
    ParamNav p = folgado(); EstadoNav e;
    Comando c = navegar(uniforme(2000), p, e, 1000);
    CONFERE(c.v > 0 && fabsf(c.w) < 1e-6f);
    Varredura v = uniforme(2000);          // parede à frente e à esquerda
    obstaculo(v, -135, 40, 200);
    e = EstadoNav();
    c = navegar(v, p, e, 1000);
    CONFERE(c.v == 0 && c.w > 0);          // gira para a direita
    v = uniforme(2000);
    obstaculo(v, -40, 135, 200);
    e = EstadoNav();
    c = navegar(v, p, e, 1000);
    CONFERE(c.v == 0 && c.w < 0);          // gira para a esquerda
    e = EstadoNav();
    const Varredura fechado = uniforme(180);
    c = navegar(fechado, p, e, 1000);
    CONFERE(c.v == 0 && c.w != 0);
    const int sentido = e.sentido_giro;
    navegar(fechado, p, e, 3000);
    CONFERE(e.sentido_giro == sentido);    // não oscila
    c = navegar(fechado, p, e, 8000);
    CONFERE(e.fuga && !e.preso && (c.v != 0 || c.w != 0));   // girou demais: manobra, não para
    const int na_fuga = e.sentido_giro;
    const uint32_t fim = 8000 + p.fuga_max_ms + 100;
    c = navegar(fechado, p, e, fim);
    CONFERE(e.preso && c.v == 0 && c.w == 0);
    CONFERE(navegar(fechado, p, e, fim + p.espera_preso_ms - 100).w == 0 && e.preso);
    c = navegar(fechado, p, e, fim + p.espera_preso_ms + 100);
    CONFERE(!e.preso && c.w != 0 && e.proximo_sentido == -na_fuga);  // tenta de novo, começando pelo outro lado
    CONFERE(navegar(uniforme(2000), p, e, fim + p.espera_preso_ms + 200).v > 0);
  }
  // --- achado QA corrigido: histerese entre avançar e girar no eixo ---
  // 300 mm e 295 mm dão livre 152,9 e 148,2 mm, um de cada lado de parar_mm = 150. A parada continua
  // imediata; voltar a avançar exige folga extra (retomar_mm), senão 5 mm de ruído alternam os modos.
  {
    ParamNav p = folgado(); EstadoNav e;
    Comando livre = navegar(uniforme(300), p, e, 1000);
    CONFERE(livre.v > 0 && fabsf(livre.w) < 1e-6f);                // avança reto (mesmo que devagar)
    Comando perto = navegar(uniforme(295), p, e, 1020);
    CONFERE(perto.v == 0 && fabsf(perto.w) == p.vel_giro);         // para na hora e gira
    for (uint32_t t = 1040; t < 1400; t += 40) {
      const Comando c = navegar(uniforme(t % 80 ? 295 : 300), p, e, t);
      CONFERE(c.v == 0 && c.w == perto.w);                         // não alterna com o ruído
    }
    const Comando aberto = navegar(uniforme(600), p, e, 1500);
    CONFERE(aberto.v > 0);                                         // com folga de verdade, avança
    // lugar que nunca passa da folga extra: depois de metade do prazo volta a aceitar parar_mm
    EstadoNav n;
    navegar(uniforme(295), p, n, 1000);
    CONFERE(navegar(uniforme(320), p, n, 2000).v == 0);
    const Comando solta = navegar(uniforme(320), p, n, 1000 + p.preso_apos_ms / 2 + 100);
    CONFERE(solta.v > 0 && !n.preso);
  }
  // --- eixo de giro medido: objeto que só é atingido girando em torno dele bloqueia o giro ---
  {
    Varredura v = uniforme(2000);
    static Nuvem nv;
    nv.n = 0;
    v.nuvem = &nv;
    int so_medido = 0;
    for (int x = -90; x <= 170 && !so_medido; x += 4) {
      for (int y = -150; y <= 150 && !so_medido; y += 4) {
        // fora do chassi com folga e longe demais para ser alcançado girando no centro
        const float cx = x - CENTRO_A_FRENTE_DO_LIDAR_MM, r = sqrtf(cx * cx + (float)y * y);
        if (r <= hypotf(CHASSI_MEIO_COMPR_MM + CHASSI_FOLGA_MM, CHASSI_MEIA_LARG_MM + CHASSI_FOLGA_MM) + 1) continue;
        nv.n = 1; nv.x[0] = x; nv.y[0] = y;
        if (giro_bloqueado(v, 1) || giro_bloqueado(v, -1)) so_medido++;
      }
    }
    CONFERE(so_medido == 1);
    nv.n = 1; nv.x[0] = 600; nv.y[0] = 0;
    CONFERE(!giro_bloqueado(v, 1) && !giro_bloqueado(v, -1));      // longe: gira
  }
  // --- quinas: objeto encostado na traseira direita impede o giro que o atingiria ---
  {
    ParamNav p;
    Varredura v = uniforme(2000);
    CONFERE(!giro_bloqueado(v, 1) && !giro_bloqueado(v, -1));
    obstaculo(v, 115, 120, 105);           // atrás, à direita, fora do chassi
    const bool d = giro_bloqueado(v, 1), e_ = giro_bloqueado(v, -1);
    CONFERE(d != e_);                      // só um sentido é bloqueado
    const Comando c = assistir(v, p, {0, d ? 1.0f : -1.0f});
    CONFERE(c.w == 0);
  }
  // --- padrão de campo: contorno do robô + pior erro do LiDAR ---
  {
    const ParamNav p;
    CONFERE(p.parar_mm == LIDAR_ERRO_MM && p.meia_largura_mm == CHASSI_MEIA_LARG_MM + LIDAR_ERRO_MM);
    static Nuvem nv;
    Varredura v = uniforme(3000);
    v.nuvem = &nv; nv.n = 1;
    nv.x[0] = 143; nv.y[0] = 0;                        // 14 mm à frente da borda: ainda anda
    CONFERE(assistir(v, p, {1, 0}).v > 0);
    nv.x[0] = 140;                                     // 11 mm: para
    CONFERE(assistir(v, p, {1, 0}).v == 0);
    nv.x[0] = 400; nv.y[0] = 90;                       // 2 mm além do corredor: passa
    CONFERE(distancia_livre(v, 0, p.meia_largura_mm) > 2000);
    nv.y[0] = 86;
    CONFERE(distancia_livre(v, 0, p.meia_largura_mm) < 300);
    // na ré o LiDAR não mede a menos de 100 mm: no limite (100 + erro) não há folga
    nv.x[0] = -113; nv.y[0] = 0; CONFERE(fabsf(distancia_livre(v, 180, p.meia_largura_mm) - (113 - LIDAR_ATE_TRAS_MM)) < 1);
    nv.x[0] = -112; CONFERE(distancia_livre(v, 180, p.meia_largura_mm) == 0);
    const LdPonto abaixo[1] = {{18000, 70, 200}};
    monta_nuvem(nv, abaixo, 1, LdAjuste());
    CONFERE(nv.n == 1 && nv.x[0] == -70);              // a distância medida não é empurrada para 100 mm
  }
  // --- vão sem retorno: longe é vazio, junto de leitura próxima é objeto colado ---
  {
    Varredura v = uniforme(2000);
    obstaculo(v, 155, 170, 0);                    // visto no robô real: bloqueava giro e ré
    CONFERE(!giro_bloqueado(v, 1) && !giro_bloqueado(v, -1));
    CONFERE(distancia_livre(v, 180, 88) > 1000);
    CONFERE(distancia_livre(v, 180, 88) <= LIVRE_MAXIMO_MM);
    obstaculo(v, 150, 150, 200);                  // uma borda perto: pode ser algo encostando
    CONFERE(giro_bloqueado(v, 1) && giro_bloqueado(v, -1));
    CONFERE(distancia_livre(v, 180, 88) == 0);
    v = uniforme(2000);
    obstaculo(v, 60, 160, 0);                     // vão grande demais para ser só vazio
    CONFERE(giro_bloqueado(v, 1));
    v = uniforme(2000);
    obstaculo(v, -10, 10, 0);                     // à frente, vazio com bordas longe não é obstáculo
    CONFERE(distancia_livre(v, 0, 88) > 1000);
  }
  // --- sem saída: procura o lado livre, abre espaço e só volta a seguir com folga ---
  {
    const ParamNav p;
    static Nuvem nv;
    const auto cena = [&](bool frente, bool quinas, bool tras) {
      nv.n = 0;
      const auto poe = [&](int x, int y) { nv.x[nv.n] = (int16_t)x; nv.y[nv.n] = (int16_t)y; nv.n++; };
      if (frente) for (int y = -60; y <= 60; y += 10) poe(137, y);       // 8 mm à frente
      if (quinas) for (int x = -30; x <= 60; x += 10) { poe(x, 92); poe(x, -92); }  // encostado nos lados
      if (tras) for (int y = -60; y <= 60; y += 10) poe(-112, y);      // no limite de medição
      Varredura v = uniforme(2000);
      v.nuvem = &nv;
      return v;
    };
    EstadoNav e;
    Varredura v = cena(true, true, false);
    CONFERE(giro_bloqueado(v, 1) && giro_bloqueado(v, -1));
    Comando c = navegar(v, p, e, 1000);
    CONFERE(c.v < 0 && c.w == 0 && e.fuga);                    // não cabe girar: recua
    v = uniforme(2000);                                        // parede a 30 cm: abriu, mas pouco
    nv.n = 0;
    for (int y = -60; y <= 60; y += 10) { nv.x[nv.n] = 430; nv.y[nv.n] = (int16_t)y; nv.n++; }
    v.nuvem = &nv;
    c = navegar(v, p, e, 1200);
    CONFERE(c.v < 0);                                          // completa o recuo mínimo
    c = navegar(v, p, e, 1000 + p.passo_ms + 100);
    CONFERE(c.v > 0 && !e.fuga);                               // com folga de verdade, segue
    e = EstadoNav();
    navegar(cena(true, true, false), p, e, 1000);
    c = navegar(cena(false, false, false), p, e, 1200);
    CONFERE(c.v > 0 && !e.fuga);                               // horizonte livre: segue na hora
    e = EstadoNav();
    c = navegar(cena(true, true, true), p, e, 1000);           // fechado de todos os lados
    CONFERE(c.v == 0 && c.w == 0 && e.preso);
    e = EstadoNav();
    c = navegar(cena(true, false, false), p, e, 1000);         // frente fechada, sem caber o giro: recua
    CONFERE(c.v < 0 && c.w == 0);
  }
  // --- distância de desvio: longe segue reto; perto contorna andando; muito perto gira ---
  {
    const ParamNav p;
    static Nuvem nv;
    const auto parede = [&](int x_mm) {       // obstáculo à frente e à esquerda, a x_mm do LiDAR
      nv.n = 0;
      for (int y = -300; y <= 20; y += 10) { nv.x[nv.n] = (int16_t)x_mm; nv.y[nv.n] = (int16_t)y; nv.n++; }
      Varredura v = uniforme(3000);
      v.nuvem = &nv;
      return v;
    };
    EstadoNav e;
    Comando c = navegar(parede(1500), p, e, 1000, 0.6f);        // visto no robô real: girava aqui
    CONFERE(c.v > 0.55f && c.w == 0);
    e = EstadoNav();
    c = navegar(parede((int)(LIDAR_ATE_FRENTE_MM + p.desviar_mm + 40)), p, e, 1000, 0.6f);
    CONFERE(c.v > 0.55f && c.w == 0);
    e = EstadoNav();
    c = navegar(parede(430), p, e, 1000, 0.6f);                 // 30 cm à frente: contorna andando
    CONFERE(c.v > 0.3f && c.w > 0);
    const float longe = c.w;
    e = EstadoNav();
    c = navegar(parede(300), p, e, 1000, 0.6f);                 // 17 cm: curva mais fechada
    CONFERE(c.v > 0 && c.w >= longe);
    e = EstadoNav();
    c = navegar(parede(210), p, e, 1000, 0.6f);                 // 8 cm: gira no eixo ou abre espaço
    CONFERE(c.v <= 0 && (c.w != 0 || c.v < 0));
  }
  // --- ao lado de uma parede: desvia em curva mesmo sem caber o giro no lugar ---
  {
    const ParamNav p;
    static Nuvem nv;
    nv.n = 0;
    // parede à direita, aproximando-se do corredor mais adiante (visto na simulação: ida e volta sem fim)
    for (int x = -40; x <= 700; x += 10) {
      nv.x[nv.n] = (int16_t)x; nv.y[nv.n] = (int16_t)(130 - x / 12); nv.n++;
    }
    Varredura v = uniforme(3000);
    v.nuvem = &nv;
    CONFERE(giro_bloqueado(v, -1) || giro_bloqueado(v, 1));
    CONFERE(!giro_bloqueado(v, -1, GIRO_EM_CURVA_GRAUS));
    EstadoNav e;
    const Comando c = navegar(v, p, e, 1000, 0.6f);
    CONFERE(c.v > 0 && c.w < 0);                       // anda e abre para a esquerda
  }
  // --- o que é do próprio robô, ou está ao lado dele, não o deixa "sem saída" ---
  {
    static Nuvem nv;
    LdAjuste a;
    // retornos dentro do contorno (menos 12 mm) saem; na faixa de erro e fora continuam
    const LdPonto p3[3] = {{9000, 40, 200}, {9000, 70, 200}, {0, 200, 200}};  // 40 e 70 mm à direita; 20 cm à frente
    monta_nuvem(nv, p3, 3, a);
    CONFERE(nv.n == 2 && nv.y[0] == 70 && nv.x[1] == 200);     // só o de 40 mm está dentro do robô
    const ParamNav p;
    Varredura v = uniforme(2000);
    v.nuvem = &nv;
    // visto no robô real: aglomerado junto ao canto traseiro direito, com 1,2 m livres à frente
    nv.n = 0;
    for (int x = -60; x <= -30; x += 5) { nv.x[nv.n] = (int16_t)x; nv.y[nv.n] = 82; nv.n++; }
    nv.x[nv.n] = 1330; nv.y[nv.n] = 0; nv.n++;
    CONFERE(distancia_livre(v, 0, p.meia_largura_mm) > 1000);
    EstadoNav e;
    e.fuga = true; e.fuga_desde = 0; e.sentido_giro = 1; e.girando_desde = 0;
    const Comando c = navegar(v, p, e, 60000, 0.6f);
    CONFERE(c.v > 0 && !e.preso && !e.fuga);                   // segue em frente em vez de ficar preso
  }
  // --- travado em algo que o LiDAR não vê: motor acionado e cenário parado ---
  {
    ParamNav p;
    const Varredura aberto = uniforme(2000);
    EstadoNav e;
    Comando c = navegar(aberto, p, e, 1000, 0.6f);
    CONFERE(c.v > 0);
    for (uint32_t t = 1125; t < 1000 + p.travado_ms; t += 125) c = navegar(aberto, p, e, t, 0.6f);
    CONFERE(c.v > 0);                                               // ainda dentro do prazo
    uint32_t t = 1000 + p.travado_ms + 125;
    c = navegar(aberto, p, e, t, 0.6f);
    CONFERE(c.v == 0 && c.w == 0 && e.vigia.reagindo);              // para
    c = navegar(aberto, p, e, t + 125, 0.6f);
    CONFERE(c.v < 0 && c.w == 0);                                   // recua para se soltar
    c = navegar(aberto, p, e, t + p.reacao_ms + 250, 0.6f);
    CONFERE(c.v > 0 && !e.vigia.reagindo);                          // e segue tentando
    // insistindo parado: na terceira vez descansa os motores
    int paradas_longas = 0;
    uint32_t fim = t + 40000;
    for (t += p.reacao_ms + 375; t < fim && !e.vigia.descansando; t += 125) navegar(aberto, p, e, t, 0.6f);
    CONFERE(e.vigia.descansando);
    paradas_longas = navegar(aberto, p, e, t + p.descanso_ms / 2, 0.6f).v == 0;
    CONFERE(paradas_longas == 1);
    CONFERE(navegar(aberto, p, e, t + p.descanso_ms + 250, 0.6f).v > 0);   // volta sozinho, sem rearmar
    // nunca se soltando: depois dos descansos desiste, e só um novo armar libera
    e = EstadoNav();
    uint32_t k = 1000;
    for (; k < 200000 && !e.vigia.desistiu; k += 125) navegar(aberto, p, e, k, 0.6f);
    CONFERE(e.vigia.desistiu && e.vigia.descansos == p.descansos_max);
    CONFERE(k < 110000);                                            // menos de 2 min forçando
    CONFERE(navegar(aberto, p, e, k + 60000, 0.6f).v == 0);
    e = EstadoNav();
    CONFERE(navegar(aberto, p, e, k + 61000, 0.6f).v > 0);
    // laço da rede parado
    CONFERE(!laco_parado(7000, 0, REDE_PAUSA_MS));                  // ainda não começou
    CONFERE(!laco_parado(7000, 6999, REDE_PAUSA_MS));
    CONFERE(!laco_parado(7000, 7002, REDE_PAUSA_MS));               // batida mais nova que o relógio lido
    CONFERE(laco_parado(13001, 7001, REDE_PAUSA_MS));
    CONFERE(laco_parado(500, UINT32_MAX - 6000, REDE_PAUSA_MS));    // relógio dando a volta
    // cenário mudando: nunca dispara
    e = EstadoNav();
    bool disparou = false;
    for (uint32_t k = 0; k < 80; k++) {
      navegar(uniforme((uint16_t)(2000 - k * 15)), p, e, 1000 + k * 125, 0.6f);
      disparou = disparou || e.vigia.reagindo || e.vigia.descansando;
    }
    CONFERE(!disparou);
  }
  // --- subtensão: precisa persistir 3 s, e tem histerese ---
  {
    Bateria b;
    uint32_t t = 0;
    for (; t < 1000; t += 20) bateria_atualiza(b, 7800, 6400, t);
    CONFERE(!b.cortada);
    for (; t < 2000; t += 20) bateria_atualiza(b, 6000, 6400, t);
    CONFERE(!b.cortada);
    for (; t < 8000; t += 20) bateria_atualiza(b, 6000, 6400, t);
    CONFERE(b.cortada);
    for (; t < 12000; t += 20) bateria_atualiza(b, 6600, 6400, t);
    CONFERE(b.cortada);
    for (; t < 16000; t += 20) bateria_atualiza(b, 7600, 6400, t);
    CONFERE(!b.cortada);
    Bateria usb;
    for (t = 0; t < 8000; t += 20) bateria_atualiza(usb, 100, 6400, t);
    CONFERE(!usb.cortada);
  }
  // --- perda de comando, retorno do relógio e estado de saúde do LiDAR ---
  {
    // pausa sem desarmar: autônomo depende só da rede e do LiDAR; manual e assistido, do comando
    CONFERE(!deve_pausar(true, false, true, true, true, 7800));    // autônomo sem painel: segue
    CONFERE(deve_pausar(true, false, false, false, true, 7800));   // autônomo sem Wi-Fi: espera
    CONFERE(deve_pausar(true, false, true, false, false, 7800));   // autônomo sem LiDAR: espera
    CONFERE(deve_pausar(false, true, true, true, true, 7800));     // manual sem comando: espera
    CONFERE(!deve_pausar(false, true, true, false, false, 7800));  // manual não depende do LiDAR
    CONFERE(deve_pausar(false, false, true, false, false, 7800));  // assistido sem LiDAR: espera
    CONFERE(!deve_pausar(false, false, true, false, true, 5900));  // queda momentânea: segue
    CONFERE(deve_pausar(false, true, true, false, true, 8800));    // sobretensão: espera
    CONFERE(comando_expirou(1000, 0, 500));
    CONFERE(!comando_expirou(1499, 1000, 500));
    CONFERE(comando_expirou(1500, 1000, 500));
    CONFERE(!comando_expirou(20, UINT32_MAX - 100, 500));
    CONFERE(comando_expirou(500, UINT32_MAX - 100, 500));
    CONFERE(lidar_operante(1100, 1000, 600, 0, 0));
    CONFERE(!lidar_operante(1600, 1000, 600, 0, 0));
    CONFERE(!lidar_operante(1100, 1000, 600, 0x20, 0));
    CONFERE(!lidar_operante(1100, 1000, 600, 0, 1));
    CONFERE(!lidar_operante(1100, 1000, 600, 0, 2));
  }
  printf("%d verificacoes, %d falhas\n", total, falhas);
  return falhas ? EXIT_FAILURE : EXIT_SUCCESS;
}
