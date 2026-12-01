// Movimento e navegação reativa do Unmanned Ground Vehicle - Autonomous Mobile Robot (tração diferencial). C++ puro e testável no PC.
//
// Convenções: v = avanço (-1..1, positivo = frente); w = giro (-1..1, positivo = direita).
// Rumo em graus, positivo = direita (mesmo referencial de ld14p.h).
#pragma once
#include <math.h>
#include <stdint.h>
#include <string.h>
#include "ld14p.h"

constexpr float LIVRE_MAXIMO_MM = 3000.0f;
constexpr float LIVRE_PARCIAL_MM = 500.0f;  // teto quando há poucas leituras no rumo
constexpr float GRAUS_PARA_RAD = 0.01745329252f;
// Chassi Rocket Tank (180 x 152 mm). O eixo do LiDAR fica 39 mm atrás do centro (frente = voltímetro),
// cota do modelo 3D. Os giros no lugar de 30/11 mostram o LiDAR atrás do eixo de giro, mas só ~16 mm, e
// ~33 mm à esquerda dele: o eixo real de giro das esteiras não coincide com o centro do chassi.
constexpr float CHASSI_MEIO_COMPR_MM = 90.0f;
constexpr float CHASSI_MEIA_LARG_MM = 76.0f;
// Folga de segurança (pedido de 30/11): só o contorno do robô mais o pior erro do LiDAR perto dele.
// LD14P, alvo preto (4 %): +-7 mm até 0,5 m e +-12 mm de 0,5 a 1 m (tabela da Waveshare para o D200).
// Não cobre o que o robô anda entre uma volta e outra nem o erro do ângulo de montagem.
constexpr float LIDAR_ERRO_MM = 12.0f;
constexpr float CHASSI_FOLGA_MM = LIDAR_ERRO_MM;
// Abaixo disto o LD14P não mede: um retorno aqui pode estar mais perto do que diz.
constexpr float LIDAR_ALCANCE_MIN_MM = 100.0f;
constexpr float CENTRO_A_FRENTE_DO_LIDAR_MM = 39.0f;
constexpr float LIDAR_ATE_FRENTE_MM = CHASSI_MEIO_COMPR_MM + CENTRO_A_FRENTE_DO_LIDAR_MM;  // 129
constexpr float LIDAR_ATE_TRAS_MM = CHASSI_MEIO_COMPR_MM - CENTRO_A_FRENTE_DO_LIDAR_MM;    // 51
// Eixo de giro medido, em relação ao LiDAR (x à frente, y à direita). A checagem de giro vale para ele
// e para o centro do chassi: com a patinação das esteiras, o eixo real fica entre os dois.
constexpr float EIXO_MEDIDO_X_MM = 16.0f;
constexpr float EIXO_MEDIDO_Y_MM = 33.0f;

// Pontos da última volta no referencial do robô: x para a frente, y para a direita, origem no LiDAR.
constexpr uint16_t MAX_NUVEM = 2400;  // 2000 por volta a 2 Hz + 20% de margem
struct Nuvem {
  uint16_t n = 0;
  int16_t x[MAX_NUVEM], y[MAX_NUVEM];
};

// Contorno do robô visto do LiDAR, encolhido do pior erro de medição (x à frente, y à direita).
inline bool dentro_da_carcaca(float x, float y) {
  return x > -LIDAR_ATE_TRAS_MM + LIDAR_ERRO_MM && x < LIDAR_ATE_FRENTE_MM - LIDAR_ERRO_MM &&
         fabsf(y) < CHASSI_MEIA_LARG_MM - LIDAR_ERRO_MM;
}

// Monta a nuvem a partir dos pontos de uma volta (ângulo já compensado, referencial do sensor).
// Um ponto sozinho a mais de ISOLADO_A_PARTIR_MM, sem vizinho de distância parecida, é descartado
// como leitura espúria (borda de objeto, reflexo). Perto do robô, qualquer ponto conta.
constexpr uint16_t ISOLADO_A_PARTIR_MM = 300;
template <typename P>
inline void monta_nuvem(Nuvem &nv, const P *p, uint16_t n, const LdAjuste &a) {
  const auto vale = [&](uint16_t i) {
    return p[i].dist_mm != 0 && p[i].dist_mm <= a.dist_max_mm && p[i].intensidade >= a.intensidade_min;
  };
  nv.n = 0;
  for (uint16_t i = 0; i < n && nv.n < MAX_NUVEM; i++) {
    if (!vale(i)) continue;
    const uint16_t d = p[i].dist_mm;
    if (d > ISOLADO_A_PARTIR_MM) {
      const int folga = d / 20 > 40 ? d / 20 : 40;
      bool vizinho = false;
      for (int k = -2; k <= 2 && !vizinho; k++) {
        const int j = ((int)i + k + n) % n;
        vizinho = k != 0 && vale((uint16_t)j) && abs((int)p[j].dist_mm - (int)d) <= folga;
      }
      if (!vizinho) continue;
    }
    const float g = (a.invertido ? 36000 - p[i].angulo_cdeg : p[i].angulo_cdeg) * 0.01f + a.offset_graus;
    // retorno bem dentro do contorno do robô (menos o erro do LiDAR) é do próprio robô: nada de fora cabe ali
    {
      const float x = d * cosf(g * 0.01745329252f), y = d * sinf(g * 0.01745329252f);
      if (dentro_da_carcaca(x, y)) continue;
    }
    // a distância medida vale mesmo abaixo do mínimo: empurrá-la para 100 mm afastaria o obstáculo
    nv.x[nv.n] = (int16_t)lroundf(d * cosf(g * 0.01745329252f));
    nv.y[nv.n] = (int16_t)lroundf(d * sinf(g * 0.01745329252f));
    nv.n++;
  }
}

