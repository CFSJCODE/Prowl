// Unmanned Ground Vehicle - Autonomous Mobile Robot 5 - UGV de esteiras: RoboCore Vespa + Rocket Tank + LiDAR LD14P + BME688.
// Placa no Arduino IDE: "ESP32 Dev Module", core esp32 3.x.
// Bibliotecas: Adafruit BME680, Adafruit Unified Sensor, PubSubClient.
//
// Três contextos, para que a rede nunca atrase os motores:
//   tarefaControle   (núcleo 1, prioridade 3): LiDAR, segurança e motores a 50 Hz
//   loop()           (núcleo 1, prioridade 1): Wi-Fi, página web e OTA
//   tarefaTelemetria (núcleo 0, prioridade 1): BME688 e MQTT
#include <Arduino.h>
#include <WiFi.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include <ArduinoOTA.h>
#include <Update.h>
#include <Preferences.h>
#include <PubSubClient.h>
#include <Wire.h>
#include <Adafruit_BME680.h>
#include <esp_ota_ops.h>
#include <esp_task_wdt.h>
#include <esp_timer.h>

#include "config.h"
#include "ld14p.h"
#include "lidar_motor.h"
#include "controle.h"
#include "ar.h"
#include "coleta_bme.h"
#include "pagina.h"
#if __has_include("segredos.h")
#include "segredos.h"
#else
#warning "segredos.h ausente: usando segredos.exemplo.h (OTA desligado)"
#include "segredos.exemplo.h"
#endif

// --------------------------------------------------------------------------
// Ajustes de campo (página web -> NVS "ugv_amr_cfg")
// --------------------------------------------------------------------------
struct Ajustes {
  int32_t inv_esq = 1;          // o firmware anterior andava para frente com (-esq, +dir)
  int32_t inv_dir = 0;
  int32_t vmax_mv = 6000;       // teto contínuo por motor (6 V), dentro do nominal 3–6 V do motor da
                                // Vespa; aprovado pela ECE para regime contínuo. Acima disso só via
                                // modo_sport (rampa íngreme / sair do lugar), que usa vmax_sport_mv.
  int32_t vmin_mv = 3000;       // tensão em 1 %: menor tensão com dados na ficha do motor
  int32_t modo_sport = 0;      // 1 = usa vmax_sport_mv em vez de vmax_mv (sem sensor de inclinação,
                                // é o operador quem ativa ao perceber rampa/esforço maior; só para
                                // rampa íngreme ou sair do lugar, entrega máxima tensão disponível)
  int32_t vmax_sport_mv = 8400;  // teto só com modo_sport=1; máxima tensão/corrente disponíveis
                                   // para arrancada e rampas, acima do nominal do motor (ver docs/eletrica)
  int32_t equilibrio = 0;       // + reduz o motor esquerdo, - reduz o direito (%)
  int32_t curva_pct = 50;       // W+A etc.: quanto a esteira de dentro perde em relação à de fora
  int32_t partida_ms = 0;       // impulso na tensão da bateria ao sair do repouso; dá tranco (0 desliga)
  int32_t acel_ms = 800;        // tempo para a potência subir de 0 a 100 %
  int32_t freio_pwm = 1;        // 1 = freia entre os pulsos (tensão fiel); 0 = motor solto (modo antigo)
  int32_t corte_mv = 6000;      // piso reduzido a pedido explícito (risco de brownout); não substitui BMS
  int32_t lidar_offset = -105;  // graus, horário; frente = ponta do voltímetro (medido em 30/11)
  int32_t lidar_invertido = 0;
  int32_t lidar_int_min = 10;
  int32_t lidar_hz = 6;         // LD14P: 2..8 Hz; nominal 6 Hz = 360 rpm
  int32_t meia_largura_mm = 88;  // meia largura do robô (76) + erro do LiDAR (12)
  int32_t parar_mm = 12;        // folga à frente da borda do robô: pior erro do LiDAR
  int32_t frear_mm = 150;       // daqui até parar_mm só reduz a velocidade
  int32_t desviar_mm = 450;     // autônomo: obstáculo além disto não muda o rumo
  int32_t vel_auto_pct = 100;
  int32_t vel_giro_pct = 100;
  int32_t mqtt = 0;             // publicar telemetria exige ativação explícita
};

struct Campo {
  const char *nome;  // também é a chave NVS (máximo de 15 caracteres)
  int32_t Ajustes::*valor;
  int32_t minimo, maximo;
};

const Campo CAMPOS[] = {
  {"inv_esq", &Ajustes::inv_esq, 0, 1},
  {"inv_dir", &Ajustes::inv_dir, 0, 1},
  {"vmax_mv", &Ajustes::vmax_mv, 1500, 6000},  // limite contínuo real (6 V); acima disso só via modo_sport
  {"vmin_mv", &Ajustes::vmin_mv, 0, 6000},  // teto ampliado para testar robo mais pesado sem precisar regravar
  {"modo_sport", &Ajustes::modo_sport, 0, 1},
  {"vmax_sport_mv", &Ajustes::vmax_sport_mv, 6000, 8700},
  {"equilibrio", &Ajustes::equilibrio, -30, 30},
  {"curva_pct", &Ajustes::curva_pct, 10, 100},
  {"partida_ms", &Ajustes::partida_ms, 0, 300},
  {"acel_ms", &Ajustes::acel_ms, 200, 3000},
  {"freio_pwm", &Ajustes::freio_pwm, 0, 1},
  {"corte_mv", &Ajustes::corte_mv, 6000, 10000},
  {"lidar_offset", &Ajustes::lidar_offset, -180, 180},
  {"lidar_invertido", &Ajustes::lidar_invertido, 0, 1},
  {"lidar_int_min", &Ajustes::lidar_int_min, 0, 255},
  {"lidar_hz", &Ajustes::lidar_hz, 2, 8},
  {"meia_largura_mm", &Ajustes::meia_largura_mm, 88, 500},
  {"parar_mm", &Ajustes::parar_mm, 12, 1500},
  {"frear_mm", &Ajustes::frear_mm, 62, 3000},
  {"desviar_mm", &Ajustes::desviar_mm, 150, 3000},
  {"vel_auto_pct", &Ajustes::vel_auto_pct, 10, 100},
  {"vel_giro_pct", &Ajustes::vel_giro_pct, 10, 100},
  {"mqtt", &Ajustes::mqtt, 0, 1},
};

// --------------------------------------------------------------------------
// Dados compartilhados entre tarefas (sempre copiados dentro de `g_trava`)
// --------------------------------------------------------------------------
enum Modo : uint8_t { MANUAL, ASSISTIDO, AUTONOMO };
const char *const NOME_MODO[] = {"manual", "assistido", "autonomo"};

struct Pedido {
  float v = 0, w = 0;
  uint32_t t_ms = 0;
  Modo modo = MANUAL;
  bool parar = false, armar = false;
  float teto = -1;  // teto do autônomo vindo do slider; -1 = usar vel_auto_pct
};

