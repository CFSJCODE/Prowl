// Expõe ao simulador a mesma assistência do firmware (controle.h), para testar o navegador contra
// as travas reais antes de ir ao robô.
//   g++ -std=c++17 -O2 -shared -static -I../../Firmwares/UGV_AMR assistencia.cpp -o ../../build/mapeamento/assistencia.dll
#include "controle.h"

// x, y: pontos no robô (mm; x à frente, y à direita). saida: v e w depois da assistência (-1..1).
extern "C" __declspec(dllexport) void assistir_c(const float *x, const float *y, int n, float v, float w,
                                                 float parar_mm, float frear_mm, float *saida) {
  static Nuvem nuvem;
  Varredura s;
  nuvem.n = 0;
  for (int i = 0; i < n && nuvem.n < MAX_NUVEM; i++) {
    nuvem.x[nuvem.n] = (int16_t)lroundf(x[i]);
    nuvem.y[nuvem.n] = (int16_t)lroundf(y[i]);
    nuvem.n++;
    const float d = sqrtf(x[i] * x[i] + y[i] * y[i]);
    const int k = ((int)lroundf(atan2f(y[i], x[i]) / GRAUS_PARA_RAD / GRAUS_POR_SETOR) % NUM_SETORES + NUM_SETORES) % NUM_SETORES;
    if (!s.dist_mm[k] || d < s.dist_mm[k]) s.dist_mm[k] = (uint16_t)d;
  }
  s.nuvem = &nuvem;
  ParamNav p;
  p.parar_mm = parar_mm;
  p.frear_mm = frear_mm;
  const Comando c = assistir(s, p, {v, w});
  saida[0] = c.v;
  saida[1] = c.w;
}