// Distância do LiDAR até a borda do robô na direção `rumo` (graus, positivo = direita).
inline float borda_mm(float rumo) {
  const float c = cosf(rumo * 0.01745329252f), s = sinf(rumo * 0.01745329252f);
  return (c >= 0 ? LIDAR_ATE_FRENTE_MM * c : -LIDAR_ATE_TRAS_MM * c) + CHASSI_MEIA_LARG_MM * fabsf(s);
}

struct ParamNav {
  float meia_largura_mm = CHASSI_MEIA_LARG_MM + LIDAR_ERRO_MM;  // 88
  float parar_mm = LIDAR_ERRO_MM;  // folga à frente da borda do robô
  float frear_mm = 150;            // só reduz a velocidade; a parada continua em parar_mm
  // Autônomo: o que está além disto não muda o rumo. Calibrado com as corridas de 30/11 a 60 %:
  // 113 mm/s e curvas de 8 a 18 graus/s pedem cerca de 3 s (340 mm) para desviar 45 graus.
  float desviar_mm = 450;
  // Para escolher o rumo, prefere um corredor um pouco mais largo que o do contorno: longe das paredes
  // ainda cabe girar. Parar, passar e declarar "preso" continuam valendo pelo contorno + erro.
  float conforto_mm = 28;
  float vel_auto = 1.0f;
  float vel_giro = 1.0f;
  uint32_t preso_apos_ms = 6000;
  float retomar_mm = 2 * LIDAR_ERRO_MM;  // folga extra para voltar a avançar: a oscilação de +-12 mm
  uint32_t espera_preso_ms = 1000;  // sem nenhum movimento seguro: espera e tenta de novo, sem desarmar
  float saida_mm = 250;             // saindo de um aperto, só volta a avançar com esta folga à frente
  uint32_t fuga_max_ms = 15000;     // manobra de saída que passa disto recomeça pelo outro lado
  uint32_t passo_ms = 700;          // duração mínima de cada recuo ou avanço da manobra
  uint32_t travado_ms = 3500;       // motor acionado sem o cenário mudar nesta janela: travado (0 desliga)
  uint32_t reacao_ms = 1200;        // recuo (ou avanço) para se soltar
  uint32_t descanso_ms = 10000;     // na terceira travada seguida, motores parados antes de tentar de novo
  int descansos_max = 3;            // travou de novo depois disto: desiste (o firmware desarma)
  uint32_t esquece_ms = 30000;      // sem travar por este tempo, a contagem recomeça
};

// Sem odometria, "estou andando?" só se responde pelo cenário: com motor acionado, o LiDAR tem de ver
// mudança. Em 01/12 o robô ficou forçando contra o pé de uma cadeira.
struct Vigia {
  uint16_t visto[NUM_SETORES] = {0};  // cenário da última vez que mudou
  uint32_t desde = 0;
  bool acionado = false;              // o último comando movia o robô
  float ultimo_v = 0, ultimo_w = 0;
  int vezes = 0;                      // travadas seguidas
  uint32_t ultima = 0;
  uint32_t reacao_desde = 0, descanso_desde = 0;
  bool reagindo = false, descansando = false;
  int descansos = 0;
  bool desistiu = false;              // não se soltou nem depois dos descansos: desarmar
};

// Mudou: pelo menos 35 % dos setores com leitura nas duas voltas andaram mais de 30 mm (ou 2 %).
// Calibrado nas gravações de 30/11 e 01/12: parado, a mediana fica em 6 %; andando, em 90 % ou mais.
inline bool cena_mudou(const Varredura &s, const uint16_t *antes) {
  int comparados = 0, diferentes = 0;
  for (int i = 0; i < NUM_SETORES; i++) {
    if (!s.dist_mm[i] || !antes[i]) continue;
    comparados++;
    const int menor = s.dist_mm[i] < antes[i] ? s.dist_mm[i] : antes[i];
    const int limiar = menor / 50 > 30 ? menor / 50 : 30;
    if (abs((int)s.dist_mm[i] - (int)antes[i]) > limiar) diferentes++;
  }
  return comparados < NUM_SETORES / 4 || diferentes * 20 >= comparados * 7;
}

struct EstadoNav {
  int sentido_giro = 0;       // -1 esquerda, +1 direita, 0 livre
  uint32_t girando_desde = 0;
  bool preso = false;
  uint32_t preso_desde = 0;
  float rumo_anterior = 0;    // histerese: evita alternar entre dois vãos parecidos
  bool fuga = false;          // manobrando para sair de um aperto
  uint32_t fuga_desde = 0;
  int passo = 0;              // recuo (-1) ou avanço (+1) em andamento
  uint32_t passo_desde = 0;
  int trocas = 0;             // inversões do sentido de giro na manobra
  int proximo_sentido = 0;    // depois de uma manobra sem sucesso, tenta o outro lado
  float curva = 0;            // giro aplicado andando, suavizado entre voltas
  Vigia vigia;                // travado em algo que o LiDAR não vê
};

struct Comando {
  float v;
  float w;
};

inline float limita(float x, float a, float b) { return x < a ? a : (x > b ? b : x); }