struct Publico {
  Modo modo = MANUAL;
  bool parado = true;
  float esq = 0, dir = 0;
  uint32_t vbat_mv = 0;
  uint32_t vmax_continuo_mv = 0;  // limite de tensão contínua ativo (6000 ou vmax_sport_mv)
  bool bateria_cortada = false;
  Varredura varredura;
  uint32_t t_varredura = 0;
  uint32_t pacotes_ok = 0, pacotes_ruins = 0;
  uint16_t lidar_erro = 0;
  uint8_t lidar_erro_modo = 0;
  float lidar_duty = 0.5f;
  uint16_t livre_mm = 0;
  bool preso = false;
  bool travado = false;     // vigia de movimento agindo (recuando ou descansando)
  bool desistiu = false;    // desarmado por não conseguir se soltar
  uint16_t travadas = 0;    // quantas vezes travou desde que ligou
};

struct Ambiente {
  float t = 0, u = 0, p = 0, g = 0, alt = 0;
  int16_t iq = -1;    // índice relativo do ar (ar.h); -1 = aquecendo
  uint32_t t_ms = 0;  // 0 = nunca lido
};

// Última volta completa em resolução plena (GET /api/pontos): diagnóstico, calibração e mapeamento.
// Ângulo já com a compensação do LD14P, no referencial do SENSOR (antes de lidar_offset), horário.
constexpr uint16_t MAX_PONTOS_VOLTA = MAX_NUVEM;  // cobre 4000 pontos/s a 2 Hz, com margem
#pragma pack(push, 1)
struct PontoCru {
  uint16_t angulo_cdeg;
  uint16_t dist_mm;
  uint8_t intensidade;
};
struct VoltaCrua {
  char magica[4] = {'L', 'D', 'P', '1'};
  uint32_t numero = 0;
  uint32_t t_ms = 0;
  int16_t esq = 0, dir = 0;  // comando dos motores (%) no fechamento da volta
  uint16_t n = 0;
  PontoCru p[MAX_PONTOS_VOLTA];
};
#pragma pack(pop)
constexpr size_t TAM_CABECALHO_VOLTA = sizeof(VoltaCrua) - sizeof(PontoCru) * MAX_PONTOS_VOLTA;
VoltaCrua g_volta;                    // protegida por g_trava_volta
SemaphoreHandle_t g_trava_volta = nullptr;

portMUX_TYPE g_trava = portMUX_INITIALIZER_UNLOCKED;
Ajustes g_ajustes;
Pedido g_pedido;
Publico g_publico;
Ambiente g_ambiente;
Coleta g_coleta;                    // coleta HP-354; protegida por g_trava
volatile uint8_t g_coleta_pedida = COLETA_DESLIGADA;
volatile uint32_t g_coleta_pedidos = 0;  // cada pedido novo reinicia a coleta
volatile uint32_t g_coleta_lida_ms = 0;  // última leitura do coletor no PC
volatile uint32_t g_coleta_sensor = 0;   // número de série do BME688
volatile bool g_ota = false;       // atualização em andamento: motores parados
volatile bool g_mqtt_ok = false;
volatile uint32_t g_batida_controle = 0;
volatile uint32_t g_batida_loop = 0;  // vigiado pela tarefa de controle (rede e página)
bool g_falha_controle = false;     // protegido por g_trava; exige novo armar
bool g_pwm_ok = false;
volatile bool g_rede_ok = false;  // roteador conectado ou alguém na rede do próprio robô            // definido antes de iniciar o controle

HardwareSerial g_lidar(2);
// O WebServer atende uma conexão por vez e espera até 5 s por quem conecta e não envia nada (os
// navegadores abrem conexões de reserva). Com outro pedido na fila, a conexão muda é fechada logo:
// um PARAR não pode ficar esperando.
class ServidorAgil : public WebServer {
 public:
  using WebServer::WebServer;
  static constexpr uint32_t ESPERA_COM_FILA_MS = 120;
  void handleClient() override {
    if (_currentStatus == HC_WAIT_READ && millis() - _statusChange > ESPERA_COM_FILA_MS &&
        _currentClient.connected() && !_currentClient.available() && _server.hasClient()) {
      _currentClient.stop();
      _currentClient = NetworkClient();
      _currentStatus = HC_NONE;
    }
    WebServer::handleClient();
  }
};
ServidorAgil g_web(80);
bool g_ota_habilitado = false;
bool g_upload_ok = false;
char g_ssid[33] = "";
char g_senha_wifi[65] = "";

template <typename T> T copiar(const T &origem) {
  portENTER_CRITICAL(&g_trava);
  T c = origem;
  portEXIT_CRITICAL(&g_trava);
  return c;
}

void pedirParada() {
  portENTER_CRITICAL(&g_trava);
  g_pedido.parar = true;
  g_pedido.armar = false;
  g_pedido.v = g_pedido.w = 0;
  portEXIT_CRITICAL(&g_trava);
}

// --------------------------------------------------------------------------
// Controle: LiDAR + segurança + motores
// --------------------------------------------------------------------------
void acionarMotor(uint8_t pino_frente, uint8_t pino_tras, float cmd, uint32_t vbat_mv,
                   uint32_t vmax_mv, uint32_t vmin_mv, bool partida, bool freio, float maior) {
  const uint32_t duty = duty_lado(cmd, maior, vbat_mv, vmax_mv, vmin_mv, PWM_MAXIMO, partida);
  const DutyPonte d = duty_ponte(duty, cmd >= 0, freio, PWM_MAXIMO);
  // Solto: o pino parado é zerado antes de energizar o outro. Freio: o pino alto vem primeiro, para
  // não passar um ciclo no sentido contrário.
  const bool frente_primeiro = freio == (cmd >= 0);
  if (frente_primeiro) { ledcWrite(pino_frente, d.frente); ledcWrite(pino_tras, d.tras); }
  else                 { ledcWrite(pino_tras, d.tras); ledcWrite(pino_frente, d.frente); }
}

