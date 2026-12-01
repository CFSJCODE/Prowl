// Simulação no PC do laço completo: bytes do LD14P -> parser -> varredura -> autônomo -> motores.
//   g++ -std=c++17 -Wall -Wextra -Werror -O2 tests/simulador.cpp -o sim && ./sim
// Modelo cinemático simples (sem derrapagem, inércia ou obstáculos fora do plano do LiDAR):
// serve para achar erro de lógica ou de convenção angular, não substitui teste na pista.
#include <cstdio>
#include <cstdlib>
#include <random>
#include <vector>
#include "../Firmwares/UGV_AMR/controle.h"
#include "../Firmwares/UGV_AMR/ld14p.h"

constexpr float PI_F = 3.14159265f;
constexpr float VEL_MAX_MM_S = 300;   // 96 rpm (planilha, 4,8 V) x roda de ~59 mm (desenho)
constexpr float BITOLA_MM = 120;      // suposição
constexpr float MEIO_COMPR = 87.5f, MEIA_LARG = 76.0f;  // Rocket Tank

struct Parede { float x1, y1, x2, y2; };

static void caixa(std::vector<Parede> &m, float x, float y, float l, float a) {
  m.push_back({x, y, x + l, y});
  m.push_back({x + l, y, x + l, y + a});
  m.push_back({x + l, y + a, x, y + a});
  m.push_back({x, y + a, x, y});
}

// Distância do ponto (x,y) até a parede ao longo da direção (dx,dy).
static float raio(const std::vector<Parede> &m, float x, float y, float dx, float dy) {
  float menor = 1e9f;
  for (const auto &p : m) {
    const float ex = p.x2 - p.x1, ey = p.y2 - p.y1, den = dx * ey - dy * ex;
    if (fabsf(den) < 1e-6f) continue;
    const float t = ((p.x1 - x) * ey - (p.y1 - y) * ex) / den;
    const float u = ((p.x1 - x) * dy - (p.y1 - y) * dx) / den;
    if (t > 0 && u >= 0 && u <= 1 && t < menor) menor = t;
  }
  return menor;
}

// Alguma parede entra no retângulo do robô?
static bool colide(const std::vector<Parede> &m, float x, float y, float rumo) {
  const float c = cosf(rumo), s = sinf(rumo);
  for (const auto &p : m) {
    for (int i = 0; i <= 200; i++) {
      const float px = p.x1 + (p.x2 - p.x1) * i / 200 - x, py = p.y1 + (p.y2 - p.y1) * i / 200 - y;
      const float frente = px * c + py * s, lado = -px * s + py * c;
      if (fabsf(frente) < MEIO_COMPR && fabsf(lado) < MEIA_LARG) return true;
    }
  }
  return false;
}

int main(int argc, char **argv) {
  const int rodadas = argc > 1 ? atoi(argv[1]) : 40;
  std::vector<Parede> mapa;
  caixa(mapa, 0, 0, 4000, 3000);        // sala 4 x 3 m
  caixa(mapa, 1200, 800, 300, 300);
  caixa(mapa, 2600, 1700, 500, 250);
  caixa(mapa, 2700, 500, 120, 120);
  caixa(mapa, 700, 2100, 60, 60);       // pé de mesa

  int colisoes = 0, presos = 0, feitas = 0;
  double percorrido = 0;
  for (int r = 0; r < rodadas; r++) {
    std::mt19937 gerador(r + 1);
    std::uniform_real_distribution<float> ux(300, 3700), uy(300, 2700), ur(-PI_F, PI_F);
    std::normal_distribution<float> ruido(1.0f, 0.01f);
    float x, y, rumo;
    do { x = ux(gerador); y = uy(gerador); rumo = ur(gerador); }
    while (colide(mapa, x, y, rumo) || colide(mapa, x, y, rumo + PI_F / 2));

    LdLeitor leitor; LdMontador montador; LdAjuste ajuste; Varredura v; LdPacote p{};
    ParamNav param; EstadoNav nav;
    float esq = 0, dir = 0, angulo = 0, acumulado = 0;
    uint32_t t_varredura = 0;
    bool bateu = false;
    feitas++;
    for (uint32_t t = 1; t < 120000 && !bateu; t++) {  // passo de 1 ms, 120 s
      acumulado += 4.0f;                                // 4000 medidas/s
      while (acumulado >= 12) {                         // um pacote
        acumulado -= 12;
        uint8_t b[47] = {0x54, 0x2C};
        auto u16 = [&](int i, int val) { b[i] = val & 255; b[i + 1] = (val >> 8) & 255; };
        const float passo = 360.0f * 6 / 4000;
        u16(2, 2160);
        u16(4, (int)(angulo * 100) % 36000);
        u16(42, (int)((angulo + 11 * passo) * 100) % 36000);
        for (int i = 0; i < 12; i++) {
          // Ângulo horário do sensor; no mapa (y para a direita do rumo) soma-se ao rumo.
          const float dirm = rumo + (angulo + i * passo) * PI_F / 180;
          float d = raio(mapa, x, y, cosf(dirm), sinf(dirm)) * ruido(gerador);
          if (d > 8000 || d < 100) d = 0;
          u16(6 + 3 * i, (int)d);
          b[8 + 3 * i] = 200;
        }
        angulo = fmodf(angulo + 12 * passo, 360.0f);
        b[46] = ld_crc8(b, 46);
        for (uint8_t byte : b)
          if (ld_alimenta(leitor, byte, p) && ld_monta(montador, p, ajuste, v)) t_varredura = t;
      }
      if (t % 20 == 0) {
        Comando c = {0, 0};
        if (t_varredura && t - t_varredura < 600) c = navegar(v, param, nav, t);
        float ae, ad;
        misturar(c.v, c.w, ae, ad);
        esq = rampa(esq, ae, 0.02f, 3, 8);
        dir = rampa(dir, ad, 0.02f, 3, 8);
      }
      const float vel = (esq + dir) * 0.5f * VEL_MAX_MM_S;
      rumo += (esq - dir) * VEL_MAX_MM_S / BITOLA_MM * 0.001f;
      x += vel * cosf(rumo) * 0.001f;
      y += vel * sinf(rumo) * 0.001f;
      percorrido += fabsf(vel) * 0.001f;
      if (t % 20 == 0 && colide(mapa, x, y, rumo)) { bateu = true; colisoes++; }
      if (nav.preso) { presos++; break; }
    }
  }
  printf("rodadas %d | colisoes %d | preso %d | distancia total %.0f m\n", feitas, colisoes, presos, percorrido / 1000);
  return colisoes ? EXIT_FAILURE : EXIT_SUCCESS;
}