// Mistura diferencial, preservando a proporção quando satura.
inline void misturar(float v, float w, float &esq, float &dir) {
  esq = v + w;
  dir = v - w;
  const float m = fmaxf(fabsf(esq), fabsf(dir));
  if (m > 1.0f) { esq /= m; dir /= m; }
}

// Limitador de variação. Inversão de sentido sempre passa por zero.
inline float rampa(float atual, float alvo, float dt_s, float acel_por_s, float freio_por_s) {
  if (atual * alvo < 0) alvo = 0;
  const bool acelerando = fabsf(alvo) > fabsf(atual);
  const float passo = (acelerando ? acel_por_s : freio_por_s) * dt_s;
  return atual + limita(alvo - atual, -passo, passo);
}

// Duty (0..duty_max) para aplicar uma tensão média ao motor, compensando a bateria.
// |cmd| = 1 aplica vmax_mv (teto contínuo, não a tensão crua da bateria: ver docs/eletrica
// sobre o limite de corrente contínua do DRV8837/motor). Qualquer comando não nulo começa em
// vmin_mv (zona morta). Perto do piso de tensão, só o excedente acima de vmin_mv cai de forma
// gradual (ver FATOR_PISO_INICIO_MV/FATOR_PISO_FIM_MV): reduzir também o vmin_mv reabria a zona
// morta sempre que a bateria cedia sob carga. `partida` aplica a bateria inteira (impulso curto).
constexpr uint32_t FATOR_PISO_FIM_MV = 6000;     // mesmo piso de duty_motor/corte_mv: 0% daqui pra baixo
constexpr uint32_t FATOR_PISO_INICIO_MV = 7000;  // 100% do fator a partir daqui (mínimo nominal da Vespa)
// Só o comando exatamente zero para o robô. Qualquer coisa acima disso (mesmo 1%) já aplica
// vmin_mv e escala até vmax_mv: nao ha faixa "morta" entre 0 e vmin_mv que ignore o comando.
constexpr float COMANDO_ZERO = 1e-4f;
inline uint32_t duty_motor(float cmd, uint32_t vbat_mv, uint32_t vmax_mv, uint32_t vmin_mv, uint32_t duty_max,
                           bool partida = false) {
  const float a = fminf(fabsf(cmd), 1.0f);
  if (a < COMANDO_ZERO) return 0;
  if (vbat_mv <= FATOR_PISO_FIM_MV || vbat_mv > 8700) return 0;  // 8700: teto de sobretensão ajustado para um 2S real (~8,4 V cheio + folga)
  if (partida) return duty_max;
  if (vmin_mv > vmax_mv) vmin_mv = vmax_mv;
  const float fator_piso = limita(((float)vbat_mv - (float)FATOR_PISO_FIM_MV) /
                                   (float)(FATOR_PISO_INICIO_MV - FATOR_PISO_FIM_MV), 0.0f, 1.0f);
  const float tensao = vmin_mv + a * (float)(vmax_mv - vmin_mv) * fator_piso;
  return (uint32_t)(limita(tensao / (float)vbat_mv, 0.0f, 1.0f) * duty_max);
}

// Valores de PWM dos dois pinos de uma ponte DRV8837 (datasheet TI, tabela 7-1: 00 solto, 10 e 01
// acionam, 11 freia).
//  freio = false: um pino pulsa e o outro fica baixo. Entre os pulsos o motor fica solto, a corrente
//    cai pelos diodos e a tensão efetiva fica abaixo de duty x bateria.
//  freio = true: o pino do sentido fica alto e o outro pulsa invertido. Entre os pulsos a ponte freia,
//    a corrente continua circulando e a tensão média acompanha duty x bateria.
// duty = 0 sempre deixa os dois pinos baixos (parado, solto).
struct DutyPonte {
  uint32_t frente;
  uint32_t tras;
};
inline DutyPonte duty_ponte(uint32_t duty, bool para_frente, bool freio, uint32_t duty_max) {
  if (duty == 0) return {0, 0};
  if (duty > duty_max) duty = duty_max;
  const uint32_t ativo = freio ? duty_max : duty;
  const uint32_t outro = freio ? duty_max - duty : 0;
  return para_frente ? DutyPonte{ativo, outro} : DutyPonte{outro, ativo};
}

// Tensão de um lado. O piso vmin_mv vale para o lado mais rápido (`maior`); o outro recebe a mesma
// proporção da tensão, mesmo abaixo do piso. Sem isso, numa curva as duas tensões ficam quase iguais
// e o robô segue reto (medido em 30/11: W+A com 50 % girou 0,1 grau).
inline uint32_t duty_lado(float cmd, float maior, uint32_t vbat_mv, uint32_t vmax_mv, uint32_t vmin_mv,
                          uint32_t duty_max, bool partida = false) {
  const float a = fminf(fabsf(cmd), 1.0f);
  if (a < COMANDO_ZERO) return 0;
  const float m = fminf(fmaxf(fabsf(maior), a), 1.0f);
  return (uint32_t)(duty_motor(m, vbat_mv, vmax_mv, vmin_mv, duty_max, partida) * (a / m) + 0.5f);
}