void tarefaControle(void *) {
  esp_task_wdt_add(nullptr);
  static LdLeitor leitor;
  static LdMontador montador;
  static Varredura varredura;
  static VoltaCrua montando;
  static Nuvem nuvem;
  uint16_t angulo_cru_antes = 0;
  LdPacote pacote;
  EstadoNav nav;
  uint32_t travada_vista = 0;
  uint16_t travadas = 0;
  bool desistiu = false;
  Partida partida_esq, partida_dir;
  Bateria bateria;
  Modo modo = MANUAL;
  bool parado = true;  // sempre liga parado
  float esq = 0, dir = 0, duty_lidar = 0.5f;
  uint16_t velocidade_lidar = 0, livre = 0;
  uint32_t t_pacote = 0, t_varredura = 0, t_passo = millis(), t_pwm = 0;
  LidarMotor motor_lidar;
  bool botao_antes = false;
  uint32_t t_botao = 0;
  Ajustes a = copiar(g_ajustes);

  for (;;) {
    // 1. LiDAR: esvazia a UART.
    uint8_t bloco[128];
    size_t consumidos = 0;
    while (g_lidar.available() > 0 && consumidos < 2048) {
      const size_t n = g_lidar.read(bloco, min((size_t)g_lidar.available(), sizeof(bloco)));
      if (n == 0) break;
      consumidos += n;  // uma UART ruidosa não pode impedir o passo dos motores
      for (size_t i = 0; i < n; i++) {
        if (!ld_alimenta(leitor, bloco[i], pacote)) continue;
        const uint32_t agora = millis();
        if (t_pacote && agora - t_pacote > 100) {
          montador = LdMontador();  // não juntar setores de antes/depois da interrupção
          t_varredura = 0;
          montando.n = 0;
        }
        for (uint8_t k = 0; k < LD_PONTOS; k++) {
          const LdPonto &q = pacote.ponto[k];
          if (q.angulo_cdeg + LD_VOLTA_CDEG / 2 < angulo_cru_antes) {  // virada de 359° para 0°
            if (montando.n >= MIN_PONTOS_POR_VOLTA) {
              LdAjuste ln;
              ln.offset_graus = a.lidar_offset;
              ln.invertido = a.lidar_invertido;
              ln.intensidade_min = a.lidar_int_min;
              monta_nuvem(nuvem, montando.p, montando.n, ln);
              varredura.nuvem = &nuvem;
              montando.numero++;
              montando.t_ms = agora;
              montando.esq = (int16_t)(esq * 100);
              montando.dir = (int16_t)(dir * 100);
              // sem espera: se a web estiver copiando, esta volta é só descartada
              if (xSemaphoreTake(g_trava_volta, 0) == pdTRUE) {
                memcpy(&g_volta, &montando, TAM_CABECALHO_VOLTA + montando.n * sizeof(PontoCru));
                xSemaphoreGive(g_trava_volta);
              }
            }
            montando.n = 0;
          }
          angulo_cru_antes = q.angulo_cdeg;
          if (montando.n < MAX_PONTOS_VOLTA) {
            montando.p[montando.n++] = {ld_corrige_angulo(q.angulo_cdeg, q.dist_mm), q.dist_mm, q.intensidade};
          }
        }
        t_pacote = agora;
        velocidade_lidar = pacote.velocidade_dps;
        LdAjuste la;
        la.offset_graus = a.lidar_offset;
        la.invertido = a.lidar_invertido;
        la.intensidade_min = a.lidar_int_min;
        if (ld_monta(montador, pacote, la, varredura)) t_varredura = agora;
      }
    }

    const uint32_t agora = millis();

    // 2. Rotação do LiDAR: 50% dispara o modo externo; depois corrige pela velocidade lida.
    if (agora - t_pwm >= 200) {
      t_pwm = agora;
      duty_lidar = motor_lidar.passo(agora, a.lidar_hz, velocidade_lidar, t_pacote);
      ledcWrite(PINO_LIDAR_PWM, (uint32_t)(duty_lidar * PWM_MAXIMO));
    }

    // 3. Passo de controle a 50 Hz.
    if (agora - t_passo >= PERIODO_CONTROLE_MS) {
      const float dt = min((agora - t_passo) / 1000.0f, 0.1f);
      t_passo = agora;

      portENTER_CRITICAL(&g_trava);
      const Pedido pedido = g_pedido;
      g_pedido.parar = g_pedido.armar = false;
      if (pedido.armar && !pedido.parar) g_falha_controle = false;
      const bool falha_controle = g_falha_controle;
      a = g_ajustes;
      portEXIT_CRITICAL(&g_trava);

      // A ordem importa: trocar de modo desarma; uma parada sempre vence um pedido de armar.
      if (pedido.modo != modo) { modo = pedido.modo; parado = true; }
      if (pedido.armar) { parado = false; nav = EstadoNav(); desistiu = false; }
      if (pedido.parar) parado = true;

      // Botão da Vespa: um toque para. Só um toque iniciado com o robô JÁ parado,
      // mantido por 2 s, arma (segurar para parar nunca rearma).
      const bool botao = digitalRead(PINO_BOTAO) == LOW;
      if (botao && !botao_antes) {
        t_botao = parado ? agora : 0;
        parado = true;
      }
      if (botao && t_botao && agora - t_botao > 2000) { parado = false; nav = EstadoNav(); desistiu = false; t_botao = 0; }
      botao_antes = botao;
      if (pedido.parar) parado = true;  // parada também vence o armar físico

      uint32_t soma = 0;
      for (int i = 0; i < 4; i++) soma += analogReadMilliVolts(PINO_BATERIA);
      bateria_atualiza(bateria, soma / 4 * FATOR_DIVISOR_BATERIA / 1000, a.corte_mv, agora);

      ParamNav p;
      p.meia_largura_mm = a.meia_largura_mm;
      p.parar_mm = a.parar_mm;
      p.frear_mm = max(a.frear_mm, a.parar_mm + 50);
      p.desviar_mm = a.desviar_mm;
      p.vel_auto = a.vel_auto_pct / 100.0f;
      p.vel_giro = a.vel_giro_pct / 100.0f;

      const bool fresca = lidar_operante(agora, t_varredura, VARREDURA_VELHA_MS,
                                         leitor.erro_bits, leitor.erro_modo);
      livre = fresca ? (uint16_t)distancia_livre(varredura, 0, p.meia_largura_mm) : 0;
      const bool expirou = comando_expirou(agora, pedido.t_ms, TEMPO_MORTO_MANUAL_MS);
      const uint32_t tensao_instantanea = soma / 4 * FATOR_DIVISOR_BATERIA / 1000;
      // Só falha de hardware, atualização e bateria baixa persistente desarmam (além de PARAR, botão e
      // troca de modo ou ajustes). O resto apenas segura os motores e volta sozinho.
      if (falha_controle || !g_pwm_ok || g_ota || bateria.cortada) parado = true;
      const uint32_t batida_loop = g_batida_loop;
      if (!g_ota && laco_parado(agora, batida_loop, REDE_REINICIO_MS)) esp_restart();  // volta desarmado
      const bool pausa = deve_pausar(modo == AUTONOMO, modo == MANUAL, g_rede_ok, expirou, fresca,
                                     tensao_instantanea) ||
                         (!g_ota && laco_parado(agora, batida_loop, REDE_PAUSA_MS));
      if (pausa) nav = EstadoNav();  // o tempo parado não conta como "preso"
      const bool habilitado = !parado && !pausa && !g_ota && !bateria.cortada;

      if (habilitado) {
        Comando c = {0, 0};
        if (modo == AUTONOMO) {
          c = navegar(varredura, p, nav, agora, pedido.teto < 0 ? p.vel_auto : pedido.teto);
          if (nav.vigia.ultima && nav.vigia.ultima != travada_vista) {
            travada_vista = nav.vigia.ultima;
            travadas++;
          }
          if (nav.vigia.desistiu) { parado = true; desistiu = true; }
        } else {
          c = {pedido.v, pedido.w};
          if (modo == ASSISTIDO) c = assistir(varredura, p, c);
        }
        float alvo_e, alvo_d;
        if (modo == AUTONOMO) misturar(c.v, c.w, alvo_e, alvo_d);
        else misturar_manual(c.v, c.w, a.curva_pct / 100.0f, alvo_e, alvo_d);
        const float acel = 1000.0f / a.acel_ms;  // arrancada progressiva; a frenagem continua rápida
        // no autônomo a parada e a inversão descem em rampa (cerca de 0,15 s), sem o tranco do corte seco
        const float freio = modo == AUTONOMO ? 4.0f : 8.0f;
        esq = rampa(esq, alvo_e, dt, acel, freio);
        dir = rampa(dir, alvo_d, dt, acel, freio);
        if (modo == ASSISTIDO && c.v == 0 && c.w == 0) esq = dir = 0;
      } else {
        esq = dir = 0;  // parada imediata, sem rampa
      }

      const float ke = 1.0f - max((int32_t)0, a.equilibrio) / 100.0f;
      const float kd = 1.0f - max((int32_t)0, -a.equilibrio) / 100.0f;
      const float esq_cmd = esq * ke * (a.inv_esq ? -1 : 1);
      const float dir_cmd = dir * kd * (a.inv_dir ? -1 : 1);
      const uint32_t agora_motor = millis();
      // modo_sport: sem sensor de inclinação, é o operador quem ativa pelo painel ao perceber
      // rampa ou esforço maior; enquanto ativo, o contínuo vira vmax_sport_mv em vez de vmax_mv.
      const uint32_t vmax_continuo = a.modo_sport ? (uint32_t)a.vmax_sport_mv : (uint32_t)a.vmax_mv;
      const float maior = fmaxf(fabsf(esq_cmd), fabsf(dir_cmd));
      const bool chute_esq = partida_ativa(partida_esq, esq_cmd, agora_motor, (uint32_t)a.partida_ms);
      const bool chute_dir = partida_ativa(partida_dir, dir_cmd, agora_motor, (uint32_t)a.partida_ms);
      acionarMotor(PINO_ESQ_FRENTE, PINO_ESQ_TRAS, esq_cmd, (uint32_t)bateria.mv, vmax_continuo, (uint32_t)a.vmin_mv, chute_esq, a.freio_pwm != 0, maior);
      acionarMotor(PINO_DIR_FRENTE, PINO_DIR_TRAS, dir_cmd, (uint32_t)bateria.mv, vmax_continuo, (uint32_t)a.vmin_mv, chute_dir, a.freio_pwm != 0, maior);

      portENTER_CRITICAL(&g_trava);
      g_publico.modo = modo;
      g_publico.parado = parado;
      g_publico.esq = esq;
      g_publico.dir = dir;
      g_publico.vbat_mv = (uint32_t)bateria.mv;
      g_publico.bateria_cortada = bateria.cortada;
      g_publico.varredura = varredura;
      g_publico.t_varredura = t_varredura;
      g_publico.pacotes_ok = leitor.pacotes_ok;
      g_publico.pacotes_ruins = leitor.pacotes_ruins;
      g_publico.lidar_erro = leitor.erro_bits;
      g_publico.lidar_erro_modo = leitor.erro_modo;
      g_publico.lidar_duty = duty_lidar;
      g_publico.livre_mm = livre;
      g_publico.preso = nav.preso;
      g_publico.travado = !parado && (nav.vigia.reagindo || nav.vigia.descansando);
      g_publico.desistiu = desistiu;
      g_publico.travadas = travadas;
      portEXIT_CRITICAL(&g_trava);
      g_batida_controle = agora;
    }

    esp_task_wdt_reset();
    vTaskDelay(pdMS_TO_TICKS(2));
  }
}

