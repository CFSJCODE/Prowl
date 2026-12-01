// Ajustes gravados na placa, como aparecem na aba Ajustes. Sem DOM.
// [chave, nome, unidade ('sn' = sim/não), mínimo, máximo, ajuda]; mínimo e máximo iguais aos de CAMPOS[] no firmware
export const GRUPOS = [
  ['Motores', [
    ['vmin_mv', 'Tensão de partida', 'mV', 0, 6000, 'Vale em 1 % de potência: a menor tensão que mantém as esteiras andando.'],
    ['vmax_mv', 'Teto contínuo', 'mV', 1500, 6000, 'Tensão com o comando em 100 %. O nominal do motor vai até 6000.'],
    ['modo_sport', 'Modo sport', 'sn', 0, 1, 'Troca o teto contínuo pelo teto do modo sport.'],
    ['vmax_sport_mv', 'Teto no modo sport', 'mV', 6000, 8700, 'Acima do nominal do motor: aquece mais.'],
    ['equilibrio', 'Equilíbrio entre os lados', '%', -30, 30, 'Positivo reduz o motor esquerdo; negativo, o direito.'],
    ['curva_pct', 'Fechamento da curva', '%', 10, 100, 'W+A e similares: quanto a esteira do lado pedido perde. 50 = metade; 100 = para.'],
    ['partida_ms', 'Impulso de partida', 'ms', 0, 300, 'Tensão da bateria por este tempo ao sair do repouso. Causa tranco: deixe em zero.'],
    ['acel_ms', 'Tempo de aceleração', 'ms', 200, 3000, 'De 0 a 100 % de potência. Maior = arrancada mais suave.'],
    ['freio_pwm', 'Freio entre pulsos', 'sn', 0, 1, 'Sim: a tensão ajustada chega ao motor. Não: motor solto entre pulsos, com menos força.'],
    ['inv_esq', 'Inverter motor esquerdo', 'sn', 0, 1, 'Troque se a esteira esquerda andar para trás com ▲.'],
    ['inv_dir', 'Inverter motor direito', 'sn', 0, 1, 'Troque se a esteira direita andar para trás com ▲.'],
  ]],
  ['Bateria', [
    ['corte_mv', 'Corte por bateria baixa', 'mV', 6000, 10000, 'Abaixo disso por 3 s, os motores ficam bloqueados.'],
  ]],
  ['LiDAR', [
    ['lidar_offset', 'Giro de montagem', '°', -180, 180, 'Sentido horário. Frente na ponta do voltímetro: -105, medido andando em 30/11.'],
    ['lidar_invertido', 'Sensor de cabeça para baixo', 'sn', 0, 1, ''],
    ['lidar_int_min', 'Intensidade mínima aceita', '', 0, 255, 'Retornos mais fracos que isso são descartados.'],
    ['lidar_hz', 'Rotação alvo do LiDAR', 'Hz', 2, 8, 'Padrão do fabricante: 6 Hz (360 rpm). 2–8 Hz = 120–480 rpm. A placa corrige o PWM pela rotação medida; 50 % não garante 6 Hz.'],
  ]],
  ['Navegação', [
    ['parar_mm', 'Distância de parada', 'mm', 12, 1500, 'Folga à frente da borda do robô (atrás, na ré).'],
    ['frear_mm', 'Início da frenagem', 'mm', 62, 3000, 'Precisa ser maior que a distância de parada.'],
    ['desviar_mm', 'Começar a desviar', 'mm', 150, 3000, 'Autônomo: obstáculo mais longe que isto não muda o rumo.'],
    ['meia_largura_mm', 'Meia largura do corredor', 'mm', 88, 500, 'Metade da passagem de que o robô precisa.'],
    ['vel_giro_pct', 'Giro no autônomo', '%', 10, 100, 'Parte da potência usada para girar.'],
    ['vel_auto_pct', 'Velocidade no autônomo', '%', 10, 100, 'Sem efeito desde a versão 5.0.0: o teto vem do controle de potência.'],
  ]],
  ['Dados', [
    ['mqtt', 'Publicar por MQTT', 'sn', 0, 1, 'Envia as leituras a cada 2 s para um servidor público.'],
  ]],
];