// Impulso de partida: ao sair do repouso ou inverter o sentido, o lado recebe a bateria inteira por
// `duracao_ms`, para vencer o atrito parado mesmo com 1 % de potência. No máximo um impulso por lado
// a cada PARTIDA_INTERVALO_MS, para um comando que oscila não manter o motor na tensão cheia.
constexpr uint32_t PARTIDA_INTERVALO_MS = 300;
struct Partida {
  int sentido = 0;
  uint32_t inicio = 0;
  bool houve = false;
  bool ativa = false;
};
inline bool partida_ativa(Partida &p, float cmd, uint32_t agora_ms, uint32_t duracao_ms) {
  const int s = fabsf(cmd) < COMANDO_ZERO ? 0 : (cmd > 0 ? 1 : -1);
  if (s != p.sentido) {
    p.sentido = s;
    p.ativa = s != 0 && duracao_ms > 0 && (!p.houve || (uint32_t)(agora_ms - p.inicio) >= PARTIDA_INTERVALO_MS);
    if (p.ativa) { p.inicio = agora_ms; p.houve = true; }
  }
  if (p.ativa && (s == 0 || (uint32_t)(agora_ms - p.inicio) >= duracao_ms)) p.ativa = false;
  return p.ativa;
}

// Mistura do comando do operador (manual e assistido).
//  - só w: gira no próprio eixo, esteiras em sentidos opostos;
//  - só v: as duas iguais;
//  - v e w (W+A, S+D...): curva. A esteira do lado pedido perde a fração `curva` da velocidade da
//    outra, tanto na frente quanto na ré, então o robô sempre se desloca para o lado da tecla.
inline void misturar_manual(float v, float w, float curva, float &esq, float &dir) {
  v = limita(v, -1, 1);
  w = limita(w, -1, 1);
  if (fabsf(v) < COMANDO_ZERO) { misturar(0, w, esq, dir); return; }
  const float dentro = v * (1.0f - limita(curva, 0, 1) * fminf(fabsf(w) / fabsf(v), 1.0f));
  esq = w < 0 ? dentro : v;
  dir = w > 0 ? dentro : v;
}

// Fração de setores com leitura dentro de rumo ± abertura.
inline float cobertura(const Varredura &s, float rumo, float abertura) {
  int total = 0, com = 0;
  for (int i = 0; i < NUM_SETORES; i++) {
    float a = ld_rumo(i) - rumo;
    while (a > 180) a -= 360;
    while (a < -180) a += 360;
    if (fabsf(a) > abertura) continue;
    total++;
    if (s.dist_mm[i]) com++;
  }
  return total ? (float)com / total : 0.0f;
}

// Setor sem retorno pode ser objeto colado (abaixo do alcance do sensor) ou só vazio, vidro ou
// superfície escura. Conta como colado quando o vão tem 15 graus ou mais e uma das bordas dele está
// perto (um objeto que se aproxima deixa leituras próximas ao lado do vão), ou quando passa de 90 graus.
// Fora isso o caminho vale só até a borda mais próxima do vão (ver distancia_livre).
// Em 30/11, três setores vazios com paredes a mais de 1 m bloqueavam giro e ré no robô real.
// Limite: um objeto fino a menos de 100 mm, sem nada perto ao lado, não é percebido.
constexpr uint16_t CEGO_BORDA_MM = 300;
constexpr int CEGO_VAO_MIN = 3, CEGO_VAO_MAX = 18;  // setores de 5 graus
inline uint16_t borda_do_vao(const Varredura &s, int i) {  // menor leitura ao lado do vão que contém i
  uint16_t menor = 0;
  for (int sentido = -1; sentido <= 1; sentido += 2) {
    for (int k = 1; k <= NUM_SETORES; k++) {
      const uint16_t d = s.dist_mm[((i + sentido * k) % NUM_SETORES + NUM_SETORES) % NUM_SETORES];
      if (!d) continue;
      if (!menor || d < menor) menor = d;
      break;
    }
  }
  return menor;
}
inline bool vao_cego(const Varredura &s, int i) {
  i = (i % NUM_SETORES + NUM_SETORES) % NUM_SETORES;
  if (s.dist_mm[i]) return false;
  int antes = 1, depois = 1;
  while (antes <= NUM_SETORES && !s.dist_mm[(i - antes + 2 * NUM_SETORES) % NUM_SETORES]) antes++;
  if (antes > NUM_SETORES) return true;  // volta inteira vazia
  while (!s.dist_mm[(i + depois) % NUM_SETORES]) depois++;
  const int largura = antes + depois - 1;
  if (largura < CEGO_VAO_MIN) return false;
  if (largura > CEGO_VAO_MAX) return true;
  return s.dist_mm[(i - antes + 2 * NUM_SETORES) % NUM_SETORES] < CEGO_BORDA_MM ||
         s.dist_mm[(i + depois) % NUM_SETORES] < CEGO_BORDA_MM;
}