// Roda na tarefa do esp_timer, fora do controle: se o passo de 50 Hz parar, a ponte H
// é zerada em ~0,2 s, sem esperar os 5 s do watchdog (o PWM manteria os motores ligados).
void vigiaMotores(void *) {
  const uint32_t batida = g_batida_controle;  // ler antes do relógio evita falso positivo
  if (millis() - batida < CONTROLE_TRAVADO_MS) return;
  portENTER_CRITICAL(&g_trava);
  g_falha_controle = true;
  g_pedido.parar = true;
  g_pedido.armar = false;
  portEXIT_CRITICAL(&g_trava);
  ledcWrite(PINO_ESQ_FRENTE, 0);
  ledcWrite(PINO_ESQ_TRAS, 0);
  ledcWrite(PINO_DIR_FRENTE, 0);
  ledcWrite(PINO_DIR_TRAS, 0);
}

// --------------------------------------------------------------------------
// Telemetria: BME688 + MQTT
// --------------------------------------------------------------------------
void comandoMqtt(char *, uint8_t *dados, unsigned int n) {
  char texto[8] = {0};
  memcpy(texto, dados, min(n, (unsigned int)sizeof(texto) - 1));
  // Broker público: pela rede externa só é aceito PARAR, nunca mover.
  if (!strncasecmp(texto, "off", 3) || !strncasecmp(texto, "parar", 5) || !strncasecmp(texto, "stop", 4))
    pedirParada();
}

