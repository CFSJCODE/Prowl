// BME688 em modo paralelo para a coleta HP-354. Usa o driver da Bosch (BME68x SensorAPI, BSD-3) que já
// vem dentro da biblioteca Adafruit BME680. Só a tarefa de telemetria acessa o sensor.
#pragma once
#include <Arduino.h>
#include <Wire.h>
#include <bme68x.h>

#include "coleta.h"

struct BmeParalelo {
  bme68x_dev dev = {};
  uint8_t endereco = 0x77;
  uint32_t id = 0;  // número de série do sensor ("Sensor ID" do arquivo)
};

inline int8_t bme_le(uint8_t reg, uint8_t *dados, uint32_t n, void *p) {
  const uint8_t end = *static_cast<uint8_t *>(p);
  Wire.beginTransmission(end);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0 || Wire.requestFrom(end, (size_t)n) != n) return -1;
  for (uint32_t i = 0; i < n; i++) dados[i] = Wire.read();
  return 0;
}

inline int8_t bme_escreve(uint8_t reg, const uint8_t *dados, uint32_t n, void *p) {
  Wire.beginTransmission(*static_cast<uint8_t *>(p));
  Wire.write(reg);
  Wire.write(dados, n);
  return Wire.endTransmission() == 0 ? 0 : -1;
}

inline void bme_espera_us(uint32_t us, void *) {
  if (us >= 2000) delay(us / 1000);
  delayMicroseconds(us % 1000);
}

// Configura (ou religa depois do sono) o modo paralelo. TPH como no kit da Bosch: T 2x, P 16x, U 1x.
inline bool bme_paralelo_liga(BmeParalelo &b) {
  b.dev.intf = BME68X_I2C_INTF;
  b.dev.intf_ptr = &b.endereco;
  b.dev.read = bme_le;
  b.dev.write = bme_escreve;
  b.dev.delay_us = bme_espera_us;
  b.dev.amb_temp = 25;
  if (bme68x_init(&b.dev) != BME68X_OK) return false;
  uint8_t r[4];
  if (bme68x_get_regs(BME68X_REG_UNIQUE_ID, r, 4, &b.dev) != BME68X_OK) return false;
  const uint32_t alto = (r[3] + ((uint32_t)r[2] << 8)) & 0x7fff;
  b.id = (alto << 16) + ((uint32_t)r[1] << 8) + r[0];  // mesma conta da biblioteca da Bosch

  bme68x_conf conf = {};
  conf.os_temp = BME68X_OS_2X;
  conf.os_pres = BME68X_OS_16X;
  conf.os_hum = BME68X_OS_1X;
  conf.filter = BME68X_FILTER_OFF;
  conf.odr = BME68X_ODR_NONE;
  if (bme68x_set_conf(&conf, &b.dev) != BME68X_OK) return false;

  static uint16_t temperaturas[10], multiplos[10];
  memcpy(temperaturas, COLETA_TEMPERATURA, sizeof(temperaturas));
  memcpy(multiplos, COLETA_MULTIPLO, sizeof(multiplos));
  bme68x_heatr_conf aq = {};
  aq.enable = BME68X_ENABLE;
  aq.heatr_temp_prof = temperaturas;
  aq.heatr_dur_prof = multiplos;
  aq.profile_len = 10;
  aq.shared_heatr_dur =
      COLETA_BASE_MS - bme68x_get_meas_dur(BME68X_PARALLEL_MODE, &conf, &b.dev) / 1000;
  if (bme68x_set_heatr_conf(BME68X_PARALLEL_MODE, &aq, &b.dev) != BME68X_OK) return false;
  return bme68x_set_op_mode(BME68X_PARALLEL_MODE, &b.dev) == BME68X_OK;
}

inline void bme_paralelo_dorme(BmeParalelo &b) { bme68x_set_op_mode(BME68X_SLEEP_MODE, &b.dev); }

// Lê os até 3 campos pendentes. Retorna quantos há, ou -1 se o sensor não respondeu.
inline int bme_paralelo_le(BmeParalelo &b, bme68x_data *campos) {
  uint8_t n = 0;
  const int8_t r = bme68x_get_data(BME68X_PARALLEL_MODE, campos, &n, &b.dev);
  if (r == BME68X_W_NO_NEW_DATA) return 0;
  return r == BME68X_OK ? n : -1;
}