// Distância livre ao longo de um corredor com a largura do robô na direção `rumo`.
// Setor sem leitura NÃO é tratado como livre: poucas leituras limitam ou bloqueiam.
inline float distancia_livre(const Varredura &s, float rumo, float meia_largura_mm) {
  // 15 graus sem retorno dentro de rumo +/-25 graus: se o vão é cego (ver vao_cego), bloqueia; se é
  // só vazio (porta, fundo longe, superfície que não devolve eco), vale até a borda mais próxima dele.
  // Marcar zero fazia o robô ir e voltar num canto sem nada a menos de 33 cm (corrida de 01/12).
  const float borda = borda_mm(rumo);
  const int centro = (int)lroundf(rumo / GRAUS_POR_SETOR);
  float livre = LIVRE_MAXIMO_MM;
  for (int k = -5, vazios = 0; k <= 5; k++) {
    const int i = ((centro + k) % NUM_SETORES + NUM_SETORES) % NUM_SETORES;
    vazios = s.dist_mm[i] == 0 ? vazios + 1 : 0;
    if (vazios < CEGO_VAO_MIN) continue;
    if (vao_cego(s, i)) return 0;
    livre = fminf(livre, fmaxf(borda_do_vao(s, i) - borda, 0.0f));
  }
  const float c_r = cosf(rumo * GRAUS_PARA_RAD), s_r = sinf(rumo * GRAUS_PARA_RAD);
  // `frente` e `lado` são medidos no eixo do rumo pedido; o resultado é a folga depois da borda.
  const auto considera = [&](float frente, float lado) {
    if (frente <= 0 || fabsf(lado) >= meia_largura_mm) return;
    // para a frente e para trás, o que está ao lado do corpo (antes da borda) fica para trás ao andar:
    // contar isso como obstáculo prendia o robô com mais de 1 m livre (gravação de 01/12)
    // (só com a nuvem completa, que já descartou o que é do próprio robô)
    if (s.nuvem && fabsf(s_r) < 0.01f && frente < borda - LIDAR_ERRO_MM) return;
    // ao lado do corpo, fora da largura do robô: não está no caminho
    if (frente < borda && fabsf(lado) > CHASSI_MEIA_LARG_MM + CHASSI_FOLGA_MM) return;
    // no limite de medição do sensor (importa na ré, onde a borda fica a 51 mm dele): sem folga
    const float cego = LIDAR_ALCANCE_MIN_MM + LIDAR_ERRO_MM;
    const bool colado = frente * frente + lado * lado <= cego * cego;
    livre = fminf(livre, colado ? 0.0f : fmaxf(frente - borda, 0.0f));
  };
  if (s.nuvem) {
    for (uint16_t i = 0; i < s.nuvem->n; i++) {
      const float x = s.nuvem->x[i], y = s.nuvem->y[i];
      considera(x * c_r + y * s_r, y * c_r - x * s_r);
    }
  } else {
    for (int i = 0; i < NUM_SETORES; i++) {
      if (!s.dist_mm[i]) continue;
      const float a = (ld_rumo(i) - rumo) * GRAUS_PARA_RAD;
      considera(s.dist_mm[i] * cosf(a), s.dist_mm[i] * sinf(a));
    }
  }
  const float c = cobertura(s, rumo, 30);
  if (c < 0.25f) return 0;
  if (c < 0.6f) livre = fminf(livre, LIVRE_PARCIAL_MM);
  return livre;
}

inline float fator_velocidade(float livre, const ParamNav &p) {
  if (livre <= p.parar_mm) return 0;
  if (p.frear_mm <= p.parar_mm) return 1;
  return limita((livre - p.parar_mm) / (p.frear_mm - p.parar_mm), 0, 1);
}

constexpr int GIRO_NO_EIXO_GRAUS = 50;  // quanto de giro no lugar precisa caber
constexpr int GIRO_EM_CURVA_GRAUS = 10;  // andando, a esquina só varre um pouco antes da próxima leitura

// Girar no sentido dado (+1 direita) faria uma quina bater em algo próximo?
// Gira cada ponto próximo em torno do centro do chassi (não do LiDAR) e vê se ele penetra mais.
inline bool giro_bloqueado(const Varredura &s, int sentido, int ate_graus = GIRO_NO_EIXO_GRAUS) {
  // Objeto colado não devolve leitura: um vão cego (ver vao_cego) impede o giro.
  for (int i = 0; i < NUM_SETORES; i++)
    if (vao_cego(s, i)) return true;
  const float lx = CHASSI_MEIO_COMPR_MM + CHASSI_FOLGA_MM, ly = CHASSI_MEIA_LARG_MM + CHASSI_FOLGA_MM;
  const int total = s.nuvem ? s.nuvem->n : NUM_SETORES;
  // eixos de giro possíveis, relativos ao centro do chassi: o próprio centro e o medido
  const float eixo_x[2] = {0, EIXO_MEDIDO_X_MM - CENTRO_A_FRENTE_DO_LIDAR_MM};
  const float eixo_y[2] = {0, EIXO_MEDIDO_Y_MM};
  for (int k = 0; k < 2; k++) {
    // um ponto além disto não alcança o chassi girando em torno deste eixo
    const float alcance = sqrtf(lx * lx + ly * ly) + 2 * sqrtf(eixo_x[k] * eixo_x[k] + eixo_y[k] * eixo_y[k]);
    for (int i = 0; i < total; i++) {
      float x, y;
      if (s.nuvem) {
        x = s.nuvem->x[i];
        y = s.nuvem->y[i];
      } else {
        if (!s.dist_mm[i]) continue;
        x = s.dist_mm[i] * cosf(ld_rumo(i) * GRAUS_PARA_RAD);
        y = s.dist_mm[i] * sinf(ld_rumo(i) * GRAUS_PARA_RAD);
      }
      x -= CENTRO_A_FRENTE_DO_LIDAR_MM;
      if (x * x + y * y > alcance * alcance) continue;
      const float rx = x - eixo_x[k], ry = y - eixo_y[k];
      float inicial = 0;
      for (int giro = 0; giro <= ate_graus; giro += 5) {
        const float c = cosf(sentido * giro * GRAUS_PARA_RAD), sn = sinf(sentido * giro * GRAUS_PARA_RAD);
        const float px = eixo_x[k] + rx * c + ry * sn, py = eixo_y[k] + ry * c - rx * sn;
        const float dentro = fminf(lx - fabsf(px), ly - fabsf(py));
        if (giro == 0) inicial = fmaxf(dentro, 0);
        else if (dentro > inicial + 1) return true;
      }
    }
  }
  return false;
}