void tarefaTelemetria(void *) {
  static Adafruit_BME680 bme(&Wire);
  static WiFiClient rede;
  static PubSubClient mqtt(rede);
  Wire.begin(PINO_SDA, PINO_SCL);
  rede.setConnectionTimeout(3000);
  mqtt.setServer(MQTT_BROKER_PADRAO, 1883);
  mqtt.setSocketTimeout(3);
  mqtt.setCallback(comandoMqtt);

  char id[24];
  snprintf(id, sizeof(id), "ugv_amr-%012llx", ESP.getEfuseMac());
  bool sensor = false;
  uint32_t t_sensor = 0, t_mqtt = 0, t_amostra = 0;

  IndiceAr indice_ar;
  static BmeParalelo paralelo;
  Ambiente na_coleta;
  uint32_t atendidos = 0, t_tentativa = 0, t_linha = 0;

  for (;;) {
    const uint32_t agora = millis();
    const Ajustes a = copiar(g_ajustes);

    // Coleta HP-354: enquanto ativa, a leitura simples (320 °C) e o MQTT do BME688 ficam suspensos.
    portENTER_CRITICAL(&g_trava);
    if (g_coleta.modo && g_coleta_pedida &&
        (int32_t)(millis() - g_coleta_lida_ms) > (int32_t)COLETA_SEM_LEITOR_MS) {
      g_coleta_pedida = COLETA_DESLIGADA;  // o coletor sumiu
      g_coleta_pedidos++;
    }
    portEXIT_CRITICAL(&g_trava);
    if (atendidos != g_coleta_pedidos) {
      const uint32_t numero = g_coleta_pedidos;
      const ModoColeta pedida = (ModoColeta)g_coleta_pedida;
      if (pedida == COLETA_DESLIGADA) {
        if (g_coleta.modo) {
          bme_paralelo_dorme(paralelo);
          portENTER_CRITICAL(&g_trava);
          g_coleta.modo = COLETA_DESLIGADA;
          portEXIT_CRITICAL(&g_trava);
          sensor = false;  // volta à configuração normal
          t_sensor = 0;
        }
        atendidos = numero;
      } else if (t_tentativa == 0 || agora - t_tentativa > 2000) {
        t_tentativa = agora;
        paralelo.endereco = 0x77;
        bool ligou = bme_paralelo_liga(paralelo);
        if (!ligou) {
          paralelo.endereco = 0x76;
          ligou = bme_paralelo_liga(paralelo);
        }
        if (ligou) {
          g_coleta_sensor = paralelo.id;
          portENTER_CRITICAL(&g_trava);
          coleta_inicia(g_coleta, pedida, esp_random());
          portEXIT_CRITICAL(&g_trava);
          na_coleta = Ambiente();
          t_linha = millis();
          atendidos = numero;
        } else {
          sensor = false;  // a tentativa reiniciou o sensor: refazer a configuração normal
        }
      }
    }
    if (g_coleta.modo) {
      portENTER_CRITICAL(&g_trava);
      const bool acordou = coleta_acorda(g_coleta, millis());
      portEXIT_CRITICAL(&g_trava);
      // Religa depois do sono, ou se o sensor ficou 30 s sem entregar uma linha válida.
      if (acordou || (!g_coleta.dormindo && millis() - t_linha > 30000)) {
        bme_paralelo_liga(paralelo);
        t_linha = millis();
        portENTER_CRITICAL(&g_trava);
        g_coleta.em_ciclo = false;
        g_coleta.ultima_medida = -1;
        portEXIT_CRITICAL(&g_trava);
      }
      if (!g_coleta.dormindo) {
        bme68x_data campos[3];
        const int n = bme_paralelo_le(paralelo, campos);
        for (int i = 0; i < n; i++) {
          const bme68x_data &d = campos[i];
          const uint32_t quando = millis();
          portENTER_CRITICAL(&g_trava);
          const bool guardou = coleta_entra(g_coleta, d.status, d.meas_index, d.gas_index, d.temperature,
                                            d.pressure / 100.0f, d.humidity, d.gas_resistance, quando);
          portEXIT_CRITICAL(&g_trava);
          if (!guardou) continue;
          t_linha = quando;
          na_coleta.t = d.temperature;
          na_coleta.u = d.humidity;
          na_coleta.p = d.pressure / 100.0f;
          na_coleta.alt = 44330.0f * (1.0f - powf(na_coleta.p / 1013.25f, 0.1903f));
          if (d.gas_index == 9) na_coleta.g = d.gas_resistance / 1000.0f;  // último passo a 320 °C
          if (na_coleta.g > 0) {
            na_coleta.t_ms = quando;  // índice do ar fica -1: o regime de aquecimento é outro
            portENTER_CRITICAL(&g_trava);
            g_ambiente = na_coleta;
            portEXIT_CRITICAL(&g_trava);
          }
        }
        if (g_coleta.dormindo) bme_paralelo_dorme(paralelo);
      }
    }

    if (!g_coleta.modo && !sensor && (t_sensor == 0 || agora - t_sensor > 10000)) {
      t_sensor = agora;
      sensor = bme.begin(0x77) || bme.begin(0x76);
      if (sensor) {
        bme.setTemperatureOversampling(BME680_OS_8X);
        bme.setHumidityOversampling(BME680_OS_2X);
        bme.setPressureOversampling(BME680_OS_4X);
        bme.setIIRFilterSize(BME680_FILTER_SIZE_3);
        bme.setGasHeater(320, 150);  // perfil usado nas coletas anteriores
      }
    }

    if (!a.mqtt && mqtt.connected()) mqtt.disconnect();
    if (a.mqtt && WiFi.status() == WL_CONNECTED && !mqtt.connected() && (t_mqtt == 0 || agora - t_mqtt > 10000)) {
      t_mqtt = agora;
      if (mqtt.connect(id, nullptr, nullptr, TOPICO_ESTADO, 0, true, "offline")) {
        mqtt.publish(TOPICO_ESTADO, "online", true);
        mqtt.subscribe(TOPICO_COMANDO);
      }
    }
    g_mqtt_ok = mqtt.connected();
    mqtt.loop();

    if (agora - t_amostra >= PERIODO_TELEMETRIA_MS) {
      t_amostra = agora;
      bool leu = false;
      Ambiente m;
      if (sensor && !g_coleta.modo) {
        leu = bme.performReading();  // bloqueia ~200 ms, só esta tarefa
        if (leu) {
          m.t = bme.temperature;
          m.u = bme.humidity;
          m.p = bme.pressure / 100.0f;
          m.g = bme.gas_resistance / 1000.0f;
          m.alt = 44330.0f * (1.0f - powf(m.p / 1013.25f, 0.1903f));
          m.t_ms = millis();
          m.iq = (int16_t)ar_indice(indice_ar, m.g, m.u, m.t_ms);
          portENTER_CRITICAL(&g_trava);
          g_ambiente = m;
          portEXIT_CRITICAL(&g_trava);
        } else {
          sensor = false;
        }
      }
      if (mqtt.connected()) {
        auto publica = [&](const char *topico, float valor) {
          char texto[16];
          snprintf(texto, sizeof(texto), "%.2f", valor);
          mqtt.publish(topico, texto);
        };
        // A distância vai antes: o coletor fecha a linha quando completa os 5 do BME688.
        const Publico s = copiar(g_publico);
        if (s.t_varredura && millis() - s.t_varredura < VARREDURA_VELHA_MS)
          publica(TOPICO_LIDAR, ld_mais_proximo(s.varredura));
        if (leu) {
          const char *const sufixo[] = {"temperature", "pressure", "humidity", "gas", "altitude"};
          const float valor[] = {m.t, m.p, m.u, m.g, m.alt};
          for (int i = 0; i < 5; i++) {
            char topico[64];
            snprintf(topico, sizeof(topico), "%s/%s", TOPICO_BASE_BME, sufixo[i]);
            publica(topico, valor[i]);
          }
        }
      }
    }
    vTaskDelay(pdMS_TO_TICKS(50));
  }
}

// --------------------------------------------------------------------------
// Ajustes persistentes
// --------------------------------------------------------------------------
void carregarAjustes() {
  Preferences nvs;
  nvs.begin("ugv_amr_cfg", false);
  for (const Campo &c : CAMPOS)
    g_ajustes.*(c.valor) = constrain(nvs.getInt(c.nome, g_ajustes.*(c.valor)), c.minimo, c.maximo);
  // Migra o antigo 0 (PWM fixo) e 1 Hz para o nominal, sem travar em 2 Hz.
  g_ajustes.lidar_hz = LidarMotor::alvo_valido(nvs.getInt("lidar_hz", 6));
  nvs.end();
  nvs.begin("ugv_amr_wifi", false);
  if (!nvs.getString("ssid", g_ssid, sizeof(g_ssid))) strlcpy(g_ssid, WIFI_SSID, sizeof(g_ssid));
  if (!nvs.getString("pass", g_senha_wifi, sizeof(g_senha_wifi)))
    strlcpy(g_senha_wifi, WIFI_SENHA, sizeof(g_senha_wifi));
  nvs.end();
}

