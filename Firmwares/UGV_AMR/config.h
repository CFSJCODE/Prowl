// Unmanned Ground Vehicle - Autonomous Mobile Robot
// Pinagem e constantes de hardware (RoboCore Vespa + Rocket Tank).
// Valores ajustáveis em campo ficam em `Ajustes` (UGV_AMR.ino) e são salvos na NVS.
#pragma once
#include <stdint.h>

// Ponte H da Vespa (mesmos pinos da biblioteca RoboCore_Vespa 1.3).
constexpr uint8_t PINO_ESQ_FRENTE = 13;  // MA1
constexpr uint8_t PINO_ESQ_TRAS   = 14;  // MA2
constexpr uint8_t PINO_DIR_FRENTE = 27;  // MB1
constexpr uint8_t PINO_DIR_TRAS   = 4;   // MB2

// Periféricos da Vespa.
constexpr uint8_t PINO_BATERIA = 34;
constexpr uint8_t PINO_BOTAO   = 35;     // ativo em nível baixo
constexpr uint8_t PINO_LED     = 15;
constexpr uint32_t FATOR_DIVISOR_BATERIA = 5702;  // mV na bateria = mV no pino * 5702 / 1000

// Pinagem do sketch original Codigo_BME688_LD14P: TX -> GPIO16, PWM -> S1/GPIO26.
// Conector LD14P: 1 PWM/RX (max. 3,3 V), 2 GND, 3 TX, 4 5 V. Não confiar na cor.
constexpr uint8_t PINO_LIDAR_RX  = 16;
constexpr uint8_t PINO_LIDAR_PWM = 26;
constexpr uint32_t LIDAR_BAUD = 230400;

// BME688 no I2C padrão do ESP32.
constexpr uint8_t PINO_SDA = 21;
constexpr uint8_t PINO_SCL = 22;

// PWM.
constexpr uint32_t PWM_MOTOR_HZ = 5000;  // mesma frequência da biblioteca oficial
constexpr uint32_t PWM_LIDAR_HZ = 1000;  // manual LD14P: 500 a 1500 Hz
constexpr uint8_t  PWM_BITS = 10;
constexpr uint32_t PWM_MAXIMO = (1u << PWM_BITS) - 1;

// Temporização e segurança.
constexpr uint32_t PERIODO_CONTROLE_MS     = 20;
constexpr uint32_t TEMPO_MORTO_MANUAL_MS   = 500;   // sem comando -> motores param (sem desarmar)
constexpr uint32_t VARREDURA_VELHA_MS      = 600;
constexpr uint32_t CONTROLE_TRAVADO_MS     = 150;   // vigia independente zera os motores
constexpr uint32_t PERIODO_TELEMETRIA_MS   = 2000;
constexpr uint32_t VALIDAR_FIRMWARE_APOS_MS = 30000;  // confirma a imagem OTA

constexpr char NOME_HOST[] = "ugv_amr";
constexpr char NOME_AP[] = "ugv-amr";  // rede Wi-Fi criada pelo próprio robô (senha: AP_SENHA)
constexpr char VERSAO[] = "5.0.0";

// Contrato MQTT (o mesmo dos coletores Python).
constexpr char TOPICO_BASE_BME[]     = "cfsj/ugv_amr/bme688";
constexpr char TOPICO_LIDAR[]        = "cfsj/ugv_amr/lidar/nearest_mm";
constexpr char TOPICO_ESTADO[]       = "cfsj/ugv_amr/status";
constexpr char TOPICO_COMANDO[]      = "cfsj/ugv_amr/bme688/comando";