// Teleoperação assistida: o operador dirige; o LiDAR reduz e bloqueia o avanço ou a ré.
inline Comando assistir(const Varredura &s, const ParamNav &p, Comando c) {
  // Na ré com tecla lateral o robô se desloca para o lado pedido, girando no sentido oposto.
  const float rotacao = c.v < 0 ? -c.w : c.w;
  if (c.w != 0 && giro_bloqueado(s, rotacao > 0 ? 1 : -1)) c.w = 0;
  if (c.v == 0) return c;
  const float base = c.v > 0 ? 0.0f : 180.0f;
  const float desvio = (c.v > 0 ? 30.0f : -30.0f) * c.w;
  const float livre = fminf(distancia_livre(s, base, p.meia_largura_mm),
                            distancia_livre(s, base + desvio, p.meia_largura_mm));
  const float f = fator_velocidade(livre, p);
  c.v *= f;
  c.w *= f;  // a curva freia inteira; sem isso, um W+A bloqueado viraria giro no lugar
  return c;
}

// Direção (graus, positivo = direita, qualquer lado) com mais espaço para o corpo do robô, contando só
// lados que o LiDAR está medindo (3/4 dos setores com retorno).
inline float rumo_mais_livre(const Varredura &s, float meia_largura_mm) {
  float melhor_nota = -1e9f, melhor = 0;
  for (int h = -180; h < 180; h += 15) {
    if (cobertura(s, (float)h, 30) < 0.75f) continue;
    const float nota = fminf(distancia_livre(s, (float)h, meia_largura_mm), 2000.0f) - fabsf((float)h);
    if (nota > melhor_nota) { melhor_nota = nota; melhor = (float)h; }
  }
  return melhor;
}

// Soma do espaço de cada lado: desempata o sentido do giro.
inline int lado_mais_livre(const Varredura &s, float meia_largura_mm) {
  float dir = 0, esq = 0;
  for (int h = 45; h <= 165; h += 15) {
    dir += distancia_livre(s, (float)h, meia_largura_mm);
    esq += distancia_livre(s, (float)-h, meia_largura_mm);
  }
  return dir >= esq ? 1 : -1;
}