// --------------------------------------------------------------------------
// Página web e API
// --------------------------------------------------------------------------
// Toda rota exige senha. POST exige o cabeçalho X-UGV-AMR, que um site de terceiros
// não consegue enviar sem permissão (proteção contra CSRF).
bool autoriza() {
  if (!g_web.authenticate("ugv_amr", ADMIN_SENHA)) {
    g_web.requestAuthentication();
    return false;
  }
  if (g_web.method() == HTTP_POST && !g_web.hasHeader("X-UGV-AMR")) {
    g_web.send(403, "text/plain", "cabecalho ausente");
    return false;
  }
  return true;
}

const char *motivoReset() {
  switch (esp_reset_reason()) {
    case ESP_RST_POWERON: return "energia";
    case ESP_RST_SW: return "software";
    case ESP_RST_PANIC: return "falha";
    case ESP_RST_INT_WDT:
    case ESP_RST_TASK_WDT:
    case ESP_RST_WDT: return "watchdog";
    case ESP_RST_BROWNOUT: return "queda de tensao";
    default: return "outro";
  }
}

void enviarEstado() {
  const Publico s = copiar(g_publico);
  const Ambiente m = copiar(g_ambiente);
  const uint32_t agora = millis();
  const bool fresca = s.t_varredura && agora - s.t_varredura < VARREDURA_VELHA_MS;

  const char *aviso = "";
  uint8_t cod = 0;
  if (s.bateria_cortada) { cod = 1; aviso = "Bateria abaixo de corte_mv: motores bloqueados."; }
  else if (!g_pwm_ok) { cod = 2; aviso = "Falha de PWM: motores bloqueados."; }
  else if (s.vbat_mv < 6000 || s.vbat_mv > 8700) {
    cod = 3;
    aviso = s.vbat_mv > 8700 ? "Alimentacao fora de 6 a 8,7 V: motores em pausa."
                             : "Alimentacao fora de 6 a 8,7 V: desarma se continuar abaixo do corte.";
  }
  else if (!fresca) { cod = 4; aviso = "LiDAR sem dados."; }
  else if (s.lidar_erro || s.lidar_erro_modo) { cod = 5; aviso = "LiDAR reporta falha: assistido/autonomo bloqueados."; }
  else if (s.desistiu) { cod = 8; aviso = "Autonomo travado: desarmado apos varias tentativas. Solte o robo e arme de novo."; }
  else if (s.travado) { cod = 9; aviso = "Autonomo travado em algo baixo: tentando se soltar."; }
  else if (s.preso) { cod = 6; aviso = "Autonomo preso: sem saida; tenta de novo em instantes."; }
  else if (!g_ota_habilitado) { cod = 7; aviso = "OTA desligado: defina ADMIN_SENHA em segredos.h."; }

  char bme[128] = "null";
  if (m.t_ms && agora - m.t_ms < 10000)
    snprintf(bme, sizeof(bme), "{\"t\":%.1f,\"u\":%.1f,\"p\":%.1f,\"g\":%.1f,\"iq\":%d}", m.t, m.u, m.p, m.g, m.iq);

  static char json[768];
  const int n = snprintf(json, sizeof(json),
    "{\"modo\":\"%s\",\"parado\":%s,\"aviso\":\"%s\",\"cod\":%u,\"esq\":%d,\"dir\":%d,\"vbat\":%lu,"
    "\"lidar\":{\"dps\":%u,\"ok\":%lu,\"ruins\":%lu,\"pwm\":%d,\"erro\":%u},\"livre\":%u,\"perto\":%u,"
    "\"travadas\":%u,\"bme\":%s,\"ip\":\"%s\",\"rssi\":%d,\"mqtt\":%s,\"versao\":\"%s\",\"uptime\":%lu,\"heap\":%lu,\"reset\":\"%s\"}",
    NOME_MODO[s.modo], s.parado ? "true" : "false", aviso, cod, (int)(s.esq * 100), (int)(s.dir * 100),
    (unsigned long)s.vbat_mv, fresca ? s.varredura.velocidade_dps : 0, (unsigned long)s.pacotes_ok,
    (unsigned long)s.pacotes_ruins, (int)(s.lidar_duty * 100), s.lidar_erro, s.livre_mm,
    fresca ? ld_mais_proximo(s.varredura) : 0, s.travadas, bme,
    (WiFi.status() == WL_CONNECTED ? WiFi.localIP() : WiFi.softAPIP()).toString().c_str(),
    (int)WiFi.RSSI(), g_mqtt_ok ? "true" : "false", VERSAO, (unsigned long)(agora / 1000),
    (unsigned long)ESP.getFreeHeap(), motivoReset());
  if (n < 0 || n >= (int)sizeof(json)) { g_web.send(500, "application/json", "{\"erro\":\"estado muito grande\"}"); return; }
  g_web.send(200, "application/json", json);
}

void rotaComando() {
  if (!autoriza()) return;
  const float v = constrain(g_web.arg("v").toInt(), -100, 100) / 100.0f;
  const float w = constrain(g_web.arg("w").toInt(), -100, 100) / 100.0f;
  portENTER_CRITICAL(&g_trava);
  g_pedido.v = v;
  g_pedido.w = w;
  g_pedido.t_ms = millis();
  if (g_pedido.modo == AUTONOMO) g_pedido.teto = fabsf(v);  // continua valendo sem o painel
  portEXIT_CRITICAL(&g_trava);
  enviarEstado();
}

void rotaModo() {
  if (!autoriza()) return;
  const String m = g_web.arg("m");
  for (uint8_t i = 0; i < 3; i++) {
    if (m != NOME_MODO[i]) continue;
    portENTER_CRITICAL(&g_trava);
    g_pedido.modo = (Modo)i;
    g_pedido.teto = -1;
    g_pedido.v = g_pedido.w = 0;
    g_pedido.t_ms = millis();
    portEXIT_CRITICAL(&g_trava);
    g_web.send(200, "text/plain", "ok");
    return;
  }
  g_web.send(400, "text/plain", "modo invalido");
}

void rotaPontos() {
  if (!autoriza()) return;
  static VoltaCrua envio;
  if (xSemaphoreTake(g_trava_volta, pdMS_TO_TICKS(20)) != pdTRUE) {
    g_web.send(503, "text/plain", "ocupado");
    return;
  }
  memcpy(&envio, &g_volta, TAM_CABECALHO_VOLTA + g_volta.n * sizeof(PontoCru));
  xSemaphoreGive(g_trava_volta);
  g_web.send_P(200, "application/octet-stream", reinterpret_cast<const char *>(&envio),
               TAM_CABECALHO_VOLTA + envio.n * sizeof(PontoCru));
}