// Autônomo reativo ("siga o vão"): sem odometria não há mapa global, só a volta atual.
// Sem saída à frente, gira para o lado livre; se isso não bastar, manobra: escolhe o lado com mais
// espaço medido, recua ou avança o necessário para caber o giro e só volta a seguir com folga real.
// Todo movimento é conferido a cada volta. Só fica parado quando nenhum é seguro, e tenta de novo.
// `v_max` (0..1) é o teto de potência vindo do slider; substitui vel_auto como limite de velocidade.
inline Comando decidir(const Varredura &s, const ParamNav &p, EstadoNav &e, uint32_t agora_ms, float v_max) {
  if (e.preso) {
    if ((uint32_t)(agora_ms - e.preso_desde) < p.espera_preso_ms) return {0, 0};
    const int outro = e.proximo_sentido;
    const Vigia vigia = e.vigia;
    e = EstadoNav();  // o obstáculo pode ter saído: avalia tudo de novo
    e.proximo_sentido = outro;
    e.vigia = vigia;
  }
  const auto desistir = [&]() -> Comando {
    e.preso = true;
    e.preso_desde = agora_ms;
    e.proximo_sentido = -e.sentido_giro;
    return {0, 0};
  };
  // Todo rumo com desviar_mm livres vale o mesmo: o robô segue reto enquanto couber e, se precisar
  // sair, escolhe o menor desvio. Comparar distâncias de metros fazia girar com 1,5 m livres à frente.
  const float horizonte = fmaxf(p.desviar_mm, p.frear_mm);
  float melhor_nota = -1e9f, melhor_rumo = 0, melhor_livre = 0;
  for (int h = -90; h <= 90; h += 15) {
    const float livre = distancia_livre(s, (float)h, p.meia_largura_mm);
    const float folgado = distancia_livre(s, (float)h, p.meia_largura_mm + p.conforto_mm);
    const float nota = 0.1f * fminf(livre, horizonte) + 0.9f * fminf(folgado, horizonte) - 2.0f * fabsf((float)h) -
                       1.0f * fabsf((float)h - e.rumo_anterior);
    if (nota > melhor_nota) { melhor_nota = nota; melhor_rumo = (float)h; melhor_livre = livre; }
  }
  const float frente = distancia_livre(s, 0, p.meia_largura_mm);
  e.rumo_anterior = melhor_rumo;
  // com o horizonte inteiro livre à frente não há do que estar preso
  const bool aberto = frente >= horizonte;
  if (e.fuga && !aberto && agora_ms - e.fuga_desde > p.fuga_max_ms) return desistir();

  // Histerese: para de avançar em parar_mm, mas depois de começar a girar só volta a avançar com folga
  // maior; sem isso, 5 mm de ruído alternam entre avançar e girar a cada volta. Passada metade do prazo
  // de "preso", a folga extra deixa de valer para não girar sem fim num lugar apertado.
  const bool exige_folga = e.sentido_giro != 0 && agora_ms - e.girando_desde <= p.preso_apos_ms / 2;
  // depois de girar, só volta a andar com folga até frear_mm: menos que isso liga e desliga a cada volta
  float libera = exige_folga ? fmaxf(p.parar_mm + p.retomar_mm, p.frear_mm) : p.parar_mm;
  // saindo de um aperto, avançar 3 cm de volta para o mesmo canto não serve
  if (e.fuga && agora_ms - e.fuga_desde <= p.fuga_max_ms / 2) libera = fmaxf(libera, p.saida_mm);

  // Um recuo ou avanço começado dura o mínimo para abrir espaço, enquanto continuar seguro.
  if (e.passo != 0 && !aberto) {
    const float adiante = e.passo > 0 ? frente : distancia_livre(s, 180, p.meia_largura_mm);
    if (agora_ms - e.passo_desde < p.passo_ms && adiante > p.parar_mm) return {e.passo * 0.4f * v_max, 0};
  }

  // Longe do obstáculo o robô desvia andando, mesmo para um rumo bem de lado. Perto (frear_mm), já
  // girando ou saindo de um aperto, só avança quando o rumo bom está quase à frente.
  const bool perto = frente < p.frear_mm || e.sentido_giro != 0 || e.fuga;
  const bool caminho_a_frente =
      aberto || (frente > libera && melhor_livre > libera && (!perto || fabsf(melhor_rumo) <= 30));
  if (caminho_a_frente) {
    e.sentido_giro = 0;
    e.fuga = false;
    e.passo = e.trocas = e.proximo_sentido = 0;
    const float f = fator_velocidade(frente, p);
    // a curva aperta conforme o obstáculo chega perto: metade em desviar_mm, inteira em frear_mm
    const float junto = distancia_livre(s, 0, p.meia_largura_mm + p.conforto_mm);
    const float urgencia = limita((horizonte - junto) / fmaxf(horizonte - p.frear_mm, 1.0f), 0, 1);
    float w = limita(melhor_rumo / 45.0f, -1, 1) * p.vel_giro * v_max * (0.5f + 0.5f * urgencia);
    // exigir o giro inteiro aqui impedia desviar de uma parede ao lado: ia reto, recuava e repetia
    // a curva muda aos poucos: saltos de uma volta para outra viram trancos nas esteiras
    const float passo_w = 0.4f * p.vel_giro * v_max;
    w = limita(w, e.curva - passo_w, e.curva + passo_w);
    if (w != 0 && giro_bloqueado(s, w > 0 ? 1 : -1, GIRO_EM_CURVA_GRAUS)) w = 0;  // segue reto até livrar
    e.curva = w;
    return {limita(v_max * (0.4f + 0.6f * f), 0.0f, v_max), w};
  }

  // Gira no próprio eixo. O sentido fica travado até abrir caminho, para não oscilar.
  e.curva = 0;
  if (e.sentido_giro == 0) {
    e.girando_desde = agora_ms;
    if (e.proximo_sentido != 0) e.sentido_giro = e.proximo_sentido;
    else if (melhor_livre > p.parar_mm && melhor_rumo != 0) e.sentido_giro = melhor_rumo > 0 ? 1 : -1;
    else e.sentido_giro = lado_mais_livre(s, p.meia_largura_mm);
  }
  const auto iniciar_fuga = [&]() {
    if (e.fuga) return;
    e.fuga = true;
    e.fuga_desde = agora_ms;
    if (e.proximo_sentido != 0) return;
    const float alvo = rumo_mais_livre(s, p.meia_largura_mm);
    if (fabsf(alvo) >= 15 && fabsf(alvo) <= 165) e.sentido_giro = alvo > 0 ? 1 : -1;
    else e.sentido_giro = lado_mais_livre(s, p.meia_largura_mm);
  };
  if (agora_ms - e.girando_desde > p.preso_apos_ms) iniciar_fuga();  // girou muito sem achar caminho

  e.passo = 0;
  if (!giro_bloqueado(s, e.sentido_giro)) return {0, e.sentido_giro * p.vel_giro * v_max};
  // inverter o sentido vale duas vezes por manobra; depois disso, ir e voltar não adianta: abre espaço
  if (e.trocas < 2 && !giro_bloqueado(s, -e.sentido_giro)) {
    e.trocas++;
    e.sentido_giro = -e.sentido_giro;
    return {0, e.sentido_giro * p.vel_giro * v_max};
  }
  // Não cabe girar: recua ou avança em linha reta, para onde houver mais espaço medido.
  iniciar_fuga();
  const float tras = distancia_livre(s, 180, p.meia_largura_mm);
  const float minimo = p.parar_mm + LIDAR_ERRO_MM;
  const bool pode_re = tras > minimo && cobertura(s, 180, 30) >= 0.6f;
  const bool pode_frente = frente > minimo && cobertura(s, 0, 30) >= 0.6f;
  if (!pode_re && !pode_frente) {
    if (!giro_bloqueado(s, -e.sentido_giro)) {
      e.sentido_giro = -e.sentido_giro;
      return {0, e.sentido_giro * p.vel_giro * v_max};
    }
    return desistir();
  }
  e.passo = pode_re && (!pode_frente || tras >= frente) ? -1 : 1;
  e.passo_desde = agora_ms;
  e.trocas = 0;
  return {e.passo * 0.4f * v_max, 0};
}

// Autônomo com a vigia de movimento por cima das decisões: travado, recua (ou avança, se estava de ré)
// por um instante e tenta o outro lado; na terceira vez seguida descansa os motores antes de insistir.
// Se nem assim se soltar, marca `desistiu`: o firmware desarma, porque insistir só aquece os motores.
inline Comando navegar(const Varredura &s, const ParamNav &p, EstadoNav &e, uint32_t agora_ms, float v_max = 1.0f) {
  Vigia &g = e.vigia;
  if (g.desistiu) return {0, 0};
  if (g.descansando) {
    if ((uint32_t)(agora_ms - g.descanso_desde) < p.descanso_ms) return {0, 0};
    Vigia vigia = g;                // a contagem de travadas continua depois do descanso
    vigia.descansando = vigia.acionado = false;
    e = EstadoNav();
    e.vigia = vigia;
  }
  if (g.reagindo) {
    const float v = -g.ultimo_v;
    const bool cabe = distancia_livre(s, v > 0 ? 0.0f : 180.0f, p.meia_largura_mm) > p.parar_mm;
    if ((uint32_t)(agora_ms - g.reacao_desde) < p.reacao_ms && cabe) return {v, 0};
    g.reagindo = false;
    g.desde = agora_ms;
    memcpy(g.visto, s.dist_mm, sizeof(g.visto));
  }
  // compara de janela em janela: uma leitura ruidosa solta não zera a contagem
  bool travado = false;
  if (!g.acionado || (uint32_t)(agora_ms - g.desde) >= p.travado_ms) {
    travado = g.acionado && p.travado_ms && !cena_mudou(s, g.visto);
    memcpy(g.visto, s.dist_mm, sizeof(g.visto));
    g.desde = agora_ms;
  }
  if (travado) {
    if (!g.ultima || (uint32_t)(agora_ms - g.ultima) >= p.esquece_ms) g.vezes = g.descansos = 0;
    g.vezes++;
    g.ultima = agora_ms | 1;
    const int sentido = g.ultimo_w > 0 ? 1 : g.ultimo_w < 0 ? -1 : e.sentido_giro;
    const Vigia vigia = g;
    e = EstadoNav();
    e.vigia = vigia;
    e.proximo_sentido = sentido ? -sentido : lado_mais_livre(s, p.meia_largura_mm);
    e.vigia.acionado = false;
    // quem girava no lugar recua; quem andava faz o contrário do que fazia
    e.vigia.ultimo_v = (vigia.ultimo_v < 0 ? -0.4f : 0.4f) * v_max;
    if (vigia.vezes >= 3 && vigia.descansos + 1 > p.descansos_max) {
      e.vigia.desistiu = true;
    } else if (vigia.vezes >= 3) {
      e.vigia.descansos++;
      e.vigia.descansando = true;
      e.vigia.descanso_desde = agora_ms;
      e.vigia.vezes = 0;
    } else {
      e.vigia.reagindo = true;
      e.vigia.reacao_desde = agora_ms;
    }
    return {0, 0};
  }
  const Comando c = decidir(s, p, e, agora_ms, v_max);
  e.vigia.acionado = c.v != 0 || c.w != 0;
  e.vigia.ultimo_v = c.v;
  e.vigia.ultimo_w = c.w;
  return c;
}

// O laço da rede (página, comandos, OTA) também é vigiado: parado, ninguém consegue mandar PARAR.
constexpr uint32_t REDE_PAUSA_MS = 6000;      // motores esperam (carregar a página já levou 4 s)
constexpr uint32_t REDE_REINICIO_MS = 30000;  // a placa reinicia, desarmada
inline bool laco_parado(uint32_t agora, uint32_t batida, uint32_t limite) {
  return batida != 0 && (int32_t)(agora - batida) >= (int32_t)limite;  // batida pode ser mais nova que agora
}

// Corte por subtensão com filtro e histerese (corte_mv = 0 desativa).
struct Bateria {
  float mv = 0;
  uint32_t baixa_desde = 0;
  bool cortada = false;
};

// Comparação modular: continua válida quando millis() volta a zero após ~49 dias.
inline bool comando_expirou(uint32_t agora, uint32_t ultimo, uint32_t limite) {
  return ultimo == 0 || (uint32_t)(agora - ultimo) >= limite;
}

// Segura os motores SEM desarmar: quando a condição passa, o robô volta sozinho.
// Autônomo: só a perda da rede Wi-Fi (e o LiDAR, sem o qual não há como ver obstáculo). Manual e
// assistido: falta de comando, porque ali é o comando que diz para onde ir.
inline bool deve_pausar(bool autonomo, bool manual, bool rede_ok, bool comando_velho, bool lidar_ok,
                        uint32_t tensao_mv) {
  if (tensao_mv > 8700) return true;
  if (!manual && !lidar_ok) return true;
  return autonomo ? !rede_ok : comando_velho;
}

inline bool lidar_operante(uint32_t agora, uint32_t ultima_volta, uint32_t limite,
                           uint16_t erro, uint8_t modo_erro) {
  return !comando_expirou(agora, ultima_volta, limite) && erro == 0 && modo_erro == 0;
}

inline void bateria_atualiza(Bateria &b, uint32_t leitura_mv, uint32_t corte_mv, uint32_t agora_ms) {
  b.mv = b.mv == 0 ? (float)leitura_mv : b.mv + 0.05f * (leitura_mv - b.mv);
  if (corte_mv == 0 || b.mv < 3000) {  // desativado, ou só USB (motores sem alimentação)
    b.cortada = false;
    b.baixa_desde = 0;
    return;
  }
  if (b.cortada) {
    if (b.mv > corte_mv + 400) b.cortada = false;
  } else if (b.mv < corte_mv) {
    if (b.baixa_desde == 0) b.baixa_desde = agora_ms | 1;
    else if (agora_ms - b.baixa_desde > 3000) b.cortada = true;
  } else {
    b.baixa_desde = 0;
  }
}