void rotaVarredura() {
  if (!autoriza()) return;
  const Publico s = copiar(g_publico);
  const bool fresca = s.t_varredura && millis() - s.t_varredura < VARREDURA_VELHA_MS;
  String json;
  json.reserve(512);
  json += "{\"passo\":";
  json += GRAUS_POR_SETOR;
  json += ",\"d\":[";
  for (int i = 0; i < NUM_SETORES; i++) {
    if (i) json += ',';
    json += fresca ? s.varredura.dist_mm[i] : 0;
  }
  json += "]}";
  g_web.send(200, "application/json", json);
}

// Coleta HP-354 para o BME AI-Studio: modo 0 desliga, 1 contínuo, 2 RDC-5-10. Não mexe nos motores.
void rotaColeta() {
  if (!autoriza()) return;
  const String m = g_web.arg("modo");
  if (m != "0" && m != "1" && m != "2") {
    g_web.send(400, "text/plain", "modo invalido");
    return;
  }
  portENTER_CRITICAL(&g_trava);
  g_coleta_pedida = (uint8_t)m.toInt();
  g_coleta_lida_ms = millis();
  g_coleta_pedidos++;
  portEXIT_CRITICAL(&g_trava);
  g_web.send(200, "text/plain", "ok");
}

void rotaLinhasColeta() {
  if (!autoriza()) return;
  const uint32_t desde = strtoul(g_web.arg("desde").c_str(), nullptr, 10);
  static LinhaColeta lote[COLETA_LOTE];
  static char json[2600];
  g_coleta_lida_ms = millis();
  portENTER_CRITICAL(&g_trava);
  const uint8_t n = coleta_copia(g_coleta, desde, lote);
  const uint32_t sessao = g_coleta.sessao, total = g_coleta.prox_seq;
  const uint8_t modo = g_coleta.modo;
  portEXIT_CRITICAL(&g_trava);
  char placa[13];
  snprintf(placa, sizeof(placa), "%012llX", ESP.getEfuseMac());
  if (!coleta_json(json, sizeof(json), sessao, modo, g_coleta_sensor, placa, millis(), total, lote, n)) {
    g_web.send(500, "application/json", "{\"erro\":\"coleta muito grande\"}");
    return;
  }
  g_web.send(200, "application/json", json);
}

void rotaLerAjustes() {
  if (!autoriza()) return;
  const Ajustes a = copiar(g_ajustes);
  String json = "{";
  for (const Campo &c : CAMPOS) {
    if (json.length() > 1) json += ',';
    json += '"';
    json += c.nome;
    json += "\":";
    json += a.*(c.valor);
  }
  json += '}';
  g_web.send(200, "application/json", json);
}

void rotaGravarAjustes() {
  if (!autoriza()) return;
  pedirParada();  // mudar ajustes sempre desarma
  Ajustes a = copiar(g_ajustes);
  Preferences nvs;
  nvs.begin("ugv_amr_cfg", false);
  for (const Campo &c : CAMPOS) {
    const String texto = g_web.arg(c.nome);
    if (texto.length() == 0) continue;
    a.*(c.valor) = constrain((int32_t)texto.toInt(), c.minimo, c.maximo);
    nvs.putInt(c.nome, a.*(c.valor));
  }
  nvs.end();
  portENTER_CRITICAL(&g_trava);
  g_ajustes = a;
  portEXIT_CRITICAL(&g_trava);
  g_web.send(200, "text/plain", "ok");
}

void rotaWifi() {
  if (!autoriza()) return;
  const String ssid = g_web.arg("ssid"), senha = g_web.arg("senha");
  if (ssid.length() == 0 || ssid.length() > 32 || senha.length() > 63) {
    g_web.send(400, "text/plain", "Rede ou senha invalida.");
    return;
  }
  pedirParada();
  strlcpy(g_ssid, ssid.c_str(), sizeof(g_ssid));
  strlcpy(g_senha_wifi, senha.c_str(), sizeof(g_senha_wifi));
  Preferences nvs;
  nvs.begin("ugv_amr_wifi", false);
  nvs.putString("ssid", g_ssid);
  nvs.putString("pass", g_senha_wifi);
  nvs.end();
  g_web.send(200, "text/plain", "Salvo. Reconectando; a rede do robo continua disponivel.");
  delay(200);
  WiFi.disconnect();
  WiFi.begin(g_ssid, g_senha_wifi);
}

// OTA pelo navegador: recebe o .bin em blocos.
void rotaUploadBloco() {
  HTTPUpload &u = g_web.upload();
  if (u.status == UPLOAD_FILE_START) {
    g_upload_ok = g_ota_habilitado && g_web.authenticate("ugv_amr", ADMIN_SENHA) && g_web.hasHeader("X-UGV-AMR");
    if (!g_upload_ok) return;
    pedirParada();
    g_ota = true;
    delay(2 * PERIODO_CONTROLE_MS);  // zerar motores antes de escrever na flash
    g_upload_ok = Update.begin(UPDATE_SIZE_UNKNOWN);
  } else if (u.status == UPLOAD_FILE_WRITE) {
    if (g_upload_ok) g_upload_ok = Update.write(u.buf, u.currentSize) == u.currentSize;
  } else if (u.status == UPLOAD_FILE_END) {
    if (g_upload_ok) g_upload_ok = Update.end(true);
  } else if (u.status == UPLOAD_FILE_ABORTED) {
    Update.abort();
    g_upload_ok = false;
    g_ota = false;
  }
}

void rotaUploadFim() {
  const bool ok = g_upload_ok;
  g_upload_ok = false;
  if (!ok) {
    if (Update.isRunning()) Update.abort();
    g_ota = false;
  }
  if (!autoriza()) return;
  if (!ok) {
    g_web.send(400, "text/plain", g_ota_habilitado ? "Falha na atualizacao." : "OTA desligado.");
    return;
  }
  g_web.send(200, "text/plain", "Atualizado. Reiniciando...");
  delay(500);
  ESP.restart();
}

void iniciarWeb() {
  static const char *cabecalhos[] = {"X-UGV-AMR"};
  g_web.collectHeaders(cabecalhos, 1);
  g_web.on("/", HTTP_GET, []() {
    if (!autoriza()) return;
    g_web.sendHeader("Content-Encoding", "gzip");
    g_web.sendHeader("Cache-Control", "no-store");
    g_web.send_P(200, "text/html; charset=utf-8", (PGM_P)PAGINA, PAGINA_TAM);
  });
  g_web.on("/api/comando", HTTP_POST, rotaComando);
  g_web.on("/api/modo", HTTP_POST, rotaModo);
  g_web.on("/api/parar", HTTP_POST, []() {
    if (!autoriza()) return;
    pedirParada();
    g_web.send(200, "text/plain", "parado");
  });
  g_web.on("/api/armar", HTTP_POST, []() {
    if (!autoriza()) return;
    portENTER_CRITICAL(&g_trava);
    g_pedido.armar = true;
    g_pedido.v = g_pedido.w = 0;
    g_pedido.t_ms = millis();
    portEXIT_CRITICAL(&g_trava);
    g_web.send(200, "text/plain", "armado");
  });
  g_web.on("/api/varredura", HTTP_GET, rotaVarredura);
  g_web.on("/api/pontos", HTTP_GET, rotaPontos);
  g_web.on("/api/bme/coleta", HTTP_POST, rotaColeta);
  g_web.on("/api/bme/linhas", HTTP_GET, rotaLinhasColeta);
  // Somente leitura: nao mexe em g_pedido. Permite um painel observador (dashboard separado)
  // ler telemetria sem competir com os comandos de movimento do painel real (POST /api/comando).
  g_web.on("/api/estado", HTTP_GET, []() { if (autoriza()) enviarEstado(); });
  g_web.on("/api/ajustes", HTTP_GET, rotaLerAjustes);
  g_web.on("/api/ajustes", HTTP_POST, rotaGravarAjustes);
  g_web.on("/api/wifi", HTTP_POST, rotaWifi);
  g_web.on("/update", HTTP_POST, rotaUploadFim, rotaUploadBloco);
  g_web.begin();
}

// --------------------------------------------------------------------------
// Inicialização
// --------------------------------------------------------------------------
void iniciarRede() {
  WiFi.mode(WIFI_AP_STA);
  WiFi.setHostname(NOME_HOST);
  WiFi.setSleep(false);  // menor latência na teleoperação
  // Rede própria do robô, com o mesmo painel em http://192.168.4.1. Sem o roteador por perto, a
  // reconexão automática varreria canais sem parar e derrubaria quem está nesta rede.
  WiFi.setAutoReconnect(false);
  WiFi.softAP(NOME_AP, AP_SENHA);
  if (g_ssid[0]) WiFi.begin(g_ssid, g_senha_wifi);
  Serial.printf("[rede] AP %s -> http://%s\n", NOME_AP, WiFi.softAPIP().toString().c_str());

  g_ota_habilitado = strlen(ADMIN_SENHA) >= 8 && strcmp(ADMIN_SENHA, "TROQUE_ESTA_SENHA") != 0;
  if (g_ota_habilitado) {
    ArduinoOTA.setHostname(NOME_HOST);
    ArduinoOTA.setPassword(ADMIN_SENHA);
    ArduinoOTA.onStart([]() {
      pedirParada();
      g_ota = true;
      delay(2 * PERIODO_CONTROLE_MS);  // deixa o controle zerar os motores
    });
    ArduinoOTA.onError([](ota_error_t erro) {
      g_ota = false;
      Serial.printf("[ota] erro %u\n", erro);
    });
    ArduinoOTA.begin();  // também inicia o mDNS (ugv_amr.local)
  } else {
    MDNS.begin(NOME_HOST);
    Serial.println("[ota] desligado: defina ADMIN_SENHA em segredos.h");
  }
  MDNS.addService("http", "tcp", 80);
}

void setup() {
  // Primeiro de tudo: ponte H em nível baixo.
  const uint8_t motores[] = {PINO_ESQ_FRENTE, PINO_ESQ_TRAS, PINO_DIR_FRENTE, PINO_DIR_TRAS};
  for (uint8_t pino : motores) {
    pinMode(pino, OUTPUT);
    digitalWrite(pino, LOW);
  }
  Serial.begin(115200);
  Serial.printf("\nUnmanned Ground Vehicle - Autonomous Mobile Robot %s\n", VERSAO);
  pinMode(PINO_BOTAO, INPUT);
  pinMode(PINO_LED, OUTPUT);
  analogSetPinAttenuation(PINO_BATERIA, ADC_11db);
  carregarAjustes();

  bool pwm_ok = true;
  for (uint8_t pino : motores) {
    pwm_ok &= ledcAttach(pino, PWM_MOTOR_HZ, PWM_BITS);
    ledcWrite(pino, 0);
  }
  pwm_ok &= ledcAttach(PINO_LIDAR_PWM, PWM_LIDAR_HZ, PWM_BITS);
  ledcWrite(PINO_LIDAR_PWM, PWM_MAXIMO / 2);
  g_pwm_ok = pwm_ok;
  if (!pwm_ok) Serial.println("[erro] falha ao configurar PWM: motores bloqueados");

  g_lidar.setRxBufferSize(4096);  // ~250 ms de folga a 230400 baud
  g_lidar.begin(LIDAR_BAUD, SERIAL_8N1, PINO_LIDAR_RX, -1);

  g_trava_volta = xSemaphoreCreateMutex();
  if (g_trava_volta == nullptr) {
    Serial.println("[erro] sem memoria para o LiDAR; motores desligados");
    return;
  }
  if (xTaskCreatePinnedToCore(tarefaControle, "controle", 8192, nullptr, 3, nullptr, 1) != pdPASS) {
    Serial.println("[erro] tarefa de controle nao iniciou; motores desligados");
    return;
  }
  esp_timer_create_args_t vigia = {};
  vigia.callback = vigiaMotores;
  vigia.name = "vigia";
  esp_timer_handle_t temporizador;
  ESP_ERROR_CHECK(esp_timer_create(&vigia, &temporizador));
  ESP_ERROR_CHECK(esp_timer_start_periodic(temporizador, 50000));  // 50 ms
  iniciarRede();
  iniciarWeb();
  xTaskCreatePinnedToCore(tarefaTelemetria, "telemetria", 8192, nullptr, 1, nullptr, 0);
}

void loop() {
  static uint32_t t_wifi = 0;
  static bool validado = false;
  const uint32_t agora = millis();

  g_batida_loop = agora | 1;
  g_web.handleClient();
  if (g_ota_habilitado) ArduinoOTA.handle();
  g_rede_ok = WiFi.status() == WL_CONNECTED || WiFi.softAPgetStationNum() > 0;

  // com alguém na rede do próprio robô, não procura o roteador: a busca trocaria o canal
  if (g_ssid[0] && WiFi.status() != WL_CONNECTED && WiFi.softAPgetStationNum() == 0 && agora - t_wifi > 30000) {
    t_wifi = agora;
    WiFi.reconnect();
  }

  // Imagem nova só é confirmada depois de 30 s com o controle vivo; senão o bootloader volta.
  if (!validado && agora > VALIDAR_FIRMWARE_APOS_MS && agora - g_batida_controle < 200) {
    validado = true;
    esp_ota_mark_app_valid_cancel_rollback();
  }

  // LED: aceso = armado; pisca lento = parado; rápido = autônomo ou OTA.
  const Publico s = copiar(g_publico);
  bool led = true;
  if (g_ota) led = (agora / 60) & 1;
  else if (s.parado || s.bateria_cortada) led = (agora % 1000) < 100;
  else if (s.modo == AUTONOMO) led = (agora / 150) & 1;
  digitalWrite(PINO_LED, led);

  delay(2);
}
